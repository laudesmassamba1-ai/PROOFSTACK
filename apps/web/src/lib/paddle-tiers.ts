export type TierName = "Starter" | "Developer" | "Team" | "Agency";
export type BillingPeriod = "month" | "year";

export interface Tier {
  planKey: string;
  name: TierName;
  description: { fr: string; en: string };
  features: { fr: readonly string[]; en: readonly string[] };
  priceId: { month: string; year: string };
}

/**
 * The four plans sold through Paddle. Edit this list to change the pricing page:
 * price IDs are the live catalog identifiers, and prices shown to visitors always
 * come from Paddle PricePreview (never from numbers written here). Amounts match the
 * plan table's USD base prices: 5, 9, 29 and 99 per month.
 */
export const TIERS: readonly Tier[] = [
  {
    planKey: "starter",
    name: "Starter",
    description: {
      fr: "Pour suivre vos premiers sites, avec le CLI et l'historique.",
      en: "To follow your first sites, with the CLI and history.",
    },
    features: {
      fr: [
        "Essai gratuit de 14 jours",
        "3 projets",
        "100 tests CLI par mois",
        "15 analyses et audits IA par mois",
        "30 jours d'historique",
        "CLI et rapports complets",
      ],
      en: [
        "14-day free trial",
        "3 projects",
        "100 CLI tests a month",
        "15 AI analyses and audits a month",
        "30 days of history",
        "CLI and full reports",
      ],
    },
    priceId: {
      month: "pri_01mb34wq5cppvdj8f110a23hs7",
      year: "pri_01mb34wqexj9ydbqa99etggfwb",
    },
  },
  {
    planKey: "developer",
    name: "Developer",
    description: {
      fr: "Pour contrôler chaque livraison, avec l'API et GitHub.",
      en: "To check every release, with the API and GitHub.",
    },
    features: {
      fr: [
        "Essai gratuit de 14 jours",
        "10 projets et 1 personne invitée",
        "300 tests CLI par mois",
        "50 analyses et audits IA par mois",
        "90 jours d'historique",
        "API, CLI, GitHub et rapports avancés",
      ],
      en: [
        "14-day free trial",
        "10 projects and 1 invited person",
        "300 CLI tests a month",
        "50 AI analyses and audits a month",
        "90 days of history",
        "API, CLI, GitHub and advanced reports",
      ],
    },
    priceId: {
      month: "pri_01mb34wr24emdhf9c30dw1yxy6",
      year: "pri_01mb34wrjgztk44b3h017gnbhe",
    },
  },
  {
    planKey: "team",
    name: "Team",
    description: {
      fr: "Pour une équipe qui contrôle chaque livraison et corrige ensemble.",
      en: "For a team that checks every release and fixes things together.",
    },
    features: {
      fr: [
        "Essai gratuit de 14 jours",
        "30 projets et 10 personnes",
        "2 000 tests CLI par mois",
        "200 analyses et audits IA par mois",
        "365 jours d'historique",
        "API, CLI, GitHub, partage client et rapports avancés",
      ],
      en: [
        "14-day free trial",
        "30 projects and 10 people",
        "2,000 CLI tests a month",
        "200 AI analyses and audits a month",
        "365 days of history",
        "API, CLI, GitHub, client sharing and advanced reports",
      ],
    },
    priceId: {
      month: "pri_01mb34ws7ya56q0tjscfxfgd04",
      year: "pri_01mb34wsh0hqjvtjtgjrfmf1n8",
    },
  },
  {
    planKey: "agency",
    name: "Agency",
    description: {
      fr: "Pour les sites de plusieurs clients, avec l'assistance prioritaire.",
      en: "For the sites of several clients, with priority support.",
    },
    features: {
      fr: [
        "Essai gratuit de 14 jours",
        "10 espaces clients et 50 personnes",
        "Projets illimités et 8 000 tests CLI par mois",
        "800 analyses et audits IA par mois",
        "730 jours d'historique",
        "API, CLI, GitHub, partage client et assistance prioritaire",
      ],
      en: [
        "14-day free trial",
        "10 client workspaces and 50 people",
        "Unlimited projects and 8,000 CLI tests a month",
        "800 AI analyses and audits a month",
        "730 days of history",
        "API, CLI, GitHub, client sharing and priority support",
      ],
    },
    priceId: {
      month: "pri_01mb34wta2jja35jf0s5mshqrd",
      year: "pri_01mb34wtjvfba0z2hhe8f2r97j",
    },
  },
];
