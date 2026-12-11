/**
 * Turning a refused action into an offer.
 *
 * The API already refuses with the numbers, and — when one exists — the cheapest plan
 * that would lift the limit (`requiredPlanKey`). What it cannot do is say it in the
 * reader's language, or point at a checkout. That is this module's whole job: read the
 * refusal, decide whether it is a paywall at all, and produce the sentence.
 *
 * It is pure on purpose. A component can be wrong about layout; this must not be wrong
 * about whether a person is being asked to pay. Every branch here is unit-tested.
 *
 * Two things it deliberately refuses to do:
 *
 *   - **Sell nothing.** A gate that fires with `limit: -1` (unlimited) is a bug
 *     upstream. Asking for money there would charge for a limit that does not exist,
 *     so the offer is dropped rather than rendered.
 *   - **Invent a figure.** `used`, `limit` and `remaining` come from the server's
 *     `details`. When the server did not send them, the copy says the limit is reached
 *     without pretending to know by how much.
 */

/** The codes the API uses when a plan, not a defect, is what stands in the way. */
const OFFER_CODES = {
  quota_exhausted: {
    subject: { fr: "Le quota de cette action", en: "This action's quota" },
    locked: false,
  },
  project_limit_reached: {
    subject: { fr: "Le nombre de projets", en: "Projects" },
    locked: false,
  },
  workspace_limit_reached: {
    subject: { fr: "Le nombre d'espaces", en: "Workspaces" },
    locked: false,
  },
  free_analysis_used: {
    subject: { fr: "Les analyses gratuites", en: "Free analyses" },
    locked: false,
  },
  ai_audit_quota_exhausted: {
    subject: { fr: "Les audits IA", en: "AI audits" },
    locked: false,
  },
  plan_required: {
    subject: { fr: "L'analyse complète", en: "The full analysis" },
    locked: true,
  },
} as const;

export type PaywallCode = keyof typeof OFFER_CODES;

export interface PaywallOffer {
  code: string;
  /** The thing that ran out, or the capability that is locked. */
  subject: { fr: string; en: string };
  used: number | null;
  limit: number | null;
  remaining: number | null;
  /** Cheapest plan the server says would lift this, when it says so. */
  requiredPlanKey: string | null;
  /** A locked capability rather than an exhausted counter. */
  locked: boolean;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Read an error and decide whether it is a paywall.
 *
 * Returns `null` for anything that is not a plan refusal — a network error, a bad
 * password, an expired session. Those must keep their own message: a paywall on a
 * 401 would be both wrong and insulting.
 */
export function paywallOffer(error: unknown): PaywallOffer | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string") return null;
  const entry = OFFER_CODES[code as PaywallCode];
  if (!entry) return null;

  const details = (error as { details?: unknown }).details;
  const bag =
    typeof details === "object" && details !== null ? (details as Record<string, unknown>) : {};

  const limit = numberOrNull(bag.limit);
  // Unlimited is not something to sell. A gate firing with -1 is an upstream bug, and a
  // paywall there would ask for money that buys nothing.
  if (limit === -1) return null;

  const requiredPlanKey =
    typeof bag.requiredPlanKey === "string" && bag.requiredPlanKey.length > 0
      ? bag.requiredPlanKey
      : null;

  return {
    code,
    subject: entry.subject,
    used: numberOrNull(bag.used),
    limit,
    remaining: numberOrNull(bag.remaining),
    requiredPlanKey,
    locked: entry.locked,
  };
}

export interface PaywallCopy {
  title: string;
  body: string;
  /** "3 / 5", or null when the server sent no counters. */
  figures: string | null;
}

/**
 * The sentence, in the reader's language.
 *
 * The plan name is deliberately absent: it comes from the catalogue the component
 * fetches, and naming a plan here would be a second source of truth for the offer.
 */
export function paywallCopy(offer: PaywallOffer, fr: boolean): PaywallCopy {
  const subject = fr ? offer.subject.fr : offer.subject.en;
  const figures =
    offer.used !== null && offer.limit !== null ? `${offer.used} / ${offer.limit}` : null;

  if (offer.locked) {
    return {
      title: fr ? "Cette partie demande un forfait" : "This part needs a plan",
      body: fr
        ? "L'analyse gratuite lit une seule page, sans exploration du site ni connexion. Un forfait ouvre l'analyse complète, les parcours et les rapports."
        : "The free analysis reads a single page, with no site crawl and no sign-in. A plan opens the full analysis, journeys and reports.",
      figures,
    };
  }

  return {
    title: fr ? "Vous avez atteint la limite" : "You've reached the limit",
    body: figures
      ? fr
        ? `${subject} : ${figures} pour la période en cours. Rien n'est supprimé ; la limite se lève avec un forfait.`
        : `${subject}: ${figures} for the current period. Nothing is deleted; a plan lifts the limit.`
      : fr
        ? `${subject} a atteint sa limite pour la période en cours. Rien n'est supprimé ; la limite se lève avec un forfait.`
        : `${subject} has reached its limit for the current period. Nothing is deleted; a plan lifts the limit.`,
    figures,
  };
}
