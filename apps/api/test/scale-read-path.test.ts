import { afterEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { purgeExpiredRateLimits } from "../src/http/rate-limit.js";
import { startRetentionSweep } from "../src/retention-sweep.js";
import { PUBLIC_SCANS_IN_FLIGHT } from "../src/routes/public-scan.js";
import { AppStore } from "../src/store/app-store.js";
import worker from "../src/worker.js";
import { type WorkerEnv, workerApp } from "../src/worker-app.js";
import { bootstrap } from "./harness.js";

/**
 * The capacity levers of Docs/architecture/SCALE-500K.md, kept true.
 *
 * Each case fails when its lever is removed: the index, the 304, the shared application,
 * the counter clean-up or the bound on simultaneous anonymous scans.
 */

async function database(): Promise<NodeSqliteDatabase> {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  return db;
}

/** Every statement the store really sends, so the plan checked is the plan that runs. */
function recording(db: NodeSqliteDatabase): { store: AppStore; statements: string[] } {
  const statements: string[] = [];
  const store = new AppStore({
    prepare: (sql: string) => {
      statements.push(sql);
      return db.prepare(sql);
    },
  });
  return { store, statements };
}

async function plan(db: NodeSqliteDatabase, sql: string): Promise<string[]> {
  const rows = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all<{ detail: string }>();
  return rows.map((row) => row.detail);
}

describe("query plans", () => {
  it("never reads a whole table to apply retention", async () => {
    const db = await database();
    const { store, statements } = recording(db);
    const now = "2026-12-15T12:00:00.000Z";
    await store.purgeExpiredReports("ws_1", now);
    await store.purgeAllExpiredReports(now);
    await store.purgeExpiredIdempotencyKeys(now);
    expect(statements).toHaveLength(3);
    for (const sql of statements) {
      const steps = await plan(db, sql);
      expect(steps.length, sql).toBeGreaterThan(0);
      for (const step of steps) expect(step, sql).not.toMatch(/^SCAN /);
    }
  });

  it("finds an intent by provider reference and expired device codes through an index", async () => {
    const db = await database();
    for (const sql of [
      "SELECT * FROM payment_intents WHERE provider_reference = ? ORDER BY created_at DESC LIMIT 1",
      "DELETE FROM device_grants WHERE expires_at <= ?",
    ]) {
      for (const step of await plan(db, sql)) expect(step, sql).not.toMatch(/^SCAN /);
    }
  });
});

describe("rate limit counters", () => {
  it("removes finished windows and keeps the running ones", async () => {
    const db = await database();
    const store = new AppStore(db);
    const start = new Date("2026-12-15T12:00:00.000Z");
    await store.hitRateLimit({ scope: "s", key: "old", windowMs: 1_000, now: start });
    await store.hitRateLimit({ scope: "s", key: "live", windowMs: 3_600_000, now: start });
    const later = new Date(start.getTime() + 60_000);
    expect(await purgeExpiredRateLimits(db, later.toISOString())).toBe(1);
    const left = await db.prepare("SELECT key FROM rate_limits").all<{ key: string }>();
    expect(left.map((row) => row.key)).toEqual(["live"]);
    const live = await store.hitRateLimit({
      scope: "s",
      key: "live",
      windowMs: 3_600_000,
      now: later,
    });
    // The running budget survived the clean-up.
    expect(live.count).toBe(2);
  });
});

describe("the daily sweep", () => {
  it("runs at start on the Node server and clears finished counters", async () => {
    const h = await bootstrap();
    const past = new Date(h.services.clock().getTime() - 7_200_000);
    await h.services.store.hitRateLimit({ scope: "s", key: "old", windowMs: 1_000, now: past });
    const errors: unknown[] = [];
    const stop = startRetentionSweep(h.services, (error) => errors.push(error));
    await vi.waitFor(async () => {
      const rows = await h.services.db.prepare("SELECT key FROM rate_limits").all();
      expect(rows).toEqual([]);
    });
    stop();
    expect(errors).toEqual([]);
  });

  it("is what the Worker's cron trigger runs", async () => {
    const statements: string[] = [];
    const statement = {
      bind: () => statement,
      all: async () => ({ results: [] }),
      first: async () => null,
      run: async () => ({ meta: { changes: 0 } }),
    };
    const DB = {
      prepare: (sql: string) => {
        statements.push(sql);
        return statement;
      },
    };
    const env = { NODE_ENV: "test", DB } as unknown as WorkerEnv;
    const swept = (table: string) =>
      statements.some((sql) => sql.startsWith(`DELETE FROM ${table} `));
    const tables = ["reports", "idempotency_keys", "rate_limits"];

    // One trigger every quarter of an hour; a single one of them cleans up.
    for (const time of ["02:45", "03:15", "15:00"]) {
      await worker.scheduled({ scheduledTime: Date.parse(`2026-12-15T${time}:00Z`) }, env);
    }
    for (const table of tables) expect(swept(table), `${table} by day`).toBe(false);

    await worker.scheduled({ scheduledTime: Date.parse("2026-12-15T03:00:20Z") }, env);
    for (const table of tables) expect(swept(table), table).toBe(true);
  });
});

describe("GET /api/v1/controls", () => {
  it("answers 304 with no body to a browser that already holds the catalogue", async () => {
    const h = await bootstrap();
    const first = await h.request("/api/v1/controls?locale=fr");
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("application/json");
    expect(first.headers.get("cache-control")).toBe("no-cache");
    const body = (await first.json()) as { locale: string; count: number; items: unknown[] };
    expect(body.locale).toBe("fr");
    expect(body.items).toHaveLength(body.count);
    expect(body.count).toBeGreaterThan(0);

    const etag = first.headers.get("etag") ?? "";
    expect(etag).toMatch(/^"[0-9a-f]+"$/);
    for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const again = await h.request("/api/v1/controls?locale=fr", {
        headers: { "if-none-match": header },
      });
      expect(again.status, header).toBe(304);
      expect(await again.text()).toBe("");
      expect(again.headers.get("etag")).toBe(etag);
    }
  });

  it("never confuses two languages or two modules", async () => {
    const h = await bootstrap();
    const fr = await h.request("/api/v1/controls?locale=fr");
    const tag = fr.headers.get("etag") ?? "";
    for (const query of ["locale=en", "locale=fr&module=world"]) {
      const other = await h.request(`/api/v1/controls?${query}`, {
        headers: { "if-none-match": tag },
      });
      expect(other.status, query).toBe(200);
      expect(other.headers.get("etag")).not.toBe(tag);
    }
  });
});

describe("the Worker application", () => {
  const env = (): WorkerEnv => ({
    NODE_ENV: "test",
    DB: {
      prepare: () => {
        throw new Error("no query expected");
      },
    },
  });

  it("is built once per set of bindings, and again for another one", () => {
    const first = env();
    expect(workerApp(first)).toBe(workerApp(first));
    expect(workerApp(env())).not.toBe(workerApp(first));
  });
});

describe("simultaneous anonymous scans", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a burst away without spending the visitor's allowance, then recovers", async () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return new Response("<!doctype html><html lang='fr'><title>T</title><h1>B</h1></html>", {
          headers: { "content-type": "text/html" },
        });
      })
    );
    const h = await bootstrap();
    const scan = (index: number) =>
      h.request("/api/public/scan", {
        method: "POST",
        body: JSON.stringify({ url: `https://site-${index}.example.com` }),
        headers: { "cf-connecting-ip": `203.0.113.${index + 1}` },
      });

    const running = Array.from({ length: PUBLIC_SCANS_IN_FLIGHT }, (_, index) => scan(index));
    const refused = await scan(200);
    expect(refused.status).toBe(503);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "public_scan_busy"
    );

    open();
    for (const response of await Promise.all(running)) expect(response.status).toBe(200);

    const retry = await scan(200);
    expect(retry.status).toBe(200);
    // Eight per hour, one spent: the refusal cost nothing.
    expect(((await retry.json()) as { remaining: number }).remaining).toBe(7);
  });
});
