import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decideStatic, isPrivatePath } from "../src/static-site.js";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "proofcore-static-"));
  for (const dir of ["", "world", "pricing", "404"]) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "index.html"), "<!doctype html><title>page</title>");
  }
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

describe("static decisions", () => {
  it("serves the shell for the home page and a prerendered page", () => {
    expect(decideStatic("/", root)).toEqual({ kind: "shell" });
    expect(decideStatic("/world", root)).toEqual({ kind: "shell" });
  });

  it("redirects a directory URL to its canonical form", () => {
    expect(decideStatic("/world/", root)).toEqual({
      kind: "redirect",
      location: "/world",
    });
    expect(decideStatic("/pricing//", root)).toEqual({
      kind: "redirect",
      location: "/pricing",
    });
  });

  it("serves the shell for an authenticated route", () => {
    expect(decideStatic("/app/runs", root)).toEqual({ kind: "private-shell" });
    expect(decideStatic("/signin", root)).toEqual({ kind: "private-shell" });
  });

  it("returns a real 404 for an unknown address", () => {
    expect(decideStatic("/does-not-exist-xyz", root)).toEqual({ kind: "not-found" });
    expect(decideStatic("/404", root)).toEqual({ kind: "not-found" });
  });
});
