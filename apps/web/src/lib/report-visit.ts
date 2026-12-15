/**
 * What the exports say about the browser visit, and about everything that was not done.
 *
 * The four formats share these sentences: a control must not be "not chosen" in the PDF and
 * "no result" in the Markdown of the same scan.
 */
import type { ControlCopy } from "../pages/app/Scan.js";
import { observedText } from "./observed.js";
import type { ScanResultLike } from "./report-export.js";

type Words = { fr: string; en: string };

/** The visit as the engine stores it. Scans made before the visit existed have none. */
export interface VisitLike {
  ran: boolean;
  reason?: string;
  plannedBy: "ai" | "rules" | null;
  steps: {
    id: string;
    status: string;
    label: Words;
    detail?: Words;
  }[];
  durationMs: number;
}

const VISIT_REASONS: Record<string, Words> = {
  "no browser on this deployment": {
    fr: "aucun navigateur n'était disponible",
    en: "no browser was available",
  },
  "the address did not answer with a page": {
    fr: "l'adresse n'a pas répondu avec une page",
    en: "the address did not answer with a page",
  },
  "time budget reached": {
    fr: "le temps prévu était écoulé",
    en: "the planned time had run out",
  },
};

/** An unknown reason is a browser message: kept as it came, rather than replaced by a guess. */
function reasonText(reason: string | undefined, fr: boolean): string {
  const known = reason ? VISIT_REASONS[reason] : undefined;
  if (known) return known[fr ? "fr" : "en"];
  return reason ?? (fr ? "raison non enregistrée" : "reason not recorded");
}

/** `850 ms`, then `12,4 s`: nobody reads a visit in milliseconds. */
export function timeText(ms: number, fr: boolean): string {
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  const seconds = (ms / 1_000).toFixed(1);
  return `${fr ? seconds.replace(".", ",") : seconds} s`;
}

export function visitTitle(fr: boolean): string {
  return fr ? "Ce que le visiteur a fait" : "What the visitor did";
}

/** The visit in sentences: one introduction, then one line per gesture. */
export function visitStory(
  result: ScanResultLike,
  fr: boolean
): { intro: string; steps: { label: string; state: string; detail: string; done: boolean }[] } {
  const visit = result.visit;
  if (!visit) {
    return {
      intro: fr
        ? "Aucune visite par navigateur n'est enregistrée pour ce scan."
        : "No browser visit is recorded for this scan.",
      steps: [],
    };
  }
  if (!visit.ran) {
    return {
      intro: fr
        ? `La visite n'a pas eu lieu : ${reasonText(visit.reason, fr)}. Aucun geste n'a été fait.`
        : `The visit did not take place: ${reasonText(visit.reason, fr)}. No gesture was made.`,
      steps: [],
    };
  }
  const chosen =
    visit.plannedBy === "ai"
      ? fr
        ? " Les parcours ont été proposés par l'IA."
        : " The journeys were proposed by the AI."
      : visit.plannedBy === "rules"
        ? fr
          ? " Les parcours ont été choisis d'après les libellés de la page."
          : " The journeys were chosen from the labels on the page."
        : "";
  const stopped = visit.reason
    ? fr
      ? ` Elle s'est arrêtée avant la fin : ${reasonText(visit.reason, fr)}.`
      : ` It stopped early: ${reasonText(visit.reason, fr)}.`
    : "";
  return {
    intro: fr
      ? `Un navigateur a parcouru la page comme une personne, pendant ${timeText(visit.durationMs, fr)}. Aucun formulaire n'a été envoyé, rien n'a été payé ni supprimé.${chosen}${stopped}`
      : `A browser went through the page like a person, for ${timeText(visit.durationMs, fr)}. No form was sent, nothing was paid for or deleted.${chosen}${stopped}`,
    steps: visit.steps.map((step) => {
      const done = step.status === "done";
      return {
        label: step.label[fr ? "fr" : "en"],
        state: done ? (fr ? "fait" : "done") : fr ? "non abouti" : "not completed",
        detail: step.detail?.[fr ? "fr" : "en"] ?? "",
        done,
      };
    }),
  };
}

/** Controls that compare pages with each other: they need the whole site to be read. */
export const WHOLE_SITE = new Set([
  "broken_links",
  "redirects",
  "duplicate_titles",
  "missing_titles",
  "heavy_pages",
  "slow_pages",
  "pages_without_tls",
  "pages_without_hsts",
  "sitemap",
  "robots",
  "source_maps_exposed",
  "mixed_content_site",
  "crawl_coverage",
]);

/** Why a control of the catalogue left no result in this scan. */
export function whyNotRun(
  entry: { module: string; id: string },
  result: ScanResultLike,
  fr: boolean
): string {
  const chosen = new Set((result.modules ?? []).map((module) => module.module));
  if (chosen.size > 0 && !chosen.has(entry.module)) {
    return fr ? "Module non choisi pour ce scan." : "Module not chosen for this scan.";
  }
  if (entry.id.startsWith("visit_")) {
    if (!result.visit) {
      return fr
        ? "Aucune visite par navigateur n'est enregistrée pour ce scan."
        : "No browser visit is recorded for this scan.";
    }
    if (!result.visit.ran) {
      const reason = reasonText(result.visit.reason, fr);
      return fr ? `La visite n'a pas eu lieu : ${reason}.` : `The visit did not happen: ${reason}.`;
    }
  }
  if (WHOLE_SITE.has(entry.id) && !result.site) {
    return fr
      ? "Demande la lecture du site entier ; ce scan a lu une page."
      : "Needs the whole site to be read; this scan read one page.";
  }
  return fr ? "Aucun résultat dans ce scan." : "No result in this scan.";
}

/** The stored result, with its observations in the reader's language. Nothing else changes. */
export function inLanguage(
  result: ScanResultLike,
  controls: Record<string, ControlCopy>,
  fr: boolean
): ScanResultLike {
  const said = <T extends { module: string; id: string; observed: string; why: string }>(
    finding: T
  ): T => ({
    ...finding,
    observed: observedText(finding.observed, fr ? "fr" : "en"),
    // The engine explains itself in English; the catalogue has the same reason in French.
    why: fr
      ? (controls[`${finding.module}:${finding.id}`]?.consequence ?? finding.why)
      : finding.why,
  });
  return {
    ...result,
    findings: result.findings.map(said),
    ...(result.site
      ? {
          site: {
            ...result.site,
            findings: result.site.findings.map(said),
            pages: result.site.pages.map((page) =>
              page.findings ? { ...page, findings: page.findings.map(said) } : page
            ),
          },
        }
      : {}),
  };
}
