import type { CSSProperties } from "react";
import { LOGO_POINTER, LOGO_QUARTERS, LOGO_VIEWBOX } from "./logoGeometry.js";

/**
 * The symbol as a live test.
 *
 * - `rest`    : still. Almost every screen.
 * - `enter`   : first arrival: the target turns into place, the pointer comes to its core.
 * - `loading` : a test is running. The quarters come in one by one, then the pointer, and
 *               again. It stops by itself after `maxCycles`.
 * - `proof`   : the test is over. The pointer strikes the core. `tone` colours it when
 *               something failed; a word beside it always says the same.
 */
export type LogoMotionState = "rest" | "enter" | "loading" | "proof";

export interface LogoMotionProps {
  state?: LogoMotionState;
  /** Height of the symbol, in pixels. */
  size?: number;
  /** The measured result. Red only for a failure. */
  tone?: "neutral" | "fail" | "warn";
  /** The surface under the mark, to pick the readable red. */
  on?: "ink" | "paper";
  /** Read by screen readers, for example "Test running". */
  status?: string;
  maxCycles?: number;
  /** Final state with no travel: keyboard action, screen already seen. */
  instant?: boolean;
  className?: string;
}

export function LogoMotion({
  state = "rest",
  size = 64,
  tone = "neutral",
  on = "paper",
  status,
  maxCycles = 10,
  instant = false,
  className,
}: LogoMotionProps) {
  const style = { "--pcm-size": `${size}px`, "--pcm-cycles": maxCycles } as CSSProperties;
  return (
    <span
      className={`pcm${className ? ` ${className}` : ""}`}
      data-state={state}
      data-tone={tone}
      data-on={on}
      data-instant={instant ? "" : undefined}
      style={style}
    >
      <svg
        className="pcm-symbol"
        viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`}
        fill="currentColor"
        role="img"
        aria-label="PROOFCORE"
      >
        {LOGO_QUARTERS.map((d) => (
          <path key={d} className="pc-quarter" d={d} />
        ))}
        <path className="pc-pointer" d={LOGO_POINTER} />
      </svg>
      {status === undefined ? null : (
        <span className="pcm-status" role="status">
          {status}
        </span>
      )}
    </span>
  );
}
