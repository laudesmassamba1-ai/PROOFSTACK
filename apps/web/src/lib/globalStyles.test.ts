import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The stylesheet that dresses the app must still dress it.
 *
 * This has now happened twice: on 17 November a change replaced all 3 284 lines of
 * `global.css` with a 13-line file, and on 15 December an uncommitted rewrite deleted
 * 16 432 of its 19 000 lines. Both times the build stayed green — Tailwind compiles a
 * stylesheet nobody styles — and both times the app rendered as an unstyled column where
 * a 20 px icon was 1 500 px tall. A customer saw a broken product while every test passed.
 *
 * So the stylesheet is checked for the surfaces the app cannot do without: the frame, the
 * layout, the tables, the cards and the assistant's text. The list is a floor, not an
 * inventory — adding styles never fails it, deleting a whole section does.
 */

const ROOT = new URL("../", import.meta.url);
const read = (relative: string): string => readFileSync(new URL(relative, ROOT), "utf8");

/**
 * One selector must be styled, wherever it appears: alone, as a list member, or as the
 * parent of a child rule (`.app-failures-panel > header`). Any of those means the rule
 * exists; none of them means the section was lost.
 */
function defines(css: string, selector: string): boolean {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}(?:[^a-zA-Z0-9_-]|$)`).test(css);
}

describe("global.css still dresses the application", () => {
  const css = read("styles/global.css");

  it("is a real stylesheet, not a placeholder", () => {
    // The two incidents were both measured in volume, before anything else looked wrong.
    expect(css.split("\n").length).toBeGreaterThan(14_000);
    expect(css).toMatch(/@import "tailwindcss";/);
  });

  it("keeps the app frame and layout", () => {
    for (const selector of [
      ".app-shell",
      ".app-frame",
      ".app-topbar",
      ".app-body",
      ".app-main",
      ".app-page",
      ".app-btn",
      ".app-input",
    ]) {
      expect(defines(css, selector), `${selector} has no rule in global.css`).toBe(true);
    }
  });

  it("keeps the surfaces the dashboards are built from", () => {
    for (const selector of [
      ".app-card",
      ".app-table",
      ".app-kpi-register",
      ".app-object-card",
      ".app-failures-panel",
      ".app-door",
      ".cookie-band",
      ".notif-bell",
      ".scan-finding-explain",
    ]) {
      expect(defines(css, selector), `${selector} has no rule in global.css`).toBe(true);
    }
  });

  it("keeps the assistant's text readable", () => {
    // The reading of a scan is laid out by these rules; without them it is plain text.
    for (const selector of [".chat-prose", ".chat-p", ".chat-inline-code", ".chat-code"]) {
      expect(defines(css, selector), `${selector} has no rule in global.css`).toBe(true);
    }
  });
});
