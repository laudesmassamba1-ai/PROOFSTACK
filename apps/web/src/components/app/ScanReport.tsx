import { ArrowRight, Lock, MessageSquareText } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { openAssistant } from "../../lib/assistant.js";
import { ALL_MODULES, type AnyModule, isModule, MODULE_COPY } from "../../lib/modules.js";
import {
  countVerdicts,
  observedText,
  type PublicFinding,
  sortFindings,
  verdictOf,
} from "../../lib/publicScan.js";
import { openedByKey } from "../../lib/shell-motion.js";
import { PaintedShape } from "../brand/PaintedShape.js";
import { StatusIcon, StatusMark, type Verdict, verdictLabel } from "../v2/StatusMark.js";
import { InlineCode } from "./InlineCode.js";

export interface ReportCopy {
  title: string;
  consequence: string;
  fix: string;
  verify?: string;
}

export interface ReportScan {
  finalUrl: string;
  /** Known when the scan just ran; a stored report brings its own `meta` line. */
  status?: number;
  durationMs?: number;
  clientRendered?: boolean;
  renderedInBrowser?: boolean;
  visit?: {
    ran: boolean;
    reason?: string;
    plannedBy: "ai" | "rules" | null;
    steps: {
      id: string;
      module: string | null;
      status: string;
      label: { fr: string; en: string };
      detail?: { fr: string; en: string };
    }[];
  };
  findings: PublicFinding[];
}

const VERDICTS: Verdict[] = ["fail", "warn", "untested", "pass"];
const s = (count: number) => (count > 1 ? "s" : "");

/**
 * A report a person can act on: the conclusion first, then each point with what was seen,
 * why it matters and what to do. Nothing here is recomputed; it is the server's answer.
 */
export function ScanReport({
  scan,
  controls,
  locked = [],
  actions,
  meta,
  detail,
  children,
}: {
  scan: ReportScan;
  controls: Record<string, ReportCopy>;
  locked?: { module: string; id: string }[];
  actions?: ReactNode;
  meta?: ReactNode;
  /** What this screen adds under an opened point that is not passing. */
  detail?: (finding: PublicFinding) => ReactNode;
  children?: ReactNode;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [module, setModule] = useState<AnyModule | null>(null);
  /** A filter chosen at the keyboard changes the list at once. */
  const [quiet, setQuiet] = useState(false);
  const host = scan.finalUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");

  const ran = useMemo(
    () =>
      ALL_MODULES.map((name) => ({
        name,
        counts: countVerdicts(scan.findings.filter((item) => item.module === name)),
        hidden: locked.filter((item) => item.module === name).length,
      })).filter(
        (entry) => entry.hidden > 0 || Object.values(entry.counts).some((count) => count > 0)
      ),
    [scan.findings, locked]
  );
  const inModule = scan.findings.filter((item) => module === null || item.module === module);
  const counts = countVerdicts(inModule);
  const total = countVerdicts(scan.findings);
  const rows = sortFindings(inModule).filter(
    (item) => verdict === null || verdictOf(item) === verdict
  );

  return (
    <section className="ws-report" aria-labelledby="report-title">
      <header className="ws-report-head">
        <div>
          <p className="ws-report-host">{host}</p>
          <h2 id="report-title" tabIndex={-1}>
            {total.fail > 0
              ? fr
                ? `${total.fail} point${s(total.fail)} à corriger en premier`
                : `${total.fail} thing${s(total.fail)} to fix first`
              : total.warn > 0
                ? fr
                  ? `Aucun échec, ${total.warn} alerte${s(total.warn)} à regarder`
                  : `No failure, ${total.warn} warning${s(total.warn)} to look at`
                : fr
                  ? "Aucun échec sur les contrôles passés"
                  : "No failure on the checks that ran"}
          </h2>
          <p className="ws-muted">
            {meta ??
              (fr
                ? `Page lue en ${scan.durationMs} ms, réponse HTTP ${scan.status}.`
                : `Page read in ${scan.durationMs} ms, HTTP ${scan.status}.`)}{" "}
            {scan.clientRendered && !scan.renderedInBrowser
              ? fr
                ? "Cette page se dessine en JavaScript : une partie n'a pas pu être testée."
                : "This page is drawn in JavaScript: part of it could not be tested."
              : null}
          </p>
        </div>
        {actions ? <div className="ws-report-actions">{actions}</div> : null}
      </header>

      {ran.length > 1 ? (
        <div className="ws-report-modules" style={{ "--n": ran.length } as CSSProperties}>
          {ran.map((entry) => {
            const state: Verdict =
              entry.counts.fail > 0
                ? "fail"
                : entry.counts.warn > 0
                  ? "warn"
                  : entry.counts.pass > 0
                    ? "pass"
                    : "untested";
            const shown = entry.counts.fail + entry.counts.warn + entry.counts.pass;
            return (
              <button
                key={entry.name}
                type="button"
                className="ws-report-module"
                data-verdict={state}
                aria-pressed={module === entry.name}
                onClick={() => {
                  setQuiet(openedByKey());
                  setModule(module === entry.name ? null : entry.name);
                }}
              >
                <PaintedShape
                  module={entry.name}
                  size={44}
                  share={shown === 0 ? 0 : 1}
                  pigment={state === "fail" ? "red" : "paper"}
                />
                <span>
                  <strong>{MODULE_COPY[entry.name].name[locale]}</strong>
                  <small>
                    {shown === 0 && entry.hidden > 0
                      ? fr
                        ? `${entry.hidden} masqué${s(entry.hidden)}`
                        : `${entry.hidden} hidden`
                      : entry.counts.fail > 0
                        ? fr
                          ? `${entry.counts.fail} échec${s(entry.counts.fail)}`
                          : `${entry.counts.fail} failed`
                        : entry.counts.warn > 0
                          ? fr
                            ? `${entry.counts.warn} alerte${s(entry.counts.warn)}`
                            : `${entry.counts.warn} warning${s(entry.counts.warn)}`
                          : verdictLabel(state, locale)}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      <VisitLog visit={scan.visit} locale={locale} />

      <div className="ws-report-body">
        <div className="ws-panel ws-report-list">
          <fieldset className="ws-filters">
            <legend className="sr-only">{fr ? "Filtrer les résultats" : "Filter results"}</legend>
            {VERDICTS.filter((item) => counts[item] > 0).map((item) => (
              <button
                key={item}
                type="button"
                className="ws-chip"
                data-verdict={item}
                aria-pressed={verdict === item}
                onClick={() => {
                  setQuiet(openedByKey());
                  setVerdict(verdict === item ? null : item);
                }}
              >
                <StatusIcon verdict={item} />
                {verdictLabel(item, locale)}
                <span key={counts[item]} className={quiet ? undefined : "pc-settle"}>
                  {counts[item]}
                </span>
              </button>
            ))}
          </fieldset>
          {rows.length === 0 ? (
            <p className="ws-panel-empty">
              {fr
                ? "Les résultats de ce contrôle sont masqués dans l'offre gratuite."
                : "The results of this check are hidden on the free plan."}
            </p>
          ) : (
            <ul className="ws-findings ws-arrive" data-quiet={quiet || undefined}>
              {rows.map((item) => {
                const copy = controls[`${item.module}:${item.id}`];
                const state = verdictOf(item);
                const name = copy?.title ?? item.id.replaceAll("_", " ");
                return (
                  <li key={`${item.module}:${item.id}`}>
                    <details>
                      <summary>
                        <StatusIcon verdict={state} size={18} />
                        <span className="ws-finding-name">
                          {name}
                          <small>{observedText(item.observed, locale)}</small>
                        </span>
                        <span className="ws-finding-module">
                          {isModule(item.module) ? MODULE_COPY[item.module].name[locale] : null}
                        </span>
                        <StatusMark verdict={state} locale={locale} />
                      </summary>
                      <div className="ws-finding-detail">
                        {copy ? (
                          <dl>
                            <div>
                              <dt>{fr ? "Pourquoi c'est important" : "Why it matters"}</dt>
                              <dd>
                                <InlineCode text={copy.consequence} />
                              </dd>
                            </div>
                            {state === "pass" ? null : (
                              <div>
                                <dt>{fr ? "Ce qu'il faut faire" : "What to do"}</dt>
                                <dd>
                                  <InlineCode text={copy.fix} />
                                </dd>
                              </div>
                            )}
                          </dl>
                        ) : null}
                        {state === "pass" ? null : (
                          <button
                            type="button"
                            className="app-btn app-btn-sm"
                            onClick={() =>
                              openAssistant({
                                message: fr
                                  ? `Comment corriger « ${name} » sur ${host} ? Le scan a vu : ${item.observed}.`
                                  : `How do I fix “${name}” on ${host}? The scan saw: ${item.observed}.`,
                                label: name,
                              })
                            }
                          >
                            <MessageSquareText size={15} aria-hidden="true" />
                            {fr ? "Demander comment corriger" : "Ask how to fix it"}
                          </button>
                        )}
                        {state === "pass" ? null : detail?.(item)}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          {locked.length > 0 ? (
            <div className="ws-locked">
              <Lock size={18} aria-hidden="true" />
              <p>
                <strong>
                  {fr
                    ? `${locked.length} résultat${s(locked.length)} masqué${s(locked.length)}`
                    : `${locked.length} hidden result${s(locked.length)}`}
                </strong>
                {fr
                  ? "L'offre gratuite montre 60 % de chaque rapport. Un abonnement montre tout."
                  : "The free plan shows 60% of each report. A subscription shows everything."}
              </p>
              <Link to="/app/billing" className="app-btn app-btn-sm">
                {fr ? "Voir les offres" : "See plans"}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** What the browser did to reach these results, gesture by gesture, or why it did nothing. */
function VisitLog({ visit, locale }: { visit: ReportScan["visit"]; locale: "fr" | "en" }) {
  if (!visit) return null;
  const fr = locale === "fr";
  if (!visit.ran) {
    return (
      <p className="ws-visit-none">
        {fr
          ? "Aucun geste n'a été fait sur la page : le clavier, les boutons, le menu et l'affichage sur téléphone restent à tester."
          : "No gesture was made on the page: keyboard, buttons, menu and phone layout remain to be tested."}
      </p>
    );
  }
  return (
    <details className="ws-visit">
      <summary>
        {fr ? "Ce que le visiteur a fait" : "What the visitor did"}
        <small>
          {visit.plannedBy === "ai"
            ? fr
              ? "Parcours proposés par l'IA, résultats mesurés par le navigateur"
              : "Journeys proposed by the AI, results measured by the browser"
            : fr
              ? "Résultats mesurés par un vrai navigateur"
              : "Results measured by a real browser"}
        </small>
      </summary>
      <ol>
        {visit.steps.map((step) => (
          <li key={step.id} data-failed={step.status === "failed" ? "true" : undefined}>
            <span>{step.label[locale]}</span>
            {step.detail ? <small>{step.detail[locale]}</small> : null}
          </li>
        ))}
      </ol>
      {visit.reason ? (
        <p className="ws-muted">
          {fr
            ? "La visite s'est arrêtée avant la fin : le temps prévu était écoulé."
            : "The visit stopped before the end: the allotted time had run out."}
        </p>
      ) : null}
    </details>
  );
}
