import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DEFAULT_API_URL } from "../src/ui.js";

/**
 * The terminal, the updater and the desktop app must speak to the server the site speaks to.
 * They kept pointing at the old Worker, which has its own accounts and pretend payments: a
 * sign-in code created there is unknown to proofcore.online, where the person types it.
 */
it("connects to the live site everywhere by default", () => {
  expect(DEFAULT_API_URL).toBe("https://proofcore.online");
  for (const path of ["../src/update.ts", "../../../apps/desktop/main.cjs"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    expect(source, path).toContain('"https://proofcore.online"');
    expect(source, path).not.toMatch(/workers\.dev|vercel\.app/);
  }
});
