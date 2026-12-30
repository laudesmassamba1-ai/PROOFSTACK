import type { PaymentProvider } from "@proofcore/adapter-payments";
import { normalizeEmail } from "@proofcore/billing";
import { OPERATOR } from "@proofcore/contracts";
import { findProvider } from "./ai-providers.js";
import { createPaymentProvider, hasSasPayCredentials } from "./providers.js";

/**
 * Paddle Billing credentials.
 *
 * `apiKey` talks to Paddle (portal sessions), `webhookSecret` is the notification
 * destination's signing secret (a different value, shown once when the destination is
 * created), and `environment` selects sandbox or live. The environment has no default
 * on purpose: a sandbox key sent to production, or a live key pointed at sandbox, fails
 * in a way that looks like a wrong price rather than a configuration error.
 */
export interface PaddleConfig {
  apiKey: string;
  webhookSecret: string;
  environment: "sandbox" | "production";
}

/**
 * Runtime configuration. Values arrive from the environment on Node and from Worker
 * secrets/bindings on Cloudflare; nothing is read at module scope, so a missing
 * variable is a startup error with a message instead of a mystery 500 later.
 */
export interface AppConfig {
  environment: "development" | "production" | "test";
  /** Primary public origin of the web app: used for cookies and default return URLs. */
  webOrigin: string;
  /** Every web origin allowed to make credentialed calls (Vercel and Cloudflare Pages). */
  webOrigins: string[];
  apiOrigin: string;
  secureCookies: boolean;
  paymentProvider: "saspay" | "sandbox";
  /**
   * Accounts allowed to read the internal operations console. This is an
   * authorization list, not a secret: it contains no credential, and the session
   * cookie is still required. An empty list disables the console instead of
   * falling back to "first user" or "any authenticated user".
   */
  adminEmails: string[];
  /** Optional n8n webhook for verified payment events; never payment authority. */
  n8nWebhookUrl: string | undefined;
  n8nWebhookSecret: string | undefined;
  /**
   * Whether the sandbox payment control surface may settle an intent in production.
   *
   * Off by default, and deliberately so: the sandbox provider is selected whenever SasPay
   * credentials are absent, which means a production deployment that forgot two environment
   * variables would otherwise let any workspace owner POST `…/sandbox/settle` and grant
   * itself a paid plan for free. Local development and tests keep the surface; production
   * requires an explicit "true", and even then the payment is still recorded as sandbox.
   */
  allowSandboxBilling: boolean;
  /** Master key for encrypting stored AI provider keys (AES-256-GCM, base64 or hex, >= 32 bytes). */
  aiKeysSecret: string | undefined;
  /**
   * Stable key for HMAC site-ownership tokens. Separate from the AI key so rotating one
   * does not invalidate the other. Falls back to the AI or n8n secret when unset.
   */
  ownershipSecret: string | undefined;
  /**
   * Outbound e-mail. Without RESEND_API_KEY every message is journalled in
   * `email_outbox` with status `unconfigured` instead of being silently dropped, and
   * the API tells the truth about it. This is the one connection point a deployment
   * operator must fill in for password recovery to actually reach a human.
   */
  resendApiKey: string | undefined;
  mailFrom: string | undefined;
  /** EmailJS server-side delivery. All four values are required together. */
  /**
   * Self-hosted SMTP. A VPS operator already owns a mailbox, so the app sends through
   * it instead of a third-party API. Takes precedence over EmailJS and Resend.
   */
  smtpHost: string | undefined;
  smtpPort: string | undefined;
  smtpUser: string | undefined;
  smtpPass: string | undefined;
  smtpSecure: string | undefined;
  smtpFrom: string | undefined;
  smtpHelo: string | undefined;
  /** Messages handed to the mail server per minute; the queue keeps the rest. */
  mailMaxPerMinute: number;
  emailjsServiceId: string | undefined;
  emailjsTemplateId: string | undefined;
  emailjsPublicKey: string | undefined;
  emailjsPrivateKey: string | undefined;
  /** Supabase (REST) holding uploaded project files and AI code-audit results. */
  supabaseUrl: string | undefined;
  supabaseServiceKey: string | undefined;
  /** Ancienne variable Neon, conservée pour compatibilité de configuration. */
  neonDatabaseUrl: string | undefined;
  /** Address shown to customers for support, and recipient of support notifications. */
  supportEmail: string;
  /**
   * Cloudflare Browser Rendering, used by the assistant's `browse_url` tool.
   *
   * A Worker cannot run Chromium, so a real rendered page needs this service. Without it
   * the tool still works, but reports `server_html`: the page as fetched, JavaScript not
   * executed. The distinction is shown to the user rather than hidden.
   */
  cfAccountId: string | undefined;
  /**
   * Assistant requests allowed per hour, per account and address.
   *
   * 40 was too tight to be useful: a single afternoon of real work, or a demo, hit the
   * wall and the user saw "trop de demandes" with no way forward. The default also has to
   * absorb retries, because a failed turn still counted. A signed-in human talking to their
   * own assistant should never meet this limit; the cap exists to stop a loop, so it is set
   * where only a runaway client can reach it.
   */
  aiRateLimitPerHour: number;
  /** Wall-clock budget for one assistant turn. 25 s by default; raised for slow endpoints. */
  aiTurnDeadlineMs: number;
  /** Requests per minute allowed to one machine API key (`/v1/*`). */
  machineRateLimitPerMinute: number;
  /** Failed `psk_` authentications per minute allowed from one client address. */
  machineAuthFailuresPerMinute: number;
  /** Jobs waiting or running in the durable scan queue. The queue is the capacity gate. */
  scanQueueLimit: number;
  /** Jobs one workspace may keep waiting or running, so one tenant cannot fill the queue. */
  scanQueuePerWorkspace: number;
  /** URLs accepted by one batch request. */
  scanQueueBatchSize: number;
  /**
   * Whether this process can actually drain the queue. The Cloudflare Worker stores jobs
   * in D1 but has no long-running worker, so accepting there would be a lie. The Node
   * server enables it because it owns both the database and the processing loop.
   */
  scanQueueEnabled: boolean;
  /**
   * The deployment's own AI provider, used when a person has not connected one.
   *
   * Null unless the operator set a provider id, a key AND a model: a half-configured
   * provider would report "managed AI available" and then fail on the first question.
   * The key never leaves the server and is never returned by an endpoint.
   */
  managedAi: {
    provider: string;
    providerKind: "openai" | "anthropic";
    baseUrl: string;
    model: string;
    apiKey: string;
    callsPerMonth: number;
  } | null;
  cfBrowserToken: string | undefined;
  /**
   * Optional GitHub token for the public release feed.
   *
   * Anonymous GitHub API calls are capped at 60/hour per IP and Workers share egress
   * addresses, so production occasionally gets a 403. With a token the limit is 5000/hour.
   * Read-only use; never sent to the browser.
   */
  githubToken: string | undefined;
  /** Paddle Billing, or null when this deployment does not sell through Paddle. */
  paddle: PaddleConfig | null;
}

export type Env = Record<string, string | undefined>;

/** A positive integer clamped to an explicit range, or the default when unset. */
function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  if (raw === undefined || raw.trim() === "" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), min), max);
}

/** A bounded positive integer from the environment, or the default. */
function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.round(value), 10_000);
}

/**
 * The managed provider, or null.
 *
 * All three values are required together. A deployment that sets only a key is not
 * "almost ready": it is not configured, and the assistant says so instead of making a
 * request to a guessed endpoint.
 */
function readManagedAi(env: Env): AppConfig["managedAi"] {
  const id = env.MANAGED_AI_PROVIDER?.trim();
  const apiKey = env.MANAGED_AI_API_KEY?.trim();
  const model = env.MANAGED_AI_MODEL?.trim();
  if (!id || !apiKey || !model) return null;
  const provider = findProvider(id);
  if (!provider) return null;
  return {
    provider: provider.id,
    providerKind: provider.kind,
    baseUrl: (env.MANAGED_AI_BASE_URL?.trim() || provider.baseUrl).replace(/\/+$/, ""),
    model,
    apiKey,
    callsPerMonth: positiveInt(env.MANAGED_AI_CALLS_PER_MONTH, 300),
  };
}

/**
 * Paddle, or null when the deployment does not sell through Paddle.
 *
 * All three variables are required together. A half-configured Paddle is a startup error
 * rather than a silent 503: the alternative is a checkout that charges cards while the
 * webhook route cannot prove who sent the event, or the reverse.
 */
function readPaddle(env: Env): AppConfig["paddle"] {
  const apiKey = env.PADDLE_API_KEY?.trim() ?? "";
  const webhookSecret = env.PADDLE_WEBHOOK_SECRET?.trim() ?? "";
  const environment = env.PADDLE_ENVIRONMENT?.trim().toLowerCase() ?? "";
  if (!apiKey && !webhookSecret && !environment) return null;
  if (!apiKey || !webhookSecret || !environment) {
    throw new Error(
      "Paddle is partly configured: set PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET and PADDLE_ENVIRONMENT together, or none of them."
    );
  }
  if (environment !== "sandbox" && environment !== "production") {
    throw new Error(
      `PADDLE_ENVIRONMENT must be "sandbox" or "production" (received ${JSON.stringify(environment)}).`
    );
  }
  return { apiKey, webhookSecret, environment };
}

export function readConfig(env: Env): AppConfig {
  const environment = (
    env.NODE_ENV === "production" ? "production" : env.NODE_ENV === "test" ? "test" : "development"
  ) as AppConfig["environment"];
  const webOrigins = parseWebOrigins(env.WEB_ORIGIN);
  const webOrigin = webOrigins[0] ?? "http://localhost:5173";
  const apiOrigin = (env.API_ORIGIN ?? "http://localhost:8787").replace(/\/+$/, "");
  return {
    environment,
    webOrigin,
    webOrigins,
    apiOrigin,
    // Secure cookies are mandatory in production and on any https origin. Loopback
    // http is the only case where they are omitted, because a Secure cookie on
    // http://localhost would make local sign-in impossible.
    secureCookies:
      environment === "production" || webOrigins.some((origin) => origin.startsWith("https://")),
    paymentProvider: hasSasPayCredentials(env) ? "saspay" : "sandbox",
    adminEmails: parseAdminEmails(env.ADMIN_EMAILS),
    allowSandboxBilling: env.ALLOW_SANDBOX_BILLING === "true",
    n8nWebhookUrl: env.N8N_WEBHOOK_URL,
    n8nWebhookSecret: env.N8N_WEBHOOK_SECRET,
    aiKeysSecret: env.AI_KEYS_SECRET,
    ownershipSecret:
      env.OWNERSHIP_SECRET?.trim() || env.AI_KEYS_SECRET?.trim() || env.N8N_WEBHOOK_SECRET?.trim(),
    resendApiKey: env.RESEND_API_KEY,
    mailFrom: env.MAIL_FROM,
    smtpHost: env.SMTP_HOST?.trim() || undefined,
    smtpPort: env.SMTP_PORT?.trim() || undefined,
    smtpUser: env.SMTP_USER?.trim() || undefined,
    smtpPass: env.SMTP_PASS?.trim() || undefined,
    smtpSecure: env.SMTP_SECURE?.trim() || undefined,
    smtpFrom: env.SMTP_FROM?.trim() || undefined,
    smtpHelo: env.SMTP_HELO?.trim() || undefined,
    mailMaxPerMinute: boundedInt(env.MAIL_MAX_PER_MINUTE, 30, 1, 600),
    emailjsServiceId: env.EMAILJS_SERVICE_ID?.trim() || undefined,
    emailjsTemplateId: env.EMAILJS_TEMPLATE_ID?.trim() || undefined,
    emailjsPublicKey: env.EMAILJS_PUBLIC_KEY?.trim() || undefined,
    emailjsPrivateKey: env.EMAILJS_PRIVATE_KEY?.trim() || undefined,
    neonDatabaseUrl: env.NEON_DATABASE_URL?.trim() || undefined,
    supabaseUrl: env.SUPABASE_URL?.trim().replace(/\/+$/, "") || undefined,
    supabaseServiceKey: env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined,
    supportEmail: env.SUPPORT_EMAIL?.trim() || OPERATOR.contactEmail,
    cfAccountId: env.CF_ACCOUNT_ID?.trim() || undefined,
    aiRateLimitPerHour: positiveInt(env.AI_RATE_LIMIT_PER_HOUR, 5000),
    // The turn deadline is a product guarantee (25 s) for hosted providers. An operator
    // running a slow self-hosted endpoint can raise it explicitly.
    aiTurnDeadlineMs: boundedInt(env.AI_TURN_DEADLINE_MS, 25_000, 5_000, 1_800_000),
    machineRateLimitPerMinute: positiveInt(env.MACHINE_RATE_LIMIT_PER_MINUTE, 120),
    machineAuthFailuresPerMinute: positiveInt(env.MACHINE_AUTH_FAILURES_PER_MINUTE, 20),
    scanQueueLimit: boundedInt(env.SCAN_QUEUE_LIMIT, 500_000, 1, 5_000_000),
    scanQueuePerWorkspace: boundedInt(env.SCAN_QUEUE_PER_WORKSPACE, 10_000, 1, 1_000_000),
    scanQueueBatchSize: boundedInt(env.SCAN_QUEUE_BATCH_SIZE, 1_000, 1, 1_000),
    scanQueueEnabled: env.SCAN_QUEUE_ENABLED === "true",
    managedAi: readManagedAi(env),
    cfBrowserToken: env.CF_BROWSER_TOKEN?.trim() || undefined,
    githubToken: env.GITHUB_TOKEN?.trim() || undefined,
    paddle: readPaddle(env),
  };
}

/**
 * Is this `Origin` header one of ours?
 *
 * Exact matches cover the canonical deployments. A pattern entry may use `*` as one
 * label — `https://*.proofstack-01z.pages.dev` — because Cloudflare Pages and Vercel
 * give every deployment a fresh hostname (`6f0fee2d.proofstack-01z.pages.dev`,
 * `proofstack-3lh66ezz5-<team>.vercel.app`) and an allowlist that only names the
 * production alias silently rejects every write made from a preview URL. That is how a
 * workspace invitation answered `cross_origin_denied` while the rest of the app looked
 * fine.
 *
 * The match is deliberately narrow:
 *   - the scheme must be identical, so `http://x` never matches `https://x`;
 *   - `*` stands for exactly one label, so `evil.attacker.com.our.domain` cannot pass;
 *   - no path, query or trailing slash is accepted in the header value.
 *
 * A bare wildcard over a shared suffix (`https://*.pages.dev`) is not a pattern this
 * function can express safely and should never be configured: anyone can deploy to it.
 */
export function originAllowed(origins: readonly string[], candidate: string | undefined): boolean {
  if (!candidate) return false;
  // The header is a serialized origin, i.e. scheme://host[:port]. It always contains
  // "//", so a naive "no slash" test rejects everything — including our own app. Parsing
  // it is also what turns a hostile string like `https://x.dev/path` into a refusal
  // instead of a lucky prefix match.
  let parsed: URL;
  try {
    parsed = new URL(candidate.trim());
  } catch {
    return false;
  }
  if (parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") return false;
  const value = parsed.origin;
  for (const entry of origins) {
    if (entry === value) return true;
    const star = entry.indexOf("*");
    if (star === -1) continue;
    const prefix = entry.slice(0, star);
    const suffix = entry.slice(star + 1);
    if (!value.startsWith(prefix) || !value.endsWith(suffix)) continue;
    const label = value.slice(prefix.length, value.length - suffix.length);
    if (label.length > 0 && !label.includes(".")) return true;
  }
  return false;
}

function parseWebOrigins(raw: string | undefined): string[] {
  const values = (raw ?? "http://localhost:5173")
    .split(",")
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter((value) => value.length > 0);
  return [...new Set(values)];
}

function parseAdminEmails(raw: string | undefined): string[] {
  const values = (raw ?? "")
    .split(",")
    .map((value) => normalizeEmail(value))
    .filter((value) => value.length > 0);
  return [...new Set(values)];
}

/**
 * Is this account an operator?
 *
 * The allowlist names addresses, and anyone can sign up with an address that is not theirs:
 * the account counts only once its owner has proven they receive mail there.
 */
export function isOperator(
  config: AppConfig,
  user: { email: string; emailVerifiedAt: string | null }
): boolean {
  return user.emailVerifiedAt !== null && config.adminEmails.includes(normalizeEmail(user.email));
}

export function paymentProviderFor(env: Env): PaymentProvider {
  return createPaymentProvider(env);
}
