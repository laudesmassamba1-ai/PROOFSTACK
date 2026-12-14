/**
 * The five modules the product leads with, and the question each one answers.
 *
 * One source for the public site and the workspace: a module that asks one question on the
 * home page and another in the app is two products. OFFENSE is not listed here on purpose:
 * it runs only on a target whose control is proven, and it has its own page.
 */
export const LEAD_MODULES = ["world", "flow", "exit", "fail", "clean"] as const;
export type LeadModule = (typeof LEAD_MODULES)[number];

type Copy = { fr: string; en: string };

export const MODULE_COPY: Record<LeadModule, { question: Copy; body: Copy }> = {
  world: {
    question: {
      fr: "Fonctionne‑t‑il pour tout le monde ?",
      en: "Does it work for everyone?",
    },
    body: {
      fr: "Noms accentués, numéros de Cotonou, prix en francs CFA, dates, écriture de droite à gauche. Ce qui passe chez vous casse souvent ailleurs.",
      en: "Accented names, phone numbers from Cotonou, prices in CFA francs, dates, right-to-left text. What works for you often breaks elsewhere.",
    },
  },
  flow: {
    question: {
      fr: "Un client peut‑il payer jusqu'au bout ?",
      en: "Can a customer pay all the way through?",
    },
    body: {
      fr: "L'entrée du parcours, les moyens de paiement, le remboursement, la notification qui confirme la commande.",
      en: "The way in, the payment methods, the refund path, the notification that confirms the order.",
    },
  },
  exit: {
    question: {
      fr: "Peut‑on récupérer ses données intactes ?",
      en: "Can people take their data out intact?",
    },
    body: {
      fr: "Un export qui perd une colonne ou un accent n'est pas un export. Le module compare ce qui entre et ce qui ressort.",
      en: "An export that loses a column or an accent is not an export. The module compares what goes in with what comes out.",
    },
  },
  fail: {
    question: {
      fr: "Que voit un attaquant en premier ?",
      en: "What does an attacker see first?",
    },
    body: {
      fr: "Les en-têtes de protection, les cookies, les secrets oubliés dans la page. Une lecture passive, sans intrusion.",
      en: "Protection headers, cookies, secrets left in the page. A passive reading, with no intrusion.",
    },
  },
  clean: {
    question: {
      fr: "La page est‑elle propre et accessible ?",
      en: "Is the page clean and accessible?",
    },
    body: {
      fr: "Titres, langue, textes d'images, étiquettes de formulaires, poids. Ce qu'un lecteur d'écran et un moteur de recherche lisent vraiment.",
      en: "Headings, language, image text, form labels, weight. What a screen reader and a search engine actually read.",
    },
  },
};
