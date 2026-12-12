import {
  type EntitlementKey,
  type ModuleId,
  type Plan,
  type PlanSeed,
  planSchema,
} from "@proofcore/contracts";

/**
 * Plan definitions.
 *
 * These are the *initial pricing hypotheses* from the product brief, expressed once.
 * Nothing in the UI computes a price: the marketing page, the CLI and the API all
 * read this module, and the database seed imports it, so a price cannot disagree
 * with itself. The operator changes prices in the database, never in a component.
 *
 * Amounts are integer minor units. XOF/XAF have no subunit (exponent 0), so a
 * "12.00" style value would be a bug: 15000 means fifteen thousand CFA francs.
 */

const usd = (minor: number) => ({ currency: "USD", minor: String(minor) });
const eur = (minor: number) => ({ currency: "EUR", minor: String(minor) });
const xof = (whole: number) => ({ currency: "XOF", minor: String(whole) });
const xaf = (whole: number) => ({ currency: "XAF", minor: String(whole) });
const gbp = (minor: number) => ({ currency: "GBP", minor: String(minor) });

export const FREE_ENTITLEMENTS: Record<EntitlementKey, number | boolean> = {
  workspace_limit: 1,
  project_limit: 1,
  // Ten runs a month was a QA department on a free tier: it let a small team ship on
  // our compute and never hit the point where the product's value is obvious. Five is a
  // single afternoon of real use — enough to see every module work on one project, not
  // enough to run someone's release process for free.
  monthly_test_runs: 5,
  // Three readings: one is a demo that ends in a wall, three is enough to try the free
  // tier on a real page, a real run and one mistake. Depth (effort levels, reviewers)
  // is what a plan buys — not the second attempt.
  monthly_ai_audits: 3,
  world_profiles: 1,
  flow_scenarios: 2,
  exit_datasets: 1,
  // Two weeks of history is a trial, not an archive: long enough to compare two runs,
  // short enough that a team notices what retention buys.
  report_retention_days: 7,
  team_members: 1,
  api_access: false,
  // The CLI runs the same engine locally, so the free tier keeps it: a developer who can
  // reproduce a finding on their own machine is the wedge, and it costs us nothing.
  cli_access: true,
  github_integration: false,
  advanced_reports: false,
  client_sharing: false,
  priority_support: false,
};

export const UNLIMITED = -1;

/**
 * The six families the engine runs. The free scan, the paid plans and the
 * entitlement resolver all read the same list: a module that exists in the engine
 * but is missing here would be a module nobody can reach.
 */
export const FREE_MODULES: ModuleId[] = ["world", "flow", "exit", "fail", "clean", "offense"];

/**
 * The internal baseline, never sold. It exists as a Plan so the resolver can answer
 * with a complete record (name, rank, modules) instead of a partial one.
 */
const FREE_PLAN: Plan = planSchema.parse({
  id: "plan_free",
  key: "free",
  name: "Free",
  rank: 0,
  description: "The limited preview: one project, the six modules at basic depth.",
  trialDays: 0,
  graceDays: 0,
  renewalReminderDays: 0,
  publiclyAvailable: false,
  prepaidOnly: true,
  active: true,
  prices: [],
  entitlements: FREE_ENTITLEMENTS,
  modules: FREE_MODULES,
});

/**
 * Plans that were sold under another key keep working. `studio` became `team` when
 * the catalogue was repriced on 2026-12-12; an existing subscription must not fall
 * back to the free baseline because its key is no longer in the catalogue.
 */
const PLAN_ALIASES: Record<string, string> = { studio: "team" };

export function canonicalPlanKey(key: string): string {
  return PLAN_ALIASES[key] ?? key;
}

/**
 * There is no free plan to buy. A workspace without a paid subscription resolves to the
 * FREE_ENTITLEMENTS baseline above (internal state `free`, never sold or listed). The free
 * tier offered to visitors is a limited scan, not a plan.
 */
const PLAN_SEEDS: PlanSeed[] = [
  {
    id: "plan_starter",
    key: "starter",
    name: "Starter",
    rank: 1,
    description: "The six modules on one project, with the CLI and a month of history.",
    trialDays: 14,
    graceDays: 7,
    renewalReminderDays: 7,
    publiclyAvailable: true,
    prepaidOnly: true,
    active: true,
    prices: [
      { id: "price_starter_monthly_usd", period: "monthly", amount: usd(500), featured: true },
      { id: "price_starter_yearly_usd", period: "yearly", amount: usd(5000) },
      { id: "price_starter_monthly_eur", period: "monthly", amount: eur(500) },
      { id: "price_starter_yearly_eur", period: "yearly", amount: eur(5000) },
      { id: "price_starter_monthly_xof", period: "monthly", amount: xof(3300) },
      { id: "price_starter_monthly_xaf", period: "monthly", amount: xaf(3300) },
      { id: "price_starter_yearly_xaf", period: "yearly", amount: xaf(33000) },
      { id: "price_starter_monthly_gbp", period: "monthly", amount: gbp(400) },
      { id: "price_starter_yearly_gbp", period: "yearly", amount: gbp(4000) },
      { id: "price_starter_yearly_xof", period: "yearly", amount: xof(33000) },
    ],
    entitlements: {
      workspace_limit: 1,
      project_limit: 3,
      monthly_test_runs: 100,
      monthly_ai_audits: 15,
      world_profiles: 2,
      flow_scenarios: 10,
      exit_datasets: 3,
      report_retention_days: 30,
      team_members: 0,
      api_access: false,
      cli_access: true,
      github_integration: false,
      advanced_reports: false,
      client_sharing: false,
      priority_support: false,
    },
    modules: FREE_MODULES,
  },
  {
    id: "plan_developer",
    key: "developer",
    name: "Developer",
    rank: 2,
    description: "Full module depth, the API and CLI, GitHub sync and 90-day history.",
    trialDays: 14,
    graceDays: 7,
    renewalReminderDays: 7,
    publiclyAvailable: true,
    prepaidOnly: true,
    active: true,
    prices: [
      { id: "price_developer_monthly_usd", period: "monthly", amount: usd(900), featured: true },
      { id: "price_developer_yearly_usd", period: "yearly", amount: usd(9000) },
      { id: "price_developer_monthly_eur", period: "monthly", amount: eur(900) },
      { id: "price_developer_yearly_eur", period: "yearly", amount: eur(9000) },
      // XOF is quoted at the euro peg (655.957), not converted at a made-up rate:
      // 9 USD is about 5 900 CFA, so the three currencies tell the same story.
      { id: "price_developer_monthly_xof", period: "monthly", amount: xof(5900) },
      { id: "price_developer_monthly_xaf", period: "monthly", amount: xaf(5900) },
      { id: "price_developer_yearly_xaf", period: "yearly", amount: xaf(59000) },
      { id: "price_developer_monthly_gbp", period: "monthly", amount: gbp(800) },
      { id: "price_developer_yearly_gbp", period: "yearly", amount: gbp(8000) },
      { id: "price_developer_yearly_xof", period: "yearly", amount: xof(59000) },
    ],
    entitlements: {
      workspace_limit: 1,
      project_limit: 10,
      monthly_test_runs: 300,
      monthly_ai_audits: 50,
      world_profiles: UNLIMITED,
      flow_scenarios: 25,
      exit_datasets: 6,
      report_retention_days: 90,
      team_members: 1,
      api_access: true,
      cli_access: true,
      github_integration: true,
      advanced_reports: true,
      client_sharing: false,
      priority_support: false,
    },
    // Every audit family is on every paid plan, OFFENSE included. A plan that sold
    // five families while the engine ran six would advertise less than it delivers.
    modules: FREE_MODULES,
  },
  {
    id: "plan_team",
    key: "team",
    name: "Team",
    rank: 3,
    description: "Shared workspaces, client-ready reports and ten seats.",
    trialDays: 14,
    graceDays: 14,
    renewalReminderDays: 14,
    publiclyAvailable: true,
    prepaidOnly: true,
    active: true,
    prices: [
      { id: "price_team_monthly_usd", period: "monthly", amount: usd(2900), featured: true },
      { id: "price_team_yearly_usd", period: "yearly", amount: usd(29000) },
      { id: "price_team_monthly_eur", period: "monthly", amount: eur(2900) },
      { id: "price_team_yearly_eur", period: "yearly", amount: eur(29000) },
      { id: "price_team_monthly_xof", period: "monthly", amount: xof(19000) },
      { id: "price_team_monthly_xaf", period: "monthly", amount: xaf(19000) },
      { id: "price_team_yearly_xaf", period: "yearly", amount: xaf(190000) },
      { id: "price_team_monthly_gbp", period: "monthly", amount: gbp(2500) },
      { id: "price_team_yearly_gbp", period: "yearly", amount: gbp(25000) },
      { id: "price_team_yearly_xof", period: "yearly", amount: xof(190000) },
    ],
    entitlements: {
      workspace_limit: 3,
      project_limit: 30,
      monthly_test_runs: 2000,
      monthly_ai_audits: 200,
      world_profiles: UNLIMITED,
      flow_scenarios: 100,
      exit_datasets: 25,
      report_retention_days: 365,
      team_members: 10,
      api_access: true,
      cli_access: true,
      github_integration: true,
      advanced_reports: true,
      client_sharing: true,
      priority_support: false,
    },
    modules: FREE_MODULES,
  },
  {
    id: "plan_agency",
    key: "agency",
    name: "Agency",
    rank: 4,
    description: "Ten client workspaces, unlimited projects and fifty seats.",
    trialDays: 14,
    graceDays: 14,
    renewalReminderDays: 14,
    publiclyAvailable: true,
    prepaidOnly: true,
    active: true,
    prices: [
      { id: "price_agency_monthly_usd", period: "monthly", amount: usd(9900), featured: true },
      { id: "price_agency_yearly_usd", period: "yearly", amount: usd(99000) },
      { id: "price_agency_monthly_eur", period: "monthly", amount: eur(9900) },
      { id: "price_agency_yearly_eur", period: "yearly", amount: eur(99000) },
      { id: "price_agency_monthly_xof", period: "monthly", amount: xof(65000) },
      { id: "price_agency_monthly_xaf", period: "monthly", amount: xaf(65000) },
      { id: "price_agency_yearly_xaf", period: "yearly", amount: xaf(650000) },
      { id: "price_agency_monthly_gbp", period: "monthly", amount: gbp(8500) },
      { id: "price_agency_yearly_gbp", period: "yearly", amount: gbp(85000) },
      { id: "price_agency_yearly_xof", period: "yearly", amount: xof(650000) },
    ],
    entitlements: {
      workspace_limit: 10,
      project_limit: UNLIMITED,
      monthly_test_runs: 8000,
      // Not unlimited: an audit is model calls, and an unmetered plan is one an
      // operator cannot forecast. 800 a month is more than daily audits need.
      monthly_ai_audits: 800,
      world_profiles: UNLIMITED,
      flow_scenarios: UNLIMITED,
      exit_datasets: UNLIMITED,
      report_retention_days: 730,
      team_members: 50,
      api_access: true,
      cli_access: true,
      github_integration: true,
      advanced_reports: true,
      client_sharing: true,
      priority_support: true,
    },
    modules: FREE_MODULES,
  },
  {
    id: "plan_enterprise",
    key: "enterprise",
    name: "Enterprise",
    rank: 5,
    // Not listed on the marketing page or in the plan picker: quoted by the operator.
    description: "Unlimited workspaces and seats, 25 000 runs and a named contact.",
    trialDays: 14,
    graceDays: 14,
    renewalReminderDays: 30,
    publiclyAvailable: false,
    prepaidOnly: true,
    active: true,
    prices: [
      { id: "price_enterprise_monthly_usd", period: "monthly", amount: usd(29900), featured: true },
      { id: "price_enterprise_yearly_usd", period: "yearly", amount: usd(299000) },
      { id: "price_enterprise_monthly_eur", period: "monthly", amount: eur(29900) },
      { id: "price_enterprise_yearly_eur", period: "yearly", amount: eur(299000) },
      { id: "price_enterprise_monthly_xof", period: "monthly", amount: xof(196000) },
      { id: "price_enterprise_monthly_xaf", period: "monthly", amount: xaf(196000) },
      { id: "price_enterprise_yearly_xaf", period: "yearly", amount: xaf(1960000) },
      { id: "price_enterprise_monthly_gbp", period: "monthly", amount: gbp(25500) },
      { id: "price_enterprise_yearly_gbp", period: "yearly", amount: gbp(255000) },
      { id: "price_enterprise_yearly_xof", period: "yearly", amount: xof(1960000) },
    ],
    entitlements: {
      workspace_limit: UNLIMITED,
      project_limit: UNLIMITED,
      monthly_test_runs: 25000,
      monthly_ai_audits: 2500,
      world_profiles: UNLIMITED,
      flow_scenarios: UNLIMITED,
      exit_datasets: UNLIMITED,
      report_retention_days: 1095,
      team_members: UNLIMITED,
      api_access: true,
      cli_access: true,
      github_integration: true,
      advanced_reports: true,
      client_sharing: true,
      priority_support: true,
    },
    modules: FREE_MODULES,
  },
];

/**
 * Seeds are parsed through the contract: an incomplete or mistyped plan definition
 * fails at import time instead of surfacing as a wrong price in production.
 */
export const PLANS: Plan[] = planSchema.array().parse(PLAN_SEEDS);

export function plansForDisplay(): Plan[] {
  return [...PLANS].sort((a, b) => a.rank - b.rank);
}

export function findPlan(key: string): Plan | undefined {
  if (key === FREE_PLAN.key) return FREE_PLAN;
  const canonical = canonicalPlanKey(key);
  return PLANS.find((p) => p.key === canonical);
}

/** Currencies an operator can offer today, in display order. */
export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "XOF", "XAF"] as const;

export const DEFAULT_DISPLAY_CURRENCY = "USD";

/**
 * Yearly saving, derived from the stored prices rather than asserted in copy:
 * if an operator changes the yearly amount, the badge changes with it.
 */
export function yearlySavingPercent(plan: Plan, currency: string): number | undefined {
  const monthly = plan.prices.find((p) => p.period === "monthly" && p.amount.currency === currency);
  const yearly = plan.prices.find((p) => p.period === "yearly" && p.amount.currency === currency);
  if (!monthly || !yearly) return undefined;
  const twelve = BigInt(monthly.amount.minor) * 12n;
  if (twelve === 0n) return undefined;
  const saved = twelve - BigInt(yearly.amount.minor);
  return Math.round(Number((saved * 10000n) / twelve) / 100);
}

/**
 * Price lookup. The client never sends an amount: it names a plan, a period and a
 * currency, and this function is the only place the number comes from.
 */
export interface PlanPrice {
  id: string;
  period: "monthly" | "yearly";
  currency: string;
  minor: bigint;
}

export function findPrice(
  planKey: string,
  currency: string,
  period: "monthly" | "yearly"
): PlanPrice | undefined {
  const plan = findPlan(planKey);
  if (!plan) return undefined;
  const price = plan.prices.find((p) => p.period === period && p.amount.currency === currency);
  if (!price) return undefined;
  return { id: price.id, period, currency, minor: BigInt(price.amount.minor) };
}

export function pricesFor(planKey: string): PlanPrice[] {
  const plan = findPlan(planKey);
  if (!plan) return [];
  return plan.prices.map((p) => ({
    id: p.id,
    period: p.period,
    currency: p.amount.currency,
    minor: BigInt(p.amount.minor),
  }));
}

/** Currencies a given plan can actually be charged in. */
export function chargeableCurrencies(planKey: string): string[] {
  return [...new Set(pricesFor(planKey).map((p) => p.currency))];
}

/**
 * Entitlement inheritance: a plan restates only what it changes. Resolving the map is
 * a pure function of the plan catalogue, so the CLI, the API and the web app compute
 * the identical answer without a shared cache.
 */
export function entitlementsFor(planKey: string): Record<EntitlementKey, number | boolean> {
  const plan = findPlan(planKey);
  const baseline: Record<EntitlementKey, number | boolean> = { ...FREE_ENTITLEMENTS };
  if (!plan) return baseline;
  for (const [key, value] of Object.entries(plan.entitlements)) {
    baseline[key as EntitlementKey] = value as number | boolean;
  }
  return baseline;
}

export function planRank(planKey: string): number {
  return findPlan(planKey)?.rank ?? 0;
}
