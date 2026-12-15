/**
 * A site with members' pages, for the suites: a public home, a form that posts, a session
 * cookie, and pages nobody reads without it. Served on `/__private/` by the e2e server.
 */
const EMAIL = "member@example.test";
const PASSWORD = "open sesame";
const BASE = "/__private";

const html = (title: string, body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width"><meta name="description" content="${title}, a page of the private fixture"></head><body><main><h1>${title}</h1>${body}</main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } }
  );

const menu = `<nav><a href="${BASE}/dashboard">Dashboard</a> <a href="${BASE}/clients">Clients</a> <a href="${BASE}/invoices">Invoices</a> <a href="${BASE}/logout">Sign out</a></nav>`;
const PAGES: Record<string, [title: string, body: string]> = {
  "/dashboard": ["Dashboard", `${menu}<p>Welcome back to your account.</p>`],
  "/clients": ["Clients", `${menu}<p>Three clients are waiting for an answer.</p>`],
  "/invoices": ["Invoices", `${menu}<p>No invoice is late.</p><img src="/missing-picture.png">`],
};

export async function privateSite(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname.slice(BASE.length).replace(/\/$/, "") || "/";
  if (path === "/") {
    return html(
      "Private fixture",
      `<p>A public home page that says what the product does.</p><a href="${BASE}/login">Sign in</a>`
    );
  }
  if (path === "/login" && request.method === "POST") {
    const form = new URLSearchParams(await request.text());
    if (form.get("email") === EMAIL && form.get("password") === PASSWORD) {
      return new Response(null, {
        status: 303,
        headers: {
          location: `${BASE}/dashboard`,
          "set-cookie": `member=yes; Path=${BASE}; HttpOnly; SameSite=Lax`,
        },
      });
    }
  }
  if (path === "/login") {
    return html(
      "Sign in",
      `<form method="post" action="${BASE}/login"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button>Sign in</button></form>`,
      request.method === "POST" ? 401 : 200
    );
  }
  const page = PAGES[path];
  if (!page) return html("Not found", "<p>This page does not exist.</p>", 404);
  if (!/(?:^|;\s*)member=yes/.test(request.headers.get("cookie") ?? "")) {
    return new Response(null, { status: 303, headers: { location: `${BASE}/login` } });
  }
  return html(...page);
}
