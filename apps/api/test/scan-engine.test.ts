import { createServer, type Server } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublicFetch, isPublicAddress, startPublicProxy } from "../src/public-network.js";
import { remoteScan, scanEngine } from "../src/scan-engine.js";

const SECRET = "a-secret-long-enough-for-the-engine-0001";
const ORIGIN = "https://example.com";

/** A site with a public home and a private page behind a form. */
const site: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const headers = new Headers(init?.headers);
  const member = (headers.get("cookie") ?? "").includes("sid=ok");
  const page = (title: string, body: string, extra: Record<string, string> = {}) =>
    new Response(
      `<!doctype html><html lang="en"><title>${title}</title><main>${body}</main></html>`,
      {
        headers: { "content-type": "text/html; charset=utf-8", ...extra },
      }
    );
  if (url.pathname === "/") return page("Public", '<a href="/login">Sign in</a>');
  if (url.pathname === "/login" && init?.method === "POST") {
    const good = String(init.body).includes("open-sesame");
    return new Response(null, {
      status: good ? 303 : 401,
      headers: good ? { location: "/home", "set-cookie": "sid=ok; Path=/" } : {},
    });
  }
  if (url.pathname === "/login") {
    return page(
      "Login",
      '<form method="post" action="/login"><input name="email" type="email"><input name="password" type="password"><button>Sign in</button></form>'
    );
  }
  if (url.pathname === "/home" && member) return page("Home", '<a href="/clients">Clients</a>');
  if (url.pathname === "/clients" && member) return page("Clients", "Two clients");
  if (url.pathname === "/home" || url.pathname === "/clients") {
    return new Response(null, { status: 302, headers: { location: "/login" } });
  }
  return new Response("", { status: 404 });
};

function engine(secret = SECRET, network = site) {
  const app = scanEngine({ secret: SECRET, network });
  const calls: string[] = [];
  const scan = remoteScan({
    url: "https://engine.test",
    secret,
    fetchImpl: async (input, init) => {
      calls.push(new URL(String(input)).pathname);
      return app.request(String(input), init);
    },
  });
  return { app, scan, calls };
}

describe("the scan engine", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the public pages, asks for the account, then reads what it opens", async () => {
    const { scan, calls } = engine();
    const steps: string[] = [];
    const askLogin = vi.fn(async (question: { publicPages: number }) => {
      steps.push(`asked after ${question.publicPages}`);
      return { url: `${ORIGIN}/login`, email: "ada@example.com", password: "open-sesame" };
    });
    const { site: report } = await scan(
      { url: `${ORIGIN}/`, crawl: { maxPages: 20 } },
      new URL(`${ORIGIN}/`),
      (event) => steps.push(event.step),
      undefined,
      {},
      askLogin
    );
    expect(askLogin).toHaveBeenCalledTimes(1);
    expect(report?.login?.ok).toBe(true);
    const access = Object.fromEntries(
      (report?.site.pages ?? []).map((page) => [new URL(page.url).pathname, page.access])
    );
    expect(access).toMatchObject({
      "/": "public",
      "/login": "public",
      "/home": "member",
      "/clients": "member",
    });
    expect(steps.length).toBeGreaterThan(3);
    expect(calls.filter((path) => path.startsWith("/engine/answers/"))).toHaveLength(1);
  });

  it("refuses a caller without the secret, on every door", async () => {
    const { app } = engine();
    for (const path of ["/engine/scan", "/engine/answers/anything"]) {
      const response = await app.request(path, {
        method: "POST",
        headers: { authorization: "Bearer guess", "content-type": "application/json" },
        body: JSON.stringify({ body: { url: ORIGIN }, login: false, plan: false, value: null }),
      });
      expect(response.status, path).toBe(401);
    }
    expect(() => scanEngine({ secret: "short", network: site })).toThrow(/32/);
  });

  it("refuses an internal address before opening anything", async () => {
    const network = vi.fn(site);
    const { app } = engine(SECRET, network);
    const response = await app.request("/engine/scan", {
      method: "POST",
      headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ body: { url: "http://127.0.0.1:3000/" }, login: false, plan: false }),
    });
    expect(response.status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("scans here when the engine does not answer", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", site);
    const scan = remoteScan({
      url: "https://engine.test",
      secret: SECRET,
      fetchImpl: async () => {
        throw new Error("down");
      },
    });
    const { result } = await scan({ url: `${ORIGIN}/` }, new URL(ORIGIN), undefined, undefined);
    vi.unstubAllGlobals();
    expect(result.status).toBe(200);
  });

  it("says so when the engine stops half-way, instead of starting again", async () => {
    const scan = remoteScan({
      url: "https://engine.test",
      secret: SECRET,
      fetchImpl: async () => new Response('{"type":"pulse"}\n'),
    });
    await expect(
      scan({ url: `${ORIGIN}/` }, new URL(ORIGIN), undefined, undefined)
    ).rejects.toThrow(/stopped before the end/);
  });
});

describe("the public network", () => {
  let inside: Server;
  let port = 0;
  const hits = vi.fn();
  /** A name that looks public and leads to this machine. */
  const trap = ((_name: string, _options: unknown, done: (e: null, a: unknown) => void) =>
    done(null, [{ address: "127.0.0.1", family: 4 }])) as never;

  beforeEach(async () => {
    hits.mockClear();
    inside = createServer((_request, response) => {
      hits();
      response.end("internal");
    });
    await new Promise<void>((resolve) => inside.listen(0, "127.0.0.1", resolve));
    port = (inside.address() as AddressInfo).port;
  });
  afterEach(() => new Promise<void>((resolve) => inside.close(() => resolve())));

  it("tells public addresses from the others", () => {
    for (const address of ["1.1.1.1", "93.184.216.34", "2606:4700::1111"]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.18.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::ffff:127.0.0.1",
      "fd00::1",
      "fe80::1",
      "2002:7f00:1::",
      "not-an-address",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("never reaches this machine through fetch, by number or by name", async () => {
    const open = createPublicFetch(trap);
    await expect(open(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    await expect(open(`http://trap.example:${port}/`)).rejects.toThrow();
    expect(hits).not.toHaveBeenCalled();
  });

  it("never reaches this machine through the browser's proxy", async () => {
    const proxy = await startPublicProxy(trap);
    const { port: proxyPort } = new URL(proxy.url);
    const say = (text: string) =>
      new Promise<string>((resolve, reject) => {
        const socket = connect(Number(proxyPort), "127.0.0.1", () => socket.write(text));
        socket.once("data", (data) => {
          resolve(String(data).split("\r\n")[0] ?? "");
          socket.destroy();
        });
        socket.once("error", reject);
      });
    try {
      for (const host of [`127.0.0.1:${port}`, `trap.example:${port}`, `[::1]:${port}`]) {
        expect(await say(`GET http://${host}/ HTTP/1.1\r\nHost: ${host}\r\n\r\n`), host).toContain(
          "403"
        );
        expect(await say(`CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\n\r\n`), host).toContain(
          "403"
        );
      }
    } finally {
      await proxy.close();
    }
    expect(hits).not.toHaveBeenCalled();
  });
});

describe("the engine with a crowd", () => {
  it("reads a site once for everyone who asks for it at the same time", async () => {
    let homes = 0;
    const counted: typeof fetch = async (input, init) => {
      if (new URL(String(input)).pathname === "/") homes += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return site(input, init);
    };
    const { scan } = engine(SECRET, counted);
    const target = new URL(`${ORIGIN}/`);
    const results = await Promise.all(
      Array.from({ length: 30 }, () => scan({ url: `${ORIGIN}/` }, target))
    );
    expect(results.every((run) => run.result.findings.length > 0)).toBe(true);
    expect(new Set(results.map((run) => run.result.findings.length)).size).toBe(1);
    expect(homes).toBeLessThanOrEqual(3);
  });

  it("never shares a scan that carries an account or a token", async () => {
    const { shareKey } = await import("../src/scan-engine.js");
    const plain = { body: { url: `${ORIGIN}/` }, login: false, plan: false };
    expect(shareKey(plain)).not.toBeNull();
    expect(shareKey({ ...plain, login: true })).toBeNull();
    expect(shareKey({ ...plain, body: { url: `${ORIGIN}/`, ownershipToken: "t" } })).toBeNull();
    expect(shareKey({ ...plain, body: { url: `${ORIGIN}/`, headers: { a: "b" } } })).toBeNull();
  });

  it("puts the scans past its limit in line instead of turning them away", async () => {
    vi.resetModules();
    vi.stubEnv("SCAN_ENGINE_ACTIVE", "2");
    const fresh = await import("../src/scan-engine.js");
    vi.unstubAllEnvs();
    let open = 0;
    let most = 0;
    const slow: typeof fetch = async (input, init) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 30));
      open -= 1;
      return site(input, init);
    };
    const app = fresh.scanEngine({ secret: SECRET, network: slow });
    const scan = fresh.remoteScan({
      url: "https://engine.test",
      secret: SECRET,
      fetchImpl: async (input, init) => app.request(String(input), init),
    });
    const told: string[] = [];
    // Each with its own headers: nothing to share, every scan has to be read.
    const runs = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        scan({ url: `${ORIGIN}/`, headers: { "x-n": String(index) } }, new URL(`${ORIGIN}/`), (e) =>
          told.push(e.message)
        )
      )
    );
    expect(runs).toHaveLength(8);
    expect(told.some((message) => /scan\(s\) ahead/.test(message))).toBe(true);
    expect(most).toBeLessThanOrEqual(2 * 4);
  });
});

describe("a reading without a browser", () => {
  it("is asked for when the caller brings no browser, and never shares with one that does", async () => {
    const { shareKey } = await import("../src/scan-engine.js");
    const light = { body: { url: `${ORIGIN}/` }, login: false, plan: false, render: false };
    expect(shareKey(light)).not.toBe(shareKey({ ...light, render: true }));
    const sent: unknown[] = [];
    const scan = remoteScan({
      url: "https://engine.test",
      secret: SECRET,
      fetchImpl: async (_input, init) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 503 });
      },
    });
    await expect(scan({ url: `${ORIGIN}/` }, new URL(`${ORIGIN}/`))).rejects.toThrow(/great many/);
    expect(sent).toMatchObject([{ render: false }]);
  });
});
