/**
 * The hub's motion, as pure functions.
 *
 * A terminal has no GPU and no transition engine: an animation is a value computed from a
 * frame counter and repainted. Keeping every one of them here — instead of inside the
 * class that owns the timer — means the frame can be decided in a test without a TTY.
 *
 * Nothing here sleeps, reads the clock or captures stdout. The caller advances the frame.
 */

import { tr } from "./lang.js";

/** Braille spinner. Ten frames is long enough to look smooth at 100 ms per step. */
export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** The spinner's glyph for a tick, wrapped so an empty frame list can never print "undefined". */
export function spinnerGlyph(tick: number): string {
  const size = SPINNER_FRAMES.length;
  const index = ((Math.trunc(tick) % size) + size) % size;
  return SPINNER_FRAMES[index] ?? "⠋";
}

/**
 * A bright head sweeping across a word, one character at a time.
 *
 * The text is never changed — only its colour. `paint(character, level)` receives level
 * `0` (base) to `levels` (brightest at the head). That lets a theme without colour return
 * the plain word, and one with colour run a gradient, without this function knowing ANSI.
 */
export function shimmer(
  text: string,
  phase: number,
  paint: (character: string, level: number) => string,
  levels = 4
): string {
  const characters = [...text];
  if (characters.length === 0) return "";
  const span = characters.length + levels * 2;
  const head = (((Math.trunc(phase) % span) + span) % span) - levels;
  let out = "";
  for (const [index, character] of characters.entries()) {
    const distance = Math.abs(index - head);
    const level = Math.max(0, levels - Math.floor(distance));
    out += paint(character, level);
  }
  return out;
}

/** A filled/empty bar for a ratio between 0 and 1. Always exactly `width` visible cells. */
export function bar(ratio: number, width: number, filled = "█", empty = "░"): string {
  const cells = Math.max(0, Math.trunc(width));
  if (cells === 0) return "";
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const full = Math.round(clamped * cells);
  return `${filled.repeat(full)}${empty.repeat(cells - full)}`;
}

/** 0 → 0, 1 → 1, fast first then slowing down. Used so the intro bar never looks linear. */
export function easeOutCubic(value: number): number {
  const clamped = Math.max(0, Math.min(1, value));
  return 1 - (1 - clamped) ** 3;
}

/** Progress of the opening animation, from frame `frame` of `frames` total. */
export function introRatio(frame: number, frames: number): number {
  if (frames <= 0) return 1;
  const remaining = Math.max(0, Math.min(frames, Math.trunc(frame)));
  return easeOutCubic((frames - remaining) / frames);
}

/** "0.4s", "12s", "1m 04s" — short enough for a status line. */
export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0s";
  if (ms < 60_000) {
    const seconds = ms / 1000;
    return seconds < 10 ? `${seconds.toFixed(1)}s` : `${Math.round(seconds)}s`;
  }
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/** "just now", "12s ago", "4m ago" — for "last checked" lines. */
export function formatAge(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return tr("à l'instant", "just now");
  if (ms < 5_000) return tr("à l'instant", "just now");
  if (ms < 60_000) return tr(`il y a ${formatElapsed(ms)}`, `${formatElapsed(ms)} ago`);
  if (ms < 3_600_000)
    return tr(`il y a ${Math.floor(ms / 60_000)} min`, `${Math.floor(ms / 60_000)}m ago`);
  if (ms < 86_400_000)
    return tr(`il y a ${Math.floor(ms / 3_600_000)} h`, `${Math.floor(ms / 3_600_000)}h ago`);
  return tr(`il y a ${Math.floor(ms / 86_400_000)} j`, `${Math.floor(ms / 86_400_000)}d ago`);
}
