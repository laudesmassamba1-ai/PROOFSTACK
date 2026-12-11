import { describe, expect, it } from "vitest";
import { deriveJourney, type JourneyFacts, nextStepReason } from "./journey.js";

/**
 * The journey rail is the first thing a new account sees, so its arithmetic has to be
 * right in every state, not just the happy one. These tests pin the four decisions the
 * module documents: the endowed 25 %, the fact-only completion, the single next step, and
 * the silence once the journey is done.
 */

const FRESH: JourneyFacts = { projectCount: 0, runCount: 0, scanCount: 0, entitled: false };

describe("deriveJourney — the endowed start", () => {
  it("a brand-new account reads 25 %, not 0 %", () => {
    // Nunes & Drèze: creating the account is a real step. An empty bar says "you have not
    // begun" to someone who has already begun.
    const journey = deriveJourney(FRESH);
    expect(journey.done).toBe(1);
    expect(journey.total).toBe(4);
    expect(journey.percent).toBe(25);
  });

  it("the account step is done because the person is signed in", () => {
    const journey = deriveJourney(FRESH);
    expect(journey.steps[0]?.id).toBe("account");
    expect(journey.steps[0]?.done).toBe(true);
  });

  it("the bar never rounds up past a finished step", () => {
    // 2 of 4 is 50, 3 of 4 is 75: floor, so the bar cannot claim 76 % of three quarters.
    expect(deriveJourney({ ...FRESH, scanCount: 1 }).percent).toBe(50);
    expect(deriveJourney({ ...FRESH, scanCount: 1, projectCount: 1 }).percent).toBe(75);
  });
});

describe("deriveJourney — completion is a fact, never a flag", () => {
  it("a scan count alone completes the scan step", () => {
    const journey = deriveJourney({ ...FRESH, scanCount: 1 });
    expect(journey.steps.find((step) => step.id === "scan")?.done).toBe(true);
  });

  it("a zero count never completes a step, whatever else is true", () => {
    // A paid workspace with no scan has not scanned. Entitlement is not evidence.
    const journey = deriveJourney({ ...FRESH, entitled: true });
    expect(journey.steps.find((step) => step.id === "scan")?.done).toBe(false);
    expect(journey.steps.find((step) => step.id === "project")?.done).toBe(false);
  });

  it("every step done means the journey is complete and silent", () => {
    const journey = deriveJourney({ projectCount: 2, runCount: 5, scanCount: 3, entitled: true });
    expect(journey.complete).toBe(true);
    expect(journey.next).toBeNull();
    expect(journey.percent).toBe(100);
    expect(nextStepReason(journey.next, true)).toBeNull();
  });
});

describe("deriveJourney — exactly one next step", () => {
  it("a fresh account is pointed at the scan, not the project", () => {
    // Reciprocity before investment: the scan needs an address and nothing else. Asking
    // for a project first is asking someone to invest before they have received anything.
    const journey = deriveJourney(FRESH);
    expect(journey.next?.id).toBe("scan");
    expect(journey.next?.to).toBe("/app/start");
  });

  it("after a scan the next step is the project", () => {
    expect(deriveJourney({ ...FRESH, scanCount: 1 }).next?.id).toBe("project");
  });

  it("after a project the next step is the full run", () => {
    expect(deriveJourney({ ...FRESH, scanCount: 1, projectCount: 1 }).next?.id).toBe("run");
  });

  it("a project with no scan still points at the scan first", () => {
    // Someone who created a project before scanning skipped the cheap win. The rail does
    // not shame them for it; it still offers the step that returns value fastest.
    const journey = deriveJourney({ ...FRESH, projectCount: 1 });
    expect(journey.next?.id).toBe("scan");
  });

  it("the next step is never a step that is already done", () => {
    for (const scanCount of [0, 1]) {
      for (const projectCount of [0, 1]) {
        for (const runCount of [0, 1]) {
          const journey = deriveJourney({ scanCount, projectCount, runCount, entitled: false });
          if (journey.next) {
            expect(journey.next.done).toBe(false);
          }
        }
      }
    }
  });
});

describe("nextStepReason — the copy cannot drift from the state", () => {
  it("gives a reason for an incomplete step, in both languages", () => {
    const journey = deriveJourney(FRESH);
    expect(nextStepReason(journey.next, true)).toContain("adresse");
    expect(nextStepReason(journey.next, false)).toContain("address");
  });

  it("returns null rather than an empty string, so a caller renders nothing", () => {
    expect(nextStepReason(null, true)).toBeNull();
    expect(nextStepReason(null, false)).toBeNull();
  });

  it("never explains the account step, which is already done", () => {
    const accountStep = deriveJourney(FRESH).steps[0];
    expect(nextStepReason(accountStep ?? null, true)).toBeNull();
  });
});
