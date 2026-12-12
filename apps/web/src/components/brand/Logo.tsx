import { useId } from "react";
import {
  LOGO_ARM,
  LOGO_CENTER,
  LOGO_TURNS,
  LOGO_VIEWBOX,
  type LogoVariant,
  logoStroke,
  logoStrokeWidth,
} from "./logoGeometry.js";

/**
 * PROOFCORE identity — the knot.
 *
 * Four hairpin arms at exact quarter turns, drawn as strokes. See `logoGeometry.ts` for
 * what the shape means, where it was traced from, and why the path data lives in one place.
 *
 * ## The animation
 *
 * The mark draws itself the way it is built: one arm at a time, clockwise, each trailing
 * the last by 70 ms. That is not decoration — it is the only entrance that explains the
 * object. A fade would show you a finished knot; the draw shows you that it is four passes
 * anchored in one centre, which is the whole idea.
 *
 * Then the whole group turns 12° into place and settles, so the last thing the eye sees is
 * the mark arriving at rest rather than a line finishing.
 *
 * Total: 900 ms, once, on mount. It never loops. A logo that keeps moving is a logo you
 * stop seeing, and a mark that animates on every render is a performance bug wearing a
 * costume.
 *
 * ## Why `stroke-dasharray` and not a clip
 *
 * The arms are strokes, not fills, so the honest reveal is the stroke drawing itself. Each
 * path carries `pathLength="100"`, which normalises the dash to the path's own length: one
 * keyframe works for all four arms whatever their real length, and no JavaScript measures
 * anything. Everything animates on `stroke-dashoffset` and `transform` — no layout, no
 * repaint of the page.
 */

export type { LogoVariant };

interface MarkProps {
  size?: number;
  variant?: LogoVariant;
  className?: string;
  title?: string;
  /** Play the entrance. Off for repeated marks in a list, where it would be noise. */
  animate?: boolean;
  /** The surface the mark sits on, so the stroke can pick the right tone. */
  background?: string;
  /** Override the optical weight, in view-box units. */
  weight?: number;
}

export function Mark({
  size = 34,
  variant = "default",
  className,
  title,
  animate = false,
  background,
  weight,
}: MarkProps) {
  const stroke = logoStroke(variant, background);
  const strokeWidth = logoStrokeWidth(weight, size);
  // `default` and `mono` follow the text colour of whatever they sit in. That is what lets
  // the same mark be paper on the dark hero and ink on the paper nav without the component
  // knowing which one it is in — the nav already flips `color` via `data-on-dark`, and a
  // hard-coded hex here would ignore it and paint paper on paper.
  const tone = variant === "onLight" ? stroke : "currentColor";
  // Unique per instance: the animation is keyed by a class, but two marks on one page
  // (header + footer) must be able to run their entrance independently.
  const instance = useId().replace(/:/g, "");

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`}
      fill="none"
      role="img"
      aria-label={title ?? "PROOFCORE"}
      className={`pc-mark${animate ? " pc-mark--animate" : ""}${className ? ` ${className}` : ""}`}
      data-mark={instance}
    >
      {title ? <title>{title}</title> : null}
      <g className="pc-mark-body" stroke={tone} strokeWidth={strokeWidth} strokeLinecap="round">
        {LOGO_TURNS.map((turn, index) => (
          <path
            key={turn}
            className="pc-mark-arm"
            d={LOGO_ARM}
            pathLength={100}
            transform={turn === 0 ? undefined : `rotate(${turn} ${LOGO_CENTER} ${LOGO_CENTER})`}
            style={animate ? { animationDelay: `${index * 70}ms` } : undefined}
          />
        ))}
      </g>
    </svg>
  );
}

interface WordmarkProps {
  className?: string;
  size?: number;
  showMark?: boolean;
  variant?: LogoVariant;
  animate?: boolean;
  background?: string;
}

/**
 * The lockup: mark plus word.
 *
 * The word is set in the display face at the same optical weight as the strokes, with the
 * tracking pulled in — a wordmark next to a drawn object has to look like it belongs to it,
 * not like a caption underneath.
 */
export function Wordmark({
  className,
  size = 18,
  showMark = true,
  variant = "default",
  animate = false,
  background,
}: WordmarkProps) {
  return (
    <span className={`pc-lockup${className ? ` ${className}` : ""}`}>
      {showMark ? (
        <Mark
          size={Math.round(size * 1.6)}
          variant={variant}
          animate={animate}
          background={background}
        />
      ) : null}
      <span
        className="pc-wordmark"
        style={{
          fontSize: size,
          color: variant === "onLight" ? "#0b0b0b" : "currentColor",
        }}
      >
        PROOFCORE
      </span>
    </span>
  );
}

/** Stable keys for repeated letters in the animated wordmark. */
const WORDMARK_LETTERS = (() => {
  const seen = new Map<string, number>();
  return "PROOFCORE".split("").map((char) => {
    const occurrence = (seen.get(char) ?? 0) + 1;
    seen.set(char, occurrence);
    return { char, key: `${char}-${occurrence}` };
  });
})();

/**
 * Hero lockup: the knot draws itself, then the letters rise into place.
 *
 * The letters start 140 ms after the first arm, so the eye reads the object first and the
 * name second — the order the brand is meant to be understood in.
 */
export function HeroLockup({ size = 64, background }: { size?: number; background?: string }) {
  return (
    <span className="pc-hero-lockup">
      <Mark size={Math.round(size * 0.95)} animate background={background} title="PROOFCORE" />
      <span aria-hidden="true" className="pc-wordmark pc-hero-wordmark" style={{ fontSize: size }}>
        {WORDMARK_LETTERS.map((letter, index) => (
          <span
            key={letter.key}
            className="pc-hero-letter"
            style={{ animationDelay: `${140 + index * 48}ms` }}
          >
            {letter.char}
          </span>
        ))}
      </span>
    </span>
  );
}
