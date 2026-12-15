import { serve } from "@hono/node-server";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";

/**
 * The API with both sign-in providers configured, for `tests/e2e/oauth-buttons.spec.ts` only.
 *
 * The suite's main server has no OAuth credentials, which is what proves the buttons stay
 * hidden. This one runs the same application with made-up credentials and plays the far end:
 *
 *  - the redirect to the provider's consent page is pointed at `/__provider/authorize`;
 *  - the server-side calls to the documented provider URLs are answered here, and the
 *    token is given only when the PKCE verifier matches the challenge sent at the start.
 *
 * No request reaches Google or GitHub: this proves our side of the journey, not theirs.
 */
const PORT = Number(process.env.PORT ?? 8791);
const ORIGIN = `http://localhost:${PORT}`;
const CONSENT: Record<string, "google" | "github"> = {
  "https://accounts.google.com": "google",
  "https://github.com": "github",
};
/** authorization code -> PKCE challenge */
const codes = new Map<string, string>();
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (
    url === "https://oauth2.googleapis.com/token" ||
    url === "https://github.com/login/oauth/access_token"
  ) {
    const form = new URLSearchParams(String(init?.body));
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(form.get("code_verifier") ?? "")
    );
    const code = form.get("code") ?? "";
    const matches = codes.get(code) === Buffer.from(digest).toString("base64url");
    codes.delete(code);
    return matches
      ? Response.json({ access_token: "e2e-token", token_type: "bearer" })
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
    return Response.json({
      sub: "e2e-google",
      email: "google.e2e@example.com",
      email_verified: true,
      name: "Awa Google",
    });
  }
  if (url === "https://api.github.com/user") {
    return Response.json({ id: 4242, login: "e2e-github", name: null });
  }
  if (url === "https://api.github.com/user/emails") {
    return Response.json([{ email: "github.e2e@example.com", primary: true, verified: true }]);
  }
  return realFetch(input, init);
};

const db = NodeSqliteDatabase.open(":memory:");
await migrate(db, migrationFiles());
const { app } = createApp({
  db,
  env: {
    NODE_ENV: "test",
    API_ORIGIN: ORIGIN,
    WEB_ORIGIN: process.env.WEB_ORIGIN,
    GOOGLE_CLIENT_ID: "e2e-google-client",
    GOOGLE_CLIENT_SECRET: "e2e-not-a-secret",
    GITHUB_CLIENT_ID: "e2e-github-client",
    GITHUB_CLIENT_SECRET: "e2e-not-a-secret",
  },
});

function consent(url: URL): Response {
  const back = (extra: Record<string, string>) => {
    const target = new URL(url.searchParams.get("redirect_uri") ?? ORIGIN);
    for (const [key, value] of Object.entries(extra)) target.searchParams.set(key, value);
    target.searchParams.set("state", url.searchParams.get("state") ?? "");
    return target.toString().replaceAll("&", "&amp;");
  };
  const code = crypto.randomUUID();
  codes.set(code, url.searchParams.get("code_challenge") ?? "");
  return new Response(
    `<!doctype html><html lang="en"><title>Consent</title><h1>Test provider</h1>
     <a href="${back({ code })}">Allow</a> <a href="${back({ error: "access_denied" })}">Deny</a>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

serve(
  {
    port: PORT,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/__provider/authorize") return consent(url);
      const response = await app.fetch(request);
      const location = response.headers.get("location");
      const target = location ? new URL(location, ORIGIN) : null;
      if (!target || !CONSENT[target.origin]) return response;
      const headers = new Headers(response.headers);
      headers.set("location", `${ORIGIN}/__provider/authorize${target.search}`);
      return new Response(null, { status: response.status, headers });
    },
  },
  () => console.log(`[api] e2e oauth server on ${ORIGIN}`)
);
