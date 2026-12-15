import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { AppStore } from "../src/store/app-store.js";

/**
 * The cost of the lazy retention purge, which runs on every run list and every report read.
 *
 * `GET /projects/:id/runs` and `GET /reports/:id` both call `purgeExpiredReports` first.
 * Without an index on `reports(workspace_id, retained_until)` that DELETE reads the whole
 * reports table — every tenant's payloads — on every dashboard read. This script seeds a
 * file database and times the purge, so the effect of the index is a number, not a claim.
 *
 * Usage, from apps/api:
 *   node --experimental-sqlite --import tsx scripts/read-path-bench.ts
 *
 * Env:
 *   BENCH_WORKSPACES=40     tenants
 *   BENCH_REPORTS=100       reports per tenant
 *   BENCH_PAYLOAD_KB=8      payload size per report
 *   BENCH_FINDINGS=5        findings per report
 *   BENCH_SKIP=0040_scale_read_indexes.sql   migration to leave out (measure "before")
 */

const workspaces = Number(process.env.BENCH_WORKSPACES ?? 40);
const perWorkspace = Number(process.env.BENCH_REPORTS ?? 100);
const payloadKb = Number(process.env.BENCH_PAYLOAD_KB ?? 8);
const findingsPerReport = Number(process.env.BENCH_FINDINGS ?? 5);
const skip = process.env.BENCH_SKIP ?? "";
const rounds = 50;

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const dbPath = join(root, ".tmp", "bench", `read-path-${process.pid}.db`);
mkdirSync(dirname(dbPath), { recursive: true });
const cleanup = () => {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
};
cleanup();

const db = NodeSqliteDatabase.open(dbPath);
await migrate(
  db,
  migrationFiles().filter((file) => file.id !== skip)
);
const store = new AppStore(db);

const now = new Date("2026-12-15T12:00:00.000Z");
const created = new Date(now.getTime() - 86_400_000).toISOString();
// Not yet expired: the common case, where the purge finds nothing to delete and still pays.
const retained = new Date(now.getTime() + 30 * 86_400_000).toISOString();
const payload = JSON.stringify({ blob: "x".repeat(payloadKb * 1024) });

const seedStarted = performance.now();
db.exec("BEGIN");
const insertWorkspace = db.prepare(
  "INSERT INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)"
);
const insertProject = db.prepare(
  `INSERT INTO projects (id, workspace_id, name, base_url, environment, enabled_modules, created_at, updated_at)
   VALUES (?, ?, 'Bench', 'https://example.test', 'production', '[]', ?, ?)`
);
const insertRun = db.prepare(
  `INSERT INTO test_runs (id, workspace_id, project_id, status, started_at, ended_at, duration_ms,
     environment, totals, created_at)
   VALUES (?, ?, ?, 'COMPLETED', ?, ?, 1, 'production', '{}', ?)`
);
const insertReport = db.prepare(
  `INSERT INTO reports (id, run_id, workspace_id, project_id, status, payload, created_at, retained_until)
   VALUES (?, ?, ?, ?, 'COMPLETED', ?, ?, ?)`
);
const insertFinding = db.prepare(
  `INSERT INTO findings (id, report_id, workspace_id, project_id, module, title, severity, status,
     fingerprint, detected_at)
   VALUES (?, ?, ?, ?, 'world', 'Bench', 'LOW', 'FAILED', ?, ?)`
);
for (let w = 0; w < workspaces; w += 1) {
  const ws = `ws_${w}`;
  const project = `prj_${w}`;
  await insertWorkspace.bind(ws, ws, ws, created).run();
  await insertProject.bind(project, ws, created, created).run();
  for (let r = 0; r < perWorkspace; r += 1) {
    const id = `${w}_${r}`;
    await insertRun.bind(`run_${id}`, ws, project, created, created, created).run();
    await insertReport
      .bind(`rep_${id}`, `run_${id}`, ws, project, payload, created, retained)
      .run();
    for (let f = 0; f < findingsPerReport; f += 1) {
      await insertFinding
        .bind(`fnd_${id}_${f}`, `rep_${id}`, ws, project, `fp_${f}`, created)
        .run();
    }
  }
}
db.exec("COMMIT");
const seedMs = performance.now() - seedStarted;

const plan = (await db
  .prepare(
    "EXPLAIN QUERY PLAN DELETE FROM reports WHERE workspace_id = ? AND retained_until IS NOT NULL AND retained_until <= ?"
  )
  .bind("ws_0", now.toISOString())
  .all<{ detail: string }>()) as { detail: string }[];

// Warm-up, then measure the lazy purge exactly as the routes call it.
await store.purgeExpiredReports("ws_0", now.toISOString());
const samples: number[] = [];
for (let i = 0; i < rounds; i += 1) {
  const started = performance.now();
  await store.purgeExpiredReports(`ws_${i % workspaces}`, now.toISOString());
  samples.push(performance.now() - started);
}
samples.sort((a, b) => a - b);
const pick = (q: number) => samples[Math.min(samples.length - 1, Math.floor(q * samples.length))];

// One expired tenant: the delete that really removes rows, findings cascading.
db.exec(`UPDATE reports SET retained_until = '${created}' WHERE workspace_id = 'ws_1'`);
const expiredStarted = performance.now();
const removed = await store.purgeExpiredReports("ws_1", now.toISOString());
const expiredMs = performance.now() - expiredStarted;

console.log(
  JSON.stringify(
    {
      migrationSkipped: skip || null,
      reports: workspaces * perWorkspace,
      findings: workspaces * perWorkspace * findingsPerReport,
      payloadKb,
      seedMs: Math.round(seedMs),
      plan: plan.map((row) => row.detail),
      purgeNothingToDelete: {
        rounds,
        p50ms: Number(pick(0.5).toFixed(3)),
        p95ms: Number(pick(0.95).toFixed(3)),
      },
      purgeOneTenantExpired: { removed, ms: Number(expiredMs.toFixed(3)) },
    },
    null,
    2
  )
);

db.close();
cleanup();
