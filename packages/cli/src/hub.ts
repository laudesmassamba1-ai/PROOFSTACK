/**
 * `proofcore` with no arguments: the hub.
 *
 * A developer who opens a terminal should not have to memorise twenty commands. The hub is
 * one prompt, one readline, and a `/help` that lists what exists — the same shape as the
 * coding CLIs people already use. Everything it runs is the ordinary command: no second
 * implementation, no hidden behaviour, identical exit codes.
 *
 * The parser is pure and exported so the mapping from a typed line to an action can be
 * tested without a terminal.
 */

import { tr } from "./lang.js";

/**
 * The views of the full-screen hub. `console` is where a command writes its output: it is
 * not in `HUB_VIEWS` because nobody navigates to it — it opens when a command runs.
 */
export type HubView = "home" | "board" | "activity" | "sync" | "account" | "manual" | "console";

export type HubAction =
  | { kind: "empty" }
  | { kind: "exit" }
  | { kind: "help" }
  | { kind: "history" }
  | { kind: "view"; view: HubView; fallback: string[] }
  | { kind: "dispatch"; argv: string[] }
  | { kind: "agent"; prompt: string }
  | { kind: "unknown"; command: string };

/** Slash commands, mapped to the CLI argv they run. `args` is for `/help` only. */
export type HubGroup = "Agent" | "Modules" | "Audits" | "Code" | "Account" | "Session";

export const HUB_COMMANDS: {
  command: string;
  args: string;
  description: string;
  group: HubGroup;
}[] = [
  {
    group: "Session",
    command: "/help",
    args: "",
    description: tr("la liste des commandes", "this list"),
  },
  { group: "Session", command: "/home", args: "", description: tr("accueil", "mission control") },
  {
    group: "Session",
    command: "/activity",
    args: "",
    description: tr("dernier résultat", "last run and activity"),
  },
  {
    group: "Session",
    command: "/history",
    args: "",
    description: tr("commandes de cette session", "commands from this session"),
  },
  {
    group: "Account",
    command: "/update",
    args: "[--yes]",
    description: tr(
      "installer la dernière version",
      "check the release manifest and replace this binary"
    ),
  },
  {
    group: "Account",
    command: "/whoami",
    args: "",
    description: tr("compte et modèle utilisés", "account and model in use"),
  },
  {
    group: "Account",
    command: "/login",
    args: "",
    description: tr("se connecter par le navigateur", "sign in through the browser"),
  },
  {
    group: "Account",
    command: "/logout",
    args: "",
    description: tr("se déconnecter", "remove the stored session"),
  },
  {
    group: "Agent",
    command: "/agent",
    args: tr("<demande>", "<prompt>"),
    description: tr("l'agent lit, modifie et teste le code", "coding agent: reads, edits, runs"),
  },
  {
    group: "Agent",
    command: "/serve",
    args: "[--port 7317]",
    description: tr("agent dans le navigateur", "local agent + page, synced to the account"),
  },
  {
    group: "Account",
    command: "/projects",
    args: "",
    description: tr("vos projets", "projects in the signed-in workspace"),
  },
  {
    group: "Modules",
    command: "/modules",
    args: "",
    description: tr("modules prêts ou à relier", "list the six modules, wiring and commands"),
  },
  {
    group: "Modules",
    command: "/board",
    args: "",
    description: tr(
      "tableau des modules ; Entrée lance",
      "interactive module board; Enter runs the selection"
    ),
  },
  {
    group: "Modules",
    command: "/explain",
    args: tr("[contrôle]", "[control]"),
    description: tr(
      "comprendre et corriger un contrôle",
      "what a control establishes, what it exposes, how to fix it"
    ),
  },
  {
    group: "Modules",
    command: "/world",
    args: "[--only WORLD]",
    description: tr(
      "langues, appareils, données difficiles",
      "run WORLD locally in this repository"
    ),
  },
  {
    group: "Modules",
    command: "/flow",
    args: "[--only FLOW]",
    description: tr("paiement, webhooks, commandes", "run FLOW locally in this repository"),
  },
  {
    group: "Modules",
    command: "/module",
    args: "world|flow|exit [args]",
    description: tr("lancer un seul module", "run one core module locally"),
  },
  {
    group: "Modules",
    command: "/fail",
    args: "<url>",
    description: tr("sécurité d'une adresse", "run the FAIL security audit locally"),
  },
  {
    group: "Modules",
    command: "/clean",
    args: "<url>",
    description: tr("interface d'une adresse", "run the CLEAN interface audit locally"),
  },
  {
    group: "Audits",
    command: "/test",
    args: "[--module flow] [--only id]",
    description: tr("lancer WORLD · FLOW · EXIT", "run WORLD · FLOW · EXIT"),
  },
  {
    group: "Audits",
    command: "/audit",
    args: "fail|clean <url>",
    description: tr("audit sécurité ou interface", "security or UI-quality audit"),
  },
  {
    group: "Audits",
    command: "/report",
    args: "",
    description: tr("relire le dernier résultat", "last run report"),
  },
  {
    group: "Code",
    command: "/tools",
    args: "",
    description: tr("outils de l'agent", "every agent tool and where it lives"),
  },
  {
    group: "Code",
    command: "/index",
    args: "",
    description: tr("préparer la recherche", "build the semantic index"),
  },
  {
    group: "Code",
    command: "/search",
    args: tr("<idée>", "<query>"),
    description: tr("chercher par sens", "concept search over the index"),
  },
  {
    group: "Code",
    command: "/map",
    args: tr("[dossier]", "[dir]"),
    description: tr("schéma des dépendances", "architecture as a Mermaid graph"),
  },
  {
    group: "Code",
    command: "/devtools",
    args: "<url>",
    description: tr("console, réseau, accessibilité", "console, network, DOM, a11y"),
  },
  {
    group: "Code",
    command: "/debug",
    args: tr("<fichier> --line <n>", "<file> --line <n>"),
    description: tr("point d'arrêt et variables", "breakpoints and real scopes"),
  },
  {
    group: "Code",
    command: "/svg",
    args: tr("<nom>", "<name>"),
    description: tr("icône SVG", "deterministic icon"),
  },
  {
    group: "Account",
    command: "/account",
    args: "",
    description: tr("compte, offre et modèle", "account, plan and model"),
  },
  {
    group: "Account",
    command: "/sync",
    args: "",
    description: tr("état de l'envoi ; /sync now envoie", "sync status; /sync now uploads"),
  },
  {
    group: "Account",
    command: "/billing",
    args: "",
    description: tr("offre, places et consommation", "plan, seats and usage"),
  },
  {
    group: "Session",
    command: "/clear",
    args: "",
    description: tr("vider l'écran", "clear the screen"),
  },
  {
    group: "Session",
    command: "/copy",
    args: "",
    description: tr("copier le texte de la console", "copy the console text to the clipboard"),
  },
  { group: "Session", command: "/exit", args: "", description: tr("quitter", "leave the hub") },
];

/** `/billing` is a web page, not an API read: the hub opens it instead of guessing. */
const WEB_ONLY: Record<string, string> = {
  "/billing": "/app/billing",
};

const ALIASES: Record<string, string[]> = {
  "/help": [],
  "/?": [],
  "/history": [],
  "/whoami": ["whoami"],
  "/agent": ["agent"],
  "/serve": ["serve"],
  "/login": ["login"],
  "/logout": ["logout"],
  "/projects": ["projects"],
  "/modules": ["modules"],
  "/explain": ["explain"],
  "/module": ["module"],
  "/world": ["test", "--module", "world"],
  "/flow": ["test", "--module", "flow"],
  "/fail": ["fail"],
  "/clean": ["clean"],
  "/test": ["test"],
  "/audit": ["audit"],
  "/scan": ["scan"],
  "/report": ["report"],
  "/tools": ["tools"],
  "/index": ["index"],
  "/search": ["search"],
  "/map": ["map"],
  "/devtools": ["devtools"],
  "/debug": ["debug"],
  "/svg": ["svg"],
  "/update": ["update"],
};

/** Splits a command line, honouring double quotes so `/search "a b"` stays one argument. */
export function splitArgs(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of input.trim()) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && /\s/.test(char)) {
      if (current) parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * True when the text is an address, not a sentence.
 *
 * The home screen scans on Enter when the line looks like a site. A sentence still goes
 * to the agent: the two must not be confused, or "explique ce module" becomes a scan.
 */
export function normalizeUrl(text: string): string | null {
  const value = text.trim();
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\//i.test(value)) {
    return /^https?:\/\/[a-z0-9.-]+(:\d+)?([/?#].*)?$/i.test(value) ? value : null;
  }
  // Local targets the CLI is explicitly allowed to scan: localhost, loopback and IPv4.
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#].*)?$/i.test(value)) return `http://${value}`;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#].*)?$/.test(value)) return `http://${value}`;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#].*)?$/i.test(value)) return `https://${value}`;
  return null;
}

/** True when the text is an address, not a sentence. */
export function looksLikeUrl(text: string): boolean {
  return normalizeUrl(text) !== null;
}

export function parseHubLine(rawLine: string): HubAction {
  const line = rawLine.trim();
  if (!line) return { kind: "empty" };
  if (line === "exit" || line === "quit" || line === "/exit" || line === "/quit") {
    return { kind: "exit" };
  }
  if (line === "?") return { kind: "help" };
  if (line === "/history") return { kind: "history" };
  if (!line.startsWith("/")) {
    // Anything that is not a command is a request for the agent, which is what a person
    // typing a sentence into a coding CLI expects.
    return { kind: "agent", prompt: line };
  }
  const [head, ...rest] = splitArgs(line);
  const command = (head ?? "").toLowerCase();
  if (command === "/help" || command === "/?" || command === "?") return { kind: "help" };
  if (command === "/clear") return { kind: "dispatch", argv: ["__clear__"] };
  if (command === "/copy") return { kind: "dispatch", argv: ["__copy__"] };
  if (command === "/home") return { kind: "view", view: "home", fallback: [] };
  if (command === "/board") {
    return { kind: "view", view: "board", fallback: ["modules"] };
  }
  if (command === "/activity") return { kind: "view", view: "activity", fallback: ["report"] };
  if (command === "/account") return { kind: "view", view: "account", fallback: ["whoami"] };
  if (command === "/manual") return { kind: "view", view: "manual", fallback: [] };
  if (command === "/sync") {
    return rest.length === 0
      ? { kind: "view", view: "sync", fallback: [] }
      : { kind: "dispatch", argv: ["sync", ...rest] };
  }
  const argv = ALIASES[command];
  if (!argv) return { kind: "unknown", command };
  return { kind: "dispatch", argv: [...argv, ...rest] };
}

/** Local views, used by the command palette and the sidebar. */
export const HUB_VIEWS: { id: HubView; label: string; description: string }[] = [
  {
    id: "home",
    label: tr("Accueil", "Home"),
    description: tr(
      "état, modules et raccourcis",
      "mission control: status, modules and shortcuts"
    ),
  },
  {
    id: "board",
    label: tr("Modules", "Module board"),
    description: tr("lancer WORLD · FLOW · EXIT", "run WORLD · FLOW · EXIT from one board"),
  },
  {
    id: "activity",
    label: tr("Résultats", "Activity"),
    description: tr(
      "dernier résultat, module par module",
      "the last run and its per-module totals"
    ),
  },
  {
    id: "sync",
    label: tr("Envoi", "Sync"),
    description: tr("envoi des résultats au compte", "cloud, token and report upload state"),
  },
  {
    id: "account",
    label: tr("Compte", "Account"),
    description: tr("session, offre, espace et modèle", "session, plan, workspace and model"),
  },
  {
    id: "manual",
    label: tr("Manuel", "Manual"),
    description: tr(
      "démarrer, scanner, souris, touches, résultats",
      "guided manual: start, scan, mouse, keys, results"
    ),
  },
];

/** The web page a hub command opens, when the command is a page rather than a CLI verb. */
export function hubWebPath(command: string): string | undefined {
  return WEB_ONLY[command.toLowerCase()];
}

/** `❯` in the colour of the brand, preceded by the workspace name. */
export const PROMPT = "\u001b[38;5;79m❯\u001b[0m ";

export interface HubIo {
  /** Returns null on end of input. */
  ask(prompt: string): Promise<string | null>;
  write(text: string): void;
}

export interface HubDeps {
  dispatch: (argv: string[]) => Promise<number>;
  agent: (prompt: string) => Promise<number>;
  help: () => void;
  openWeb: (path: string) => void;
  clear: () => void;
  onError: (message: string) => void;
}

export async function runHub(io: HubIo, deps: HubDeps): Promise<number> {
  for (;;) {
    const line = await io.ask(PROMPT);
    if (line === null) return 0;
    const action = parseHubLine(line);
    if (action.kind === "empty") continue;
    if (action.kind === "exit") return 0;
    if (action.kind === "help") {
      deps.help();
      continue;
    }
    if (action.kind === "history") {
      // The transcript belongs to the full-screen TUI; a pipe has no screen to show it on.
      io.write("Command history is available in the full-screen hub with ↑/↓.\n");
      continue;
    }
    if (action.kind === "view") {
      if (action.view === "sync") {
        io.write(
          "The sync panel is available in the full-screen hub. Use `proofcore sync` to upload.\n"
        );
      } else if (action.fallback.length > 0) {
        await deps.dispatch(action.fallback);
      } else {
        io.write("The mission-control view is available in the full-screen hub.\n");
      }
      continue;
    }
    if (action.kind === "unknown") {
      const webPath = hubWebPath(action.command);
      if (webPath) {
        deps.openWeb(webPath);
        io.write(`Opened ${webPath} in your browser.\n`);
        continue;
      }
      deps.onError(`Unknown command ${action.command}. Type /help for the list.`);
      continue;
    }
    if (action.kind === "agent") {
      await deps.agent(action.prompt);
      continue;
    }
    if (action.argv[0] === "__clear__") {
      deps.clear();
      continue;
    }
    try {
      // The ordinary command, with its real output and its real exit code.
      await deps.dispatch(action.argv);
    } catch (error) {
      deps.onError(error instanceof Error ? error.message : String(error));
    }
  }
}

/** The group a person reads; the id above stays the one the code compares. */
export function groupLabel(group: string): string {
  switch (group) {
    case "Audits":
      return tr("Vérifier", "Audits");
    case "Account":
      return tr("Compte", "Account");
    case "Views":
      return tr("Écrans", "Views");
    default:
      return group;
  }
}
