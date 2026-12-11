import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { browsers, findChromium } from "@proofcore/adapter-browser";
import { auditSite } from "@proofcore/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRenderer } from "../src/local-renderer.js";

/**
 * Signing in has to work through the real form, not only through an injected stub.
 *
 * The fixture is a normal site: the home page is public, the login form posts JSON with
 * fetch, the server answers with a session cookie, and the dashboard links to a settings
 * page that a signed-out visitor cannot see. A successful audit therefore proves three
 * things at once — Chromium filled the fields, the session survived the navigation, and
 * the crawl carried the cookie into the private pages.
 */
let hasChromium = true;
try {
  findChromium({});
} catch {
  hasChromium = false;
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width"><meta name="description" content="${title} fixture"></head><body><main>${body}</main></body></html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const cookie = request.headers.cookie ?? "";
  if (url.pathname === "/api/login") {
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = JSON.parse(raw || "{}") as { email?: string; password?: string };
      if (body.email === "qa@example.com" && body.password === "correct horse") {
        response.writeHead(200, {
          "content-type": "application/json",
          "set-cookie": "sid=ok; Path=/; HttpOnly; SameSite=Lax",
        });
        response.end(JSON.stringify({ ok: true }));
        return;
      }
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: false }));
    });
    return;
  }
  if (url.pathname === "/login") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      page(
        "Sign in",
        `<h1>Sign in</h1><form id="f"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Se connecter</button></form><script>f.addEventListener("submit", async (event) => { event.preventDefault(); const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.email.value, password: f.password.value }) }); if (r.ok) { localStorage.setItem("auth", "ok"); location.href = "/dashboard"; } });</script>`
      )
    );
    return;
  }
  if (url.pathname === "/welcome") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      page(
        "Welcome",
        `<h1>Welcome</h1><button id="go" type="button">Se connecter</button><div id="auth"></div><div id="app" style="display:none">Dashboard</div><script>go.addEventListener("click", () => { auth.innerHTML = '<form id="f"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Se connecter</button></form>'; f.addEventListener("submit", async (event) => { event.preventDefault(); const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.email.value, password: f.password.value }) }); if (r.ok) { auth.style.display = "none"; app.style.display = "block"; localStorage.setItem("auth", "ok"); } }); });</script>`
      )
    );
    return;
  }
  if (!cookie.includes("sid=ok")) {
    response.writeHead(302, { location: "/login" });
    response.end();
    return;
  }
  if (url.pathname === "/" || url.pathname === "/dashboard") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(page("Dashboard", `<h1>Dashboard</h1><a href="/settings">Settings</a>`));
    return;
  }
  if (url.pathname === "/settings") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(page("Settings", `<h1>Settings</h1>`));
    return;
  }
  if (url.pathname === "/connexion-lente") {
    // A single-page app that boots slowly: the first screen says "Chargement",
    // the form only exists four seconds later. The old settle() returned on the
    // iframe count (zero) and read an empty shell, so the login detection
    // reported "no field" on a page that has one.
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      page(
        "Connexion",
        `<div id="root">Chargement de l'application</div><script>
          setTimeout(() => {
            document.getElementById("root").innerHTML =
              '<form id="f"><label>Adresse e-mail <input type="email" name="email"></label>' +
              '<label>Mot de passe <input type="password" name="password"></label>' +
              '<button type="submit">Se connecter</button></form>';
            document.getElementById("f").addEventListener("submit", async (event) => {
              event.preventDefault();
              const r = await fetch("/api/login", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ email: event.target.email.value, password: event.target.password.value }),
              });
              if (r.ok) {
                document.getElementById("root").innerHTML = "<h1>Tableau de bord</h1>";
                localStorage.setItem("auth", "ok");
              }
            });
          }, 4000);
        </script>`
      )
    );
    return;
  }
  if (url.pathname === "/app") {
    // Eleven declared destinations, one destructive control: the explorer must open the
    // first ten and never click "supprimer".
    const destinations = [
      "messages",
      "profil",
      "parametres",
      ...Array.from({ length: 8 }, (_, index) => `vue-${index + 1}`),
    ];
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      page(
        "App",
        `<h1>App</h1><nav>${destinations
          .map((name) => `<button type="button" data-go="${name}">${name}</button>`)
          .join(
            ""
          )}<button type="button" data-go="supprimer">Supprimer</button></nav><section id="panel">Accueil</section><script>document.addEventListener("click", (event) => { const button = event.target.closest("[data-go]"); if (!button) return; document.querySelector("#panel").textContent = "Écran " + button.dataset.go; });</script>`
      )
    );
    return;
  }
  response.writeHead(404, { "content-type": "text/html" });
  response.end(page("Missing", `<h1>Missing</h1>`));
});

describe.skipIf(!hasChromium)("audit sign-in in a real browser", () => {
  let origin = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    // Chromium keeps its sockets alive; close them so the fixture server can stop.
    await browsers.dispose().catch(() => undefined);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }, 30_000);

  it("fills the form, keeps the session and crawls the private pages", async () => {
    const result = await auditSite({
      url: origin,
      allowPrivate: true,
      renderer: localRenderer,
      crawl: { maxPages: 10 },
      login: {
        loginPageUrl: `${origin}/login`,
        email: "qa@example.com",
        password: "correct horse",
      },
    });
    expect(result.login?.ok).toBe(true);
    expect(result.login?.landedOn).toBe(`${origin}/dashboard`);
    const paths = result.site.pages.map((entry) => new URL(entry.url).pathname);
    expect(paths).toEqual(expect.arrayContaining(["/", "/dashboard", "/settings"]));
    expect(result.site.truncated).toBe(false);
  }, 60_000);

  it("clicks the sign-in control before filling the form it reveals", async () => {
    const result = await auditSite({
      url: origin,
      allowPrivate: true,
      renderer: localRenderer,
      crawl: { maxPages: 10 },
      login: {
        loginPageUrl: `${origin}/welcome`,
        email: "qa@example.com",
        password: "correct horse",
      },
    });
    // Success is the hidden login form and the visible app; the URL never changed.
    expect(result.login?.ok).toBe(true);
    expect(result.login?.landedOn).toBe(`${origin}/welcome`);
  }, 60_000);

  it("waits for a slow single-page app before declaring there is no form", async () => {
    // Regression: a SPA that shows "Chargement" for four seconds used to be read
    // as an empty shell, and the sign-in reported "no email/password field in the
    // rendered form" on a page that does have one.
    const signIn = await localRenderer.signIn?.({
      url: `${origin}/connexion-lente`,
      email: "qa@example.com",
      password: "correct horse",
    });
    expect(signIn?.ok).toBe(true);
  }, 60_000);

  it("opens the screens a control declares, refuses the destructive one and stops at ten", async () => {
    const signIn = await localRenderer.signIn?.({
      url: `${origin}/login`,
      email: "qa@example.com",
      password: "correct horse",
    });
    expect(signIn?.ok).toBe(true);

    const screens = await localRenderer.explore?.({ url: `${origin}/app` });
    expect(screens).toHaveLength(10);
    expect(screens?.map((screen) => screen.name)).toEqual([
      "messages",
      "profil",
      "parametres",
      "vue-1",
      "vue-2",
      "vue-3",
      "vue-4",
      "vue-5",
      "vue-6",
      "vue-7",
    ]);
    // A name that reads like a deletion is never clicked, even when it declares a route.
    expect(screens?.some((screen) => screen.name === "supprimer")).toBe(false);
    // Each screen keeps the control that opened it, and the document after the click.
    expect(screens?.[0]?.url).toBe(`${origin}/app#screen=messages`);
    expect(screens?.[0]?.html).toContain("Écran messages");
    expect(screens?.[0]?.status).toBe(200);
  }, 90_000);
});
