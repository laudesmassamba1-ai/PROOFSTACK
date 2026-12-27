import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { signInWithBrowser } = require("../src/browser-sign-in.cjs");
const { isEngineUrl, isExternalUrl, sameServer } = require("../src/links.cjs");
const { loginPageHtml } = require("../src/login-page.cjs");
const { pageCss, WORD } = require("../src/theme.cjs");

const grant = {
  deviceCode: "ps_dev_x",
  userCode: "9FGB-RX23",
  verificationUrl: "https://proofcore.online/device",
  expiresIn: 60,
  interval: 5,
};
const refused = (code: string, status = 400) => ({
  status,
  headers: {},
  body: JSON.stringify({ error: { code } }),
});

function run(answers: object[], cancelled = () => false) {
  const shown: { code: string; url: string }[] = [];
  const queue = [{ status: 201, headers: {}, body: JSON.stringify(grant) }, ...answers];
  const result = signInWithBrowser({
    apiUrl: "https://proofcore.online/",
    onCode: (value: { code: string; url: string }) => shown.push(value),
    sleep: async () => undefined,
    cancelled,
    post: async () => {
      const next = queue.shift() ?? refused("authorization_pending");
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { result, shown };
}

describe("sign-in through the browser", () => {
  it("shows the code, waits, and keeps the session the site hands out", async () => {
    const { result, shown } = run([
      refused("authorization_pending"),
      new Error("offline for a second"),
      {
        status: 200,
        headers: { "set-cookie": "ps_session=tok; Path=/; HttpOnly" },
        body: JSON.stringify({ user: { email: "a@b.test" }, session: { expiresAt: "2027-01-01" } }),
      },
    ]);
    await expect(result).resolves.toMatchObject({
      ok: true,
      session: {
        apiUrl: "https://proofcore.online",
        cookie: "ps_session=tok",
        email: "a@b.test",
        expiresAt: "2027-01-01",
      },
    });
    expect(shown).toEqual([
      { code: "9FGB-RX23", url: "https://proofcore.online/device?code=9FGB-RX23" },
    ]);
  });

  it("stops on a refusal, on an expired code and on cancel", async () => {
    await expect(run([refused("access_denied", 403)]).result).resolves.toMatchObject({
      code: "denied",
    });
    await expect(run([refused("expired_token")]).result).resolves.toMatchObject({
      code: "expired",
    });
    await expect(run([]).result).resolves.toMatchObject({ code: "expired" });
    await expect(run([], () => true).result).resolves.toMatchObject({ code: "cancelled" });
  });
});

describe("links", () => {
  it("keeps only the engine's own pages in the window", () => {
    expect(isEngineUrl("http://127.0.0.1:7317/app", 7317)).toBe(true);
    expect(isEngineUrl("http://127.0.0.1:7317@evil.test/", 7317)).toBe(false);
    expect(isEngineUrl("http://127.0.0.1:73170/", 7317)).toBe(false);
  });
  it("never hands a file or a program to the system", () => {
    expect(isExternalUrl("https://proofcore.online")).toBe(true);
    expect(isExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isExternalUrl("javascript:alert(1)")).toBe(false);
  });
  it("does not reuse a session on another server", () => {
    expect(sameServer("https://proofcore.online/", "https://proofcore.online")).toBe(true);
    expect(sameServer("https://old.workers.dev", "https://proofcore.online")).toBe(false);
  });
});

describe("the pages drawn before the interface", () => {
  it("use the workspace colours and the real logo", () => {
    const studio = readFileSync("apps/web/src/styles/studio.css", "utf8");
    for (const [ours, theirs] of [
      ["bg", "ws-bg"],
      ["raised", "ws-1"],
      ["text", "ws-text"],
      ["soft", "ws-soft"],
    ]) {
      const value = new RegExp(`--${theirs}: (#[0-9a-f]+);`).exec(studio)?.[1];
      expect(pageCss).toContain(`--${ours}:${value}`);
    }
    const logo = readFileSync("apps/web/public/brand/word-dark.svg", "utf8");
    expect(logo).toContain(/transform="translate\(447\)" d="([^"]+)"/.exec(WORD)?.[1]);
  });
  it("escape what they show and explain a changed address", () => {
    const html = loginPageHtml({ reason: "server-changed" }, { site: "https://x.test/</script>" });
    expect(html).toContain("Reconnectez-vous une fois");
    expect(html).not.toContain("x.test/</script>");
  });
});
