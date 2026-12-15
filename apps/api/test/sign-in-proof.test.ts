/**
 * "Signed in" is a claim about someone's private pages: it needs a proof.
 *
 * proofcore.online keeps a browser-storage key named `…/api/auth/session` for every visitor
 * and draws its form late. The renderer saw no field yet, read "session" in that key and
 * answered "signed in" without typing anything: the scan then read the public home page.
 * Each site below is a small real one, opened by a real Chromium.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRenderer } from "../src/local-renderer.js";

const USER = "member@example.test";
const PASSWORD = "open sesame";
let server: Server;
let origin = "";
let posts: string[] = [];

const page = (body: string, script = "") =>
  `<!doctype html><html lang="en"><head><title>Site</title></head><body>${body}<script>
  localStorage.setItem("site.api-cache:/api/auth/session", "{}");
  async function enter(user, password) {
    const answer = await fetch("/session", { method: "POST", body: JSON.stringify({ user, password }) });
    return answer.ok;
  }
  ${script}</script></body></html>`;

const INTRO = "<h1>Welcome to the members' area of this example site, please wait a moment</h1>";
const formHtml = (user: string) =>
  `<form id="f">${user}<label>Password <input id="p" type="password" name="password"></label><button>Sign in</button><p id="e" role="alert"></p></form>`;
const submit = `document.getElementById("f").addEventListener("submit", async (event) => {
  event.preventDefault();
  const ok = await enter(document.querySelector("#u").value, document.querySelector("#p").value);
  if (ok) location.href = "/private"; else document.getElementById("e").textContent = "Wrong password";
});`;

const PAGES: Record<string, string> = {
  "/": page(`${INTRO}<nav><a href="/late">Sign in</a></nav>`),
  // The form arrives two and a half seconds after a page that already has text.
  "/late": page(
    `${INTRO}<main id="m"></main>`,
    `setTimeout(() => { document.getElementById("m").innerHTML = ${JSON.stringify(
      formHtml('<label>Email <input id="u" type="email" name="email"></label>')
    )}; ${submit} }, 2500);`
  ),
  "/username": page(
    formHtml('<label>Username <input id="u" type="text" name="username"></label>'),
    submit
  ),
  "/steps": page(
    `<form id="f"><label>Email <input id="u" type="email"></label><button>Next</button></form><button>Continue with Google</button>`,
    `document.getElementById("f").addEventListener("submit", (event) => {
      event.preventDefault();
      const user = document.querySelector("#u").value;
      setTimeout(() => {
        document.getElementById("f").outerHTML = '<form id="g"><label>Password <input id="p" type="password"></label><button>Sign in</button></form>';
        document.getElementById("g").addEventListener("submit", async (next) => {
          next.preventDefault();
          if (await enter(user, document.querySelector("#p").value)) location.href = "/private";
        });
      }, 600);
    });`
  ),
  // Refused, and the form is replaced by a message on the same address.
  "/vanishing": page(
    formHtml('<label>Email <input id="u" type="email"></label>'),
    `document.cookie = "visitor=1";
    document.getElementById("f").addEventListener("submit", async (event) => {
      event.preventDefault();
      const ok = await enter(document.querySelector("#u").value, document.querySelector("#p").value);
      if (ok) location.href = "/private"; else document.body.innerHTML = "<p>These details are not correct.</p>";
    });`
  ),
  "/nothing": page(`${INTRO}<p>No account here.</p>`),
};

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://x").pathname;
    if (path === "/session") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        posts.push(body);
        const sent = JSON.parse(body) as { user: string; password: string };
        const ok = sent.user === USER && sent.password === PASSWORD;
        response.writeHead(ok ? 200 : 401, ok ? { "set-cookie": "member=yes; Path=/" } : {});
        response.end("{}");
      });
      return;
    }
    if (path === "/private") {
      const inside = /member=yes/.test(request.headers.cookie ?? "");
      response.writeHead(inside ? 200 : 403, { "content-type": "text/html" });
      response.end(page(inside ? "<h1>Your invoices</h1><button>Sign out</button>" : "<p>No</p>"));
      return;
    }
    response.writeHead(PAGES[path] ? 200 : 404, { "content-type": "text/html" });
    response.end(PAGES[path] ?? "not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

async function attempt(path: string, password = PASSWORD) {
  posts = [];
  const session = await localRenderer.session?.();
  if (!session?.signIn) throw new Error("no local browser");
  try {
    const result = await session.signIn({
      url: origin + path,
      email: USER,
      password,
      allowPrivate: true,
      timeoutMs: 15_000,
    });
    return { ...result, posts };
  } finally {
    await session.close();
  }
}

describe("sign-in needs a proof", () => {
  it("waits for a form that is drawn late, and really submits it", async () => {
    const result = await attempt("/late");
    expect(result.posts).toHaveLength(1);
    expect(result).toMatchObject({ ok: true, landedOn: `${origin}/private` });
  }, 60_000);

  it("never reads a storage key named 'session' as a session", async () => {
    const result = await attempt("/nothing");
    expect(result.ok).toBe(false);
    expect(result.posts).toHaveLength(0);
    expect(result.reason).toMatch(/no .*field/i);
  }, 60_000);

  it("finds the form from the home page", async () => {
    expect(await attempt("/")).toMatchObject({ ok: true, landedOn: `${origin}/private` });
  }, 60_000);

  it("fills a username that is not called an email", async () => {
    expect(await attempt("/username")).toMatchObject({ ok: true });
  }, 60_000);

  it("goes through an address first, then the password", async () => {
    expect(await attempt("/steps")).toMatchObject({ ok: true, landedOn: `${origin}/private` });
  }, 60_000);

  it.each(["/late", "/vanishing"])(
    "says refused when the password is wrong on %s",
    async (path) => {
      const result = await attempt(path, "not the password");
      expect(result.posts).toHaveLength(1);
      expect(result.ok).toBe(false);
    },
    60_000
  );
});
