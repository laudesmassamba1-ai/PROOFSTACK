import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { NAME } from "./DemoSite";
import { SANS } from "./fonts";
import type { ShapeName } from "./Paint";
import { Rise, Status, title, type Verdict } from "./parts";
import { go, INK, MOVE, mix, PAPER, RED } from "./theme";
import { Pointer, Tag } from "./Visit";

/**
 * One scene per module: its painted shape on the left (RedMatter in Film.tsx), its question
 * under it, and on the right the gesture it makes on the example site. The sheets follow each
 * other on one belt: the next one pushes the last one out.
 */
export const SCENE = 165;

type Lang = "fr" | "en";
interface Chapter {
  name: string;
  shape: ShapeName;
  path: string;
  verdict: Verdict;
  question: Record<Lang, readonly string[]>;
  result: Record<Lang, string>;
  Demo: (props: { lang: Lang }) => ReactNode;
}

const text = { fontFamily: SANS, color: INK } as const;
const MUTED = "#565b54";
const LINE = "#c6cbc3";

function Button({ children, press = 0 }: { children: ReactNode; press?: number }) {
  return (
    <span
      style={{
        ...text,
        display: "inline-block",
        padding: "0 36px",
        borderRadius: 12,
        background: "#26302a",
        color: PAPER,
        fontSize: 34,
        fontWeight: 640,
        lineHeight: "80px",
        scale: String(1 - press * 0.05),
      }}
    >
      {children}
    </span>
  );
}

/** The pointer comes, presses, and leaves the way open. */
function Hand({ x, y, at }: { x: number; y: number; at: number }) {
  const frame = useCurrentFrame();
  const travel = go(frame, at - 26, 24, 0, 1, MOVE);
  return (
    <div
      style={{
        position: "absolute",
        left: mix(x + 320, x, travel),
        top: mix(y + 260, y, travel),
        opacity: go(frame, at - 26, 6) - go(frame, at + 22, 10),
      }}
    >
      <Pointer size={50} press={pressed(frame, at)} />
    </div>
  );
}
const pressed = (frame: number, at: number) => go(frame, at, 4) - go(frame, at + 5, 8);

function World() {
  const frame = useCurrentFrame();
  const letters = Math.max(0, Math.floor((frame - 40) / 2.8));
  const typing = letters < NAME.length || Math.floor(frame / 14) % 2 === 0;
  return (
    <>
      <div style={{ ...text, marginTop: 70, fontSize: 32, fontWeight: 620 }}>Votre nom</div>
      <div
        style={{
          ...text,
          marginTop: 18,
          height: 104,
          border: `4px solid ${INK}`,
          borderRadius: 12,
          background: "#fff",
          paddingLeft: 28,
          display: "flex",
          alignItems: "center",
          fontSize: 48,
        }}
      >
        {[...NAME].slice(0, letters).join("")}
        <span
          style={{ width: 4, height: 56, marginLeft: 6, background: INK, opacity: typing ? 1 : 0 }}
        />
      </div>
      <div style={{ display: "flex", gap: 24, marginTop: 56 }}>
        {["1 234,50 €", "$1,234.50", "¥1,235"].map((price, i) => {
          const t = go(frame, 92 + i * 6, 18);
          return (
            <div
              key={price}
              style={{
                ...text,
                flex: 1,
                padding: "34px 0",
                borderRadius: 12,
                background: "#dfe2db",
                textAlign: "center",
                fontSize: 36,
                fontWeight: 640,
                whiteSpace: "nowrap",
                opacity: t,
                translate: `0 ${(1 - t) * 44}px`,
              }}
            >
              {price}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Vase({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 100 130" width={size} height={size * 1.3} aria-hidden="true">
      <path
        d="M38 6h24l-3 18c16 10 26 26 26 48 0 30-14 50-24 50H39C29 122 15 102 15 72c0-22 10-38 26-48Z"
        fill="#26302a"
      />
    </svg>
  );
}

function Flow() {
  const frame = useCurrentFrame();
  const steps = ["Boutique", "Panier", "Paiement"];
  const along = go(frame, 70, 20, 0, 0.5, MOVE) + go(frame, 98, 20, 0, 0.5, MOVE);
  return (
    <>
      <div style={{ display: "flex", gap: 44, alignItems: "center" }}>
        <div
          style={{
            width: 220,
            height: 250,
            display: "grid",
            placeItems: "center",
            borderRadius: 12,
            background: "#d9cdb6",
          }}
        >
          <Vase size={130} />
        </div>
        <div>
          <div style={{ ...text, fontSize: 46, fontWeight: 680 }}>Vase tourné</div>
          <div style={{ ...text, fontSize: 38, margin: "8px 0 28px", color: MUTED }}>48 €</div>
          <Button press={pressed(frame, 62)}>Acheter</Button>
        </div>
      </div>
      <div style={{ position: "relative", height: 100, margin: "62px 70px 0" }}>
        <div style={{ height: 8, borderRadius: 4, background: LINE }} />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: `${along * 100}%`,
            height: 8,
            borderRadius: 4,
            background: RED,
          }}
        />
        {steps.map((step, i) => {
          const on = along >= i / 2 - 0.01 ? 1 : 0;
          return (
            <div
              key={step}
              style={{
                ...text,
                position: "absolute",
                left: `${i * 50}%`,
                top: -14,
                width: 240,
                marginLeft: -120,
                textAlign: "center",
                fontSize: 30,
                fontWeight: on ? 680 : 480,
              }}
            >
              <div
                style={{
                  width: 36,
                  height: 36,
                  margin: "0 auto 18px",
                  borderRadius: "50%",
                  background: on ? RED : LINE,
                }}
              />
              {step}
            </div>
          );
        })}
      </div>
      <Hand x={420} y={236} at={62} />
    </>
  );
}

const PEOPLE = ["Zoë Nguyễn", "Amadou Diallo", "王小明", "Inès Moreau"];

function Exit() {
  const frame = useCurrentFrame();
  const full = PEOPLE.filter((_, i) => frame > 92 + i * 7).length;
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ ...text, fontSize: 46, fontWeight: 680 }}>Clients</span>
        <Button press={pressed(frame, 58)}>Exporter</Button>
      </div>
      <div style={{ display: "flex", gap: 40, marginTop: 34 }}>
        <div style={{ flex: 1 }}>
          {PEOPLE.map((person, i) => {
            const go1 = go(frame, 72 + i * 7, 22, 0, 1, MOVE);
            return (
              <div key={person} style={{ borderBottom: `2px solid ${LINE}`, height: 78 }}>
                <div
                  style={{
                    ...text,
                    fontSize: 34,
                    lineHeight: "78px",
                    whiteSpace: "nowrap",
                    transformOrigin: "0 50%",
                    opacity: 1 - go1,
                    transform: `translate(${go1 * 440}px, ${go1 * (120 - i * 78)}px) scale(${1 - go1 * 0.6})`,
                  }}
                >
                  {person}
                </div>
              </div>
            );
          })}
        </div>
        <div
          style={{ width: 280, display: "grid", justifyItems: "center", alignContent: "center" }}
        >
          <svg
            viewBox="0 0 100 120"
            width={180}
            height={216}
            aria-hidden="true"
            style={{ scale: String(1 + Math.sin(full * 1.5) * 0.02) }}
          >
            <path d="M6 4h58l30 30v82H6Z" fill={INK} />
            <path d="M64 4v30h30Z" fill={MUTED} />
            {PEOPLE.map((person, i) => (
              <rect
                key={person}
                x="20"
                y={50 + i * 14}
                width={i < full ? 58 : 0}
                height="6"
                fill={PAPER}
              />
            ))}
          </svg>
          <span style={{ ...text, marginTop: 18, fontSize: 30, fontWeight: 620 }}>clients.csv</span>
        </div>
      </div>
      <Hand x={610} y={40} at={58} />
    </>
  );
}

const DOORS: Array<[string, Verdict]> = [
  ["Connexion chiffrée", "pass"],
  ["Cookies protégés", "pass"],
  ["Politique de contenu", "fail"],
  ["Clés hors de la page", "pass"],
];

function Fail({ lang }: { lang: Lang }) {
  const frame = useCurrentFrame();
  return (
    <>
      {DOORS.map(([door, verdict], i) => {
        const at = 42 + i * 17;
        const t = go(frame, at + 8, 14);
        return (
          <div
            key={door}
            style={{
              position: "relative",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              height: 112,
              borderBottom: i < 3 ? `2px solid ${LINE}` : undefined,
            }}
          >
            <span style={{ ...text, fontSize: 38, fontWeight: 620 }}>{door}</span>
            <span
              style={{ opacity: t, scale: String(mix(1.5, 1, t)), transformOrigin: "100% 50%" }}
            >
              <Status verdict={verdict} size={32} locale={lang} />
            </span>
            <span
              style={{
                position: "absolute",
                left: 0,
                bottom: -3,
                height: 5,
                width: `${go(frame, at, 16, 0, 100, MOVE)}%`,
                background: verdict === "fail" ? RED : INK,
                opacity: 1 - go(frame, at + 22, 14),
              }}
            />
          </div>
        );
      })}
    </>
  );
}

function Clean() {
  const frame = useCurrentFrame();
  const look = go(frame, 44, 50, 0, 1, MOVE);
  const found = go(frame, 88, 14);
  return (
    <div style={{ position: "relative", display: "flex", gap: 40 }}>
      <div
        style={{
          position: "relative",
          width: 380,
          height: 440,
          display: "grid",
          placeItems: "center",
          borderRadius: 12,
          background: "#d9cdb6",
          outline: `6px dashed rgb(179 18 15 / ${found})`,
          outlineOffset: 10,
        }}
      >
        <Vase size={220} />
      </div>
      <div style={{ flex: 1, paddingTop: 12 }}>
        <div style={{ ...text, ...title(58), color: INK }}>Au four</div>
        <div style={{ ...text, ...title(58), color: INK }}>cette semaine</div>
        {[100, 92, 70].map((width) => (
          <div
            key={width}
            style={{
              width: `${width * 0.8}%`,
              height: 14,
              marginTop: 22,
              borderRadius: 7,
              background: LINE,
            }}
          />
        ))}
        <div style={{ marginTop: 44 }}>
          <Button>Réserver</Button>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: -30,
          right: -30,
          top: mix(-20, 470, look),
          height: 5,
          background: RED,
          opacity: go(frame, 42, 4) - go(frame, 92, 8),
        }}
      />
    </div>
  );
}

export const CHAPTERS: readonly Chapter[] = [
  {
    name: "WORLD",
    shape: "disc",
    path: "atelier.example/reserver",
    verdict: "pass",
    question: { fr: ["Parle-t-il à", "tout le monde ?"], en: ["Does it speak", "to everyone?"] },
    result: { fr: "Chaque lettre est gardée.", en: "Every letter is kept." },
    Demo: World,
  },
  {
    name: "FLOW",
    shape: "arch",
    path: "atelier.example/boutique",
    verdict: "pass",
    question: { fr: ["Peut-on", "acheter ?"], en: ["Can people", "buy?"] },
    result: {
      fr: "Le chemin mène au paiement.",
      en: "The path leads to payment.",
    },
    Demo: Flow,
  },
  {
    name: "EXIT",
    shape: "quarter",
    path: "atelier.example/clients",
    verdict: "pass",
    question: { fr: ["Peut-on", "repartir ?"], en: ["Can people", "leave?"] },
    result: { fr: "Quatre lignes sur quatre.", en: "Four rows out of four." },
    Demo: Exit,
  },
  {
    name: "FAIL",
    shape: "triangle",
    path: "atelier.example",
    verdict: "fail",
    question: { fr: ["Que voit", "un attaquant ?"], en: ["What does an", "attacker see?"] },
    result: { fr: "Une porte est ouverte.", en: "One door is open." },
    Demo: Fail,
  },
  {
    name: "CLEAN",
    shape: "bar",
    path: "atelier.example",
    verdict: "warn",
    question: {
      fr: ["La page est-elle", "lisible par tous ?"],
      en: ["Can everyone", "read the page?"],
    },
    result: { fr: "Une image n’est pas décrite.", en: "One picture is not described." },
    Demo: Clean,
  },
];

/** The scene of one module. Use it in a Sequence of SCENE frames plus the belt's overlap. */
export function ModuleScene({ index, lang }: { index: number; lang: Lang }) {
  const frame = useCurrentFrame();
  const chapter = CHAPTERS[index] as Chapter;
  const enter = go(frame, 6, 30, 1, 0);
  const leave = go(frame, SCENE - 4, 24, 0, 1, MOVE);
  const said = go(frame, 120, 16);
  const { Demo } = chapter;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: 112,
          top: 716,
          color: PAPER,
          opacity: 1 - go(frame, SCENE - 10, 8),
        }}
      >
        <div
          style={{
            fontFamily: SANS,
            fontSize: 34,
            fontWeight: 620,
            marginBottom: 18,
            opacity: go(frame, 12, 12),
          }}
        >
          {chapter.name}
        </div>
        <Rise frame={frame} at={14} lines={[...chapter.question[lang]]} style={title(92)} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 960,
          top: 110,
          width: 848,
          height: 860,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          background: PAPER,
          borderRadius: 20,
          overflow: "hidden",
          transform: `translateY(${enter * 1010 - leave * 1010}px) rotate(${enter * 5 - leave * 4}deg)`,
        }}
      >
        <div
          style={{
            ...text,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "28px 44px",
            borderBottom: `2px solid ${LINE}`,
            fontSize: 28,
            fontWeight: 560,
          }}
        >
          {chapter.path}
          <Tag size={24} text={lang === "fr" ? "Exemple" : "Example"} />
        </div>
        <div style={{ position: "relative", flex: 1, padding: "52px 44px" }}>
          <Demo lang={lang} />
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 28,
            padding: "0 44px",
            height: 128,
            background: "#dfe2db",
            translate: `0 ${(1 - said) * 128}px`,
          }}
        >
          <Status verdict={chapter.verdict} size={32} locale={lang} />
          <span style={{ ...text, fontSize: 30, fontWeight: 560, whiteSpace: "nowrap" }}>
            {chapter.result[lang]}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
}
