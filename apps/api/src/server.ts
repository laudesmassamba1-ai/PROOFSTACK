import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { Agent, setGlobalDispatcher, fetch as undiciFetch } from "undici";
import { createApp } from "./app.js";
import { migrate } from "./db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "./db/node-sqlite.js";
import { localRenderer } from "./local-renderer.js";
import { startOutboxWorker } from "./outbox-worker.js";
import { publicAgent } from "./public-network.js";
import { startRetentionSweep } from "./retention-sweep.js";
import { remoteBrowser, remoteScan } from "./scan-engine.js";
import { startScanWorker } from "./scan-worker.js";
import { mountStaticSite } from "./static-site.js";

/**
 * Production server: one process, one port.
 *
 * The API lives under `/api/*` exactly as on Cloudflare; everything else
 * serves the built site from `apps/web/dist` (see `static-site.ts`), so
 * nginx (or any edge) only needs one upstream. FLOW keeps the machine's
 * Chromium: the discovery accepts `PROOFCORE_CHROMIUM` / `CHROME_PATH` or
 * finds `/usr/bin/chromium` on its own.
 *
 * Why not reuse `node.ts`: that file is the developer loop (localhost, dev
 * ports). Production differs in three ways — static SPA serving, a port
 * that comes from the environment (default 3000, what nginx expects), and
 * a listening host that stays private to the reverse proxy.
 */

// Same rule as `node.ts`: the turn deadline is the single time authority
// for a model call; the transport must not impose a second one.
//
// People type the addresses this process opens (a page to read, a repository, their own AI
// endpoint), and it shares a machine with other services: it only connects to the internet.
setGlobalDispatcher(publicAgent());

const STATIC_ROOT = resolve(process.env.WEB_DIST ?? "apps/web/dist");

async function main(): Promise<void> {
  const requested = process.env.DATA_PATH ?? "/data/proofcore.db";
  const dataPath = requested === ":memory:" ? ":memory:" : resolve(requested);
  if (dataPath !== ":memory:") mkdirSync(dirname(dataPath), { recursive: true });

  const db = NodeSqliteDatabase.open(dataPath);
  const applied = await migrate(db, migrationFiles());
  if (applied.length > 0) console.log(`[server] applied migrations: ${applied.join(", ")}`);

  // This process owns the SQLite file and the worker loop, so the queue is real here.
  // The Worker entry leaves it off: it has nowhere to drain a job.
  const { app, services } = createApp({
    db,
    env: { ...process.env, SCAN_QUEUE_ENABLED: "true" },
  });
  // The queue scans on this machine, so it uses the same Chromium the interactive
  // browser does. Without it a JavaScript shell would be measured as an empty page.
  services.renderer = localRenderer;
  const engineUrl = process.env.SCAN_ENGINE_URL;
  const secret = process.env.SCAN_ENGINE_SECRET;
  if (engineUrl && secret) {
    // Pages are opened by the engine, in a container with nothing to steal. It is on the
    // private network, which every other request here is refused.
    const inside = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
    const engine = {
      url: engineUrl,
      secret,
      fetchImpl: ((input: string, init: object) =>
        undiciFetch(input, { ...init, dispatcher: inside })) as unknown as typeof fetch,
    };
    const browser = remoteBrowser(engine);
    services.scanEngine = remoteScan(engine);
    services.browserAgent = browser.agent;
    services.localScenario = browser.scenario;
  }

  mountStaticSite(app, STATIC_ROOT);

  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";

  // The queue only runs where the database lives. A separate process would need its own
  // SQLite handle and a second writer; one process keeps claim, scan and report atomic.
  const worker =
    process.env.SCAN_WORKER_DISABLED === "true"
      ? null
      : startScanWorker(services, {
          concurrency: Number(process.env.SCAN_WORKER_CONCURRENCY ?? 32),
          hostConcurrency: Number(process.env.SCAN_WORKER_HOST_CONCURRENCY ?? 4),
          onError: (error, job) => {
            console.error(
              `[server] scan job ${job?.id ?? "-"} failed:`,
              error instanceof Error ? (error.stack ?? error.message) : error
            );
          },
        });

  // The Worker has a cron trigger for this; here the process is the only clock there is.
  startRetentionSweep(services, (error) => {
    console.error(
      "[server] retention sweep failed:",
      error instanceof Error ? (error.stack ?? error.message) : error
    );
  });

  const outbox = startOutboxWorker(services, (error) => {
    console.error("[server] outbox pass failed:", error instanceof Error ? error.message : error);
  });

  const server = serve({ fetch: app.fetch, port, hostname: host }, (info) => {
    console.log(`[server] listening on ${host}:${info.port}`);
    console.log(`[server] static: ${STATIC_ROOT}`);
    console.log(`[server] database: ${dataPath}`);
    console.log(`[server] allowed web origin: ${services.config.webOrigin}`);
    console.log(`[server] scan worker: ${worker ? "on" : "off"}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[server] ${signal} received, draining the scan worker`);
    void Promise.allSettled([worker?.stop(), outbox.stop()]).finally(() => {
      server.close(() => process.exit(0));
    });
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  console.error(
    "[server] failed to start",
    error instanceof Error ? (error.stack ?? error.message) : error
  );
  process.exitCode = 1;
});
