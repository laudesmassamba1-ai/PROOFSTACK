import type { CSSProperties } from "react";
import {
  LOGO_POINTER,
  LOGO_QUARTERS,
  LOGO_VIEWBOX,
  LOGO_WORD,
  type LogoVariant,
  logoTone,
  WORD_SYMBOL,
  WORD_VIEWBOX,
} from "./logoGeometry.js";

/**
 * PROOFCORE identity: the target under test, and the word it belongs to.
 *
 * `Mark` is the symbol alone: icons, small places, waiting. `Wordmark` is the drawn word, with
 * the symbol as the O of CORE: never put `Mark` beside it, it is already there. Both are still
 * by default; `animate` plays the entrance once, on mount. See `logoGeometry.ts` for the
 * drawing, `styles/brand.css` for the motion and `LogoMotion` for the states of a scan.
 */

export type { LogoVariant };

interface MarkProps {
  size?: number;
  variant?: LogoVariant;
  className?: string;
  title?: string;
  /** Play the entrance. Off for repeated marks in a list, where it would be noise. */
  animate?: boolean;
  /** The surface the mark sits on, kept for callers that fix the tone with `onLight`. */
  background?: string;
}

function Target() {
  return (
    <>
      {LOGO_QUARTERS.map((d) => (
        <path key={d} className="pc-quarter" d={d} />
      ))}
      <path className="pc-pointer" d={LOGO_POINTER} />
    </>
  );
}

// `default` and `mono` follow the text colour of whatever they sit in: the same drawing is
// paper on the dark hero and ink on a light page without knowing which one it is in.
const toneOf = (variant: LogoVariant, background?: string) =>
  variant === "onLight" ? logoTone(variant, background) : "currentColor";

export function Mark({
  size = 34,
  variant = "default",
  className,
  title,
  animate = false,
  background,
}: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`}
      fill={toneOf(variant, background)}
      role="img"
      aria-label={title ?? "PROOFCORE"}
      className={`pc-mark${animate ? " pc-mark--animate" : ""}${className ? ` ${className}` : ""}`}
    >
      {title ? <title>{title}</title> : null}
      <Target />
    </svg>
  );
}

/** The O of CORE. The strike starts there and runs through the word. */
const SYMBOL_AT = LOGO_WORD.letters.findIndex((letter) => letter.d === null);

interface WordmarkProps {
  className?: string;
  /** Height of the capitals, in pixels. */
  size?: number;
  variant?: LogoVariant;
  animate?: boolean;
  background?: string;
}

export function Wordmark({
  className,
  size = 18,
  variant = "default",
  animate = false,
  background,
}: WordmarkProps) {
  return (
    <svg
      height={size * 1.08}
      viewBox={WORD_VIEWBOX}
      fill={toneOf(variant, background)}
      role="img"
      aria-label="PROOFCORE"
      className={`pc-word${animate ? " pc-word--animate" : ""}${className ? ` ${className}` : ""}`}
    >
      {LOGO_WORD.letters.map(({ key, x, d }, i) => (
        <g key={key} transform={`translate(${x})`}>
          <g
            className="pc-letter"
            style={{ "--i": i, "--far": Math.abs(i - SYMBOL_AT) } as CSSProperties}
          >
            {d ? (
              // Stems, bowls and bars are separate pieces: they come in one by one.
              d.split(/(?=M)/).map((piece) => <path key={piece} className="pc-piece" d={piece} />)
            ) : (
              <g
                transform={`scale(${WORD_SYMBOL.scale}) translate(${WORD_SYMBOL.offset} ${WORD_SYMBOL.offset})`}
              >
                <Target />
              </g>
            )}
          </g>
        </g>
      ))}
    </svg>
  );
}
