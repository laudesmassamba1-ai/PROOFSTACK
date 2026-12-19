import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeFlow, pkceChallenge } from "../src/oauth.js";
import { bootstrap, type Harness, json } from "./harness.js";

/**
 * "Continuer avec Google / GitHub", through the real app and a real SQLite database.
 *
 * Only the provider HTTP calls are replaced: `fetch` is stubbed with answers shaped like
 * the documented Google and GitHub responses. Everything on our side (state cookie, PKCE,
 * linking rules, session issue, redirects) runs as it does in production.
 */

const CONFIGURED = {
  GOOGLE_CLIENT_ID: "google-client-id.apps.example",
  GOOGLE_CLIENT_SECRET: "google-test-secret-value",
  GITHUB_CLIENT_ID: "Iv1.github-client-id",
  GITHUB_CLIENT_SECRET: "github-test-secret-value",
};
const WEB = "http://localhost:5173";
const ACCESS_TOKEN = "provider-access-token-value";

interface Recorded {
  url: string;
  method: string;
  body: string;
  headers: Headers;
}

type Answer = (request: Recorded) => Response | Promise<Response>;

let calls: Recorded[] = [];

function stubFetch(routes: Record<string, Answer>) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const recorded: Recorded = {
        url,
        method: init.method ?? "GET",
        body: typeof init.body === "string" ? init.body : "",
        headers: new Headers(init.headers),
      };
      calls.push(recorded);
      const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
      if (!key) throw new Error(`unexpected fetch to ${url}`);
      return (routes[key] as Answer)(recorded);
    })
  );
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function googleRoutes(profile: Record<string, unknown>): Record<string, Answer> {
  return {
    "https://oauth2.googleapis.com/token": () =>
      jsonResponse({ access_token: ACCESS_TOKEN, token_type: "Bearer", expires_in: 3599 }),
    "https://openidconnect.googleapis.com/v1/userinfo": () => jsonResponse(profile),
  };
}

function githubRoutes(
  user: Record<string, unknown>,
  emails: { email: string; primary: boolean; verified: boolean }[]
): Record<string, Answer> {
  return {
    "https://github.com/login/oauth/access_token": () =>
      jsonResponse({
        access_token: ACCESS_TOKEN,
        token_type: "bearer",
        scope: "read:user,user:email",
      }),
    "https://api.github.com/user/emails": () => jsonResponse(emails),
    "https://api.github.com/user": () => jsonResponse(user),
  };
}

function setCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

function cookieValue(response: Response, name: string): string | undefined {
  const line = setCookies(response).find((entry) => entry.startsWith(`${name}=`));
  return line?.split(";")[0]?.slice(name.length + 1);
}

async function start(h: Harness, provider: "google" | "github", next?: string) {
  const query = next === undefined ? "" : `?next=${encodeURIComponent(next)}`;
  const response = await h.request(`/api/auth/oauth/${provider}/start${query}`);
  return response;
}

async function startOk(h: Harness, provider: "google" | "github", next?: string) {
  const response = await start(h, provider, next);
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location") ?? "");
  const flow = cookieValue(response, "ps_oauth");
  expect(flow).toBeTruthy();
  return { location, flow: flow as string, response };
}

async function callback(
  h: Harness,
  provider: "google" | "github",
  query: Record<string, string>,
  flowCookie?: string
) {
  const search = new URLSearchParams(query).toString();
  return h.request(`/api/auth/oauth/${provider}/callback?${search}`, {
    ...(flowCookie ? { cookie: `ps_oauth=${flowCookie}` } : {}),
  });
}

async function fullFlow(h: Harness, provider: "google" | "github", next?: string) {
  const begun = await startOk(h, provider, next);
  const state = begun.location.searchParams.get("state") ?? "";
  const response = await callback(h, provider, { code: "auth-code-123", state }, begun.flow);
  return { begun, response };
}

async function sessionFor(h: Harness, response: Response) {
  const token = cookieValue(response, "ps_session");
  expect(token, "a session cookie is issued").toBeTruthy();
  const session = await h.request("/api/auth/session", { cookie: `ps_session=${token}` });
  return json<{
    user: { id: string; email: string; emailVerified: boolean } | null;
    workspaces: { id: string }[];
  }>(session);
}

function errorOf(response: Response): string | null {
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location") ?? "");
  expect(location.origin).toBe(WEB);
  expect(location.pathname).toBe("/signin");
  return location.searchParams.get("oauth_error");
}

async function identities(h: Harness) {
  return h.services.db
    .prepare("SELECT provider, provider_user_id, user_id, email FROM oauth_identities")
    .all<{ provider: string; provider_user_id: string; user_id: string; email: string }>();
}

async function userCount(h: Harness): Promise<number> {
  const row = await h.services.db.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  return Number(row?.n ?? 0);
}

let logged: string[] = [];

beforeEach(() => {
  logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  // Nothing secret may reach the logs, whatever the test did.
  const all = logged.join("\n");
  for (const secret of [
    CONFIGURED.GOOGLE_CLIENT_SECRET,
    CONFIGURED.GITHUB_CLIENT_SECRET,
    ACCESS_TOKEN,
    "auth-code-123",
  ]) {
    expect(all).not.toContain(secret);
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OAuth providers not configured", () => {
  it("reports both providers off and answers 404 on start", async () => {
    const h = await bootstrap();
    const providers = await h.request("/api/auth/providers");
    expect(providers.status).toBe(200);
    expect(await providers.json()).toMatchObject({ providers: { google: false, github: false } });

    for (const provider of ["google", "github"] as const) {
      const response = await start(h, provider);
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      expect(cookieValue(response, "ps_oauth")).toBeUndefined();
      expect((await json<{ error: { code: string } }>(response)).error.code).toBe(
        "oauth_provider_not_configured"
      );
    }
  });

  it("treats half a configuration as not configured", async () => {
    const h = await bootstrap({ GOOGLE_CLIENT_ID: "only-the-id" });
    expect(await (await h.request("/api/auth/providers")).json()).toMatchObject({
      providers: { google: false, github: false },
    });
    expect((await start(h, "google")).status).toBe(404);
  });

  it("reports exactly the providers that have both values", async () => {
    const h = await bootstrap({
      GITHUB_CLIENT_ID: CONFIGURED.GITHUB_CLIENT_ID,
      GITHUB_CLIENT_SECRET: CONFIGURED.GITHUB_CLIENT_SECRET,
    });
    expect(await (await h.request("/api/auth/providers")).json()).toMatchObject({
      providers: { google: false, github: true },
    });
  });
});

describe("OAuth start", () => {
  it("redirects to Google with PKCE S256, a random state and the callback URI", async () => {
    // Loopback only: the shared harness also allows an https origin, which turns Secure on.
    const h = await bootstrap({ ...CONFIGURED, WEB_ORIGIN: WEB });
    const { location, response } = await startOk(h, "google");
    expect(`${location.origin}${location.pathname}`).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth"
    );
    expect(location.searchParams.get("client_id")).toBe(CONFIGURED.GOOGLE_CLIENT_ID);
    expect(location.searchParams.get("response_type")).toBe("code");
    expect(location.searchParams.get("scope")).toBe("openid email profile");
    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:8787/api/auth/oauth/google/callback"
    );
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((location.searchParams.get("state") ?? "").length).toBeGreaterThanOrEqual(32);
    expect(response.headers.get("location")).not.toContain(CONFIGURED.GOOGLE_CLIENT_SECRET);

    const flowCookie = setCookies(response).find((line) => line.startsWith("ps_oauth="));
    expect(flowCookie).toContain("HttpOnly");
    expect(flowCookie).toContain("SameSite=Lax");
    expect(flowCookie).toContain("Path=/api/auth/oauth");
    expect(flowCookie).toContain("Max-Age=600");
    // Loopback http: a Secure cookie would never come back.
    expect(flowCookie).not.toContain("Secure");

    const again = await startOk(h, "google");
    expect(again.location.searchParams.get("state")).not.toBe(location.searchParams.get("state"));
  });

  it("redirects to GitHub with the user:email scope and PKCE", async () => {
    const h = await bootstrap(CONFIGURED);
    const { location } = await startOk(h, "github");
    expect(`${location.origin}${location.pathname}`).toBe(
      "https://github.com/login/oauth/authorize"
    );
    expect(location.searchParams.get("scope")).toContain("user:email");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:8787/api/auth/oauth/github/callback"
    );
  });

  it("marks the flow cookie Secure on an https deployment and uses the configured callback origin", async () => {
    const h = await bootstrap({
      ...CONFIGURED,
      WEB_ORIGIN: "https://proofcore.online",
      OAUTH_CALLBACK_ORIGIN: "https://proofcore.online",
    });
    expect(await (await h.request("/api/auth/providers")).json()).toEqual({
      providers: { google: true, github: true },
      callbackOrigin: "https://proofcore.online",
    });
    const { location, response } = await startOk(h, "google");
    expect(location.searchParams.get("redirect_uri")).toBe(
      "https://proofcore.online/api/auth/oauth/google/callback"
    );
    expect(setCookies(response).find((line) => line.startsWith("ps_oauth="))).toContain("Secure");
  });

  it.each([
    "//evil.example/app",
    "https://evil.example/app",
    "/\\evil.example",
    "javascript:alert(1)",
    "app",
    "/app\u0000",
  ])("refuses the return path %j and never redirects off-site", async (next) => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({});
    const response = await start(h, "google", next);
    expect(errorOf(response)).toBe("invalid_request");
    expect(calls).toHaveLength(0);
    expect(cookieValue(response, "ps_oauth") ?? "").toBe("");
  });

  it("rate-limits starts per address", async () => {
    const h = await bootstrap({ ...CONFIGURED, OAUTH_RATE_LIMIT: "2" });
    await startOk(h, "google");
    await startOk(h, "google");
    const third = await start(h, "google");
    expect(errorOf(third)).toBe("rate_limited");
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("OAuth callback — Google", () => {
  it("creates a new account with a workspace, signs in, and opens the onboarding", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(
      googleRoutes({
        sub: "google-sub-1",
        email: "Nadia@Example.com",
        email_verified: true,
        name: "Nadia Diallo",
      })
    );
    const { begun, response } = await fullFlow(h, "google");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${WEB}/app/onboarding`);

    const session = await sessionFor(h, response);
    expect(session.user?.email).toBe("Nadia@Example.com");
    expect(session.user?.emailVerified).toBe(true);
    expect(session.workspaces).toHaveLength(1);
    expect(cookieValue(response, "ps_csrf")).toBeTruthy();
    // The flow cookie is spent.
    expect(setCookies(response).some((line) => /^ps_oauth=;.*Max-Age=0/.test(line))).toBe(true);

    expect(await identities(h)).toEqual([
      {
        provider: "google",
        provider_user_id: "google-sub-1",
        user_id: session.user?.id,
        email: "Nadia@Example.com",
      },
    ]);

    // PKCE: the verifier sent to the token endpoint is the one behind the challenge.
    const tokenCall = calls.find((call) => call.url === "https://oauth2.googleapis.com/token");
    expect(tokenCall?.method).toBe("POST");
    const form = new URLSearchParams(tokenCall?.body);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("auth-code-123");
    expect(form.get("client_id")).toBe(CONFIGURED.GOOGLE_CLIENT_ID);
    expect(form.get("redirect_uri")).toBe("http://localhost:8787/api/auth/oauth/google/callback");
    const verifier = form.get("code_verifier") ?? "";
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(await pkceChallenge(verifier)).toBe(begun.location.searchParams.get("code_challenge"));
    const userinfo = calls.find((call) => call.url.startsWith("https://openidconnect"));
    expect(userinfo?.headers.get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
  });

  it("signs the same Google account back in without creating a second user", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(
      googleRoutes({ sub: "google-sub-2", email: "back@example.com", email_verified: true })
    );
    const first = await fullFlow(h, "google");
    const firstUser = (await sessionFor(h, first.response)).user?.id;
    const second = await fullFlow(h, "google");
    expect(second.response.headers.get("location")).toBe(`${WEB}/app`);
    expect((await sessionFor(h, second.response)).user?.id).toBe(firstUser);
    expect(await userCount(h)).toBe(1);
  });

  it("honours a validated return path", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(googleRoutes({ sub: "g-3", email: "plan@example.com", email_verified: true }));
    const { response } = await fullFlow(h, "google", "/app/billing?plan=developer");
    expect(response.headers.get("location")).toBe(`${WEB}/app/billing?plan=developer`);
  });

  it("refuses an address Google does not mark verified, and creates nothing", async () => {
    const h = await bootstrap(CONFIGURED);
    for (const claim of [false, "true", undefined]) {
      stubFetch(
        googleRoutes({ sub: "g-unverified", email: "maybe@example.com", email_verified: claim })
      );
      const { response } = await fullFlow(h, "google");
      expect(errorOf(response)).toBe("email_unverified");
      expect(cookieValue(response, "ps_session")).toBeUndefined();
    }
    expect(await userCount(h)).toBe(0);
    expect(await identities(h)).toEqual([]);
  });

  it("links to an existing account whose address is verified", async () => {
    const h = await bootstrap(CONFIGURED);
    const account = await h.signUp("ada@example.com");
    await h.services.store.markEmailVerified(account.userId);
    stubFetch(googleRoutes({ sub: "g-ada", email: "ADA@example.com", email_verified: true }));
    const { response } = await fullFlow(h, "google");
    expect(response.headers.get("location")).toBe(`${WEB}/app`);
    expect((await sessionFor(h, response)).user?.id).toBe(account.userId);
    expect(await userCount(h)).toBe(1);
    expect((await identities(h)).map((row) => row.user_id)).toEqual([account.userId]);
  });

  it("keeps the language of the page that started a new account", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(googleRoutes({ sub: "g-en", email: "en@example.com", email_verified: true }));
    const begun = await h.request("/api/auth/oauth/google/start?lang=en");
    const location = new URL(begun.headers.get("location") ?? "");
    const response = await callback(
      h,
      "google",
      { code: "auth-code-123", state: location.searchParams.get("state") ?? "" },
      cookieValue(begun, "ps_oauth")
    );
    const row = await h.services.db
      .prepare("SELECT locale FROM users WHERE email = ?")
      .bind("en@example.com")
      .first<{ locale: string | null }>();
    expect(response.status).toBe(302);
    expect(row?.locale).toBe("en");
  });

  it("tells the owner when a sign-in is linked to their account", async () => {
    const h = await bootstrap(CONFIGURED);
    const account = await h.signUp("ada@example.com");
    await h.services.store.markEmailVerified(account.userId);
    stubFetch(googleRoutes({ sub: "g-ada", email: "ada@example.com", email_verified: true }));
    await fullFlow(h, "google");
    await h.services.email.idle();
    const linked = await h.services.db
      .prepare("SELECT subject FROM email_outbox WHERE kind = 'identity_linked'")
      .all<{ subject: string }>();
    expect(linked.map((row) => row.subject)).toEqual([
      "Google ouvre maintenant votre compte PROOFCORE",
    ]);
    // The same link again is not news.
    stubFetch(googleRoutes({ sub: "g-ada", email: "ada@example.com", email_verified: true }));
    await fullFlow(h, "google");
    await h.services.email.idle();
    const again = await h.services.db
      .prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE kind = 'identity_linked'")
      .first<{ n: number }>();
    expect(Number(again?.n)).toBe(1);
  });

  it("refuses to link an existing account that never verified its address", async () => {
    const h = await bootstrap(CONFIGURED);
    await h.signUp("squatted@example.com");
    stubFetch(
      googleRoutes({ sub: "g-victim", email: "squatted@example.com", email_verified: true })
    );
    const { response } = await fullFlow(h, "google");
    expect(errorOf(response)).toBe("account_exists");
    expect(cookieValue(response, "ps_session")).toBeUndefined();
    expect(await identities(h)).toEqual([]);
  });

  it("refuses a mismatched state before calling the provider", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(googleRoutes({ sub: "g", email: "x@example.com", email_verified: true }));
    const begun = await startOk(h, "google");
    const state = begun.location.searchParams.get("state") ?? "";
    const forged = `${state.slice(0, -1)}${state.endsWith("A") ? "B" : "A"}`;
    const response = await callback(
      h,
      "google",
      { code: "auth-code-123", state: forged },
      begun.flow
    );
    expect(errorOf(response)).toBe("state_mismatch");
    expect(calls).toHaveLength(0);
    expect(await userCount(h)).toBe(0);
  });

  it("refuses a callback whose flow cookie belongs to the other provider", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({});
    const begun = await startOk(h, "github");
    const state = begun.location.searchParams.get("state") ?? "";
    const response = await callback(h, "google", { code: "auth-code-123", state }, begun.flow);
    expect(errorOf(response)).toBe("state_mismatch");
    expect(calls).toHaveLength(0);
  });

  it("refuses a callback without the flow cookie as expired", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({});
    const begun = await startOk(h, "google");
    const state = begun.location.searchParams.get("state") ?? "";
    const response = await callback(h, "google", { code: "auth-code-123", state });
    expect(errorOf(response)).toBe("expired");
    expect(calls).toHaveLength(0);
  });

  it("refuses a flow older than ten minutes", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({});
    const stale = encodeFlow({
      provider: "google",
      state: "s".repeat(43),
      verifier: "v".repeat(43),
      next: "",
      expiresAt: Date.now() - 1,
    });
    const response = await callback(h, "google", { code: "c", state: "s".repeat(43) }, stale);
    expect(errorOf(response)).toBe("expired");
    expect(calls).toHaveLength(0);
  });

  it("re-validates the return path carried by the cookie", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({});
    const tampered = encodeFlow({
      provider: "google",
      state: "s".repeat(43),
      verifier: "v".repeat(43),
      next: "//evil.example",
      expiresAt: Date.now() + 60_000,
    });
    const response = await callback(h, "google", { code: "c", state: "s".repeat(43) }, tampered);
    expect(errorOf(response)).toBe("invalid_request");
    expect(calls).toHaveLength(0);
  });

  it("explains a refused consent", async () => {
    const h = await bootstrap(CONFIGURED);
    const begun = await startOk(h, "google");
    const state = begun.location.searchParams.get("state") ?? "";
    const response = await callback(h, "google", { error: "access_denied", state }, begun.flow);
    expect(errorOf(response)).toBe("access_denied");
  });

  it("reports a provider that is down, whether unreachable or answering 5xx", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({
      "https://oauth2.googleapis.com/token": () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(errorOf((await fullFlow(h, "google")).response)).toBe("provider_unavailable");

    stubFetch({
      "https://oauth2.googleapis.com/token": () => jsonResponse({ access_token: ACCESS_TOKEN }),
      "https://openidconnect.googleapis.com/v1/userinfo": () =>
        new Response("busy", { status: 503 }),
    });
    const response = (await fullFlow(h, "google")).response;
    expect(errorOf(response)).toBe("provider_unavailable");
    expect(await response.text()).not.toMatch(/at .*\.ts/);
  });

  it("reports a spent or replayed code as expired", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({
      "https://oauth2.googleapis.com/token": () => jsonResponse({ error: "invalid_grant" }, 400),
    });
    expect(errorOf((await fullFlow(h, "google")).response)).toBe("expired");
  });

  it("answers not_configured on a callback for a provider without credentials", async () => {
    const h = await bootstrap();
    const response = await callback(h, "google", { code: "c", state: "s" });
    expect(errorOf(response)).toBe("not_configured");
  });
});

describe("OAuth callback — GitHub", () => {
  it("creates a new account from the primary verified address", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(
      githubRoutes({ id: 4242, login: "kofi", name: null }, [
        { email: "kofi-old@example.com", primary: false, verified: true },
        { email: "kofi@example.com", primary: true, verified: true },
      ])
    );
    const { begun, response } = await fullFlow(h, "github");
    expect(response.headers.get("location")).toBe(`${WEB}/app/onboarding`);
    const session = await sessionFor(h, response);
    expect(session.user?.email).toBe("kofi@example.com");
    expect(session.workspaces).toHaveLength(1);
    expect(await identities(h)).toEqual([
      {
        provider: "github",
        provider_user_id: "4242",
        user_id: session.user?.id,
        email: "kofi@example.com",
      },
    ]);

    const tokenCall = calls.find((call) => call.url.startsWith("https://github.com/login"));
    expect(tokenCall?.headers.get("accept")).toBe("application/json");
    const form = new URLSearchParams(tokenCall?.body);
    expect(await pkceChallenge(form.get("code_verifier") ?? "")).toBe(
      begun.location.searchParams.get("code_challenge")
    );
    const apiCall = calls.find((call) => call.url === "https://api.github.com/user");
    expect(apiCall?.headers.get("user-agent")).toBeTruthy();
  });

  it("refuses when the primary address is not verified, even if another one is", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(
      githubRoutes({ id: 7, login: "ama" }, [
        { email: "ama@example.com", primary: true, verified: false },
        { email: "ama-verified@example.com", primary: false, verified: true },
      ])
    );
    expect(errorOf((await fullFlow(h, "github")).response)).toBe("email_unverified");
    expect(await userCount(h)).toBe(0);
  });

  it("reports GitHub's bad_verification_code (answered with 200) as expired", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch({
      "https://github.com/login/oauth/access_token": () =>
        jsonResponse({ error: "bad_verification_code" }),
    });
    expect(errorOf((await fullFlow(h, "github")).response)).toBe("expired");
  });

  it("links GitHub to an account already created through Google", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(googleRoutes({ sub: "g-both", email: "both@example.com", email_verified: true }));
    const viaGoogle = (await sessionFor(h, (await fullFlow(h, "google")).response)).user?.id;
    stubFetch(
      githubRoutes({ id: 99, login: "both" }, [
        { email: "both@example.com", primary: true, verified: true },
      ])
    );
    const viaGithub = (await sessionFor(h, (await fullFlow(h, "github")).response)).user?.id;
    expect(viaGithub).toBe(viaGoogle);
    expect((await identities(h)).map((row) => row.provider).sort()).toEqual(["github", "google"]);
  });
});

describe("OAuth accounts and passwords", () => {
  it("an account created through a provider has no usable password", async () => {
    const h = await bootstrap(CONFIGURED);
    stubFetch(googleRoutes({ sub: "g-pw", email: "nopw@example.com", email_verified: true }));
    await fullFlow(h, "google");
    const signIn = await h.request("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email: "nopw@example.com", password: "oauth$no-password" }),
    });
    expect(signIn.status).toBe(401);
  });
});
