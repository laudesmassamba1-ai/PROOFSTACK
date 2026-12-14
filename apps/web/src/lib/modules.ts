/**
 * The modules, in the words a customer uses.
 *
 * One source for the public site and the workspace: a module that asks one question on the
 * home page and another in the app is two products.
 *
 * `scan` says what reading a page really checks. `deeper` says what needs more than a page,
 * and where that runs. The two are kept apart on purpose: announcing a round-trip import on
 * a screen that only reads a page would be a lie with good intentions.
 */
export const LEAD_MODULES = ["world", "flow", "exit", "fail", "clean"] as const;
export type LeadModule = (typeof LEAD_MODULES)[number];
/** OFFENSE is never put forward: its probes only run on a site whose control is proven. */
export const ALL_MODULES = [...LEAD_MODULES, "offense"] as const;
export type AnyModule = (typeof ALL_MODULES)[number];

type Copy = { fr: string; en: string };

export interface ModuleInfo {
  name: Copy;
  question: Copy;
  /** What a page scan checks. Also the text of the home page. */
  body: Copy;
  /** What a page cannot show, and what does it instead. */
  deeper: Copy;
  command: string;
}

export const MODULE_COPY: Record<AnyModule, ModuleInfo> = {
  world: {
    name: { fr: "International", en: "International" },
    question: {
      fr: "Votre page parle‑t‑elle à tout le monde ?",
      en: "Does your page speak to everyone?",
    },
    body: {
      fr: "Langue annoncée, encodage des accents, versions traduites, dates ambiguës, format des prix, sens d'écriture. Ce qui gêne en premier un visiteur venu d'ailleurs.",
      en: "Declared language, accent encoding, translated versions, ambiguous dates, price format, writing direction. What first trips a visitor from elsewhere.",
    },
    deeper: {
      fr: "Les noms, téléphones et adresses de plusieurs pays se testent sur vos formulaires, avec la CLI.",
      en: "Names, phone numbers and addresses from several countries are tested on your forms, with the CLI.",
    },
    command: "proofcore world",
  },
  flow: {
    name: { fr: "Achat et parcours", en: "Purchase and journeys" },
    question: {
      fr: "Le chemin vers le paiement est‑il en place ?",
      en: "Is the way to payment in place?",
    },
    body: {
      fr: "L'entrée du parcours et sa réponse, les moyens de paiement annoncés, la protection du formulaire, le chemin de remboursement. Aucun paiement n'est déclenché.",
      en: "The way in and whether it answers, the payment methods shown, the form protection, the refund path. No payment is triggered.",
    },
    deeper: {
      fr: "Pour rejouer un parcours clic par clic, enregistrez‑le dans l'éditeur de parcours.",
      en: "To replay a journey click by click, record it in the journey editor.",
    },
    command: "proofcore flow",
  },
  exit: {
    name: { fr: "Données récupérables", en: "Portable data" },
    question: {
      fr: "Vos utilisateurs peuvent‑ils emporter leurs données ?",
      en: "Can your users take their data with them?",
    },
    body: {
      fr: "Export proposé, données structurées, version imprimable, plan du site. Le scan voit si la porte de sortie existe.",
      en: "An export on offer, structured data, a printable version, a sitemap. The scan sees whether the way out exists.",
    },
    deeper: {
      fr: "Pour savoir si un export revient intact, la CLI le réimporte et compare chaque ligne.",
      en: "To know whether an export comes back intact, the CLI re-imports it and compares every row.",
    },
    command: "proofcore exit",
  },
  fail: {
    name: { fr: "Sécurité", en: "Security" },
    question: {
      fr: "Que voit un attaquant en premier ?",
      en: "What does an attacker see first?",
    },
    body: {
      fr: "Chiffrement, en-têtes de protection, cookies, clés oubliées dans la page. Une lecture passive, sans intrusion.",
      en: "Encryption, protection headers, cookies, keys left in the page. A passive reading, with no intrusion.",
    },
    deeper: {
      fr: "Ce contrôle ne remplace pas un test d'intrusion mené par une personne.",
      en: "This check does not replace a penetration test carried out by a person.",
    },
    command: "proofcore fail <url>",
  },
  clean: {
    name: { fr: "Qualité de la page", en: "Page quality" },
    question: {
      fr: "La page est‑elle propre et accessible ?",
      en: "Is the page clean and accessible?",
    },
    body: {
      fr: "Titres, langue, textes d'images, étiquettes de formulaires, poids. Ce qu'un lecteur d'écran et un moteur de recherche lisent vraiment.",
      en: "Headings, language, image text, form labels, weight. What a screen reader and a search engine actually read.",
    },
    deeper: {
      fr: "Le contraste et la navigation au clavier demandent un navigateur : ce scan ne les juge pas.",
      en: "Contrast and keyboard navigation need a browser: this scan does not judge them.",
    },
    command: "proofcore clean <url>",
  },
  offense: {
    name: { fr: "Surface exposée", en: "Exposed surface" },
    question: {
      fr: "Que laisse échapper votre code public ?",
      en: "What does your public code give away?",
    },
    body: {
      fr: "Adresses d'API, fichiers de configuration et variables visibles dans le code envoyé au navigateur.",
      en: "API addresses, configuration files and variables visible in the code sent to the browser.",
    },
    deeper: {
      fr: "Les sondes actives restent fermées tant que vous n'avez pas prouvé que le site est à vous.",
      en: "Active probes stay closed until you prove the site is yours.",
    },
    command: "proofcore scan <url>",
  },
};

export function isModule(value: unknown): value is AnyModule {
  return typeof value === "string" && (ALL_MODULES as readonly string[]).includes(value);
}

/** `?modules=fail,clean` → the known ones. Empty means every module. */
export function parseModules(value: string | null): AnyModule[] {
  return [...new Set((value ?? "").split(",").filter(isModule))];
}

/** Where a scan is started from anywhere in the app. */
export function scanPath(url: string, modules: readonly AnyModule[] = []): string {
  const query = new URLSearchParams({ target: url });
  if (modules.length > 0) query.set("modules", modules.join(","));
  return `/app/start?${query}`;
}

const PREFERRED = "proofcore.modules";

/** The modules chosen during the welcome, kept in this browser. Empty means all. */
export function preferredModules(): AnyModule[] {
  try {
    return parseModules(window.localStorage.getItem(PREFERRED));
  } catch {
    return [];
  }
}

export function savePreferredModules(modules: readonly AnyModule[]): void {
  try {
    window.localStorage.setItem(PREFERRED, modules.join(","));
  } catch {
    /* private mode: the choice lasts for this visit only */
  }
}
