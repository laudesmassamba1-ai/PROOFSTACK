import { AbsoluteFill } from "remotion";
import { SANS } from "./fonts";
import { Paint } from "./Paint";
import { display, Lockup } from "./parts";
import { INK, PAPER } from "./theme";
import { VisitWindow } from "./Visit";

export type Locale = "fr" | "en";

const SITE = "proofcore.online";

const Site = ({ size }: { size: number }) => (
  <span style={{ fontFamily: SANS, fontWeight: 620, fontSize: size, lineHeight: 1, color: PAPER }}>{SITE}</span>
);

const CLAIM = { fr: ["Il marche.", "Prouvez-le."], en: ["It works.", "Prove it."] } as const;

/** 1200 x 630. Read at 300 px wide in a message thread: five words, no more. */
export function ShareDefault({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1200} height={630} x={958} y={318} radius={350} paint={1} />
      <div style={{ position: "absolute", left: 60, top: 54 }}>
        <Lockup size={34} />
      </div>
      <div style={{ position: "absolute", left: 56, top: 208, ...display(158) }}>
        {CLAIM[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 54 }}>
        <Site size={32} />
      </div>
    </AbsoluteFill>
  );
}

const PRODUCT = {
  fr: ["Il visite", "votre site,", "vous voyez", "ce qui casse"],
  en: ["It visits", "your site,", "you see", "what breaks"],
} as const;

/** The film's own finding: a picture wider than the phone. */
export function ShareProduct({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1200} height={630} x={905} y={360} radius={300} paint={1} />
      <VisitWindow
        state={{
          x: 735, y: 56, w: 340, h: 700, radius: 38, bar: 52, loaded: 1, scroll: 0, typed: "", caret: false,
          page: "home", zoom: 1, aim: { x: 0, y: 0 }, phone: 1, overflow: 0, overflowLabel: 0,
        }}
      />
      <div style={{ position: "absolute", left: 60, top: 54 }}>
        <Lockup size={34} />
      </div>
      <div style={{ position: "absolute", left: 58, top: 158, ...display(98), lineHeight: 0.96 }}>
        {PRODUCT[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 50 }}>
        <Site size={30} />
      </div>
    </AbsoluteFill>
  );
}

const PRICING = {
  fr: { lines: ["Gratuit", "d'abord"], note: "Tous les plans exécutent le même moteur" },
  en: { lines: ["Start", "free"], note: "Every plan runs the same engine" },
} as const;

export function SharePricing({ locale }: { locale: Locale }) {
  const { lines, note } = PRICING[locale];
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="arch" width={1200} height={630} x={905} y={350} radius={262} paint={1} />
      <div style={{ position: "absolute", left: 60, top: 54 }}>
        <Lockup size={34} />
      </div>
      <div style={{ position: "absolute", left: 56, top: 172, ...display(164) }}>
        {lines.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 60, top: 492, fontFamily: SANS, fontWeight: 560, fontSize: 32, whiteSpace: "nowrap" }}>
        {note}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 46 }}>
        <Site size={28} />
      </div>
    </AbsoluteFill>
  );
}

/** LinkedIn 1584 x 396: the round portrait covers the lower left, so nothing is said there. */
export function LinkedIn() {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1584} height={396} x={1420} y={214} radius={262} paint={1} />
      <div style={{ position: "absolute", left: 470, top: 50, ...display(124) }}>
        {CLAIM.fr.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 474, top: 318, display: "flex", alignItems: "center", gap: 32 }}>
        <Lockup size={26} />
        <Site size={26} />
      </div>
    </AbsoluteFill>
  );
}

/** X 1500 x 500: portrait lower left, and the top and bottom edges are cropped on phones. */
export function XHeader() {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1500} height={500} x={1290} y={262} radius={322} paint={1} />
      <div style={{ position: "absolute", left: 420, top: 100, ...display(138) }}>
        {CLAIM.fr.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 426, top: 382, display: "flex", alignItems: "center", gap: 34 }}>
        <Lockup size={28} />
        <Site size={28} />
      </div>
    </AbsoluteFill>
  );
}

export function Square() {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1080} height={1080} x={742} y={690} radius={520} paint={1} />
      <div style={{ position: "absolute", left: 72, top: 72 }}>
        <Lockup size={44} />
      </div>
      <div style={{ position: "absolute", left: 66, top: 408, ...display(206) }}>
        {CLAIM.fr.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 72, bottom: 76 }}>
        <Site size={44} />
      </div>
    </AbsoluteFill>
  );
}
