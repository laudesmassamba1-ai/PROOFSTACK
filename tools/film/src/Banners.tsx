import { AbsoluteFill } from "remotion";
import { SANS } from "./fonts";
import { Paint } from "./Paint";
import { display, Lockup } from "./parts";
import { INK, PAPER } from "./theme";
import { VisitWindow } from "./Visit";

export type Locale = "fr" | "en";

const SITE = "proofcore.online";

const Site = ({ size }: { size: number }) => (
  <span style={{ fontFamily: SANS, fontWeight: 620, fontSize: size, lineHeight: 1, color: PAPER }}>
    {SITE}
  </span>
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
      <Paint shape="disc" width={1200} height={630} x={930} y={318} radius={304} paint={1} />
      <VisitWindow
        state={{
          x: 620,
          y: 40,
          w: 320,
          h: 700,
          radius: 38,
          bar: 52,
          loaded: 1,
          scroll: 0,
          typed: "",
          caret: false,
          page: "home",
          zoom: 1,
          aim: { x: 0, y: 0 },
          phone: 1,
          overflow: 1,
          overflowLabel: 1,
          tag: locale === "fr" ? "Exemple" : "Example",
          note: {
            lines:
              locale === "fr"
                ? ["L’image", "dépasse", "de l’écran"]
                : ["The image", "runs off", "the screen"],
            size: 37,
            above: true,
            color: PAPER,
          },
        }}
      />
      <div style={{ position: "absolute", left: 60, top: 54 }}>
        <Lockup size={34} />
      </div>
      <div style={{ position: "absolute", left: 58, top: 146, ...display(94), lineHeight: 0.96 }}>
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
  fr: { lines: ["Gratuit", "d’abord"], note: "Un premier scan, sans compte" },
  en: { lines: ["Start", "free"], note: "A first scan, without an account" },
} as const;

export function SharePricing({ locale }: { locale: Locale }) {
  const { lines, note } = PRICING[locale];
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="arch" width={1200} height={630} x={962} y={336} radius={240} paint={1} />
      <div style={{ position: "absolute", left: 60, top: 54 }}>
        <Lockup size={34} />
      </div>
      <div style={{ position: "absolute", left: 56, top: 172, ...display(164) }}>
        {lines.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          left: 60,
          top: 486,
          fontFamily: SANS,
          fontWeight: 560,
          fontSize: 32,
          whiteSpace: "nowrap",
        }}
      >
        {note}
      </div>
      <div style={{ position: "absolute", left: 60, bottom: 46 }}>
        <Site size={28} />
      </div>
    </AbsoluteFill>
  );
}

/** LinkedIn 1584 x 396: the round portrait covers the lower left, so nothing is said there. */
export function LinkedIn({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1584} height={396} x={1420} y={214} radius={262} paint={1} />
      <div style={{ position: "absolute", left: 470, top: 50, ...display(124) }}>
        {CLAIM[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          left: 474,
          top: 318,
          display: "flex",
          alignItems: "center",
          gap: 32,
        }}
      >
        <Lockup size={26} />
        <Site size={26} />
      </div>
    </AbsoluteFill>
  );
}

/** X 1500 x 500: portrait lower left, and the top and bottom edges are cropped on phones. */
export function XHeader({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1500} height={500} x={1290} y={262} radius={322} paint={1} />
      <div style={{ position: "absolute", left: 420, top: 100, ...display(138) }}>
        {CLAIM[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div
        style={{
          position: "absolute",
          left: 426,
          top: 382,
          display: "flex",
          alignItems: "center",
          gap: 34,
        }}
      >
        <Lockup size={28} />
        <Site size={28} />
      </div>
    </AbsoluteFill>
  );
}

/** The disc stops short of the address, so that the address sits on plain ink. */
export function Square({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1080} height={1080} x={748} y={566} radius={424} paint={1} />
      <div style={{ position: "absolute", left: 72, top: 72 }}>
        <Lockup size={44} />
      </div>
      <div style={{ position: "absolute", left: 62, top: 382, ...display(202) }}>
        {CLAIM[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 72, bottom: 72 }}>
        <Site size={46} />
      </div>
    </AbsoluteFill>
  );
}

/** 1080 x 1920. The first and last 250 px belong to the application that shows it. */
export function Story({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1080} height={1920} x={720} y={960} radius={540} paint={1} />
      <div style={{ position: "absolute", left: 72, top: 290 }}>
        <Lockup size={50} />
      </div>
      <div style={{ position: "absolute", left: 62, top: 774, ...display(202) }}>
        {CLAIM[locale].map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 72, bottom: 290 }}>
        <Site size={54} />
      </div>
    </AbsoluteFill>
  );
}

/** 1128 x 191, for a LinkedIn page: its logo covers the lower left and already names it. */
export function Company({ locale }: { locale: Locale }) {
  return (
    <AbsoluteFill style={{ background: INK, color: PAPER }}>
      <Paint shape="disc" width={1128} height={191} x={1050} y={104} radius={136} paint={1} />
      <div style={{ position: "absolute", left: 232, top: 34, ...display(72) }}>
        {CLAIM[locale].join(" ")}
      </div>
      <div style={{ position: "absolute", left: 235, top: 122 }}>
        <Site size={30} />
      </div>
    </AbsoluteFill>
  );
}
