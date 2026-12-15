import type { PageRenderer } from "@proofcore/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trailEntry } from "../src/routes/audits.js";
import { bootstrap, paidWorkspace } from "./harness.js";

/**
 * The stream a live window reads: the sign-in step by step, then each page. What was typed
 * to sign in is nowhere in it, whatever happens to the sign-in.
 */
const EMAIL = "member@example.test";
const PASSWORD = "tr0ub4dor-and-3-secrets";
const ORIGIN = "https://example.com";

const html = (title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
const links = '<a href="/home">Home</a> <a href="/clients">Clients</a>';

/** A members' site behind a form that posts. */
function stubSite(): void {
  vi.stubGlobal("fetch", (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const member = new Headers(init?.headers).get("cookie")?.includes("sid=ok") ?? false;
    if (url.pathname === "/login" && init?.method === "POST") {
      return String(init.body).includes(PASSWORD)
        ? new Response(null, {
            status: 302,
            headers: { location: "/home", "set-cookie": "sid=ok; Path=/" },
          })
        : html("Sign in", '<p>Invalid credentials</p><input type="password" name="password">');
    }
    if (url.pathname === "/login") {
      return html(
        "Sign in",
        '<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"></form>'
      );
    }
    if (url.pathname === "/") return html("Public", '<a href="/login">Sign in</a>');
    if (url.pathname === "/home" || url.pathname === "/clients") {
      return member
        ? html(url.pathname === "/home" ? "Home" : "Clients", links)
        : new Response(null, { status: 302, headers: { location: "/login" } });
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof fetch);
}

type Event = Record<string, unknown> & { type: string; key?: string; status?: string };

async function scan(password: string, renderer?: PageRenderer) {
  stubSite();
  const harness = await bootstrap();
  if (renderer) harness.services.renderer = renderer;
  const member = await paidWorkspace(harness);
  const response = await harness.request("/api/v1/audits/stream", {
    method: "POST",
    cookie: member.cookie,
    body: JSON.stringify({
      workspaceId: member.workspaceId,
      url: `${ORIGIN}/`,
      login: { url: `${ORIGIN}/login?next=%2Fhome`, email: EMAIL, password },
      crawl: { maxPages: 10 },
    }),
  });
  expect(response.status).toBe(200);
  const body = await response.text();
  const events = body
    .split("\n\n")
    .flatMap((chunk) => chunk.split("\n").filter((line) => line.startsWith("data:")))
    .map((line) => JSON.parse(line.slice(5)) as Event);
  return { body, events, trail: events.filter((event) => event.type === "trail") };
}

afterEach(() => vi.unstubAllGlobals());

describe("the trail in the scan stream", () => {
  it("tells the sign-in, then each page, before the report, and never the password", async () => {
    const { body, events, trail } = await scan(PASSWORD);
    // The public pages come first, then the sign-in.
    const open = trail.findIndex((event) => event.key === "login:open");
    expect(trail.slice(0, open).map((event) => event.url)).toEqual([
      `${ORIGIN}/`,
      `${ORIGIN}/login`,
    ]);
    const steps = trail.slice(open, open + 4);
    expect(steps.map((event) => event.key)).toEqual([
      "login:open",
      "login:fill",
      "login:submit",
      "login:landed",
    ]);
    // The address is named without its query string.
    expect(steps[0]).toMatchObject({ url: `${ORIGIN}/login`, labelEn: "Opens the sign-in page" });
    expect(steps[3]).toMatchObject({ status: "done", url: `${ORIGIN}/home` });

    const pages = trail.filter((event) => event.index !== undefined);
    expect(pages.map((event) => event.title)).toEqual(
      expect.arrayContaining(["Public", "Home", "Clients"])
    );
    expect(pages.map((event) => event.index)).toEqual(pages.map((_, index) => index + 1));
    expect(pages.at(-1)?.known).toBe(pages.length);

    expect(events.findIndex((event) => event.type === "result")).toBeGreaterThan(
      events.lastIndexOf(trail.at(-1) as Event)
    );
    // The phases the assistant and older screens read are still there.
    expect(events.some((event) => event.type === "step" && event.id === "login")).toBe(true);
    expect(body).not.toContain(PASSWORD);
    expect(body).not.toContain(encodeURIComponent(PASSWORD));
    expect(body).not.toContain(EMAIL);
  });

  it("says a refused sign-in without the password that was tried", async () => {
    const { body, trail } = await scan("another-secret-value");
    expect(trail.find((event) => event.key === "login:result")?.status).toBe("failed");
    expect(trail.some((event) => event.key === "login:landed")).toBe(false);
    expect(body).not.toContain("another-secret-value");
  });

  it("sends each picture with the key of its step", async () => {
    const picture = (name: string) => `data:image/jpeg;base64,${btoa(name)}`;
    const { body, events } = await scan(PASSWORD, {
      async render() {
        return null;
      },
      async signIn(input) {
        const url = `${ORIGIN}/login`;
        input.onStage?.({ stage: "open", url, picture: picture("open") });
        input.onStage?.({ stage: "fill", url, picture: picture("fill") });
        input.onStage?.({ stage: "submit", url });
        input.onStage?.({ stage: "landed", url: `${ORIGIN}/home`, picture: picture("landed") });
        return { ok: true, landedOn: `${ORIGIN}/home`, cookie: "sid=ok", reason: null };
      },
      async look(input) {
        return { picture: picture(input.url), url: input.url };
      },
    });
    const views = events.filter((event) => event.type === "view");
    expect(views.map((event) => event.key)).toEqual([
      expect.stringMatching(/^page:.*\/login$/),
      "login:open",
      "login:fill",
      "login:landed",
      expect.stringMatching(/^page:/),
      expect.stringMatching(/^page:/),
    ]);
    // Every picture finds a step already on screen.
    for (const view of views) {
      const step = events.findIndex((event) => event.type === "trail" && event.key === view.key);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(events.indexOf(view));
    }
    expect(body).not.toContain(PASSWORD);
  });

  it("drops a user name or a token written in an address", () => {
    const entry = trailEntry({
      step: "crawl",
      key: "page:x",
      page: "https://ada:hunter2@example.com/reset?token=abc#frag",
      done: 1,
      status: 200,
    });
    expect(entry?.url).toBe("https://example.com/reset");
    expect(JSON.stringify(entry)).not.toMatch(/hunter2|token|frag/);
  });
});
