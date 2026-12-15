import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { findChromium } from "@proofcore/adapter-browser";
import { withRendererSession } from "@proofcore/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRenderer } from "../src/local-renderer.js";

/**
 * The sign-in is photographed, the credentials are not.
 *
 * The fixture shows its password in clear, like a site with "show password" on: without
 * the mask, two different passwords give two different pictures. With it, the pictures are
 * the same file, byte for byte, so nothing about what was typed can be read from them.
 */
let hasChromium = true;
try {
  findChromium({});
} catch {
  hasChromium = false;
}

const server = createServer((request, response) => {
  response.writeHead(200, { "content-type": "text/html" });
  response.end(
    request.url === "/home"
      ? "<!doctype html><title>Home</title><h1>Dashboard</h1><p>Sign out</p>"
      : `<!doctype html><title>Sign in</title><style>input{font:40px monospace;width:700px}*{caret-color:transparent}</style>
         <form action="/home"><input type="email" aria-label="Email" id="email"><input type="text" aria-label="Password" id="password"><button>Sign in</button></form>
         <output id="seen"></output><script>document.querySelector("form").addEventListener("submit",(e)=>{e.preventDefault();location.href="/home"})</script>`
  );
});
let base = "";
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => void server.close(() => resolve()));
});

type Stage = { stage: string; url: string; picture?: string };

async function signIn(email: string, password: string, allowPrivate?: boolean) {
  const stages: Stage[] = [];
  const result = await withRendererSession(localRenderer, async (renderer) =>
    renderer?.signIn?.({
      url: `${base}/login`,
      email,
      password,
      ...(allowPrivate === undefined ? {} : { allowPrivate }),
      onStage: (stage) => void stages.push(stage),
    })
  );
  return { stages, result, at: (name: string) => stages.find((entry) => entry.stage === name) };
}

describe.skipIf(!hasChromium)("the pictures of a sign-in", () => {
  it("shows every step, and not one pixel of what was typed", async () => {
    const one = await signIn("a@b.co", "short", true);
    const two = await signIn("someone.else@example.test", "a much longer secret", true);
    expect(one.result?.ok).toBe(true);
    expect(one.stages.map((entry) => entry.stage)).toEqual(["open", "fill", "submit", "landed"]);
    for (const name of ["open", "fill", "landed"]) {
      expect(one.at(name)?.picture, name).toMatch(/^data:image\/jpeg;base64,.{500,}/);
    }
    expect(one.at("fill")?.picture).toBe(two.at("fill")?.picture);
    // Not the same blank image at each step.
    expect(one.at("fill")?.picture).not.toBe(one.at("open")?.picture);
    expect(one.at("landed")?.url).toBe(`${base}/home`);
    expect(JSON.stringify([one.stages, two.stages])).not.toContain("secret");
  }, 120_000);

  it("takes no picture of an internal address the run does not allow", async () => {
    const { stages } = await signIn("a@b.co", "short");
    expect(stages.length).toBeGreaterThan(0);
    expect(stages.every((entry) => entry.picture === undefined)).toBe(true);
  }, 60_000);
});
