import { HUB_COMMANDS, HUB_VIEWS } from "./hub.js";
import { padVisible, truncateVisible, visibleWidth, wrapAnsi } from "./hub-ansi.js";
import { bar, formatAge, formatElapsed } from "./hub-motion.js";
import type { HubModule, HubRunModule, HubSnapshot } from "./hub-state.js";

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

function grid(cells: string[][], width: number, gap = 2, forced = 0): string[] {
  if (cells.length === 0) return [];
  const cols =
    forced > 0
      ? forced
      : cells.length >= 4
        ? width >= 84
          ? 4
          : width >= 48
            ? 2
            : 1
        : cells.length === 3
          ? width >= 78
            ? 3
            : width >= 48
              ? 2
              : 1
          : cells.length === 2
            ? width >= 46
              ? 2
              : 1
            : 1;
  const colWidth = Math.max(8, Math.floor((width - gap * (cols - 1)) / cols));
  const rows = Math.ceil(cells.length / cols);
  const out: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const slice = cells.slice(row * cols, row * cols + cols);
    const height = Math.max(...slice.map((cell) => cell.length));
    for (let line = 0; line < height; line += 1) {
      out.push(
        slice
          .map((cell) => padVisible(truncateVisible(cell[line] ?? "", colWidth), colWidth))
          .join(" ".repeat(gap))
      );
    }
  }
  return out;
}

function formatWhen(value: string): string {
  if (!value) return "unknown";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return formatAge(Math.max(0, Date.now() - time));
}

function runTone(status: string): Tone {
  if (status === "PASSED") return "ok";
  if (status === "FAILED" || status === "ERROR") return "error";
  return "warn";
}

function moduleTone(module: HubModule): Tone {
  if (!module.enabled) return "dim";
  return module.ready ? "ok" : "warn";
}

function moduleState(module: HubModule): string {
  if (!module.enabled) return "off";
  return module.ready ? "ready" : "needs config";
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
    run.passed > 0 ? theme.ok(`${run.passed} pass`) : theme.dim("0 pass"),
    run.warnings > 0 ? theme.warn(`${run.warnings} warn`) : null,
    failed > 0 ? theme.error(`${failed} fail`) : null,
    run.skipped > 0 ? theme.dim(`${run.skipped} skip`) : null,
  ].filter(Boolean);
  return parts.join(theme.dim(" · "));
}

function scoreLine(run: HubRunModule, width: number, theme: HubTheme): string {
  // A module whose cases were all skipped measured nothing: "0 %" would read as a failed
  // score when the truth is that there is no score at all.
  const measured = run.passed + run.failed + run.warnings + run.errors;
  if (measured === 0) return theme.dim("no control measured");
  const ratio = passRatio(run);
  const cells = Math.max(6, Math.min(18, width - 8));
  return `${paint(theme, ratioTone(ratio), bar(ratio, cells))} ${theme.bold(`${Math.round(ratio * 100)}%`)}`;
}

function moduleCard(
  module: HubModule,
  run: HubRunModule | undefined,
  width: number,
  theme: HubTheme
): string[] {
  const tone = moduleTone(module);
  const state = paint(theme, tone, `${tone === "dim" ? "○" : "●"} ${moduleState(module)}`);
  // Two lines instead of one: a narrow card truncated "1 warn" away, and a warning that
  // does not fit is a warning nobody sees.
  const body = [state];
  if (module.enabled) {
    body.push(run ? runSummary(run, theme) : theme.dim("no run yet"));
    body.push(run ? scoreLine(run, width - 4, theme) : theme.dim("not measured yet"));
  }
  body.push(theme.dim(module.detail));
  body.push(theme.accent(module.command));
  return box(module.label, body, width, theme, tone);
}

function statusTiles(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const core = snapshot.modules.filter((item) => ["world", "flow", "exit"].includes(item.id));
  const ready = core.filter((item) => item.ready).length;
  const run = snapshot.lastRun;
  const tiles: string[][] = [
    [
      theme.dim("CONFIG"),
      snapshot.config ? theme.ok(`● ${snapshot.config.path}`) : theme.warn("○ missing"),
      theme.dim(snapshot.config ? snapshot.config.projectName : "run /init"),
    ],
    [
      theme.dim("MODULES"),
      ready === core.length
        ? theme.ok(`● ${ready}/${core.length} wired`)
        : theme.warn(`● ${ready}/${core.length} wired`),
      theme.dim(
        core.find((item) => !item.ready)?.label
          ? `check ${core.find((item) => !item.ready)?.label}`
          : "all set"
      ),
    ],
    [
      theme.dim("LAST RUN"),
      run ? paint(theme, runTone(run.status), `● ${run.status}`) : theme.dim("○ none"),
      theme.dim(
        run ? `${formatWhen(run.startedAt)} · ${formatElapsed(run.durationMs)}` : "run /test"
      ),
    ],
    [
      theme.dim("CLOUD"),
      snapshot.cloud.state === "ready"
        ? theme.info(`● ${snapshot.cloud.planName ?? "signed in"}`)
        : snapshot.cloud.state === "loading"
          ? theme.dim("◌ checking…")
          : snapshot.cloud.state === "error"
            ? theme.error("● error")
            : theme.dim("○ signed out"),
      theme.dim(
        snapshot.cloud.state === "ready"
          ? `${snapshot.cloud.projects ?? 0} projects · /account`
          : "run /login"
      ),
    ],
  ];
  return grid(tiles, width, 3);
}

function lastActivity(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const run = snapshot.lastRun;
  if (!run) {
    return box(
      "NO RUN YET",
      ["Run the suite to populate this panel.", theme.dim("/test   ·   /test --module flow")],
      width,
      theme,
      "dim"
    );
  }
  const lines = [
    `${paint(theme, runTone(run.status), `● ${run.status}`)}  ${theme.dim(`${formatWhen(run.startedAt)} · ${formatElapsed(run.durationMs)}`)}`,
    theme.dim(
      `${run.findings} finding${run.findings === 1 ? "" : "s"}  ·  ${run.modules.reduce((sum, item) => sum + item.passed, 0)} passed  ·  ${run.modules.reduce((sum, item) => sum + item.failed, 0)} failed`
    ),
  ];
  return box("LAST ACTIVITY", lines, width, theme, runTone(run.status));
}

function quickActions(theme: HubTheme): string[] {
  return [
    `  ${theme.accent("/board")} ${theme.dim("open the module board")}    ${theme.accent("/test")} ${theme.dim("run WORLD · FLOW · EXIT")}`,
    `  ${theme.accent("/agent")} ${theme.dim("ask the coding agent")}      ${theme.accent("/sync")} ${theme.dim("cloud upload state")}`,
    `  ${theme.accent("/manual")} ${theme.dim("guided manual")}          ${theme.accent("Ctrl+K")} ${theme.dim("command palette")}       ${theme.accent("?")} ${theme.dim("help")}`,
  ];
}

/**
 * The first thing on the home screen: one address, one key.
 *
 * The hub used to open on a dashboard of modules and counts, which answered "what is the
 * state" before "what do I do". A person who wants to scan a site now sees the field, the
 * button and the sentence that says what to type. Everything else is below it.
 */
export function renderScanPanel(buffer: string, width: number, theme: HubTheme): string[] {
  const url = buffer.trim();
  const field = url ? theme.bold(url) : theme.dim("https://exemple.fr");
  const lines = [
    "",
    heading("SCAN A SITE", "type the address, then press Enter", theme),
    `  ${theme.dim("URL")}  ${field}`,
    `  ${theme.accent("[ Scan now ]")}  ${theme.dim("or click the URL line and type")}`,
    "",
  ];
  return lines.map((line) => truncateVisible(line, width));
}

export function renderHome(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const lines: string[] = [];
  lines.push("");
  lines.push(`  ${theme.dim("MISSION CONTROL")}`);
  lines.push(`  ${theme.bold("Ship software that works everywhere.")}`);
  lines.push(
    `  ${theme.dim(`${snapshot.workspace}${snapshot.config ? `  ·  ${snapshot.config.projectName}` : ""}  ·  v${snapshot.version}`)}`
  );
  lines.push("");

  if (!snapshot.config) {
    lines.push(
      ...box(
        "START HERE",
        [
          "No proofcore.config.ts in this directory.",
          theme.dim("Run /init, or cd into a project that has one."),
          "",
          `${theme.accent("proofcore init")}   ${theme.dim("create a starter config")}`,
        ],
        width,
        theme,
        "warn"
      )
    );
    lines.push("");
  } else if (snapshot.configError) {
    lines.push(...box("CONFIG ERROR", [snapshot.configError], width, theme, "error"));
    lines.push("");
  }

  lines.push(heading("STATUS", "live from the project and the cloud", theme));
  lines.push(...statusTiles(snapshot, width, theme));
  lines.push("");
  lines.push(heading("MODULE BOARD", "Enter runs the selection · /board opens it full", theme));
  const modules = snapshot.modules;
  if (width >= 48) {
    const columns = width >= 78 ? Math.min(modules.length, 3) : 2;
    const cardWidth = Math.max(18, Math.floor((width - 4) / columns));
    lines.push(
      ...grid(
        modules.map((module) =>
          moduleCard(module, moduleRun(snapshot, module.id), cardWidth, theme)
        ),
        width,
        2,
        columns
      )
    );
  } else {
    for (const module of modules) {
      const run = moduleRun(snapshot, module.id);
      lines.push(
        `  ${paint(theme, moduleTone(module), "●")} ${theme.bold(padVisible(module.label, 7))} ${paint(theme, moduleTone(module), moduleState(module))}${run ? `  ${theme.dim(`${run.passed}/${run.passed + run.failed + run.warnings + run.errors}`)}` : ""}`
      );
    }
  }
  lines.push("");
  lines.push(heading("LAST ACTIVITY", "", theme));
  lines.push(...lastActivity(snapshot, width, theme));
  lines.push("");
  lines.push(heading("QUICK START", "", theme));
  lines.push(...quickActions(theme));
  return lines;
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
  const lines = ["", heading("MODULE BOARD", "↑↓ select · ↵ run · Esc home", theme), ""];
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
            ? `${theme.dim("last run")}  ${runSummary(run, theme)}`
            : theme.dim("last run  none yet"),
          ...(run
            ? [
                `${scoreLine(run, right - 4, theme)}  ${theme.dim(`${run.passed}/${run.passed + run.failed + run.warnings + run.errors} controls passed`)}`,
              ]
            : []),
          "",
          `${theme.dim("run")}  ${theme.accent(current.command)}`,
          `${theme.dim("key")}  ${theme.dim("Enter on the list")}`,
        ]
      : ["No modules."];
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
                  `${theme.dim("last run")}  ${runSummary(run, theme)}`,
                  scoreLine(run, width - 6, theme),
                ]
              : []),
            "",
            `${theme.dim("run")} ${theme.accent(current.command)}`,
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
    `  ${theme.dim("Audits need a URL: select FAIL or CLEAN, Enter fills the command, then add the URL.")}`
  );
  return lines;
}

export function renderActivity(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const lines = ["", heading("ACTIVITY", "the last run on disk · Ctrl+R refreshes", theme), ""];
  const run = snapshot.lastRun;
  if (!run) {
    lines.push(
      ...box(
        "NO RUN YET",
        [
          "Nothing recorded in .proofcore/reports/run.json.",
          "",
          `${theme.accent("/test")}  ${theme.dim("run the suite")}`,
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
      "LAST RUN",
      [
        `${paint(theme, runTone(run.status), `● ${run.status}`)}  ${theme.dim(`${formatWhen(run.startedAt)} · ${formatElapsed(run.durationMs)}`)}`,
        theme.dim(`${run.findings} finding${run.findings === 1 ? "" : "s"}`),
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
      `  ${theme.dim(padVisible("MODULE", 10))}${theme.dim(padVisible("PASS", 7))}${theme.dim(padVisible("FAIL", 7))}${theme.dim(padVisible("WARN", 7))}${theme.dim(padVisible("SKIP", 7))}${theme.dim("SCORE")}`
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
    `  ${theme.dim("Re-run")} ${theme.accent("/test")}   ${theme.dim("Open")} ${theme.accent("/modules")}   ${theme.dim("Upload")} ${theme.accent("/sync now")}`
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
  const lines = ["", heading("SYNC", "local report and cloud upload state", theme), ""];
  const rows = [
    pipelineStep(
      0,
      "Config",
      sync.configured,
      sync.configured ? "configured" : "not configured",
      sync.apiUrl ?? "set sync.apiUrl in proofcore.config.ts",
      theme
    ),
    pipelineStep(
      1,
      "Token",
      sync.tokenPresent,
      sync.tokenPresent ? "present" : "missing",
      sync.tokenEnvVar,
      theme
    ),
    pipelineStep(
      2,
      "Report",
      sync.reportExists,
      sync.reportExists ? "ready" : "no report",
      sync.reportPath,
      theme
    ),
    pipelineStep(
      3,
      "Cloud",
      cloud.state === "ready",
      cloud.state === "ready" ? "signed in" : cloud.state,
      cloud.email ?? "run /login",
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
      "PIPELINE",
      steps,
      width,
      theme,
      sync.configured && sync.tokenPresent && sync.reportExists ? "ok" : "warn"
    )
  );
  lines.push("");
  lines.push(heading("ACTIONS", "", theme));
  lines.push(`  ${theme.accent("/sync now")}   ${theme.dim("upload the last report")}`);
  lines.push(`  ${theme.accent("/login")}      ${theme.dim("sign in to the workspace")}`);
  lines.push(`  ${theme.accent("/projects")}   ${theme.dim("inspect the cloud workspace")}`);
  if (!sync.configured) {
    lines.push("");
    lines.push(
      `  ${theme.warn("Sync is not configured.")} ${theme.dim("Set sync.enabled and sync.apiUrl, then run /sync now.")}`
    );
  } else if (!sync.tokenPresent) {
    lines.push("");
    lines.push(
      `  ${theme.warn(`Missing ${sync.tokenEnvVar}.`)} ${theme.dim("Export it in the environment, then run /sync now.")}`
    );
  }
  return lines;
}

export function renderAccount(snapshot: HubSnapshot, width: number, theme: HubTheme): string[] {
  const cloud = snapshot.cloud;
  const rows: [string, string][] = [
    ["account", snapshot.account],
    ["model", snapshot.model],
    [
      "cloud",
      cloud.state === "ready"
        ? `${cloud.email ?? "signed in"} · ${cloud.planName ?? "plan"}`
        : cloud.state === "error"
          ? `error · ${cloud.error ?? "unknown"}`
          : cloud.state,
    ],
    ["workspace", snapshot.workspace],
    ["config", snapshot.config?.path ?? "missing"],
    ["version", `v${snapshot.version}`],
  ];
  const lines = ["", heading("ACCOUNT", "session, plan and model", theme), ""];
  for (const [label, value] of rows) {
    lines.push(`  ${theme.dim(padVisible(label, 12))}${value}`);
  }
  lines.push("");
  lines.push(heading("SESSION", "", theme));
  lines.push(`  ${theme.accent("/whoami")}   ${theme.dim("refresh identity")}`);
  lines.push(`  ${theme.accent("/login")}    ${theme.dim("sign in through the browser")}`);
  lines.push(`  ${theme.accent("/logout")}   ${theme.dim("remove the stored session")}`);
  return lines;
}

const KEY_ROWS: [string, string][] = [
  ["Ctrl+K / Ctrl+P", "command palette, grouped and searchable"],
  ["Ctrl+R", "refresh project and cloud state"],
  ["Ctrl+B", "toggle the sidebar"],
  ["Ctrl+L", "clear the console"],
  ["PgUp / PgDn", "scroll the console or this help"],
  ["↑ / ↓", "history, menu, board selection"],
  ["Tab", "complete the command under the cursor"],
  ["?", "open this help"],
  ["Esc", "close the palette or help, return home"],
  ["Drag", "select text and copy it to the clipboard"],
  ["Ctrl+V", "paste an address or text (any terminal paste works)"],
  ["Shift+Drag", "native terminal selection, when the terminal supports it"],
];

export function renderHelp(width: number, theme: HubTheme): string[] {
  const lines = ["", heading("COMMAND CENTER · HELP", "Esc returns home", theme), ""];
  lines.push(heading("KEYBOARD", "", theme));
  for (const [key, description] of KEY_ROWS) {
    lines.push(`  ${theme.bold(padVisible(key, 18))}${theme.dim(description)}`);
  }
  lines.push("");
  lines.push(heading("VIEWS", "", theme));
  for (const view of HUB_VIEWS) {
    lines.push(
      `  ${theme.accent(padVisible(`/${view.id === "board" ? "board" : view.id}`, 18))}${theme.dim(view.description)}`
    );
  }
  lines.push("");
  for (const group of ["Modules", "Audits", "Agent", "Code", "Account", "Session"] as const) {
    const entries = HUB_COMMANDS.filter((item) => item.group === group);
    if (entries.length === 0) continue;
    lines.push(heading(group.toUpperCase(), "", theme));
    for (const item of entries) {
      const command = `${item.command}${item.args ? ` ${item.args}` : ""}`;
      lines.push(`  ${theme.bold(padVisible(command, 28))}${theme.dim(item.description)}`);
    }
    lines.push("");
  }
  lines.push(`  ${theme.dim("Tip: type a prompt without a slash to ask the coding agent.")}`);
  lines.push(`  ${theme.dim("Guided manual with buttons: /manual")}`);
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
  const footer = ` ${theme.dim("↑↓ scroll")}  ${theme.dim("·")}  ${theme.accent("Esc")} ${theme.dim("close")}  ${theme.dim("·")}  ${theme.dim(`${start + 1}–${Math.min(content.length, start + bodyHeight)} / ${content.length}`)} `;
  return box("HELP", [...visible, footer], width, theme, "accent", "? closed by Esc");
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
      heading("CONSOLE", "/help for commands", theme),
      "",
      `  ${theme.dim("The console is empty. Run /test, /modules or /agent.")}`,
      `  ${theme.dim("Command output, progress and errors appear here.")}`,
    ].slice(0, Math.max(1, height));
  }
  const bodyHeight = Math.max(1, height - 1);
  const end = Math.max(0, wrapped.length - Math.max(0, scroll));
  const start = Math.max(0, end - bodyHeight);
  const lines = [
    heading("CONSOLE", scroll > 0 ? "scrolled · PgDn returns" : "/clear clears", theme),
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
      item: { label: "Sync now", hint: "upload the last report", command: "/sync now" },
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
      sections.push({ title: "RECENT", items: recentItems.map((entry) => entry.item) });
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
      sections.push({ title: group.toUpperCase(), items: items.map((entry) => entry.item) });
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
  return order.map((title) => ({ title: title.toUpperCase(), items: grouped.get(title) ?? [] }));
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
    `  ${theme.dim("COMMAND PALETTE")}  ${theme.dim("type to filter · ↑↓ move · ↵ run · Esc close")}`
  );
  lines.push("");
  lines.push(`  ${theme.accent("⌕")} ${query ? theme.bold(query) : theme.dim("type a command…")}`);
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
  if (found === 0) lines.push(`  ${theme.dim("No command matches.")}`);
  lines.push("");
  lines.push(`  ${theme.dim("Enter runs · Tab completes · Esc returns")}`);
  return lines;
}
