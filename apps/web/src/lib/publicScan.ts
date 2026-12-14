import type { Verdict } from "../components/v2/StatusMark.js";
import { apiFetch, postJson } from "./api.js";

export interface PublicFinding {
  module: string;
  id: string;
  status: "PASS" | "WARN" | "FAIL" | "SKIPPED";
  observed: string;
}

export interface PublicScanReport {
  scan: {
    url: string;
    finalUrl: string;
    status: number;
    bytes: number;
    durationMs: number;
    scannedAt: string;
    title: string | null;
    clientRendered: boolean;
    findings: PublicFinding[];
  };
  preview: {
    shownCount: number;
    totalCount: number;
    locked: Array<{ module: string; id: string }>;
  };
  remaining: number;
}

export interface ControlCopy {
  id: string;
  module: string;
  title: string;
  consequence: string;
  fix: string;
}

export type ControlIndex = Map<string, ControlCopy>;

export function runPublicScan(url: string): Promise<PublicScanReport> {
  return postJson<PublicScanReport>("/api/public/scan", { url }, 45_000);
}

export async function loadControls(locale: "fr" | "en"): Promise<ControlIndex> {
  const body = await apiFetch<{ items: ControlCopy[] }>(`/api/v1/controls?locale=${locale}`);
  return new Map(body.items.map((item) => [`${item.module}:${item.id}`, item]));
}

/**
 * The verdict a person reads.
 *
 * A check that needed a browser was not answered, whatever status carried it here: it is
 * "not tested", and it must not count as a warning about the site.
 */
export function verdictOf(finding: Pick<PublicFinding, "status" | "observed">): Verdict {
  if (
    finding.status === "SKIPPED" ||
    /client-rendered shell|requires a browser/.test(finding.observed)
  )
    return "untested";
  return finding.status === "FAIL" ? "fail" : finding.status === "WARN" ? "warn" : "pass";
}

const ORDER: Record<Verdict, number> = { fail: 0, warn: 1, untested: 2, pass: 3 };

export function sortFindings(findings: PublicFinding[]): PublicFinding[] {
  return [...findings].sort((a, b) => ORDER[verdictOf(a)] - ORDER[verdictOf(b)]);
}

export function countVerdicts(findings: PublicFinding[]): Record<Verdict, number> {
  const counts: Record<Verdict, number> = { pass: 0, warn: 0, fail: 0, untested: 0 };
  for (const finding of findings) counts[verdictOf(finding)] += 1;
  return counts;
}

/** The engine records what it saw in English. These are its fixed phrases, in French. */
const OBSERVED_FR: Array<[RegExp, string]> = [
  [/^absent$/, "absent"],
  [/^missing$/, "manquant"],
  [/^none$/, "aucun"],
  [/^none found$/, "aucun trouvé"],
  [/^no lang attribute$/, "aucun attribut lang"],
  [/^scanned the visible text$/, "texte visible relu, aucune trace d'erreur"],
  [/^no \[header\]$/, "aucun cookie déposé"],
  [/^no x-powered-by$/, "aucune technologie annoncée"],
  [/^no password form.*$/, "aucun formulaire de mot de passe"],
  [/^no cross-origin script.*$/, "aucune ressource tierce à vérifier"],
  [/^no image to request$/, "aucune image"],
  [/^no img element.*$/, "aucune image"],
  [/^(\d+) of (\d+) img without an alt attribute$/, "$1 image sur $2 sans texte alternatif"],
  [/^(\d+) of (\d+) img without width\/height$/, "$1 image sur $2 sans dimensions"],
  [/^only (\d+) image\(s\).*$/, "$1 image, rien à différer"],
  [/^(\d+) inline style attribute\(s\)$/, "$1 style en ligne"],
  [/^(\d+) kB of HTML$/, "$1 ko de HTML"],
  [/^(\d+) h1, (\d+) heading\(s\)$/, "$1 titre principal, $2 titre au total"],
  [/^none offered on this page$/, "aucun export proposé sur cette page"],
  [/^no JSON-LD block$/, "aucun bloc JSON-LD"],
  [/^(\d+) of (\d+) JSON-LD block\(s\) parse$/, "$1 bloc JSON-LD lisible sur $2"],
  [/^not detected in the HTML$/, "non détecté dans le HTML"],
  [/^print stylesheet present$/, "feuille de style d'impression présente"],
  [/^no API endpoint exposed in the HTML$/, "aucune adresse d'API visible dans le HTML"],
  [/^(\d+) API endpoint\(s\) exposed in the HTML$/, "adresses d'API visibles dans le HTML : $1"],
  [/^(\d+) downloadable artifact\(s\)$/, "fichiers à télécharger : $1"],
  [/^none declared: monolingual page$/, "aucune version traduite déclarée"],
  [/^(\d+) alternate link\(s\)$/, "versions traduites déclarées : $1"],
  [/^none found in the visible text$/, "rien trouvé dans le texte visible"],
  [/^no price pattern in the visible text$/, "aucun prix dans le texte visible"],
  [/^no fields: no input hint to give$/, "aucun champ de formulaire"],
  [/^none found: no translation switch to reach$/, "aucun sélecteur de langue"],
  [/^a language affordance appears in the page$/, "un sélecteur de langue est présent"],
  [/^absent: no second declaration to contradict$/, "absent, rien à contredire"],
  [/^no checkout, cart or order link on this page.*$/, "aucun lien d'achat sur cette page"],
  [/^no entry point: no payment transport to verify$/, "aucun lien d'achat, rien à vérifier"],
  [/^none announced in the HTML.*$/, "aucun moyen de paiement annoncé"],
  [/^no checkout form.*$/, "aucun formulaire de commande"],
  [/^a token field is present$/, "un jeton de protection est présent"],
  [/^no token field in the checkout form$/, "aucun jeton dans le formulaire de commande"],
  [/^a refund or returns reference appears in the page$/, "le remboursement est mentionné"],
  [/^no refund or returns path on this page$/, "aucune mention de remboursement"],
  [/^no checkout entry point was found on this page$/, "aucun lien d'achat sur cette page"],
  [/^(.*) · no nosniff$/, "$1, sans nosniff"],
  [
    /^(?:client-rendered shell|the response is a client-rendered shell).*$/,
    "page dessinée en JavaScript, lecture par navigateur requise",
  ],
];

export function observedText(observed: string, locale: "fr" | "en"): string {
  if (locale === "en") return observed;
  for (const [pattern, text] of OBSERVED_FR) {
    if (pattern.test(observed)) return observed.replace(pattern, text);
  }
  return observed;
}
