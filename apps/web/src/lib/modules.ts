/**
 * The modules, in the words a customer uses.
 *
 * One source for the public site and the workspace: a module that asks one question on the
 * home page and another in the app is two products.
 *
 * `body` says what a scan really does: it reads the page, then a browser visits it. `deeper`
 * says what still needs more, and where that runs. The two are kept apart on purpose:
 * announcing a round-trip import on a screen that only visits a page would be a lie with good
 * intentions. A gesture named here exists in `packages/core/src/visit.ts`.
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
  /** What a scan reads and tries. Also the text of the home page. */
  body: Copy;
  /** What a scan cannot show, and what does it instead. */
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
      fr: "Langue annoncée, versions traduites, dates ambiguës, format des prix. Le visiteur écrit un nom en trois écritures et retourne la page de droite à gauche.",
      en: "Declared language, translated versions, ambiguous dates, price format. The visitor types a name in three scripts and mirrors the page for right-to-left reading.",
    },
    deeper: {
      fr: "Les téléphones et adresses de plusieurs pays se testent avec la CLI. Le scan essaie un seul nom, sans l'envoyer.",
      en: "Phone numbers and addresses from several countries are tested with the CLI. The scan tries one name, without sending it.",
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
      fr: "Le visiteur suit vos boutons d'achat, revient en arrière, ouvre le menu du téléphone et laisse un champ obligatoire vide. Rien n'est envoyé, rien n'est payé.",
      en: "The visitor follows your purchase buttons, goes back, opens the phone menu and leaves a mandatory field empty. Nothing is sent, nothing is paid.",
    },
    deeper: {
      fr: "Le scan s'arrête avant tout envoi. Pour rejouer un parcours clic par clic, enregistrez‑le dans l'éditeur de parcours.",
      en: "The scan stops before anything is sent. To replay a journey click by click, record it in the journey editor.",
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
      fr: "Export proposé, données structurées, version imprimable. Le visiteur copie le texte et suit le lien d'export ou de contact, pour voir s'il mène quelque part.",
      en: "An export on offer, structured data, a printable version. The visitor copies the text and follows the export or contact link, to see whether it leads somewhere.",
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
      fr: "Chiffrement, en-têtes de protection, cookies, clés oubliées dans la page, requêtes parties sans chiffrement. Une lecture passive, sans intrusion.",
      en: "Encryption, protection headers, cookies, keys left in the page, requests sent without encryption. A passive reading, with no intrusion.",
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
      fr: "Titres, textes d'images, étiquettes de formulaires. Le visiteur avance au clavier, mesure le contraste, agrandit la page à 200 % et recommence sur un téléphone.",
      en: "Headings, image text, form labels. The visitor moves with the keyboard, measures contrast, enlarges the page to 200% and starts again on a phone.",
    },
    deeper: {
      fr: "Un texte posé sur une photo n'est pas jugé. L'écoute avec un vrai lecteur d'écran reste à faire par une personne.",
      en: "Text over a photograph is not judged. Listening with a real screen reader still takes a person.",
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
