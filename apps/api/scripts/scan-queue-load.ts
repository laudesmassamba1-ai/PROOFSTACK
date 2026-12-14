import { rmSync } from "node:fs";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { AppStore } from "../src/store/app-store.js";

/**
 * Queue capacity and claim throughput, measured on the real SQLite adapter.
 *
 * This does not scan anything: it proves the durable side — enqueueing 500 000 jobs,
 * counting them, and claiming/completing a sample — which is what the 500k promise can
 * honestly mean. Throughput of actual scans depends on the sites and the worker slots.
 */
const path = process.env.QUEUE_LOAD_DB ?? "/tmp/opencode/proofcore-scan-queue.db";
const total = Number(process.env.QUEUE_LOAD_JOBS ?? 500_000);
const sample = Number(process.env.QUEUE_LOAD_SAMPLE ?? 10_000);
const batchSize = Number(process.env.QUEUE_LOAD_BATCH ?? 1_000);

rmSync(path, { force: true });
const db = NodeSqliteDatabase.open(path);
await migrate(db, migrationFiles());
const store = new AppStore(db);

const url = (index: number) => `https://example.com/page-${index}`;

const ingestStart = performance.now();
for (let start = 0; start < total; start += batchSize) {
  const count = Math.min(batchSize, total - start);
  await store.enqueueScanJobs({
    workspaceId: "ws_load",
    createdBy: "usr_load",
    urls: Array.from({ length: count }, (_, offset) => url(start + offset)),
  });
}
const ingestMs = performance.now() - ingestStart;
const queued = await store.countScanJobs({ statuses: ["queued"] });

let claimed = 0;
const claimStart = performance.now();
for (let index = 0; index < sample; index += 1) {
  const job = await store.claimScanJob({ leaseMs: 60_000 });
  if (!job) break;
  await store.completeScanJob({ id: job.id, auditId: `aud_load_${index}` });
  claimed += 1;
}
const claimMs = performance.now() - claimStart;

console.log(
  JSON.stringify(
    {
      jobs: total,
      queued,
      ingestSeconds: Number((ingestMs / 1000).toFixed(2)),
      ingestPerSecond: Math.round(total / (ingestMs / 1000)),
      claimed,
      claimSeconds: Number((claimMs / 1000).toFixed(2)),
      claimPerSecond: Math.round(claimed / (claimMs / 1000)),
      dbBytes: Number((await import("node:fs")).statSync(path).size),
    },
    null,
    2
  )
);
