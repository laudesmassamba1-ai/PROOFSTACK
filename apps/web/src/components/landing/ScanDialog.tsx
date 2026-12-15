import { ArrowRight, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { ApiError } from "../../lib/api.js";
import {
  type ControlIndex,
  countVerdicts,
  loadControls,
  observedText,
  type PublicScanReport,
  runPublicScan,
  sortFindings,
  verdictOf,
} from "../../lib/publicScan.js";
import { openedByKey } from "../../lib/shell-motion.js";
import { LogoMotion } from "../brand/LogoMotion.js";
import { StatusIcon, StatusMark, type Verdict, verdictLabel } from "../v2/StatusMark.js";

type State =
  | { step: "running" }
  | { step: "done"; report: PublicScanReport; controls: ControlIndex }
  | { step: "error"; message: string; retry: boolean };

const VERDICTS: Verdict[] = ["fail", "warn", "untested", "pass"];

function explain(error: unknown, host: string, fr: boolean): { message: string; retry: boolean } {
  const code = error instanceof ApiError ? error.code : "";
  if (code === "public_scan_limited") {
    const details = error instanceof ApiError ? error.details : undefined;
    const seconds = (details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds ?? 0;
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return {
      message: fr
        ? `La limite de scans sans compte est atteinte. Réessayez dans ${minutes} min, ou créez un compte gratuit.`
        : `The limit of scans without an account is reached. Try again in ${minutes} min, or create a free account.`,
      retry: false,
    };
  }
  if (code === "url_not_scannable" || code === "invalid_url")
    return {
      message: fr
        ? "Cette adresse n'est pas publique. Pour un site local, utilisez la CLI sur votre machine."
        : "This address is not public. For a local site, use the CLI on your machine.",
      retry: false,
    };
  if (code === "scan_failed")
    return {
      message: fr
        ? `${host} n'a pas répondu. Vérifiez l'adresse : rien n'a été mesuré.`
        : `${host} did not answer. Check the address: nothing was measured.`,
      retry: true,
    };
  return {
    message: fr
      ? "Le service n'a pas répondu. Votre site n'est pas en cause."
      : "The service did not answer. Your site is not at fault.",
    retry: true,
  };
}

export function ScanDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const dialog = useRef<HTMLDialogElement | null>(null);
  const started = useRef(false);
  const [state, setState] = useState<State>({ step: "running" });
  const [filter, setFilter] = useState<Verdict | null>(null);
  const host = new URL(url).hostname;

  const run = useCallback(async () => {
    setState({ step: "running" });
    try {
      const [report, controls] = await Promise.all([
        runPublicScan(url),
        // The explanations are a comfort: a report without them is still a report.
        loadControls(locale).catch((): ControlIndex => new Map()),
      ]);
      setState({ step: "done", report, controls });
    } catch (error) {
      setState({ step: "error", ...explain(error, host, fr) });
    }
  }, [url, host, locale, fr]);

  useEffect(() => {
    // One opening, one scan: a second one would spend the visitor's allowance for nothing.
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="scan-dialog"
      aria-labelledby="scan-dialog-title"
      onClose={onClose}
    >
      <header className="scan-dialog-head">
        <h2 id="scan-dialog-title">{host}</h2>
        <button
          type="button"
          className="v2-icon-btn"
          onClick={() => dialog.current?.close()}
          aria-label={fr ? "Fermer le rapport" : "Close the report"}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="scan-dialog-body" aria-live="polite" aria-busy={state.step === "running"}>
        {state.step === "error" ? null : (
          // One object from the request to the result: the core leaves the block when the
          // report is there. Red only if it holds a failure, and the sentence below says so.
          <LogoMotion
            className="scan-mark"
            state={state.step === "done" ? "proof" : "loading"}
            tone={
              state.step === "done" && countVerdicts(state.report.scan.findings).fail > 0
                ? "fail"
                : "neutral"
            }
            on="ink"
            size={72}
          />
        )}
        {state.step === "running" ? <Running host={host} fr={fr} /> : null}
        {state.step === "error" ? (
          <div className="scan-message">
            <p>{state.message}</p>
            {state.retry ? (
              <button type="button" className="v2-btn v2-btn-primary" onClick={() => void run()}>
                <RotateCw size={17} aria-hidden="true" />
                {fr ? "Relancer le scan" : "Run the scan again"}
              </button>
            ) : (
              <Link to="/signup?next=/app/start" className="v2-btn v2-btn-primary">
                {fr ? "Créer un compte" : "Create an account"}
              </Link>
            )}
          </div>
        ) : null}
        {state.step === "done" ? (
          <Report
            url={url}
            report={state.report}
            controls={state.controls}
            filter={filter}
            onFilter={setFilter}
          />
        ) : null}
      </div>
    </dialog>
  );
}

/** The only thing known while the request runs is how long it has been running. */
function Running({ host, fr }: { host: string; fr: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="scan-running">
      <p className="scan-running-title">{fr ? `Lecture de ${host}` : `Reading ${host}`}</p>
      <p aria-hidden="true">
        {fr ? `Requête envoyée il y a ${seconds} s` : `Request sent ${seconds} s ago`}
      </p>
    </div>
  );
}

function Report({
  url,
  report,
  controls,
  filter,
  onFilter,
}: {
  url: string;
  report: PublicScanReport;
  controls: ControlIndex;
  filter: Verdict | null;
  onFilter: (verdict: Verdict | null) => void;
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [quiet, setQuiet] = useState(false);
  const counts = countVerdicts(report.scan.findings);
  const rows = sortFindings(report.scan.findings).filter(
    (finding) => filter === null || verdictOf(finding) === filter
  );
  const hidden = report.preview.locked.length;
  const s = (count: number) => (count > 1 ? "s" : "");

  return (
    <>
      <p className="scan-verdict">
        {counts.fail > 0
          ? fr
            ? `${counts.fail} point${s(counts.fail)} à corriger en premier.`
            : `${counts.fail} thing${s(counts.fail)} to fix first.`
          : fr
            ? "Aucun échec sur les contrôles passés."
            : "No failure on the checks that ran."}
      </p>
      <p className="scan-facts">
        {fr
          ? `Page lue en ${report.scan.durationMs} ms, réponse HTTP ${report.scan.status}. ${report.preview.shownCount} contrôles affichés sur ${report.preview.totalCount}.`
          : `Page read in ${report.scan.durationMs} ms, HTTP ${report.scan.status}. ${report.preview.shownCount} of ${report.preview.totalCount} checks shown.`}
      </p>

      <fieldset className="scan-filters">
        <legend className="sr-only">{fr ? "Filtrer les constats" : "Filter findings"}</legend>
        {VERDICTS.filter((verdict) => counts[verdict] > 0).map((verdict) => (
          <button
            key={verdict}
            type="button"
            className="v2-chip"
            data-verdict={verdict}
            aria-pressed={filter === verdict}
            onClick={() => {
              setQuiet(openedByKey());
              onFilter(filter === verdict ? null : verdict);
            }}
          >
            <StatusIcon verdict={verdict} />
            {verdictLabel(verdict, locale)} <strong>{counts[verdict]}</strong>
          </button>
        ))}
      </fieldset>

      <ul className="report-rows pc-arrive" data-quiet={quiet || undefined}>
        {rows.map((finding) => {
          const copy = controls.get(`${finding.module}:${finding.id}`);
          const verdict = verdictOf(finding);
          return (
            <li key={`${finding.module}:${finding.id}`}>
              <details>
                <summary>
                  <span className="report-name">{copy?.title ?? finding.id}</span>
                  <span className="report-seen">
                    {finding.module.toUpperCase()}, {observedText(finding.observed, locale)}
                  </span>
                  <StatusMark verdict={verdict} locale={locale} />
                </summary>
                {copy ? (
                  <dl>
                    <dt>{fr ? "Pourquoi c'est important" : "Why it matters"}</dt>
                    <dd>{copy.consequence}</dd>
                    {verdict === "pass" ? null : (
                      <>
                        <dt>{fr ? "Ce qu'il faut faire" : "What to do"}</dt>
                        <dd>{copy.fix}</dd>
                      </>
                    )}
                  </dl>
                ) : null}
              </details>
            </li>
          );
        })}
      </ul>

      <aside className="scan-next">
        <p>
          {hidden > 0
            ? fr
              ? `${hidden} contrôles ne sont pas affichés ici. Un compte gratuit garde vos rapports et leur historique.`
              : `${hidden} checks are not shown here. A free account keeps your reports and their history.`
            : fr
              ? "Un compte gratuit garde vos rapports et leur historique."
              : "A free account keeps your reports and their history."}
        </p>
        <Link
          to={`/signup?next=${encodeURIComponent(`/app/start?target=${encodeURIComponent(url)}`)}`}
          className="v2-btn v2-btn-primary"
        >
          {fr ? "Créer un compte" : "Create an account"}
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </aside>
    </>
  );
}
