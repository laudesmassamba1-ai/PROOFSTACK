import { Easing, interpolate } from "remotion";

export const INK = "#0b0b0b";
export const PAPER = "#eef0ec";
export const SOFT = "#a7aca5";
export const HOT = "#ff7059";
export const RED = "#b3120f";

/** Enter: fast, then settles. */
export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
/** Move or morph on screen. */
export const MOVE = Easing.bezier(0.77, 0, 0.175, 1);

/** One gesture: from `a` to `b`, starting at `start`, lasting `length` frames, then still. */
export const go = (
  frame: number,
  start: number,
  length: number,
  a = 0,
  b = 1,
  easing: (t: number) => number = OUT
) =>
  interpolate(frame, [start, start + length], [a, b], {
    easing,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
