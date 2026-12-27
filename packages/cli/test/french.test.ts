import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closestCommand } from "../src/help.js";
import { wrapWords } from "../src/scan-report.js";

const CLI = fileURLToPath(new URL("../dist/index.js", import.meta.url));

async function cli(args: string[], env: Record<string, string> = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "proofcore-fr-"));
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd, timeout: 60_000, env: { ...process.env, PROOFCORE_LANG: "fr", HOME: cwd, ...env } },
      (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, stdout, stderr })
    );
  });
}

describe("the help", () => {
  it("fits on one screen and says what to type first", async () => {
    const { code, stdout } = await cli(["--help"]);
    expect(code).toBe(0);
    expect(stdout.split("\n").length).toBeLessThan(30);
    expect(stdout.indexOf("proofcore scan https://exemple.fr")).toBeLessThan(200);
    expect(stdout).toContain("codes de sortie");
  });

  it("answers a typing mistake in three lines, with the command that was meant", async () => {
    const { code, stdout, stderr } = await cli(["tset"]);
    expect(code).toBe(64);
    expect(stdout).toBe("");
    expect(stderr.trim().split("\n")).toHaveLength(3);
    expect(stderr).toContain("Commande inconnue : tset");
    expect(stderr).toContain("proofcore test");
  });

  it("gives the options of one command, both ways round", async () => {
    const asked = await cli(["help", "scan"]);
    expect(asked.stdout).toContain("--crawl");
    expect((await cli(["scan", "--help"])).stdout).toBe(asked.stdout);
    expect((await cli(["frobnicate", "--help"])).code).toBe(64);
  });

  it("does not guess when nothing is close", () => {
    expect(closestCommand("doctr")).toBe("doctor");
    expect(closestCommand("lgoin")).toBe("login");
    expect(closestCommand("frobnicate")).toBeNull();
  });
});

describe("a scan", () => {
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(
      "<!doctype html><html><head><title>B</title></head><body><h1>B</h1></body></html>"
    );
  });
  let url = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(() => server.close());

  it("says what to fix and how, in words and in one language", async () => {
    const { code, stdout } = await cli(["scan", url]);
    expect(code).toBe(1);
    expect(stdout).toContain("À corriger");
    expect(stdout).toContain("Corriger");
    expect(stdout).toContain("Fenêtre mobile");
    expect(stdout).not.toMatch(/blocking finding|skipped| pass | warn | fail /);
    // What is fine is counted, and listed only on request.
    expect(stdout).not.toContain("✓");
    expect((await cli(["scan", url, "--verbose"])).stdout).toContain("✓");
  });

  it("speaks English when asked", async () => {
    const { stdout } = await cli(["scan", url], { PROOFCORE_LANG: "en" });
    expect(stdout).toContain("To fix");
    expect(stdout).not.toContain("À corriger");
  });
});

describe("a long run", () => {
  it("says once why a module without a target tested nothing", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "proofcore-fr-"));
    await cli(["init", "--yes", "--cwd", cwd]);
    const { code, stdout } = await cli(["test", "--no-report", "--cwd", cwd]);
    expect(code).toBe(2);
    expect(stdout.split("\n").length).toBeLessThan(40);
    expect(stdout).toContain("Rien n'a été vérifié");
  });
});

it("cuts lines between words", () => {
  expect(wrapWords("une image purement décorative", 12)).toEqual([
    "une image",
    "purement",
    "décorative",
  ]);
});
