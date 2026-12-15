import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LOGO_PATH, LOGO_WORD, logoDistance, logoSvg, wordMarkup } from "./logoGeometry.js";

const root = new URL("../../../../../", import.meta.url);

describe("the symbol", () => {
  it("is three quarters of a target, and a pointer on its core", () => {
    // Inside each quarter, and inside the pointer.
    for (const [x, y] of [
      [70, 70],
      [170, 70],
      [70, 170],
      [160, 160],
    ] as const) {
      expect(logoDistance(x, y)).toBeLessThan(0);
    }
    // Between them, and outside the target.
    for (const [x, y] of [
      [120, 60],
      [60, 120],
      [120, 120],
      [20, 20],
      [128, 220],
    ] as const) {
      expect(logoDistance(x, y)).toBeGreaterThan(0);
    }
  });

  it("stays inside its margin, the same on both axes", () => {
    for (let i = 0; i <= 256; i += 4) {
      for (const edge of [8, 248]) {
        expect(logoDistance(i, edge)).toBeGreaterThan(0);
        expect(logoDistance(edge, i)).toBeGreaterThan(0);
      }
      expect(logoDistance(i, 200)).toBeCloseTo(logoDistance(200, i), 6);
    }
  });

  it("is one drawing, never red", () => {
    for (const variant of ["default", "onLight", "mono"] as const) {
      expect(logoSvg({ variant })).toContain(LOGO_PATH);
      expect(logoSvg({ variant }).toLowerCase()).not.toMatch(/b3120f|ff7059/);
    }
  });
});

describe("the word", () => {
  it("spells PROOFCORE, with the symbol as the O of CORE and only there", () => {
    expect(LOGO_WORD.letters.map((letter) => letter.key[0]).join("")).toBe("PROOFCORE");
    expect(LOGO_WORD.letters.flatMap((letter, i) => (letter.d === null ? [i] : []))).toEqual([6]);
    expect(wordMarkup().split(LOGO_PATH)).toHaveLength(2);
  });

  it("never lets two letters touch", () => {
    for (const [i, letter] of LOGO_WORD.letters.entries()) {
      const next = LOGO_WORD.letters[i + 1]?.x ?? LOGO_WORD.width + 9;
      expect(next - letter.x).toBeGreaterThan(64);
    }
  });
});

describe("the files in public/", () => {
  it("still match the geometry", () => {
    const script = fileURLToPath(new URL("tooling/scripts/brand-assets.mjs", root));
    expect(execFileSync(process.execPath, [script, "--check"], { encoding: "utf8" })).toContain(
      "match"
    );
  });
});
