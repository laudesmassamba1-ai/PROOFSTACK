import { base64url, randomBytes } from "./auth.js";
import type { Env } from "./env.js";

/**
 * "Continuer avec Google" and "Continuer avec GitHub": the provider side.
 *
 * Authorization-code flow with PKCE (S256) and a random `state`, both kept in a short-lived
 * HttpOnly cookie that only the callback path receives. Every endpoint below is the one the
 * provider documents; nothing is discovered at runtime from a value an attacker could supply:
 *
 *   Google (OpenID Connect, discovery document https://accounts.google.com/.well-known/openid-configuration)
 *     authorize  https://accounts.google.com/o/oauth2/v2/auth
 *     token      https://oauth2.googleapis.com/token
 *     userinfo   https://openidconnect.googleapis.com/v1/userinfo   (claims: sub, email, email_verified, name)
 *   GitHub (OAuth app web flow, PKCE S256 supported)
 *     authorize  https://github.com/login/oauth/authorize
 *     token      https://github.com/login/oauth/access_token
 *     profile    https://api.github.com/user
 *     emails     https://api.github.com/user/emails   (scope user:email; primary + verified)
 *
 * Credentials are read from the environment at call time, by name. Nothing here logs a
 * code, a token, a verifier or a secret.
 */

export const OAUTH_PROVIDERS = ["google", "github"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

interface ProviderSpec {
  clientIdVar: string;
  clientSecretVar: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
}

const SPECS: Record<OAuthProvider, ProviderSpec> = {
  google: {
    clientIdVar: "GOOGLE_CLIENT_ID",
    clientSecretVar: "GOOGLE_CLIENT_SECRET",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "openid email profile",
  },
  github: {
    clientIdVar: "GITHUB_CLIENT_ID",
    clientSecretVar: "GITHUB_CLIENT_SECRET",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scope: "read:user user:email",
  },
};

const GOOGLE_USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";
const GITHUB_USER = "https://api.github.com/user";
const GITHUB_EMAILS = "https://api.github.com/user/emails";
const PROVIDER_TIMEOUT_MS = 10_000;

export interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

/** Both values, or null. Half a configuration is not a configuration. */
export function oauthCredentials(env: Env, provider: OAuthProvider): OAuthCredentials | null {
  const spec = SPECS[provider];
  const clientId = env[spec.clientIdVar]?.trim();
  const clientSecret = env[spec.clientSecretVar]?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function configuredProviders(env: Env): Record<OAuthProvider, boolean> {
  return {
    google: oauthCredentials(env, "google") !== null,
    github: oauthCredentials(env, "github") !== null,
  };
}

// ---------------------------------------------------------------- PKCE / state

export function randomToken(): string {
  return base64url(randomBytes(32));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  return base64url(new Uint8Array(digest));
}

export function authorizationUrl(input: {
  provider: OAuthProvider;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const spec = SPECS[input.provider];
  const url = new URL(spec.authorizeUrl);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", spec.scope);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.provider === "google") {
    url.searchParams.set("response_type", "code");
    url.searchParams.set("prompt", "select_account");
  } else {
    url.searchParams.set("allow_signup", "true");
  }
  return url.toString();
}

/** The flow cookie. HttpOnly, sent only to the callback path, ten minutes at most. */
export const OAUTH_COOKIE = "ps_oauth";
export const OAUTH_COOKIE_PATH = "/api/auth/oauth";
export const OAUTH_FLOW_TTL_MS = 10 * 60_000;

export interface OAuthFlowState {
  provider: OAuthProvider;
  state: string;
  verifier: string;
  /** Validated same-origin relative path, or "" for the default destination. */
  next: string;
  expiresAt: number;
  /** Language of the page that started the flow: the welcome message speaks it. */
  locale?: "fr" | "en";
}

export function encodeFlow(flow: OAuthFlowState): string {
  return base64url(new TextEncoder().encode(JSON.stringify(flow)));
}

export function decodeFlow(raw: string | undefined): OAuthFlowState | null {
  if (!raw || raw.length > 2048) return null;
  try {
    const padded = raw.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const value = JSON.parse(new TextDecoder().decode(bytes)) as Partial<OAuthFlowState>;
    if (
      typeof value.provider !== "string" ||
      !isOAuthProvider(value.provider) ||
      typeof value.state !== "string" ||
      typeof value.verifier !== "string" ||
      typeof value.next !== "string" ||
      typeof value.expiresAt !== "number"
    ) {
      return null;
    }
    return value as OAuthFlowState;
  } catch {
    return null;
  }
}

export function serializeFlowCookie(value: string, options: { secure: boolean }): string {
  const parts = [
    `${OAUTH_COOKIE}=${value}`,
    `Path=${OAUTH_COOKIE_PATH}`,
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${value ? Math.floor(OAUTH_FLOW_TTL_MS / 1000) : 0}`,
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

/** Constant-time string comparison for the round-tripped `state`. */
export function sameState(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/**
 * The post-login destination, or null when it is not a same-origin relative path.
 *
 * Accepted: "/app", "/app/billing?plan=pro". Refused: absolute URLs, scheme-relative
 * "//evil.example", backslash tricks ("/\\evil.example"), control characters, and anything
 * that resolves to another origin once a browser normalises it.
 */
export function safeReturnPath(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null || raw === "") return "";
  if (raw.length > 512) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\") || /\p{Cc}/u.test(raw)) return null;
  const base = "https://return-path.invalid";
  let parsed: URL;
  try {
    parsed = new URL(raw, base);
  } catch {
    return null;
  }
  if (parsed.origin !== base) return null;
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

// ---------------------------------------------------------------- provider calls

/** A failure the person sees as one sentence; `code` picks the sentence. */
export class OAuthFlowError extends Error {
  constructor(
    readonly code: "provider_unavailable" | "expired" | "email_unverified" | "provider_error",
    message: string
  ) {
    super(message);
    this.name = "OAuthFlowError";
  }
}

export interface OAuthProfile {
  providerUserId: string;
  /** A verified address, or null when the provider vouches for none. */
  verifiedEmail: string | null;
  name: string;
}

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await globalThis.fetch(url, {
      ...init,
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch {
    throw new OAuthFlowError("provider_unavailable", `provider unreachable: ${new URL(url).host}`);
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value = (await response.json()) as unknown;
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function exchangeCode(input: {
  provider: OAuthProvider;
  credentials: OAuthCredentials;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<string> {
  const body = new URLSearchParams({
    client_id: input.credentials.clientId,
    client_secret: input.credentials.clientSecret,
    code: input.code,
    code_verifier: input.verifier,
    redirect_uri: input.redirectUri,
  });
  if (input.provider === "google") body.set("grant_type", "authorization_code");
  const response = await call(SPECS[input.provider].tokenUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  if (response.status >= 500) {
    throw new OAuthFlowError("provider_unavailable", `token endpoint answered ${response.status}`);
  }
  const payload = await readJson(response);
  const error = typeof payload.error === "string" ? payload.error : undefined;
  // Google answers 400 invalid_grant, GitHub answers 200 bad_verification_code, for the
  // same situation: the code was used, is too old, or the verifier does not match.
  if (error === "invalid_grant" || error === "bad_verification_code") {
    throw new OAuthFlowError("expired", `token exchange refused: ${error}`);
  }
  const token = typeof payload.access_token === "string" ? payload.access_token : undefined;
  if (!response.ok || error || !token) {
    throw new OAuthFlowError(
      "provider_error",
      `token exchange failed: ${response.status}${error ? ` ${error}` : ""}`
    );
  }
  return token;
}

async function googleProfile(token: string): Promise<OAuthProfile> {
  const response = await call(GOOGLE_USERINFO, {
    headers: { accept: "application/json", authorization: `Bearer ${token}` },
  });
  if (response.status >= 500) {
    throw new OAuthFlowError("provider_unavailable", `userinfo answered ${response.status}`);
  }
  if (!response.ok) {
    throw new OAuthFlowError("provider_error", `userinfo answered ${response.status}`);
  }
  const info = await readJson(response);
  const sub = typeof info.sub === "string" ? info.sub : "";
  if (!sub) throw new OAuthFlowError("provider_error", "userinfo without sub");
  const email = typeof info.email === "string" ? info.email.trim() : "";
  // Only the boolean true counts. A missing claim, "true" as a string or false all mean
  // Google did not vouch for this address.
  const verified = info.email_verified === true;
  const name = typeof info.name === "string" ? info.name.trim() : "";
  return {
    providerUserId: sub,
    verifiedEmail: email && verified ? email : null,
    name,
  };
}

async function githubProfile(token: string): Promise<OAuthProfile> {
  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "user-agent": "PROOFCORE",
    "x-github-api-version": "2022-11-28",
  };
  const [userResponse, emailsResponse] = await Promise.all([
    call(GITHUB_USER, { headers }),
    call(GITHUB_EMAILS, { headers }),
  ]);
  for (const response of [userResponse, emailsResponse]) {
    if (response.status >= 500) {
      throw new OAuthFlowError("provider_unavailable", `GitHub answered ${response.status}`);
    }
    if (!response.ok) {
      throw new OAuthFlowError("provider_error", `GitHub answered ${response.status}`);
    }
  }
  const user = await readJson(userResponse);
  const id = typeof user.id === "number" || typeof user.id === "string" ? String(user.id) : "";
  if (!id) throw new OAuthFlowError("provider_error", "GitHub user without id");
  let emails: unknown;
  try {
    emails = await emailsResponse.json();
  } catch {
    emails = [];
  }
  // The primary address, and only if GitHub marks it verified. A verified secondary is
  // not taken instead: the person chose which address speaks for them.
  const primary = Array.isArray(emails)
    ? (emails as { email?: unknown; primary?: unknown; verified?: unknown }[]).find(
        (entry) => entry.primary === true
      )
    : undefined;
  const verifiedEmail =
    primary && primary.verified === true && typeof primary.email === "string"
      ? primary.email.trim()
      : null;
  const name =
    typeof user.name === "string" && user.name.trim()
      ? user.name.trim()
      : typeof user.login === "string"
        ? user.login
        : "";
  return { providerUserId: id, verifiedEmail: verifiedEmail || null, name };
}

export async function fetchProfile(input: {
  provider: OAuthProvider;
  credentials: OAuthCredentials;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<OAuthProfile> {
  const token = await exchangeCode(input);
  return input.provider === "google" ? googleProfile(token) : githubProfile(token);
}
