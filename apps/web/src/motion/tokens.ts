/**
 * Motion tokens, for code.
 *
 * The same values as the `--dur-*` and `--ease-*` custom properties in global.css: a
 * transition written in CSS and one driven by JavaScript must belong to one instrument.
 * Only `transform`, `opacity` and `clip-path` are ever animated.
 */
export const DURATION = {
  press: 0.09,
  hover: 0.16,
  state: 0.18,
  enter: 0.32,
  sheet: 0.42,
} as const;

export const EASE = {
  standard: [0.2, 0, 0, 1],
  emphasized: [0.22, 1, 0.36, 1],
  exit: [0.45, 0, 0.55, 1],
} as const;

const QUERY = "(prefers-reduced-motion: reduce)";

/** With reduced motion every animated element is rendered in its final state. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(QUERY).matches;
}
