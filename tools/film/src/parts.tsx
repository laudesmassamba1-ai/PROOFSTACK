import type { CSSProperties, ReactNode } from "react";
import {
  LOGO_POINTER,
  LOGO_QUARTERS,
  LOGO_VIEWBOX,
  LOGO_WORD,
  WORD_SYMBOL,
  WORD_VIEWBOX,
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
  fontWeight: 700,
  fontSize: size,
  lineHeight: 0.98,
  letterSpacing: "-0.04em",
  whiteSpace: "nowrap",
});

export const title = (size: number): CSSProperties => ({
  ...display(size),
  lineHeight: 1.02,
  letterSpacing: "-0.028em",
});

/** The symbol: the target turns into place, then the pointer comes to its core. */
function Target({ frame, at, strike }: { frame?: number; at?: number; strike?: number }) {
  const drawing = frame !== undefined && at !== undefined;
  // It accelerates into the core, so the hit has a frame of its own.
  const aim = drawing ? go(frame, (strike ?? at + 28) - 12, 12, 1, 0, (t) => t ** 3) : 0;
  return (
    <>
      {LOGO_QUARTERS.map((d, i) => {
        const away = drawing ? go(frame, at + i * 3, 22, 1, 0) : 0;
        return (
          <path
            key={d}
            d={d}
            style={{
              opacity: 1 - away,
              transformOrigin: "120px 120px",
              transform: `rotate(${away * -40}deg) scale(${1 - away * 0.1})`,
            }}
          />
        );
      })}
      <path
        d={LOGO_POINTER}
        style={{
          opacity: Math.min(1, (1 - aim) * 30),
          transform: `translate(${aim * 420}px, ${aim * 420}px)`,
        }}
      />
    </>
  );
}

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
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}`}
      fill={color}
      aria-hidden="true"
      style={{ flex: "none", overflow: "visible" }}
    >
      <Target frame={frame} at={at} />
    </svg>
  );
}

/** Where one piece of the word is: stems drop, bowls roll in, bars rise, the Os bounce. */
function piece(frame: number, at: number, index: number, alone: boolean) {
  const late = index === 0 ? 0 : index === 1 ? 4 : 7;
  const t = go(frame, at + late, 20, 1, 0);
  const seen = go(frame, at + late, 5);
  if (alone) {
    const drop = go(frame, at, 10, 0, 1, (k) => k * k);
    const back = go(frame, at + 10, 14, 0, 1, (k) => k);
    const flat = Math.max(0, 1 - Math.abs(frame - at - 10) / 4) * 0.22;
    const y = -190 * (1 - drop) - Math.sin(back * Math.PI) * 38;
    return { opacity: seen, transform: `translateY(${y}px) scale(${1 + flat}, ${1 - flat})` };
  }
  const from = [
    `translateY(${t * -190}px) scaleY(${1 + t * 0.4})`,
    `translateX(${t * 130}px) rotate(${t * 150}deg)`,
    `translateY(${t * 190}px) rotate(${t * -40}deg)`,
  ];
  return { opacity: seen, transform: from[Math.min(index, 2)] };
}

/**
 * The drawn word, put together piece by piece like on the site (styles/brand.css): the target
 * forms, the pointer strikes at `strike`, and the hit runs through the letters.
 */
export function Word({
  size,
  width,
  frame,
  at,
  strike,
  color = PAPER,
}: {
  /** Height of the capitals, or the width of the whole word. */
  size?: number;
  width?: number;
  frame?: number;
  at?: number;
  strike?: number;
  color?: string;
}) {
  return (
    <svg
      {...(width ? { width } : { height: (size ?? 100) * 1.08 })}
      viewBox={WORD_VIEWBOX}
      fill={color}
      aria-hidden="true"
      style={{ flex: "none", overflow: "visible", display: "block" }}
    >
      {LOGO_WORD.letters.map(({ key, x, d }, i) => {
        const moving = frame !== undefined && at !== undefined;
        const hit =
          frame !== undefined && strike !== undefined
            ? go(frame, strike + 2 + Math.abs(i - 6) * 1.6, 16, 0, 1, (t) => t)
            : 0;
        const hop = Math.sin(hit * Math.PI * 1.5) * (1 - hit) * -30;
        const pieces = d?.split(/(?=M)/) ?? [];
        return (
          <g key={key} transform={`translate(${x} ${hop})`}>
            {d ? (
              pieces.map((part, index) => (
                <path
                  key={part}
                  d={part}
                  style={{
                    transformBox: "fill-box",
                    transformOrigin: "50% 100%",
                    ...(moving ? piece(frame, at + i * 2, index, pieces.length === 1) : {}),
                  }}
                />
              ))
            ) : (
              <g
                transform={`scale(${WORD_SYMBOL.scale}) translate(${WORD_SYMBOL.offset} ${WORD_SYMBOL.offset})`}
              >
                <Target frame={frame} at={at === undefined ? undefined : at + 12} strike={strike} />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function Lockup({ size, color = PAPER }: { size: number; color?: string }) {
  return <Word size={size} color={color} />;
}

export type Verdict = "pass" | "warn" | "fail";
const TONE: Record<Verdict, string> = { pass: "#1d6b40", warn: "#875200", fail: "#b3120f" };
const WORD = {
  fr: { pass: "Réussi", warn: "Alerte", fail: "Échec" },
  en: { pass: "Passed", warn: "Warning", fail: "Failed" },
} as const;

/** Status on paper: the icons of components/v2/StatusMark.tsx. */
export function Status({
  verdict,
  size,
  locale = "fr",
}: {
  verdict: Verdict;
  size: number;
  locale?: "fr" | "en";
}) {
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
      {WORD[locale][verdict]}
    </span>
  );
}
