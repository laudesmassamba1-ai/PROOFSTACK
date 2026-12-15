import type { ReactNode } from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { ADDRESS, BOXES, HOME_HEIGHT, NAME, PAGE, TAB_ORDER } from "./DemoSite";
import { SANS } from "./fonts";
import { Paint, type ShapeName } from "./Paint";
import { display, Mark, Rise, Status, title, type Verdict } from "./parts";
import { go, INK, MOVE, mix, PAPER, SOFT } from "./theme";
import { FIELD, Pointer, Tag, type VisitState, VisitWindow } from "./Visit";

/** 34 s at 30 frames a second. One gesture at a time; what is still, is meant to be. */
export const FILM = 1024;

/* ------------------------------------------------------------------ the claim */

function Claim() {
  const frame = useCurrentFrame();
  const leave = go(frame, 102, 14, 1, 0, MOVE);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ opacity: leave }}>
        <Paint
          shape="disc"
          width={1920}
          height={1080}
          x={1508}
          y={540}
          radius={mix(352, 360, go(frame, 24, 110))}
          turn={go(frame, 24, 110, -0.3, 0, (t) => t)}
          paint={0}
          outline={go(frame, 24, 62, 0, 1, MOVE)}
          line={4}
        />
      </AbsoluteFill>
      <Rise
        frame={frame}
        at={12}
        out={100}
        length={28}
        lines={["Il marche."]}
        style={{ position: "absolute", left: 112, top: 342, color: PAPER, ...display(216) }}
      />
      <Rise
        frame={frame}
        at={54}
        out={102}
        length={28}
        lines={["Prouvez-le."]}
        style={{ position: "absolute", left: 112, top: 541, color: PAPER, ...display(216) }}
      />
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------- the address, the visit */

const DESK = { x: 620, y: 112, w: 1204, h: 856 };
const HAND = { x: 912, y: 90, w: 420, h: 900 };
const BAR = 62;

/** Frames of the visit scene, counted from its own start. */
const T = {
  type: 24,
  press: 68,
  open: 76,
  scroll: 122,
  keys: 198,
  step: 9,
  near: 254,
  name: 272,
  far: 334,
  aim: 344,
  click: 372,
  arrive: 378,
  phone: 414,
  spill: 450,
  leave: 506,
  end: 520,
};

function visitAt(frame: number): VisitState {
  const open = go(frame, T.open, 34, 0, 1, MOVE);
  const phone = go(frame, T.phone, 30, 0, 1, MOVE);
  const last = HOME_HEIGHT - (DESK.h - BAR) / (DESK.w / PAGE);
  const key = Math.floor((frame - T.keys) / T.step);
  const onKeys = frame >= T.keys;
  const focus =
    onKeys && frame < T.aim + 18 ? TAB_ORDER[Math.min(TAB_ORDER.length - 1, key)] : undefined;
  const letters = Math.floor((frame - T.name) / 2.2);
  const zoom = go(frame, T.near, 26, 1, 2.05, MOVE) - go(frame, T.far, 26, 0, 1.05, MOVE);
  const travel = go(frame, T.aim, 28, 0, 1, MOVE);
  const to = { x: BOXES.prices.x + 50, y: BOXES.prices.y + 26 };
  return {
    x: mix(mix(FIELD.x, DESK.x, open), HAND.x, phone),
    y: mix(mix(FIELD.y, DESK.y, open), HAND.y, phone),
    w: mix(mix(FIELD.w, DESK.w, open), HAND.w, phone),
    h: mix(mix(FIELD.h, DESK.h, open), HAND.h, phone),
    radius: mix(mix(16, 22, open), 46, phone),
    bar: BAR,
    open,
    loaded: go(frame, T.open + 22, 14, 0, 1, (t) => t),
    // Tab brings the page back to its first control at once, as a browser does.
    scroll: onKeys ? 0 : go(frame, T.scroll, 60, 0, last, MOVE),
    focus,
    typed: frame < T.name ? "" : [...NAME].slice(0, letters).join(""),
    caret: focus === "field" && (letters < NAME.length || Math.floor(frame / 15) % 2 === 0),
    page: frame >= T.arrive ? "prices" : "home",
    zoom,
    aim: { x: 60, y: 590 },
    phone,
    overflow: go(frame, T.spill, 22, 0, 1, MOVE),
    overflowLabel: go(frame, T.spill + 16, 14, 0, 1, (t) => t),
    pointer:
      frame >= T.aim && frame < T.phone + 8
        ? {
            x: mix(560, to.x, travel),
            y: mix(690, to.y, travel ** 1.25),
            press: go(frame, T.click, 4) - go(frame, T.click + 5, 8),
            opacity: go(frame, T.aim, 8) - go(frame, T.phone - 4, 8),
          }
        : undefined,
  };
}

function Caption({
  lines,
  at,
  out,
  children,
}: {
  lines: ReactNode[];
  at: number;
  out: number;
  children?: ReactNode;
}) {
  const frame = useCurrentFrame();
  if (frame < at || frame > out + 22) return null;
  return (
    <div style={{ position: "absolute", left: 96, top: 350, color: PAPER }}>
      <Rise frame={frame} at={at} out={out} gap={3} length={22} lines={lines} style={title(82)} />
      {children}
    </div>
  );
}

function TabKey() {
  const frame = useCurrentFrame();
  const since = frame - T.keys;
  const turn = Math.floor(since / T.step);
  const beat = since % T.step;
  const down = since >= 0 && turn < TAB_ORDER.length && beat < 5 ? 1 : 0;
  const shown = go(frame, T.keys - 8, 10) - go(frame, T.near - 6, 10);
  return (
    <div
      style={{
        marginTop: 44,
        width: 132,
        height: 84,
        borderRadius: 14,
        display: "grid",
        placeItems: "center",
        opacity: shown,
        background: down ? PAPER : "#1d201d",
        color: down ? INK : PAPER,
        boxShadow: down ? "none" : "inset 0 2px 0 rgb(255 255 255 / 12%), 0 6px 0 #050505",
        translate: `0 ${down * 6}px`,
        fontFamily: SANS,
        fontWeight: 650,
        fontSize: 32,
      }}
    >
      Tab
    </div>
  );
}

function Address() {
  const frame = useCurrentFrame();
  const letters = Math.floor((frame - T.type) / 2.3);
  const enter = go(frame, 0, 26);
  const gone = go(frame, T.open, 8, 1, 0, (t) => t);
  const press = go(frame, T.press, 4) - go(frame, T.press + 5, 8);
  const travel = go(frame, T.press - 26, 22, 0, 1, MOVE);
  if (frame > T.open + 10) return null;
  const before = frame < T.open;
  return (
    <div style={{ opacity: Math.min(enter, gone), translate: `0 ${(1 - enter) * 26}px` }}>
      <div
        style={{
          position: "absolute",
          left: FIELD.x,
          top: FIELD.y - 68 - 62,
          fontFamily: SANS,
          fontWeight: 620,
          fontSize: 36,
          color: PAPER,
        }}
      >
        <span style={{ display: "block", marginBottom: 14, fontWeight: 540, color: "#a9ada7" }}>
          Dans votre espace PROOFCORE
        </span>
        L’adresse de votre site
      </div>
      <div
        style={{
          position: "absolute",
          left: FIELD.x,
          top: FIELD.y,
          width: FIELD.w,
          height: FIELD.h,
          borderRadius: 16,
          background: before ? "#fff" : "transparent",
          boxSizing: "border-box",
          paddingLeft: FIELD.pad,
          display: "flex",
          alignItems: "center",
          fontFamily: SANS,
          fontSize: FIELD.size,
          fontWeight: 540,
          color: "#0b0b0b",
        }}
      >
        {before ? ADDRESS.slice(0, Math.max(0, letters)) : null}
        <span
          style={{
            width: 3,
            height: 60,
            marginLeft: 5,
            background: "#0b0b0b",
            opacity: !before ? 0 : letters < 0 ? (Math.floor(frame / 12) % 2 === 0 ? 1 : 0) : 1,
          }}
        />
        <div
          style={{
            position: "absolute",
            right: 10,
            top: 10,
            width: 330,
            height: FIELD.h - 20,
            borderRadius: 10,
            background: "#b3120f",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            fontWeight: 650,
            fontSize: 38,
            scale: String(1 - press * 0.03),
          }}
        >
          Lancer le scan
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: mix(1620, 1400, travel),
          top: mix(850, 552, travel),
          opacity: go(frame, T.press - 28, 8),
        }}
      >
        <Pointer size={52} press={press} />
      </div>
    </div>
  );
}

function Visit() {
  const frame = useCurrentFrame();
  const leave = go(frame, T.leave, 14, 1, 0, MOVE);
  return (
    <AbsoluteFill style={{ opacity: leave, translate: `0 ${(1 - leave) * -40}px` }}>
      {frame >= T.open ? <VisitWindow state={visitAt(frame)} /> : null}
      <Address />
      <Caption
        at={T.open + 22}
        out={T.keys - 30}
        lines={["Un vrai", "navigateur", "ouvre votre", "page"]}
      />
      <Caption
        at={T.keys - 14}
        out={T.near - 6}
        lines={["Il avance", "au clavier,", "sans souris"]}
      >
        <TabKey />
      </Caption>
      <Caption
        at={T.near + 8}
        out={T.far + 2}
        lines={["Il écrit", "un nom en", "trois", "écritures"]}
      />
      <Caption at={T.aim} out={T.phone - 10} lines={["Il suit", "« Tarifs »"]} />
      <Caption
        at={T.phone + 6}
        out={T.leave - 4}
        lines={["Il reprend", "la visite sur", "un téléphone"]}
      />
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------- the five shapes */

export const MODULES: Array<{ shape: ShapeName; name: string; about: string }> = [
  { shape: "disc", name: "WORLD", about: "International" },
  { shape: "arch", name: "FLOW", about: "Achat et parcours" },
  { shape: "quarter", name: "EXIT", about: "Données récupérables" },
  { shape: "triangle", name: "FAIL", about: "Sécurité" },
  { shape: "bar", name: "CLEAN", about: "Qualité de la page" },
];

function Shapes() {
  const frame = useCurrentFrame();
  const leave = go(frame, 108, 14, 1, 0, MOVE);
  return (
    <AbsoluteFill style={{ opacity: leave }}>
      <Rise
        frame={frame}
        at={4}
        lines={["Vide : personne n’a regardé"]}
        out={38}
        style={{ position: "absolute", left: 112, top: 176, color: PAPER, ...title(84) }}
      />
      <Rise
        frame={frame}
        at={44}
        lines={["Pleine : c’est mesuré"]}
        style={{ position: "absolute", left: 112, top: 176, color: PAPER, ...title(84) }}
      />
      {MODULES.map(({ shape, name, about }, i) => {
        const left = 112 + i * 348;
        return (
          <div key={name} style={{ position: "absolute", left, top: 420, width: 304 }}>
            <div style={{ position: "relative", width: 304, height: 320 }}>
              <Paint
                shape={shape}
                width={304}
                height={320}
                x={shape === "quarter" ? 146 : 152}
                y={160}
                radius={shape === "bar" ? 122 : 136}
                paint={go(frame, 44 + i * 9, 24, 0, 1, (t) => t)}
                outline={go(frame, 6 + i * 3, 26, 0, 1, MOVE)}
                line={4}
              />
            </div>
            <div style={{ marginTop: 34, textAlign: "center", opacity: go(frame, 14 + i * 3, 16) }}>
              <div style={{ ...title(38), color: PAPER, letterSpacing: "-0.01em" }}>{name}</div>
              <div
                style={{
                  marginTop: 12,
                  fontFamily: SANS,
                  fontSize: 28,
                  fontWeight: 500,
                  color: SOFT,
                  whiteSpace: "nowrap",
                }}
              >
                {about}
              </div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------------ the report */

const ROWS: Array<{ name: string; seen: string; fix?: string; verdict: Verdict }> = [
  {
    name: "Page sur un téléphone",
    seen: "Une image dépasse de l’écran.",
    fix: "Limiter l’image à la largeur de l’écran.",
    verdict: "fail",
  },
  { name: "Nom en trois écritures", seen: "Le champ garde chaque lettre.", verdict: "pass" },
  { name: "Navigation au clavier", seen: "Chaque élément atteint est visible.", verdict: "pass" },
  { name: "Chemin vers les tarifs", seen: "Le lien mène à la bonne page.", verdict: "pass" },
];

function Report() {
  const frame = useCurrentFrame();
  const up = go(frame, 0, 34);
  const leave = go(frame, 140, 14, 1, 0, MOVE);
  return (
    <AbsoluteFill style={{ opacity: leave }}>
      <Rise
        frame={frame}
        at={18}
        gap={4}
        lines={["Un verdict", "que vous", "pouvez lire"]}
        style={{ position: "absolute", left: 112, top: 400, color: PAPER, ...title(96) }}
      />
      <div
        style={{
          position: "absolute",
          left: 800,
          top: 126,
          width: 1008,
          height: 828,
          boxSizing: "border-box",
          background: PAPER,
          color: INK,
          padding: "52px 60px",
          translate: `0 ${(1 - up) * 1010}px`,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingBottom: 30,
            borderBottom: `4px solid ${INK}`,
          }}
        >
          <span style={title(50)}>{ADDRESS}</span>
          <Tag size={26} />
        </div>
        {ROWS.map((row, i) => {
          const at = 30 + i * 7 + (i > 0 ? 10 : 0);
          return (
            <div
              key={row.name}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 32,
                padding: "30px 0 28px",
                borderBottom: i < ROWS.length - 1 ? "2px solid #c6cbc3" : undefined,
                opacity: go(frame, at, 14),
                translate: `0 ${go(frame, at, 22, 22, 0)}px`,
                fontFamily: SANS,
              }}
            >
              <div>
                <div style={{ fontSize: 35, fontWeight: 680, letterSpacing: "-0.01em" }}>
                  {row.name}
                </div>
                <div style={{ fontSize: 30, marginTop: 8, color: "#565b54" }}>{row.seen}</div>
                {row.fix ? (
                  <div style={{ fontSize: 30, marginTop: 6, fontWeight: 560 }}>{row.fix}</div>
                ) : null}
              </div>
              <div style={{ paddingTop: 4 }}>
                <Status verdict={row.verdict} size={30} />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------------- the name */

function Name() {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Paint
        shape="disc"
        width={1920}
        height={1080}
        x={960}
        y={540}
        radius={492}
        paint={go(frame, 8, 44, 0, 1, (t) => t)}
      />
      <AbsoluteFill
        style={{
          color: "#fff",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Mark size={250} frame={frame} at={44} color="#fff" />
        <Rise
          frame={frame}
          at={60}
          length={28}
          lines={["PROOFCORE"]}
          style={{ ...display(138), marginTop: 18, letterSpacing: "-0.03em" }}
        />
        <Rise
          frame={frame}
          at={78}
          length={26}
          lines={["proofcore.online"]}
          style={{
            fontFamily: SANS,
            fontWeight: 600,
            fontSize: 46,
            lineHeight: 1.2,
            marginTop: 30,
          }}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

export function Film() {
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Sequence durationInFrames={122} name="Il marche. Prouvez-le.">
        <Claim />
      </Sequence>
      <Sequence from={116} durationInFrames={T.end} name="La visite">
        <Visit />
      </Sequence>
      <Sequence from={632} durationInFrames={124} name="Les cinq formes">
        <Shapes />
      </Sequence>
      <Sequence from={746} durationInFrames={156} name="Le rapport">
        <Report />
      </Sequence>
      <Sequence from={892} name="Le nom">
        <Name />
      </Sequence>
    </AbsoluteFill>
  );
}
