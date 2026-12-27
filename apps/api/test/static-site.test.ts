import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPrivatePath, mountStaticSite } from "../src/static-site.js";

let root: string;
let app: Hono;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "proofcore-static-"));
  for (const dir of ["", "world", "signin", "404", "fr", "fr/world", "fr/404"]) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "index.html"), `<!doctype html><title>${dir || "home"}</title>`);
  }
  writeFileSync(join(root, "shell.html"), "<!doctype html><title>shell</title>");
  writeFileSync(join(root, "robots.txt"), "User-agent: *");
  app = new Hono();
  mountStaticSite(app, root);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("private routes", () => {
  it("marks the workspace and the account flows noindex", () => {
    for (const path of [
      "/app",
      "/app/settings",
      "/admin",
      "/onboarding",
      "/signin",
      "/signup",
      "/forgot-password",
      "/reset-password",
      "/verify-email",
      "/device",
    ]) {
      expect(isPrivatePath(path)).toBe(true);
    }
  });

  it("does not mark a marketing path that merely starts with the same letters", () => {
    expect(isPrivatePath("/application")).toBe(false);
    expect(isPrivatePath("/world")).toBe(false);
  });
});

/**
 * Through the server, not only through the decision: the rule existed and was tested while
 * nothing called it any more, and every unknown address answered the home page with a 200.
 */
describe("the served site", () => {
  const visit = async (path: string) => {
    const response = await app.request(`http://localhost${path}`);
    const title = (await response.text()).match(/<title>(.*)<\/title>/)?.[1];
    return {
      status: response.status,
      title,
      location: response.headers.get("location"),
      robots: response.headers.get("x-robots-tag"),
    };
  };

  it.each([
    ["/", "home"],
    ["/world", "world"],
    ["/fr", "fr"],
    ["/fr/world", "fr/world"],
  ])("answers %s with its own page, open to search engines", async (path, title) => {
    expect(await visit(path)).toEqual({ status: 200, title, location: null, robots: null });
  });

  it.each([
    ["/nothing-here", "404"],
    ["/a/b/c", "404"],
    ["/404", "404"],
    ["/nothing-here/", "404"],
    ["/fr/nothing-here", "fr/404"],
  ])("answers %s with a real 404, in the right language", async (path, title) => {
    expect(await visit(path)).toMatchObject({ status: 404, title, robots: "noindex, nofollow" });
  });

  it.each([
    ["/world/", 301, "/world"],
    ["/world/index.html", 301, "/world"],
    ["/fr/", 301, "/fr"],
    ["/world/?plan=team", 301, "/world?plan=team"],
    ["/legal", 301, "/legal/terms"],
    ["/fr/signin?next=%2Fapp", 302, "/signin?next=%2Fapp"],
    ["/fr/app/billing", 302, "/app/billing"],
  ])("sends %s to the one address that counts", async (path, status, location) => {
    expect(await visit(path)).toMatchObject({ status, location });
  });

  it("never redirects to another site", async () => {
    for (const path of ["//evil.example/", "/%2F/evil.example/", "/fr//evil.example/"]) {
      const { location } = await visit(path);
      expect(location ?? "/", path).toMatch(/^\/(?!\/)/);
    }
  });

  it("keeps every screen that needs a session out of the index", async () => {
    for (const [path, title] of [
      ["/app", "shell"],
      ["/app/billing/checkout/return", "shell"],
      ["/signup", "shell"],
      ["/signin", "signin"],
    ] as const) {
      expect(await visit(path)).toMatchObject({ status: 200, title, robots: "noindex, nofollow" });
    }
  });

  it("serves files, and refuses the ones that must never leave the server", async () => {
    expect((await visit("/robots.txt")).status).toBe(200);
    expect((await visit("/assets/gone-123.js")).status).toBe(404);
    expect((await visit("/.env")).status).toBe(403);
    expect((await visit("/api/unknown")).status).toBe(404);
  });
});
