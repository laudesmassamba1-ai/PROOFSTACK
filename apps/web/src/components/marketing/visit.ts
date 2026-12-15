import type { LeadModule } from "../../lib/modules.js";
import type { Verdict } from "../v2/StatusMark.js";

/**
 * The browser visit, as the public site tells it.
 *
 * Every gesture named here is one `packages/core/src/visit.ts` makes. The sample is a real
 * run of that module on https://proofcore.online/, 14 December 2026, all five modules on,
 * 24,002 ms; the journeys were chosen by the built-in reading of the labels. It is quoted,
 * never recomputed: change it only with a new run.
 */
type Copy = { fr: string; en: string };

export const SAMPLE_VISIT: { label: Copy; detail: Copy; verdict: Verdict }[] = [
  {
    label: { fr: "Ouvre la page comme un visiteur", en: "Opens the page like a visitor" },
    detail: { fr: "réponse HTTP 200", en: "HTTP 200 response" },
    verdict: "pass",
  },
  {
    label: { fr: "Avance au clavier, sans souris", en: "Moves with the keyboard, no mouse" },
    detail: { fr: "12 éléments atteints avec Tab", en: "12 controls reached with Tab" },
    verdict: "pass",
  },
  {
    label: { fr: "Écrit un nom en trois écritures", en: "Types a name in three scripts" },
    detail: { fr: "aucun champ de texte ici", en: "no text field here" },
    verdict: "untested",
  },
  {
    label: { fr: "Sélectionne et copie le texte", en: "Selects and copies the text" },
    detail: { fr: "1 773 caractères sélectionnés", en: "1,773 characters selected" },
    verdict: "pass",
  },
  {
    label: { fr: "Appuie sur « Commencer »", en: "Presses “Commencer”" },
    detail: { fr: "arrive sur « Créer un compte »", en: "lands on “Créer un compte”" },
    verdict: "pass",
  },
  {
    label: { fr: "Recommence sur un téléphone", en: "Starts again on a phone" },
    detail: { fr: "page de 390 px sur un écran de 390 px", en: "390 px page on a 390 px screen" },
    verdict: "pass",
  },
  {
    label: { fr: "Ouvre le menu du téléphone", en: "Opens the phone menu" },
    detail: { fr: "10 liens de plus à l'écran", en: "10 more links on screen" },
    verdict: "pass",
  },
];

export const SAMPLE_JOURNEYS: { goal: Copy; control: string; seen: Copy }[] = [
  {
    goal: { fr: "Connaître le prix", en: "Find the price" },
    control: "Tarifs",
    seen: { fr: "une autre page s'ouvre", en: "another page opens" },
  },
  {
    goal: { fr: "S'inscrire ou commencer", en: "Sign up or start" },
    control: "Commencer",
    seen: { fr: "« Créer un compte » s'ouvre", en: "“Créer un compte” opens" },
  },
  {
    goal: { fr: "Récupérer ses données", en: "Get their data back" },
    control: "Télécharger",
    seen: { fr: "une autre page s'ouvre", en: "another page opens" },
  },
  {
    goal: {
      fr: "Savoir ce que deviennent ses données",
      en: "Learn what happens to their data",
    },
    control: "Confidentialité",
    seen: {
      fr: "« Politique de confidentialité » s'ouvre",
      en: "“Politique de confidentialité” opens",
    },
  },
];

/** What the browser does on the page for each module. */
export const GESTURES: Record<LeadModule, { fr: string[]; en: string[] }> = {
  world: {
    fr: [
      "Écrit un nom en trois écritures dans un champ, puis vérifie qu'il est resté intact",
      "Retourne la page de droite à gauche et regarde ce qui déborde",
      "Appuie sur le sélecteur de langue, s'il y en a un",
    ],
    en: [
      "Types a name in three scripts into a field, then checks it came through intact",
      "Mirrors the page for right-to-left reading and looks at what overflows",
      "Presses the language switch, when there is one",
    ],
  },
  flow: {
    fr: [
      "Appuie sur un bouton d'achat, de prix ou d'inscription et regarde où il mène",
      "Revient en arrière, puis laisse un champ obligatoire vide",
      "Ouvre le menu sur un écran de téléphone",
    ],
    en: [
      "Presses a purchase, price or sign-up button and looks at where it leads",
      "Goes back, then leaves a mandatory field empty",
      "Opens the menu on a phone screen",
    ],
  },
  exit: {
    fr: [
      "Sélectionne et copie le texte de la page",
      "Suit un lien d'export, de confidentialité ou de contact",
    ],
    en: ["Selects and copies the text of the page", "Follows an export, privacy or contact link"],
  },
  fail: {
    fr: [
      "Relève chaque requête envoyée par la page et repère celles qui partent sans chiffrement",
      "Cherche des secrets de session que n'importe quel script pourrait lire",
    ],
    en: [
      "Records every request the page makes and spots the ones that leave unencrypted",
      "Looks for session secrets that any script could read",
    ],
  },
  clean: {
    fr: [
      "Fait défiler la page jusqu'en bas et compte les images absentes",
      "Avance au clavier et vérifie que chaque élément se voit",
      "Mesure le contraste des textes et agrandit la page à 200 %",
      "Mesure l'affichage, puis recommence sur un téléphone",
    ],
    en: [
      "Scrolls to the bottom and counts the missing images",
      "Moves with the keyboard and checks every control is visible",
      "Measures text contrast and enlarges the page to 200%",
      "Measures the display time, then starts again on a phone",
    ],
  },
};
