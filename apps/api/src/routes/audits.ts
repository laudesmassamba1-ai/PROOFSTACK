import { plansForDisplay, resolveEntitlements } from "@proofcore/billing";
import {
  detectLoginWall,
  hmacSha256Hex,
  VERIFICATION_META_NAME,
  VERIFICATION_WELL_KNOWN,
  withRendererSession,
} from "@proofcore/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AppConfig } from "../env.js";
import { buildPreview, FREE_PREVIEW_LIMIT, maskScanPayload } from "../free-preview.js";
import { quotaErrorFromDecision, quotaErrorFromMeter } from "../http/entitlement-http.js";
import { HttpError } from "../http/errors.js";
import { readBody, requireWorkspace } from "../http/guards.js";
import { pageBody, readPage } from "../http/pagination.js";
import type { AppEnv, Services } from "../http/services.js";
import { recordScanExecution } from "../scan-execution.js";
import { askPerson } from "../scan-question.js";
import {
  ALLOW_PRIVATE_SCANS,
  type AskLogin,
  compareScans,
  executeScan,
  findingKey,
  loginOutcome,
  type PageFinding,
  runScan,
  scanFindings,
  scannable,
} from "../scan-service.js";
import type { ScanJobRecord, ScanJobStatus } from "../store/app-store.js";
import { visitPlanner } from "../visit-planner.js";
import { recordScanAnalysis } from "./analyses.js";

/**
 * Decides whether this scan is a free analysis.
 *
 * A workspace with a paid subscription runs as before, metered against its plan. Anyone
 * else gets two single-page analyses per person, reported at 60 %. Returns true for a
 * free analysis; throws when the person has none left or asks for a crawl or a login,
 * which only the paid analysis includes.
 */
async function freeAnalysisGate(
  services: Services,
  userId: string,
  workspaceId: string,
  body: { crawl?: unknown; login?: unknown }
): Promise<{ isFree: boolean; release: () => Promise<void> }> {
  const effective = await resolveEntitlements(services.billing, workspaceId, services.clock());
  if (effective.entitled) return { isFree: false, release: async () => undefined };
  if (body.crawl !== undefined || body.login !== undefined) {
    throw new HttpError(
      403,
      "plan_required",
      "L'analyse gratuite porte sur une seule page, sans connexion ni exploration du site. Un abonnement donne accès à l'analyse complète."
    );
  }
  const reservation = await services.store.reserveFreePreview(
    userId,
    FREE_PREVIEW_LIMIT,
    services.clock()
  );
  if (!reservation.allowed) {
    // Free is an internal state, not a plan a person can buy. Offer the cheapest
    // *purchasable* plan instead of pointing at a catalogue entry that no longer exists.
    const cheapest = plansForDisplay().find((plan) => plan.publiclyAvailable && plan.active)?.key;
    throw new HttpError(
      403,
      "free_analysis_used",
      `Vous avez utilisé vos ${FREE_PREVIEW_LIMIT} analyses gratuites. Un abonnement donne accès à l'analyse complète.`,
      {
        limit: FREE_PREVIEW_LIMIT,
        used: reservation.used,
        ...(cheapest ? { requiredPlanKey: cheapest } : {}),
      }
    );
  }
  return {
    isFree: true,
    release: () => services.store.releaseFreePreview(userId),
  };
}

/**
 * One durable fixed-window limit, shared by every isolate.
 *
 * The old `RateLimiter` was a Map in one isolate: a cold start reset it, and ten
 * concurrent scans landed in ten maps. This writes the counter to the same store the
 * rest of the request uses, so the limit is the same on the Worker and the Node server.
 */
async function enforceHourlyLimit(
  services: Services,
  c: { header: (name: string, value: string) => void },
  input: { scope: string; key: string; limit: number; code: string; message: string }
): Promise<void> {
  const now = services.clock();
  const hit = await services.store.hitRateLimit({
    scope: input.scope,
    key: input.key,
    windowMs: 60 * 60_000,
    now,
  });
  if (hit.count <= input.limit) return;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((Date.parse(hit.resetAt) - now.getTime()) / 1000)
  );
  c.header("Retry-After", String(retryAfterSeconds));
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  throw new HttpError(429, input.code, `${input.message} Réessayez dans ${minutes} min.`, {
    retryAfterSeconds,
  });
}

/**
 * Scanning a URL from the app.
 *
 * This exists because the CLI is not always where the person is: a link a customer sends
 * you, a competitor's page, a staging URL. Paste it, get the four families that can be
 * judged from a page — FAIL, CLEAN, WORLD, EXIT — and ask the AI to interpret them.
 *
 * Three constraints are not negotiable here:
 *
 *   1. **No SSRF.** The Worker runs inside Cloudflare's network; a request to
 *      `169.254.169.254` or an internal host is an escape attempt. `assertScannableUrl`
 *      refuses those, and the scan re-validates every redirect hop.
 *   2. **Liveness reads are not free.** Scans are metered per workspace and rate-limited
 *      per caller, because one workspace cannot turn the API into a load generator.
 *   3. **Localhost is the CLI's job.** The Worker cannot reach it, and pretending otherwise
 *      would produce a timeout that looks like a broken site. The error says so.
 *
 * FLOW is deliberately absent: it needs the product's own checkout endpoint, and a page
 * scan cannot stand in for it without lying about what was verified.
 *
 * `allowPrivateScans` is the one exemption, and it exists for the end-to-end suite: it
 * points the scanner at a fixture it serves on localhost, so a scan test never depends on
 * the internet. Outside `NODE_ENV=test` the exemption is ignored, so a deployment cannot
 * be talked into scanning its own network.
 */

/**
 * An absolute http(s) address.
 *
 * A relative login endpoint would be resolved against the API origin — the Worker itself —
 * so a real password would be posted to our own host. The scheme is pinned as well, so
 * `file:` or `javascript:` never reach the fetch.
 */
const absoluteHttpUrl = z
  .string()
  .min(4)
  .max(2000)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "L'adresse de connexion doit être une URL http(s) absolue.");

const loginSchema = z
  .object({
    /** The page holding the form, or the JSON endpoint when the site is an API. */
    url: absoluteHttpUrl,
    /** A username is a valid identifier too: do not force an email shape on a login. */
    email: z.string().min(1).max(320),
    password: z.string().min(1).max(200),
    /** The form's action, when it cannot be read from the page (a SPA, a separate host). */
    endpoint: absoluteHttpUrl.optional(),
    /** A page that requires the session: the proof the login worked. */
    verifyUrl: absoluteHttpUrl.optional(),
    emailField: z.string().min(1).max(60).optional(),
    passwordField: z.string().min(1).max(60).optional(),
    /** Extra fields a multi-tenant login wants (tenant, domain). Never logged. */
    extraFields: z.record(z.string().max(60), z.string().max(200)).optional(),
  })
  .strict();

/** An answer to a question of the running scan: sealed in the browser, or declined. */
const answerSchema = z.union([
  z.object({ skip: z.literal(true) }).strict(),
  z
    .object({
      publicKey: z.string().min(1).max(200),
      iv: z.string().min(1).max(40),
      data: z.string().min(1).max(12_000),
    })
    .strict(),
]);

const crawlSchema = z
  .object({
    maxPages: z.number().int().min(1).max(2000).optional(),
    // Optional on purpose: no depth budget means "read the site's reachable pages",
    // bounded by maxPages rather than by an arbitrary number of link hops.
    maxDepth: z.number().int().min(0).optional(),
    pathPrefix: z.string().max(200).optional(),
    allowExternal: z.boolean().optional(),
  })
  .strict();

const loginCheckSchema = z
  .object({
    workspaceId: z.string().min(1),
    url: z.string().min(4).max(2000),
  })
  .strict();

const scanSchema = z
  .object({
    workspaceId: z.string().min(1),
    url: z.string().min(4).max(2000),
    /** Credentials for a page behind a login. Used for the request only, never stored. */
    headers: z.record(z.string().max(80), z.string().max(2000)).optional(),
    /** An account created for the audit, so the scan sees the product behind its login. */
    login: loginSchema.optional(),
    /** The token published on the site; its presence upgrades the report to full detail. */
    ownershipToken: z.string().min(1).max(200).optional(),
    /** Set when the scan is started from a project page, so its result stays with it. */
    projectId: z.string().min(1).max(64).optional(),
    /**
     * Read the site and not just the address. Absent means one page: a crawl is opt-in
     * because it costs the target several dozen requests.
     */
    crawl: crawlSchema.optional(),
    /** The caller can be asked for an account mid-scan. Only the stream can ask. */
    askLogin: z.boolean().optional(),
    /** Run one module, or a few. Absent means every module. */
    modules: z
      .array(z.enum(["fail", "clean", "flow", "world", "exit", "offense"]))
      .min(1)
      .max(6)
      .transform((modules) => [...new Set(modules)])
      .optional(),
  })
  .strict();

/** French number agreement: zero and one take the singular. */
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/**
 * The phases of a whole-site scan that deserve a line of their own: signing in, finding the
 * pages, examining each one. Everything here is a count or a path the engine reported.
 */
export function sitePhase(event: {
  step: string;
  page?: string;
  done?: number;
  total?: number;
  ok?: boolean;
  stage?: string;
}): {
  id: string;
  label: string;
  labelEn: string;
  status: "running" | "done" | "failed";
  detail?: string;
  detailEn?: string;
} | null {
  const path = event.page === undefined ? "" : safePath(event.page);
  if (event.step === "queue") {
    const ahead = event.done ?? 0;
    return {
      id: "queue",
      label: "Attend son tour",
      labelEn: "Waits for its turn",
      status: event.ok ? "done" : "running",
      ...(event.ok
        ? {}
        : ahead === 0
          ? { detail: "Votre scan est le prochain", detailEn: "Your scan is next" }
          : {
              detail: `${plural(ahead, "scan", "scans")} avant le vôtre`,
              detailEn: `${ahead} ${ahead === 1 ? "scan" : "scans"} ahead of yours`,
            }),
    };
  }
  // A sign-in step has its own line in the trail; the phase stays "signing in".
  if (event.step === "login" && event.stage !== undefined) return null;
  if (event.step === "login") {
    const status = event.ok === undefined ? "running" : event.ok ? "done" : "failed";
    return {
      id: "login",
      label: "Se connecte au site",
      labelEn: "Signs in to the site",
      status,
      ...(event.ok === undefined
        ? {}
        : event.ok
          ? { detail: "Session ouverte", detailEn: "Session open" }
          : {
              detail: "Connexion refusée : pour l'instant, seules les pages publiques sont lues",
              detailEn: "Sign-in refused: for now, only the public pages are read",
            }),
    };
  }
  if (event.step === "crawl" && event.done !== undefined) {
    return {
      id: "crawl",
      label: "Cherche les pages du site",
      labelEn: "Looks for the pages of the site",
      status: "running",
      detail: `${path} · ${plural(event.done, "adresse vue", "adresses vues")}`,
      detailEn: `${path} · ${event.done === 1 ? "1 address" : `${event.done} addresses`} seen`,
    };
  }
  // With pictures, the page being shown leads; the measurement itself is much faster.
  if (event.step === "look" && event.done !== undefined) {
    return {
      id: "look",
      label: `Regarde ${path}`,
      labelEn: `Looks at ${path}`,
      status: "running",
      // Pictures are taken while the crawl still finds pages: the total is not known yet.
      ...(event.total === undefined
        ? { detail: `Image ${event.done}`, detailEn: `Picture ${event.done}` }
        : {
            detail: `${event.done} sur ${event.total}`,
            detailEn: `${event.done} of ${event.total}`,
          }),
    };
  }
  if (event.step === "measure" && event.done !== undefined && event.total) {
    const finished = event.done >= event.total;
    return {
      id: "measure",
      label: "Contrôle chaque page",
      labelEn: "Checks every page",
      status: finished ? "done" : "running",
      detail: `${event.done} sur ${event.total}`,
      detailEn: `${event.done} of ${event.total}`,
    };
  }
  return null;
}

/**
 * One entry of the live trail: what the scan did, in the order it did it.
 *
 * The trail is what the window shows step by step — the sign-in page, the form filled,
 * the page reached, then each page opened. An entry names an address of the target
 * (origin and path, never the query, never a user name in the URL) and a title the page
 * wrote itself. It never names a credential: the engine never sends one in an event.
 */
export interface TrailEntry {
  key: string;
  kind: "login" | "page" | "measure";
  status: "running" | "done" | "failed";
  label?: string;
  labelEn?: string;
  url?: string;
  title?: string;
  httpStatus?: number;
  /** For a page: its rank in the crawl, and how many pages are known at that moment. */
  index?: number;
  known?: number;
  done?: number;
  total?: number;
}

export function trailEntry(event: {
  step: string;
  page?: string;
  done?: number;
  total?: number;
  ok?: boolean;
  stage?: string;
  key?: string;
  title?: string | null;
  known?: number;
  status?: number;
}): TrailEntry | null {
  const url = event.page === undefined ? undefined : trailUrl(event.page);
  const path = event.page === undefined ? "" : safePath(event.page);
  const title =
    typeof event.title === "string" && event.title.trim().length > 0
      ? event.title.trim().slice(0, 160)
      : undefined;
  if (event.step === "login" && event.stage !== undefined) {
    const words: Record<string, [string, string]> = {
      open: ["Ouvre la page de connexion", "Opens the sign-in page"],
      fill: [
        "Remplit l'identifiant et le mot de passe (masqués)",
        "Fills in the username and password (masked)",
      ],
      submit: ["Envoie le formulaire", "Submits the form"],
      again: [
        "Le site a fermé la session : se reconnecte",
        "The site closed the session: signs in again",
      ],
      landed: [
        path ? `Connecté : arrive sur ${path}` : "Connecté",
        path ? `Signed in: lands on ${path}` : "Signed in",
      ],
    };
    const said = words[event.stage];
    if (!said) return null;
    return {
      key: `login:${event.stage}`,
      kind: "login",
      status: event.stage === "landed" ? "done" : "running",
      label: said[0],
      labelEn: said[1],
      ...(url === undefined ? {} : { url }),
    };
  }
  if (event.step === "login" && event.ok === false) {
    return {
      key: "login:result",
      kind: "login",
      status: "failed",
      label: "Connexion refusée : pour l'instant, seules les pages publiques sont lues",
      labelEn: "Sign-in refused: for now, only the public pages are read",
    };
  }
  if (event.step === "scan" && event.key !== undefined) {
    return {
      key: event.key,
      kind: "page",
      status: "running",
      label: "Mesure la page demandée",
      labelEn: "Measures the page you asked for",
      ...(url === undefined ? {} : { url }),
    };
  }
  if (event.step === "crawl" && event.key !== undefined && event.done !== undefined) {
    return {
      key: event.key,
      kind: "page",
      status: event.status === 0 ? "failed" : "done",
      label: `Ouvre ${path}`,
      labelEn: `Opens ${path}`,
      ...(url === undefined ? {} : { url }),
      ...(title === undefined ? {} : { title }),
      ...(event.status === undefined || event.status === 0 ? {} : { httpStatus: event.status }),
      index: event.done,
      ...(event.known === undefined ? {} : { known: event.known }),
    };
  }
  if (event.step === "look" && event.key !== undefined) {
    return {
      key: event.key,
      kind: "page",
      status: "running",
      // The same words as when the page was read: now the browser opens it.
      label: `Ouvre ${path}`,
      labelEn: `Opens ${path}`,
      ...(url === undefined ? {} : { url }),
      ...(title === undefined ? {} : { title }),
    };
  }
  if (event.step === "measure" && event.done !== undefined && event.total) {
    return {
      key: "measure",
      kind: "measure",
      status: event.done >= event.total ? "done" : "running",
      label: "Contrôle chaque page",
      labelEn: "Checks every page",
      done: event.done,
      total: event.total,
    };
  }
  return null;
}

/** Origin and path: no query string, no fragment, no user name or password. */
function trailUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return undefined;
  }
}

function safePath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const MAX_SCANS_PER_HOUR = 20;
/** A login probe is one read, but it is still a fetch service: cap it separately. */
const MAX_LOGIN_CHECKS_PER_HOUR = 60;

const correctionSchema = z
  .object({
    state: z.enum(["todo", "in_progress", "fixed", "verify"]),
    note: z.string().max(1000).nullable().optional(),
  })
  .strict();

const CORRECTION_STATES = new Set(["todo", "in_progress", "fixed", "verify"]);

/**
 * A batch is a list of public URLs, never a request to replay with a session.
 *
 * `headers` and `login` are deliberately absent: a queued job outlives the request, and
 * storing a cookie or a password would turn the queue into a credential vault. Batch
 * scanning is therefore a paid, anonymous-target feature.
 */
const scanJobsBody = z
  .object({
    workspaceId: z.string().min(1),
    projectId: z.string().min(1).optional(),
    urls: z.array(z.string().trim().min(1)).min(1).max(1000),
  })
  .strict();

const SCAN_JOB_STATUSES = new Set<ScanJobStatus>([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

function scanJobJson(job: ScanJobRecord): Record<string, unknown> {
  return {
    id: job.id,
    url: job.url,
    host: job.host,
    status: job.status,
    attempts: job.attempts,
    projectId: job.projectId,
    auditId: job.auditId,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    availableAt: job.availableAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.completedAt,
  };
}

/** The last verification of a tracked finding, as the board needs it. */
function verificationOf(state: Record<string, unknown> | undefined) {
  if (!state?.verified_at) return null;
  return {
    at: String(state.verified_at),
    status: state.verified_status ? String(state.verified_status) : null,
    observed: state.verified_observed ? String(state.verified_observed) : null,
    before: state.verified_before ? String(state.verified_before) : null,
    verdict: state.verified_verdict ? String(state.verified_verdict) : null,
  };
}

/**
 * The token an owner publishes to prove a site is theirs.
 *
 * Derived, not stored: `HMAC(secret, label:workspaceId)` answers the same value on every
 * request and from every instance without a table, and nobody without the deployment
 * secret can compute the token of a workspace whose id they only saw in a URL.
 *
 * `OWNERSHIP_SECRET` is the explicit name; `AI_KEYS_SECRET` remains accepted as the legacy
 * name so an installation that already carries it needs no new variable. A local checkout
 * uses a labelled development key; a deployment without a real secret refuses to mint a
 * token instead of deriving one from public data — a forgeable token would be worse than no
 * verification at all.
 */
const VERIFICATION_LABEL = "proofcore-site-verification/v1";
const MIN_SECRET_LENGTH = 32;

function verificationSecret(config: AppConfig): string | null {
  if (
    typeof config.ownershipSecret === "string" &&
    config.ownershipSecret.length >= MIN_SECRET_LENGTH
  ) {
    return config.ownershipSecret;
  }
  // A local checkout has no secret store. A deterministic, clearly-labelled development
  // key keeps site verification testable on loopback, while a deployment (https origin)
  // still refuses to mint a token. A forgeable production token would be worse than none.
  const loopback = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(config.apiOrigin);
  if (config.environment === "development" && loopback) {
    return "proofcore-local-development-ownership-secret";
  }
  return null;
}

async function verificationToken(secret: string, workspaceId: string): Promise<string> {
  // 48 hex characters of the HMAC: 192 bits, as hard to guess as a session token, and short
  // enough to paste into a meta tag.
  const digest = await hmacSha256Hex(secret, `${VERIFICATION_LABEL}:${workspaceId}`);
  return `pcv_${digest.slice(0, 48)}`;
}

/** The names the interface gives the modules, for the steps a person reads. */
const MODULE_WORD = {
  world: "international",
  flow: "achat et parcours",
  exit: "données récupérables",
  fail: "sécurité",
  clean: "qualité de la page",
  offense: "surface exposée",
} as const;

export function auditRoutes(services: Services): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Asked before a scan when the person has not offered credentials yet. It reads one page
  // and reports what kind of login it found; it never submits anything and never stores the
  // target. A separate limiter keeps it from becoming a general-purpose fetch proxy.
  app.post("/audits/login-check", async (c) => {
    const user = c.get("user");
    await enforceHourlyLimit(services, c, {
      scope: "audit_login_check",
      key: user.id,
      limit: MAX_LOGIN_CHECKS_PER_HOUR,
      code: "login_check_rate_limited",
      message: "Trop de vérifications de connexion sur cette heure.",
    });

    const body = await readBody(c, loginCheckSchema);
    await requireWorkspace(c, services, body.workspaceId);
    let target: URL;
    try {
      target = scannable(body.url.trim());
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        "url_not_scannable",
        error instanceof Error ? error.message : "This URL cannot be scanned."
      );
    }
    try {
      const login = await withRendererSession(services.renderer, (renderer) =>
        detectLoginWall(target.toString(), {
          timeoutMs: 10_000,
          allowPrivate: ALLOW_PRIVATE_SCANS,
          ...(renderer === undefined ? {} : { renderer }),
        })
      );
      return c.json({ login });
    } catch (error) {
      throw new HttpError(
        502,
        "login_check_failed",
        `Could not read ${target.hostname}: ${
          error instanceof Error ? error.message : "unknown error"
        }`
      );
    }
  });

  app.post("/audits/questions/:id", async (c) => {
    const user = c.get("user");
    const body = await readBody(c, answerSchema);
    const accepted = await services.store.answerScanQuestion(
      c.req.param("id"),
      user.id,
      JSON.stringify(body),
      services.clock().toISOString()
    );
    if (!accepted) {
      throw new HttpError(
        404,
        "question_closed",
        "Ce scan n'attend plus de réponse. Relancez-le pour vous connecter au site."
      );
    }
    return c.json({ ok: true });
  });

  app.post("/audits", async (c) => {
    const user = c.get("user");
    await enforceHourlyLimit(services, c, {
      scope: "audit_scan",
      key: user.id,
      limit: MAX_SCANS_PER_HOUR,
      code: "scan_rate_limited",
      message: "Trop de scans sur cette heure.",
    });

    const body = await readBody(c, scanSchema);
    const { workspace, role } = await requireWorkspace(c, services, body.workspaceId);
    if (role === "viewer") {
      throw new HttpError(
        403,
        "insufficient_role",
        "Viewers cannot start a scan. Ask for member rights."
      );
    }
    // Decided and reserved before any work: a free analysis is one page, at 60 %, twice
    // per person. The reservation is atomic, so two concurrent requests cannot both take
    // the last slot.
    const free = await freeAnalysisGate(services, user.id, workspace.id, body);
    const isFree = free.isFree;

    let stored = false;
    try {
      const outcome = await executeScan(services, {
        user,
        workspace,
        body,
        source: "WEB",
        isFree,
        onStored: () => {
          stored = true;
        },
      });
      return c.json(outcome, 201);
    } catch (error) {
      // A failed scan, a refused project or a URL that cannot be read must not spend a
      // free analysis. Once the report is stored, the reservation is earned.
      if (!stored) await free.release();
      throw error;
    }
  });

  /**
   * The token an owner publishes to prove a site is theirs.
   *
   * Search consoles settled this pattern: a meta tag or a well-known file, checked by the
   * scanner. It is the only proof that does not depend on believing the caller, which is why
   * it is what unlocks the exact locations of a finding.
   */
  /**
   * The same scan, with the phases the server actually performs.
   *
   * The regular POST is one request and one response; this route exists because "reading
   * the page" and "comparing with the previous scan" are real, separable steps. Each
   * event is emitted after the work it describes has started or finished — there is no
   * timer pretending a phase is running. The final event carries the scan and comparison.
   */
  app.post("/audits/stream", async (c) => {
    const user = c.get("user");
    await enforceHourlyLimit(services, c, {
      scope: "audit_scan",
      key: user.id,
      limit: MAX_SCANS_PER_HOUR,
      code: "scan_rate_limited",
      message: "Trop de scans sur cette heure.",
    });
    const body = await readBody(c, scanSchema);
    const { workspace, role } = await requireWorkspace(c, services, body.workspaceId);
    if (role === "viewer") {
      throw new HttpError(
        403,
        "insufficient_role",
        "Viewers cannot start a scan. Ask for member rights."
      );
    }
    const free = await freeAnalysisGate(services, user.id, workspace.id, body);
    const isFree = free.isFree;
    if (body.projectId && !(await services.store.getProject(workspace.id, body.projectId))) {
      await free.release();
      throw new HttpError(404, "project_not_found", "No project with this id in this workspace.");
    }
    const previous = body.projectId
      ? (await services.store.latestPageAudits(workspace.id, body.projectId, 1))[0]
      : undefined;

    const auditId = `aud_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const gate = isFree
      ? { allowed: true as const }
      : await services.meter.authorize({
          workspaceId: workspace.id,
          check: { key: "monthly_ai_audits", requested: 1 },
          subjectId: auditId,
          quantity: 0,
        });
    if (!gate.allowed && "decision" in gate) {
      await free.release();
      throw quotaErrorFromDecision(gate.decision, "AI-audit");
    }

    let target: URL;
    try {
      target = scannable(body.url.trim());
    } catch (error) {
      await free.release();
      if (error instanceof HttpError) throw error;
      throw new HttpError(
        400,
        "url_not_scannable",
        error instanceof Error ? error.message : "This URL cannot be scanned."
      );
    }

    // A proxy that buffers would deliver the live view all at once, at the end.
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      let gone = false;
      stream.onAbort(() => {
        gone = true;
      });
      // A quiet minute (a slow page, a person looking for a password) must not look like a
      // dead connection to the proxies in between.
      const pulse = setInterval(() => {
        void stream.writeSSE({ data: '{"type":"pulse"}' }).catch(() => undefined);
      }, 15_000);
      const emit = async (payload: unknown) => {
        await stream.writeSSE({ data: JSON.stringify(payload) });
      };
      const step = async (
        id: string,
        label: string,
        status: "running" | "done" | "failed",
        detail?: string
      ) => emit({ type: "step", id, label, status, ...(detail ? { detail } : {}) });

      /** Ask for an account once the public pages are read; `null` keeps to those. */
      const askLogin: AskLogin = async (question) => {
        const asked = await askPerson(services.store, user.id, services.clock);
        await emit({
          type: "question",
          id: asked.id,
          publicKey: asked.publicKey,
          login: {
            detected: true,
            loginUrl: question.loginUrl,
            emailField: question.emailField,
            passwordField: question.passwordField,
          },
          refused: question.refused,
          publicPages: question.publicPages,
        });
        const answer = loginSchema.safeParse(await asked.answer(() => gone));
        await emit({ type: "question_closed", id: asked.id });
        if (!answer.success) return null;
        try {
          for (const address of [answer.data.url, answer.data.endpoint, answer.data.verifyUrl]) {
            if (address) scannable(address);
          }
        } catch {
          // An address our network must not reach: the scan stays on the public pages.
          return null;
        }
        return answer.data;
      };

      let stored = false;
      let closePhases = async (_status: "done" | "failed") => {};
      try {
        const scanStartedAt = services.clock().toISOString();
        await emit({ type: "start", browser: services.renderer?.visit !== undefined });
        await step("request", "Adresse acceptée", "done");
        const chosen = (body.modules ?? []).map((module) => MODULE_WORD[module]);
        const fetchLabel =
          chosen.length > 0
            ? `Lecture de ${target.hostname} : ${chosen.join(", ")}`
            : `Lecture de ${target.hostname}, tous les contrôles`;
        await step("fetch", fetchLabel, "running");
        // Each phase below is emitted when the engine actually reaches it: a crawl that takes
        // four seconds shows four seconds of real work, not a timer filling the gap.
        const plan = services.renderer?.visit
          ? await visitPlanner(services, { workspaceId: workspace.id, userId: user.id })
          : undefined;
        const phases = new Map<string, NonNullable<ReturnType<typeof sitePhase>>>();
        /** The engine has answered, or failed: no phase of it is still running. */
        closePhases = async (status: "done" | "failed") => {
          for (const phase of phases.values()) {
            await emit({
              type: "step",
              ...phase,
              status,
              ...(phase.id === "look"
                ? { label: "Regarde les pages", labelEn: "Looks at the pages" }
                : {}),
            }).catch(() => undefined);
          }
          phases.clear();
        };
        const run = await (services.scanEngine ?? runScan)(
          body,
          target,
          (event) => {
            const entry = trailEntry(event);
            if (entry) void emit({ type: "trail", ...entry }).catch(() => undefined);
            const own = sitePhase(event);
            // Anything else is part of reading the page, a line already on screen.
            if (!own) return;
            if (own.status === "running") phases.set(own.id, own);
            else phases.delete(own.id);
            void emit({ type: "step", ...own }).catch(() => undefined);
          },
          services.renderer,
          {
            ...(plan === undefined ? {} : { plan }),
            onStep: (gesture) =>
              emit({
                type: "step",
                id: gesture.id,
                module: gesture.module,
                status: gesture.status,
                label: gesture.label.fr,
                labelEn: gesture.label.en,
                // The free report withholds part of the results; a gesture's outcome would
                // give them away before the report does.
                ...(gesture.detail && !isFree
                  ? { detail: gesture.detail.fr, detailEn: gesture.detail.en }
                  : {}),
              }).catch(() => undefined),
            onView: (view) => {
              void emit({ type: "view", ...view }).catch(() => undefined);
            },
          },
          body.askLogin && body.crawl && !isFree ? askLogin : undefined
        );
        await closePhases("done");
        const fullResult = run.result;
        const report = isFree ? buildPreview(fullResult) : fullResult;
        const preview = isFree ? (report as ReturnType<typeof buildPreview>).preview : null;
        // Ce que cette analyse a le droit de montrer. Une analyse gratuite n'enregistre que
        // sa part visible : garder le rapport complet la rendait lisible par l'historique,
        // le rapport et les constats, et le masque de l'écran ne servait plus à rien.
        const result = fullResult;
        const visible = isFree ? (report as typeof fullResult) : fullResult;
        await step(
          "fetch",
          fetchLabel,
          "done",
          "HTTP " +
            result.status +
            " · " +
            Math.round(result.bytes / 1024) +
            " kB · " +
            result.durationMs +
            " ms" +
            (run.site === null
              ? ""
              : ` · ${run.site.site.pages.filter((page) => page.measured).length} page(s) mesurée(s)`)
        );

        await step("verdict", "Tri des résultats", "running");
        const failed = visible.findings.filter((item) => item.status === "FAIL").length;
        const warnings = visible.findings.filter((item) => item.status === "WARN").length;
        const worstVerdict = failed > 0 ? "fail" : warnings > 0 ? "warnings" : "pass";
        await step(
          "verdict",
          "Tri des résultats",
          "done",
          `${plural(failed, "échec", "échecs")}, ${plural(warnings, "alerte", "alertes")}`
        );

        await step("save", "Enregistrement du rapport", "running");
        const metered = isFree
          ? { reason: "recorded" as const }
          : await services.meter.meter({
              workspaceId: workspace.id,
              kind: "ai_audit",
              subjectId: auditId,
              quantity: 1,
              at: services.clock(),
            });
        if (metered.reason === "quota_exhausted") {
          throw quotaErrorFromMeter(metered, "AI-audit");
        }
        const id = auditId;
        await services.store.createPageAudit({
          id,
          workspaceId: workspace.id,
          createdBy: user.id,
          url: result.url,
          finalUrl: result.finalUrl,
          status: result.status,
          // The time the person waited, visit included; the page alone is in the payload.
          durationMs: result.totalDurationMs,
          worstVerdict,
          failed,
          warnings,
          payload: JSON.stringify({
            ...visible,
            ...(run.site === null
              ? {}
              : {
                  site: run.site.site,
                  scores: run.site.scores,
                  score: run.site.score,
                  login: loginOutcome(run.site.login),
                  ...(run.site.session === undefined ? {} : { session: run.site.session }),
                }),
          }),
          ownership: result.ownership,
          redacted: result.redacted,
          projectId: body.projectId ?? null,
          freePreview: isFree,
        });
        stored = true;

        // Le flux est le même scan, donc il doit laisser les mêmes traces que la requête
        // unique : une exécution, un run facturé, une analyse. Sans ce bloc, un scan lancé
        // depuis l'écran qui parle en étapes n'apparaissait ni dans l'historique ni dans le
        // compteur de runs, et les tableaux de bord disaient « rien n'a tourné ».
        const execution = await recordScanExecution(services, {
          auditId: id,
          workspaceId: workspace.id,
          projectId: body.projectId ?? null,
          url: result.url,
          startedAt: scanStartedAt,
          endedAt: services.clock().toISOString(),
          result: { ...visible, durationMs: result.totalDurationMs },
          freePreview: isFree,
        });
        const runMeter = await services.meter.meter({
          workspaceId: workspace.id,
          kind: "test_run",
          subjectId: execution.runId,
          quantity: 1,
          at: services.clock(),
        });
        if (runMeter.reason === "quota_exhausted") {
          // Le run existe et l'historique le montre ; le quota ne peut pas l'annuler.
          await services.meter.meter({
            workspaceId: workspace.id,
            kind: "test_run",
            subjectId: execution.runId,
            quantity: 1,
            countable: false,
            at: services.clock(),
          });
        }

        await recordScanAnalysis(services, {
          auditId: id,
          workspaceId: workspace.id,
          projectId: body.projectId ?? null,
          createdBy: user.id,
          url: result.url,
          source: "WEB",
          startedAt: scanStartedAt,
          endedAt: services.clock().toISOString(),
          runId: execution.runId,
          modules: visible.findings.map((item) => String(item.module)),
          ...(run.site === null
            ? {}
            : {
                pages: {
                  discovered: run.site.site.pages.length + run.site.site.skipped.length,
                  scanned: run.site.site.pages.filter((page) => page.measured).length,
                },
              }),
          environment: "production",
          result: {
            failed,
            warnings,
            passed: visible.findings.filter((item) => item.status === "PASS").length,
            httpStatus: result.status,
          },
          freePreview: isFree,
        });

        let comparison: ReturnType<typeof compareScans> | null = null;
        if (body.projectId && previous) {
          comparison = compareScans(
            String(previous.id),
            Number(previous.free_preview ?? 0)
              ? maskScanPayload(JSON.parse(String(previous.payload)))
              : JSON.parse(String(previous.payload)),
            id,
            visible
          );
          const tracked = new Map(
            (await services.store.listAuditFindingStates(workspace.id, body.projectId)).map(
              (row) => [
                String(row.finding_key),
                {
                  state: String(row.state),
                  note: row.note ? String(row.note) : null,
                },
              ]
            )
          );
          for (const item of comparison.resolved) {
            const current = tracked.get(item.key);
            if (current?.state === "todo" || current?.state === "in_progress") {
              await services.store.setAuditFindingState({
                workspaceId: workspace.id,
                projectId: body.projectId,
                findingKey: item.key,
                state: "verify",
                note: current.note,
              });
            }
          }
        }
        await step(
          "save",
          "Enregistrement du rapport",
          "done",
          comparison
            ? `${plural(comparison.counts.resolved, "point corrigé", "points corrigés")}, ${comparison.counts.persisting} toujours ouverts, ${plural(comparison.counts.appeared, "nouveau", "nouveaux")}`
            : "Premier rapport pour ce site"
        );
        await emit({
          type: "result",
          audit: {
            id,
            projectId: body.projectId ?? null,
            ...report,
            // The UI renders the site section and the login outcome from this event, not
            // from the stored row: omit them and a crawl looks like a single-page scan.
            ...(run.site === null
              ? {}
              : {
                  site: run.site.site,
                  scores: run.site.scores,
                  score: run.site.score,
                  login: loginOutcome(run.site.login),
                  ...(run.site.session === undefined ? {} : { session: run.site.session }),
                }),
          },
          ...(preview ? { preview } : {}),
          comparison,
        });
      } catch (error) {
        await closePhases("failed");
        if (!stored) await free.release();
        const status = error instanceof HttpError ? error.status : 502;
        const code = error instanceof HttpError ? error.code : "scan_failed";
        await emit({
          type: "error",
          status,
          code,
          message: error instanceof Error ? error.message : "The scan could not run.",
        });
      } finally {
        clearInterval(pulse);
      }
    });
  });

  app.get("/audits/verification-token", async (c) => {
    const { workspace, role } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    if (role === "viewer") {
      throw new HttpError(
        403,
        "insufficient_role",
        "Viewers cannot manage site verification. Ask for member rights."
      );
    }
    const secret = verificationSecret(services.config);
    if (!secret) {
      throw new HttpError(
        503,
        "verification_unavailable",
        "La vérification de propriété n'est pas configurée sur ce serveur. Un opérateur doit définir OWNERSHIP_SECRET (32 caractères minimum). AI_KEYS_SECRET reste accepté comme ancien nom."
      );
    }
    const token = await verificationToken(secret, workspace.id);
    return c.json({
      token,
      metaTag: `<meta name="${VERIFICATION_META_NAME}" content="${token}">`,
      wellKnownContent: token,
      wellKnownPath: VERIFICATION_WELL_KNOWN,
      instructions: `Publiez l'un des deux sur le site, puis relancez le scan : la balise ci-dessus dans le <head>, ou exactement ce jeton comme contenu de ${VERIFICATION_WELL_KNOWN}. Le jeton est propre à cet espace de travail et ne change pas : tant qu'il est publié, les scans de ce site montrent les emplacements exacts. Sans lui, le rapport reste flouté.`,
    });
  });

  app.get("/audits", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const page = readPage(c);
    const projectId = c.req.query("projectId") || null;
    // A project id that is not in this workspace is a 404, not an empty list: an empty list
    // would read as "this project has no scans" when the id may belong to someone else.
    if (projectId && !(await services.store.getProject(workspace.id, projectId))) {
      throw new HttpError(404, "project_not_found", "No project with this id in this workspace.");
    }
    const { rows, total } = await services.store.listPageAudits(workspace.id, {
      ...page,
      projectId,
    });
    return c.json(
      pageBody(
        rows.map((row) => ({
          id: String(row.id),
          url: String(row.url),
          finalUrl: String(row.final_url),
          status: Number(row.status),
          durationMs: Number(row.duration_ms),
          worstVerdict: String(row.worst_verdict),
          failed: Number(row.failed),
          warnings: Number(row.warnings),
          ownership: String(row.ownership ?? "unverified"),
          redacted: Boolean(Number(row.redacted ?? 1)),
          projectId: row.project_id ? String(row.project_id) : null,
          createdAt: String(row.created_at),
        })),
        total,
        page
      )
    );
  });

  /**
   * Queue scans instead of holding the request open.
   *
   * A target that cannot be scanned is refused at enqueue time, not later in a worker:
   * a job that can never succeed should never occupy a queue slot. The response is 202
   * with one job per URL; the report appears under the job's `auditId` when it finishes.
   */
  app.post("/audits/jobs", async (c) => {
    if (!services.config.scanQueueEnabled) {
      throw new HttpError(
        503,
        "scan_queue_unavailable",
        "Cette instance ne traite pas de file de scans. Utilisez le serveur qui possède la base."
      );
    }
    const body = await readBody(c, scanJobsBody);
    const user = c.get("user");
    const { workspace } = await requireWorkspace(c, services, body.workspaceId);
    const effective = await resolveEntitlements(services.billing, workspace.id, services.clock());
    if (!effective.entitled) {
      throw new HttpError(
        403,
        "plan_required",
        "La file de scans est réservée aux abonnements. L'analyse gratuite reste une page à la fois."
      );
    }
    if (body.projectId && !(await services.store.getProject(workspace.id, body.projectId))) {
      throw new HttpError(404, "project_not_found", "No project with this id in this workspace.");
    }
    if (body.urls.length > services.config.scanQueueBatchSize) {
      throw new HttpError(
        400,
        "batch_too_large",
        `One batch accepts at most ${services.config.scanQueueBatchSize} URLs.`
      );
    }
    const targets: string[] = [];
    for (const raw of body.urls) {
      try {
        targets.push(scannable(raw).toString());
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(
          400,
          "url_not_scannable",
          error instanceof Error ? error.message : "This URL cannot be scanned."
        );
      }
    }
    // The same URL twice in one batch is one job: duplicate work helps nobody.
    const urls = [...new Set(targets)];
    const active = await services.store.countScanJobs({
      statuses: ["queued", "running"],
    });
    if (active + urls.length > services.config.scanQueueLimit) {
      c.header("Retry-After", "60");
      throw new HttpError(
        503,
        "scan_queue_full",
        "La file de scans est pleine. Réessayez dans une minute.",
        { limit: services.config.scanQueueLimit, active }
      );
    }
    const mine = await services.store.countScanJobs({
      workspaceId: workspace.id,
      statuses: ["queued", "running"],
    });
    if (mine + urls.length > services.config.scanQueuePerWorkspace) {
      c.header("Retry-After", "60");
      throw new HttpError(
        429,
        "scan_queue_workspace_full",
        `Ce workspace a déjà ${services.config.scanQueuePerWorkspace} scans en attente.`,
        { limit: services.config.scanQueuePerWorkspace, active: mine }
      );
    }
    const jobs = await services.store.enqueueScanJobs({
      workspaceId: workspace.id,
      createdBy: user.id,
      projectId: body.projectId ?? null,
      urls,
    });
    return c.json({ jobs: jobs.map(scanJobJson), accepted: jobs.length }, 202);
  });

  app.get("/audits/jobs", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const page = readPage(c);
    const requested = c.req.query("status");
    if (requested !== undefined && !SCAN_JOB_STATUSES.has(requested as ScanJobStatus)) {
      throw new HttpError(400, "invalid_status", "Unknown scan job status.");
    }
    const { rows, total } = await services.store.listScanJobs(workspace.id, {
      ...page,
      status: (requested as ScanJobStatus | undefined) ?? null,
    });
    return c.json(pageBody(rows.map(scanJobJson), total, page));
  });

  app.get("/audits/jobs/:jobId", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const job = await services.store.getScanJob(workspace.id, c.req.param("jobId"));
    if (!job) throw new HttpError(404, "scan_job_not_found", "No scan job with this id.");
    const audit =
      job.auditId === null ? null : await services.store.getPageAudit(workspace.id, job.auditId);
    return c.json({
      job: scanJobJson(job),
      ...(audit
        ? {
            audit: {
              id: String(audit.id),
              createdAt: String(audit.created_at),
              ownership: String(audit.ownership ?? "unverified"),
              redacted: Boolean(Number(audit.redacted ?? 1)),
              projectId: audit.project_id ? String(audit.project_id) : null,
              result: Number(audit.free_preview ?? 0)
                ? maskScanPayload(JSON.parse(String(audit.payload)))
                : JSON.parse(String(audit.payload)),
            },
          }
        : {}),
    });
  });

  app.delete("/audits/jobs/:jobId", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const job = await services.store.getScanJob(workspace.id, c.req.param("jobId"));
    if (!job) throw new HttpError(404, "scan_job_not_found", "No scan job with this id.");
    if (job.status === "running") {
      throw new HttpError(
        409,
        "scan_job_running",
        "This scan is already running and cannot be stopped safely."
      );
    }
    if (job.status !== "queued") {
      throw new HttpError(409, "scan_job_not_cancellable", "This scan job is already finished.");
    }
    const cancelled = await services.store.cancelScanJob({
      workspaceId: workspace.id,
      id: job.id,
    });
    if (!cancelled) {
      throw new HttpError(409, "scan_job_not_cancellable", "This scan job just finished.");
    }
    return c.json({ job: scanJobJson(cancelled) });
  });

  app.get("/audits/:auditId", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const row = await services.store.getPageAudit(workspace.id, c.req.param("auditId"));
    if (!row) throw new HttpError(404, "audit_not_found", "No scan with this id.");
    const stored = JSON.parse(String(row.payload));
    // A free scan keeps only the part it shows. A row written before that rule still holds
    // the full report, so the mask is applied on read as well.
    const result = Number(row.free_preview ?? 0) ? maskScanPayload(stored) : stored;
    return c.json({
      id: String(row.id),
      createdAt: String(row.created_at),
      // Restated next to the report so a client does not have to infer from the payload
      // whether the detail it is about to display is complete.
      ownership: String(row.ownership ?? "unverified"),
      redacted: Boolean(Number(row.redacted ?? 1)),
      freePreview: Boolean(Number(row.free_preview ?? 0)),
      projectId: row.project_id ? String(row.project_id) : null,
      result,
    });
  });

  /**
   * The correction board of a project: the findings of its latest scan, each with the
   * workflow state a person gave it, plus findings that disappeared since the scan before.
   */
  app.get("/projects/:projectId/corrections", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const project = await services.store.getProject(workspace.id, c.req.param("projectId"));
    if (!project) throw new HttpError(404, "project_not_found", "Project not found.");

    const audits = await services.store.latestPageAudits(workspace.id, project.id, 2);
    const stateRows = await services.store.listAuditFindingStates(workspace.id, project.id);
    const states = new Map(stateRows.map((row) => [String(row.finding_key), row]));
    const latest = audits[0];
    if (!latest) {
      return c.json({ auditId: null, items: [], comparison: null });
    }

    const latestStored = JSON.parse(String(latest.payload));
    const latestPayload = Number(latest.free_preview ?? 0)
      ? maskScanPayload(latestStored)
      : latestStored;
    const latestFindings = scanFindings(latestPayload);
    const latestKeys = new Set(latestFindings.map(findingKey));
    const items = latestFindings.map((item) => {
      const key = findingKey(item);
      const state = states.get(key);
      return {
        ...item,
        key,
        present: true,
        state: state ? String(state.state) : "todo",
        note: state?.note ? String(state.note) : null,
        updatedAt: state?.updated_at ? String(state.updated_at) : null,
        verification: verificationOf(state),
      };
    });

    // A finding that vanished is still part of the correction board when someone tracked
    // it. Showing it is what lets them confirm "fixed" instead of guessing.
    const previous = audits[1];
    if (previous) {
      const previousStored = JSON.parse(String(previous.payload));
      const previousPayload = Number(previous.free_preview ?? 0)
        ? maskScanPayload(previousStored)
        : previousStored;
      for (const item of scanFindings(previousPayload)) {
        const key = findingKey(item);
        if (latestKeys.has(key)) continue;
        const state = states.get(key);
        if (!state) continue;
        items.push({
          ...item,
          key,
          present: false,
          state: String(state.state),
          note: state.note ? String(state.note) : null,
          updatedAt: state.updated_at ? String(state.updated_at) : null,
          verification: verificationOf(state),
        });
      }
    }

    return c.json({
      auditId: String(latest.id),
      scannedAt: String(latest.created_at),
      items,
      comparison: previous
        ? compareScans(
            String(previous.id),
            Number(previous.free_preview ?? 0)
              ? maskScanPayload(JSON.parse(String(previous.payload)))
              : JSON.parse(String(previous.payload)),
            String(latest.id),
            latestPayload
          )
        : null,
    });
  });

  /**
   * Re-checks one finding against the live site, now.
   *
   * A correction is only corrected once the site says so, and waiting for the next full
   * scan means re-measuring 45 controls to learn one answer. This endpoint reads the page
   * again, picks the same `module:id` out of the fresh report, and records what it saw
   * next to what it saw before. It does not create an audit row (it is not a new
   * baseline) and does not consume the monthly audit quota.
   *
   * The verdict is a fact about one request: `fixed` means the control now passes, not
   * that the product is secure.
   */
  app.post("/projects/:projectId/corrections/:key/verify", async (c) => {
    const { workspace, role } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    if (role === "viewer") {
      throw new HttpError(
        403,
        "insufficient_role",
        "Viewers cannot verify a correction. Ask for member rights."
      );
    }
    const project = await services.store.getProject(workspace.id, c.req.param("projectId"));
    if (!project) throw new HttpError(404, "project_not_found", "Project not found.");

    await enforceHourlyLimit(services, c, {
      scope: "audit_verify",
      key: workspace.id,
      limit: MAX_SCANS_PER_HOUR,
      code: "scan_rate_limited",
      message: "Trop de vérifications sur cette heure.",
    });

    const key = c.req.param("key");
    const audits = await services.store.latestPageAudits(workspace.id, project.id, 1);
    const latest = audits[0];
    if (!latest) {
      throw new HttpError(
        404,
        "no_scan",
        "This project has no scan yet. Scan it once before verifying a correction."
      );
    }
    const payload = JSON.parse(String(latest.payload)) as { url?: string; finalUrl?: string };
    const before = scanFindings(payload).find((item) => findingKey(item) === key);
    if (!before) {
      throw new HttpError(
        404,
        "finding_not_current",
        `${key} is not a finding of the project's latest scan. Re-scan the project first.`
      );
    }

    // Verifying a control that already passes answers nothing, and verifying a skipped one
    // would produce a misleading "still present". Refuse with the action that makes sense.
    if (before.status !== "FAIL" && before.status !== "WARN") {
      throw new HttpError(
        409,
        "nothing_to_verify",
        `${key} is ${before.status} on the latest scan: there is no defect to re-check. Fix the site and run a new scan.`
      );
    }

    const recorded = payload.finalUrl ?? payload.url;
    if (typeof recorded !== "string" || recorded.length === 0) {
      // A stored scan without its URL cannot be re-read. Say so with the action that fixes
      // it rather than failing with a bare parse error.
      throw new HttpError(
        409,
        "scan_url_missing",
        "This scan did not record the URL it read. Run a new scan on the project, then verify again."
      );
    }
    let target: URL;
    try {
      target = new URL(recorded);
    } catch {
      throw new HttpError(
        409,
        "scan_url_invalid",
        `This scan recorded an unusable URL (${recorded.slice(0, 120)}). Run a new scan on the project.`
      );
    }
    let after: PageFinding | undefined;
    let failure: string | null = null;
    try {
      const fresh = await services.scan(target.toString(), {
        allowPrivate: ALLOW_PRIVATE_SCANS,
        maxBytes: 1_500_000,
        timeoutMs: 15_000,
        ownershipHint: "remote",
        light: true,
      });
      after = scanFindings(fresh).find((item) => findingKey(item) === key);
    } catch (error) {
      // The site could not be read: that is inconclusive, not "still present".
      failure = error instanceof Error ? error.message : "unknown error";
    }

    // `before` is a defect by construction (checked above), so only three comparisons
    // remain: it passes now, it is as bad as before, or it got worse.
    const verdict: "fixed" | "still_present" | "worse" | "not_checked" | "inconclusive" =
      failure !== null
        ? "inconclusive"
        : after === undefined
          ? "not_checked"
          : after.status === "PASS"
            ? "fixed"
            : after.status === "FAIL" && before.status === "WARN"
              ? "worse"
              : "still_present";

    await services.store.recordFindingVerification({
      workspaceId: workspace.id,
      projectId: project.id,
      findingKey: key,
      status: after?.status ?? "NOT_CHECKED",
      observed: after?.observed ?? failure ?? "the control was not part of this reading",
      before: before.observed,
      verdict,
      // Only a proven fix moves the workflow; anything else leaves the user's state alone.
      ...(verdict === "fixed" ? { state: "fixed" as const } : {}),
    });

    return c.json({
      ok: verdict === "fixed",
      key,
      verdict,
      before: { status: before.status, observed: before.observed },
      after: after ? { status: after.status, observed: after.observed } : null,
      url: target.toString(),
      checkedAt: services.clock().toISOString(),
      ...(failure === null ? {} : { error: failure }),
    });
  });

  /** Set the workflow state of one finding on the project's latest scan. */
  app.patch("/projects/:projectId/corrections/:key", async (c) => {
    const { workspace, role } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    if (role === "viewer") {
      throw new HttpError(
        403,
        "insufficient_role",
        "Viewers cannot change correction states. Ask for member rights."
      );
    }
    const project = await services.store.getProject(workspace.id, c.req.param("projectId"));
    if (!project) throw new HttpError(404, "project_not_found", "Project not found.");
    const body = await readBody(c, correctionSchema);
    const key = c.req.param("key");
    if (!CORRECTION_STATES.has(body.state)) {
      throw new HttpError(400, "invalid_state", "Unknown correction state.");
    }

    const audits = await services.store.latestPageAudits(workspace.id, project.id, 2);
    const known = new Set(
      audits.flatMap((row) =>
        scanFindings(JSON.parse(String(row.payload))).map((item) => findingKey(item))
      )
    );
    if (!known.has(key)) {
      throw new HttpError(
        404,
        "finding_not_current",
        "This finding is not part of the project's last two scans. Re-scan the project first."
      );
    }

    const existing = (await services.store.listAuditFindingStates(workspace.id, project.id)).find(
      (row) => String(row.finding_key) === key
    );
    const note =
      body.note === undefined ? (existing?.note ? String(existing.note) : null) : body.note;
    await services.store.setAuditFindingState({
      workspaceId: workspace.id,
      projectId: project.id,
      findingKey: key,
      state: body.state,
      note,
    });
    return c.json({ ok: true, key, state: body.state, note });
  });

  return app;
}
