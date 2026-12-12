import { describe, expect, it } from "vitest";
import {
  coverageTotals,
  moduleCoverage,
  priceFor,
  projectCountFromUsage,
  recommendPlanKey,
} from "./onboardingMetrics.js";

const plan = (key: string, rank: number, projectLimit: number, seats = 0) => ({
  key,
  rank,
  prices: [
    { period: "monthly" as const, amount: { currency: "USD", minor: "900" } },
    { period: "monthly" as const, amount: { currency: "XOF", minor: "5900" } },
  ],
  entitlements: { project_limit: projectLimit, team_members: seats },
});

describe("moduleCoverage", () => {
  it("counts only the capabilities that apply to the target type", () => {
    const page = moduleCoverage({ modules: ["world"], targetType: "PAGE" });
    const api = moduleCoverage({ modules: ["world"], targetType: "API" });
    expect(page[0]?.capabilities).toBeGreaterThan(0);
    // WORLD reads a rendered page; it cannot say anything about an API target.
    expect(api[0]?.capabilities).toBe(0);
  });

  it("keeps unknown modules at zero instead of hiding them", () => {
    const rows = moduleCoverage({ modules: ["pas-un-module"], targetType: "PAGE" });
    expect(rows).toEqual([{ module: "pas-un-module", capabilities: 0 }]);
  });

  it("totals only the modules that can run", () => {
    const rows = moduleCoverage({
      modules: ["world", "flow", "pas-un-module"],
      targetType: "PAGE",
    });
    const totals = coverageTotals(rows);
    expect(totals.modules).toBe(2);
    expect(totals.capabilities).toBe((rows[0]?.capabilities ?? 0) + (rows[1]?.capabilities ?? 0));
  });
});

describe("priceFor", () => {
  it("never picks a currency the provider cannot charge", () => {
    const price = priceFor(plan("developer", 1, 5), "monthly", ["XOF"]);
    expect(price?.amount.currency).toBe("XOF");
    expect(price?.amount.minor).toBe("5900");
  });

  it("returns nothing when no row matches the period", () => {
    expect(priceFor(plan("developer", 1, 5), "yearly", ["USD"])).toBeUndefined();
  });
});

describe("recommendPlanKey", () => {
  const plans = [
    plan("starter", 1, 3),
    plan("developer", 2, 10),
    plan("team", 3, 20),
    plan("agency", 4, -1),
  ];

  it("picks the smallest plan that covers the live project count", () => {
    expect(recommendPlanKey(plans, 1)).toBe("starter");
    expect(recommendPlanKey(plans, 5)).toBe("developer");
    expect(recommendPlanKey(plans, 6)).toBe("developer");
    expect(recommendPlanKey(plans, 15)).toBe("team");
    expect(recommendPlanKey(plans, 999)).toBe("agency");
  });

  it("stays silent when the project count is unknown", () => {
    // The caller shows the catalogue without a recommendation rather than guessing:
    // the first plan in the catalogue is the entry offer, not a statement about usage.
    expect(recommendPlanKey(plans, null)).toBe("starter");
    expect(recommendPlanKey([], 3)).toBeNull();
  });

  it("moves to the first plan that actually seats the team", () => {
    const seated = [
      plan("starter", 1, 3, 0),
      plan("developer", 2, 10, 1),
      plan("team", 3, 30, 10),
      plan("agency", 4, -1, 50),
    ];
    // Two people do not fit Developer's single extra seat.
    expect(recommendPlanKey(seated, 1, 0)).toBe("starter");
    expect(recommendPlanKey(seated, 1, 1)).toBe("developer");
    expect(recommendPlanKey(seated, 1, 2)).toBe("team");
    expect(recommendPlanKey(seated, 1, 11)).toBe("agency");
  });
});

describe("projectCountFromUsage", () => {
  it("reads the live counter", () => {
    expect(projectCountFromUsage([{ key: "project_limit", used: 4 }])).toBe(4);
  });

  it("returns null when the counter is absent", () => {
    expect(projectCountFromUsage([{ key: "monthly_test_runs", used: 2 }])).toBeNull();
    expect(projectCountFromUsage(undefined)).toBeNull();
  });
});
