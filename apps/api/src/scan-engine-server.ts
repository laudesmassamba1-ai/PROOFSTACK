import { serve } from "@hono/node-server";
import { createLocalRenderer } from "./local-renderer.js";
import { createPublicFetch, startPublicProxy } from "./public-network.js";
import { scanEngine } from "./scan-engine.js";

/**
 * The scan engine as a process: no database, no account, no other secret than its own.
 *
 * It opens pages strangers choose, so it runs apart from everything worth stealing, and it
 * cannot reach the machine's private network. See `deploy/scan-engine/`.
 */
async function main(): Promise<void> {
  const secret = process.env.SCAN_ENGINE_SECRET ?? "";
  const proxy = await startPublicProxy();
  const app = scanEngine({
    secret,
    network: createPublicFetch(),
    renderer: createLocalRenderer({ proxy: proxy.url }),
  });
  const port = Number(process.env.PORT ?? 3001);
  const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "0.0.0.0" }, () =>
    console.log(`[engine] listening on ${port}`)
  );
  const stop = () => server.close(() => process.exit(0));
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

main().catch((error: unknown) => {
  console.error("[engine] failed to start", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
