import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PageRenderer } from "../src/page-scan.js";
import { auditSite, type SiteProgressEvent } from "../src/site-audit.js";

/**
 * What a live view is told, in the order it happens.
 *
 * The complaint: "we don't see it sign in, or move from page to page". The engine must say
 * each step of the sign-in, name each page as it is read, and hand each picture over with
 * the step it belongs to.
 */
const PASSWORD = "correct horse battery";
const MEMBERS = ["/home", "/clients", "/invoices"];

let server: Server;
let base = "";

beforeEach(async () => {
  server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    const html = (title: string, body: string, status = 200) => {
      response.writeHead(status, { "content-type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`
      );
    };
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      if (path === "/login" && request.method === "POST") {
        if (new URLSearchParams(raw).get("password") === PASSWORD) {
          response.writeHead(302, { location: "/home", "set-cookie": "sid=ok; Path=/" });
          response.end();
          return;
        }
        html("Sign in", "<p>Invalid credentials</p><input type=password name=password>", 401);
        return;
      }
      if (path === "/login") {
        html(
          "Sign in",
          '<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Sign in</button></form>'
        );
        return;
      }
      if (path === "/") {
        html("Public", '<a href="/login">Sign in</a>');
        return;
      }
      if (!(request.headers.cookie ?? "").includes("sid=ok")) {
        response.writeHead(302, { location: "/login" });
        response.end();
        return;
      }
      if (MEMBERS.includes(path)) {
        html(
          path.slice(1),
          `${MEMBERS.map((to) => `<a href="${to}">${to}</a>`).join(" ")} <a href="/logout">Out</a>`
        );
        return;
      }
      html("Not found", "", 404);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>((resolve) => void server.close(() => resolve())));

type View = { picture: string; url: string; device: string; key?: string };

async function follow(renderer: PageRenderer | undefined, password = PASSWORD) {
  const events: SiteProgressEvent[] = [];
  const views: View[] = [];
  /** Events and pictures in one list, to check what arrives before what. */
  const order: string[] = [];
  const result = await auditSite({
    url: `${base}/`,
    allowPrivate: true,
    ...(renderer === undefined ? {} : { renderer }),
    crawl: { maxPages: 10 },
    login: { loginPageUrl: `${base}/login`, email: "qa@example.com", password },
    visit: {
      onView: (view) => {
        views.push(view);
        order.push(`view ${view.key}`);
      },
    },
    onProgress: (event) => {
      events.push(event);
      if (event.key) order.push(`${event.step} ${event.key}`);
    },
  });
  return { result, events, views, order };
}

const stages = (events: SiteProgressEvent[]) =>
  events.flatMap((event) => (event.stage ? [event.stage] : []));

describe("the trail of a site audit", () => {
  it("says each sign-in step, then each page, without a browser", async () => {
    const { result, events, views } = await follow(undefined);
    expect(result.login?.ok).toBe(true);
    expect(stages(events)).toEqual(["open", "fill", "submit", "landed"]);
    expect(events.find((event) => event.stage === "landed")?.page).toBe(`${base}/home`);

    const read = events.filter((event) => event.step === "crawl" && event.key);
    expect(read.map((event) => event.title)).toEqual(
      expect.arrayContaining(["Public", "home", "clients", "invoices"])
    );
    // "Page X of N": the rank grows by one, and the last page read is the last page known.
    // The sign-out link is never opened, so it is never counted.
    expect(read.map((event) => event.done)).toEqual(read.map((_, index) => index + 1));
    expect(read.every((event) => (event.known ?? 0) >= (event.done ?? 0))).toBe(true);
    expect(read.at(-1)?.known).toBe(read.length);

    const first = events.findIndex((event) => event.step === "crawl");
    const landed = events.findIndex((event) => event.stage === "landed");
    expect(landed).toBeLessThan(first);
    expect(views).toEqual([]);
    expect(JSON.stringify(events)).not.toContain(PASSWORD);
  });

  it("never says it arrived when the sign-in was refused", async () => {
    const { events } = await follow(undefined, "wrong");
    expect(stages(events)).toEqual(["open", "fill", "submit"]);
    expect(events.filter((event) => event.ok === false)).toHaveLength(1);
  });

  it("ties each picture to its step, page after page", async () => {
    const { views, order, events } = await follow({
      async render() {
        return null;
      },
      async signIn(input) {
        const at = (stage: "open" | "fill" | "submit" | "landed", path: string, picture?: string) =>
          input.onStage?.({ stage, url: `${base}${path}`, ...(picture ? { picture } : {}) });
        at("open", "/login", "p-open");
        at("fill", "/login", "p-fill");
        at("submit", "/login");
        at("landed", "/home", "p-landed");
        return { ok: true, landedOn: `${base}/home`, cookie: "sid=ok", reason: null };
      },
      async look(input) {
        return { picture: `p-${new URL(input.url).pathname}`, url: input.url };
      },
    });
    expect(views.slice(0, 3).map((view) => [view.key, view.picture])).toEqual([
      ["login:open", "p-open"],
      ["login:fill", "p-fill"],
      ["login:landed", "p-landed"],
    ]);
    for (const path of MEMBERS) {
      const key = `page:${base}${path}`;
      expect(views.find((view) => view.key === key)?.picture).toBe(`p-${path}`);
      // Read, then opened in the browser, then shown.
      expect(order.indexOf(`crawl ${key}`)).toBeLessThan(order.indexOf(`look ${key}`));
      expect(order.indexOf(`look ${key}`)).toBeLessThan(order.indexOf(`view ${key}`));
    }
    // Three pages at most are opened together, and their pictures come in the same order.
    const walk = order.filter((line) => /^(look|view) page:/.test(line));
    const keys = (kind: string) =>
      walk.filter((line) => line.startsWith(kind)).map((line) => line.slice(5));
    expect(keys("view")).toEqual(keys("look"));
    let open = 0;
    for (const line of walk) {
      open += line.startsWith("look") ? 1 : -1;
      expect(open).toBeLessThanOrEqual(3);
    }
    expect(open).toBe(0);
    expect(JSON.stringify(events)).not.toContain(PASSWORD);
  });

  it("shows nothing of another site the sign-in went through", async () => {
    const { views, events } = await follow({
      async render() {
        return null;
      },
      async signIn(input) {
        input.onStage?.({ stage: "fill", url: "https://idp.example/login", picture: "p-idp" });
        return { ok: false, landedOn: "https://idp.example/", cookie: null, reason: "refused" };
      },
    });
    expect(views).toEqual([]);
    expect(JSON.stringify(events)).not.toContain("idp.example");
  });

  it("says the sign-in failed when the browser crashed", async () => {
    const { events } = await follow({
      async render() {
        return null;
      },
      async signIn() {
        throw new Error("browser gone");
      },
    });
    expect(events.some((event) => event.step === "login" && event.ok === false)).toBe(true);
  });
});
