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

const HOUR = 60 * 60_000;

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
      throw new HttpError(
        400,
        "url_not_scannable",
        error instanceof Error ? error.message : "This address cannot be scanned."
      );
    }

    const address = clientAddress({ get: (name) => c.req.header(name) });
    const remaining = await spend(
      c,
      "public_scan:address",
      address,
      PUBLIC_SCANS_PER_ADDRESS,
      "You have used the scans available without an account for this hour."
    );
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
      PUBLIC_SCANS_TOTAL,
      "Too many visitors are scanning right now."
    );

    let result: Awaited<ReturnType<typeof runScan>>["result"];
    try {
      // No renderer: a browser per anonymous request would be a lever against the service.
      // A page drawn in JavaScript is reported as not measured, never as healthy.
      ({ result } = await runScan({ url: target.toString() }, target, undefined, undefined));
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
  });

  return app;
}
