import type { PaymentState } from "@proofcore/contracts";

/**
 * What "recommend a plan" means, as one rule.
 *
 * The onboarding journey picks a plan from the answers the person just gave, and then
 * starts a checkout. Both steps need the same answer to two questions — "which plan is
 * the smallest one that covers this need?" and "may I reuse a payment attempt that is
 * still open?" — and two copies of that reasoning would drift. This module is the only
 * place it lives; the API enforces it, the web page reads it to say what will happen.
 *
 * Nothing here prices anything: the amount stays in `plans.ts` and the server.
 */

/** Plan keys in commercial order. The *smallest* plan that fits wins. */
export const PURCHASE_LADDER = ["starter", "developer", "team", "agency"] as const;
export type PurchasePlanKey = (typeof PURCHASE_LADDER)[number];

/**
 * The needs a workspace can state.
 *
 * They are needs, not features: `team` means "more than one person works here", which
 * is what `team_members` measures; `client_share` means a report leaves the workspace.
 * Each one maps to the entitlement that actually blocks it — an onboarding answer that
 * would recommend a plan it cannot justify is how pricing turns into decoration.
 */
export const PURCHASE_NEEDS = ["team", "clients", "volume", "history", "api"] as const;
export type PurchaseNeed = (typeof PURCHASE_NEEDS)[number];

export interface PurchaseProfile {
  /** Project type the person picked (`site`, `shop`, `saas`, `api`, `local`). */
  projectType?: string | null;
  /** Experience level (`beginner`, `intermediate`, `expert`). */
  level?: string | null;
  /** Where the first measurement starts (`app`, `cli`, `ci`). */
  route?: string | null;
  /** Who reads the first report (`me`, `client`, `team`). */
  audience?: string | null;
  /** Declared needs. Unknown strings are ignored rather than guessed at. */
  needs?: readonly string[] | null;
}

export interface PurchaseRecommendation {
  planKey: PurchasePlanKey;
  /** The needs that decided it. Empty means "the free baseline's successor". */
  reasons: PurchaseNeed[];
  /** How many other people must be able to join: drives `team_members`. */
  seats: number;
}

function needSet(profile: PurchaseProfile): Set<PurchaseNeed> {
  const declared = new Set<string>(profile.needs ?? []);
  const needs = new Set<PurchaseNeed>();
  for (const need of PURCHASE_NEEDS) if (declared.has(need)) needs.add(need);

  // The answers already given carry the same information, so a person who picked
  // "for a client" or "for my team" does not have to say it twice.
  if (profile.audience === "team") needs.add("team");
  if (profile.audience === "client") {
    needs.add("clients");
    // A report handed to a client is a report that leaves the workspace.
    needs.add("team");
  }
  // Someone who announced they will run this from the terminal expects the API too:
  // the CLI and the key-authenticated API are the same door.
  if (profile.route === "ci") needs.add("api");
  if (profile.projectType === "api" || profile.projectType === "local") needs.add("api");
  return needs;
}

/**
 * The smallest plan whose entitlements cover the declared needs.
 *
 * The ladder, and nothing between: a need only a higher plan satisfies moves the answer
 * up, it does not invent an intermediate tier. A bigger audience adds seats, which is the
 * entitlement (`team_members`) the plans actually differ on: Developer 1, Team 10,
 * Agency 50.
 */
export function recommendPlan(profile: PurchaseProfile): PurchaseRecommendation {
  const needs = needSet(profile);
  const seats =
    profile.route === "ci"
      ? 3 // a CI job and the person who owns it
      : needs.has("clients")
        ? 5
        : needs.has("team")
          ? 3
          : 1;
  const reasons: PurchaseNeed[] = [];
  for (const need of PURCHASE_NEEDS) if (needs.has(need)) reasons.push(need);

  // Starter is the first paid tier: one person, one project, the six modules. The API,
  // GitHub and the longer history start at Developer; a team or a client report starts
  // at Team; more than ten seats needs Agency.
  const planKey: PurchasePlanKey =
    needs.has("clients") || (needs.has("team") && seats > 1)
      ? seats > 10
        ? "agency"
        : "team"
      : needs.has("api") || needs.has("volume") || needs.has("history")
        ? "developer"
        : "starter";

  return { planKey, reasons, seats };
}

/**
 * Payment states where a provider session can simply be reused.
 *
 * `startCheckout` is idempotent **per billing period**: the same workspace asking for the
 * same plan in the same month gets the open attempt back (monthly) or the last one
 * created (yearly, keyed by year — see `enforcePaymentTransition`). That is correct for a
 * retry, and wrong for a cancelled or expired session: reusing it would send the customer
 * back to a dead page and the payment could never succeed within this period.
 *
 * So a cancelled or expired attempt is moved back to `CREATED` before its provider session
 * is replaced — a transition `PAYMENT_TRANSITIONS` already allows (CANCELLED → CREATED and
 * EXPIRED → CREATED are both legal). A `FAILED` attempt is *not* released: the provider may
 * still settle it, and reopening it would let a declined payment be replayed as a fresh one.
 */
export const REUSABLE_PAYMENT_STATES: readonly PaymentState[] = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "FAILED",
];

/** States that must be released (`CREATED`) before a new provider session is created. */
export const RELEASABLE_PAYMENT_STATES: readonly PaymentState[] = ["CANCELLED", "EXPIRED"];

export type ReuseDecision =
  | { action: "reuse" }
  | { action: "release"; from: PaymentState; to: "CREATED" }
  | { action: "create" };

/**
 * Decide, for one checkout request, whether the intent already stored for this period is
 * reusable exactly as it is, must be released first, or gets replaced outright.
 *
 * `createdInThisCall` answers "was this intent row written by the call we are inside?".
 * It matters for the very first request: the row is persisted as `CREATED` before the
 * provider is called, so returning on that state alone would hand back an intent with no
 * provider session at all — a checkout URL that does not exist.
 */
export function reuseDecision(input: {
  state: PaymentState;
  hasProviderReference: boolean;
  createdInThisCall: boolean;
}): ReuseDecision {
  if (input.createdInThisCall) return { action: "create" };
  if (!input.hasProviderReference) return { action: "create" };
  if (RELEASABLE_PAYMENT_STATES.includes(input.state)) {
    return { action: "release", from: input.state, to: "CREATED" };
  }
  if (REUSABLE_PAYMENT_STATES.includes(input.state)) return { action: "reuse" };
  return { action: "create" };
}
