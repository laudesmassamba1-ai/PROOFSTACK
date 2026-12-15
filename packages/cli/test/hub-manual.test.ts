import { describe, expect, it } from "vitest";
import { MANUAL_CHAPTERS, manualPlainText, renderManual, wrapPlain } from "../src/hub-manual.js";
import type { HubTheme } from "../src/hub-render.js";

const plain: HubTheme = {
  dim: (text) => text,
  bold: (text) => text,
  accent: (text) => text,
  ok: (text) => text,
  warn: (text) => text,
  error: (text) => text,
  info: (text) => text,
};

describe("renderManual", () => {
  it("renders the chapter title, the tabs and the content", () => {
    const frame = renderManual(0, 90, 30, 0, plain);
    const text = frame.lines.join("\n");
    expect(text).toContain("MANUEL  1/8  Démarrer");
    expect(text).toContain("[1 Démarrer]");
    expect(text).toContain("[8 Dépannage]");
    expect(text).toContain("Trois étapes suffisent");
    expect(frame.lines).toHaveLength(30);
  });

  it("maps every clickable tab and button to its action", () => {
    const frame = renderManual(0, 90, 30, 0, plain);
    const tabs = frame.hits.filter((hit) => hit.action.kind === "tab");
    expect(tabs.map((hit) => (hit.action as { chapter: number }).chapter)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    const scan = frame.hits.find(
      (hit) => hit.action.kind === "line" && hit.action.line.includes("example.com")
    );
    expect(scan).toBeDefined();
    // The button really sits under its hit box: the row text holds its label.
    const row = frame.lines[scan?.row ?? 0] ?? "";
    expect(row).toContain("Scanner example.com");
  });

  it("shows the requested chapter and scrolls long content", () => {
    const scanner = renderManual(1, 90, 30, 0, plain);
    expect(scanner.lines.join("\n")).toContain("MANUEL  2/8  Scanner");
    expect(scanner.lines.join("\n")).toContain("localhost:3000");

    const small = renderManual(4, 60, 12, 0, plain);
    expect(small.maxScroll).toBeGreaterThan(0);
    const bottom = renderManual(4, 60, 12, small.maxScroll, plain);
    expect(bottom.lines).toHaveLength(12);
    expect(bottom.hits.every((hit) => hit.row >= 0 && hit.row < 12)).toBe(true);
  });

  it("fits narrow widths without dropping the actions", () => {
    const narrow = renderManual(0, 40, 40, 0, plain);
    for (const line of narrow.lines) expect(line.length).toBeLessThanOrEqual(120);
    expect(narrow.hits.some((hit) => hit.action.kind === "focusScan")).toBe(true);
  });

  it("has eight complete chapters and prints them as text", () => {
    expect(MANUAL_CHAPTERS).toHaveLength(8);
    const text = manualPlainText();
    for (const chapter of MANUAL_CHAPTERS) expect(text).toContain(chapter.title);
    expect(text).toContain("Essayer :");
    expect(text.length).toBeGreaterThan(2000);
  });
});

describe("wrapPlain", () => {
  it("wraps words without dropping any", () => {
    const lines = wrapPlain("un deux trois quatre cinq six sept", 18);
    expect(lines.join(" ")).toBe("un deux trois quatre cinq six sept");
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(18);
  });
});
