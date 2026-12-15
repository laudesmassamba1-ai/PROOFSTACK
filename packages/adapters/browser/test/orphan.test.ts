import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findChromium } from "../src/discovery.js";

const LAUNCH = fileURLToPath(new URL("../src/launch.ts", import.meta.url));
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** True while a process still runs; a dead one waiting to be collected does not count. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until(check: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((done) => setTimeout(done, 100));
  }
  return check();
}

describe.skipIf(!findChromium() || process.platform === "win32")("a killed program", () => {
  it("leaves neither its browser nor its profile behind", async () => {
    const program = spawn(
      process.execPath,
      [
        "--import",
        "tsx/esm",
        "--input-type=module",
        "-e",
        `const { launchBrowser } = await import(${JSON.stringify(LAUNCH)});
         const browser = await launchBrowser();
         const { result } = { result: await browser.connection.send("SystemInfo.getProcessInfo") };
         const main = result.processInfo.find((entry) => entry.type === "browser");
         console.log("READY " + JSON.stringify({ pid: main.id, profile: browser.userDataDir }));
         setInterval(() => undefined, 1000);`,
      ],
      { cwd: `${ROOT}apps/api`, stdio: ["ignore", "pipe", "pipe"] }
    );
    let output = "";
    program.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    program.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    try {
      await until(() => /READY .*\n/.test(output) || program.exitCode !== null, 40_000);
      const ready = /READY (.*)\n/.exec(output)?.[1];
      expect(ready, output).toBeDefined();
      const { pid, profile } = JSON.parse(ready ?? "{}") as { pid: number; profile: string };
      expect(alive(pid)).toBe(true);

      program.kill("SIGKILL");

      expect(await until(() => !alive(pid), 10_000), "the browser still runs").toBe(true);
      expect(await until(() => !existsSync(profile), 10_000), "the profile remains").toBe(true);
    } finally {
      program.kill("SIGKILL");
    }
  }, 70_000);
});
