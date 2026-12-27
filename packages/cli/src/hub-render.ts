import { groupLabel, HUB_COMMANDS, HUB_VIEWS } from "./hub.js";
import { padVisible, truncateVisible, visibleWidth, wrapAnsi } from "./hub-ansi.js";
import { bar, formatAge, formatElapsed } from "./hub-motion.js";
import type { HubModule, HubRunModule, HubSnapshot } from "./hub-state.js";
import { tr } from "./lang.js";

export interface HubTheme {
  dim: (text: string) => string;
  bold: (text: string) => string;
  accent: (text: string) => string;
  ok: (text: string) => string;
  warn: (text: string) => string;
  error: (text: string) => string;
  info: (text: string) => string;
  /** Five shades from base (0) to brightest (4), for the animated brand and bars. */
  shade?: (text: string, level: number) => string;
}

export interface PaletteItem {
  label: string;
  hint: string;
  command: string;
}

export interface PaletteSection {
  title: string;
  items: PaletteItem[];
}

type Tone = "ok" | "warn" | "error" | "accent" | "info" | "dim";

function paint(theme: HubTheme, tone: Tone, text: string): string {
  return theme[tone](text);
}

function heading(title: string, hint: string, theme: HubTheme): string {
  return `  ${theme.accent("◆")} ${theme.bold(title)}${hint ? `  ${theme.dim(hint)}` : ""}`;
}

function box(
  title: string,
  body: string[],
  width: number,
  theme: HubTheme,
  tone: Tone = "accent",
  tag = ""
): string[] {
  const inner = Math.max(4, width - 2);
  const label = ` ${truncateVisible(title, Math.max(1, inner - 2))} `;
  const right = tag ? ` ${truncateVisible(tag, Math.max(1, inner - 2))} ` : "";
  const fill = Math.max(0, inner - visibleWidth(label) - visibleWidth(right));
  const lines = [
    `${theme.dim("╭")}${paint(theme, tone, label)}${theme.dim("─".repeat(fill))}${tag ? paint(theme, tone, right) : ""}${theme.dim("╮")}`,
  ];
  for (const text of body) {
    lines.push(
      `${theme.dim("│")}${padVisible(` ${truncateVisible(text, inner - 1)}`, inner)}${theme.dim("│")}`
    );
  }
  lines.push(theme.dim(`╰${"─".repeat(inner)}╯`));
  return lines;
}

function formatWhen(value: string): string {
  if (!value) return tr("inconnu", "unknown");
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return formatAge(Math.max(0, Date.now() - time));
}

function runTone(status: string): Tone {
  if (status === "PASSED" || status === "COMPLETED") return "ok";
  if (status === "FAILED" || status === "ERROR") return "error";
  return "warn";
}

function moduleTone(module: HubModule): Tone {
  if (!module.enabled) return "dim";
  return module.ready ? "ok" : "warn";
}

function moduleState(module: HubModule): string {
  if (!module.enabled) return tr("inactif", "off");
  return module.ready ? tr("prêt", "ready") : tr("à relier", "needs config");
}

function moduleRun(snapshot: HubSnapshot, id: HubModule["id"]): HubRunModule | undefined {
  return snapshot.lastRun?.modules.find((entry) => entry.module === id);
}

/** Share of the measured controls that passed. Skipped controls are not counted either way. */
function passRatio(run: HubRunModule): number {
  const measured = run.passed + run.failed + run.warnings + run.errors;
  return measured > 0 ? run.passed / measured : 0;
}

function ratioTone(ratio: number): Tone {
  return ratio >= 0.9 ? "ok" : ratio >= 0.6 ? "warn" : "error";
}

/** "12 pass · 1 fail · 0 skip" in the colour of what it says. */
function runSummary(run: HubRunModule, theme: HubTheme): string {
  // Only counts that are not zero, plus the pass count: a zero on every line pushed the
  // one number that mattered off the right edge of a narrow card.
  const failed = run.failed + run.errors;
  const parts = [
    run.passed > 0
      ? theme.ok(`${run.passed} ${tr("réussis", "pass")}`)
      : theme.dim(tr("0 réussi", "0 pass")),
    run.warnings > 0 ? theme.warn(`${run.warnings} ${tr("à surveiller", "warn")}`) : null,
    failed > 0 ? theme.error(`${failed} ${tr("en échec", "fail")}`) : null,
    run.skipped > 0 ? theme.dim(`${run.skipped} ${tr("non testés", "skip")}`) : null,
  ].filter(Boolean);
  return parts.join(theme.dim(" · "));
}

function scoreLine(run: HubRunModule, width: number, theme: HubTheme): string {
  // A module whose cases were all skipped measured nothing: "0 %" would read as a failed
  // score when the truth is that there is no score at all.
  const measured = run.passed + run.failed + run.warnings + run.errors;
  if (measured === 0) return theme.dim(tr("rien de mesuré", "no control measured"));
  const ratio = passRatio(run);
  const cells = Math.max(6, Math.min(18, width - 8));
  return `${paint(theme, ratioTone(ratio), bar(ratio, cells))} ${theme.bold(`${Math.round(ratio * 100)}%`)}`;
}

function quickActions(theme: HubTheme): string[] {
  return [
    `  ${theme.accent("/board")} ${theme.dim(tr("choisir un module", "open the module board"))}    ${theme.accent("/test")} ${theme.dim(tr("tester le projet", "run WORLD · FLOW · EXIT"))}`,
    `  ${theme.accent("/agent")} ${theme.dim(tr("demander à l'agent", "ask the coding agent"))}      ${theme.accent("/sync")} ${theme.dim(tr("envoyer au compte", "cloud upload state"))}`,
    `  ${theme.accent("/manual")} ${theme.dim(tr("manuel guidé", "guided manual"))}          ${theme.accent("Ctrl+K")} ${theme.dim(tr("commandes", "command palette"))}       ${theme.accent("?")} ${theme.dim(tr("aide", "help"))}`,
  ];
}

/**
 * The first thing on the home screen: one address, one key.
 *
 * The hub used to open on a dashboard of modules and counts, which answered "what is the
 * state" before "what do I do". A person who wants to scan a site now sees the field, the
 * button and the sentence that says what to type. Everything else is below it.
 */
export function scanButton(): string {
  return tr("[ Vérifier ]", "[ Scan now ]");
}

export function renderScanPanel(buffer: string, width: number, theme: HubTheme): string[] {
  const url = buffer.trim();
  const field = url ? theme.bold(url) : theme.dim("https://exemple.fr");
  const lines = [
    "",
    heading(
      tr("VÉRIFIER UN SITE", "SCAN A SITE"),
      tr("tapez l'adresse, puis Entrée", "type the address, then press Enter"),
      theme
    ),
    `  ${theme.dim("URL")}  ${field}`,
    `  ${theme.accent(scanButton())}  ${theme.dim(tr("ou cliquez sur la ligne et tapez", "or click the URL line and type"))}`,
    "",
  ];
  return lines.map((line) => truncateVisible(line, width));
}

/** One line per module: what it is, where it stands, what to type. Cards cut every sentence. */
function moduleRow(
  module: HubModule,
  run: HubRunModule | undefined,
  width: number,
  theme: HubTheme
): string {
  const tone = moduleTone(module);
  const label = `  ${paint(theme, tone, tone === "dim" ? "○" : "●")} ${theme.bold(padVisible(module.label, 7))}`;
  const measured = run ? run.passed + run.failed + run.warnings + run.errors : 0;
  if (run && (measured > 0 || run.skipped > 0)) {
    const score =
      measured > 0 && width >= 64
        ? `${paint(theme, ratioTone(passRatio(run)), bar(passRatio(run), 10))}  `
        : "";
    return `${label} ${score}${runSummary(run, theme)}`;
  }
  if (module.action.kind === "prompt") {
    return `${label} ${theme.accent(padVisible(`/${module.id} <url>`, 14))} ${theme.dim(module.description)}`;
  }
  return `${label} ${paint(theme, tone, padVisible(moduleState(module), 14))} ${theme.dim(module.detail)}`;
}

export function renderHome(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const lines: string[] = [""];
  if (snapshot.configError && snapshot.config) {
    lines.push(
      ...box(
        tr("ERREUR DE CONFIGURATION", "CONFIG ERROR"),
        [snapshot.configError],
        width,
        theme,
        "error"
      ),
      ""
    );
  }
  lines.push(
    heading(
      tr("TESTER VOTRE PROJET", "TEST YOUR PROJECT"),
      snapshot.config
        ? `${snapshot.config.projectName} · ${snapshot.config.baseUrl}`
        : tr("facultatif : /init crée la configuration", "optional: /init creates the config"),
      theme
    )
  );
  for (const module of snapshot.modules) {
    lines.push(
      truncateVisible(moduleRow(module, moduleRun(snapshot, module.id), width, theme), width)
    );
  }
  lines.push("");
  const run = snapshot.lastRun;
  lines.push(
    heading(
      tr("DERNIER RÉSULTAT", "LAST ACTIVITY"),
      run ? `${formatWhen(run.startedAt)} · ${formatElapsed(run.durationMs)}` : "",
      theme
    )
  );
  lines.push(
    run
      ? `  ${paint(theme, runTone(run.status), `● ${runLabel(run.status)}`)}  ${theme.accent("/activity")} ${theme.dim(tr("voir le détail", "see the details"))}`
      : `  ${theme.dim(tr("Rien pour l'instant.", "Nothing yet."))}  ${theme.accent("/test")} ${theme.dim(tr("tester le projet", "run the suite"))}`
  );
  lines.push("", heading(tr("RACCOURCIS", "QUICK START"), "", theme), ...quickActions(theme));
  return lines;
}

/** The result in words: "NOTHING_VERIFIED" is what the file stores, not what a person reads. */
export function runLabel(status: string): string {
  switch (status) {
    case "COMPLETED":
    case "PASSED":
      return tr("réussi", status);
    case "FAILED":
      return tr("défauts trouvés", status);
    case "ERROR":
      return tr("erreur", status);
    case "CANCELLED":
      return tr("annulé", status);
    case "NOTHING_VERIFIED":
      return tr("rien de vérifié", "nothing verified");
    default:
      return status.toLowerCase().replaceAll("_", " ");
  }
}

export function renderBoard(
  snapshot: HubSnapshot,
  selected: number,
  width: number,
  theme: HubTheme
): string[] {
  const modules = snapshot.modules;
  const index = Math.max(0, Math.min(selected, modules.length - 1));
  const current = modules[index];
  const list = modules.map((module, position) => {
    const active = position === index;
    const marker = active ? theme.accent("▌") : theme.dim(" ");
    const arrow = active ? theme.accent("▸") : theme.dim(" ");
    const dot = paint(theme, moduleTone(module), "●");
    const label = active ? theme.bold(padVisible(module.label, 7)) : padVisible(module.label, 7);
    const run = moduleRun(snapshot, module.id);
    const result = run
      ? ` ${paint(theme, ratioTone(passRatio(run)), bar(passRatio(run), 8))} ${theme.dim(`${Math.round(passRatio(run) * 100)}%`)}`
      : "";
    return ` ${marker}${arrow} ${dot} ${label} ${paint(theme, moduleTone(module), padVisible(moduleState(module), 13))}${result}`;
  });
  const lines = [
    "",
    heading(
      tr("MODULES", "MODULE BOARD"),
      tr("↑↓ choisir · ↵ lancer · Échap accueil", "↑↓ select · ↵ run · Esc home"),
      theme
    ),
    "",
  ];
  if (width >= 78) {
    const left = Math.max(32, Math.floor(width * 0.56));
    const right = Math.max(24, width - left - 3);
    const run = current ? moduleRun(snapshot, current.id) : undefined;
    const detail = current
      ? [
          `${paint(theme, moduleTone(current), "●")} ${theme.bold(current.label)}  ${paint(theme, moduleTone(current), moduleState(current))}`,
          "",
          current.description,
          "",
          theme.dim(current.detail),
          "",
          run
            ? `${theme.dim(tr("dernier", "last run"))}  ${runSummary(run, theme)}`
            : theme.dim(tr("dernier   jamais lancé", "last run  none yet")),
          ...(run
            ? [
                `${scoreLine(run, right - 4, theme)}  ${theme.dim(`${run.passed}/${run.passed + run.failed + run.warnings + run.errors} ${tr("contrôles réussis", "controls passed")}`)}`,
              ]
            : []),
          "",
          `${theme.dim(tr("lancer", "run"))}  ${theme.accent(current.command)}`,
          `${theme.dim(tr("touche", "key"))}  ${theme.dim(tr("Entrée sur la liste", "Enter on the list"))}`,
        ]
      : [tr("Aucun module.", "No modules.")];
    const detailBox = current ? box(current.label, detail, right, theme, moduleTone(current)) : [];
    for (let row = 0; row < Math.max(list.length, detailBox.length); row += 1) {
      lines.push(
        `${padVisible(truncateVisible(list[row] ?? "", left), left)}   ${detailBox[row] ?? ""}`
      );
    }
  } else {
    lines.push(...list);
    if (current) {
      const run = moduleRun(snapshot, current.id);
      lines.push("");
      lines.push(
        ...box(
          current.label,
          [
            current.description,
            "",
            theme.dim(current.detail),
            ...(run
              ? [
                  `${theme.dim(tr("dernier", "last run"))}  ${runSummary(run, theme)}`,
                  scoreLine(run, width - 6, theme),
                ]
              : []),
            "",
            `${theme.dim(tr("lancer", "run"))} ${theme.accent(current.command)}`,
          ],
          width,
          theme,
          moduleTone(current)
        )
      );
    }
  }
  lines.push("");
  lines.push(
    `  ${theme.dim(tr("FAIL et CLEAN demandent une adresse : Entrée prépare la commande, ajoutez l'adresse.", "Audits need a URL: select FAIL or CLEAN, Enter fills the command, then add the URL."))}`
  );
  return lines;
}

export function renderActivity(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const lines = [
    "",
    heading(
      tr("RÉSULTATS", "ACTIVITY"),
      tr(
        "dernier résultat enregistré · Ctrl+R actualise",
        "the last run on disk · Ctrl+R refreshes"
      ),
      theme
    ),
    "",
  ];
  const run = snapshot.lastRun;
  if (!run) {
    lines.push(
      ...box(
        tr("AUCUN RÉSULTAT", "NO RUN YET"),
        [
          tr(
            "Rien dans .proofcore/reports/run.json.",
            "Nothing recorded in .proofcore/reports/run.json."
          ),
          "",
          `${theme.accent("/test")}  ${theme.dim(tr("lancer les tests", "run the suite"))}`,
        ],
        width,
        theme,
        "dim"
      )
    );
    return lines;
  }
  const totals = run.modules.reduce(
    (acc, item) => ({
      passed: acc.passed + item.passed,
      failed: acc.failed + item.failed + item.errors,
      warnings: acc.warnings + item.warnings,
      skipped: acc.skipped + item.skipped,
      total: acc.total + item.total,
    }),
    { passed: 0, failed: 0, warnings: 0, skipped: 0, total: 0 }
  );
  lines.push(
    ...box(
      tr("DERNIER RÉSULTAT", "LAST RUN"),
      [
        `${paint(theme, runTone(run.status), `● ${runLabel(run.status)}`)}  ${theme.dim(`${formatWhen(run.startedAt)} · ${formatElapsed(run.durationMs)}`)}`,
        theme.dim(`${run.findings} ${tr("défaut", "finding")}${run.findings === 1 ? "" : "s"}`),
        `${theme.ok(`${totals.passed} pass`)} ${theme.dim("·")} ${totals.failed > 0 ? theme.error(`${totals.failed} fail`) : theme.dim("0 fail")} ${theme.dim("·")} ${totals.warnings > 0 ? theme.warn(`${totals.warnings} warn`) : theme.dim("0 warn")} ${theme.dim("·")} ${theme.dim(`${totals.skipped} skip`)}`,
      ],
      width,
      theme,
      runTone(run.status)
    )
  );
  lines.push("");
  const barWidth = Math.max(8, Math.min(20, width - 62));
  if (width >= 64) {
    lines.push(
      `  ${theme.dim(padVisible("MODULE", 10))}${theme.dim(padVisible(tr("OK", "PASS"), 7))}${theme.dim(padVisible(tr("ÉCHEC", "FAIL"), 7))}${theme.dim(padVisible(tr("ALERTE", "WARN"), 7))}${theme.dim(padVisible(tr("NON T.", "SKIP"), 7))}${theme.dim("SCORE")}`
    );
    for (const module of run.modules) {
      const ratio = passRatio(module);
      lines.push(
        `  ${theme.bold(padVisible(module.module, 10))}${padVisible(String(module.passed), 7)}${module.failed > 0 ? theme.error(padVisible(String(module.failed), 7)) : padVisible(String(module.failed), 7)}${padVisible(String(module.warnings), 7)}${padVisible(String(module.skipped), 7)}${paint(theme, ratioTone(ratio), bar(ratio, barWidth))} ${theme.dim(`${Math.round(ratio * 100)}%`)}`
      );
    }
  } else {
    for (const module of run.modules) {
      lines.push(
        `  ${theme.bold(padVisible(module.module, 9))} ${module.passed} pass · ${module.failed} fail · ${module.skipped} skip`
      );
      lines.push(`  ${paint(theme, ratioTone(passRatio(module)), bar(passRatio(module), 20))}`);
    }
  }
  lines.push("");
  lines.push(
    `  ${theme.dim(tr("Relancer", "Re-run"))} ${theme.accent("/test")}   ${theme.dim("Open")} ${theme.accent("/modules")}   ${theme.dim(tr("Envoyer", "Upload"))} ${theme.accent("/sync now")}`
  );
  return lines;
}

function pipelineStep(
  index: number,
  label: string,
  ok: boolean,
  value: string,
  hint: string,
  theme: HubTheme
): string {
  const mark = ok ? theme.ok("●") : theme.warn("○");
  return ` ${theme.dim(String(index + 1))} ${mark} ${theme.bold(padVisible(label, 9))} ${padVisible(value, 22)} ${theme.dim(hint)}`;
}

export function renderSync(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const sync = snapshot.sync;
  const cloud = snapshot.cloud;
  const lines = [
    "",
    heading(
      tr("ENVOI", "SYNC"),
      tr("du résultat local vers votre compte", "local report and cloud upload state"),
      theme
    ),
    "",
  ];
  const rows = [
    pipelineStep(
      0,
      "Config",
      sync.configured,
      sync.configured ? tr("réglé", "configured") : tr("à régler", "not configured"),
      sync.apiUrl ??
        tr(
          "renseignez sync.apiUrl dans proofcore.config.ts",
          "set sync.apiUrl in proofcore.config.ts"
        ),
      theme
    ),
    pipelineStep(
      1,
      "Token",
      sync.tokenPresent,
      sync.tokenPresent ? tr("présent", "present") : tr("absent", "missing"),
      sync.tokenEnvVar,
      theme
    ),
    pipelineStep(
      2,
      "Report",
      sync.reportExists,
      sync.reportExists ? tr("prêt", "ready") : tr("aucun", "no report"),
      sync.reportPath,
      theme
    ),
    pipelineStep(
      3,
      "Cloud",
      cloud.state === "ready",
      cloud.state === "ready" ? tr("connecté", "signed in") : cloud.state,
      cloud.email ?? tr("lancez /login", "run /login"),
      theme
    ),
  ];
  // A connector between two steps, never after the last one: a dangling line under the
  // pipeline reads as a fifth step that failed to load.
  const steps = rows.flatMap((row, index) =>
    index === 0 ? [row] : [`    ${theme.dim("│")}`, row]
  );
  lines.push(
    ...box(
      tr("ÉTAPES", "PIPELINE"),
      steps,
      width,
      theme,
      sync.configured && sync.tokenPresent && sync.reportExists ? "ok" : "warn"
    )
  );
  lines.push("");
  lines.push(heading(tr("ACTIONS", "ACTIONS"), "", theme));
  lines.push(
    `  ${theme.accent("/sync now")}   ${theme.dim(tr("envoyer le dernier résultat", "upload the last report"))}`
  );
  lines.push(
    `  ${theme.accent("/login")}      ${theme.dim(tr("se connecter", "sign in to the workspace"))}`
  );
  lines.push(
    `  ${theme.accent("/projects")}   ${theme.dim(tr("voir vos projets", "inspect the cloud workspace"))}`
  );
  if (!sync.configured) {
    lines.push("");
    lines.push(
      `  ${theme.warn(tr("L'envoi n'est pas réglé.", "Sync is not configured."))} ${theme.dim(tr("Renseignez sync.enabled et sync.apiUrl, puis /sync now.", "Set sync.enabled and sync.apiUrl, then run /sync now."))}`
    );
  } else if (!sync.tokenPresent) {
    lines.push("");
    lines.push(
      `  ${theme.warn(tr(`${sync.tokenEnvVar} manque.`, `Missing ${sync.tokenEnvVar}.`))} ${theme.dim(tr("Exportez cette variable, puis /sync now.", "Export it in the environment, then run /sync now."))}`
    );
  }
  return lines;
}

export function renderAccount(snapshot: HubSnapshot, _width: number, theme: HubTheme): string[] {
  const cloud = snapshot.cloud;
  const rows: [string, string][] = [
    [tr("compte", "account"), snapshot.account],
    [tr("modèle", "model"), snapshot.model],
    [
      "cloud",
      cloud.state === "ready"
        ? `${cloud.email ?? tr("connecté", "signed in")} · ${cloud.planName ?? "plan"}`
        : cloud.state === "error"
          ? `error · ${cloud.error ?? tr("inconnu", "unknown")}`
          : cloud.state,
    ],
    [tr("dossier", "workspace"), snapshot.workspace],
    ["config", snapshot.config?.path ?? tr("absent", "missing")],
    ["version", `v${snapshot.version}`],
  ];
  const lines = [
    "",
    heading(
      tr("COMPTE", "ACCOUNT"),
      tr("session, offre et modèle", "session, plan and model"),
      theme
    ),
    "",
  ];
  for (const [label, value] of rows) {
    lines.push(`  ${theme.dim(padVisible(label, 12))}${value}`);
  }
  lines.push("");
  lines.push(heading("SESSION", "", theme));
  lines.push(`  ${theme.accent("/whoami")}   ${theme.dim(tr("actualiser", "refresh identity"))}`);
  lines.push(
    `  ${theme.accent("/login")}    ${theme.dim(tr("se connecter par le navigateur", "sign in through the browser"))}`
  );
  lines.push(
    `  ${theme.accent("/logout")}   ${theme.dim(tr("se déconnecter", "remove the stored session"))}`
  );
  return lines;
}

const KEY_ROWS: [string, string][] = [
  [
    "Ctrl+K / Ctrl+P",
    tr("palette : chercher une commande", "command palette, grouped and searchable"),
  ],
  ["Ctrl+R", tr("actualiser", "refresh project and cloud state")],
  ["Ctrl+B", tr("afficher ou masquer le menu", "toggle the sidebar")],
  ["Ctrl+L", tr("vider la console", "clear the console")],
  ["PgUp / PgDn", tr("faire défiler", "scroll the console or this help")],
  ["↑ / ↓", tr("historique, menu, sélection", "history, menu, board selection")],
  ["Tab", tr("compléter la commande", "complete the command under the cursor")],
  ["?", tr("ouvrir cette aide", "open this help")],
  [tr("Échap", "Esc"), tr("fermer, revenir à l'accueil", "close the palette or help, return home")],
  [tr("Glisser", "Drag"), tr("sélectionner et copier", "select text and copy it to the clipboard")],
  [
    "Ctrl+V",
    tr("coller une adresse ou un texte", "paste an address or text (any terminal paste works)"),
  ],
  [
    "Shift+Drag",
    tr(
      "sélection du terminal, s'il le permet",
      "native terminal selection, when the terminal supports it"
    ),
  ],
];

export function renderHelp(_width: number, theme: HubTheme): string[] {
  const lines = [
    "",
    heading(
      tr("AIDE", "COMMAND CENTER · HELP"),
      tr("Échap revient à l'accueil", "Esc returns home"),
      theme
    ),
    "",
  ];
  lines.push(heading(tr("CLAVIER", "KEYBOARD"), "", theme));
  for (const [key, description] of KEY_ROWS) {
    lines.push(`  ${theme.bold(padVisible(key, 18))}${theme.dim(description)}`);
  }
  lines.push("");
  lines.push(heading(tr("ÉCRANS", "VIEWS"), "", theme));
  for (const view of HUB_VIEWS) {
    lines.push(
      `  ${theme.accent(padVisible(`/${view.id === "board" ? "board" : view.id}`, 18))}${theme.dim(view.description)}`
    );
  }
  lines.push("");
  for (const group of ["Modules", "Audits", "Agent", "Code", "Account", "Session"] as const) {
    const entries = HUB_COMMANDS.filter((item) => item.group === group);
    if (entries.length === 0) continue;
    lines.push(heading(groupLabel(group).toUpperCase(), "", theme));
    for (const item of entries) {
      const command = `${item.command}${item.args ? ` ${item.args}` : ""}`;
      lines.push(`  ${theme.bold(padVisible(command, 28))}${theme.dim(item.description)}`);
    }
    lines.push("");
  }
  lines.push(
    `  ${theme.dim(tr("Une phrase : utilisez /agent pour l'envoyer à l'agent.", "Tip: type a prompt without a slash to ask the coding agent."))}`
  );
  lines.push(
    `  ${theme.dim(tr("Manuel guidé, avec des boutons : /manual", "Guided manual with buttons: /manual"))}`
  );
  return lines;
}

/** The help, scrolled to `scroll` and fitted to the screen, inside a bordered panel. */
export function renderHelpPage(
  width: number,
  height: number,
  scroll: number,
  theme: HubTheme
): string[] {
  const content = renderHelp(Math.max(20, width - 4), theme);
  // Two borders and the footer line: the panel must come out exactly `height` tall.
  const bodyHeight = Math.max(2, height - 3);
  const maxScroll = Math.max(0, content.length - bodyHeight);
  const start = Math.max(0, Math.min(maxScroll, scroll));
  const visible = content.slice(start, start + bodyHeight);
  while (visible.length < bodyHeight) visible.push("");
  const footer = ` ${theme.dim(tr("↑↓ défiler", "↑↓ scroll"))}  ${theme.dim("·")}  ${theme.accent(tr("Échap", "Esc"))} ${theme.dim(tr("fermer", "close"))}  ${theme.dim("·")}  ${theme.dim(`${start + 1}–${Math.min(content.length, start + bodyHeight)} / ${content.length}`)} `;
  return box(
    tr("AIDE", "HELP"),
    [...visible, footer],
    width,
    theme,
    "accent",
    tr("Échap pour fermer", "? closed by Esc")
  );
}

export function renderConsole(
  transcript: string[],
  width: number,
  height: number,
  scroll: number,
  theme: HubTheme
): string[] {
  const wrapped = transcript.flatMap((line) => wrapAnsi(line, Math.max(20, width)));
  if (wrapped.length === 0) {
    return [
      "",
      heading("CONSOLE", tr("/help pour les commandes", "/help for commands"), theme),
      "",
      `  ${theme.dim(tr("La console est vide. Essayez /scan, /test ou /agent.", "The console is empty. Run /test, /modules or /agent."))}`,
      `  ${theme.dim(tr("Les résultats et les erreurs s'affichent ici.", "Command output, progress and errors appear here."))}`,
    ].slice(0, Math.max(1, height));
  }
  const bodyHeight = Math.max(1, height - 1);
  const end = Math.max(0, wrapped.length - Math.max(0, scroll));
  const start = Math.max(0, end - bodyHeight);
  const lines = [
    heading(
      "CONSOLE",
      scroll > 0
        ? tr("plus haut · PgDn revient en bas", "scrolled · PgDn returns")
        : tr("/clear vide", "/clear clears"),
      theme
    ),
  ];
  const visible = wrapped.slice(start, end);
  for (const line of visible) lines.push(line);
  while (lines.length < height) lines.push("");
  return lines;
}

interface PaletteEntry {
  item: PaletteItem;
  group: string;
}

function paletteCatalogue(): PaletteEntry[] {
  const viewCommands = new Set(["/home", "/board", "/activity", "/account", "/sync"]);
  const views = HUB_VIEWS.map((view) => ({
    item: { label: view.label, hint: view.description, command: `/${view.id}` },
    group: "Views",
  }));
  const commands = HUB_COMMANDS.filter((item) => !viewCommands.has(item.command)).map((item) => ({
    item: {
      label: `${item.command}${item.args ? ` ${item.args}` : ""}`,
      hint: item.description,
      command: item.command,
    },
    group: item.group,
  }));
  return [
    {
      item: {
        label: tr("Envoyer maintenant", "Sync now"),
        hint: tr("envoyer le dernier résultat", "upload the last report"),
        command: "/sync now",
      },
      group: "Views",
    },
    ...views,
    ...commands,
  ];
}

export function paletteItems(): PaletteItem[] {
  return paletteCatalogue().map((entry) => entry.item);
}

function fuzzyScore(label: string, needle: string): number {
  if (!needle) return 0;
  const value = label.toLowerCase();
  if (value.startsWith(needle)) return 0;
  if (value.includes(needle)) return 1;
  let index = 0;
  for (const char of value) {
    if (char === needle[index]) index += 1;
    if (index === needle.length) return 2;
  }
  return -1;
}

export function filterPalette(query: string, items: PaletteItem[], limit = 8): PaletteItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items.slice(0, limit);
  return items
    .map((item) => {
      const labelScore = fuzzyScore(item.label, needle);
      const hintScore = fuzzyScore(item.hint, needle);
      const score = labelScore === -1 ? (hintScore === -1 ? -1 : 3) : labelScore;
      return { item, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort(
      (left, right) => left.score - right.score || left.item.label.localeCompare(right.item.label)
    )
    .slice(0, limit)
    .map((entry) => entry.item);
}

/**
 * The palette, split into titled sections: recent first, then views, then the command
 * groups. With a query, only matching entries remain in their own group — so a person
 * who types "flow" still sees which family of command it belongs to.
 */
export function paletteSections(
  query: string,
  recent: string[] = [],
  limit = 12
): PaletteSection[] {
  const entries = paletteCatalogue();
  const needle = query.trim().toLowerCase();
  if (!needle) {
    const used = new Set<string>();
    const sections: PaletteSection[] = [];
    const recentItems = recent
      .map((line) =>
        entries.find((entry) => entry.item.command === line || entry.item.label === line)
      )
      .filter(
        (entry): entry is PaletteEntry => entry !== undefined && !used.has(entry.item.command)
      )
      .slice(0, 4);
    if (recentItems.length > 0) {
      for (const entry of recentItems) used.add(entry.item.command);
      sections.push({
        title: tr("RÉCENTES", "RECENT"),
        items: recentItems.map((entry) => entry.item),
      });
    }
    const groups: string[] = ["Views", "Modules", "Audits", "Agent", "Code", "Account", "Session"];
    let remaining = limit;
    for (const group of groups) {
      if (remaining <= 0) break;
      const items = entries
        .filter((entry) => entry.group === group && !used.has(entry.item.command))
        .slice(0, remaining);
      if (items.length === 0) continue;
      for (const entry of items) used.add(entry.item.command);
      sections.push({
        title: groupLabel(group).toUpperCase(),
        items: items.map((entry) => entry.item),
      });
      remaining -= items.length;
    }
    return sections;
  }
  const scored = entries
    .map((entry) => {
      const labelScore = fuzzyScore(entry.item.label, needle);
      const hintScore = fuzzyScore(entry.item.hint, needle);
      const score = labelScore === -1 ? (hintScore === -1 ? -1 : 3) : labelScore;
      return { entry, score };
    })
    .filter((item) => item.score >= 0)
    .sort(
      (left, right) =>
        left.score - right.score || left.entry.item.label.localeCompare(right.entry.item.label)
    )
    .slice(0, limit)
    .map((item) => item.entry);
  const order: string[] = [];
  const grouped = new Map<string, PaletteItem[]>();
  for (const entry of scored) {
    if (!grouped.has(entry.group)) {
      grouped.set(entry.group, []);
      order.push(entry.group);
    }
    grouped.get(entry.group)?.push(entry.item);
  }
  return order.map((title) => ({
    title: groupLabel(title).toUpperCase(),
    items: grouped.get(title) ?? [],
  }));
}

export function flattenPalette(sections: PaletteSection[]): PaletteItem[] {
  return sections.flatMap((section) => section.items);
}

export function renderPalette(
  query: string,
  items: PaletteItem[],
  selected: number,
  width: number,
  theme: HubTheme
): string[] {
  return renderPaletteSections([{ title: "", items }], selected, width, theme, query);
}

/** The palette with section titles, the active row highlighted and the hint beside it. */
/**
 * Where each visible palette row lands, in line numbers of `renderPaletteSections`.
 *
 * The mouse hit test and the painter both need the same arithmetic. Keeping it here —
 * one function, used by both — is what stops a click from running the row next to the
 * one under the pointer.
 */
export function paletteVisibleRows(
  sections: PaletteSection[],
  selected: number,
  window = PALETTE_WINDOW
): { index: number; line: number }[] {
  const rows: { index: number; line: number }[] = [];
  let line = 4;
  let index = 0;
  for (const section of sections) {
    if (section.items.length === 0) continue;
    if (section.title) line += 1;
    for (let position = 0; position < section.items.length; position += 1) {
      if (index >= selected - window && index <= selected + window) {
        rows.push({ index, line });
        line += 1;
      }
      index += 1;
    }
  }
  return rows;
}

const PALETTE_WINDOW = 6;

export function renderPaletteSections(
  sections: PaletteSection[],
  selected: number,
  width: number,
  theme: HubTheme,
  query = ""
): string[] {
  const boxWidth = Math.max(30, Math.min(74, width - 4));
  const lines: string[] = [];
  lines.push(
    `  ${theme.dim(tr("COMMANDES", "COMMAND PALETTE"))}  ${theme.dim(tr("tapez pour filtrer · ↑↓ choisir · ↵ lancer · Échap fermer", "type to filter · ↑↓ move · ↵ run · Esc close"))}`
  );
  lines.push("");
  lines.push(
    `  ${theme.accent("⌕")} ${query ? theme.bold(query) : theme.dim(tr("chercher une commande…", "type a command…"))}`
  );
  lines.push("");
  let index = 0;
  let found = 0;
  for (const section of sections) {
    if (section.items.length === 0) continue;
    if (section.title) lines.push(`  ${theme.dim(section.title)}`);
    for (const item of section.items) {
      if (index >= selected - PALETTE_WINDOW && index <= selected + PALETTE_WINDOW) {
        const active = index === selected;
        const marker = active ? theme.accent("▸") : theme.dim(" ");
        const label = active
          ? theme.bold(truncateVisible(item.label, Math.max(10, boxWidth - 14)))
          : truncateVisible(item.label, Math.max(10, boxWidth - 14));
        const room = Math.max(8, boxWidth - visibleWidth(item.label) - 6);
        const hint = truncateVisible(item.hint, room);
        lines.push(
          `  ${marker} ${label}${" ".repeat(Math.max(1, 28 - visibleWidth(item.label)))}${theme.dim(hint)}`
        );
      }
      index += 1;
      found += 1;
    }
  }
  if (found === 0)
    lines.push(`  ${theme.dim(tr("Aucune commande ne correspond.", "No command matches."))}`);
  lines.push("");
  lines.push(
    `  ${theme.dim(tr("Entrée lance · Tab complète · Échap revient", "Enter runs · Tab completes · Esc returns"))}`
  );
  return lines;
}
