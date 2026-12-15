import { describe, expect, it } from "vitest";
import {
  bar,
  easeOutCubic,
  formatAge,
  formatElapsed,
  introRatio,
  shimmer,
  spinnerGlyph,
} from "../src/hub-motion.js";
import {
  flattenPalette,
  type HubTheme,
  paletteSections,
  paletteVisibleRows,
  renderActivity,
  renderBoard,
  renderHelpPage,
  renderHome,
  renderPaletteSections,
  renderScanPanel,
  renderSync,
} from "../src/hub-render.js";
import type { HubSnapshot } from "../src/hub-state.js";

/**
 * The hub's frame, decided without a terminal.
 *
 * Every rendering function is pure: it takes a snapshot and a width, and returns lines.
 * That is what lets these tests assert on what a person would actually read — the score
 * of a module, the step that is missing in the sync pipeline, the section a command sits
 * in — instead of on a screenshot nobody can diff.
 */

describe("renderScanPanel", () => {
  it("shows the field, an example address and the button", () => {
    const lines = renderScanPanel("", 80, plain).map((line) => line.trim());
    expect(lines.some((line) => line.includes("SCAN A SITE"))).toBe(true);
    expect(lines.some((line) => line.includes("URL") && line.includes("https://exemple.fr"))).toBe(
      true
    );
    expect(lines.some((line) => line.includes("[ Scan now ]"))).toBe(true);
  });

  it("shows what the person typed instead of the example", () => {
    const text = renderScanPanel("https://shop.example/", 80, plain).join("\n");
    expect(text).toContain("https://shop.example/");
    expect(text).not.toContain("https://exemple.fr");
  });
});

const plain: HubTheme = {
  dim: (text) => text,
  bold: (text) => text,
  accent: (text) => text,
  ok: (text) => text,
  warn: (text) => text,
  error: (text) => text,
  info: (text) => text,
};

function snapshot(overrides: Partial<HubSnapshot> = {}): HubSnapshot {
  return {
    version: "0.6.3",
    workspace: "acme",
    account: "ada@example.com",
    model: "gpt-test",
    config: {
      path: "proofcore.config.ts",
      projectName: "Acme shop",
      baseUrl: "http://localhost:3000",
    },
    configError: null,
    modules: [
      {
        id: "world",
        label: "WORLD",
        description: "Compatibility across locales.",
        enabled: true,
        ready: true,
        detail: "http · http://localhost:3000/submit",
        command: "proofcore world",
        action: { kind: "run", argv: ["test", "--module", "world"] },
      },
      {
        id: "flow",
        label: "FLOW",
        description: "Checkout and order state.",
        enabled: true,
        ready: false,
        detail: "no checkoutUrl configured — cases will be SKIPPED",
        command: "proofcore flow",
        action: { kind: "run", argv: ["test", "--module", "flow"] },
      },
      {
        id: "exit",
        label: "EXIT",
        description: "Exports and re-imports.",
        enabled: true,
        ready: true,
        detail: "json export · export.json",
        command: "proofcore exit",
        action: { kind: "run", argv: ["test", "--module", "exit"] },
      },
      {
        id: "fail",
        label: "FAIL",
        description: "Security audit against a URL.",
        enabled: true,
        ready: true,
        detail: "on demand · needs a URL",
        command: "proofcore fail <url>",
        action: { kind: "prompt", text: "/fail" },
      },
      {
        id: "clean",
        label: "CLEAN",
        description: "Interface quality audit.",
        enabled: true,
        ready: true,
        detail: "on demand · needs a URL",
        command: "proofcore clean <url>",
        action: { kind: "prompt", text: "/clean" },
      },
    ],
    lastRun: {
      status: "PASSED",
      startedAt: new Date().toISOString(),
      durationMs: 4200,
      findings: 1,
      modules: [
        { module: "world", passed: 12, failed: 0, warnings: 1, errors: 0, skipped: 0, total: 13 },
        { module: "flow", passed: 0, failed: 0, warnings: 0, errors: 0, skipped: 8, total: 8 },
      ],
    },
    sync: {
      configured: true,
      apiUrl: "https://api.example.test",
      tokenEnvVar: "PROOFCORE_PROJECT_TOKEN",
      tokenPresent: true,
      reportPath: "/acme/.proofcore/reports/run.json",
      reportExists: true,
    },
    cloud: {
      state: "ready",
      email: "ada@example.com",
      planName: "Developer",
      projects: 2,
      runs: 5,
    },
    ...overrides,
  };
}

function text(lines: string[]): string {
  return lines.join("\n");
}

describe("hub motion", () => {
  it("keeps the word intact while sweeping a highlight across it", () => {
    const paint = (character: string, level: number) => `${level}${character}`;
    const first = shimmer("PROOFCORE", 0, paint, 4);
    const later = shimmer("PROOFCORE", 5, paint, 4);
    expect(first.replace(/[0-9]/g, "")).toBe("PROOFCORE");
    expect(later.replace(/[0-9]/g, "")).toBe("PROOFCORE");
    expect(first).not.toBe(later);
  });

  it("returns the plain word when the theme has no colour to give", () => {
    expect(shimmer("PROOFCORE", 3, (character) => character)).toBe("PROOFCORE");
  });

  it("draws a bar of the exact width, clamped to 0..1", () => {
    expect(bar(0.5, 10)).toBe("█████░░░░░");
    expect(bar(2, 4)).toBe("████");
    expect(bar(-1, 4)).toBe("░░░░");
    expect(bar(0.5, 0)).toBe("");
  });

  it("advances the intro from 0 to 1 and never goes back", () => {
    expect(introRatio(26, 26)).toBe(0);
    expect(introRatio(0, 26)).toBe(1);
    const mid = introRatio(13, 26);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(introRatio(5, 26)).toBeGreaterThan(mid);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it("cycles the spinner glyph and never prints undefined", () => {
    expect(spinnerGlyph(0)).toBe("⠋");
    expect(spinnerGlyph(10)).toBe("⠋");
    expect(spinnerGlyph(-1)).toBe(spinnerGlyph(9));
    expect(spinnerGlyph(12345)).not.toContain("undefined");
  });

  it("formats elapsed times and ages for a status line", () => {
    expect(formatElapsed(400)).toBe("0.4s");
    expect(formatElapsed(12_000)).toBe("12s");
    expect(formatElapsed(64_000)).toBe("1m 04s");
    expect(formatAge(1_000)).toBe("just now");
    expect(formatAge(12_000)).toBe("12s ago");
    expect(formatAge(240_000)).toBe("4m ago");
  });
});

describe("hub frames", () => {
  it("shows the last run of each module on the home cards", () => {
    const home = text(renderHome(snapshot(), 100, plain));
    expect(home).toContain("WORLD");
    expect(home).toContain("FLOW");
    expect(home).toContain("CLEAN");
    // WORLD ran: its real count is on the card, not a generic "ready".
    expect(home).toContain("12 pass");
    expect(home).toContain("1 warn");
    // FLOW only skipped: it is not painted as measured.
    expect(home).toContain("8 skip");
  });

  it("writes the score bar of the selected module in the board detail", () => {
    const board = text(renderBoard(snapshot(), 0, 100, plain));
    expect(board).toContain("MODULE BOARD");
    expect(board).toContain("last run");
    expect(board).toContain("12 pass");
    expect(board).toContain("%");
    // The second module is not ready and the list says so.
    const second = text(renderBoard(snapshot(), 1, 100, plain));
    expect(second).toContain("needs config");
  });

  it("tells which sync step is missing instead of a single failure line", () => {
    const missing = snapshot({
      sync: {
        configured: true,
        apiUrl: "https://api.example.test",
        tokenEnvVar: "PROOFCORE_PROJECT_TOKEN",
        tokenPresent: false,
        reportPath: "/acme/.proofcore/reports/run.json",
        reportExists: true,
      },
    });
    const sync = text(renderSync(missing, 100, plain));
    expect(sync).toContain("Config");
    expect(sync).toContain("Token");
    expect(sync).toContain("Report");
    expect(sync).toContain("Cloud");
    expect(sync).toContain("Missing PROOFCORE_PROJECT_TOKEN");
  });

  it("draws a score bar per module in the activity table", () => {
    const activity = text(renderActivity(snapshot(), 100, plain));
    expect(activity).toContain("world");
    expect(activity).toContain("flow");
    expect(activity).toContain("█");
    expect(activity).toContain("%");
    expect(activity).toContain("1 warn");
  });
});

describe("hub palette", () => {
  it("puts recent commands first, then groups by family", () => {
    const sections = paletteSections("", ["/test"]);
    expect(sections[0]?.title).toBe("RECENT");
    expect(sections[0]?.items[0]?.command).toBe("/test");
    expect(sections.map((section) => section.title)).toContain("MODULES");
    // No duplicate between the recent section and the groups.
    const all = flattenPalette(sections).map((item) => item.command);
    expect(new Set(all).size).toBe(all.length);
  });

  it("keeps a filtered command in its own group", () => {
    const sections = paletteSections("flow");
    const titles = sections.map((section) => section.title);
    expect(titles).toContain("MODULES");
    const items = flattenPalette(sections);
    expect(items.some((item) => item.command === "/flow")).toBe(true);
    // Every remaining entry mentions what was typed — nothing unrelated sneaks in.
    for (const item of items) {
      expect(`${item.label} ${item.hint}`.toLowerCase()).toContain("flow");
    }
  });

  it("maps each palette row to the line where it is drawn", () => {
    const sections = paletteSections("", []);
    const rows = paletteVisibleRows(sections, 0);
    const lines = renderPaletteSections(sections, 0, 90, plain, "");
    const flat = flattenPalette(sections);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      const item = flat[row.index];
      expect(item).toBeDefined();
      expect(lines[row.line]).toContain((item?.label ?? "").slice(0, 8));
    }
    const selected = rows.find((row) => row.index === 0);
    expect(lines[selected?.line ?? -1]).toContain("▸");
  });

  it("marks the selected row when it is on screen", () => {
    const sections = paletteSections("", []);
    const lines = renderPaletteSections(sections, 1, 90, plain, "");
    expect(text(lines)).toContain("▸");
    // The selected item is the second entry of the flattened list, and its row is marked.
    const second = flattenPalette(sections)[1];
    expect(second).toBeDefined();
    const marked = lines.find((line) => line.includes("▸"));
    expect(marked).toContain(second?.label ?? "");
  });
});

describe("hub help", () => {
  it("fits the screen, scrolls and states where it is", () => {
    const first = renderHelpPage(80, 20, 0, plain);
    expect(first).toHaveLength(20);
    expect(text(first)).toContain("HELP");
    expect(text(first)).toContain("1–");
    const scrolled = renderHelpPage(80, 20, 8, plain);
    expect(text(scrolled)).not.toBe(text(first));
    expect(text(scrolled)).toContain("↑↓ scroll");
  });
});
