import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { OwnershipRequired, runVisitors } from "../src/visitors.js";

/** A site with real sessions, and the two faults a crowd reveals. */
function site(fault?: "shared" | "cache" | "down") {
  const sessions = new Map<string, string>();
  let most = 0;
  let cached: string | null = null;
  let hits = 0;
  const server = createServer((request, response) => {
    hits += 1;
    const sid = /sid=([^;]+)/.exec(request.headers.cookie ?? "")?.[1] ?? "";
    const who = sessions.get(sid);
    if (fault === "down" && request.url === "/account") return response.writeHead(503).end();
    if (request.url === "/login" && request.method === "POST") {
      let body = "";
      request.on("data", (data) => {
        body += data;
      });
      request.on("end", () => {
        const form = new URLSearchParams(body);
        if (form.get("password") !== "right") {
          return response.writeHead(200, { "content-type": "text/html" }).end(LOGIN);
        }
        const id = fault === "shared" ? "everyone" : `s${sessions.size}`;
        sessions.set(id, form.get("email") ?? "");
        most = Math.max(most, sessions.size);
        response.writeHead(302, { location: "/account", "set-cookie": `sid=${id}; Path=/` }).end();
      });
      return;
    }
    if (request.url === "/login") {
      return response.writeHead(200, { "content-type": "text/html" }).end(LOGIN);
    }
    if (!who) return response.writeHead(302, { location: "/login" }).end();
    const page = `<h1>Account</h1><p>${who}</p><a href="/logout">Log out</a>`;
    if (fault === "cache") cached ??= page;
    response.writeHead(200, { "content-type": "text/html" }).end(cached ?? page);
  });
  return { server, most: () => most, hits: () => hits };
}
const LOGIN = `<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Sign in</button></form>`;

function* accounts(count: number, password = "right") {
  for (let index = 0; index < count; index += 1) {
    yield { email: `test${index}@example.com`, password };
  }
}

describe("many visitors at once", () => {
  let server: Server | undefined;
  const open = async (fault?: "shared" | "cache" | "down") => {
    const made = site(fault);
    server = made.server;
    await new Promise<void>((done) => server?.listen(0, "127.0.0.1", done));
    return { ...made, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
  };
  const run = (url: string, count: number, password?: string) =>
    runVisitors({
      url,
      allowPrivate: true,
      accounts: accounts(count, password),
      loginPageUrl: "/login",
      pages: ["/account"],
      concurrency: 25,
    });
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  it("signs every account in, and holds them all at the same time", async () => {
    const made = await open();
    const report = await run(made.url, 300);
    expect(report).toMatchObject({
      visitors: 300,
      signedInTogether: 300,
      refused: 0,
      mixUps: [],
      stopped: null,
    });
    expect(made.most()).toBe(300);
    expect(report.pages.count).toBe(300);
  });

  it("sees two people given the same session", async () => {
    const report = await run((await open("shared")).url, 10);
    expect(report.mixUps).toContainEqual({ kind: "same_session", page: null });
  });

  it("sees a page that shows someone else's account", async () => {
    const report = await run((await open("cache")).url, 10);
    expect(report.mixUps).toContainEqual({ kind: "other_account", page: "/account" });
  });

  it("stops when the site goes down instead of finishing it off", async () => {
    const made = await open("down");
    const report = await runVisitors({
      url: made.url,
      allowPrivate: true,
      visitors: 5_000,
      pages: ["/account"],
      concurrency: 25,
    });
    expect(report.stopped).toMatch(/more than half/);
    expect(made.hits()).toBeLessThan(200);
  });

  it("does not go on with passwords that are all refused, nor try two for one address", async () => {
    const made = await open();
    expect((await run(made.url, 500, "wrong")).stopped).toMatch(/refused/);
    const twice = await runVisitors({
      url: made.url,
      allowPrivate: true,
      loginPageUrl: "/login",
      accounts: ["wrong", "right"].map((password) => ({ email: "a@example.com", password })),
    });
    expect(twice).toMatchObject({ visitors: 1, signedInTogether: 0 });
  });

  it("never sends a crowd to a site that has not published the token", async () => {
    let asked = 0;
    const fetchImpl = (async () => {
      asked += 1;
      return new Response('<meta name="proofcore-site-verification" content="someone-else">');
    }) as typeof fetch;
    const target = { url: "https://example.com/", visitors: 1_000, fetchImpl };
    await expect(runVisitors(target)).rejects.toBeInstanceOf(OwnershipRequired);
    await expect(runVisitors({ ...target, ownershipToken: "mine" })).rejects.toBeInstanceOf(
      OwnershipRequired
    );
    expect(asked).toBeLessThan(4);
  });
});
