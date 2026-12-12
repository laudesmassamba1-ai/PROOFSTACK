import { describe, expect, it } from "vitest";
import {
  EMPTY_ONBOARDING,
  EXPERIENCE_MODES,
  goalForRisk,
  levelForRole,
  ONBOARDING_STEPS,
  onboardingProgress,
  recommendProfile,
  requiredSeats,
} from "../src/index.js";

const full = {
  ...EMPTY_ONBOARDING,
  projectType: "shop" as const,
  goal: "conversion" as const,
  level: "beginner" as const,
  target: "https://shop.example",
};

describe("onboarding", () => {
  it("runs the profile that answers the goal, not a default", () => {
    const conversion = recommendProfile({ projectType: "shop", goal: "conversion" });
    expect(conversion.profile?.id).toBe("conversion");
    expect(conversion.modules.length).toBeGreaterThan(0);
    const indexing = recommendProfile({ projectType: "site", goal: "indexing" });
    expect(indexing.profile?.id).toBe("seo");
    const security = recommendProfile({ projectType: "site", goal: "security" });
    expect(security.profile?.id).toBe("security");
  });

  it("refuses to recommend a page analysis for a project with no page", () => {
    const recommendation = recommendProfile({ projectType: "api", goal: "security" });
    expect(recommendation.profile).toBeNull();
    expect(recommendation.reason.en.length).toBeGreaterThan(10);
  });

  it("says what is still missing instead of calling a half-filled form complete", () => {
    const empty = onboardingProgress(EMPTY_ONBOARDING);
    expect(empty).toMatchObject({ filled: 0, total: 4, next: "projectType", complete: false });
    const half = onboardingProgress({ ...EMPTY_ONBOARDING, projectType: "site" });
    expect(half.next).toBe("goal");
    expect(onboardingProgress(full)).toMatchObject({ filled: 4, next: null, complete: true });
  });

  it("shows more steps in studio, and both end on the same findings", () => {
    expect(EXPERIENCE_MODES).toEqual(["simple", "studio"]);
    expect(ONBOARDING_STEPS.simple).toHaveLength(3);
    expect(ONBOARDING_STEPS.studio.length).toBeGreaterThan(ONBOARDING_STEPS.simple.length);
    expect(ONBOARDING_STEPS.simple.at(-1)).toBe("read_findings");
    expect(ONBOARDING_STEPS.studio.at(-2)).toBe("read_findings");
  });

  it("turns the protocol's risk into the engine's goal, never a contradictory pair", () => {
    expect(goalForRisk("money")).toBe("conversion");
    expect(goalForRisk("data")).toBe("security");
    expect(goalForRisk("agent")).toBe("security");
    expect(goalForRisk("downtime")).toBe("discovery");
  });

  it("turns the protocol's role into a detail level", () => {
    expect(levelForRole("founder")).toBe("beginner");
    expect(levelForRole("developer")).toBe("expert");
    expect(levelForRole("quality")).toBe("expert");
    expect(levelForRole("client")).toBe("intermediate");
  });

  it("asks for the seats the chosen scale really needs", () => {
    // Starter has no extra seat; Developer has one, Team ten, Agency fifty.
    expect(requiredSeats({ teamScale: "solo", role: "founder" })).toBe(0);
    expect(requiredSeats({ teamScale: "team", role: "developer" })).toBe(2);
    expect(requiredSeats({ teamScale: "solo", role: "client" })).toBe(11);
    expect(requiredSeats({ teamScale: null, role: null })).toBe(0);
  });
});
