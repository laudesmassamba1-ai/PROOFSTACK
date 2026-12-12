import { describe, expect, it } from "vitest";
import { en, fr } from "./dictionaries.js";
import { marketingEn, marketingFr } from "./marketing.js";

/**
 * The first screen, held to the three questions a visitor asks before anything else.
 *
 * A landing page has one job in the first seconds: say what the product is, who it is for,
 * and what the person does next. The previous copy failed all three — it opened on an
 * internal taxonomy ("A CLI and reports for six modules: WORLD, FLOW, EXIT, FAIL, CLEAN, OFFENSE")
 * and a slogan ("Make your software work everywhere"), so a newcomer learned the module
 * names before learning the product. These assertions are the guard against that returning:
 * they are about the shape of the promise, not about taste.
 *
 * They also pin the two figures a visitor is promised, because a free-tier number that
 * disagrees with the gate is a broken promise, not a typo.
 */

const messages = {
  en: { ...en, ...marketingEn },
  fr: { ...fr, ...marketingFr },
} as const;

type Locale = keyof typeof messages;

/** Module names are internal taxonomy: they may appear, never as the first thing said. */
const MODULE_NAMES = ["WORLD", "FLOW", "EXIT", "FAIL", "CLEAN", "OFFENSE"];

describe("first screen — what the product is", () => {
  for (const locale of Object.keys(messages) as Locale[]) {
    const t = messages[locale];

    it(`${locale}: the position line names an outcome, not the module list`, () => {
      const position = t["hero.position"];
      expect(position.length).toBeGreaterThan(20);
      for (const name of MODULE_NAMES) {
        expect(position.toUpperCase()).not.toContain(name);
      }
    });

    it(`${locale}: the headline states the problem the product solves`, () => {
      const headline = [
        t["hero.title.pre"],
        t["hero.title.pre2"],
        t["hero.title.mid"],
        t["hero.title.accent"],
      ]
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      expect(headline.length).toBeGreaterThan(15);
      for (const name of MODULE_NAMES) {
        expect(headline.toUpperCase()).not.toContain(name);
      }
    });

    it(`${locale}: the lede says what is measured, without a module name`, () => {
      const lede = t["hero.lede"];
      expect(lede.length).toBeGreaterThan(80);
      for (const name of MODULE_NAMES) {
        expect(lede.toUpperCase()).not.toContain(name);
      }
    });

    it(`${locale}: a concrete example of a finding is shown before the argument`, () => {
      const example = t["hero.example"];
      expect(example.length).toBeGreaterThan(40);
      // An example that names no value is a slogan wearing a lab coat.
      expect(example).toMatch(/\d/);
    });

    it(`${locale}: the primary action names its object, not just its price`, () => {
      const cta = t["hero.cta.primary"].toLowerCase();
      // "Start for free" says what it costs and nothing about what starts. The action must
      // name the thing it acts on, so the visitor knows what they are about to get.
      expect(cta).toMatch(/site|analys|scan/);
    });

    it(`${locale}: the action states its cost next to it`, () => {
      const note = t["hero.cta.note"];
      expect(note).toMatch(/\d/);
    });

    it(`${locale}: the signup screen says what comes after the account`, () => {
      const subtitle = t["auth.signup.subtitle"];
      expect(subtitle.length).toBeGreaterThan(40);
    });
  }
});

describe("first screen — the free offer is the one the gate enforces", () => {
  // apps/api/src/free-preview.ts: FREE_PREVIEW_LIMIT = 2. A page that advertises a
  // different number is a promise the server will break.
  const FREE_PREVIEW_LIMIT = 2;

  it("en: pricing quotes the real number of free analyses", () => {
    expect(en["pricing.free"]).toContain(String(FREE_PREVIEW_LIMIT));
  });

  it("fr: pricing quotes the real number of free analyses", () => {
    expect(fr["pricing.free"]).toContain(String(FREE_PREVIEW_LIMIT));
  });

  it("en: the hero note quotes the real number of free analyses", () => {
    expect(en["hero.cta.note"]).toContain(String(FREE_PREVIEW_LIMIT));
  });

  it("fr: the hero note quotes the real number of free analyses", () => {
    expect(fr["hero.cta.note"]).toContain(String(FREE_PREVIEW_LIMIT));
  });
});
