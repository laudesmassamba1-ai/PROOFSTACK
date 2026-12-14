import type { AnalysisProfile } from "./capabilities.js";
import { profileById } from "./capabilities.js";

/**
 * Onboarding, and the Simple/Studio split.
 *
 * The two experiences are not two products: they read the same analyses, the same
 * findings and the same remediations. What changes is how much the person is asked to
 * decide. Simple asks a goal and runs the profile that answers it; Studio lets someone
 * choose modules and read the raw evidence. The choice is stored with the workspace so a
 * teammate opening the same project sees the same starting point.
 */

export const EXPERIENCE_MODES = ["simple", "studio"] as const;
export type ExperienceMode = (typeof EXPERIENCE_MODES)[number];

export const PROJECT_TYPES = ["site", "shop", "saas", "api", "local"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const ONBOARDING_GOALS = [
  "conversion",
  "indexing",
  "security",
  "discovery",
  "quality",
] as const;
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number];

export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "expert"] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

/**
 * The protocol's own answers.
 *
 * They do not replace the four engine answers: a risk is turned into the goal the
 * profile planner already understands, and a role into the level of detail. The
 * mapping is fixed here, not in the browser, so two clients cannot send contradictory
 * pairs (risk "money" with goal "security").
 */
export const TEAM_SCALES = ["solo", "team", "clients"] as const;
export type TeamScale = (typeof TEAM_SCALES)[number];

export const ONBOARDING_ROLES = ["founder", "developer", "quality", "client"] as const;
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number];

export const ONBOARDING_RISKS = ["money", "data", "agent", "downtime"] as const;
export type OnboardingRisk = (typeof ONBOARDING_RISKS)[number];

export const ONBOARDING_DEADLINES = ["now", "month", "none"] as const;
export type OnboardingDeadline = (typeof ONBOARDING_DEADLINES)[number];

export const TEAM_SCALE_LABELS: Record<
  TeamScale,
  { name: { fr: string; en: string }; hint: { fr: string; en: string } }
> = {
  solo: {
    name: { fr: "Moi seul", en: "Just me" },
    hint: {
      fr: "Un projet, une personne aux commandes.",
      en: "One project, one person in charge.",
    },
  },
  team: {
    name: { fr: "Une équipe", en: "A team" },
    hint: {
      fr: "Plusieurs personnes livrent et valident.",
      en: "Several people ship and review.",
    },
  },
  clients: {
    name: { fr: "Des clients", en: "Client sites" },
    hint: {
      fr: "Je gère les sites ou les produits d'autres personnes.",
      en: "I manage other people's sites or products.",
    },
  },
};

export const ONBOARDING_ROLE_LABELS: Record<
  OnboardingRole,
  { name: { fr: string; en: string }; hint: { fr: string; en: string } }
> = {
  founder: {
    name: { fr: "Je porte le projet", en: "I own the project" },
    hint: {
      fr: "La décision et le risque s'arrêtent à moi.",
      en: "The decision and the risk stop with me.",
    },
  },
  developer: {
    name: { fr: "Je développe", en: "I build it" },
    hint: { fr: "Je livre le code et je corrige.", en: "I ship the code and fix it." },
  },
  quality: {
    name: { fr: "Je valide", en: "I review quality" },
    hint: {
      fr: "Je décide si une version peut partir.",
      en: "I decide whether a release can ship.",
    },
  },
  client: {
    name: { fr: "Je gère des clients", en: "I manage client work" },
    hint: {
      fr: "Je dois rendre des comptes sur des sites que je ne possède pas.",
      en: "I am accountable for sites I do not own.",
    },
  },
};

export const ONBOARDING_RISK_LABELS: Record<
  OnboardingRisk,
  { name: { fr: string; en: string }; hint: { fr: string; en: string } }
> = {
  money: {
    name: { fr: "L'argent", en: "Money" },
    hint: {
      fr: "Un paiement peut être doublé, perdu ou bloqué.",
      en: "A payment can be doubled, lost or blocked.",
    },
  },
  data: {
    name: { fr: "Les données", en: "Data" },
    hint: {
      fr: "Une page peut exposer les données d'un autre.",
      en: "One page can expose someone else's data.",
    },
  },
  agent: {
    name: { fr: "L'agent", en: "The agent" },
    hint: {
      fr: "Un agent peut agir hors de son périmètre.",
      en: "An agent can act outside its remit.",
    },
  },
  downtime: {
    name: { fr: "La disponibilité", en: "Uptime" },
    hint: {
      fr: "L'application peut tomber ou bloquer un parcours.",
      en: "The app can go down or block a journey.",
    },
  },
};

export const ONBOARDING_DEADLINE_LABELS: Record<
  OnboardingDeadline,
  { name: { fr: string; en: string } }
> = {
  now: { name: { fr: "Cette semaine", en: "This week" } },
  month: { name: { fr: "Ce mois-ci", en: "This month" } },
  none: { name: { fr: "Pas de date", en: "No date" } },
};

/** Which goal the risk screen asks for, without asking the same thing twice. */
const RISK_GOAL: Record<OnboardingRisk, OnboardingGoal> = {
  money: "conversion",
  data: "security",
  agent: "security",
  downtime: "discovery",
};

export function goalForRisk(risk: OnboardingRisk): OnboardingGoal {
  return RISK_GOAL[risk];
}

/** The level only changes how much detail is shown; it never changes the checks. */
const ROLE_LEVEL: Record<OnboardingRole, ExperienceLevel> = {
  founder: "beginner",
  developer: "expert",
  quality: "expert",
  client: "intermediate",
};

export function levelForRole(role: OnboardingRole): ExperienceLevel {
  return ROLE_LEVEL[role];
}

/**
 * Seats a profile needs beyond the owner.
 *
 * Starter is a solo plan (0 extra seat). Developer carries one. Team carries ten, so a
 * team of two must not be pointed at Developer where the second person has no seat. An
 * agency profile starts past Team's ten seats, which is exactly where Agency begins.
 */
const TEAM_SCALE_SEATS: Record<TeamScale, number> = {
  solo: 0,
  team: 2,
  clients: 11,
};

export function requiredSeats(input: {
  teamScale: TeamScale | null;
  role: OnboardingRole | null;
}): number {
  const fromScale = input.teamScale ? TEAM_SCALE_SEATS[input.teamScale] : 0;
  const fromRole = input.role === "client" ? TEAM_SCALE_SEATS.clients : 0;
  return Math.max(fromScale, fromRole);
}

export const PROJECT_TYPE_LABELS: Record<
  ProjectType,
  { fr: string; en: string; hint: { fr: string; en: string } }
> = {
  site: {
    fr: "Site vitrine ou institutionnel",
    en: "Marketing or institutional site",
    hint: {
      fr: "Des pages publiques à lire, indexer et protéger.",
      en: "Public pages to read, index and protect.",
    },
  },
  shop: {
    fr: "Boutique en ligne",
    en: "Online shop",
    hint: {
      fr: "Un parcours d'achat qui doit aboutir.",
      en: "A purchase journey that must succeed.",
    },
  },
  saas: {
    fr: "Application SaaS",
    en: "SaaS application",
    hint: {
      fr: "Des écrans derrière une connexion, des parcours à valider.",
      en: "Screens behind a login, journeys to validate.",
    },
  },
  api: {
    fr: "API",
    en: "API",
    hint: {
      fr: "Pas de page à scanner : des contrats et des réponses à contrôler.",
      en: "No page to scan: contracts and responses to check.",
    },
  },
  local: {
    fr: "Projet local",
    en: "Local project",
    hint: {
      fr: "Du code et des fichiers sur ta machine, pas un site public.",
      en: "Code and files on your machine, not a public site.",
    },
  },
};

export const EXPERIENCE_LEVEL_LABELS: Record<ExperienceLevel, { fr: string; en: string }> = {
  beginner: { fr: "Je débute", en: "I'm starting out" },
  intermediate: { fr: "Je connais les bases", en: "I know the basics" },
  expert: { fr: "Expert", en: "Expert" },
};

export const ONBOARDING_GOAL_LABELS: Record<
  OnboardingGoal,
  { fr: string; en: string; question: { fr: string; en: string } }
> = {
  conversion: {
    fr: "Faire aboutir une vente",
    en: "Complete a sale",
    question: {
      fr: "Un client peut-il aller jusqu'au paiement sans être bloqué ?",
      en: "Can a customer reach payment without getting stuck?",
    },
  },
  indexing: {
    fr: "Être trouvé",
    en: "Be found",
    question: {
      fr: "Les moteurs lisent-ils les bonnes pages, avec les bons titres ?",
      en: "Do search engines read the right pages with the right titles?",
    },
  },
  security: {
    fr: "Être protégé",
    en: "Be protected",
    question: {
      fr: "Les protections de base sont-elles en place sur tout le site ?",
      en: "Are the basic protections in place across the site?",
    },
  },
  discovery: {
    fr: "Faire le tour",
    en: "See the whole picture",
    question: {
      fr: "Que mesure-t-on, et qu'est-ce qui reste non mesuré ?",
      en: "What gets measured, and what stays unmeasured?",
    },
  },
  quality: {
    fr: "Vérifier la qualité",
    en: "Check quality",
    question: {
      fr: "La page est-elle lisible, accessible et propre ?",
      en: "Is the page readable, accessible and clean?",
    },
  },
};

/** Which profile answers each goal, when the project type can carry it. */
const GOAL_PROFILE: Record<OnboardingGoal, string> = {
  conversion: "conversion",
  indexing: "seo",
  security: "security",
  discovery: "full",
  quality: "quick",
};

export interface OnboardingState {
  experience: ExperienceMode;
  projectType: ProjectType | null;
  goal: OnboardingGoal | null;
  level: ExperienceLevel | null;
  target: string | null;
  teamScale: TeamScale | null;
  role: OnboardingRole | null;
  risk: OnboardingRisk | null;
  deadline: OnboardingDeadline | null;
  completed: boolean;
  completedAt: string | null;
}

export const EMPTY_ONBOARDING: OnboardingState = {
  experience: "simple",
  projectType: null,
  goal: null,
  level: null,
  target: null,
  teamScale: null,
  role: null,
  risk: null,
  deadline: null,
  completed: false,
  completedAt: null,
};

export interface OnboardingProfileRecommendation {
  /** The profile to run, or null when this target type has none. */
  profile: AnalysisProfile | null;
  modules: string[];
  reason: { fr: string; en: string };
}

/**
 * Choose the profile from the goal, and refuse honestly when the target type cannot
 * carry a site analysis: an API project has no page to scan, so it gets no fake answer.
 */
export function recommendProfile(input: {
  projectType: ProjectType;
  goal: OnboardingGoal;
}): OnboardingProfileRecommendation {
  if (input.projectType === "api" || input.projectType === "local") {
    return {
      profile: null,
      modules: [],
      reason: {
        fr: "Un projet d'API ou d'environnement local n'a pas de page à analyser : choisis une analyse de projet.",
        en: "An API or local-environment project has no page to analyse: choose a project analysis.",
      },
    };
  }
  const profile = profileById(GOAL_PROFILE[input.goal]) ?? null;
  if (!profile) {
    return {
      profile: null,
      modules: [],
      reason: { fr: "Aucun profil ne répond à cet objectif.", en: "No profile answers this goal." },
    };
  }
  return {
    profile,
    modules: profile.modules,
    reason:
      input.projectType === "shop" && input.goal === "conversion"
        ? {
            fr: "Une boutique avec un objectif de vente commence par le parcours d'achat.",
            en: "A shop with a sales goal starts with the purchase journey.",
          }
        : {
            fr: `Le profil ${profile.id} répond à cet objectif.`,
            en: `The ${profile.id} profile answers this goal.`,
          },
  };
}

/** What the onboarding still needs before it can be called complete. */
export const ONBOARDING_REQUIRED_FIELDS = ["projectType", "goal", "level", "target"] as const;

export function onboardingProgress(state: OnboardingState): {
  filled: number;
  total: number;
  next: string | null;
  complete: boolean;
} {
  const filled = ONBOARDING_REQUIRED_FIELDS.filter((field) => {
    const value = state[field];
    return typeof value === "string" && value.length > 0;
  }).length;
  const next = ONBOARDING_REQUIRED_FIELDS.find((field) => {
    const value = state[field];
    return !(typeof value === "string" && value.length > 0);
  });
  return {
    filled,
    total: ONBOARDING_REQUIRED_FIELDS.length,
    next: next ?? null,
    complete: filled === ONBOARDING_REQUIRED_FIELDS.length,
  };
}

/**
 * The steps each experience shows.
 *
 * Simple has three: what to check, run it, read the result. Studio adds project
 * configuration, module choice and the evidence trail. Both end on the same findings.
 */
export const ONBOARDING_STEPS: Record<ExperienceMode, readonly string[]> = {
  simple: ["choose_goal", "run_profile", "read_findings"],
  studio: [
    "choose_goal",
    "configure_project",
    "choose_modules",
    "run_profile",
    "read_findings",
    "open_evidence",
  ],
};
