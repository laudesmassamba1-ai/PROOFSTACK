import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { endsSession } from "../src/crawl.js";
import { auditSite, type LoginQuestion, type SiteAuditOptions } from "../src/site-audit.js";

/**
 * "It signs in, then it is signed out again, so it never checks the private pages."
 *
 * The site below does what real ones do: several ways out in its menu, a session cookie it
 * renews on every page, and, when told to, a session it closes in the middle of the scan.
 */
const PASSWORD = "correct horse battery";
const PRIVATE = ["/home", "/clients", "/invoices", "/settings", "/team"];
let server: Server;
let base = "";
let token = 0;
let signIns = 0;
let signedOut = 0;
let closeAfter = Number.POSITIVE_INFINITY;
let served = 0;
/** Every page asked, with "member" when the session was good. */
let asked: string[] = [];

beforeEach(async () => {
  token = 0;
  signIns = 0;
  signedOut = 0;
  served = 0;
  closeAfter = Number.POSITIVE_INFINITY;
  asked = [];
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const html = (title: string, body: string, headers: Record<string, string> = {}) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", ...headers });
      response.end(
        `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`
      );
    };
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const live =
        token > 0 && (request.headers.cookie ?? "").includes(`sid=t${token};`.slice(0, -1));
      asked.push(`${live ? "member" : "visitor"} ${path}`);
      if (path === "/login" && request.method === "POST") {
        if (new URLSearchParams(raw).get("password") !== PASSWORD) {
          html("Sign in", "<p>Invalid credentials</p><input type=password name=password>");
          return;
        }
        signIns += 1;
        token += 1;
        response.writeHead(302, { location: "/home", "set-cookie": `sid=t${token}; Path=/` });
        response.end();
        return;
      }
      if (path === "/login") {
        html(
          "Sign in",
          '<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Sign in</button></form>'
        );
        return;
      }
      if (/log-out|sign_out|bye/.test(path) || url.search.includes("action=logout")) {
        signedOut += 1;
        token += 1;
        html("Bye", "");
        return;
      }
      if (path === "/" || path === "/about") {
        html(
          path === "/" ? "Public" : "About",
          '<a href="/about">About</a> <a href="/team">Team</a> <a href="/login">Sign in</a>'
        );
        return;
      }
      if (!live) {
        response.writeHead(302, { location: "/login" });
        response.end();
        return;
      }
      if (PRIVATE.includes(path)) {
        served += 1;
        if (served === closeAfter) {
          token += 1;
          response.writeHead(302, { location: "/login" });
          response.end();
          return;
        }
        // A new cookie with every page: the one of the sign-in stops working.
        token += 1;
        html(
          path.slice(1),
          `${PRIVATE.map((to) => `<a href="${to}">${to}</a>`).join(" ")}
           <a href="/account/log-out">Leave</a> <a href="/users/sign_out">Leave</a>
           <a href="/index.php?action=logout">Leave</a> <a href="/bye"><b>Sign out</b></a>`,
          { "set-cookie": `sid=t${token}; Path=/` }
        );
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => void server.close(() => resolve())));

const account = (password = PASSWORD) => ({
  loginPageUrl: `${base}/login`,
  email: "qa@example.com",
  password,
});
const audit = (more: Partial<SiteAuditOptions>) =>
  auditSite({ url: `${base}/`, allowPrivate: true, crawl: { maxPages: 20 }, ...more });
const paths = (pages: { url: string; access?: string }[], access: string) =>
  pages
    .filter((page) => page.access === access)
    .map((page) => new URL(page.url).pathname)
    .sort();

describe("a site read before and after the sign-in", () => {
  it("reads every public page as a visitor, then every private page as a member", async () => {
    const result = await audit({ login: account(), publicFirst: true });
    expect(result.login?.ok).toBe(true);
    expect(paths(result.site.pages, "public")).toEqual(["/", "/about", "/login"]);
    expect(paths(result.site.pages, "member")).toEqual([...PRIVATE].sort());
    expect(result.site.pages.every((page) => page.measured)).toBe(true);
    const signIn = asked.findIndex((entry) => entry.startsWith("member"));
    expect(asked.slice(0, signIn)).toEqual(
      expect.arrayContaining(["visitor /", "visitor /about", "visitor /team"])
    );
  });

  it("never follows a way out, whatever its address or its label", async () => {
    await audit({ login: account(), publicFirst: true });
    expect(signedOut).toBe(0);
    expect(signIns).toBe(1);
  });

  it("signs in again when the site closes the session, and loses no page", async () => {
    closeAfter = 4;
    const result = await audit({ login: account(), publicFirst: true });
    expect(signIns).toBeGreaterThan(1);
    expect(result.session).toMatchObject({ lost: false });
    expect(result.session?.renewed).toBeGreaterThan(0);
    expect(paths(result.site.pages, "member")).toEqual([...PRIVATE].sort());
  });

  it("asks for the account after the public pages, again after a refusal, then goes on", async () => {
    const questions: LoginQuestion[] = [];
    const before: string[][] = [];
    const result = await audit({
      askLogin: async (question) => {
        questions.push(question);
        before.push([...asked]);
        return account(questions.length === 1 ? "wrong" : PASSWORD);
      },
    });
    expect(questions.map((question) => question.refused)).toEqual([false, true]);
    expect(questions[0]).toMatchObject({ loginUrl: `${base}/login`, publicPages: 3 });
    expect(before[0]).toEqual(expect.arrayContaining(["visitor /about"]));
    expect(result.login?.ok).toBe(true);
    expect(paths(result.site.pages, "member")).toEqual([...PRIVATE].sort());
  });

  it("keeps the public pages when the person declines, and lists what stayed closed", async () => {
    const result = await audit({ askLogin: async () => null });
    expect(result.login).toBeNull();
    expect(paths(result.site.pages, "public")).toEqual(["/", "/about", "/login"]);
    expect(paths(result.site.pages, "member")).toEqual([]);
    expect(result.site.skipped).toContainEqual({ url: `${base}/team`, reason: "needs an account" });
  });
});

describe("addresses that sign a visitor out", () => {
  it.each([
    "/logout",
    "/account/log-out",
    "/users/sign_out",
    "/wp-login.php?action=logout&_wpnonce=1",
    "/se-d%C3%A9connecter",
    "/deconnexion",
    "/session/end",
    "/#/logout",
  ])("recognises %s", (path) => expect(endsSession(`https://example.com${path}`)).toBe(true));
  it.each(["/blog-output", "/catalog-outlet", "/login", "/dialog/outdoor", "/design-offers"])(
    "leaves %s alone",
    (path) => expect(endsSession(`https://example.com${path}`)).toBe(false)
  );
});
