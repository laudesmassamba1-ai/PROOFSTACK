import { tr } from "./lang.js";

/**
 * The help.
 *
 * `proofcore help` answers one question — what do I type now — in one screen. The complete
 * list is `proofcore help --all`, and the options of a command are in `proofcore help
 * <command>`: a hundred lines printed after a typing mistake were read by nobody.
 */
export interface HelpPaint {
  bold: (text: string) => string;
  dim: (text: string) => string;
  accent: (text: string) => string;
}

export type HelpGroup = "scan" | "project" | "agent" | "account" | "code" | "tool";

interface HelpEntry {
  name: string;
  usage: string;
  summary: string;
  group: HelpGroup;
  options?: [string, string][];
  examples?: string[];
  notes?: string[];
}

function scanOptions(): [string, string][] {
  return [
    ["--crawl", tr("lire tout le site, pas seulement la page", "read the whole site")],
    ["--max-pages <n>", tr("limite de pages (2000 par défaut)", "page limit (default 2000)")],
    ["--max-depth <n>", tr("nombre de clics depuis la page de départ", "hops from the start URL")],
    ["--path-prefix </app>", tr("rester sous un chemin", "stay under one path")],
    [
      "--only <familles>",
      tr("fail, clean, flow, world, exit, offense", "fail, clean, flow, world, exit, offense"),
    ],
    ["--verbose", tr("montrer aussi les contrôles réussis", "also show the checks that passed")],
    [
      "--explain",
      tr("faire expliquer le résultat par votre IA", "have your AI explain the result"),
    ],
    [
      "--sync",
      tr("enregistrer le résultat dans votre compte", "record the result in your account"),
    ],
    ["--json", tr("résultat lisible par un programme", "machine-readable output")],
    [
      '--header "Nom: valeur"',
      tr("en-tête ajouté à la requête, répétable", "extra header, repeatable"),
    ],
    ['--cookie "nom=valeur"', tr("cookie envoyé, répétable", "cookie sent, repeatable")],
    [
      "--login-url <url>",
      tr("se connecter avant de scanner (compte de test)", "sign in first (use a test account)"),
    ],
    [
      "--login-email <email>",
      tr(
        "le mot de passe est demandé, ou lu dans PROOFCORE_LOGIN_PASSWORD",
        "password is prompted, or read from PROOFCORE_LOGIN_PASSWORD"
      ),
    ],
    ["--login-endpoint <url>", tr("adresse qui reçoit le formulaire", "URL the form posts to")],
    [
      "--login-verify <url>",
      tr("page privée qui prouve la connexion", "private page that proves the login worked"),
    ],
    [
      "--verify-token <jeton>",
      tr(
        "prouver que le site est à vous : débloque les emplacements exacts",
        "prove you own the site: unlocks exact locations"
      ),
    ],
  ];
}

export function helpEntries(): HelpEntry[] {
  return [
    {
      name: "scan",
      usage: "scan <url>",
      group: "scan",
      summary: tr(
        "analyser une page, ou tout le site avec --crawl",
        "check a page, or the whole site with --crawl"
      ),
      options: scanOptions(),
      examples: [
        "proofcore scan https://exemple.fr",
        "proofcore scan http://localhost:3000 --crawl",
        "proofcore scan https://exemple.fr --only fail,clean",
      ],
    },
    {
      name: "check",
      usage: "check <url>",
      group: "scan",
      summary: tr("sécurité et interface seulement", "security and interface only"),
      options: scanOptions(),
    },
    {
      name: "fail",
      usage: "fail <url>",
      group: "scan",
      summary: tr("sécurité seulement", "security only"),
    },
    {
      name: "clean",
      usage: "clean <url>",
      group: "scan",
      summary: tr("qualité de l'interface seulement", "interface quality only"),
    },
    {
      name: "explain",
      usage: tr("explain [contrôle]", "explain [check]"),
      group: "scan",
      summary: tr(
        "comprendre un contrôle et comment le corriger",
        "what a check means and how to fix it"
      ),
      examples: ["proofcore explain csp", "proofcore explain fail:hsts"],
    },
    {
      name: "crowd",
      usage: "crowd <url> --accounts f.csv",
      group: "scan",
      summary: tr(
        "simuler plusieurs visiteurs connectés sur votre site",
        "many signed-in visitors at once, on your site"
      ),
    },
    {
      name: "audit",
      usage: "audit fail|clean|interact <url>",
      group: "scan",
      summary: tr(
        "une seule famille, ou un parcours au clavier",
        "one family, or a keyboard walk-through"
      ),
    },
    {
      name: "init",
      usage: tr("init [nom] [--yes]", "init [name] [--yes]"),
      group: "project",
      summary: tr(
        "créer proofcore.config.ts, étape par étape",
        "create proofcore.config.ts, step by step"
      ),
      options: [
        [
          "--yes",
          tr("accepter les valeurs par défaut sans question", "accept the defaults without asking"),
        ],
      ],
    },
    {
      name: "doctor",
      usage: "doctor",
      group: "project",
      summary: tr(
        "vérifier la machine, la configuration et les branchements",
        "check the machine, the config and the wiring"
      ),
    },
    {
      name: "test",
      usage: "test",
      group: "project",
      summary: tr(
        "lancer les modules branchés sur votre application",
        "run the modules wired to your application"
      ),
      options: [
        ["-m, --module <ids>", "world, flow, exit"],
        [
          "--only <texte>",
          tr("seulement les cas dont le nom correspond", "only the cases whose name matches"),
        ],
        [
          "--profiles <ids>",
          tr("profils de langue, ex. fr-FR,fr-BJ", "locale profiles, e.g. fr-FR,fr-BJ"),
        ],
        ["--seed <n>", tr("rejouer exactement le même tirage", "replay exactly the same draw")],
        ["--format <formats>", "json, junit, html, text"],
        [
          "--out <dossier>",
          tr("dossier des rapports (.proofcore/reports)", "report folder (.proofcore/reports)"),
        ],
        ["--no-report", tr("ne pas écrire de fichier", "write no file")],
        ["--fail-on-warning", tr("sortir en 1 dès un avertissement", "exit 1 on any warning")],
        ["--verbose", tr("montrer tous les cas", "show every case")],
      ],
    },
    {
      name: "report",
      usage: "report [json|junit|html|text]",
      group: "project",
      summary: tr("relire le dernier résultat", "read the last result again"),
    },
    {
      name: "validate",
      usage: "validate",
      group: "project",
      summary: tr(
        "valider la configuration (0 valide, 2 invalide)",
        "validate the config (0 valid, 2 invalid)"
      ),
    },
    {
      name: "modules",
      usage: "modules",
      group: "project",
      summary: tr("voir quels modules sont prêts", "see which modules are ready"),
    },
    {
      name: "module",
      usage: "module <id> [options]",
      group: "project",
      summary: tr(
        "lancer un seul module (aussi : world, flow, exit)",
        "run one module (also: world, flow, exit)"
      ),
    },
    {
      name: "world",
      usage: "world",
      group: "project",
      summary: tr("langues, appareils et données difficiles", "locales, devices and hostile data"),
    },
    {
      name: "flow",
      usage: "flow",
      group: "project",
      summary: tr("paiement, webhooks et commandes", "checkout, webhooks and orders"),
    },
    {
      name: "exit",
      usage: "exit",
      group: "project",
      summary: tr("exports et réimports", "exports and re-imports"),
    },
    {
      name: "agent",
      usage: tr('agent "demande"', 'agent "request"'),
      group: "agent",
      summary: tr(
        "l'agent lit, modifie et teste votre code",
        "the agent reads, edits and tests your code"
      ),
      options: [
        [
          "--configure",
          tr(
            "choisir le modèle et la clé (gardés sur cette machine)",
            "pick the model and key (kept on this machine)"
          ),
        ],
        [
          "--effort low|medium|high",
          tr(
            "profondeur du travail et de la relecture",
            "how far a turn goes and how much it reviews"
          ),
        ],
        [
          "--yes",
          tr("accepter les modifications sans confirmation", "accept edits without confirmation"),
        ],
      ],
    },
    {
      name: "memory",
      usage: "memory [show|add|forget]",
      group: "agent",
      summary: tr("ce que l'agent retient du projet", "what the agent remembers about the project"),
    },
    {
      name: "serve",
      usage: "serve [--port 7317]",
      group: "agent",
      summary: tr("piloter l'agent depuis le navigateur", "drive the agent from the browser"),
    },
    {
      name: "ai",
      usage: "ai <status|tools|ask|agent>",
      group: "agent",
      summary: tr(
        "fournisseurs d'IA, serveurs MCP, agents externes",
        "AI providers, MCP servers, external agents"
      ),
    },
    {
      name: "mcp",
      usage: "mcp",
      group: "agent",
      summary: tr("offrir PROOFCORE à un client MCP", "serve PROOFCORE to an MCP client"),
    },
    {
      name: "login",
      usage: "login",
      group: "account",
      summary: tr("se connecter par le navigateur", "sign in through the browser"),
      options: [
        [
          "--device",
          tr(
            "afficher le code à saisir sur un autre appareil",
            "print the code to enter on another device"
          ),
        ],
        [
          "--interactive",
          tr("e-mail et mot de passe dans le terminal", "email and password in the terminal"),
        ],
        ["--api <url>", tr("utiliser un autre serveur", "use another server")],
      ],
    },
    {
      name: "logout",
      usage: "logout",
      group: "account",
      summary: tr("se déconnecter de cette machine", "sign out of this machine"),
    },
    {
      name: "whoami",
      usage: "whoami",
      group: "account",
      summary: tr("compte et modèle utilisés", "account and model in use"),
    },
    {
      name: "status",
      usage: "status",
      group: "account",
      summary: tr("offre, projets et derniers résultats", "plan, projects and latest results"),
    },
    {
      name: "projects",
      usage: "projects",
      group: "account",
      summary: tr("liste de vos projets", "your projects"),
    },
    {
      name: "sync",
      usage: "sync",
      group: "account",
      summary: tr(
        "envoyer le dernier résultat dans votre compte",
        "send the last result to your account"
      ),
    },
    {
      name: "config",
      usage: "config pull",
      group: "account",
      summary: tr(
        "récupérer la configuration faite sur le site",
        "fetch the config made on the website"
      ),
    },
    {
      name: "update",
      usage: "update",
      group: "account",
      summary: tr("installer la dernière version", "install the latest version"),
    },
    {
      name: "map",
      usage: tr("map [dossier]", "map [dir]"),
      group: "code",
      summary: tr("schéma des dépendances (Mermaid)", "dependency diagram (Mermaid)"),
    },
    {
      name: "index",
      usage: "index",
      group: "code",
      summary: tr("préparer la recherche dans le code", "prepare the code search"),
    },
    {
      name: "search",
      usage: tr('search "idée"', 'search "idea"'),
      group: "code",
      summary: tr("chercher par sens, après index", "search by meaning, after index"),
    },
    {
      name: "devtools",
      usage: "devtools <url>",
      group: "code",
      summary: tr(
        "console, réseau et accessibilité d'un vrai navigateur",
        "console, network and a11y from a real browser"
      ),
    },
    {
      name: "debug",
      usage: tr("debug <fichier> --line <n>", "debug <file> --line <n>"),
      group: "code",
      summary: tr("point d'arrêt et vraies variables", "breakpoint and real variables"),
    },
    {
      name: "complete",
      usage: tr("complete <fichier> --line <n>", "complete <file> --line <n>"),
      group: "code",
      summary: tr("complétion pour un éditeur", "completion for an editor"),
    },
    {
      name: "exec",
      usage: tr('exec "commande"', 'exec "command"'),
      group: "code",
      summary: tr("exécuter dans un conteneur isolé", "run inside an isolated container"),
    },
    {
      name: "svg",
      usage: tr("svg <nom>", "svg <name>"),
      group: "code",
      summary: tr("icône SVG", "SVG icon"),
    },
    {
      name: "tools",
      usage: "tools",
      group: "code",
      summary: tr("outils mis à disposition de l'agent", "tools available to the agent"),
    },
    {
      name: "app",
      usage: "app",
      group: "tool",
      summary: tr("ouvrir l'application dans sa fenêtre", "open the application in its window"),
    },
    {
      name: "ui",
      usage: "ui",
      group: "tool",
      summary: tr(
        "compte, projets et facturation en plein écran",
        "account, projects and billing, full screen"
      ),
    },
    {
      name: "manual",
      usage: "manual",
      group: "tool",
      summary: tr("manuel complet", "complete manual"),
    },
    {
      name: "help",
      usage: tr("help [commande]", "help [command]"),
      group: "tool",
      summary: tr("cette aide", "this help"),
    },
    {
      name: "version",
      usage: "version",
      group: "tool",
      summary: tr("numéro de version", "version number"),
    },
  ];
}

/** Spellings that run but do not need a line of their own in the help. */
const ALIASES = ["hub", "dashboard", "console"];

function groupTitle(group: HelpGroup): string {
  switch (group) {
    case "scan":
      return tr("Vérifier un site", "Check a site");
    case "project":
      return tr("Tester votre projet", "Test your project");
    case "agent":
      return tr("Agent et IA", "Agent and AI");
    case "account":
      return tr("Votre compte", "Your account");
    case "code":
      return tr("Explorer le code", "Explore the code");
    default:
      return tr("Outils", "Tools");
  }
}

function row(left: string, right: string, paint: HelpPaint, width = 34): string {
  return `  ${paint.accent(left.padEnd(width))} ${paint.dim(right)}`;
}

export function exitCodeLine(): string {
  return tr(
    "codes de sortie : 0 rien à corriger · 1 défaut trouvé · 2 erreur · 3 annulé · 64 commande mal écrite",
    "exit codes: 0 nothing to fix · 1 defect found · 2 error · 3 cancelled · 64 mistyped command"
  );
}

function header(version: string, paint: HelpPaint): string[] {
  return [
    `${paint.bold(paint.accent("PROOFCORE"))} ${paint.dim(version)}`,
    tr(
      "Vérifie un site ou une application, et dit quoi corriger.",
      "Checks a site or an application, and says what to fix."
    ),
  ];
}

/** One screen: what to type first. */
export function shortHelp(version: string, paint: HelpPaint, signedIn: boolean): string[] {
  const pick = (names: string[]) => {
    const entries = helpEntries();
    return names.flatMap((name) => {
      const entry = entries.find((item) => item.name === name);
      return entry ? [row(entry.usage, entry.summary, paint)] : [];
    });
  };
  return [
    ...header(version, paint),
    "",
    paint.bold(tr("Commencer", "Start here")),
    row(
      "proofcore scan https://exemple.fr",
      tr("vérifier une page, sans rien configurer", "check a page, nothing to set up"),
      paint
    ),
    row("proofcore", tr("ouvrir la console interactive", "open the interactive console"), paint),
    "",
    paint.bold(tr("Tester votre projet", "Test your project")),
    ...pick(["init", "doctor", "test", "report"]),
    "",
    paint.bold(tr("Agent", "Agent")),
    ...pick(["agent"]),
    "",
    paint.bold(tr("Votre compte", "Your account")),
    ...pick(signedIn ? ["status", "sync", "update"] : ["login", "update"]),
    "",
    `${tr("Une commande en détail", "One command in detail")}  ${paint.accent("proofcore help scan")}`,
    `${tr("Toutes les commandes", "Every command")}      ${paint.accent("proofcore help --all")}`,
    paint.dim(exitCodeLine()),
  ];
}

/** Every command, grouped by what the person wants to do. */
export function fullHelp(version: string, paint: HelpPaint): string[] {
  const lines = [...header(version, paint), ""];
  const entries = helpEntries();
  for (const group of ["scan", "project", "agent", "account", "code", "tool"] as const) {
    lines.push(paint.bold(groupTitle(group)));
    for (const entry of entries.filter((item) => item.group === group)) {
      lines.push(row(entry.usage, entry.summary, paint));
    }
    lines.push("");
  }
  lines.push(paint.bold(tr("Options communes", "Common options")));
  for (const [flag, text] of commonOptions()) lines.push(row(flag, text, paint));
  lines.push("", paint.dim(exitCodeLine()));
  return lines;
}

function commonOptions(): [string, string][] {
  return [
    ["--json", tr("résultat lisible par un programme", "machine-readable output")],
    ["--quiet, -q", tr("n'afficher que les erreurs", "errors only")],
    ["--verbose", tr("tout montrer", "show everything")],
    ["--no-color", tr("sans couleur", "no colour")],
    ["--cwd <dossier>", tr("travailler dans un autre dossier", "work in another folder")],
    ["PROOFCORE_LANG=en", tr("passer l'affichage en anglais", "French: PROOFCORE_LANG=fr")],
  ];
}

/** The help of one command, or `null` when it does not exist. */
export function commandHelp(name: string, paint: HelpPaint): string[] | null {
  const entry = helpEntries().find((item) => item.name === name);
  if (!entry) return null;
  const lines = [
    `${paint.bold(`proofcore ${entry.usage}`)}`,
    entry.summary.charAt(0).toUpperCase() + entry.summary.slice(1),
  ];
  if (entry.options) {
    lines.push("", paint.bold("Options"));
    for (const [flag, text] of entry.options) lines.push(row(flag, text, paint, 26));
  }
  if (entry.examples) {
    lines.push("", paint.bold(tr("Exemples", "Examples")));
    for (const example of entry.examples) lines.push(`  ${paint.accent(example)}`);
  }
  return lines;
}

export function isKnownCommand(name: string): boolean {
  return ALIASES.includes(name) || helpEntries().some((entry) => entry.name === name);
}

/** Edit distance where swapping two neighbours costs one: "tset" is one slip from "test". */
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  const at = (i: number, j: number) => rows[i]?.[j] ?? 0;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, at(i - 2, j - 2) + 1);
      }
      const line = rows[i];
      if (line) line[j] = best;
    }
  }
  return at(a.length, b.length);
}

/** The command the person probably meant, or `null` when nothing is close enough. */
export function closestCommand(typed: string): string | null {
  const word = typed.toLowerCase();
  let best: { name: string; score: number } | null = null;
  for (const { name } of helpEntries()) {
    const score = name.startsWith(word) && word.length >= 3 ? 0.5 : distance(word, name);
    if (best === null || score < best.score) best = { name, score };
  }
  return best && best.score <= Math.max(1, Math.floor(word.length / 3)) ? best.name : null;
}
