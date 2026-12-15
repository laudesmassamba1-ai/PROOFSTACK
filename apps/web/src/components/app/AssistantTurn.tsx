import { ArrowUpRight, Check, ListChecks, Loader2, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { type ApiError, apiFetch } from "../../lib/api.js";
import {
  type AssistantAction,
  type LiveStep,
  phaseText,
  type ScreenContext,
  stepFailed,
  type TurnPhase,
  toolName,
} from "../../lib/assistantTurn.js";
import { errorText } from "../../lib/errorText.js";
import { type AnyModule, isModule, LEAD_MODULES, MODULE_COPY } from "../../lib/modules.js";
import { announceDataChanged } from "../../lib/refresh.js";
import { type ScanStep, type ScanView, streamScan } from "../../lib/scanStream.js";
import { ModuleShape } from "../brand/ModuleShape.js";

/**
 * The parts of an answer that are not prose: what the server is doing, what it measured,
 * and what the person can start from there. Shared by the page and the side panel.
 */

/** The turn in progress. A line exists because the server said so, never on a timer. */
export function LiveSteps({
  steps,
  phase,
  fr,
}: {
  steps: readonly LiveStep[];
  phase: TurnPhase | null;
  fr: boolean;
}) {
  const running = steps.some((step) => step.status === "running");
  return (
    <ol className="as-steps" aria-live="polite">
      {steps.map((step, index) => (
        // Steps are appended and never reordered.
        // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
        <li key={index} data-status={stepFailed(step.summary) ? "failed" : step.status}>
          <StepMark status={step.status} failed={stepFailed(step.summary)} />
          <span>{toolName(step.tool, fr)}</span>
          {step.summary ? <small>{step.summary}</small> : null}
        </li>
      ))}
      {running ? null : (
        <li data-status="running">
          <StepMark status="running" failed={false} />
          <span>{phaseText(phase, fr)}</span>
        </li>
      )}
    </ol>
  );
}

function StepMark({ status, failed }: { status: LiveStep["status"]; failed: boolean }) {
  if (status === "running") return <Loader2 size={15} className="as-spin" aria-hidden="true" />;
  return failed ? <X size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />;
}

/** What the tools returned, kept apart from what the model concluded. */
export function MeasuredFacts({
  facts,
  fr,
  level: Heading = "h4",
}: {
  facts: readonly { text: string; source: string }[];
  fr: boolean;
  level?: "h3" | "h4";
}) {
  if (facts.length === 0) return null;
  return (
    <section className="as-facts">
      <Heading>{fr ? "Faits (sorties d'outils)" : "Facts (tool outputs)"}</Heading>
      <ul>
        {facts.map((fact, index) => (
          // Facts are a static, ordered list per message: position is a stable key.
          // biome-ignore lint/suspicious/noArrayIndexKey: static ordered list per message
          <li key={index} data-failed={stepFailed(fact.text) || undefined}>
            <StepMark status="done" failed={stepFailed(fact.text)} />
            <span>{fact.text}</span>
            {fact.source ? <small title={fact.source}>{toolName(fact.source, fr)}</small> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

type AskAgain = (message: string, context?: ScreenContext) => void;

/** What the person can start from this answer. The model proposed it; the click does it. */
export function AssistantActions({
  actions,
  workspaceId,
  fr,
  onAsk,
  disabled = false,
}: {
  actions: readonly AssistantAction[];
  workspaceId: string;
  fr: boolean;
  onAsk: AskAgain;
  disabled?: boolean;
}) {
  if (actions.length === 0) return null;
  const followUps = actions.filter((action) => action.kind === "remediation");
  return (
    <div className="as-actions">
      {actions.map((action) =>
        action.kind === "scan" ? (
          <ScanAction
            key={`${action.url}:${action.modules?.join() ?? ""}`}
            action={action}
            workspaceId={workspaceId}
            fr={fr}
            onAsk={onAsk}
            disabled={disabled}
          />
        ) : null
      )}
      {followUps.length > 0 ? (
        <section className="as-card">
          <h4>{fr ? "Suivre la correction" : "Track the fix"}</h4>
          <ul className="as-followups">
            {followUps.map((action) => (
              <FollowUpAction
                key={`${action.analysisId}:${action.findingKey}`}
                action={action}
                workspaceId={workspaceId}
                fr={fr}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {actions.map((action) =>
        action.kind === "report" ? (
          <Link
            key={action.auditId}
            to={`/app/scan?audit=${encodeURIComponent(action.auditId)}`}
            className="as-button"
          >
            {fr ? "Ouvrir le rapport" : "Open the report"}
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        ) : null
      )}
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function costText(quota: Extract<AssistantAction, { kind: "scan" }>["quota"], fr: boolean): string {
  const { free, remaining } = quota;
  if (free) {
    const left = remaining ?? 0;
    return fr
      ? `Utilise une analyse gratuite. Il vous en reste ${left}. Le rapport gratuit est partiel.`
      : `Uses one free analysis. You have ${left} left. The free report is partial.`;
  }
  if (remaining === null) return fr ? "Analyses illimitées." : "Unlimited analyses.";
  return fr
    ? `Utilise une analyse. Il vous en reste ${remaining} ce mois-ci.`
    : `Uses one analysis. You have ${remaining} left this month.`;
}

type ScanState =
  | { at: "ready"; error?: string }
  | { at: "running"; steps: ScanStep[]; view: ScanView | null }
  | { at: "done"; auditId: string; failed: number; warnings: number; partial: boolean };

interface ScannedAudit {
  id: string;
  findings?: { status: string }[];
}

/**
 * A scan the assistant prepared. It goes through the same route as the scan screen, so the
 * role, the quota and the free offer are checked there and nowhere else.
 */
function ScanAction({
  action,
  workspaceId,
  fr,
  onAsk,
  disabled,
}: {
  action: Extract<AssistantAction, { kind: "scan" }>;
  workspaceId: string;
  fr: boolean;
  onAsk: AskAgain;
  disabled: boolean;
}) {
  const [state, setState] = useState<ScanState>({ at: "ready" });
  const modules: readonly AnyModule[] = action.modules?.filter(isModule) ?? LEAD_MODULES;
  const host = hostOf(action.url);

  const launch = async () => {
    setState({ at: "running", steps: [], view: null });
    try {
      const { audit, preview } = await streamScan<ScannedAudit, unknown, unknown>(
        {
          workspaceId,
          url: action.url,
          ...(action.modules ? { modules: action.modules } : {}),
          ...(action.projectId ? { projectId: action.projectId } : {}),
        },
        {
          onStep: (step) =>
            setState((current) =>
              current.at === "running"
                ? {
                    ...current,
                    steps: [...current.steps.filter((item) => item.id !== step.id), step],
                  }
                : current
            ),
          onView: (view) =>
            setState((current) => (current.at === "running" ? { ...current, view } : current)),
        }
      );
      const count = (status: string) =>
        (audit.findings ?? []).filter((finding) => finding.status === status).length;
      setState({
        at: "done",
        auditId: audit.id,
        failed: count("FAIL"),
        warnings: count("WARN"),
        partial: preview !== null,
      });
      announceDataChanged();
    } catch (caught) {
      setState({ at: "ready", error: errorText(caught, fr) });
    }
  };

  return (
    <section className="as-card as-scan" data-state={state.at}>
      <div className="as-scan-head">
        <span className="as-shapes" aria-hidden="true">
          {modules.map((module) => (
            <ModuleShape key={module} module={module} size={18} outline={state.at !== "done"} />
          ))}
        </span>
        <div>
          <h4>{fr ? `Scan de ${host}` : `Scan of ${host}`}</h4>
          <p>
            {action.modules
              ? modules.map((module) => MODULE_COPY[module].name[fr ? "fr" : "en"]).join(", ")
              : fr
                ? "Tous les contrôles"
                : "Every check"}
          </p>
        </div>
      </div>
      {state.at === "running" ? (
        <ScanProgress steps={state.steps} view={state.view} fr={fr} />
      ) : state.at === "done" ? (
        <>
          <p className="as-scan-result" role="status">
            {fr
              ? `${state.failed} ${state.failed > 1 ? "échecs" : "échec"}, ${state.warnings} ${state.warnings > 1 ? "alertes" : "alerte"}`
              : `${state.failed} ${state.failed === 1 ? "failure" : "failures"}, ${state.warnings} ${state.warnings === 1 ? "warning" : "warnings"}`}
            {state.partial ? (fr ? " dans la partie gratuite" : " in the free part") : ""}
          </p>
          <div className="as-row">
            <button
              type="button"
              className="as-button as-button-main"
              disabled={disabled}
              onClick={() =>
                onAsk(
                  fr
                    ? "Expliquez ce rapport et dites-moi par quoi commencer."
                    : "Explain this report and tell me where to start.",
                  { kind: "report", auditId: state.auditId }
                )
              }
            >
              {fr ? "Expliquer ce rapport" : "Explain this report"}
            </button>
            <Link to={`/app/scan?audit=${encodeURIComponent(state.auditId)}`} className="as-button">
              {fr ? "Ouvrir le rapport" : "Open the report"}
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </>
      ) : (
        <>
          {state.error ? (
            <p className="as-error" role="alert">
              {state.error}
            </p>
          ) : null}
          <div className="as-row">
            <button
              type="button"
              className="as-button as-button-go"
              disabled={disabled}
              onClick={() => void launch()}
            >
              {state.error
                ? fr
                  ? "Réessayer"
                  : "Try again"
                : fr
                  ? "Lancer le scan"
                  : "Start the scan"}
            </button>
            <small>{costText(action.quota, fr)}</small>
          </div>
        </>
      )}
    </section>
  );
}

function ScanProgress({
  steps,
  view,
  fr,
}: {
  steps: readonly ScanStep[];
  view: ScanView | null;
  fr: boolean;
}) {
  const current = steps.at(-1);
  const done = steps.filter((step) => step.status === "done").length;
  const label = current ? (fr ? current.label : (current.en?.label ?? current.label)) : null;
  return (
    <div className="as-scan-live">
      {view ? (
        <img
          src={view.picture}
          alt={fr ? "La page vue par le navigateur" : "The page as the browser sees it"}
          data-device={view.device}
        />
      ) : null}
      <p role="status">
        <Loader2 size={15} className="as-spin" aria-hidden="true" />
        <span>{label?.trim() ?? (fr ? "Ouverture de la page" : "Opening the page")}</span>
      </p>
      <small>
        {fr
          ? `${done} ${done > 1 ? "étapes terminées" : "étape terminée"}. Restez sur cette page pour suivre le scan.`
          : `${done} ${done === 1 ? "step" : "steps"} done. Stay on this page to follow the scan.`}
      </small>
    </div>
  );
}

function FollowUpAction({
  action,
  workspaceId,
  fr,
}: {
  action: Extract<AssistantAction, { kind: "remediation" }>;
  workspaceId: string;
  fr: boolean;
}) {
  const [state, setState] = useState<"ready" | "busy" | "open">("ready");
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    setState("busy");
    setError(null);
    try {
      await apiFetch("/api/v1/remediations", {
        method: "POST",
        body: { workspaceId, analysisId: action.analysisId, findingKey: action.findingKey },
      });
      setState("open");
      announceDataChanged();
    } catch (caught) {
      // Someone opened it already: what the person wanted exists.
      if ((caught as ApiError).code === "remediation_exists") {
        setState("open");
        return;
      }
      setState("ready");
      setError(errorText(caught, fr));
    }
  };

  return (
    <li>
      {isModule(action.module) ? <ModuleShape module={action.module} size={14} /> : null}
      <span>{action.title}</span>
      {state === "open" ? (
        <Link to="/app/remediations" className="as-button">
          <Check size={15} aria-hidden="true" />
          {fr ? "Suivi ouvert" : "Follow-up open"}
        </Link>
      ) : (
        <button
          type="button"
          className="as-button"
          disabled={state === "busy"}
          aria-label={`${fr ? "Ouvrir un suivi" : "Open a follow-up"} : ${action.title}`}
          onClick={() => void open()}
        >
          {state === "busy" ? (
            <Loader2 size={15} className="as-spin" aria-hidden="true" />
          ) : (
            <ListChecks size={15} aria-hidden="true" />
          )}
          {fr ? "Ouvrir un suivi" : "Open a follow-up"}
        </button>
      )}
      {error ? (
        <p className="as-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}
