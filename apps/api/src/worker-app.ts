import { createApp } from "./app.js";
import { d1Database } from "./db/d1.js";
import type { Env } from "./env.js";
import { createPaymentProvider } from "./providers.js";
import { remoteScan } from "./scan-engine.js";
import { workerRenderer } from "./worker-renderer.js";

export type WorkerEnv = {
  DB: Parameters<typeof d1Database>[0];
  [key: string]: unknown;
};

type BuiltApp = ReturnType<typeof createApp>;

/**
 * One application per isolate, not one per request.
 *
 * Building the app registers every route and compiles the router. Doing it on each
 * request was most of the CPU a light read cost (Docs/architecture/SCALE-500K.md), and a
 * Worker is limited and billed by CPU time.
 *
 * The key is the bindings object itself: if the runtime hands over another one, the app is
 * rebuilt from it, so a stale binding or secret is never reused. The payment provider
 * lives as long as the app, which keeps the sandbox's scripted transactions.
 *
 * Nothing stored here may hold an open connection or a pending promise: Workers forbid
 * using one request's I/O from another. The renderer opens its browser per call, D1 and
 * Neon are called per query, and the queue that chains promises is off on the Worker.
 */
const apps = new WeakMap<object, BuiltApp>();

export function workerApp(env: WorkerEnv): BuiltApp {
  const known = apps.get(env);
  if (known) return known;
  const bindings = env as Env;
  const built = createApp({
    db: d1Database(env.DB),
    env: bindings,
    provider: createPaymentProvider(bindings),
  });
  // The Worker's Browser Rendering binding lets a site audit read the DOM of a SPA;
  // without it the scan would see one empty shell and call it a one-page site.
  built.services.renderer = workerRenderer(env.BROWSER, env as Record<string, string | undefined>);
  if (bindings.SCAN_ENGINE_URL && bindings.SCAN_ENGINE_SECRET) {
    built.services.scanEngine = remoteScan({
      url: bindings.SCAN_ENGINE_URL,
      secret: bindings.SCAN_ENGINE_SECRET,
    });
  }
  apps.set(env, built);
  return built;
}
