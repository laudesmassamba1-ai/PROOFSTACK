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
 * The first plan whose project and seat limits cover what the profile already needs.
 *
 * The alternative — recommending the plan in the middle because it converts better —
 * would be a sales decision dressed as a calculation. This reads the live project
 * count, the seats the protocol's answers require and the catalogue's own entitlements,
 * and returns null when the catalogue is empty. `projectCount === null` means the count
 * is unknown: a seat-only need can still be answered, but a project need cannot.
 */
export function recommendPlanKey(
  plans: readonly PlanShape[],
  projectCount: number | null,
  seatsNeeded = 0
): string | null {
  const ordered = [...plans].sort((a, b) => a.rank - b.rank);
  const first = ordered[0];
  if (!first) return null;
  if (projectCount === null && seatsNeeded === 0) return first.key;
  for (const plan of ordered) {
    const projects = plan.entitlements?.project_limit;
    const seats = plan.entitlements?.team_members;
    // -1 is the catalogue's "unlimited" and covers any count.
    const projectsCovered =
      projectCount === null ||
      (typeof projects === "number" && (projects < 0 || projects >= projectCount));
    const seatsCovered =
      seatsNeeded === 0 ||
      (typeof seats === "number" && (seats < 0 || seats >= seatsNeeded));
    if (projectsCovered && seatsCovered) return plan.key;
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
