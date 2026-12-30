import type { PaymentProvider } from "@proofcore/adapter-payments";
import { API_VERSION } from "@proofcore/contracts";
import { type auditSite, iso, type scanPage, uuid } from "@proofcore/core";
import { Hono } from "hono";
import { CSRF_COOKIE, hashToken, readCookie, SESSION_COOKIE, timingSafeEqualHex } from "./auth.js";
import type { Database } from "./db/types.js";
import { type Env, originAllowed, readConfig } from "./env.js";
import { HttpError, toErrorResponse } from "./http/errors.js";
import { type AppEnv, createServices, type Services } from "./http/services.js";
import { runModule } from "./module-copilot.js";
import type { PaddleGateway } from "./paddle.js";
import { createPaymentProvider } from "./providers.js";
import { accountRoutes } from "./routes/account.js";
import { adminRoutes } from "./routes/admin.js";
import { aiRoutes } from "./routes/ai.js";
import { analysisRoutes } from "./routes/analyses.js";
import { auditRoutes } from "./routes/audits.js";
import { authRoutes } from "./routes/auth.js";
import { billingRoutes, planRoutes } from "./routes/billing.js";
import { browserRoutes } from "./routes/browser.js";
import { capabilityRoutes } from "./routes/capabilities.js";
import { controlRoutes } from "./routes/controls.js";
import { deviceRoutes } from "./routes/device.js";
import { flowStudioRoutes } from "./routes/flow-studio.js";
import { githubRoutes } from "./routes/github.js";
import { hubRoutes } from "./routes/hub.js";
import { machineRoutes } from "./routes/machine.js";
import { notificationRoutes } from "./routes/notifications.js";
import { oauthRoutes } from "./routes/oauth.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { paddleRoutes } from "./routes/paddle.js";
import { paddleWebhookRoutes } from "./routes/paddle-webhooks.js";
import { projectIntelligenceRoutes } from "./routes/project-intelligence.js";
import { publicScanRoutes } from "./routes/public-scan.js";
import { releaseRoutes } from "./routes/releases.js";
import { remediationRoutes } from "./routes/remediations.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { workspaceRoutes } from "./routes/workspace.js";

export interface CreateAppOptions {
  db: Database;
  env?: Env;
  provider?: PaymentProvider;
  clock?: () => Date;
  /** Injected scanner: production uses the real one, a test passes a stub. */
  scan?: typeof scanPage;
  /** Injected site crawler, for the same reason. */
  siteAudit?: typeof auditSite;
  /** Injected FLOW re-run, so a verification test does not need the engine. */
  runFlow?: Services["runFlow"];
  /**
   * Paddle gateway override. Omitted: built from configuration when Paddle variables
   * are set. `null`: explicitly none. Tests inject a stub so no request leaves the box.
   */
  paddle?: PaddleGateway | null;
}

/**
 * The HTTP application.
 *
 * It is transport-agnostic: the Worker and the Node dev server both call this, and the
 * tests call `app.request()` directly. That is why every guarantee the product makes
 * is testable without a browser or a deployed worker.
 */
export function createApp(options: CreateAppOptions): { app: Hono<AppEnv>; services: Services } {
  const env = options.env ?? (process.env as Env);
  const config = readConfig(env);
  const provider = options.provider ?? createPaymentProvider(env);
  const services = createServices({
    db: options.db,
    config,
    provider,
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.scan ? { scan: options.scan } : {}),
    ...(options.siteAudit ? { siteAudit: options.siteAudit } : {}),
    ...(options.paddle !== undefined ? { paddle: options.paddle } : {}),
  });
  services.runFlow =
    options.runFlow ?? ((input) => runModule(services, input.workspaceId, input.projectId, "flow"));

  const app = new Hono<AppEnv>();

  // The API only returns JSON and never renders HTML, so a maximally strict policy
  // costs nothing and removes an entire class of reflected-content attacks.
  //
  // It is scoped to the API on purpose. This middleware used to sit on `*`, and the Node
  // production server then served the whole SPA from the same app: every visitor
  // received `default-src 'none'`, which blocks the app's own scripts, stylesheets,
  // fonts and images. The page arrived blank (nginx strips the header today, which is a
  // fix at the wrong layer — the cause was here), and any deployment that does not
  // rewrite headers must not be able to break the app again.
  const isApiPath = (path: string): boolean =>
    path.startsWith("/api/") || path === "/health" || path.startsWith("/v1/");

  app.use("*", async (c, next) => {
    const requestId =
      c.req.header("x-request-id") ?? `req_${uuid().replaceAll("-", "").slice(0, 16)}`;
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    c.header("X-Content-Type-Options", "nosniff");
    // A JSON answer must never be reused as a stale verdict, so the API is never cached
    // by a browser or a proxy.
    if (isApiPath(c.req.path)) c.header("Cache-Control", "no-store");
    if (isApiPath(c.req.path)) {
      c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
      c.header("X-Frame-Options", "DENY");
      c.header("Cross-Origin-Resource-Policy", "same-site");
    }
    c.header("Referrer-Policy", "no-referrer");
    c.header("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
    // HSTS is set on every response; the Worker is only reachable over https.
    c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    await next();
  });

  // Credentialed CORS for the configured web origins, and nothing else. Production
  // runs both Vercel and Cloudflare Pages against the same Worker.
  //
  // Mounted on `*` rather than `/api/*` because `/health` is the endpoint the web app
  // probes on load. Scoping CORS to `/api/*` left the probe answering 200 with no
  // `Access-Control-Allow-Origin`, which the browser refuses to read — so a running
  // API looked unreachable and the UI told the user to start a server that was already
  // up.
  app.use("*", async (c, next) => {
    const origin = c.req.header("origin");
    if (origin && originAllowed(config.webOrigins, origin)) {
      c.header("Access-Control-Allow-Origin", origin);
      c.header("Access-Control-Allow-Credentials", "true");
      c.header("Vary", "Origin");
    }
    if (c.req.method === "OPTIONS") {
      c.header(
        // PUT is used by the project module configuration; omitting it made every save
        // fail in the browser as a CORS error before the request ever reached a route.
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, PATCH, DELETE, OPTIONS"
      );
      c.header(
        "Access-Control-Allow-Headers",
        "content-type, authorization, idempotency-key, x-request-id, x-csrf-token"
      );
      c.header("Access-Control-Max-Age", "600");
      return c.body(null, 204);
    }
    await next();
  });

  // Cookie-authenticated writes must come from a configured web origin.
  //
  // Mounted on `/api/*` and not just `/api/v1/*`: the account routes (password change,
  // session revocation, account deletion) and the auth routes are cookie-authenticated
  // writes too, and they sat outside the guard. `/api/webhooks/*` is excluded on purpose —
  // those calls come from a payment provider, carry no Origin, and are authenticated by
  // signature instead.
  app.use("/api/*", async (c, next) => {
    if (c.req.path.startsWith("/api/webhooks")) {
      await next();
      return;
    }
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.method !== "OPTIONS") {
      const fetchSite = c.req.header("sec-fetch-site");
      const origin = c.req.header("origin");
      if (origin && !originAllowed(config.webOrigins, origin)) {
        // The origin is echoed in `details` on purpose: without it the message reads like
        // a mystery, and the fix is always the same one line — add that host to WEB_ORIGIN.
        throw new HttpError(
          403,
          "cross_origin_denied",
          `This origin is not allowed to call the API: ${origin}. Add it to WEB_ORIGIN to allow it.`,
          { origin }
        );
      }
      if (fetchSite === "cross-site" && c.req.header("cookie")) {
        throw new HttpError(
          403,
          "cross_site_write",
          "A write from another site is refused. Reload the app and retry from it."
        );
      }

      // Double-submit CSRF check for the writes that change an account or end a
      // session. The web app echoes `ps_csrf` in `x-csrf-token`; a forged cross-site
      // request carries the cookie but cannot read it, so it arrives without the
      // header. Scoped on purpose: the scan and AI routes are called by the same web
      // client and native clients, and migrating those is a separate, visible step.
      // The rule is presence-triggered: a request that never received `ps_csrf`
      // (CLI, machine, a session created before this shipped) is still covered by the
      // origin guard above and is not locked out.
      const path = c.req.path;
      const csrfScoped =
        path === "/api/auth/sign-out" ||
        path === "/api/account" ||
        path.startsWith("/api/v1/admin/") ||
        path.startsWith("/api/account/");
      if (csrfScoped) {
        const cookieHeader = c.req.header("cookie");
        const hasSession = Boolean(readCookie(cookieHeader, SESSION_COOKIE));
        const csrfCookie = readCookie(cookieHeader, CSRF_COOKIE);
        if (hasSession && csrfCookie) {
          const supplied = c.req.header("x-csrf-token");
          if (!supplied) {
            throw new HttpError(
              403,
              "csrf_token_required",
              "This write needs the CSRF token the app sends with its session. Reload the page and retry."
            );
          }
          const [cookieHash, suppliedHash] = await Promise.all([
            hashToken(csrfCookie),
            hashToken(supplied),
          ]);
          if (!timingSafeEqualHex(cookieHash, suppliedHash)) {
            throw new HttpError(
              403,
              "csrf_token_invalid",
              "The CSRF token does not match this session. Reload the page and retry."
            );
          }
        }
      }
    }
    await next();
  });

  app.get("/health", async (c) => {
    let database = "ok";
    try {
      await services.db.prepare("SELECT 1").first();
    } catch {
      database = "unreachable";
    }
    // Neon holds the project-intelligence store (imported files, AI code audits). It is a
    // second database with its own failure mode, so it is reported separately: a green
    // "database: ok" that hides a missing Neon URL is how a feature looks shipped and is not.
    let knowledge: "ok" | "not_configured" | "unreachable" = "not_configured";
    if (services.projectKnowledge) {
      knowledge = (await services.projectKnowledge.ping()) ? "ok" : "unreachable";
    }
    return c.json(
      {
        status: database === "ok" && knowledge !== "unreachable" ? "ok" : "degraded",
        service: "proofcore-api",
        apiVersion: API_VERSION,
        time: iso(services.clock()),
        database,
        knowledge,
        payments: {
          provider: services.provider.getCapabilities().provider,
          configured: services.provider.getCapabilities().provider !== "sandbox",
        },
      },
      200
    );
  });

  app.route("/api/auth", authRoutes(services));
  // Google / GitHub sign-in. Credentials are read from `env` on each request, by name.
  app.route("/api/auth", oauthRoutes(services, env));
  app.route("/api/account", accountRoutes(services));
  app.route("/api/auth/device", deviceRoutes(services));
  app.route("/api/v1", planRoutes(services));
  app.route("/api/public", publicScanRoutes(services));
  // Registered before the workspace router: that router mounts a session guard on
  // `/api/v1/*`, so anything mounted after it would answer 401 to an anonymous visitor.
  // The download page is public by design and must describe releases before sign-in.
  app.route(
    "/api/v1",
    releaseRoutes({ token: services.config.githubToken, baseUrl: services.config.apiOrigin })
  );
  // Same reason as the release feed: the catalogue is public by design, so it has to be
  // mounted before the workspace router that guards `/api/v1/*`.
  app.route("/api/v1", controlRoutes());
  // Paddle is user-scoped and authenticates itself in each handler, so it is mounted
  // before the workspace router whose guard requires a session on every `/api/v1/*` path.
  app.route("/api/v1", paddleRoutes(services));
  // Hub KICHUB : statistiques (PROOFCORE_HUB_TOKEN) et administration (PROOFCORE_ADMIN_TOKEN).
  app.route(
    "/api/v1",
    hubRoutes(services, {
      token: env.PROOFCORE_HUB_TOKEN,
      adminToken: env.PROOFCORE_ADMIN_TOKEN,
    })
  );
  app.route("/api/v1", workspaceRoutes(services));
  app.route("/api/v1", notificationRoutes(services));
  app.route("/api/v1", projectIntelligenceRoutes(services));
  app.route("/api/v1/ai", aiRoutes(services));
  app.route("/api/v1", analysisRoutes(services));
  app.route("/api/v1", capabilityRoutes(services));
  app.route("/api/v1", remediationRoutes(services));
  app.route("/api/v1", githubRoutes(services, env));
  app.route("/api/v1", onboardingRoutes(services));
  app.route("/api/v1", auditRoutes(services));
  app.route("/api/v1", flowStudioRoutes(services));
  app.route("/api/v1/browser", browserRoutes(services));
  app.route("/api/v1", billingRoutes(services));
  app.route("/api/v1/admin", adminRoutes(services));
  app.route("/v1", machineRoutes(services));
  // Registered before the `/:provider` catch-all below: Hono matches in registration
  // order, and the legacy router would otherwise swallow POST /api/webhooks/paddle.
  app.route("/api/webhooks", paddleWebhookRoutes(services));
  app.route("/api/webhooks", webhookRoutes(services));

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: "not_found",
          message: "No route matches this request.",
          category: "NOT_FOUND",
          requestId: c.get("requestId") ?? "unknown",
        },
      },
      404
    )
  );

  app.onError((error, c) => {
    const requestId = c.get("requestId") ?? "unknown";
    const { status, body } = toErrorResponse(error, requestId);
    if (status >= 500) {
      // Structured, redacted: a stack trace may contain a provider token in a URL.
      console.error(
        JSON.stringify({
          level: "error",
          requestId,
          path: c.req.path,
          method: c.req.method,
          code: body.error.code,
          message: error instanceof Error ? error.message : String(error),
        })
      );
    }
    return c.json(body, status as 400);
  });

  return { app, services };
}

export type { Services };
