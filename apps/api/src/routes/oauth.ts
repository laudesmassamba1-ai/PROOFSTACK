import { normalizeEmail } from "@proofcore/billing";
import { ProofCoreError, uuid } from "@proofcore/core";
import { type Context, Hono } from "hono";
import {
  createCsrfToken,
  createSessionToken,
  readCookie,
  serializeCsrfCookie,
  serializeSessionCookie,
  sessionExpiry,
} from "../auth.js";
import { emailMessages, headerLocale, mailLocale } from "../email-messages.js";
import type { Env } from "../env.js";
import { clientAddress } from "../http/errors.js";
import { closeReplacedSession } from "../http/guards.js";
import type { AppEnv, Services } from "../http/services.js";
import {
  authorizationUrl,
  configuredProviders,
  decodeFlow,
  encodeFlow,
  fetchProfile,
  isOAuthProvider,
  OAUTH_COOKIE,
  OAUTH_FLOW_TTL_MS,
  OAuthFlowError,
  type OAuthProvider,
  oauthCredentials,
  pkceChallenge,
  randomToken,
  safeReturnPath,
  sameState,
  serializeFlowCookie,
} from "../oauth.js";
import type { UserRecord } from "../store/app-store.js";
import { afterResponse, noticeDevice, sendWelcomeEmail } from "./account.js";

/**
 * Codes the sign-in page knows how to say in French and English. The page shows a fixed
 * sentence per code and nothing else from the URL, so a crafted link cannot put words in
 * the product's mouth.
 */
export type OAuthErrorCode =
  | "access_denied"
  | "state_mismatch"
  | "expired"
  | "provider_unavailable"
  | "provider_error"
  | "email_unverified"
  | "account_exists"
  | "not_configured"
  | "rate_limited"
  | "invalid_request";

/**
 * A password hash no password can match: `verifyPassword` refuses any scheme other than
 * pbkdf2-sha256. An account created through a provider has no password until its owner
 * sets one through "Mot de passe oublié".
 */
const NO_PASSWORD = "oauth$no-password";

/**
 * Sign-in and sign-up through Google and GitHub.
 *
 *   GET /api/auth/providers                    which buttons the page may show
 *   GET /api/auth/oauth/:provider/start        sets the flow cookie, redirects to the provider
 *   GET /api/auth/oauth/:provider/callback     checks state, exchanges the code with PKCE,
 *                                              signs in, links or creates, redirects to the app
 *
 * Every failure of the browser flow ends on the sign-in page with a code, never on a JSON
 * error or a stack trace. A provider without credentials does not exist: its routes answer
 * 404 and `/providers` reports it off, so the page never offers a button that cannot work.
 */
export function oauthRoutes(services: Services, env: Env): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { config } = services;

  // The callback must be served from the host the browser keeps the session cookie for.
  // In production the web app proxies /api/* on its own origin, so this is the web
  // origin; locally it is the API origin (cookies ignore the port).
  const callbackOrigin = (): string => {
    const raw = env.OAUTH_CALLBACK_ORIGIN?.trim();
    if (raw) {
      try {
        return new URL(raw).origin;
      } catch {
        // An unparseable value falls back to the API origin rather than to a guess.
      }
    }
    return config.apiOrigin;
  };
  // Where the person lands afterwards: the callback origin when it is one of the web
  // origins (same-origin deployment), otherwise the primary web origin. Never a value
  // taken from the request, so there is nothing to redirect elsewhere.
  const returnOrigin = (): string => {
    const origin = callbackOrigin();
    return config.webOrigins.includes(origin) ? origin : config.webOrigin;
  };
  const redirectUri = (provider: OAuthProvider): string =>
    `${callbackOrigin()}/api/auth/oauth/${provider}/callback`;

  const rateLimit = Number(env.OAUTH_RATE_LIMIT ?? 30);
  const rateWindowMs = Number(env.OAUTH_RATE_WINDOW_MS ?? 5 * 60_000);

  /** Durable per-address budget shared by start and callback, like the sign-in lockout. */
  const limited = async (c: Context<AppEnv>): Promise<boolean> => {
    if (!(rateLimit > 0)) return false;
    const address = clientAddress({ get: (name) => c.req.header(name) });
    const now = services.clock();
    const { count, resetAt } = await services.store.hitRateLimit({
      scope: "oauth:address",
      key: address,
      windowMs: rateWindowMs,
      now,
    });
    if (count <= rateLimit) return false;
    c.header(
      "Retry-After",
      String(Math.max(1, Math.ceil((Date.parse(resetAt) - now.getTime()) / 1000)))
    );
    return true;
  };

  const clearFlow = (c: Context<AppEnv>) =>
    c.header("Set-Cookie", serializeFlowCookie("", { secure: config.secureCookies }), {
      append: true,
    });

  const fail = (c: Context<AppEnv>, code: OAuthErrorCode) => {
    clearFlow(c);
    const url = new URL("/signin", returnOrigin());
    url.searchParams.set("oauth_error", code);
    return c.redirect(url.toString(), 302);
  };

  // `callbackOrigin` is where the page must send the browser to start. Starting anywhere
  // else (www, a preview host) would put the flow cookie on a host the callback never sees.
  app.get("/providers", (c) =>
    c.json({ providers: configuredProviders(env), callbackOrigin: callbackOrigin() })
  );

  app.get("/oauth/:provider/start", async (c) => {
    const provider = c.req.param("provider");
    const credentials = isOAuthProvider(provider) ? oauthCredentials(env, provider) : null;
    if (!isOAuthProvider(provider) || !credentials) {
      return c.json(
        {
          error: {
            code: "oauth_provider_not_configured",
            message: "This sign-in provider is not configured on this server.",
            category: "NOT_FOUND",
            requestId: c.get("requestId") ?? "unknown",
          },
        },
        404
      );
    }
    if (await limited(c)) return fail(c, "rate_limited");

    const next = safeReturnPath(c.req.query("next"));
    if (next === null) return fail(c, "invalid_request");

    const asked = c.req.query("lang");
    const locale =
      asked === "fr" || asked === "en" ? asked : headerLocale(c.req.header("accept-language"));
    const state = randomToken();
    const verifier = randomToken();
    const flow = encodeFlow({
      provider,
      state,
      verifier,
      next,
      expiresAt: services.clock().getTime() + OAUTH_FLOW_TTL_MS,
      ...(locale ? { locale } : {}),
    });
    c.header("Set-Cookie", serializeFlowCookie(flow, { secure: config.secureCookies }));
    return c.redirect(
      authorizationUrl({
        provider,
        clientId: credentials.clientId,
        redirectUri: redirectUri(provider),
        state,
        codeChallenge: await pkceChallenge(verifier),
      }),
      302
    );
  });

  app.get("/oauth/:provider/callback", async (c) => {
    const provider = c.req.param("provider");
    if (!isOAuthProvider(provider)) return fail(c, "invalid_request");
    const credentials = oauthCredentials(env, provider);
    if (!credentials) return fail(c, "not_configured");
    if (await limited(c)) return fail(c, "rate_limited");

    // The provider reports a refusal through `error` (RFC 6749 §4.1.2.1).
    const providerError = c.req.query("error");
    if (providerError) {
      return fail(c, providerError === "access_denied" ? "access_denied" : "provider_error");
    }

    const flow = decodeFlow(readCookie(c.req.header("cookie"), OAUTH_COOKIE));
    // No cookie: it expired (ten minutes) or the flow started in another browser.
    if (!flow) return fail(c, "expired");
    const state = c.req.query("state") ?? "";
    if (flow.provider !== provider || !sameState(state, flow.state)) {
      return fail(c, "state_mismatch");
    }
    if (flow.expiresAt <= services.clock().getTime()) return fail(c, "expired");
    const code = c.req.query("code");
    if (!code || code.length > 2048) return fail(c, "invalid_request");
    // Re-checked even though it was checked at start: the cookie is a client-held value.
    const next = safeReturnPath(flow.next);
    if (next === null) return fail(c, "invalid_request");

    let profile: Awaited<ReturnType<typeof fetchProfile>>;
    try {
      profile = await fetchProfile({
        provider,
        credentials,
        code,
        verifier: flow.verifier,
        redirectUri: redirectUri(provider),
      });
    } catch (error) {
      if (error instanceof OAuthFlowError) {
        // The message names an endpoint host or a status, never a code or a token.
        console.warn(
          JSON.stringify({
            level: "warn",
            event: "oauth.provider_failure",
            provider,
            code: error.code,
            requestId: c.get("requestId") ?? "unknown",
          })
        );
        return fail(c, error.code);
      }
      throw error;
    }
    if (!profile.verifiedEmail) return fail(c, "email_unverified");

    const outcome = await resolveUser(
      services,
      provider,
      profile,
      flow.locale === "fr" || flow.locale === "en" ? flow.locale : null
    );
    if (outcome.kind === "refused") return fail(c, outcome.code);
    const { user, created } = outcome;

    const address = clientAddress({ get: (name) => c.req.header(name) });
    const userAgent = c.req.header("user-agent");
    await services.store.deleteExpiredSessions(user.id, services.clock());
    await closeReplacedSession(c, services);
    const { token, tokenHash } = await createSessionToken();
    await services.store.createSession({
      userId: user.id,
      tokenHash,
      expiresAt: sessionExpiry(services.clock()),
      ...(userAgent ? { userAgent } : {}),
      ...(address !== "local" ? { ip: address } : {}),
    });

    afterResponse(c, noticeDevice(services, user, userAgent, { announce: !created }));

    clearFlow(c);
    c.header("Set-Cookie", serializeSessionCookie(token, { secure: config.secureCookies }), {
      append: true,
    });
    c.header(
      "Set-Cookie",
      serializeCsrfCookie(createCsrfToken(), { secure: config.secureCookies }),
      {
        append: true,
      }
    );
    // Same rule as the e-mail form: an explicit destination wins, a new account sees the
    // onboarding, a returning one goes to the workspace.
    const destination = next || (created ? "/app/onboarding" : "/app");
    return c.redirect(new URL(destination, returnOrigin()).toString(), 302);
  });

  return app;
}

type Resolution =
  | { kind: "ok"; user: UserRecord; created: boolean }
  | { kind: "refused"; code: OAuthErrorCode };

/**
 * Who this provider identity is, in this order:
 *   1. an identity already linked: that account;
 *   2. an account with the same address, verified on both sides: link, then that account;
 *   3. an account with the same address that never proved it owns it: refused. Linking
 *      there would hand the provider's user an account someone else may have created
 *      with their address and a password they know (account pre-hijacking);
 *   4. nobody: a new account, with the same workspace an e-mail sign-up gets.
 * The caller has already refused any profile without a verified address.
 */
async function resolveUser(
  services: Services,
  provider: OAuthProvider,
  profile: { providerUserId: string; verifiedEmail: string | null; name: string },
  locale: "fr" | "en" | null
): Promise<Resolution> {
  const email = profile.verifiedEmail;
  if (!email) return { kind: "refused", code: "email_unverified" };
  const linked = await services.db
    .prepare("SELECT user_id FROM oauth_identities WHERE provider = ? AND provider_user_id = ?")
    .bind(provider, profile.providerUserId)
    .first<{ user_id: string }>();
  if (linked) {
    const user = await services.store.findUserById(linked.user_id);
    if (user) return { kind: "ok", user, created: false };
  }

  const emailNormalized = normalizeEmail(email);
  const existing = await services.store.findUserByNormalizedEmail(emailNormalized);
  if (existing) {
    if (!existing.emailVerifiedAt) return { kind: "refused", code: "account_exists" };
    await linkIdentity(services, provider, profile.providerUserId, existing.id, email);
    await audit(services, existing.id, "account.identity_linked", { provider });
    // A new way into the account: its owner hears about it.
    await services.email
      .send({
        to: existing.email,
        ...emailMessages(services.config, mailLocale(existing.locale)).identityLinked(
          provider === "google" ? "Google" : "GitHub"
        ),
        userId: existing.id,
      })
      .catch(() => undefined);
    return { kind: "ok", user: existing, created: false };
  }

  const name = displayName(profile.name, email);
  let user: UserRecord;
  try {
    user = await services.store.createUser({
      email,
      emailNormalized,
      name,
      passwordHash: NO_PASSWORD,
      locale,
    });
  } catch (error) {
    if (!(error instanceof ProofCoreError) || error.code !== "email_taken") throw error;
    // Lost a race with another sign-up for the same address: treat it as an existing,
    // unverified account rather than linking blindly.
    return { kind: "refused", code: "account_exists" };
  }
  // The provider vouched for the address, which is what a verification link proves.
  await services.store.markEmailVerified(user.id);
  user = { ...user, emailVerifiedAt: services.clock().toISOString() };
  await linkIdentity(services, provider, profile.providerUserId, user.id, email);

  const workspace = await services.store.createWorkspace({
    name: `${name.split(/\s+/)[0] ?? "Personal"} workspace`,
    userId: user.id,
  });
  await services.store.appendAudit({
    workspaceId: workspace.id,
    actor: user.id,
    action: "workspace.created",
    detail: { name: workspace.name, via: `oauth:${provider}` },
  });
  await sendWelcomeEmail(services, user, { confirm: false }).catch(() => undefined);
  return { kind: "ok", user, created: true };
}

async function linkIdentity(
  services: Services,
  provider: OAuthProvider,
  providerUserId: string,
  userId: string,
  email: string
): Promise<void> {
  await services.db
    .prepare(
      `INSERT INTO oauth_identities (id, provider, provider_user_id, user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider, provider_user_id) DO NOTHING`
    )
    .bind(
      `oid_${uuid().replaceAll("-", "").slice(0, 20)}`,
      provider,
      providerUserId,
      userId,
      email,
      services.clock().toISOString()
    )
    .run();
}

/** Recorded on the account's first workspace, where the account's own history lives. */
async function audit(
  services: Services,
  userId: string,
  action: string,
  detail: Record<string, unknown>
): Promise<void> {
  const workspaces = await services.store.listWorkspaces(userId);
  const first = workspaces[0];
  if (!first) return;
  await services.store.appendAudit({ workspaceId: first.id, actor: userId, action, detail });
}

function displayName(name: string, email: string): string {
  const trimmed = name.trim().slice(0, 120);
  if (trimmed.length >= 2) return trimmed;
  const local = email.split("@")[0] ?? "";
  return local.length >= 2 ? local.slice(0, 120) : "PROOFCORE";
}
