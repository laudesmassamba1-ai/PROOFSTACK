import { Hono } from "hono";
import { z } from "zod";
import { buildPreview } from "../free-preview.js";
import { clientAddress, HttpError } from "../http/errors.js";
import { checkDistributedRateLimit } from "../http/rate-limit.js";
import type { AppEnv, Services } from "../http/services.js";
import { runScan, scannable } from "../scan-service.js";

/** Scans one visitor may start in an hour without an account. */
export const PUBLIC_SCANS_PER_ADDRESS = 8;
/** Scans every anonymous visitor may start in an hour, together. */
export const PUBLIC_SCANS_TOTAL = 600;
/** Scans one hostname may receive in an hour, so the form cannot be aimed at someone. */
export const PUBLIC_SCANS_PER_HOST = 30;

/**
 * Anonymous scans one process runs at the same time. The hourly counters bound the total,
 * not a burst: without this, the whole hour's budget could land in one second and slow the
 * signed-in work that shares the process.
 */
export const PUBLIC_SCANS_IN_FLIGHT = 20;
/** A slot is given back after this long even if its request was cut off mid-scan. */
const SLOT_LEASE_MS = 60_000;

const HOUR = 60 * 60_000;
/** How long one reading of a page answers everyone else who asks for the same page. */
export const PUBLIC_SCAN_SHARE_MS = 5 * 60_000;
const MAX_SHARED = 2_000;

/** A deployment with room for more sets these; the defaults suit one small process. */
const setting = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const schema = z.object({ url: z.string().trim().min(4).max(2048) }).strict();

/**
 * One scan, without an account.
 *
 * It is the same engine and the same cut as the free analysis of a signed-in account: one
 * page, no crawl, no sign-in, no active probe, and the withheld tests are named but never
 * sent. Nothing is stored, because there is nobody to show it to later.
 *
 * Three counters protect it, all in the database: per visitor, per target, and overall.
 */
export function publicScanRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const spend = async (
    c: { header: (name: string, value: string) => void },
    scope: string,
    key: string,
    limit: number,
    message: string
  ): Promise<number> => {
    const hit = await checkDistributedRateLimit(services, { scope, key, limit, windowMs: HOUR });
    if (hit.allowed) return hit.remaining;
    c.header("Retry-After", String(hit.retryAfterSeconds));
    throw new HttpError(429, "public_scan_limited", message, {
      scope,
      retryAfterSeconds: hit.retryAfterSeconds,
    });
  };

  type Reading = Awaited<ReturnType<typeof runScan>>["result"];
  /**
   * Readings by address, finished or under way. Ten thousand people asking about one page
   * cost that page one visit: the per-site counter is about what the site receives.
   */
  const readings = new Map<string, { at: number; result: Promise<Reading> }>();
  const fresh = (key: string) => {
    const known = readings.get(key);
    if (known && Date.now() - known.at < PUBLIC_SCAN_SHARE_MS) return known;
    readings.delete(key);
    return null;
  };

  /** Start times of the running scans: a lease, so an aborted request cannot leak a slot. */
  const running = new Map<symbol, number>();
  const takeSlot = (): (() => void) | null => {
    const now = Date.now();
    for (const [slot, startedAt] of running) {
      if (now - startedAt > SLOT_LEASE_MS) running.delete(slot);
    }
    if (running.size >= setting("PUBLIC_SCANS_IN_FLIGHT", PUBLIC_SCANS_IN_FLIGHT)) return null;
    const slot = Symbol("public-scan");
    running.set(slot, now);
    return () => running.delete(slot);
  };

  app.post("/scan", async (c) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      throw new HttpError(
        400,
        "invalid_url",
        "Send the address of one page, for example https://example.com."
      );
    }
    let target: URL;
    try {
      target = scannable(parsed.data.url);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        "url_not_scannable",
        error instanceof Error ? error.message : "This address cannot be scanned."
      );
    }

    // Before the counters: a visitor turned away for lack of room keeps their allowance.
    const release = takeSlot();
    if (!release) {
      c.header("Retry-After", "5");
      throw new HttpError(
        503,
        "public_scan_busy",
        "Too many visitors are scanning right now. Try again in a few seconds.",
        { retryAfterSeconds: 5 }
      );
    }
    try {
      const address = clientAddress({ get: (name) => c.req.header(name) });
      const remaining = await spend(
        c,
        "public_scan:address",
        address,
        PUBLIC_SCANS_PER_ADDRESS,
        "You have used the scans available without an account for this hour."
      );
      const key = target.toString();
      const shared = fresh(key);
      if (!shared) {
        await spend(
          c,
          "public_scan:host",
          target.hostname,
          PUBLIC_SCANS_PER_HOST,
          "This site has already been scanned many times this hour."
        );
        await spend(
          c,
          "public_scan:total",
          "all",
          setting("PUBLIC_SCANS_PER_HOUR", PUBLIC_SCANS_TOTAL),
          "Too many visitors are scanning right now."
        );
      }

      let result: Reading;
      try {
        // No renderer: a browser per anonymous request would be a lever against the service.
        // A page drawn in JavaScript is reported as not measured, never as healthy.
        const reading =
          (shared ?? fresh(key))?.result ??
          (services.scanEngine ?? runScan)({ url: key }, target, undefined, undefined).then(
            (run) => run.result
          );
        if (!readings.has(key)) {
          if (readings.size >= MAX_SHARED) readings.delete(readings.keys().next().value as string);
          readings.set(key, { at: Date.now(), result: reading });
          reading.catch(() => readings.delete(key));
        }
        result = await reading;
      } catch (error) {
        throw new HttpError(502, "scan_failed", `Could not reach ${target.hostname}.`, {
          reason: error instanceof Error ? error.message : "unknown error",
        });
      }

      const report = buildPreview(result);
      return c.json({
        scan: {
          url: report.url,
          finalUrl: report.finalUrl,
          status: report.status,
          bytes: report.bytes,
          durationMs: report.durationMs,
          scannedAt: report.scannedAt,
          title: report.title,
          clientRendered: report.clientRendered,
          findings: report.findings.map(({ module, id, status, observed }) => ({
            module,
            id,
            status,
            observed,
          })),
        },
        preview: report.preview,
        remaining,
      });
    } finally {
      release();
    }
  });

  return app;
}
