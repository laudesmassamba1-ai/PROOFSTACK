import {
  FLOW_STEP_KINDS,
  type FlowStep,
  type FlowStepKind,
  validateFlowScenario,
} from "@proofcore/core";
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  Download,
  Globe,
  Keyboard,
  MessageSquare,
  MousePointerClick,
  MoveVertical,
  Play,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Save,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { ErrorState, Field, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch, clearApiCache } from "../../lib/api.js";
import { errorText } from "../../lib/errorText.js";
import { relativeTime } from "../../lib/format.js";
import { downloadText } from "../../lib/report-export.js";
import { useSession } from "../../lib/session.js";

/**
 * FLOW Studio.
 *
 * A scenario is written here, validated by the same function the runner uses, saved as a
 * definition, and executed in a real browser when this deployment has one. The screen never
 * claims a journey was tested because a page loaded: the report lists the steps that ran,
 * the ones that were skipped, and the ones that failed with what the browser observed.
 *
 * Without a browser binding the run is refused with the CLI alternative. That is not a
 * degraded mode dressed as success; it is the limit of this deployment, stated where the
 * button is.
 */

interface Scenario {
  id: string;
  name: string;
  target: string;
  steps: FlowStep[];
  updatedAt: string;
  lastRunAt: string | null;
  lastReport: ScenarioReport | null;
}

interface ScenarioFinding {
  id: string;
  status: "PASS" | "WARN" | "FAIL" | "SKIPPED";
  observed: string;
  why: string;
  reproduce?: string;
}

interface ScenarioReport {
  scenarioId: string;
  name: string;
  url: string;
  findings: ScenarioFinding[];
  stepsRun: number;
  stepsSkipped: number;
  durationMs: number;
  final: { url: string; title: string } | null;
}

interface Draft {
  id: string | null;
  name: string;
  target: string;
  steps: FlowStep[];
}

const KIND_LABEL: Record<FlowStepKind, { fr: string; en: string }> = {
  navigate: { fr: "Ouvrir une adresse", en: "Open an address" },
  click: { fr: "Cliquer", en: "Click" },
  type: { fr: "Remplir un champ", en: "Fill a field" },
  press: { fr: "Taper une touche", en: "Press a key" },
  scroll: { fr: "Défiler", en: "Scroll" },
  assert: { fr: "Vérifier un résultat", en: "Check a result" },
};

const KIND_ICON: Record<FlowStepKind, typeof Globe> = {
  navigate: Globe,
  click: MousePointerClick,
  type: TextCursorInput,
  press: Keyboard,
  scroll: MoveVertical,
  assert: CircleCheck,
};

/** The field a person fills first in each kind of step. */
const FIRST_FIELD: Record<FlowStepKind, string> = {
  navigate: "value",
  click: "target",
  type: "target",
  press: "value",
  scroll: "value",
  assert: "text",
};

/** Ids stay unique after a deletion: counting the steps gave two of them the same id. */
function nextStepId(steps: readonly FlowStep[]): string {
  const used = new Set(steps.map((step) => step.id));
  let number = steps.length + 1;
  while (used.has(`step-${number}`)) number += 1;
  return `step-${number}`;
}

function blankStep(kind: FlowStepKind, id: string, fr: boolean): FlowStep {
  switch (kind) {
    case "click":
      return { id, kind, label: fr ? "Cliquer sur …" : "Click …", target: "" };
    case "type":
      return { id, kind, label: fr ? "Remplir …" : "Fill …", target: "", value: "" };
    case "press":
      return { id, kind, label: fr ? "Taper Entrée" : "Press Enter", value: "Enter" };
    case "scroll":
      return { id, kind, label: fr ? "Défiler de 600 px" : "Scroll by 600 px", value: "600" };
    case "assert":
      return {
        id,
        kind,
        label: fr ? "La page contient …" : "The page contains …",
        expect: { textContains: "" },
      };
    default:
      return { id, kind, label: fr ? "Ouvrir la page" : "Open the page", value: "" };
  }
}

function emptyDraft(fr: boolean): Draft {
  return {
    id: null,
    name: "",
    target: "",
    steps: [blankStep("navigate", "step-1", fr), blankStep("assert", "step-2", fr)],
  };
}

/**
 * The validator speaks one language (codes); the screen speaks the reader's. Translating
 * here rather than in the shared module keeps the codes usable by the API and the CLI.
 */
const ISSUE_TEXT: Record<string, { fr: string; en: string }> = {
  invalid_name: { fr: "Donnez un nom au scénario.", en: "Give the scenario a name." },
  invalid_target: {
    fr: "Indiquez l'adresse complète, avec https://.",
    en: "Enter the full address, with https://.",
  },
  empty_steps: {
    fr: "Un scénario a besoin d'au moins une étape.",
    en: "A scenario needs at least one step.",
  },
  too_many_steps: { fr: "20 étapes au maximum.", en: "20 steps at most." },
  unknown_kind: { fr: "Type d'étape inconnu.", en: "Unknown step kind." },
  missing_label: { fr: "Donnez un libellé à l'étape.", en: "Give the step a label." },
  duplicate_id: { fr: "Deux étapes partagent le même identifiant.", en: "Two steps share an id." },
  missing_target: {
    fr: "Indiquez le texte exact affiché sur la page.",
    en: "Enter the exact text shown on the page.",
  },
  missing_value: {
    fr: "Indiquez l'adresse complète, avec https://.",
    en: "Enter the full address, with https://.",
  },
  invalid_key: {
    fr: "Un nom de touche est court : Enter, Tab, Escape.",
    en: "A key name is short.",
  },
  invalid_scroll: {
    fr: "Le défilement attend un nombre de pixels.",
    en: "Scroll expects a number of pixels.",
  },
  empty_expectation: {
    fr: "Indiquez un texte ou une adresse à retrouver.",
    en: "Enter a text or an address to look for.",
  },
};

function issueText(code: string, message: string, fr: boolean): string {
  return ISSUE_TEXT[code]?.[fr ? "fr" : "en"] ?? message;
}

const STATUS_TEXT: Record<string, { fr: string; en: string }> = {
  PASS: { fr: "conforme", en: "passed" },
  WARN: { fr: "vigilance", en: "warning" },
  FAIL: { fr: "échec", en: "failed" },
  SKIPPED: { fr: "non exécuté", en: "skipped" },
};

const TONE: Record<string, string> = {
  PASS: "app-badge app-badge-success",
  WARN: "app-badge app-badge-warning",
  FAIL: "app-badge app-badge-danger",
  SKIPPED: "app-badge",
};

export function FlowStudioPage() {
  const session = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const workspaceId = session.workspaceId;

  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(fr));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(emptyDraft(fr)));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<ApiError | Error | null>(null);
  /** Problems show after a first try to save, not on a form nobody has touched yet. */
  const [attempted, setAttempted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [report, setReport] = useState<{ report: ScenarioReport; analysisId: string } | null>(null);
  const [serverIssues, setServerIssues] = useState<
    { step?: number; code: string; message: string }[]
  >([]);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const body = await apiFetch<{ scenarios: Scenario[] }>(
        `/api/v1/flow/scenarios?workspaceId=${workspaceId}`
      );
      setScenarios(body.scenarios);
    } catch (caught) {
      setError(caught as Error);
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const validation = useMemo(() => validateFlowScenario(draft), [draft]);
  const shown = attempted && !validation.ok ? validation.issues : [];
  const fieldIssue = (code: string) => {
    const issue = shown.find((item) => item.step === undefined && item.code === code);
    return issue ? issueText(issue.code, issue.message, fr) : undefined;
  };
  const dirty = JSON.stringify(draft) !== saved;

  // Only state setters are read here, so the callback is stable across renders.
  const select = useCallback((scenario: Scenario) => {
    const next: Draft = {
      id: scenario.id,
      name: scenario.name,
      target: scenario.target,
      steps: scenario.steps,
    };
    setDraft(next);
    setSaved(JSON.stringify(next));
    setReport(
      scenario.lastReport && scenario.lastRunAt
        ? { report: scenario.lastReport, analysisId: "" }
        : null
    );
    setRunError(null);
    setServerIssues([]);
    setAttempted(false);
    setConfirmingDelete(false);
  }, []);

  /**
   * Open the first saved scenario once it arrives.
   *
   * Landing on an empty draft beside a saved scenario made the screen look as if the saved
   * steps had been lost. The draft is only replaced while it is untouched: a name typed
   * before the list loads must not be overwritten.
   */
  useEffect(() => {
    if (draft.id || dirty) return;
    const first = scenarios[0];
    if (first) select(first);
  }, [scenarios, draft.id, dirty, select]);

  function create() {
    const next = emptyDraft(fr);
    setDraft(next);
    setSaved(JSON.stringify(next));
    setReport(null);
    setRunError(null);
    setServerIssues([]);
    setAttempted(false);
    setConfirmingDelete(false);
  }

  /** The first "open" step follows the starting address until someone changes it by hand. */
  function setTarget(value: string) {
    setDraft((current) => ({
      ...current,
      target: value,
      steps: current.steps.map((step, at) =>
        at === 0 && step.kind === "navigate" && (step.value ?? "") === current.target
          ? { ...step, value }
          : step
      ),
    }));
  }

  function patchStep(index: number, change: Partial<FlowStep>) {
    setDraft((current) => ({
      ...current,
      steps: current.steps.map((step, at) => (at === index ? { ...step, ...change } : step)),
    }));
  }

  function patchExpect(index: number, key: "urlContains" | "textContains", value: string) {
    patchStep(index, { expect: { ...draft.steps[index]?.expect, [key]: value } });
  }

  function move(index: number, by: -1 | 1) {
    const target = index + by;
    if (target < 0 || target >= draft.steps.length) return;
    setDraft((current) => {
      const steps = [...current.steps];
      const [moved] = steps.splice(index, 1);
      if (moved) steps.splice(target, 0, moved);
      return { ...current, steps };
    });
  }

  function removeStep(index: number) {
    setDraft((current) => ({
      ...current,
      steps: current.steps.filter((_, at) => at !== index),
    }));
  }

  function addStep(kind: FlowStepKind) {
    const at = draft.steps.length;
    setDraft((current) => ({
      ...current,
      steps: [...current.steps, blankStep(kind, nextStepId(current.steps), fr)],
    }));
    // The new step is ready to be filled in: no second click to reach its field.
    requestAnimationFrame(() =>
      document.getElementById(`flow-step-${at}-${FIRST_FIELD[kind]}`)?.focus()
    );
  }

  async function save() {
    if (!workspaceId || saving) return;
    setAttempted(true);
    if (!validation.ok) {
      requestAnimationFrame(() =>
        document
          .querySelector(".flow-studio [data-invalid]")
          ?.scrollIntoView({ block: "center", behavior: "auto" })
      );
      return;
    }
    setSaving(true);
    setServerIssues([]);
    try {
      const path = draft.id ? `/api/v1/flow/scenarios/${draft.id}` : "/api/v1/flow/scenarios";
      const body = await apiFetch<{ scenario: Scenario }>(path, {
        method: draft.id ? "PATCH" : "POST",
        body: { workspaceId, name: draft.name, target: draft.target, steps: draft.steps },
      });
      const next: Draft = {
        id: body.scenario.id,
        name: body.scenario.name,
        target: body.scenario.target,
        steps: body.scenario.steps,
      };
      setDraft(next);
      setSaved(JSON.stringify(next));
      setAttempted(false);
      setScenarios((current) => {
        const others = current.filter((item) => item.id !== body.scenario.id);
        return [body.scenario, ...others];
      });
      clearApiCache();
    } catch (caught) {
      const api = caught as ApiError;
      const issues = (
        api.details as { issues?: { step?: number; code: string; message: string }[] } | undefined
      )?.issues;
      if (issues?.length) setServerIssues(issues);
      else setError(api);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft.id || !workspaceId) return;
    setSaving(true);
    try {
      await apiFetch(`/api/v1/flow/scenarios/${draft.id}?workspaceId=${workspaceId}`, {
        method: "DELETE",
      });
      setScenarios((current) => current.filter((item) => item.id !== draft.id));
      create();
      clearApiCache();
    } catch (caught) {
      setError(caught as Error);
    } finally {
      setSaving(false);
    }
  }

  async function run() {
    if (!draft.id || !workspaceId || running) return;
    setRunning(true);
    setRunError(null);
    setReport(null);
    try {
      const body = await apiFetch<{ report: ScenarioReport; analysisId: string }>(
        `/api/v1/flow/scenarios/${draft.id}/run`,
        { method: "POST", body: { workspaceId } }
      );
      setReport(body);
      clearApiCache();
      await load();
    } catch (caught) {
      setRunError(caught as Error);
    } finally {
      setRunning(false);
    }
  }

  if (!workspaceId) return <Loading label={fr ? "Espace de travail…" : "Workspace…"} />;

  return (
    <div className="app-page flow-studio scr ws-enter">
      <PageHeader
        title={fr ? "Parcours" : "Journeys"}
        description={
          fr
            ? "Décrivez ce que fait un visiteur, étape par étape. Un vrai navigateur rejoue le parcours et note ce qu'il voit."
            : "Describe what a visitor does, step by step. A real browser replays the journey and records what it sees."
        }
        actions={
          <Link
            className="app-btn"
            to={`/app/ai?context=module&module=flow&label=FLOW&prompt=${encodeURIComponent(
              fr
                ? "Propose un scénario FLOW à partir de mon objectif, valide-le avec validate_scenario, puis demande-moi confirmation avant de l'enregistrer."
                : "Propose a FLOW scenario from my goal, validate it with validate_scenario, then ask for my confirmation before saving it."
            )}`}
          >
            <MessageSquare size={16} />
            {fr ? "Créer avec l'assistant" : "Create with the assistant"}
          </Link>
        }
      />

      <div className="flow-layout" data-saved={scenarios.length > 0 ? "true" : undefined}>
        {scenarios.length > 0 ? (
          <aside className="flow-list" aria-label={fr ? "Parcours enregistrés" : "Saved journeys"}>
            <div className="flow-list-head">
              <h2>{fr ? "Enregistrés" : "Saved"}</h2>
              <button
                type="button"
                className="ws-icon"
                onClick={create}
                aria-label={fr ? "Nouveau parcours" : "New journey"}
                title={fr ? "Nouveau parcours" : "New journey"}
              >
                <Plus size={18} aria-hidden />
              </button>
            </div>
            <ul className="flow-list-items">
              {scenarios.map((scenario) => (
                <li key={scenario.id}>
                  <button
                    type="button"
                    className={`flow-list-item ${draft.id === scenario.id ? "is-active" : ""}`}
                    aria-current={draft.id === scenario.id}
                    onClick={() => select(scenario)}
                  >
                    <span className="flow-list-name">{scenario.name}</span>
                    <span className="flow-list-meta">
                      {scenario.steps.length} {fr ? "étapes" : "steps"},{" "}
                      {scenario.lastRunAt
                        ? `${fr ? "exécuté" : "run"} ${relativeTime(scenario.lastRunAt)}`
                        : fr
                          ? "jamais exécuté"
                          : "never run"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}

        <section className="flow-editor" aria-labelledby="flow-editor-title">
          <header className="flow-editor-head">
            <div>
              <h2 id="flow-editor-title" className="flow-editor-title">
                {draft.name || (fr ? "Nouveau parcours" : "New journey")}
              </h2>
              <p className="flow-dirty" aria-live="polite">
                {loading
                  ? fr
                    ? "Chargement…"
                    : "Loading…"
                  : dirty
                    ? fr
                      ? "Modifications non enregistrées"
                      : "Unsaved changes"
                    : draft.id
                      ? fr
                        ? "Enregistré"
                        : "Saved"
                      : fr
                        ? "Pas encore enregistré"
                        : "Not saved yet"}
              </p>
            </div>
            <div className="flow-editor-actions">
              {draft.id ? (
                <button
                  type="button"
                  className="app-btn"
                  onClick={() => (confirmingDelete ? void remove() : setConfirmingDelete(true))}
                  onBlur={() => setConfirmingDelete(false)}
                  disabled={saving}
                >
                  <Trash2 size={16} />{" "}
                  {confirmingDelete
                    ? fr
                      ? "Confirmer la suppression"
                      : "Confirm deletion"
                    : fr
                      ? "Supprimer"
                      : "Delete"}
                </button>
              ) : null}
              {draft.id ? (
                <button
                  type="button"
                  className={`app-btn ${dirty ? "" : "app-btn-primary"}`}
                  onClick={run}
                  disabled={running || dirty}
                  title={
                    dirty
                      ? fr
                        ? "Enregistrez avant d'exécuter"
                        : "Save before running"
                      : undefined
                  }
                >
                  {running ? <RefreshCw size={16} className="animate-spin" /> : <Play size={16} />}
                  {running ? (fr ? "Exécution…" : "Running…") : fr ? "Exécuter" : "Run"}
                </button>
              ) : null}
              {dirty || !draft.id ? (
                <button
                  type="button"
                  className="app-btn app-btn-primary"
                  onClick={save}
                  disabled={saving || !dirty}
                >
                  {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                  {fr ? "Enregistrer" : "Save"}
                </button>
              ) : null}
            </div>
          </header>

          {error ? <ErrorState error={error} onRetry={() => void load()} /> : null}

          <div className="flow-fields">
            <Field
              label={fr ? "Nom du parcours" : "Journey name"}
              htmlFor="flow-name"
              error={fieldIssue("invalid_name")}
            >
              <input
                id="flow-name"
                className="app-input"
                aria-invalid={fieldIssue("invalid_name") ? true : undefined}
                data-invalid={fieldIssue("invalid_name") ? "" : undefined}
                value={draft.name}
                maxLength={80}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder={fr ? "Parcours d'achat" : "Checkout journey"}
              />
            </Field>
            <Field
              label={fr ? "Adresse de départ" : "Starting address"}
              htmlFor="flow-target"
              error={fieldIssue("invalid_target")}
            >
              <input
                id="flow-target"
                className="app-input"
                inputMode="url"
                aria-invalid={fieldIssue("invalid_target") ? true : undefined}
                data-invalid={fieldIssue("invalid_target") ? "" : undefined}
                value={draft.target}
                onChange={(event) => setTarget(event.target.value)}
                placeholder="https://exemple.com"
              />
            </Field>
          </div>

          {serverIssues.length > 0 ? (
            <div className="flow-issues" role="alert">
              <p className="flow-issues-title">
                {fr ? "Le serveur a refusé ce parcours :" : "The server refused this journey:"}
              </p>
              <ul>
                {serverIssues.map((issue, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the server list is replaced as a whole and never reordered or edited in place
                  <li key={`${issue.step ?? "s"}-${index}`}>
                    {issue.step !== undefined
                      ? `${fr ? "Étape" : "Step"} ${issue.step + 1} · `
                      : ""}
                    {issueText(issue.code, issue.message, fr)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <ol className="flow-steps">
            {draft.steps.map((step, index) => {
              const issues = shown.filter((issue) => issue.step === index);
              const Icon = KIND_ICON[step.kind];
              return (
                <li
                  key={step.id}
                  className="flow-step"
                  data-invalid={issues.length > 0 ? "" : undefined}
                >
                  <span className="flow-node" aria-hidden>
                    <Icon size={18} />
                  </span>
                  <fieldset>
                    <legend className="sr-only">
                      {fr ? "Étape" : "Step"} {index + 1}
                    </legend>
                    <header className="flow-step-head">
                      <select
                        className="app-select flow-step-kind"
                        aria-label={fr ? `Type de l'étape ${index + 1}` : `Step ${index + 1} kind`}
                        value={step.kind}
                        onChange={(event) =>
                          patchStep(index, { kind: event.target.value as FlowStepKind })
                        }
                      >
                        {FLOW_STEP_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {KIND_LABEL[kind][fr ? "fr" : "en"]}
                          </option>
                        ))}
                      </select>
                      <div className="flow-step-tools">
                        <button
                          type="button"
                          className="ws-icon"
                          aria-label={fr ? "Monter l'étape" : "Move step up"}
                          onClick={() => move(index, -1)}
                          disabled={index === 0}
                        >
                          <ArrowUp size={16} />
                        </button>
                        <button
                          type="button"
                          className="ws-icon"
                          aria-label={fr ? "Descendre l'étape" : "Move step down"}
                          onClick={() => move(index, 1)}
                          disabled={index === draft.steps.length - 1}
                        >
                          <ArrowDown size={16} />
                        </button>
                        <button
                          type="button"
                          className="ws-icon"
                          aria-label={fr ? "Supprimer l'étape" : "Delete step"}
                          onClick={() => removeStep(index)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </header>

                    <div className="flow-step-grid">
                      {step.kind === "click" || step.kind === "type" ? (
                        <Field
                          label={
                            fr
                              ? step.kind === "click"
                                ? "Bouton ou lien"
                                : "Champ"
                              : step.kind === "click"
                                ? "Button or link"
                                : "Field"
                          }
                          htmlFor={`flow-step-${index}-target`}
                          hint={
                            fr
                              ? "Le texte exact affiché sur la page."
                              : "The exact text shown on the page."
                          }
                        >
                          <input
                            id={`flow-step-${index}-target`}
                            className="app-input"
                            value={step.target ?? ""}
                            maxLength={160}
                            onChange={(event) => patchStep(index, { target: event.target.value })}
                          />
                        </Field>
                      ) : null}

                      {step.kind === "navigate" ? (
                        <Field
                          label={fr ? "Adresse à ouvrir" : "Address to open"}
                          htmlFor={`flow-step-${index}-value`}
                        >
                          <input
                            id={`flow-step-${index}-value`}
                            className="app-input"
                            inputMode="url"
                            value={step.value ?? ""}
                            onChange={(event) => patchStep(index, { value: event.target.value })}
                          />
                        </Field>
                      ) : null}

                      {step.kind === "type" ? (
                        <Field
                          label={fr ? "Texte saisi" : "Typed text"}
                          htmlFor={`flow-step-${index}-value`}
                        >
                          <input
                            id={`flow-step-${index}-value`}
                            className="app-input"
                            value={step.value ?? ""}
                            onChange={(event) => patchStep(index, { value: event.target.value })}
                          />
                        </Field>
                      ) : null}

                      {step.kind === "press" ? (
                        <Field label={fr ? "Touche" : "Key"} htmlFor={`flow-step-${index}-value`}>
                          <input
                            id={`flow-step-${index}-value`}
                            className="app-input"
                            value={step.value ?? "Enter"}
                            maxLength={20}
                            onChange={(event) => patchStep(index, { value: event.target.value })}
                          />
                        </Field>
                      ) : null}

                      {step.kind === "scroll" ? (
                        <Field
                          label={fr ? "Défilement (px)" : "Scroll (px)"}
                          htmlFor={`flow-step-${index}-value`}
                        >
                          <input
                            id={`flow-step-${index}-value`}
                            className="app-input"
                            inputMode="numeric"
                            value={step.value ?? "600"}
                            onChange={(event) => patchStep(index, { value: event.target.value })}
                          />
                        </Field>
                      ) : null}

                      {step.kind === "assert" ? (
                        <>
                          <Field
                            label={fr ? "L'adresse contient" : "Address contains"}
                            htmlFor={`flow-step-${index}-url`}
                          >
                            <input
                              id={`flow-step-${index}-url`}
                              className="app-input"
                              value={step.expect?.urlContains ?? ""}
                              onChange={(event) =>
                                patchExpect(index, "urlContains", event.target.value)
                              }
                            />
                          </Field>
                          <Field
                            label={fr ? "Le texte contient" : "Text contains"}
                            htmlFor={`flow-step-${index}-text`}
                          >
                            <input
                              id={`flow-step-${index}-text`}
                              className="app-input"
                              value={step.expect?.textContains ?? ""}
                              onChange={(event) =>
                                patchExpect(index, "textContains", event.target.value)
                              }
                            />
                          </Field>
                        </>
                      ) : null}

                      <Field
                        label={fr ? "Nom de l'étape" : "Step name"}
                        htmlFor={`flow-step-${index}-label`}
                      >
                        <input
                          id={`flow-step-${index}-label`}
                          className="app-input"
                          value={step.label}
                          maxLength={160}
                          onChange={(event) => patchStep(index, { label: event.target.value })}
                        />
                      </Field>
                    </div>

                    {step.kind === "click" || step.kind === "press" ? (
                      <label
                        className="flow-destructive"
                        htmlFor={`flow-step-${index}-destructive`}
                      >
                        <input
                          id={`flow-step-${index}-destructive`}
                          type="checkbox"
                          checked={step.destructive === true}
                          onChange={(event) =>
                            patchStep(index, { destructive: event.target.checked })
                          }
                        />
                        {fr
                          ? "Cette action paie, envoie ou supprime quelque chose. Elle ne s'exécute qu'avec votre autorisation."
                          : "This action pays, sends or deletes something. It only runs with your authorization."}
                      </label>
                    ) : null}

                    {issues.length > 0 ? (
                      <div role="alert">
                        {/* The alert lives on the wrapper: role="alert" on the list itself
                            removes its list role, and a <li> then has no list parent. */}
                        <ul className="flow-step-issues">
                          {issues.map((issue, at) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: validation issues of one step, recomputed as a whole and never reordered in place
                            <li key={at}>{issueText(issue.code, issue.message, fr)}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </fieldset>
                </li>
              );
            })}
            <li className="flow-step flow-step-new">
              <span className="flow-node" aria-hidden>
                <Plus size={18} />
              </span>
              <fieldset className="flow-add">
                <legend>{fr ? "Ajouter une étape" : "Add a step"}</legend>
                {FLOW_STEP_KINDS.map((kind) => {
                  const Icon = KIND_ICON[kind];
                  return (
                    <button
                      key={kind}
                      type="button"
                      className="app-btn"
                      onClick={() => addStep(kind)}
                    >
                      <Icon size={16} aria-hidden /> {KIND_LABEL[kind][fr ? "fr" : "en"]}
                    </button>
                  );
                })}
              </fieldset>
            </li>
          </ol>

          {shown.some(
            (issue) => issue.code === "empty_steps" || issue.code === "too_many_steps"
          ) ? (
            <p className="flow-issues" role="alert" data-invalid="">
              {fieldIssue("empty_steps") ?? fieldIssue("too_many_steps")}
            </p>
          ) : null}

          {runError ? (
            <div className="flow-run-unavailable" role="alert">
              <p>{errorText(runError, fr)}</p>
              <p className="ws-muted">{fr ? "Depuis votre terminal :" : "From your terminal:"}</p>
              <pre>
                <code>proofcore audit interact --url {draft.target || "https://exemple.com"}</code>
              </pre>
            </div>
          ) : null}

          {report ? (
            <section className="flow-report" aria-labelledby="flow-report-title">
              <header>
                <div>
                  <h2 id="flow-report-title">{fr ? "Dernière exécution" : "Last run"}</h2>
                  <p className="ws-muted">
                    {report.report.stepsRun} {fr ? "étapes exécutées" : "steps run"} ·{" "}
                    {report.report.stepsSkipped} {fr ? "ignorées" : "skipped"} ·{" "}
                    {Math.round(report.report.durationMs / 100) / 10} s
                  </p>
                </div>
                {report.analysisId ? (
                  <Link
                    className="app-btn app-btn-sm"
                    to={`/app/analyses?analysis=${report.analysisId}`}
                  >
                    {fr ? "Ouvrir l'analyse" : "Open the analysis"} <RouteIcon size={13} />
                  </Link>
                ) : null}
                <button
                  type="button"
                  className="app-btn app-btn-sm"
                  onClick={() => {
                    const stem = `proofcore-flow-${draft.id ?? "scenario"}`;
                    const payload = { scenario: draft, report: report.report };
                    downloadText(
                      `${stem}.json`,
                      JSON.stringify(payload, null, 2),
                      "application/json;charset=utf-8"
                    );
                    downloadText(
                      `${stem}.md`,
                      [
                        `# ${draft.name}`,
                        "",
                        `- Cible : ${draft.target}`,
                        `- Étapes : ${report.report.stepsRun} exécutées, ${report.report.stepsSkipped} ignorées`,
                        "",
                        ...report.report.findings.flatMap((finding) => [
                          `## ${finding.status} — ${finding.id}`,
                          "",
                          finding.observed,
                          "",
                          finding.why,
                          "",
                        ]),
                        ...(report.report.final
                          ? ["## Page finale", "", report.report.final.url]
                          : []),
                      ].join("\n"),
                      "text/markdown;charset=utf-8"
                    );
                  }}
                  aria-label={
                    fr ? "Télécharger le rapport du parcours" : "Download the journey report"
                  }
                >
                  <Download size={13} /> {fr ? "Télécharger" : "Download"}
                </button>
              </header>
              {report.report.final ? (
                <p className="flow-report-final">
                  {fr ? "Page finale" : "Final page"} : {report.report.final.url}
                </p>
              ) : null}
              <ul className="flow-findings ws-arrive">
                {report.report.findings.map((finding) => (
                  <li key={finding.id}>
                    <span className={TONE[finding.status] ?? "app-badge"}>
                      {STATUS_TEXT[finding.status]?.[fr ? "fr" : "en"] ?? finding.status}
                    </span>
                    <div>
                      <p>{finding.observed}</p>
                      <p className="text-muted">{finding.why}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {report && report.report.findings.length === 0 ? (
            <p className="flow-report-empty">
              {fr
                ? "Aucun constat : les étapes n'ont produit aucune observation."
                : "No finding: the steps produced no observation."}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
