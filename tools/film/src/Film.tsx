import { createContext, type ReactNode, useContext } from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { ADDRESS, BOXES, HOME_HEIGHT, NAME, PAGE, TAB_ORDER } from "./DemoSite";
import { REPORT, SANS } from "./fonts";
import { CHAPTERS, ModuleScene, SCENE } from "./Modules";
import { Paint, type ShapeName } from "./Paint";
import { display, Mark, Rise, Status, title, type Verdict, Word } from "./parts";
import { go, HOT, INK, MOVE, mix, PAPER, RED, SOFT } from "./theme";
import { FIELD, Pointer, Tag, type VisitState, VisitWindow } from "./Visit";

/**
 * 93 s at 30 frames a second, cut on a beat of 15 frames.
 *
 * One red matter crosses the whole film. It is the full stop of the second sentence, it grows
 * into the room where three customers are named and the address is typed, waits behind the
 * browser, takes the shape of each module in turn, and comes back as the ground of the name.
 * Nothing fades without a reason: each scene starts from an object of the one before.
 */
const AT = {
  people: 172,
  visit: 461,
  modules: 973,
  shapes: 973 + 5 * SCENE,
  report: 1934,
  ask: 2172,
  terminal: 2372,
  name: 2572,
} as const;
export const FILM = 2806;

export type FilmLocale = "fr" | "en";

/** Every word on screen. The example site stays French in both films: it is the site visited. */
const WORDS = {
  fr: {
    claim: "Votre site marche.",
    home: "Chez vous",
    others: "Et chez vos clients ?",
    people: [
      ["王小明 écrit", "son nom."],
      ["Inès paie depuis", "son téléphone."],
      ["Amadou n’a pas", "de souris."],
      ["Qui vérifie", "pour eux ?"],
    ],
    ask: ["Demandez.", "Il répond avec", "la preuve."],
    question: "Pourquoi l’image dépassait ?",
    answer: "Sa largeur était fixe. Sur un téléphone, elle sortait de l’écran.",
    source: "Vu pendant la visite sur téléphone",
    deliver: ["Le même test,", "à chaque", "livraison."],
    passed: "Tout est passé",
    sign: "Il marche. Prouvez-le.",
    space: "Dans votre espace PROOFCORE",
    address: "L’adresse de votre site",
    run: "Lancer le scan",
    opens: ["Un vrai", "navigateur", "ouvre votre", "page"],
    keys: ["Il avance", "au clavier,", "sans souris"],
    types: ["Il écrit", "un nom en", "trois", "écritures"],
    follows: ["Il suit", "« Tarifs »"],
    phone: ["Il reprend", "la visite sur", "un téléphone"],
    five: "Cinq contrôles, mesurés",
    modules: {
      WORLD: "International",
      FLOW: "Achat et parcours",
      EXIT: "Données récupérables",
      FAIL: "Sécurité",
      CLEAN: "Qualité de la page",
    },
    verdict: ["Un verdict", "que vous", "pouvez lire"],
    again: ["Vous", "corrigez.", "Il revérifie."],
    fixed: "L’image tient dans l’écran.",
    check: "Revérifier",
    rows: [
      {
        name: "Page sur un téléphone",
        seen: "Une image dépasse de l’écran.",
        fix: "Limiter l’image à la largeur de l’écran.",
      },
      { name: "Nom en trois écritures", seen: "Le champ garde chaque lettre." },
      { name: "Navigation au clavier", seen: "Chaque élément atteint est visible." },
      { name: "Chemin vers les tarifs", seen: "Le lien mène à la bonne page." },
    ],
  },
  en: {
    claim: "Your site works.",
    home: "On your machine",
    others: "And for your customers?",
    people: [
      ["王小明 types", "a name."],
      ["Inès pays", "by phone."],
      ["Amadou has", "no mouse."],
      ["Who checks", "for them?"],
    ],
    ask: ["Ask.", "It answers with", "the proof."],
    question: "Why was the image too wide?",
    answer: "Its width was fixed. On a phone, it left the screen.",
    source: "Seen during the visit on a phone",
    deliver: ["The same test,", "on every", "release."],
    passed: "Everything passed",
    sign: "It works. Prove it.",
    space: "In your PROOFCORE workspace",
    address: "Your site’s address",
    run: "Run the scan",
    opens: ["A real", "browser", "opens your", "page"],
    keys: ["It moves", "by keyboard,", "no mouse"],
    types: ["It types", "a name in", "three", "scripts"],
    follows: ["It follows", "“Tarifs”"],
    phone: ["It starts", "again on", "a phone"],
    five: "Five checks, measured",
    modules: {
      WORLD: "International",
      FLOW: "Purchase and journeys",
      EXIT: "Data you can take out",
      FAIL: "Security",
      CLEAN: "Page quality",
    },
    verdict: ["A verdict", "you can", "read"],
    again: ["You fix it.", "It checks", "again."],
    fixed: "The image fits the screen.",
    check: "Check again",
    rows: [
      {
        name: "Page on a phone",
        seen: "An image is wider than the screen.",
        fix: "Limit the image to the screen width.",
      },
      { name: "Name in three scripts", seen: "The field keeps every letter." },
      { name: "Keyboard navigation", seen: "Every element reached is visible." },
      { name: "Path to the prices", seen: "The link leads to the right page." },
    ],
  },
} as const;

type Row = { name: string; seen: string; fix?: string };
const Locale = createContext<FilmLocale>("fr");
const useWords = () => WORDS[useContext(Locale)];

/* --------------------------------------------------------------- the red matter */

interface Red {
  at: number;
  length: number;
  x: number;
  y: number;
  r: number;
  shape: ShapeName;
  turn: number;
}
/** Where the red goes and what it becomes, in frames of the whole film. */
const RED_MOVES: Red[] = [
  { at: AT.visit + 72, length: 40, x: 1222, y: 540, r: 545, shape: "disc", turn: 0.5 },
  { at: AT.visit + 414, length: 32, x: 1160, y: 540, r: 480, shape: "disc", turn: 1 },
  ...CHAPTERS.map(({ shape }, i) => ({
    at: AT.modules + i * SCENE - (i > 0 ? 4 : 0),
    length: 30,
    x: shape === "quarter" ? 420 : 412,
    y: 400,
    r: shape === "bar" ? 250 : 270,
    shape,
    turn: Math.PI * 2,
  })),
  { at: AT.shapes - 2, length: 34, x: 264, y: 580, r: 136, shape: "disc", turn: Math.PI * 2 },
];

function RedMatter() {
  const frame = useCurrentFrame();
  if (frame < 138 || frame > AT.shapes + 112) return null;
  let { x, y, r, turn } = { x: 960, y: 540, r: 1320, turn: 0 };
  let shape: ShapeName = "disc";
  let to: ShapeName = "disc";
  let morph = 0;
  for (const move of RED_MOVES) {
    if (frame < move.at) break;
    const t = go(frame, move.at, move.length, 0, 1, MOVE);
    x = mix(x, move.x, t);
    y = mix(y, move.y, t);
    r = mix(r, move.r, t);
    turn = mix(turn, move.turn, t);
    shape = to;
    to = move.shape;
    morph = t;
  }
  // It lands with its weight, then breathes.
  const last = RED_MOVES.filter((move) => frame >= move.at).at(-1);
  const since = last ? frame - last.at - last.length : 0;
  const land = since > 0 && since < 22 ? Math.sin(since / 3.2) * 0.03 * (1 - since / 22) : 0;
  const fall = go(frame, AT.shapes + 92, 18, 0, 1, (t) => t * t);
  return (
    <Paint
      shape={shape}
      to={to}
      morph={morph}
      width={1920}
      height={1080}
      x={x}
      y={y + fall * 760}
      radius={r * (1 + land + Math.sin(frame / 24) * 0.006)}
      turn={turn + Math.sin(frame / 60) * 0.03}
      paint={1}
    />
  );
}

/* ------------------------------------------------------------------ the claim */

const centred = { position: "absolute", left: 0, width: 1920, textAlign: "center" } as const;

function Claim() {
  const words = useWords();
  const frame = useCurrentFrame();
  const dot = go(frame, 74, 12, 0, 1);
  const bounce = Math.sin(go(frame, 78, 22, 0, Math.PI * 2, (t) => t)) * (1 - go(frame, 78, 22));
  const flood = go(frame, 108, 32, 1, 118, MOVE);
  return (
    <AbsoluteFill>
      <Rise
        frame={frame}
        at={8}
        out={52}
        length={26}
        lines={[words.claim]}
        style={{ ...centred, top: 440, color: PAPER, ...display(204) }}
      />
      {frame >= 60 ? (
        <div style={{ ...centred, top: 440, color: PAPER, ...display(204) }}>
          <span
            style={{
              display: "inline-block",
              opacity: go(frame, 60, 8),
              translate: `0 ${go(frame, 60, 22, 70, 0)}px`,
            }}
          >
            {words.home}
          </span>
          <span
            style={{
              display: "inline-block",
              width: 40,
              height: 40,
              marginLeft: 16,
              borderRadius: "50%",
              background: "#b3120f",
              opacity: dot,
              translate: `0 ${(1 - dot) * -520 + bounce * -26}px`,
              scale: String(flood),
            }}
          />
        </div>
      ) : null}
      <Rise
        frame={frame}
        at={130}
        out={166}
        length={22}
        lines={[words.others]}
        style={{ ...centred, top: 452, color: "#fff", ...display(172) }}
      />
    </AbsoluteFill>
  );
}

/** Three people who are not sitting at the maker's desk, then the question. */
function People() {
  const words = useWords();
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {words.people.map((lines, i) => {
        const at = 4 + i * 72;
        return (
          <Rise
            key={lines[0]}
            frame={frame}
            at={at}
            out={at + 56}
            gap={5}
            length={24}
            lines={[...lines]}
            style={{
              position: "absolute",
              // Each one enters from another place: the eye travels, like their visits.
              left: [112, 620, 112, 0][i],
              top: [180, 560, 400, 352][i],
              width: i === 3 ? 1920 : undefined,
              textAlign: i === 3 ? "center" : "left",
              color: "#fff",
              ...display(i === 3 ? 204 : 168),
            }}
          />
        );
      })}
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
  const words = useWords();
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
        <span style={{ display: "block", marginBottom: 14, fontWeight: 540, color: "#f3d9d5" }}>
          {words.space}
        </span>
        {words.address}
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
          {words.run}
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
  const words = useWords();
  const frame = useCurrentFrame();
  const leave = go(frame, T.leave, 14, 1, 0, MOVE);
  return (
    <AbsoluteFill style={{ opacity: leave, translate: `0 ${(1 - leave) * -40}px` }}>
      {frame >= T.open ? <VisitWindow state={visitAt(frame)} /> : null}
      <Address />
      <Caption at={T.open + 22} out={T.keys - 30} lines={[...words.opens]} />
      <Caption at={T.keys - 14} out={T.near - 6} lines={[...words.keys]}>
        <TabKey />
      </Caption>
      <Caption at={T.near + 8} out={T.far + 2} lines={[...words.types]} />
      <Caption at={T.aim} out={T.phone - 10} lines={[...words.follows]} />
      <Caption at={T.phone + 6} out={T.leave - 4} lines={[...words.phone]} />
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------- the five shapes */

export const MODULES: Array<{ shape: ShapeName; name: keyof (typeof WORDS)["fr"]["modules"] }> = [
  { shape: "disc", name: "WORLD" },
  { shape: "arch", name: "FLOW" },
  { shape: "quarter", name: "EXIT" },
  { shape: "triangle", name: "FAIL" },
  { shape: "bar", name: "CLEAN" },
];

function Shapes() {
  const words = useWords();
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Rise
        frame={frame}
        at={20}
        out={86}
        lines={[words.five]}
        style={{ position: "absolute", left: 112, top: 176, color: PAPER, ...title(104) }}
      />
      {MODULES.map(({ shape, name }, i) => {
        const left = 112 + i * 348;
        // They leave the disc one after the other, then drop: each lands with its weight.
        const start = 14 + i * 5;
        const out = go(frame, start, 30, 0, 1);
        const land = go(frame, start + 16, 18, 0, 1, (t) => t);
        const squash = Math.sin(land * Math.PI * 2) * (1 - land) * 0.13;
        const fall = go(frame, 92 + i * 3, 18, 0, 1, (t) => t * t);
        return (
          <div key={name} style={{ position: "absolute", left, top: 420, width: 304 }}>
            {i > 0 ? (
              <div
                style={{
                  position: "relative",
                  width: 304,
                  height: 320,
                  opacity: go(frame, start, 5),
                  transformOrigin: "50% 92%",
                  transform: `translate(${(1 - out) * -348}px, ${fall * 760 - Math.sin(out * Math.PI) * 130}px) rotate(${(1 - out) * -100}deg) scale(${1 + squash}, ${1 - squash})`,
                }}
              >
                <Paint
                  shape={shape}
                  width={304}
                  height={320}
                  x={shape === "quarter" ? 146 : 152}
                  y={160}
                  radius={shape === "bar" ? 122 : 136}
                  paint={1}
                />
              </div>
            ) : (
              <div style={{ height: 320 }} />
            )}
            <div
              style={{
                marginTop: 34,
                textAlign: "center",
                opacity: go(frame, start + 16, 12) - go(frame, 86, 10),
              }}
            >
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
                {words.modules[name]}
              </div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------------ the report */

/** In the order of `rows`. */
const VERDICTS: Verdict[] = ["fail", "pass", "pass", "pass"];

/** When the check is asked for again. */
const RECHECK = 138;

function Report() {
  const words = useWords();
  const locale = useContext(Locale);
  const frame = useCurrentFrame();
  const up = go(frame, 0, 34);
  // The reader fixes the image, asks again, and the same check gives its new result.
  const press = go(frame, RECHECK, 4) - go(frame, RECHECK + 5, 8);
  const fixed = frame >= RECHECK + 22;
  const travel = go(frame, RECHECK - 30, 26, 0, 1, MOVE);
  const stamp = go(frame, RECHECK + 22, 16, 1.5, 1);
  return (
    <AbsoluteFill>
      <Rise
        frame={frame}
        at={112}
        out={218}
        gap={4}
        lines={[...words.again]}
        style={{ position: "absolute", left: 112, top: 400, color: PAPER, ...title(96) }}
      />
      <Rise
        frame={frame}
        at={18}
        out={94}
        gap={4}
        lines={[...words.verdict]}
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
          translate: `0 ${(1 - up) * 1010 - go(frame, 226, 22, 0, 1010, MOVE)}px`,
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
          <Tag size={26} text={locale === "fr" ? "Exemple" : "Example"} />
        </div>
        {words.rows.map((row: Row, i) => {
          const at = 30 + i * 7 + (i > 0 ? 10 : 0);
          return (
            <div
              key={row.name}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 32,
                padding: "30px 0 28px",
                borderBottom: i < VERDICTS.length - 1 ? "2px solid #c6cbc3" : undefined,
                opacity: go(frame, at, 14),
                translate: `0 ${go(frame, at, 22, 22, 0)}px`,
                fontFamily: SANS,
              }}
            >
              <div>
                <div style={{ fontSize: 35, fontWeight: 680, letterSpacing: "-0.01em" }}>
                  {row.name}
                </div>
                <div style={{ fontSize: 30, marginTop: 8, color: "#565b54" }}>
                  {row.fix && fixed ? words.fixed : row.seen}
                </div>
                {row.fix ? (
                  <div style={{ display: "flex", marginTop: 14, height: 56 }}>
                    <span
                      style={{
                        fontSize: 30,
                        fontWeight: 560,
                        opacity: 1 - go(frame, RECHECK - 40, 10),
                        position: "absolute",
                      }}
                    >
                      {row.fix}
                    </span>
                    <span
                      style={{
                        padding: "0 26px",
                        borderRadius: 10,
                        background: INK,
                        color: PAPER,
                        fontSize: 28,
                        fontWeight: 620,
                        lineHeight: "56px",
                        opacity: go(frame, RECHECK - 34, 10) * (1 - go(frame, RECHECK + 26, 12)),
                        scale: String(1 - press * 0.05),
                      }}
                    >
                      {words.check}
                    </span>
                  </div>
                ) : null}
              </div>
              <div
                style={{
                  paddingTop: 4,
                  transformOrigin: "100% 20px",
                  scale: i === 0 && fixed ? String(stamp) : "1",
                }}
              >
                <Status
                  verdict={i === 0 && fixed ? "pass" : (VERDICTS[i] ?? "pass")}
                  size={30}
                  locale={locale}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div
        style={{
          position: "absolute",
          left: mix(1500, 960, travel),
          top: mix(1010, 418, travel),
          opacity: go(frame, RECHECK - 32, 6) - go(frame, RECHECK + 20, 10),
        }}
      >
        <Pointer size={52} press={press} />
      </div>
    </AbsoluteFill>
  );
}

/* --------------------------------------------------------- the assistant, the CLI */

function Ask() {
  const words = useWords();
  const frame = useCurrentFrame();
  const typed = words.question.slice(0, Math.max(0, Math.floor((frame - 26) / 1.5)));
  const sent = go(frame, 76, 20);
  const answer = [...words.answer.split(" ")];
  const leave = go(frame, 184, 20, 0, 1, MOVE);
  return (
    <AbsoluteFill>
      <Rise
        frame={frame}
        at={10}
        out={180}
        gap={4}
        lines={[...words.ask]}
        style={{ position: "absolute", left: 112, top: 400, color: PAPER, ...title(96) }}
      />
      <div
        style={{
          position: "absolute",
          left: 900,
          top: 250,
          width: 908,
          fontFamily: SANS,
          fontSize: 42,
          lineHeight: 1.36,
          opacity: 1 - leave,
          translate: `0 ${leave * -140}px`,
        }}
      >
        <div
          style={{
            marginLeft: "auto",
            width: "fit-content",
            minHeight: 58,
            minWidth: 60,
            padding: "26px 38px",
            borderRadius: "28px 28px 6px 28px",
            background: PAPER,
            color: INK,
            fontWeight: 560,
            opacity: go(frame, 18, 10),
            translate: `0 ${go(frame, 18, 20, 60, 0)}px`,
          }}
        >
          {typed || "\u00a0"}
        </div>
        <div style={{ display: "flex", gap: 34, marginTop: 64, color: PAPER, opacity: sent }}>
          <Mark size={104} frame={frame} at={76} color={RED} />
          <div>
            {answer.map((word, i) => {
              const t = go(frame, 104 + i * 3, 12);
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed sentence.
                  key={i}
                  style={{
                    display: "inline-block",
                    marginRight: "0.26em",
                    opacity: t,
                    translate: `0 ${(1 - t) * 18}px`,
                    fontWeight: 560,
                  }}
                >
                  {word}
                </span>
              );
            })}
            <div
              style={{
                marginTop: 30,
                paddingTop: 24,
                borderTop: "2px solid #34382f",
                color: SOFT,
                fontSize: 32,
                opacity: go(frame, 146, 14),
              }}
            >
              {words.source}
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

const COMMAND = "proofcore scan https://atelier.example";
/** Where the block cursor waits: the red of the last scene grows from it. */
const CURSOR = { x: 900, y: 792 };

function Terminal() {
  const words = useWords();
  const locale = useContext(Locale);
  const frame = useCurrentFrame();
  const up = go(frame, 4, 30);
  const letters = Math.floor((frame - 32) / 1.3);
  const done = 96;
  return (
    <AbsoluteFill>
      <Rise
        frame={frame}
        at={12}
        gap={4}
        lines={[...words.deliver]}
        style={{ position: "absolute", left: 112, top: 400, color: PAPER, ...title(96) }}
      />
      <div
        style={{
          position: "absolute",
          left: 840,
          top: 180,
          width: 968,
          height: 720,
          boxSizing: "border-box",
          padding: "56px 60px",
          borderRadius: 20,
          background: "#171917",
          color: PAPER,
          translate: `0 ${(1 - up) * 900}px`,
          fontFamily: REPORT,
          fontSize: 30,
          lineHeight: 1.5,
          whiteSpace: "nowrap",
        }}
      >
        <div>
          <span style={{ color: HOT }}>$ </span>
          {COMMAND.slice(0, Math.max(0, letters))}
        </div>
        <div style={{ marginTop: 40 }}>
          {CHAPTERS.map(({ name }, i) => {
            const at = done + i * 7;
            return (
              <div
                key={name}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  height: 66,
                  opacity: go(frame, at, 6),
                }}
              >
                <span>{name}</span>
                <span style={{ color: "#7fd1a0" }}>{locale === "fr" ? "Réussi" : "Passed"}</span>
              </div>
            );
          })}
        </div>
        <div
          style={{
            marginTop: 18,
            paddingTop: 26,
            borderTop: "2px solid #34382f",
            opacity: go(frame, done + 42, 10),
          }}
        >
          {words.passed}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: CURSOR.x,
          top: CURSOR.y,
          width: 26,
          height: 44,
          background: RED,
          opacity: frame > done + 54 && Math.floor(frame / 12) % 2 === 0 ? 1 : 0,
        }}
      />
    </AbsoluteFill>
  );
}

/* ------------------------------------------------------------------- the name */

/** The pointer lands here; the word, then the whole frame, take the hit. */
const STRIKE = 64;

function Name() {
  const words = useWords();
  const frame = useCurrentFrame();
  const flood = go(frame, 0, 30, 0, 1400, MOVE);
  const since = frame - STRIKE;
  const shake = since >= 0 && since < 14 ? Math.sin(since * 1.9) * 9 * (1 - since / 14) : 0;
  return (
    <AbsoluteFill style={{ color: "#fff" }}>
      <Paint
        shape="disc"
        width={1920}
        height={1080}
        x={mix(CURSOR.x + 13, 960, go(frame, 0, 30, 0, 1, MOVE))}
        y={mix(CURSOR.y + 22, 540, go(frame, 0, 30, 0, 1, MOVE))}
        radius={flood}
        turn={frame / 900}
        paint={1}
      />
      <div
        style={{
          position: "absolute",
          left: 112,
          top: 396,
          translate: `${shake * 0.6}px ${shake}px`,
        }}
      >
        <Word width={1696} frame={frame} at={22} strike={STRIKE} color="#fff" />
      </div>
      <Rise
        frame={frame}
        at={STRIKE + 22}
        length={26}
        lines={[words.sign]}
        style={{ position: "absolute", left: 112, top: 722, ...title(76) }}
      />
      <Rise
        frame={frame}
        at={STRIKE + 34}
        length={26}
        lines={["proofcore.online"]}
        style={{
          position: "absolute",
          right: 112,
          top: 734,
          fontFamily: SANS,
          fontWeight: 600,
          fontSize: 48,
          lineHeight: 1.2,
        }}
      />
    </AbsoluteFill>
  );
}

export function Film({ locale }: { locale: FilmLocale }) {
  return (
    <Locale.Provider value={locale}>
      <AbsoluteFill style={{ background: INK }}>
        <RedMatter />
        <Sequence durationInFrames={176} name="Le doute">
          <Claim />
        </Sequence>
        <Sequence from={AT.people} durationInFrames={300} name="Trois clients">
          <People />
        </Sequence>
        <Sequence from={AT.visit} durationInFrames={T.end} name="La visite">
          <Visit />
        </Sequence>
        {CHAPTERS.map(({ name }, i) => (
          <Sequence
            key={name}
            from={AT.modules + i * SCENE}
            durationInFrames={SCENE + 22}
            name={name}
          >
            <ModuleScene index={i} lang={locale} />
          </Sequence>
        ))}
        <Sequence from={AT.shapes} durationInFrames={140} name="Les cinq formes">
          <Shapes />
        </Sequence>
        <Sequence from={AT.report} durationInFrames={250} name="Le verdict, la correction">
          <Report />
        </Sequence>
        <Sequence from={AT.ask} durationInFrames={206} name="L'assistant">
          <Ask />
        </Sequence>
        <Sequence from={AT.terminal} durationInFrames={236} name="Le terminal">
          <Terminal />
        </Sequence>
        <Sequence from={AT.name} name="Le nom">
          <Name />
        </Sequence>
      </AbsoluteFill>
    </Locale.Provider>
  );
}
