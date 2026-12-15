import { type ChildProcess, spawn } from "node:child_process";
import { resolve } from "node:path";
import { findChromium } from "@proofcore/adapter-browser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The process production runs, started for real: it answers, and it stays on the internet. */
const SECRET = "a-secret-long-enough-for-the-engine-0002";

describe("the scan engine as a process", () => {
  let engine: ChildProcess;
  let base = "";

  beforeAll(async () => {
    engine = spawn(process.execPath, ["--import", "tsx/esm", "src/scan-engine-server.ts"], {
      cwd: resolve(import.meta.dirname, ".."),
      env: { ...process.env, SCAN_ENGINE_SECRET: SECRET, PORT: "0", HOST: "127.0.0.1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    base = await new Promise<string>((done, fail) => {
      engine.once("exit", (code) => fail(new Error(`the engine left with code ${code}`)));
      engine.stdout?.on("data", (data) => {
        const port = /listening on (\d+)/.exec(String(data))?.[1];
        if (port) done(`http://127.0.0.1:${port}`);
      });
    });
  }, 60_000);
  afterAll(() => {
    engine.kill();
  });

  const call = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${SECRET}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("answers, and asks for its secret", async () => {
    expect((await fetch(`${base}/engine/health`)).status).toBe(200);
    expect((await fetch(`${base}/engine/scan`, { method: "POST" })).status).toBe(401);
  });

  it("refuses to open this machine in the driven browser", async () => {
    const response = await call("/engine/browser/open", {
      userId: "ada",
      workspaceId: "a",
      url: base,
    });
    expect(response.status).toBe(422);
  });

  it.skipIf(!findChromium())(
    "does not reach this machine from inside a page",
    async () => {
      // The page is public by name only: `localtest.me` is a name for 127.0.0.1.
      const url = `http://localtest.me:${new URL(base).port}/engine/health`;
      const response = await call("/engine/browser/open", { userId: "ada", workspaceId: "a", url });
      expect(await response.text()).not.toContain('\\"status\\":\\"ok\\"');
    },
    60_000
  );
});
