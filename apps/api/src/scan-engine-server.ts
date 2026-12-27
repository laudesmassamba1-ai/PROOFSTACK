import { serve } from "@hono/node-server";
import { runLocalScenario } from "./local-browser.js";
import { createLocalBrowserAgent } from "./local-browser-agent.js";
import { browserPlaces, localRenderer } from "./local-renderer.js";
import { createPublicFetch, startPublicProxy } from "./public-network.js";
import { scanEngine } from "./scan-engine.js";

/**
 * The scan engine as a process: no database, no account, no other secret than its own.
 *
 * It opens pages strangers choose, so it runs apart from everything worth stealing, and it
 * cannot reach the machine's private network. See `docker-compose.yml`, service `scan`.
 */
async function main(): Promise<void> {
  const secret = process.env.SCAN_ENGINE_SECRET ?? "";
  // Before any browser: the first page opened starts the one every later page shares.
  process.env.PROOFCORE_BROWSER_PROXY = (await startPublicProxy()).url;
  const app = scanEngine({
    secret,
    network: createPublicFetch(),
    renderer: localRenderer,
    browsers: browserPlaces.limit,
    agent: createLocalBrowserAgent(),
    scenario: runLocalScenario,
  });
  const port = Number(process.env.PORT ?? 3001);
  const server = serve(
    { fetch: app.fetch, port, hostname: process.env.HOST ?? "0.0.0.0" },
    (info) => console.log(`[engine] listening on ${info.port}`)
  );
  const stop = () => {
    server.close(() => process.exit(0));
    // Scans in progress hold their connection for minutes: the process does not wait for them.
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

main().catch((error: unknown) => {
  console.error("[engine] failed to start", error instanceof Error ? error.message : error);
  process.exit(1);
});
