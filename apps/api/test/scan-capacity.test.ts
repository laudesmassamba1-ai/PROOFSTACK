import type { PageRenderer } from "@proofcore/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adaptiveLimit, browserLimits, nextLimit } from "../src/browser-capacity.js";
import { Places } from "../src/places.js";
import { sitePhase } from "../src/routes/audits.js";
import { remoteScan, scanEngine } from "../src/scan-engine.js";
import { startScanWorker } from "../src/scan-worker.js";
import { bootstrap, paidWorkspace } from "./harness.js";

const SECRET = "a-secret-long-enough-for-the-engine-0001";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("places and their line", () => {
  it("hands a freed place to the first in line, whoever arrives in between", async () => {
    const places = new Places(() => 1);
    const order: string[] = [];
    const release = await places.take();
    const first = places.take().then((give) => {
      order.push("first");
      return give;
    });
    release();
    // Same tick as the release: the old counter let this one overtake, and made two.
    const late = places.take().then((give) => {
      order.push("late");
      return give;
    });
    expect(places.taken).toBe(1);
    (await first)();
    (await late)();
    expect(order).toEqual(["first", "late"]);
    expect(places.taken).toBe(0);
  });

  it("forgets whoever leaves the line", async () => {
    const places = new Places(() => 1);
    const release = await places.take();
    const gone = new AbortController();
    const left = places.take({ signal: gone.signal });
    const next = places.take();
    gone.abort(new Error("closed the page"));
    await expect(left).rejects.toThrow("closed the page");
    expect(places.waiting).toBe(1);
    release();
    (await next)();
    expect(places.taken).toBe(0);
  });

  it("serves people before batches, without ever stopping the batches", async () => {
    const places = new Places(() => 1);
    const order: string[] = [];
    const hold = await places.take();
    const join = (name: string, options: Parameters<Places["take"]>[0]) =>
      places.take(options).then((give) => {
        order.push(name);
        give();
      });
    const all = [
      ...["b1", "b2"].map((name) => join(name, { background: true })),
      ...["p1", "p2", "p3", "p4"].map((name) => join(name, {})),
      join("back", { returning: true }),
    ];
    hold();
    await Promise.all(all);
    expect(order).toEqual(["back", "p1", "p2", "b1", "p3", "p4", "b2"]);
  });

  it("opens more places while people wait, when the limit grows", async () => {
    vi.useFakeTimers();
    let limit = 1;
    const places = new Places(() => limit);
    const told: number[] = [];
    await places.take();
    const second = places.take({ onWait: (ahead) => told.push(ahead) });
    limit = 2;
    await vi.advanceTimersByTimeAsync(1_000);
    await second;
    expect(places.taken).toBe(2);
    expect(told).toEqual([0]);
  });
});

describe("how many browsers the machine carries", () => {
  const limits = { floor: 3, ceiling: 8 };
  const quiet = { memory: 0.4, cpu: 0.3 };

  it("grows one at a time on a quiet machine, up to the ceiling", () => {
    expect(nextLimit(3, 3, quiet, limits)).toBe(4);
    expect(nextLimit(8, 8, quiet, limits)).toBe(8);
  });

  it("does not grow when the places it has are not used", () => {
    expect(nextLimit(6, 1, quiet, limits)).toBe(3);
  });

  it("stops growing when the processor or the memory is busy", () => {
    expect(nextLimit(6, 6, { memory: 0.4, cpu: 0.95 }, limits)).toBe(6);
    expect(nextLimit(6, 6, { memory: 0.75, cpu: 0.2 }, limits)).toBe(6);
    expect(nextLimit(6, 4, { memory: 0.4, cpu: 0.95 }, limits)).toBe(4);
  });

  it("goes under its floor before the memory runs out, and never to nothing", () => {
    expect(nextLimit(3, 3, { memory: 0.95, cpu: 0.2 }, limits)).toBe(2);
    expect(nextLimit(3, 1, { memory: 0.95, cpu: 0.2 }, limits)).toBe(1);
    expect(nextLimit(3, 0, { memory: 0.95, cpu: 0.2 }, limits)).toBe(1);
  });

  it("lets a new session show its weight before adding another", () => {
    let at = 0;
    const limit = adaptiveLimit(
      limits,
      () => 9,
      () => quiet,
      () => at
    );
    expect([limit(), limit()]).toEqual([3, 3]);
    at = 4_000;
    expect([limit(), limit()]).toEqual([4, 4]);
  });

  it("reads its settings, and never puts the ceiling under the floor", () => {
    expect(browserLimits({ SCAN_BROWSER_SESSIONS: "5", SCAN_BROWSER_MAX: "2" })).toEqual({
      floor: 5,
      ceiling: 5,
    });
    expect(browserLimits({ SCAN_BROWSER_SESSIONS: "", SCAN_BROWSER_MAX: "9" })).toEqual({
      floor: 3,
      ceiling: 9,
    });
  });
});

describe("a crowd in front of the browsers", () => {
  /** A renderer whose sessions stay open until the test lets them go. */
  function crowded() {
    let open = 0;
    let most = 0;
    let finish = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const renderer: PageRenderer = {
      render: async () => null,
      async session() {
        open += 1;
        most = Math.max(most, open);
        await finished;
        return {
          render: async () => null,
          close: async () => {
            open -= 1;
          },
        };
      },
    };
    const app = scanEngine({
      secret: SECRET,
      renderer,
      browsers: () => 1,
      network: async () =>
        new Response("<!doctype html><html lang=en><title>T</title><main>Hello</main></html>", {
          headers: { "content-type": "text/html" },
        }),
    });
    const scan = remoteScan({
      url: "https://engine.test",
      secret: SECRET,
      fetchImpl: async (input, init) => app.request(String(input), init),
    });
    return { app, scan, renderer, finish, most: () => most };
  }

  it("still answers the free previews while every browser is taken", async () => {
    const { app, scan, renderer, finish, most } = crowded();
    const url = (n: number) => `https://site-${n}.example.com/`;
    const told: { step: string; done?: number; ok?: boolean }[] = [];
    const full = Array.from({ length: 40 }, (_, n) =>
      scan({ url: url(n) }, new URL(url(n)), (event) => told.push(event), renderer)
    );
    await pause(100);
    const free = await scan({ url: url(99) }, new URL(url(99)), undefined, undefined);
    expect(free.result.status).toBe(200);
    const health = (await (await app.request("/engine/health")).json()) as Record<string, number>;
    expect(health).toMatchObject({ running: 3, waiting: 37, browsers: 1 });
    // The first in line has nobody ahead, the last one has everybody.
    expect(told.map((event) => event.done)).toEqual(Array.from({ length: 37 }, (_, n) => n));
    finish();
    await Promise.all(full);
    expect(most()).toBeLessThanOrEqual(3);
    expect(told.filter((event) => event.ok)).toHaveLength(37);
  });

  it("tells the person how many scans are ahead", () => {
    expect(sitePhase({ step: "queue", done: 0 })).toMatchObject({
      status: "running",
      detail: "Votre scan est le prochain",
    });
    expect(sitePhase({ step: "queue", done: 1 })?.detail).toBe("1 scan avant le vôtre");
    expect(sitePhase({ step: "queue", done: 4 })?.detailEn).toBe("4 scans ahead of yours");
    expect(sitePhase({ step: "queue", ok: true })).toMatchObject({ id: "queue", status: "done" });
  });
});

describe("a batch scan that takes longer than its lease", () => {
  it("is read once, not started again by another slot", async () => {
    const harness = await bootstrap();
    let homes = 0;
    vi.stubGlobal("fetch", (async (input: string | URL | Request) => {
      if (new URL(String(input instanceof Request ? input.url : input)).pathname === "/") {
        homes += 1;
        await pause(2_500);
      }
      return new Response("<!doctype html><html lang=en><title>T</title><h1>Hi</h1></html>", {
        headers: { "content-type": "text/html" },
      });
    }) as typeof fetch);
    const paid = await paidWorkspace(harness);
    const queued = await harness.request("/api/v1/audits/jobs", {
      method: "POST",
      cookie: paid.cookie,
      body: JSON.stringify({ workspaceId: paid.workspaceId, urls: ["https://example.com/"] }),
    });
    const [job] = ((await queued.json()) as { jobs: { id: string }[] }).jobs;
    const worker = startScanWorker(harness.services, {
      concurrency: 3,
      pollMs: 20,
      leaseMs: 1_000,
    });
    try {
      await vi.waitFor(
        async () => {
          const row = await harness.services.store.getScanJob(paid.workspaceId, job?.id ?? "");
          expect(row?.status).toBe("completed");
        },
        { timeout: 8_000, interval: 50 }
      );
      const row = await harness.services.store.getScanJob(paid.workspaceId, job?.id ?? "");
      expect(row?.attempts).toBe(1);
      expect(homes).toBe(1);
    } finally {
      await worker.stop();
    }
  });
});
