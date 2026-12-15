import { memo, useEffect, useRef } from "react";
import type { TrailEntry } from "../../lib/scanTrail.js";

/** What an address says on screen: its path, or the site itself for the home page. */
function pathOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

interface Props {
  trail: TrailEntry[];
  /** Entries that have a picture to look at again. */
  pictured: Set<string>;
  /** The entry on screen, chosen by hand or followed. */
  shown: string | null;
  following: boolean;
  outcome: "running" | "done" | "failed";
  fr: boolean;
  onChoose: (key: string) => void;
}

/**
 * Le parcours, étape par étape : la connexion, puis chaque page ouverte.
 *
 * Une étape photographiée est un bouton, les autres sont du texte : rien ne se présente
 * comme cliquable sans avoir une image à montrer. Mémoïsé, parce que le chronomètre de la
 * fenêtre la redessine dix fois par seconde et qu'un site peut compter des centaines de pages.
 */
export const ScanTrail = memo(function ScanTrail({
  trail,
  pictured,
  shown,
  following,
  outcome,
  fr,
  onChoose,
}: Props) {
  const list = useRef<HTMLOListElement>(null);
  // Follow the newest step inside the list only: the page itself never moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each event, and the end
  useEffect(() => {
    if (following && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [trail, following, outcome]);

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling list must be reachable by keyboard
    <ol className="scan-trail" ref={list} tabIndex={0} aria-label={fr ? "Parcours" : "Path taken"}>
      {trail.map((entry) => {
        const path = pathOf(entry.url);
        const label = fr ? entry.label : entry.labelEn;
        const facts = [
          entry.kind === "page" && entry.title ? entry.title : null,
          entry.kind === "login" && entry.key === "login:open" ? path : null,
          entry.httpStatus !== undefined && entry.httpStatus >= 400
            ? `HTTP ${entry.httpStatus}`
            : null,
          entry.kind === "page" && entry.status === "failed"
            ? fr
              ? "Pas de réponse"
              : "No answer"
            : null,
          entry.kind === "measure" && entry.total
            ? `${entry.done ?? 0} ${fr ? "sur" : "of"} ${entry.total}`
            : null,
        ].filter(Boolean);
        const body = (
          <>
            <span className="scan-trail-name">{label}</span>
            {facts.length > 0 ? (
              <span className="scan-trail-facts">{facts.join(" · ")}</span>
            ) : null}
          </>
        );
        return (
          <li
            key={entry.key}
            data-key={entry.key}
            data-status={entry.status}
            aria-current={entry.status === "running" ? "step" : undefined}
          >
            {pictured.has(entry.key) ? (
              <button
                type="button"
                aria-pressed={shown === entry.key}
                onClick={() => onChoose(entry.key)}
              >
                {body}
              </button>
            ) : (
              <div>{body}</div>
            )}
          </li>
        );
      })}
      {outcome === "running" ? null : (
        <li data-key="end" data-status={outcome}>
          <div>
            <span className="scan-trail-name">
              {outcome === "done"
                ? fr
                  ? "Rapport prêt"
                  : "Report ready"
                : fr
                  ? "Scan interrompu"
                  : "Scan interrupted"}
            </span>
          </div>
        </li>
      )}
    </ol>
  );
});
