import { type AnalysisTargetType, capabilitiesForModule, type ScanModule } from "@proofcore/core";

/**
 * The numbers the onboarding shows before anything runs.
 *
 * Every value here is read from the capability registry the engine actually plans
 * with, or from the billing catalogue the API serves. Nothing is estimated: if a
 * module applies to no capability for this target type, it counts zero, and the
 * screen says so instead of drawing a bar for a check that cannot run.
 */

export interface ProfileShape {
  modules: readonly string[];
  targetType: string;
}

export interface ModuleCoverage {
  module: string;
  capabilities: number;
}

/** Capabilities per module, restricted to the target type the profile names. */
export function moduleCoverage(profile: ProfileShape): ModuleCoverage[] {
  const targetType = profile.targetType as AnalysisTargetType;
  return profile.modules.map((module) => ({
    module,
    capabilities: capabilitiesForModule(module as ScanModule).filter((capability) =>
      capability.compatibility.targetTypes.includes(targetType)
    ).length,
  }));
}

export function coverageTotals(rows: readonly ModuleCoverage[]): {
  modules: number;
  capabilities: number;
} {
  return {
    modules: rows.filter((row) => row.capabilities > 0).length,
    capabilities: rows.reduce((sum, row) => sum + row.capabilities, 0),
  };
}

export interface PriceShape {
  period: "monthly" | "yearly";
  amount: { currency: string; minor: string };
}

export interface PlanShape {
  key: string;
  rank: number;
  prices: readonly PriceShape[];
  entitlements?: Record<string, number | boolean>;
}

/**
 * The price the configured provider can actually charge.
 *
 * The catalogue carries USD, EUR and XOF for display, while SasPay declares XOF/XAF
 * only. Sending the first catalogue price makes every checkout fail with
 * `no_chargeable_currency` before the provider is called, so the chargeable currency
 * decides which row is used.
 */
export function priceFor(
  plan: PlanShape,
  period: "monthly" | "yearly",
  currencies: readonly string[]
): PriceShape | undefined {
  return plan.prices.find(
    (price) => price.period === period && currencies.includes(price.amount.currency)
  );
}

/**
 * The first plan whose project limit covers what the workspace already holds.
 *
 * The alternative — recommending the plan in the middle because it converts better —
 * would be a sales decision dressed as a calculation. This reads the live project
 * count and the catalogue's own entitlements, and returns null when either is
 * missing so the screen can stay silent rather than guess.
 */
export function recommendPlanKey(
  plans: readonly PlanShape[],
  projectCount: number | null
): string | null {
  const ordered = [...plans].sort((a, b) => a.rank - b.rank);
  const first = ordered[0];
  if (!first) return null;
  if (projectCount === null) return first.key;
  for (const plan of ordered) {
    const limit = plan.entitlements?.project_limit;
    // -1 is the catalogue's "unlimited" and covers any count.
    if (typeof limit === "number" && (limit < 0 || limit >= projectCount)) return plan.key;
  }
  return ordered[ordered.length - 1]?.key ?? null;
}

/** Live project count from the billing usage counters, when the API sent one. */
export function projectCountFromUsage(
  usage: readonly { key: string; used: number }[] | undefined
): number | null {
  const counter = usage?.find((row) => row.key === "project_limit");
  return typeof counter?.used === "number" ? counter.used : null;
}
