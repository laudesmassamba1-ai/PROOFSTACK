import { AbsoluteFill, useCurrentFrame } from "remotion";
import { ModuleShape } from "../../../apps/web/src/components/brand/ModuleShape";
import { BOXES, NAME, TAB_ORDER } from "./DemoSite";
import { SANS } from "./fonts";
import { go, INK, MOVE, mix, PAPER } from "./theme";
import { type VisitState, VisitWindow } from "./Visit";

/** 8 s. The last frame leads back to the first: the window opens again on the same page. */
export const LOOP = 240;

const DESK = { x: 92, y: 40, w: 1416, h: 816 };
const HAND = { x: 594, y: 40, w: 412, h: 816 };
const BAR = 62;
const L = {
  keys: 12,
  step: 8,
  near: 62,
  name: 76,
  far: 130,
  aim: 136,
  click: 160,
  arrive: 165,
  phone: 182,
  back: 226,
};

const WORDS = {
  fr: {
    keys: "Avance au clavier, sans souris",
    name: "Écrit un nom en trois écritures",
    link: "Suit « Tarifs »",
    phone: "Reprend la visite sur un téléphone",
    tag: "Exemple",
  },
  en: {
    keys: "Moves by keyboard, no mouse",
    name: "Types a name in three scripts",
    link: "Follows “Tarifs”",
    phone: "Starts the visit again on a phone",
    tag: "Example",
  },
} as const;

const GESTURES = [
  { text: "keys", module: "clean", from: -20, done: L.near - 4 },
  { text: "name", module: "world", from: L.near, done: L.far },
  { text: "Suit « Tarifs »", module: "flow", from: L.aim, done: L.arrive + 2 },
  {
    text: "phone",
    module: "clean",
    from: L.phone - 2,
    done: L.back - 14,
  },
  // The first gesture again, so that the last frame meets the first.
  { text: "keys", module: "clean", from: LOOP - 10, done: LOOP * 2 },
] as const;

function stateAt(frame: number): VisitState {
  const phone = go(frame, L.phone, 22, 0, 1, MOVE) - go(frame, L.back - 4, 18, 0, 1, MOVE);
  const letters = Math.floor((frame - L.name) / 2);
  const travel = go(frame, L.aim, 22, 0, 1, MOVE);
  const closing = frame >= L.phone + 12;
  const focus =
    frame >= L.keys && frame < L.aim + 14
      ? TAB_ORDER[Math.min(TAB_ORDER.length - 1, Math.floor((frame - L.keys) / L.step))]
      : undefined;
  return {
    x: mix(DESK.x, HAND.x, phone),
    y: DESK.y,
    w: mix(DESK.w, HAND.w, phone),
    h: DESK.h,
    radius: mix(22, 46, phone),
    bar: BAR,
    loaded: 1,
    scroll: 0,
    focus,
    typed: closing || letters < 0 ? "" : [...NAME].slice(0, letters).join(""),
    caret: focus === "field",
    page: frame >= L.arrive && !closing ? "prices" : "home",
    zoom: go(frame, L.near, 18, 1, 1.9, MOVE) - go(frame, L.far - 4, 18, 0, 0.9, MOVE),
    aim: { x: 60, y: 800 },
    phone,
    overflow: 0,
    overflowLabel: 0,
    pointer:
      frame >= L.aim && frame < L.phone + 6
        ? {
            x: mix(560, BOXES.prices.x + 50, travel),
            y: mix(560, BOXES.prices.y + 26, travel ** 1.25),
            press: go(frame, L.click, 3) - go(frame, L.click + 4, 6),
            opacity: go(frame, L.aim, 6) - go(frame, L.phone - 4, 7),
          }
        : undefined,
  };
}

export function Loop({ locale }: { locale: "fr" | "en" }) {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: INK }}>
      <VisitWindow state={{ ...stateAt(frame), tag: WORDS[locale].tag }} />
      {GESTURES.map(({ text, module, from, done }, i) => {
        const next = GESTURES[i + 1]?.from ?? LOOP * 2;
        const shown = go(frame, from, 8) - go(frame, next - 4, 6);
        if (shown <= 0) return null;
        return (
          <div
            key={from}
            style={{
              position: "absolute",
              left: 96,
              top: 892,
              display: "flex",
              alignItems: "center",
              gap: 26,
              color: PAPER,
              fontFamily: SANS,
              fontWeight: 620,
              fontSize: 44,
              opacity: shown,
              translate: `0 ${go(frame, from, 14, 14, 0)}px`,
            }}
          >
            <span style={{ color: frame >= done ? "#e0261d" : "#ff7059", display: "flex" }}>
              <ModuleShape module={module} size={52} outline={frame < done} />
            </span>
            {WORDS[locale][text]}
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
