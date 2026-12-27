/**
 * The full-screen hub: alternate screen, sidebar, command palette, module board.
 *
 * The other coding CLIs take over the terminal, and that is not decoration: a prompt that
 * stays in the scrollback collides with the output of the command you just ran, you lose
 * your place, and you cannot put a menu under the line you are typing. So this module owns
 * the screen (alternate buffer, `\x1b[?1049h`), redraws a frame on every keystroke, and
 * hands the terminal back exactly as it found it.
 *
 * Two decisions worth stating:
 *
 * - No dependency. readline gives history but not a menu under the prompt, and a menu is
 *   what makes twenty commands usable. The editor here is a string plus a cursor; the key
 *   decoder is a switch over the escapes a terminal actually sends.
 * - The frame is redrawn whole rather than patched. The alternate screen makes a full
 *   redraw free of flicker and impossible to get out of sync, which is the bug you would
 *   otherwise chase in a diffing renderer.
 *
 * Command output is captured, not printed: during a run, `process.stdout.write` is routed
 * into the transcript. That keeps the streaming of the agent intact - it prints as it
 * goes - without teaching every command about this file.
 */

import {
  HUB_COMMANDS,
  type HubAction,
  type HubView,
  looksLikeUrl,
  normalizeUrl,
  parseHubLine,
} from "./hub.js";
import { padVisible, stripAnsi, truncateVisible, visibleWidth } from "./hub-ansi.js";
import { MANUAL_CHAPTERS, type ManualAction, type ManualHit, renderManual } from "./hub-manual.js";
import { bar, formatAge, formatElapsed, introRatio, shimmer, spinnerGlyph } from "./hub-motion.js";
import {
  paletteSections as buildPaletteSections,
  flattenPalette,
  type HubTheme,
  type PaletteItem,
  type PaletteSection,
  paletteVisibleRows,
  renderAccount,
  renderActivity,
  renderBoard,
  renderConsole,
  renderHelpPage,
  renderHome,
  renderPaletteSections,
  renderScanPanel,
  renderSync,
  runLabel,
  scanButton,
} from "./hub-render.js";
import type { HubSnapshot } from "./hub-state.js";
import { count, tr } from "./lang.js";

export { visibleWidth, wrapAnsi } from "./hub-ansi.js";

const ESC = String.fromCharCode(27);
const ALT_SCREEN_ON = `${ESC}[?1049h`;
const ALT_SCREEN_OFF = `${ESC}[?1049l`;
const HIDE_CURSOR = `${ESC}[?25l`;
/**
 * SGR button tracking: press/release and the wheel, with coordinates that survive
 * 200-column screens (the old X10 encoding is limited to 255).
 */
const MOUSE_ON = `${ESC}[?1000h${ESC}[?1002h${ESC}[?1006h`;
const MOUSE_OFF = `${ESC}[?1006l${ESC}[?1002l${ESC}[?1000l`;
// Built from the ESC constant: a control character inside a regex literal is unreadable and
// is exactly what the linter refuses.
const MOUSE_SEQUENCE = new RegExp(`^${ESC}\\[<(\\d+);(\\d+);(\\d+)([Mm])`);
const SHOW_CURSOR = `${ESC}[?25h`;
/** Bracketed paste: the terminal wraps a paste so newlines do not submit the prompt. */
const PASTE_ON = `${ESC}[?2004h`;
const PASTE_OFF = `${ESC}[?2004l`;
const BELL = String.fromCharCode(7);
const ANSI_ANYWHERE = new RegExp(`^${ESC}\\[[0-9;]*[A-Za-z]`);

export type Key =
  | { kind: "text"; value: string }
  | { kind: "enter" }
  | { kind: "tab" }
  | { kind: "escape" }
  | { kind: "backspace" }
  | { kind: "delete" }
  | { kind: "left" }
  | { kind: "right" }
  | { kind: "home" }
  | { kind: "end" }
  | { kind: "up" }
  | { kind: "down" }
  | { kind: "pageup" }
  | { kind: "pagedown" }
  | { kind: "interrupt" }
  | { kind: "eof" }
  | { kind: "clear" }
  | { kind: "killline" }
  | { kind: "killword" }
  | { kind: "palette" }
  | { kind: "refresh" }
  | { kind: "toggleSidebar" }
  | { kind: "help" }
  /** A left click in cell coordinates, 1-based, as the terminal reports it. */
  | { kind: "click"; x: number; y: number }
  /** Mouse motion while the left button is held: a text selection in progress. */
  | { kind: "drag"; x: number; y: number }
  /** Left button released: finish the selection. */
  | { kind: "release"; x: number; y: number }
  /** Text pasted by the terminal, between the bracketed-paste markers. */
  | { kind: "paste"; value: string }
  | { kind: "wheelup" }
  | { kind: "wheeldown" }
  | { kind: "none" };

/** Decodes one input chunk into keys. Exported: the decoder is the part worth testing. */
export function decodeKeys(chunk: string): Key[] {
  const keys: Key[] = [];
  let index = 0;
  while (index < chunk.length) {
    const char = chunk[index] ?? "";
    if (char === ESC) {
      const rest = chunk.slice(index);
      // SGR mouse: ESC [ < button ; column ; row (M press / m release). A release, a
      // drag or a right click has no action here and must not become a letter.
      if (rest.startsWith(`${ESC}[200~`)) {
        const end = chunk.indexOf(`${ESC}[201~`, index + 6);
        if (end === -1) {
          // A paste split across reads: keep what is here, the next chunk has the rest.
          const value = chunk.slice(index + 6);
          if (value) keys.push({ kind: "paste", value });
          index = chunk.length;
          continue;
        }
        keys.push({ kind: "paste", value: chunk.slice(index + 6, end) });
        index = end + 6;
        continue;
      }
      const mouse = MOUSE_SEQUENCE.exec(rest);
      if (mouse) {
        const button = Number(mouse[1]);
        const pressed = mouse[4] === "M";
        if (pressed && button === 0) {
          keys.push({ kind: "click", x: Number(mouse[2]), y: Number(mouse[3]) });
        } else if (pressed && button === 32) {
          keys.push({ kind: "drag", x: Number(mouse[2]), y: Number(mouse[3]) });
        } else if (!pressed && button === 0) {
          keys.push({ kind: "release", x: Number(mouse[2]), y: Number(mouse[3]) });
        } else if (pressed && button === 64) {
          keys.push({ kind: "wheelup" });
        } else if (pressed && button === 65) {
          keys.push({ kind: "wheeldown" });
        }
        index += mouse[0].length;
        continue;
      }
      // A prefix table beats a regex literal here: the sequences contain a control
      // character, and comparing strings keeps the decoder readable.
      const sequences: [string, Key][] = [
        [`${ESC}[A`, { kind: "up" }],
        [`${ESC}[B`, { kind: "down" }],
        [`${ESC}[C`, { kind: "right" }],
        [`${ESC}[D`, { kind: "left" }],
        [`${ESC}[H`, { kind: "home" }],
        [`${ESC}[F`, { kind: "end" }],
        [`${ESC}[3~`, { kind: "delete" }],
        [`${ESC}[5~`, { kind: "pageup" }],
        [`${ESC}[6~`, { kind: "pagedown" }],
        [`${ESC}[11~`, { kind: "help" }],
      ];
      const match = sequences.find(([sequence]) => rest.startsWith(sequence));
      if (match) {
        keys.push(match[1]);
        index += match[0].length;
        continue;
      }
      // A CSI chunk split across reads (the rest of the sequence is not here yet): swallow
      // it rather than typing "[A" into the prompt.
      const partial = rest.slice(1);
      if (partial.length > 0 && /^\[[0-9;<]*$/.test(partial)) {
        keys.push({ kind: "none" });
        index = chunk.length;
        continue;
      }
      keys.push({ kind: "escape" });
      index += 1;
      continue;
    }
    if (char === "\r" || char === "\n") {
      keys.push({ kind: "enter" });
      index += 1;
      continue;
    }
    if (char === "\t") {
      keys.push({ kind: "tab" });
      index += 1;
      continue;
    }
    if (char === "\u007f" || char === "\b") {
      keys.push({ kind: "backspace" });
      index += 1;
      continue;
    }
    if (char === "\u0003") {
      keys.push({ kind: "interrupt" });
      index += 1;
      continue;
    }
    if (char === "\u0004") {
      keys.push({ kind: "eof" });
      index += 1;
      continue;
    }
    if (char === "\u000c") {
      keys.push({ kind: "clear" });
      index += 1;
      continue;
    }
    if (char === "\u0015") {
      keys.push({ kind: "killline" });
      index += 1;
      continue;
    }
    if (char === "\u0017") {
      keys.push({ kind: "killword" });
      index += 1;
      continue;
    }
    if (char === "\u0001") {
      keys.push({ kind: "home" });
      index += 1;
      continue;
    }
    if (char === "\u0005") {
      keys.push({ kind: "end" });
      index += 1;
      continue;
    }
    if (char === "\u000b" || char === "\u0010") {
      keys.push({ kind: "palette" });
      index += 1;
      continue;
    }
    if (char === "\u0012") {
      keys.push({ kind: "refresh" });
      index += 1;
      continue;
    }
    if (char === "\u0002") {
      keys.push({ kind: "toggleSidebar" });
      index += 1;
      continue;
    }
    if (char < " ") {
      index += 1;
      continue;
    }
    keys.push({ kind: "text", value: char });
    index += 1;
  }
  return keys;
}

/**
 * Plain text between two screen cells, 1-based and inclusive.
 *
 * The hub owns the screen, so a drag does not select in the terminal: the frame is the
 * only source of the words a person sees, and this reads them back verbatim.
 */
export function selectionText(
  lines: string[],
  left: number,
  right: number,
  top: number,
  bottom: number
): string {
  const from = Math.max(1, Math.min(left, right));
  const to = Math.max(left, right);
  const first = Math.max(1, Math.min(top, bottom));
  const last = Math.max(top, bottom);
  const picked: string[] = [];
  for (let row = first; row <= last; row += 1) {
    const plain = stripAnsi(lines[row - 1] ?? "");
    picked.push(plain.slice(from - 1, to).replace(/\s+$/, ""));
  }
  return picked.join("\n").trim();
}

/** Inverse-video a column range of one ANSI line: the visible selection highlight. */
export function invertColumns(line: string, from: number, to: number): string {
  let column = 1;
  let result = "";
  let index = 0;
  while (index < line.length) {
    if (line[index] === ESC) {
      const match = ANSI_ANYWHERE.exec(line.slice(index));
      if (match) {
        result += match[0];
        index += match[0].length;
        continue;
      }
    }
    const point = line.codePointAt(index) ?? 0;
    const char = String.fromCodePoint(point);
    const inside = column >= from && column <= to;
    result += inside ? `${ESC}[7m${char}${ESC}[27m` : char;
    column += 1;
    index += char.length;
  }
  return result;
}

/** The OSC 52 sequence that puts text on the terminal clipboard. */
export function clipboardSequence(text: string): string {
  return `${ESC}]52;c;${Buffer.from(text, "utf8").toString("base64")}${BELL}`;
}

export interface TuiDeps {
  /** The project, run, sync and cloud state; rendered on demand so a login is visible immediately. */
  snapshot: () => HubSnapshot;
  /** Colour helpers, so this file never invents its own palette. */
  theme: HubTheme;
  dispatch: (argv: string[]) => Promise<number>;
  agent: (prompt: string) => Promise<number>;
  /** Runs an action that is neither a command nor an agent prompt (web links). */
  onUnknown: (command: string) => string;
  /** Rebuilds the snapshot after a command, a login or a refresh key. */
  refresh: () => Promise<void>;
}

interface MenuItem {
  command: string;
  description: string;
}

/** A rectangle of the frame that answers a left click, in 1-based terminal cells. */
interface HitRegion {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  run: (x: number) => void;
}

/** Prefix matches for what is being typed. Pure, so completion can be tested. */
export function completionsFor(buffer: string, commands = HUB_COMMANDS): MenuItem[] {
  if (!buffer.startsWith("/") || buffer.includes(" ")) return [];
  const needle = buffer.toLowerCase();
  return commands
    .filter((item) => item.command.toLowerCase().startsWith(needle))
    .map((item) => ({ command: item.command, description: item.description }));
}

const VIEW_LABELS: Record<HubView, string> = {
  home: tr("Accueil", "Home"),
  board: tr("Modules", "Module board"),
  activity: tr("Résultats", "Activity"),
  sync: tr("Envoi", "Sync"),
  account: tr("Compte", "Account"),
  manual: tr("Manuel", "Manual"),
  console: "Console",
};

/** Frames of the opening animation: 26 × 80 ms is just over two seconds. */
const INTRO_FRAMES = 26;
/** Frames of the reveal played when the view changes. */
const REVEAL_FRAMES = 6;
const ANIMATION_MS = 80;

export class HubTui {
  private buffer = "";
  private cursor = 0;
  private transcript: string[] = [];
  private pending = "";
  private history: string[] = [];
  private historyIndex = -1;
  private draft = "";
  private menuIndex = 0;
  private scroll = 0;
  private busy = false;
  private refreshing = false;
  private spinnerFrame = 0;
  private running = false;
  private renderTimer: NodeJS.Timeout | null = null;
  private animTimer: NodeJS.Timeout | null = null;
  private introFrame = INTRO_FRAMES;
  private revealFrame = 0;
  /** Ticks left of the brand shimmer: it runs on entry and after a view change, then rests. */
  private shimmerTicks = 40;
  private shimmerPhase = 0;
  private animTick = 0;
  private startedAt = Date.now();
  private lastRefreshAt = Date.now();
  private recent: string[] = [];
  private helpOpen = false;
  private helpScroll = 0;
  private interrupts = 0;
  private view: HubView = "home";
  /** The URL field of the home screen is focused: Enter scans instead of asking the agent. */
  private scanFocus = false;
  private selectedModule = 0;
  private paletteOpen = false;
  private paletteQuery = "";
  private paletteIndex = 0;
  private sidebarCollapsed = false;
  /** Rebuilt on every frame: what a click at each cell of the screen would do. */
  private hits: HitRegion[] = [];
  /** The plain text of the last frame, the source a mouse selection copies from. */
  private screenText: string[] = [];
  private selectAnchor: { x: number; y: number } | null = null;
  private selection: { left: number; right: number; top: number; bottom: number } | null = null;
  /** A short message shown in place of the hints (copied, not an address, ...). */
  private notice = "";
  private manualChapter = 0;
  private manualScroll = 0;
  private manualMaxScroll = 0;
  private manualHits: ManualHit[] = [];
  private originalStdoutWrite: typeof process.stdout.write;
  private originalStderrWrite: typeof process.stderr.write;

  constructor(private readonly deps: TuiDeps) {
    this.originalStdoutWrite = process.stdout.write.bind(process.stdout);
    this.originalStderrWrite = process.stderr.write.bind(process.stderr);
  }

  private get rows(): number {
    // A pty can report 0x0 before the first resize; treat that as "unknown", not as a
    // zero-height screen, or the frame comes out empty.
    const value = process.stdout.rows;
    return value && value > 0 ? value : 24;
  }

  private get columns(): number {
    const value = process.stdout.columns;
    return value && value > 0 ? value : 80;
  }

  private get menu(): MenuItem[] {
    if (this.buffer.startsWith("/") && !this.buffer.includes(" ")) {
      return completionsFor(this.buffer).slice(0, 6);
    }
    return [];
  }

  private get menuRows(): number {
    return this.paletteOpen || this.helpOpen ? 0 : this.menu.length ? this.menu.length + 1 : 0;
  }

  private get showSidebar(): boolean {
    return this.columns >= 96 && !this.sidebarCollapsed;
  }

  private get sidebarWidth(): number {
    return this.showSidebar ? 25 : 0;
  }

  private get mainWidth(): number {
    return Math.max(20, this.columns - this.sidebarWidth - (this.showSidebar ? 3 : 0));
  }

  private get mainHeight(): number {
    // Two header lines, the rule, the rule above the prompt, the prompt, the hint, the
    // status line and the completion menu each take one row. The old count forgot the
    // rule above the prompt, so the last row was cut and the cursor sat one line high.
    return Math.max(4, this.rows - 7 - this.menuRows);
  }

  private get paletteSections(): PaletteSection[] {
    return buildPaletteSections(this.paletteQuery, this.recent);
  }

  private get paletteList(): PaletteItem[] {
    return flattenPalette(this.paletteSections);
  }

  /** One tick of the animation clock. Repaints only when a moving thing is on screen. */
  private animate(): void {
    if (!this.running) return;
    this.animTick += 1;
    this.shimmerPhase += 1;
    if (this.introFrame > 0) this.introFrame -= 1;
    if (this.revealFrame > 0) this.revealFrame -= 1;
    if (this.shimmerTicks > 0) this.shimmerTicks -= 1;
    if (this.busy || this.refreshing) this.spinnerFrame += 1;
    const moving =
      this.shimmerTicks > 0 ||
      this.introFrame > 0 ||
      this.revealFrame > 0 ||
      this.busy ||
      this.refreshing;
    // About once a second when still, so "12s ago", the elapsed clock and a background
    // cloud answer never wait for a keypress to appear.
    if (moving || this.animTick % 12 === 0) this.render();
  }

  /** Runs the loop until `/exit`, Ctrl+D or end of input. */
  async run(): Promise<number> {
    this.running = true;
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    process.stdout.write(ALT_SCREEN_ON + HIDE_CURSOR + MOUSE_ON + PASTE_ON);

    // Everything a command prints lands in the transcript instead of the terminal.
    const capture = (chunk: unknown) => {
      this.append(chunk === null ? "" : String(chunk));
      return true;
    };
    process.stdout.write = capture as typeof process.stdout.write;
    process.stderr.write = capture as typeof process.stderr.write;

    const onResize = () => this.render();
    process.stdout.on("resize", onResize);
    const onData = (chunk: string) => {
      for (const key of decodeKeys(chunk)) this.handle(key);
    };
    stdin.on("data", onData);
    // End of input is a normal way to finish (a piped script, a closed terminal): without
    // this the loop waits for a key that will never come.
    const onEnd = () => this.quit();
    stdin.on("end", onEnd);

    // One animation clock for the whole screen: the brand shimmer, the opening bar, the
    // reveal on a view change and the spinner all read from it. Between animations it
    // ticks once a second so elapsed times and "checked … ago" stay true.
    this.startedAt = Date.now();
    this.animTimer = setInterval(() => this.animate(), ANIMATION_MS);
    this.render();

    try {
      await new Promise<void>((resolve) => {
        this.finish = resolve;
      });
    } finally {
      stdin.off("data", onData);
      stdin.off("end", onEnd);
      process.stdout.off("resize", onResize);
      process.stdout.write = this.originalStdoutWrite;
      process.stderr.write = this.originalStderrWrite;
      if (this.renderTimer) clearTimeout(this.renderTimer);
      if (this.animTimer) clearInterval(this.animTimer);
      process.stdout.write(SHOW_CURSOR + PASTE_OFF + MOUSE_OFF + ALT_SCREEN_OFF);
      if (!wasRaw) stdin.setRawMode?.(false);
      stdin.pause();
      this.running = false;
    }
    return 0;
  }

  private finish: () => void = () => undefined;

  private quit(): void {
    this.finish();
  }

  /** Opens the module board straight on one module (a card clicked on the home view). */
  private openBoardAt(index: number): void {
    const modules = this.deps.snapshot().modules;
    const clamped = Math.max(0, Math.min(index, Math.max(0, modules.length - 1)));
    this.helpOpen = false;
    this.paletteOpen = false;
    this.scroll = 0;
    this.revealFrame = REVEAL_FRAMES;
    this.shimmerTicks = Math.max(this.shimmerTicks, REVEAL_FRAMES + 4);
    this.view = "board";
    this.selectedModule = clamped;
    this.render();
  }

  private handleClick(x: number, y: number): void {
    // A click can become a drag; the release decides whether it copied text or stayed a click.
    this.selectAnchor = { x, y };
    this.selection = null;
    for (let index = this.hits.length - 1; index >= 0; index -= 1) {
      const hit = this.hits[index];
      if (!hit) continue;
      if (x >= hit.x1 && x <= hit.x2 && y >= hit.y1 && y <= hit.y2) {
        hit.run(x);
        return;
      }
    }
  }

  private handleDrag(x: number, y: number): void {
    const anchor = this.selectAnchor;
    if (!anchor) return;
    this.selection = {
      left: Math.min(anchor.x, x),
      right: Math.max(anchor.x, x),
      top: Math.min(anchor.y, y),
      bottom: Math.max(anchor.y, y),
    };
    this.render();
  }

  private handleRelease(): void {
    const selection = this.selection;
    const anchor = this.selectAnchor;
    this.selectAnchor = null;
    this.selection = null;
    if (!selection || !anchor) {
      this.render();
      return;
    }
    const single = selection.left === selection.right && selection.top === selection.bottom;
    const text = single
      ? ""
      : selectionText(
          this.screenText,
          selection.left,
          selection.right,
          selection.top,
          selection.bottom
        );
    if (text) this.copyToClipboard(text);
    this.render();
  }

  private copyToClipboard(text: string): void {
    if (!text) return;
    this.originalStdoutWrite(clipboardSequence(text));
    this.notice = tr(
      `${text.length} caractères copiés`,
      `Copied ${text.length} characters to the clipboard`
    );
  }

  /** Wheel: direction 1 is towards the end (down), -1 towards the start (up). */
  private handleWheel(direction: 1 | -1): void {
    if (this.paletteOpen) {
      const items = this.paletteList;
      if (items.length > 0) {
        this.paletteIndex = Math.max(0, Math.min(items.length - 1, this.paletteIndex + direction));
      }
      this.render();
      return;
    }
    if (this.helpOpen) {
      this.helpScroll = Math.max(0, this.helpScroll + direction * 3);
      this.render();
      return;
    }
    if (this.view === "manual") {
      this.manualScroll = Math.max(
        0,
        Math.min(this.manualMaxScroll, this.manualScroll + direction * 3)
      );
      this.render();
      return;
    }
    if (this.view === "console") {
      const max = Math.max(0, this.transcript.length - this.mainHeight);
      this.scroll = Math.max(0, Math.min(max, this.scroll - direction * 3));
      this.render();
      return;
    }
    if (this.view === "board") {
      const total = this.deps.snapshot().modules.length;
      if (total > 0) {
        this.selectedModule = (this.selectedModule + direction + total) % total;
        this.render();
      }
    }
  }

  private append(chunk: string): void {
    this.pending += chunk;
    const parts = this.pending.split("\n");
    this.pending = parts.pop() ?? "";
    for (const line of parts) this.push(line);
    this.scheduleRender();
  }

  private push(line: string): void {
    this.transcript.push(line.replace(/\r/g, ""));
    this.scroll = 0;
  }

  private pushText(text: string): void {
    for (const line of text.split("\n")) this.push(line);
  }

  private scheduleRender(): void {
    // Coalesce bursts: a command writing a hundred lines should not repaint a hundred times.
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.render();
    }, 16);
  }

  private setView(view: HubView): void {
    if (this.view !== view) {
      // A short reveal on the new title: the screen says "this changed" without a slide.
      this.revealFrame = REVEAL_FRAMES;
      this.shimmerTicks = Math.max(this.shimmerTicks, REVEAL_FRAMES + 4);
    }
    this.view = view;
    this.scroll = 0;
    this.helpOpen = false;
    if (view !== "board") this.selectedModule = 0;
    this.render();
  }

  private handle(key: Key): void {
    if (this.busy) {
      if (key.kind === "interrupt") {
        this.interrupts += 1;
        this.push(
          this.deps.theme.warn(tr("  Encore Ctrl+C pour quitter.", "  Ctrl+C again to leave."))
        );
        if (this.interrupts >= 2) this.quit();
        this.render();
      }
      return;
    }
    if (key.kind === "click") {
      this.handleClick(key.x, key.y);
      return;
    }
    if (key.kind === "drag") {
      this.handleDrag(key.x, key.y);
      return;
    }
    if (key.kind === "release") {
      this.handleRelease();
      return;
    }
    if (key.kind === "wheelup" || key.kind === "wheeldown") {
      this.handleWheel(key.kind === "wheeldown" ? 1 : -1);
      return;
    }
    if (key.kind === "paste") {
      this.notice = "";
      const raw = key.value.replace(/\r?\n/g, " ").replace(/\t/g, " ").trim();
      if (this.helpOpen) {
        if (raw === "?" || raw === "q") this.helpOpen = false;
        this.render();
        return;
      }
      const text = this.paletteOpen ? raw.replace(/\s+/g, " ").trim() : raw;
      if (this.paletteOpen) {
        if (text) {
          this.paletteQuery += text;
          this.paletteIndex = 0;
        }
        this.render();
        return;
      }
      if (text) {
        this.buffer = `${this.buffer.slice(0, this.cursor)}${text}${this.buffer.slice(this.cursor)}`;
        this.cursor += text.length;
        this.menuIndex = 0;
      }
      this.render();
      return;
    }
    if (this.helpOpen) {
      this.handleHelp(key);
      return;
    }
    if (this.paletteOpen) {
      this.handlePalette(key);
      return;
    }
    this.interrupts = key.kind === "interrupt" ? this.interrupts + 1 : 0;
    switch (key.kind) {
      case "palette":
        this.openPalette();
        return;
      case "refresh":
        void this.refresh();
        return;
      case "toggleSidebar":
        this.sidebarCollapsed = !this.sidebarCollapsed;
        break;
      case "help":
        this.showHelp();
        return;
      case "text": {
        this.notice = "";
        // `?` on an empty line opens the help at once; inside a sentence it is just a
        // character (a URL query or a French question both need it).
        if (key.value === "?" && this.buffer.length === 0) {
          this.showHelp();
          return;
        }
        if (
          this.view === "manual" &&
          this.buffer.length === 0 &&
          /^[1-9]$/.test(key.value) &&
          Number(key.value) <= MANUAL_CHAPTERS.length
        ) {
          this.selectManualChapter(Number(key.value) - 1);
          return;
        }
        this.buffer = `${this.buffer.slice(0, this.cursor)}${key.value}${this.buffer.slice(this.cursor)}`;
        this.cursor += key.value.length;
        this.menuIndex = 0;
        break;
      }
      case "backspace": {
        if (this.cursor === 0) break;
        this.buffer = `${this.buffer.slice(0, this.cursor - 1)}${this.buffer.slice(this.cursor)}`;
        this.cursor -= 1;
        this.menuIndex = 0;
        break;
      }
      case "delete": {
        if (this.cursor >= this.buffer.length) break;
        this.buffer = `${this.buffer.slice(0, this.cursor)}${this.buffer.slice(this.cursor + 1)}`;
        break;
      }
      case "left":
        this.cursor = Math.max(0, this.cursor - 1);
        break;
      case "right":
        this.cursor = Math.min(this.buffer.length, this.cursor + 1);
        break;
      case "home":
        this.cursor = 0;
        break;
      case "end":
        this.cursor = this.buffer.length;
        break;
      case "killline":
        this.buffer = this.buffer.slice(this.cursor);
        this.cursor = 0;
        break;
      case "killword": {
        const head = this.buffer.slice(0, this.cursor).replace(/\s*\S*$/, "");
        this.buffer = head + this.buffer.slice(this.cursor);
        this.cursor = head.length;
        break;
      }
      case "escape":
        if (this.buffer.length > 0) {
          this.buffer = "";
          this.cursor = 0;
          this.menuIndex = 0;
          break;
        }
        if (this.view !== "home") {
          this.setView("home");
          return;
        }
        break;
      case "tab": {
        const menu = this.menu;
        if (!menu.length) break;
        // Complete the highlighted entry. With a single match there is nothing to choose.
        const chosen = menu[Math.min(this.menuIndex, menu.length - 1)];
        if (!chosen) break;
        this.buffer = `${chosen.command} `;
        this.cursor = this.buffer.length;
        this.menuIndex = 0;
        break;
      }
      case "up": {
        if (this.view === "manual" && this.buffer.length === 0) {
          this.selectManualChapter(
            (this.manualChapter - 1 + MANUAL_CHAPTERS.length) % MANUAL_CHAPTERS.length
          );
          return;
        }
        if (this.view === "board" && this.buffer.length === 0) {
          this.selectedModule =
            (this.selectedModule - 1 + this.deps.snapshot().modules.length) %
            this.deps.snapshot().modules.length;
          break;
        }
        const menu = this.menu;
        if (menu.length) {
          this.menuIndex = (this.menuIndex - 1 + menu.length) % menu.length;
          break;
        }
        if (!this.history.length) break;
        if (this.historyIndex === -1) {
          this.draft = this.buffer;
          this.historyIndex = this.history.length - 1;
        } else {
          this.historyIndex = Math.max(0, this.historyIndex - 1);
        }
        this.buffer = this.history[this.historyIndex] ?? "";
        this.cursor = this.buffer.length;
        break;
      }
      case "down": {
        if (this.view === "manual" && this.buffer.length === 0) {
          this.selectManualChapter((this.manualChapter + 1) % MANUAL_CHAPTERS.length);
          return;
        }
        if (this.view === "board" && this.buffer.length === 0) {
          this.selectedModule = (this.selectedModule + 1) % this.deps.snapshot().modules.length;
          break;
        }
        const menu = this.menu;
        if (menu.length) {
          this.menuIndex = (this.menuIndex + 1) % menu.length;
          break;
        }
        if (this.historyIndex === -1) break;
        if (this.historyIndex >= this.history.length - 1) {
          this.historyIndex = -1;
          this.buffer = this.draft;
        } else {
          this.historyIndex += 1;
          this.buffer = this.history[this.historyIndex] ?? "";
        }
        this.cursor = this.buffer.length;
        break;
      }
      case "pageup":
        if (this.view === "manual") {
          this.manualScroll = Math.max(0, this.manualScroll - Math.max(1, this.mainHeight - 4));
          break;
        }
        this.scroll = Math.min(
          Math.max(0, this.transcript.length - this.mainHeight),
          this.scroll + this.mainHeight
        );
        break;
      case "pagedown":
        if (this.view === "manual") {
          this.manualScroll = Math.min(
            this.manualMaxScroll,
            this.manualScroll + Math.max(1, this.mainHeight - 4)
          );
          break;
        }
        this.scroll = Math.max(0, this.scroll - this.mainHeight);
        break;
      case "clear": {
        this.transcript = [];
        this.pending = "";
        this.scroll = 0;
        this.view = "console";
        break;
      }
      case "eof":
        if (this.buffer.length === 0) {
          this.quit();
          return;
        }
        break;
      case "interrupt":
        if (this.buffer.length > 0) {
          this.buffer = "";
          this.cursor = 0;
          this.interrupts = 0;
          break;
        }
        if (this.interrupts >= 2) {
          this.quit();
          return;
        }
        this.push(
          this.deps.theme.warn(tr("  Encore Ctrl+C pour quitter.", "  Ctrl+C again to leave."))
        );
        break;
      case "enter":
        // On the module board, Enter runs the highlighted module. It used to do nothing:
        // the handler only submitted the (empty) prompt line.
        if (this.view === "board" && this.buffer.length === 0) {
          this.runSelected();
          return;
        }
        // The home screen asks one question: which site? Enter on an empty line focuses
        // the URL field, and Enter on an address scans it. A sentence still goes to the
        // agent, so the two paths never compete.
        if (this.view === "home" && this.buffer.length === 0) {
          this.focusScan();
          return;
        }
        if (this.view === "home" && !this.buffer.startsWith("/")) {
          if (this.scanFocus || looksLikeUrl(this.buffer)) {
            this.runScan();
            return;
          }
          // A sentence on the home screen used to become an agent prompt, which answered
          // "connect a model" to someone trying to scan. Say what the two paths are.
          this.notice = tr(
            "Ce n'est pas une adresse. Site : https://exemple.fr  ·  Agent : /agent <texte>",
            "Not a site address. Scan: https://exemple.fr  ·  Agent: /agent <text>"
          );
          this.render();
          return;
        }
        if (this.scanFocus) {
          this.runScan();
          return;
        }
        this.submit();
        return;
      case "none":
        break;
    }
    this.render();
  }

  private openPalette(): void {
    this.paletteOpen = true;
    this.paletteQuery = "";
    this.paletteIndex = 0;
    this.render();
  }

  private closePalette(): void {
    this.paletteOpen = false;
    this.paletteQuery = "";
    this.paletteIndex = 0;
    this.render();
  }

  private handlePalette(key: Key): void {
    switch (key.kind) {
      case "escape":
        this.closePalette();
        return;
      case "up": {
        const items = this.paletteList;
        if (items.length) this.paletteIndex = (this.paletteIndex - 1 + items.length) % items.length;
        break;
      }
      case "down": {
        const items = this.paletteList;
        if (items.length) this.paletteIndex = (this.paletteIndex + 1) % items.length;
        break;
      }
      case "backspace":
        this.paletteQuery = this.paletteQuery.slice(0, -1);
        this.paletteIndex = 0;
        break;
      case "text":
        this.paletteQuery += key.value;
        this.paletteIndex = 0;
        break;
      case "paste": {
        const text = key.value.replace(/\s+/g, " ").trim();
        if (text) this.paletteQuery += text;
        this.paletteIndex = 0;
        break;
      }
      case "enter": {
        const item = this.paletteList[Math.min(this.paletteIndex, this.paletteList.length - 1)];
        if (item) {
          this.paletteOpen = false;
          this.submitLine(item.command);
          return;
        }
        break;
      }
      case "tab": {
        const item = this.paletteList[Math.min(this.paletteIndex, this.paletteList.length - 1)];
        if (item) {
          this.paletteQuery = item.command;
          this.paletteIndex = 0;
        }
        break;
      }
      default:
        break;
    }
    this.render();
  }

  private submit(): void {
    const line = this.buffer.trim();
    this.buffer = "";
    this.cursor = 0;
    this.menuIndex = 0;
    this.scroll = 0;
    if (!line) return;
    this.submitLine(line);
  }

  private submitLine(line: string): void {
    this.history.push(line);
    this.recent = [line, ...this.recent.filter((entry) => entry !== line)].slice(0, 6);
    this.historyIndex = -1;
    const action = parseHubLine(line);
    if (action.kind === "empty") return;
    // An address typed in any view is a scan, not a request to the agent: a person who
    // pastes their site address does not want to connect a model first.
    if (action.kind === "agent") {
      const url = normalizeUrl(line);
      if (url) {
        this.view = "console";
        this.push(`${this.deps.theme.accent("❯")} /scan ${url}`);
        void this.execute({ kind: "dispatch", argv: ["scan", url] });
        return;
      }
    }
    if (action.kind === "exit") {
      this.quit();
      return;
    }
    if (action.kind === "help") {
      this.showHelp();
      return;
    }
    if (action.kind === "history") {
      this.showHistory();
      return;
    }
    if (action.kind === "view") {
      this.setView(action.view);
      return;
    }
    if (action.kind === "unknown") {
      this.view = "console";
      this.pushText(this.deps.onUnknown(action.command));
      this.render();
      return;
    }
    if (action.kind === "dispatch" && action.argv[0] === "__copy__") {
      const text = this.transcript
        .map((line) => stripAnsi(line).trimEnd())
        .join("\n")
        .trim();
      if (text) {
        this.copyToClipboard(text);
      } else {
        this.notice = tr("Rien à copier", "Nothing to copy yet");
      }
      this.render();
      return;
    }
    if (action.kind === "dispatch" && action.argv[0] === "__clear__") {
      this.transcript = [];
      this.pending = "";
      this.view = "console";
      this.render();
      return;
    }
    this.view = "console";
    this.push(`${this.deps.theme.accent("❯")} ${line}`);
    void this.execute(action);
  }

  private showHelp(): void {
    this.helpOpen = true;
    this.helpScroll = 0;
    this.render();
  }

  /** The help overlay: scrollable, closed by Esc (or ? again). */
  private handleHelp(key: Key): void {
    const page = Math.max(1, this.mainHeight - 6);
    switch (key.kind) {
      case "escape":
      case "help":
        this.helpOpen = false;
        break;
      case "up":
        this.helpScroll = Math.max(0, this.helpScroll - 1);
        break;
      case "down":
        this.helpScroll += 1;
        break;
      case "pageup":
        this.helpScroll = Math.max(0, this.helpScroll - page);
        break;
      case "pagedown":
        this.helpScroll += page;
        break;
      case "text":
        if (key.value === "?" || key.value === "q") this.helpOpen = false;
        break;
      case "enter":
        this.helpOpen = false;
        break;
      default:
        break;
    }
    this.render();
  }

  private showHistory(): void {
    this.view = "console";
    this.push(this.deps.theme.bold(tr("  Commandes de cette session", "  History (this session)")));
    if (this.history.length === 0) {
      this.push(
        this.deps.theme.dim(
          tr("  Rien pour l'instant.", "  Nothing yet. Type a command or a prompt.")
        )
      );
    } else {
      const first = Math.max(0, this.history.length - 20);
      for (const [index, line] of this.history.slice(first).entries()) {
        this.push(this.deps.theme.dim(`  ${String(first + index + 1).padStart(2, "0")}  ${line}`));
      }
    }
    this.render();
  }

  private async refresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    this.startedAt = Date.now();
    this.render();
    try {
      await this.deps.refresh();
    } catch (error) {
      this.push(
        this.deps.theme.warn(`  ${error instanceof Error ? error.message : String(error)}`)
      );
    } finally {
      this.refreshing = false;
      this.lastRefreshAt = Date.now();
      this.render();
    }
  }

  private selectManualChapter(index: number): void {
    this.manualChapter = Math.max(0, Math.min(index, MANUAL_CHAPTERS.length - 1));
    this.manualScroll = 0;
    this.revealFrame = REVEAL_FRAMES;
    this.render();
  }

  /** Runs what a manual button promises: a view, a command, the scan field, help. */
  private runManualAction(action: ManualAction): void {
    switch (action.kind) {
      case "tab":
        this.selectManualChapter(action.chapter);
        return;
      case "view":
        this.setView(action.view);
        return;
      case "line":
        this.submitLine(action.line);
        return;
      case "focusScan":
        this.setView("home");
        this.focusScan();
        return;
      case "help":
        this.showHelp();
        return;
      case "palette":
        this.openPalette();
        return;
    }
  }

  /** Puts the cursor in the URL field of the home screen. */
  private focusScan(): void {
    this.view = "home";
    this.scanFocus = true;
    this.notice = tr(
      "Tapez l'adresse du site, puis Entrée. Exemple : https://exemple.fr",
      "Type the site address, then press Enter. Example: https://exemple.fr"
    );
    this.render();
  }

  /** Scans the address in the field, or explains what an address looks like. */
  private runScan(): void {
    const raw = this.buffer.trim();
    if (!raw) {
      this.focusScan();
      return;
    }
    const url = normalizeUrl(raw);
    if (!url) {
      this.scanFocus = true;
      this.notice = tr(
        `Ce n'est pas une adresse : ${raw}. Exemple : https://exemple.fr`,
        `Not a site address: ${raw}. Example: https://exemple.fr`
      );
      this.render();
      return;
    }
    this.scanFocus = false;
    this.notice = "";
    // The parser only dispatches lines that start with "/": a bare "scan …" would go to
    // the agent, which is not what the button promises.
    this.submitLine(`/scan ${url}`);
  }

  private runSelected(): void {
    const module = this.deps.snapshot().modules[this.selectedModule];
    if (!module) return;
    if (module.action.kind === "prompt") {
      // The trailing space matters: `/fail https://…` is two words, `/failhttps://…` is not.
      this.buffer = `${module.action.text} `;
      this.cursor = this.buffer.length;
      this.view = "home";
      this.render();
      return;
    }
    this.view = "console";
    this.push(`${this.deps.theme.accent("❯")} ${module.command}`);
    void this.execute({ kind: "dispatch", argv: module.action.argv });
  }

  private async execute(action: HubAction): Promise<void> {
    this.busy = true;
    this.startedAt = Date.now();
    this.render();
    try {
      if (action.kind === "agent") {
        await this.deps.agent(action.prompt);
      } else if (action.kind === "dispatch") {
        await this.deps.dispatch(action.argv);
      }
    } catch (error) {
      this.push(
        this.deps.theme.warn(`  ${error instanceof Error ? error.message : String(error)}`)
      );
    } finally {
      this.busy = false;
      this.lastRefreshAt = Date.now();
      if (this.pending) {
        this.push(this.pending);
        this.pending = "";
      }
      try {
        await this.deps.refresh();
      } catch {
        // A refresh failure must not erase the command's output or its exit code.
      }
      this.render();
    }
  }

  private lineWithRight(left: string, right: string, width: number): string {
    const gap = Math.max(1, width - visibleWidth(left) - visibleWidth(right));
    return `${left}${" ".repeat(gap)}${right}`;
  }

  /** The keys that apply right now, not a fixed list nobody reads. */
  private hintLine(): string {
    const theme = this.deps.theme;
    const key = (name: string) => theme.bold(name);
    const sep = theme.dim("  ·  ");
    // A notice answers the last action (copied, not an address); it takes the hint row
    // so the person reads it where their eyes already are.
    if (this.notice) return `  ${theme.info(this.notice)}`;
    if (this.helpOpen) {
      return `  ${key("↑↓")} ${theme.dim(tr("défiler", "scroll"))}${sep}${key("PgUp/PgDn")} ${theme.dim("page")}${sep}${key(tr("Échap", "Esc"))} ${theme.dim(tr("fermer", "close help"))}`;
    }
    if (this.paletteOpen) {
      return `  ${key("↑↓")} ${theme.dim(tr("choisir", "move"))}${sep}${key(tr("Entrée", "Enter"))} ${theme.dim(tr("lancer", "run"))}${sep}${key("Tab")} ${theme.dim(tr("compléter", "complete"))}${sep}${key(tr("Échap", "Esc"))} ${theme.dim(tr("fermer", "close"))}`;
    }
    if (this.view === "board") {
      return `  ${key("↑↓")} ${theme.dim(tr("choisir", "select module"))}${sep}${key(tr("Entrée", "Enter"))} ${theme.dim(tr("lancer", "run"))}${sep}${key(tr("Échap", "Esc"))} ${theme.dim(tr("accueil", "home"))}${sep}${key("?")} ${theme.dim(tr("aide", "help"))}`;
    }
    if (this.view === "manual") {
      return `  ${key("↑↓ / 1–8")} ${theme.dim(tr("chapitre", "chapter"))}${sep}${key("PgUp/PgDn")} ${theme.dim(tr("défiler", "scroll"))}${sep}${key(tr("clic", "click"))} ${theme.dim(tr("bouton", "button"))}${sep}${key(tr("Échap", "Esc"))} ${theme.dim(tr("accueil", "home"))}${sep}${key("?")} ${theme.dim(tr("aide", "help"))}`;
    }
    if (this.view === "console") {
      return `  ${key("PgUp/PgDn")} ${theme.dim(tr("défiler", "scroll"))}${sep}${key("Ctrl+L")} ${theme.dim(tr("vider", "clear"))}${sep}${key("Tab")} ${theme.dim(tr("compléter", "complete"))}${sep}${key("?")} ${theme.dim(tr("aide", "help"))}${sep}${key("Ctrl+K")} ${theme.dim(tr("commandes", "palette"))}`;
    }
    return `  ${key(tr("Entrée", "Enter"))} ${theme.dim(tr("vérifier un site", "scan a site"))}${sep}${key("↑↓")} ${theme.dim(tr("historique", "history"))}${sep}${key("Tab")} ${theme.dim(tr("compléter", "complete"))}${sep}${key("?")} ${theme.dim(tr("aide", "help"))}${sep}${key("Ctrl+K")} ${theme.dim(tr("commandes", "palette"))}${sep}${key("Ctrl+R")} ${theme.dim(tr("actualiser", "refresh"))}${sep}${key("Ctrl+C ×2")} ${theme.dim(tr("quitter", "quit"))}`;
  }

  /** The brand word with a highlight sweeping across it while the animation is awake. */
  private brand(): string {
    const theme = this.deps.theme;
    if (this.shimmerTicks <= 0) return theme.bold(theme.accent("PROOFCORE"));
    const paint =
      theme.shade ??
      ((text: string, level: number) =>
        level >= 3 ? theme.bold(theme.accent(text)) : theme.accent(text));
    return shimmer("PROOFCORE", this.shimmerPhase, paint, 4);
  }

  private headerLines(): string[] {
    const snapshot = this.deps.snapshot();
    const theme = this.deps.theme;
    const left = `  ${this.brand()} ${theme.dim(tr("CONSOLE", "COMMAND CENTER"))}`;
    const line1 = this.lineWithRight(left, `${theme.dim(`v${snapshot.version}`)}  `, this.columns);

    let line2: string;
    if (this.introFrame > 0) {
      const ratio = introRatio(this.introFrame, INTRO_FRAMES);
      line2 = `  ${theme.dim(tr("ouverture", "loading workspace"))} ${theme.accent(bar(ratio, 16, "━", "─"))} ${theme.bold(`${Math.round(ratio * 100)}%`)}  ${theme.dim(snapshot.workspace)}`;
    } else {
      const cloud =
        snapshot.cloud.state === "ready"
          ? theme.info(`● ${snapshot.cloud.email ?? "cloud"}`)
          : snapshot.cloud.state === "loading"
            ? theme.dim(tr("◌ compte : vérification", "◌ cloud: checking"))
            : snapshot.cloud.state === "error"
              ? theme.error(tr("● compte : erreur", "● cloud: error"))
              : theme.dim(tr("○ non connecté", "○ cloud: signed out"));
      const config = snapshot.config
        ? theme.ok(`● ${snapshot.config.path}`)
        : theme.warn(tr("○ sans configuration", "○ no config"));
      const core = snapshot.modules.filter((item) => ["world", "flow", "exit"].includes(item.id));
      const ready = core.filter((item) => item.ready).length;
      const modules =
        ready === core.length
          ? theme.ok(`● ${ready}/${core.length} modules`)
          : theme.warn(`● ${ready}/${core.length} modules`);
      line2 = `  ${theme.dim(snapshot.workspace)}  ${theme.dim("·")}  ${config}  ${theme.dim("·")}  ${modules}  ${theme.dim("·")}  ${cloud}`;
    }
    const right = `${theme.bold("Ctrl+K")} ${theme.dim(tr("commandes", "palette"))}`;
    return [line1, this.lineWithRight(line2, `${right}  `, this.columns)];
  }

  private statusLine(): string {
    const theme = this.deps.theme;
    const snapshot = this.deps.snapshot();
    const sync = snapshot.sync;
    const syncDot =
      sync.configured && sync.tokenPresent
        ? theme.ok(tr("● envoi", "● sync"))
        : theme.dim(tr("○ envoi", "○ sync"));
    const run = snapshot.lastRun;
    const runText = run
      ? `${theme.dim(tr("dernier", "last"))} ${run.status === "PASSED" || run.status === "COMPLETED" ? theme.ok(runLabel(run.status)) : theme.warn(runLabel(run.status))}`
      : theme.dim(tr("aucun résultat", "last —"));
    const spinner =
      this.busy || this.refreshing
        ? `${theme.accent(spinnerGlyph(this.spinnerFrame))} ${theme.dim(this.busy ? tr("en cours", "working") : tr("actualisation", "refreshing"))} ${theme.dim(formatElapsed(Date.now() - this.startedAt))}  `
        : "";
    const checked = theme.dim(
      `${tr("à jour", "checked")} ${formatAge(Date.now() - this.lastRefreshAt)}`
    );
    return `  ${spinner}${theme.dim(tr("écran", "view"))} ${theme.accent(VIEW_LABELS[this.view])}  ${theme.dim("·")}  ${syncDot}  ${theme.dim("·")}  ${runText}  ${theme.dim("·")}  ${theme.dim(snapshot.account)}  ${theme.dim("·")}  ${checked}`;
  }

  private sidebarLines(height: number): string[] {
    const theme = this.deps.theme;
    const snapshot = this.deps.snapshot();
    const lines: string[] = [""];
    lines.push(` ${theme.dim(tr("DOSSIER", "WORKSPACE"))}`);
    lines.push(` ${theme.bold(snapshot.workspace)}`);
    lines.push(
      ` ${snapshot.config ? theme.dim(snapshot.config.projectName) : theme.warn(tr("sans configuration", "no config"))}`
    );
    lines.push(` ${theme.dim("─".repeat(21))}`);
    lines.push(` ${theme.dim(tr("ÉCRANS", "NAVIGATE"))}`);
    const views: HubView[] = ["home", "board", "activity", "sync", "account", "manual"];
    for (const view of views) {
      const active = this.view === view;
      const marker = active ? theme.accent("▌") : theme.dim(" ");
      const label = active ? theme.bold(VIEW_LABELS[view]) : theme.dim(VIEW_LABELS[view]);
      lines.push(` ${marker} ${label}`);
    }
    lines.push(` ${theme.dim("─".repeat(21))}`);
    lines.push(` ${theme.dim(tr("COMPTE", "CLOUD"))}`);
    if (snapshot.cloud.state === "ready") {
      lines.push(
        ` ${theme.ok("●")} ${theme.dim(snapshot.cloud.email ?? tr("connecté", "signed in"))}`
      );
      lines.push(
        ` ${theme.dim(`${snapshot.cloud.planName ?? "plan"} · ${snapshot.cloud.projects ?? 0} ${tr("projets", "projects")}`)}`
      );
    } else {
      lines.push(
        ` ${theme.dim(snapshot.cloud.state === "loading" ? tr("◌ vérification", "○ loading") : snapshot.cloud.state === "error" ? tr("● erreur", "○ error") : tr("○ non connecté", "○ signed-out"))}`
      );
      lines.push(` ${theme.dim(tr("lancez /login", "run /login"))}`);
    }
    lines.push(` ${theme.dim("─".repeat(21))}`);
    lines.push(` ${theme.dim(tr("TOUCHES", "KEYS"))}`);
    lines.push(` ${theme.bold("Ctrl+K")} ${theme.dim(tr("commandes", "palette"))}`);
    lines.push(` ${theme.bold("Ctrl+R")} ${theme.dim(tr("actualiser", "refresh"))}`);
    lines.push(` ${theme.bold("Ctrl+B")} ${theme.dim(tr("menu", "sidebar"))}`);
    lines.push(` ${theme.bold("?")}      ${theme.dim(tr("aide", "help"))}`);
    lines.push(` ${theme.bold("Esc")}    ${theme.dim(tr("accueil", "home"))}`);
    lines.push(` ${theme.dim("─".repeat(21))}`);
    lines.push(` ${theme.dim("SESSION")}`);
    lines.push(
      ` ${theme.dim(tr(`ouverte depuis ${formatElapsed(Date.now() - this.startedAt)}`, `started ${formatElapsed(Date.now() - this.startedAt)} ago`))}`
    );
    lines.push(
      ` ${theme.dim(count(this.recent.length, ["commande", "commandes"], ["recent command", "recent commands"]))}`
    );
    while (lines.length < height) lines.push("");
    return lines.slice(0, height);
  }

  private renderMain(): string[] {
    const theme = this.deps.theme;
    const snapshot = this.deps.snapshot();
    if (this.helpOpen) {
      return renderHelpPage(this.mainWidth, this.mainHeight, this.helpScroll, theme);
    }
    if (this.paletteOpen) {
      return renderPaletteSections(
        this.paletteSections,
        this.paletteIndex,
        this.mainWidth,
        theme,
        this.paletteQuery
      );
    }
    let body: string[];
    switch (this.view) {
      case "board":
        body = renderBoard(snapshot, this.selectedModule, this.mainWidth, theme);
        break;
      case "activity":
        body = renderActivity(snapshot, this.mainWidth, theme);
        break;
      case "sync":
        body = renderSync(snapshot, this.mainWidth, theme);
        break;
      case "account":
        body = renderAccount(snapshot, this.mainWidth, theme);
        break;
      case "manual": {
        const rendered = renderManual(
          this.manualChapter,
          this.mainWidth,
          this.mainHeight,
          this.manualScroll,
          theme
        );
        this.manualHits = rendered.hits;
        this.manualMaxScroll = rendered.maxScroll;
        this.manualScroll = Math.min(this.manualScroll, rendered.maxScroll);
        this.manualChapter = rendered.chapter;
        body = rendered.lines;
        break;
      }
      case "console":
        return renderConsole(this.transcript, this.mainWidth, this.mainHeight, this.scroll, theme);
      default:
        body = [
          ...renderScanPanel(this.buffer, this.mainWidth, theme),
          ...renderHome(snapshot, this.mainWidth, theme),
        ];
        break;
    }
    return this.withReveal(body);
  }

  /** While the reveal plays, the first line carrying the view title gets a bright wash. */
  private withReveal(body: string[]): string[] {
    if (this.revealFrame <= 0) return body;
    const theme = this.deps.theme;
    const paint =
      theme.shade ??
      ((text: string, level: number) => (level >= 3 ? theme.bold(theme.accent(text)) : text));
    // The reveal is a highlight decaying over the first heading line ("◆ HOME" etc.).
    const line = body.findIndex((entry) => entry.includes("◆"));
    if (line === -1) return body;
    const target = body[line] ?? "";
    const out = [...body];
    out[line] = shimmer(target, this.revealFrame * 3, paint, 3);
    return out;
  }

  /**
   * Records what a left click at each cell of the frame would do.
   *
   * Built from the frame that was just painted, not from a second layout formula: a click
   * lands on the row the person can see, whatever the width or the view.
   */
  private buildHitRegions(main: string[], height: number, columns: number): void {
    const hits: HitRegion[] = [];
    const add = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      run: (x: number) => void
    ): void => {
      hits.push({
        x1: Math.min(x1, x2),
        x2: Math.max(x1, x2),
        y1: Math.min(y1, y2),
        y2: Math.max(y1, y2),
        run,
      });
    };
    // Rows 1..3 are the two header lines and their rule; the main area starts at row 4.
    const baseY = 4;
    const baseX = this.showSidebar ? this.sidebarWidth + 3 : 0;

    if (!this.paletteOpen && !this.helpOpen) {
      // The right corner of the header announces the palette: clicking it opens the palette.
      add(columns - 17, 2, columns, 2, () => this.openPalette());
      if (this.showSidebar) {
        const sidebar = this.sidebarLines(height);
        const views: HubView[] = ["home", "board", "activity", "sync", "account", "manual"];
        for (const view of views) {
          const label = VIEW_LABELS[view];
          const row = sidebar.findIndex((line) => {
            const text = stripAnsi(line)
              .trim()
              .replace(/^[▌▸]\s*/, "");
            return text === label;
          });
          if (row >= 0) {
            add(1, baseY + row, this.sidebarWidth, baseY + row, () => this.setView(view));
          }
        }
        // Every sidebar line answers a click: the cloud state opens the login or Sync,
        // the key hints do what they say, and the workspace/session blocks open Account
        // and Activity. A clickable page must not have dead corners.
        let section = "";
        sidebar.forEach((line, row) => {
          const text = stripAnsi(line).trim();
          const y = baseY + row;
          const hit = (fn: () => void) => add(1, y, this.sidebarWidth, y, fn);
          if (text.length === 0) return;
          if (text.startsWith("─")) {
            section = "";
            return;
          }
          if (text === tr("DOSSIER", "WORKSPACE") || text.startsWith("WORKSPACE ")) {
            section = "workspace";
            hit(() => this.setView("account"));
            return;
          }
          if (text.startsWith(tr("COMPTE", "CLOUD"))) {
            section = "cloud";
            hit(() => this.setView("sync"));
            return;
          }
          if (text.startsWith(tr("TOUCHES", "KEYS"))) {
            section = "keys";
            hit(() => this.showHelp());
            return;
          }
          if (text.startsWith("SESSION")) {
            section = "session";
            hit(() => this.setView("activity"));
            return;
          }
          if (section === "keys") {
            if (text.startsWith("Ctrl+K")) hit(() => this.openPalette());
            else if (text.startsWith("Ctrl+R")) hit(() => void this.refresh());
            else if (text.startsWith("Ctrl+B"))
              hit(() => {
                this.sidebarCollapsed = true;
                this.render();
              });
            else if (text.startsWith("?")) hit(() => this.showHelp());
            else if (text.startsWith("Esc")) hit(() => this.setView("home"));
            return;
          }
          if (section === "cloud") {
            if (text.includes("/login")) hit(() => this.submitLine("/login"));
            else hit(() => this.setView("sync"));
            return;
          }
          if (section === "workspace") {
            hit(() => this.setView("account"));
            return;
          }
          if (section === "session") {
            hit(() => this.setView("activity"));
          }
        });
      }
    }

    if (this.paletteOpen) {
      const sections = this.paletteSections;
      const flat = flattenPalette(sections);
      for (const row of paletteVisibleRows(sections, this.paletteIndex)) {
        const item = flat[row.index];
        if (!item) continue;
        const y = baseY + row.line;
        add(baseX + 1, y, baseX + this.mainWidth, y, () => {
          this.paletteIndex = row.index;
          this.paletteOpen = false;
          this.paletteQuery = "";
          this.submitLine(item.command);
        });
      }
      this.hits = hits;
      return;
    }

    if (this.helpOpen) {
      // The footer of the help panel says "Esc close": clicking it closes.
      const footerY = baseY + height - 2;
      add(baseX + 1, footerY, baseX + this.mainWidth, footerY, () => {
        this.helpOpen = false;
        this.render();
      });
      this.hits = hits;
      return;
    }

    // The home scan panel: the URL line focuses the field, the button scans what it holds.
    if (this.view === "home") {
      const urlRow = main.findIndex((line) => stripAnsi(line).includes("URL  "));
      if (urlRow >= 0) {
        add(baseX, baseY + urlRow, baseX + this.mainWidth, baseY + urlRow, () => this.focusScan());
      }
      const buttonRow = main.findIndex((line) => stripAnsi(line).includes(scanButton()));
      if (buttonRow >= 0) {
        add(baseX, baseY + buttonRow, baseX + this.mainWidth, baseY + buttonRow, () =>
          this.runScan()
        );
      }
    }

    if (this.view === "manual") {
      for (const hit of this.manualHits) {
        add(baseX + hit.col1, baseY + hit.row, baseX + hit.col2, baseY + hit.row, () =>
          this.runManualAction(hit.action)
        );
      }
    }

    // The prompt line: a click puts the cursor at the character under the pointer.
    const promptY = baseY + height + 1;
    add(1, promptY, columns, promptY, (x) => {
      this.cursor = Math.max(0, Math.min(this.buffer.length, x - 3));
      this.render();
    });

    // Any line that shows a command runs it: the quick-start hints, the sync actions and
    // the account shortcuts are all clickable, not just decoration.
    if (this.view !== "console") {
      const commands = [
        "/sync now",
        "/board",
        "/test",
        "/agent",
        "/modules",
        "/login",
        "/logout",
        "/whoami",
        "/projects",
        "/report",
        "/init",
        "/explain",
        "/update",
        "/billing",
      ];
      for (const [row, line] of main.entries()) {
        const text = stripAnsi(line);
        const command = commands.find((entry) => text.includes(entry));
        if (!command) continue;
        add(baseX + 1, baseY + row, baseX + this.mainWidth, baseY + row, () =>
          this.submitLine(command)
        );
      }
    }

    if (this.view === "board") {
      const modules = this.deps.snapshot().modules;
      const wide = this.mainWidth >= 78;
      const left = wide ? Math.max(32, Math.floor(this.mainWidth * 0.56)) : this.mainWidth;
      for (let index = 0; index < modules.length; index += 1) {
        const y = baseY + 3 + index;
        add(baseX + 1, y, baseX + left, y, () => {
          if (this.selectedModule === index) {
            this.runSelected();
          } else {
            this.selectedModule = index;
            this.render();
          }
        });
      }
      if (wide) {
        // The detail panel repeats the command of the selected module: clicking it runs.
        add(baseX + left + 1, baseY + 3, baseX + this.mainWidth, baseY + 3 + 12, () =>
          this.runSelected()
        );
      }
    }

    if (this.view === "home") {
      const modules = this.deps.snapshot().modules;
      const stripped = main.map((line) => stripAnsi(line));
      for (const [index, module] of modules.entries()) {
        const needle = `╭ ${module.label}`;
        const row = stripped.findIndex((line) => line.includes(needle));
        if (row < 0) continue;
        const textRow = stripped[row] ?? "";
        const x1 = textRow.indexOf(needle);
        let bottom = row;
        for (let r = row; r < Math.min(height, stripped.length); r += 1) {
          if ((stripped[r] ?? "").charAt(x1) === "╰") {
            bottom = r;
            break;
          }
        }
        const rest = textRow.slice(x1);
        const close = rest.indexOf("╮");
        const x2 = x1 + (close >= 0 ? close : Math.max(0, rest.length - 1));
        add(baseX + x1 + 1, baseY + row, baseX + x2 + 1, baseY + bottom, () =>
          this.openBoardAt(index)
        );
      }
    }

    this.hits = hits;
  }

  /** Draws the whole frame. Called on every keystroke, so it allocates one string. */
  render(): void {
    if (!this.running) return;
    const columns = this.columns;
    const rows = this.rows;
    const theme = this.deps.theme;
    const out: string[] = [];
    const header = this.headerLines();
    out.push(this.fit(header[0] ?? "", columns));
    out.push(this.fit(header[1] ?? "", columns));
    out.push(theme.dim("─".repeat(columns)));

    const height = this.mainHeight;
    const main = this.renderMain();
    const sidebar = this.showSidebar ? this.sidebarLines(height) : [];
    for (let index = 0; index < height; index += 1) {
      const content = main[index] ?? "";
      if (this.showSidebar) {
        out.push(
          this.fit(
            `${padVisible(truncateVisible(sidebar[index] ?? "", this.sidebarWidth), this.sidebarWidth)}${theme.dim(" │ ")}${content}`,
            columns
          )
        );
      } else {
        out.push(this.fit(content, columns));
      }
    }

    out.push(
      this.busy || this.refreshing
        ? theme.accent("─".repeat(columns))
        : theme.dim("─".repeat(columns))
    );
    const prefix = this.scanFocus ? "URL ❯ " : "❯ ";
    const placeholder =
      this.scanFocus && this.buffer.length === 0 ? theme.dim("https://exemple.fr") : "";
    const prompt =
      this.busy || this.refreshing
        ? `${theme.accent(spinnerGlyph(this.spinnerFrame))} ${this.buffer}`
        : `${theme.accent(prefix)}${this.buffer}${placeholder}`;
    out.push(this.fit(prompt, columns));
    out.push(this.fit(this.hintLine(), columns));
    out.push(this.fit(this.statusLine(), columns));

    const menu = this.menu;
    if (menu.length && !this.paletteOpen) {
      for (const [index, item] of menu.entries()) {
        const selected = index === Math.min(this.menuIndex, menu.length - 1);
        const bullet = selected ? theme.accent("▸") : theme.dim(" ");
        const name = selected ? theme.bold(item.command) : item.command;
        out.push(this.fit(`  ${bullet} ${name} ${theme.dim(item.description)}`, columns));
      }
    }

    while (out.length < rows) out.push("");

    // Remember what this frame says, then paint the drag selection over it.
    this.screenText = out.map((line) => stripAnsi(line));
    if (this.selection) {
      const { left, right, top, bottom } = this.selection;
      for (let row = Math.max(1, top); row <= Math.min(rows, bottom); row += 1) {
        const index = row - 1;
        const line = out[index];
        if (line !== undefined) out[index] = invertColumns(line, left, right);
      }
    }

    this.buildHitRegions(main, height, columns);

    // One write per frame: cursor home, then every line cleared and painted.
    const frame = `${ESC}[H${out
      .slice(0, rows)
      .map((line) => `${ESC}[2K${line}`)
      .join("\n")}`;
    // Cursor sits after the typed text: row of the prompt, column just after `❯ ` plus
    // the cursor offset (the old column was off by one, on the separator before "❯ ").
    const cursorRow = Math.min(rows, height + 5);
    const cursorColumn = Math.min(columns, 1 + prefix.length + this.cursor);
    this.originalStdoutWrite(`${frame}${ESC}[${cursorRow};${cursorColumn}H`);
  }

  private fit(line: string, columns: number): string {
    const width = visibleWidth(line);
    if (width <= columns) return line;
    // Slice by visible width, keeping the escapes that came before the cut. Whole code
    // points are taken, never half a surrogate pair: a cut emoji is a broken byte.
    let result = "";
    let counted = 0;
    let rest = line;
    while (rest.length > 0 && counted < columns) {
      const sequence = ANSI_ANYWHERE.exec(rest);
      if (sequence) {
        result += sequence[0];
        rest = rest.slice(sequence[0].length);
        continue;
      }
      const point = rest.codePointAt(0);
      if (point === undefined) break;
      const character = String.fromCodePoint(point);
      result += character;
      rest = rest.slice(character.length);
      counted += 1;
    }
    return `${result}${ESC}[0m`;
  }
}
