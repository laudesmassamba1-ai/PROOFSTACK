import { API_BASE } from "./api.js";
import type { AssistantContext } from "./assistant.js";
import type { AnyModule } from "./modules.js";

/**
 * One assistant turn, read as it happens.
 *
 * The server writes a step when a tool starts and when it ends. Nothing here invents one:
 * a line on screen is an event that was received. A server that answers in one piece (an
 * older one, a test double) still works, without the live steps.
 */

export type AssistantAction =
  | {
      kind: "scan";
      url: string;
      modules: AnyModule[] | null;
      projectId: string | null;
      quota: { free: boolean; remaining: number | null; limit: number | null };
    }
  | {
      kind: "remediation";
      analysisId: string;
      findingKey: string;
      module: string;
      title: string;
    }
  | { kind: "report"; auditId: string; url: string };

export interface LiveStep {
  tool: string;
  status: "running" | "done";
  summary?: string;
}

export type TurnPhase = "model" | "review" | "synthesis";

export interface TurnListener {
  onStep: (index: number, step: LiveStep) => void;
  onPhase: (phase: TurnPhase) => void;
}

export interface TurnReply<T> {
  ok: boolean;
  status: number;
  /** The answer, or the API's error envelope when `ok` is false. */
  data: T;
  /** The raw text of a refusal that was not JSON, for the message shown to the person. */
  raw: string;
}

/** Read the complete events out of a buffer; what is left waits for the next chunk. */
export function takeEvents(buffer: string): { events: Record<string, unknown>[]; rest: string } {
  const chunks = buffer.split("\n\n");
  const rest = chunks.pop() ?? "";
  const events = chunks.flatMap((chunk) => {
    const line = chunk.split("\n").find((entry) => entry.startsWith("data:"));
    if (!line) return [];
    try {
      const parsed: unknown = JSON.parse(line.slice(5));
      return typeof parsed === "object" && parsed !== null
        ? [parsed as Record<string, unknown>]
        : [];
    } catch {
      return [];
    }
  });
  return { events, rest };
}

export async function askAssistant<T extends object>(
  payload: unknown,
  listener: TurnListener
): Promise<TurnReply<T>> {
  const response = await fetch(`${API_BASE}/api/v1/ai/chat`, {
    method: "POST",
    credentials: "include",
    headers: { accept: "text/event-stream", "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const streamed = response.headers.get("content-type")?.includes("text/event-stream");
  if (!streamed || !response.body) {
    const raw = await response.text();
    let data = {} as T;
    try {
      data = JSON.parse(raw) as T;
    } catch {
      // A refusal from a proxy is not JSON: the status and the raw text say enough.
    }
    return { ok: response.ok, status: response.status, data, raw };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = takeEvents(buffer);
    buffer = rest;
    for (const event of events) {
      if (event.type === "tool" && typeof event.index === "number") {
        listener.onStep(event.index, {
          tool: String(event.tool ?? ""),
          status: event.status === "running" ? "running" : "done",
          ...(typeof event.summary === "string" ? { summary: event.summary } : {}),
        });
      } else if (event.type === "phase") {
        listener.onPhase(event.phase as TurnPhase);
      } else if (event.type === "error") {
        const { status, code, message, details } = event;
        return {
          ok: false,
          status: typeof status === "number" ? status : 500,
          data: { error: { code, message, details } } as unknown as T,
          raw: "",
        };
      } else if (event.type === "result") {
        return { ok: true, status: 200, data: event.data as T, raw: "" };
      }
    }
  }
  // The connection closed before the answer: the caller says so, nothing is made up.
  throw new Error("assistant_stream_incomplete");
}

// ------------------------------------------------------------------- words

type Copy = { fr: string; en: string };

/** What a tool does, in words. A tool missing here is shown by its technical name. */
const TOOL_WORDS: Record<string, Copy> = {
  latest_report: { fr: "Dernier rapport", en: "Latest report" },
  correction_order: { fr: "Ordre de correction", en: "Correction order" },
  propose_scan: { fr: "Préparation du scan", en: "Scan setup" },
  compare_analyses: { fr: "Comparaison de deux rapports", en: "Comparison of two reports" },
  analysis_findings: { fr: "Points du rapport", en: "Report findings" },
  analysis_details: { fr: "Détail de l'analyse", en: "Analysis details" },
  finding_details: { fr: "Détail d'un point", en: "Finding details" },
  list_analyses: { fr: "Analyses de l'espace", en: "Workspace analyses" },
  list_projects: { fr: "Vos sites", en: "Your sites" },
  list_remediations: { fr: "Suivis de correction", en: "Correction follow-ups" },
  open_remediation: { fr: "Suivi de correction", en: "Correction follow-up" },
  verify_remediation: { fr: "Vérification d'une correction", en: "Fix verification" },
  generate_remediation: { fr: "Plan de correction", en: "Correction plan" },
  prepare_code_patch: { fr: "Proposition de correctif", en: "Patch proposal" },
  workspace_overview: { fr: "État de l'espace", en: "Workspace overview" },
  recent_runs: { fr: "Exécutions récentes", en: "Recent runs" },
  recent_findings: { fr: "Échecs récents", en: "Recent failures" },
  get_report: { fr: "Rapport d'exécution", en: "Run report" },
  analyze_run: { fr: "Lecture d'une exécution", en: "Run reading" },
  module_status: { fr: "État des contrôles", en: "Module status" },
  module_config: { fr: "Réglages d'un contrôle", en: "Module settings" },
  module_configure: { fr: "Changement de réglages", en: "Settings change" },
  module_run: { fr: "Exécution d'un contrôle", en: "Module run" },
  site_audit: { fr: "Lecture du site", en: "Site audit" },
  fail_scan: { fr: "Contrôle de sécurité", en: "Security check" },
  clean_audit: { fr: "Contrôle de qualité", en: "Quality check" },
  project_code: { fr: "Code du projet", en: "Project code" },
  read_repo: { fr: "Lecture d'un dépôt", en: "Repository reading" },
  fetch_web: { fr: "Lecture d'une page", en: "Page reading" },
  browse_url: { fr: "Page ouverte au navigateur", en: "Page opened in a browser" },
  probe_url: { fr: "Réponse d'une adresse", en: "Address response" },
  browser_open: { fr: "Navigateur ouvert", en: "Browser opened" },
  browser_act: { fr: "Geste dans le navigateur", en: "Browser gesture" },
  browser_read: { fr: "Lecture du navigateur", en: "Browser reading" },
  remember: { fr: "Mémoire du projet", en: "Project memory" },
  make_chart: { fr: "Graphique", en: "Chart" },
  make_table: { fr: "Tableau", en: "Table" },
  make_layout: { fr: "Mise en page", en: "Layout" },
};

export function toolName(tool: string, fr: boolean): string {
  const words = TOOL_WORDS[tool];
  return words ? (fr ? words.fr : words.en) : tool;
}

/** A tool that answered with a refusal or an error measured nothing. */
export function stepFailed(summary: string | undefined): boolean {
  return /^(tool error|refusé|budget d'analyses|invalid|not confirmed)/i.test(summary ?? "");
}

export function phaseText(phase: TurnPhase | null, fr: boolean): string {
  if (phase === "review") return fr ? "Relecture de la réponse" : "Reviewing the answer";
  if (phase === "synthesis") return fr ? "Rédaction finale" : "Writing the final answer";
  return fr ? "Lecture de vos données" : "Reading your data";
}

/** Every action of a turn once, in the order the tools offered them. */
export function turnActions(
  trace: readonly { actions?: AssistantAction[] }[] | undefined
): AssistantAction[] {
  const seen = new Map<string, AssistantAction>();
  for (const step of trace ?? []) {
    for (const action of step.actions ?? []) {
      const key =
        action.kind === "scan"
          ? `scan:${action.url}:${action.modules?.join() ?? ""}`
          : action.kind === "report"
            ? `report:${action.auditId}`
            : `remediation:${action.analysisId}:${action.findingKey}`;
      seen.set(key, action);
    }
  }
  return [...seen.values()];
}

// -------------------------------------------------------------- suggestions

/** The report open on the scan screen is known by its scan id, not by its analysis. */
export type ScreenContext = AssistantContext | { kind: "report"; auditId: string };

/** What the address bar says about the object on screen. Identifiers only; the server checks. */
export function contextOfScreen(pathname: string, search: string): ScreenContext | null {
  const params = new URLSearchParams(search);
  const audit = pathname === "/app/scan" ? params.get("audit") : null;
  if (audit) return { kind: "report", auditId: audit };
  const project = /^\/app\/projects\/([^/]+)/.exec(pathname)?.[1];
  if (project) return { kind: "project", projectId: decodeURIComponent(project) };
  return null;
}

/** Questions that fit what the person is looking at. */
export function suggestionsFor(
  screen: { kind?: ScreenContext["kind"]; pathname?: string; hasReport?: boolean },
  fr: boolean
): string[] {
  const pick = (french: string[], english: string[]) => (fr ? french : english);
  switch (screen.kind) {
    case "finding":
      return pick(
        ["Expliquez ce point simplement", "Comment le corriger ?", "Ouvrez un suivi pour ce point"],
        ["Explain this point simply", "How do I fix it?", "Open a follow-up for this point"]
      );
    case "analysis":
    case "report":
      return pick(
        [
          "Expliquez ce rapport simplement",
          "Que corriger en premier ?",
          "Qu'est-ce qui a changé depuis le scan précédent ?",
          "Qu'est-ce qui n'a pas pu être testé ?",
        ],
        [
          "Explain this report simply",
          "What should I fix first?",
          "What changed since the previous scan?",
          "What could not be tested?",
        ]
      );
    case "module":
      return pick(
        [
          "Que vérifie ce contrôle ?",
          "Qu'a-t-il trouvé la dernière fois ?",
          "Préparez un scan avec ce contrôle seul",
        ],
        [
          "What does this module check?",
          "What did it find last time?",
          "Prepare a scan with this module only",
        ]
      );
    case "project":
      return pick(
        [
          "Où en est ce site ?",
          "Qu'est-ce qui a changé depuis le scan précédent ?",
          "Préparez un nouveau scan de ce site",
        ],
        [
          "Where does this site stand?",
          "What changed since the previous scan?",
          "Prepare a new scan of this site",
        ]
      );
  }
  if (screen.pathname === "/app/remediations") {
    return pick(
      ["Par quoi commencer ?", "Quelles corrections attendent une vérification ?"],
      ["Where should I start?", "Which fixes are waiting for a check?"]
    );
  }
  if (screen.hasReport === false) {
    return pick(
      ["Préparez un premier scan de mon site", "Que vérifie PROOFCORE ?"],
      ["Prepare a first scan of my site", "What does PROOFCORE check?"]
    );
  }
  return pick(
    [
      "Que dois-je corriger en premier ?",
      "Expliquez mon dernier rapport simplement",
      "Qu'est-ce qui n'a pas pu être testé ?",
    ],
    [
      "What should I fix first?",
      "Explain my latest report in plain words",
      "What could not be tested?",
    ]
  );
}

// ------------------------------------------------------------------ history

export type Period = "today" | "yesterday" | "week" | "older";

/** Which part of the history a conversation belongs to, in the reader's own days. */
export function periodOf(updatedAt: string, now: Date = new Date()): Period {
  const at = new Date(updatedAt);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (at.getTime() >= midnight) return "today";
  const days = Math.ceil((midnight - at.getTime()) / 86_400_000);
  return days <= 1 ? "yesterday" : days <= 7 ? "week" : "older";
}
