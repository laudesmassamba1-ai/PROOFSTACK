import { mkdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { startScanWorker } from "../src/scan-worker.js";

/**
 * End-to-end queue throughput, measured on the real worker and the real SQLite store.
 *
 * A local HTTP fixture answers every scan instantly (or with SCAN_BENCH_LATENCY_MS of
 * delay), so the number measures the queue, the scan pipeline and the report projection —
 * not the internet. The job count is bounded by the Agency plan (800 AI audits per
 * workspace); extra workspaces are created when more jobs are asked for.
 *
 * Usage, from apps/api:
 *   NODE_ENV=test ALLOW_PRIVATE_SCANS=true \
 *     node --experimental-sqlite --import tsx scripts/scan-queue-throughput.ts
 *
 * Env:
 *   SCAN_BENCH_JOBS=2000        total queued jobs (max 8000, 10 workspaces)
 *   SCAN_BENCH_CONCURRENCY=32   worker slots
 *   SCAN_BENCH_LATENCY_MS=25    fixture response delay
 *   SCAN_BENCH_KEEP=1           keep the database file
 */

if (process.env.NODE_ENV !== "test" || process.env.ALLOW_PRIVATE_SCANS !== "true") {
  throw new Error(
    "Run with NODE_ENV=test ALLOW_PRIVATE_SCANS=true so the local fixture is scannable."
  );
}

const jobs = Number(process.env.SCAN_BENCH_JOBS ?? 2_000);
const concurrency = Number(process.env.SCAN_BENCH_CONCURRENCY ?? 32);
const latencyMs = Number(process.env.SCAN_BENCH_LATENCY_MS ?? 25);
const perWorkspace = 800;
const workspaceCount = Math.ceil(jobs / perWorkspace);
if (workspaceCount > 10) throw new Error("Agency allows ten workspaces: at most 8000 jobs.");

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const dbPath = join(root, ".tmp", "bench", `scan-throughput-${process.pid}.db`);
mkdirSync(dirname(dbPath), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });

const html =
  '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fixture</title>' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
  "<body><main><h1>Bonjour</h1><p>Une page mesurable.</p></main></body></html>";

const server = createServer((_request, response) => {
  setTimeout(() => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(html);
  }, latencyMs);
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (address === null || typeof address === "string") throw new Error("No fixture port.");
const origin = `http://127.0.0.1:${address.port}`;

const db = NodeSqliteDatabase.open(dbPath);
const autocheckpoint = Number(process.env.SCAN_BENCH_AUTOCHECKPOINT ?? Number.NaN);
if (Number.isInteger(autocheckpoint) && autocheckpoint >= 0) {
  db.exec(`PRAGMA wal_autocheckpoint = ${autocheckpoint}`);
}
await migrate(db, migrationFiles());
const sqlStats = new Map<string, { calls: number; ms: number }>();
if (process.env.SCAN_BENCH_SQL === "1") {
  const prepare = db.prepare.bind(db);
  (db as unknown as { prepare: typeof prepare }).prepare = (sql: string) => {
    const statement = prepare(sql);
    const key = sql.replace(/\s+/g, " ").trim().slice(0, 110);
    const record = (start: number) => {
      const entry = sqlStats.get(key) ?? { calls: 0, ms: 0 };
      entry.calls += 1;
      entry.ms += performance.now() - start;
      sqlStats.set(key, entry);
    };
    const api = {
      bind: (...values: readonly unknown[]) => {
        statement.bind(...values);
        return api;
      },
      all: async <T>() => {
        const start = performance.now();
        try {
          return await statement.all<T>();
        } finally {
          record(start);
        }
      },
      first: async <T>() => {
        const start = performance.now();
        try {
          return await statement.first<T>();
        } finally {
          record(start);
        }
      },
      run: async () => {
        const start = performance.now();
        try {
          return await statement.run();
        } finally {
          record(start);
        }
      },
    };
    return api;
  };
}
const app = createApp({
  db,
  env: {
    NODE_ENV: "test",
    WEB_ORIGIN: "http://localhost:5173",
    API_ORIGIN: "http://localhost:8787",
    ALLOW_PRIVATE_SCANS: "true",
    SCAN_QUEUE_ENABLED: "true",
  },
});
const services = app.services;

async function api(path: string, init: { cookie?: string; body?: unknown } = {}) {
  const headers = new Headers();
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return app.app.request(path, {
    method: init.body === undefined ? "GET" : "POST",
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
}

async function paidWorkspace(index: number) {
  const signUp = await api("/api/auth/sign-up/email", {
    body: {
      email: `bench-${Date.now()}-${index}@example.com`,
      password: "correct horse battery",
      name: "Bench",
      workspace: `Bench ${index}`,
    },
  });
  if (signUp.status !== 201) throw new Error(`sign-up failed: ${signUp.status}`);
  const account = (await signUp.json()) as {
    workspace: { id: string };
    user: { id: string };
  };
  const cookie = signUp.headers.get("set-cookie")?.split(";")[0] ?? "";

  const start = await api("/api/v1/checkout/start", {
    cookie,
    body: {
      workspaceId: account.workspace.id,
      planKey: "agency",
      period: "monthly",
      currency: "USD",
    },
  });
  if (start.status !== 201) throw new Error(`checkout failed: ${start.status}`);
  const intent = (await start.json()) as { intent: { id: string } };
  const settle = await api(
    `/api/v1/checkout/${intent.intent.id}/sandbox/settle?workspaceId=${account.workspace.id}`,
    { cookie, body: { outcome: "success" } }
  );
  if (settle.status !== 200) throw new Error(`settle failed: ${settle.status}`);

  const projectResponse = await api(`/api/v1/projects?workspaceId=${account.workspace.id}`, {
    cookie,
    body: { workspaceId: account.workspace.id, name: "Bench", baseUrl: origin },
  });
  if (projectResponse.status !== 201) throw new Error(`project failed: ${projectResponse.status}`);
  const project = (await projectResponse.json()) as { project: { id: string } };

  return {
    workspaceId: account.workspace.id,
    userId: account.user.id,
    projectId: project.project.id,
  };
}

const workspaces = [];
for (let index = 0; index < workspaceCount; index += 1) workspaces.push(await paidWorkspace(index));

for (let index = 0; index < jobs; index += 1) {
  const target = workspaces[Math.floor(index / perWorkspace)];
  await services.store.enqueueScanJobs({
    workspaceId: target.workspaceId,
    createdBy: target.userId,
    projectId: target.projectId,
    urls: [`${origin}/p/${index}?bench=1`],
  });
}

const errors: string[] = [];
const started = performance.now();
const worker = startScanWorker(services, {
  concurrency,
  hostConcurrency: concurrency,
  pollMs: 25,
  retryBaseMs: 50,
  maxAttempts: 2,
  onError: (error) => {
    if (errors.length < 5) errors.push(error instanceof Error ? error.message : String(error));
  },
});

async function pending(): Promise<number> {
  return services.store.countScanJobs({ statuses: ["queued", "running"] });
}

const deadline = Date.now() + 10 * 60_000;
while ((await pending()) > 0) {
  if (Date.now() > deadline) throw new Error("benchmark timed out");
  await new Promise((resolve) => setTimeout(resolve, 50));
}
const elapsedMs = performance.now() - started;
await worker.stop();
await new Promise<void>((resolve) => server.close(() => resolve()));

const [completed, failed] = await Promise.all([
  services.store.countScanJobs({ statuses: ["completed"] }),
  services.store.countScanJobs({ statuses: ["failed"] }),
]);
const totals = await db
  .prepare(
    `SELECT COUNT(*) AS audits, COALESCE(SUM(LENGTH(payload)), 0) AS payload
     FROM page_audits`
  )
  .first<{ audits: number; payload: number }>();
const bytes = ["", "-wal", "-shm"].reduce((sum, suffix) => {
  try {
    return sum + statSync(`${dbPath}${suffix}`).size;
  } catch {
    return sum;
  }
}, 0);

const perSecond = jobs / (elapsedMs / 1000);
console.log(
  JSON.stringify(
    {
      jobs,
      workspaces: workspaceCount,
      concurrency,
      latencyMs,
      elapsedSeconds: Number((elapsedMs / 1000).toFixed(2)),
      scansPerSecond: Number(perSecond.toFixed(1)),
      projectedPerDay: Math.round(perSecond * 86_400),
      completed,
      failed,
      errors,
      audits: Number(totals?.audits ?? 0),
      auditPayloadBytes: Number(totals?.payload ?? 0),
      dbBytes: bytes,
      bytesPerScan: Math.round(bytes / Math.max(1, completed)),
    },
    null,
    2
  )
);

db.close();
if (sqlStats.size > 0) {
  const top = [...sqlStats.entries()]
    .sort((a, b) => b[1].ms - a[1].ms)
    .slice(0, 20)
    .map(([sql, entry]) => ({
      sql,
      calls: entry.calls,
      ms: Number(entry.ms.toFixed(0)),
      msPerCall: Number((entry.ms / entry.calls).toFixed(2)),
    }));
  const totals = [...sqlStats.values()].reduce(
    (sum, entry) => ({ calls: sum.calls + entry.calls, ms: sum.ms + entry.ms }),
    { calls: 0, ms: 0 }
  );
  console.log(
    JSON.stringify(
      {
        sqlCalls: totals.calls,
        sqlMs: Number(totals.ms.toFixed(0)),
        callsPerScan: Number((totals.calls / jobs).toFixed(1)),
        msPerScan: Number((totals.ms / jobs).toFixed(1)),
        sqlTop: top,
      },
      null,
      2
    )
  );
}
if (process.env.SCAN_BENCH_KEEP !== "1") {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
}
