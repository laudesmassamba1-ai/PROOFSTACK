import type { CSSProperties, ReactNode } from "react";
import {
  LOGO_ARM,
  LOGO_CENTER,
  LOGO_TURNS,
  LOGO_VIEWBOX,
  LOGO_WEIGHTS,
} from "../../../apps/web/src/components/brand/logoGeometry";
import { DISPLAY, SANS } from "./fonts";
import { go, MOVE, PAPER } from "./theme";

/** Lines that rise from behind their own baseline, and leave the same way. */
export function Rise({
  frame,
  lines,
  at,
  out,
  gap = 4,
  length = 24,
  style,
}: {
  frame: number;
  lines: ReactNode[];
  at: number;
  out?: number;
  gap?: number;
  length?: number;
  style?: CSSProperties;
}) {
  return (
    <div style={style}>
      {lines.map((line, i) => {
        const enter = go(frame, at + i * gap, length, 135, 0);
        const leave = out === undefined ? 0 : go(frame, out + i * 2, 14, 0, -135, MOVE);
        return (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines never change order.
            key={i}
            style={{
              overflow: "hidden",
              padding: "0.12em 0.06em 0.16em",
              margin: "-0.12em -0.06em -0.16em",
            }}
          >
            <div style={{ translate: `0 ${enter + leave}%` }}>{line}</div>
          </div>
        );
      })}
    </div>
  );
}

export const display = (size: number): CSSProperties => ({
  fontFamily: DISPLAY,
  fontWeight: 800,
  fontStretch: "88%",
  fontSize: size,
  lineHeight: 0.92,
  letterSpacing: "-0.035em",
  wordSpacing: "0.06em",
  whiteSpace: "nowrap",
});

export const title = (size: number): CSSProperties => ({
  ...display(size),
  fontStretch: "92%",
  lineHeight: 1.02,
  letterSpacing: "-0.028em",
});

/** The knot, drawn arm by arm. `at` in frames; leave out for a finished mark. */
export function Mark({
  size,
  frame,
  at,
  color = PAPER,
}: {
  size: number;
  frame?: number;
  at?: number;
  color?: string;
}) {
  const drawing = frame !== undefined && at !== undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`}
      fill="none"
      aria-hidden="true"
      style={{ rotate: drawing ? `${go(frame, at, 40, -12, 0)}deg` : undefined, flex: "none" }}
    >
      <g stroke={color} strokeWidth={LOGO_WEIGHTS.regular} strokeLinecap="round">
        {LOGO_TURNS.map((turn, i) => {
          const p = drawing ? go(frame, at + i * 3, 22) : 1;
          return (
            <path
              key={turn}
              d={LOGO_ARM}
              pathLength={100}
              opacity={p > 0 ? 1 : 0}
              strokeDasharray={p < 1 ? "100 200" : undefined}
              strokeDashoffset={p < 1 ? 100 - p * 100 : undefined}
              transform={`rotate(${turn} ${LOGO_CENTER} ${LOGO_CENTER})`}
            />
          );
        })}
      </g>
    </svg>
  );
}

export function Lockup({ size, color = PAPER }: { size: number; color?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size * 0.32, color }}>
      <Mark size={size * 1.6} color={color} />
      <span style={{ fontFamily: SANS, fontWeight: 700, fontSize: size, letterSpacing: "-0.01em" }}>
        PROOFCORE
      </span>
    </div>
  );
}

export type Verdict = "pass" | "warn" | "fail";
const TONE: Record<Verdict, string> = { pass: "#1d6b40", warn: "#875200", fail: "#b3120f" };
const WORD: Record<Verdict, string> = { pass: "Réussi", warn: "Alerte", fail: "Échec" };

/** Status on paper: the icons of components/v2/StatusMark.tsx. */
export function Status({ verdict, size }: { verdict: Verdict; size: number }) {
  return (
    <span
      style={{
        display: "flex",
        alignItems: "center",
        gap: size * 0.4,
        color: TONE[verdict],
        fontFamily: SANS,
        fontWeight: 650,
        fontSize: size,
      }}
    >
      <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
        {verdict === "pass" ? (
          <>
            <circle cx="8" cy="8" r="7" fill="currentColor" />
            <path d="m4.8 8.2 2.2 2.2 4.2-4.6" fill="none" stroke={PAPER} strokeWidth="1.8" />
          </>
        ) : verdict === "warn" ? (
          <>
            <path d="M8 1.2 15.4 14.6H.6Z" fill="currentColor" />
            <path d="M8 6v4M8 11.4v1.6" stroke={PAPER} strokeWidth="1.6" />
          </>
        ) : (
          <>
            <path d="M1 1h14v14H1Z" fill="currentColor" />
            <path d="m5 5 6 6M11 5l-6 6" stroke={PAPER} strokeWidth="1.8" />
          </>
        )}
      </svg>
      {WORD[verdict]}
    </span>
  );
}
