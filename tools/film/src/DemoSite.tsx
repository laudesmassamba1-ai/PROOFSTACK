import type { CSSProperties } from "react";
import { DISPLAY, NAMES, SANS } from "./fonts";

/**
 * The example site. It belongs to nobody: a pottery workshop on a reserved address, with
 * colours of its own so that it is never mistaken for PROOFCORE. No price, no figure.
 * Everything is placed by hand because the film has to know where each control is.
 */
export const PAGE = 1220;
export const ADDRESS = "atelier.example";
export const NAME = "Zoë Nguyễn 王小明 محمد";

const STONE = "#ece8df";
const DEEP = "#2c3a33";
const LINE = "#cfc8b9";

export const BOXES = {
  logo: { x: 40, y: 22, w: 214, h: 46 },
  shop: { x: 708, y: 22, w: 108, h: 46 },
  workshops: { x: 826, y: 22, w: 104, h: 46 },
  prices: { x: 940, y: 22, w: 90, h: 46 },
  contact: { x: 1040, y: 22, w: 104, h: 46 },
  field: { x: 48, y: 532, w: 372, h: 64 },
} as const;
export type BoxName = keyof typeof BOXES;
export const TAB_ORDER: BoxName[] = ["logo", "shop", "workshops", "prices", "contact", "field"];

type Form = "vase" | "bowl" | "bottle" | "cup";
const FORMS: Record<Form, { d: string; w: number; h: number; mouth: [number, number, number] }> = {
  vase: {
    d: "M34 8C36 40 4 62 4 118c0 44 24 74 40 82h52c16-8 40-38 40-82 0-56-32-78-30-110Z",
    w: 140,
    h: 204,
    mouth: [70, 8, 36],
  },
  bottle: {
    d: "M34 6c2 52-30 66-30 120 0 44 12 66 22 74h46c10-8 22-30 22-74C94 72 62 58 64 6Z",
    w: 98,
    h: 204,
    mouth: [49, 6, 15],
  },
  bowl: {
    d: "M4 10c2 52 34 82 62 88v8h48v-8c28-6 60-36 62-88Z",
    w: 180,
    h: 110,
    mouth: [90, 10, 86],
  },
  cup: { d: "M6 8c0 46 4 78 18 92h56c14-14 18-46 18-92Z", w: 104, h: 104, mouth: [52, 8, 46] },
};

function Pot({
  form,
  tone,
  x,
  floor,
  scale = 1,
}: {
  form: Form;
  tone: [string, string, string];
  x: number;
  floor: number;
  scale?: number;
}) {
  const { d, w, h, mouth } = FORMS[form];
  const id = `pot-${form}-${tone[0].slice(1)}`;
  return (
    <g transform={`translate(${x} ${floor - h * scale}) scale(${scale})`}>
      <defs>
        <linearGradient id={id} x1="0" x2="1">
          <stop offset="0" stopColor={tone[1]} />
          <stop offset="0.34" stopColor={tone[0]} />
          <stop offset="1" stopColor={tone[2]} />
        </linearGradient>
      </defs>
      <ellipse cx={w / 2 + 14} cy={h - 3} rx={w * 0.52} ry={7} fill="#1a1712" opacity="0.2" />
      <path d={d} fill={`url(#${id})`} />
      <ellipse cx={mouth[0]} cy={mouth[1]} rx={mouth[2]} ry={mouth[2] * 0.13 + 2} fill={tone[2]} />
      <ellipse
        cx={mouth[0]}
        cy={mouth[1] + 1.5}
        rx={mouth[2] * 0.88}
        ry={mouth[2] * 0.09 + 1}
        fill="#17130e"
        opacity="0.55"
      />
    </g>
  );
}

const MOSS: [string, string, string] = ["#7d8f7b", "#5d6f5d", "#3b4a3e"];
const CHALK: [string, string, string] = ["#f6f2e8", "#dcd5c5", "#ada48f"];
const COAL: [string, string, string] = ["#5a554d", "#3b3731", "#211e1a"];

/** The still life. On the phone it keeps its desktop width: that is the fault being shown. */
export function StillLife({ width, height }: { width: number; height: number }) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 530 620"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#d9c7a8" />
          <stop offset="1" stopColor="#b79d78" />
        </linearGradient>
      </defs>
      <rect width="530" height="620" fill="url(#wall)" />
      <path d="M0 120 530 0v250L0 430Z" fill="#fff6df" opacity="0.2" />
      <rect y="486" width="530" height="134" fill="#8f7654" />
      <rect y="486" width="530" height="5" fill="#a98e69" />
      <Pot form="vase" tone={CHALK} x={70} floor={520} scale={1.72} />
      <Pot form="bottle" tone={MOSS} x={318} floor={514} scale={1.36} />
      <Pot form="bowl" tone={COAL} x={246} floor={556} scale={1.02} />
    </svg>
  );
}

const label: CSSProperties = { fontFamily: SANS, fontSize: 19, fontWeight: 600, color: DEEP };
const abs = (x: number, y: number, rest?: CSSProperties): CSSProperties => ({
  position: "absolute",
  left: x,
  top: y,
  ...rest,
});

function Header({ current }: { current?: BoxName }) {
  const item = (name: BoxName, text: string) => (
    <div
      key={name}
      style={abs(BOXES[name].x, BOXES[name].y, {
        width: BOXES[name].w,
        height: BOXES[name].h,
        display: "grid",
        placeItems: "center",
        ...label,
        textDecoration: current === name ? "underline" : undefined,
        textUnderlineOffset: 7,
        textDecorationThickness: 2,
      })}
    >
      {text}
    </div>
  );
  return (
    <>
      <div
        style={abs(BOXES.logo.x + 8, BOXES.logo.y, {
          height: BOXES.logo.h,
          display: "flex",
          alignItems: "center",
          fontFamily: DISPLAY,
          fontWeight: 620,
          fontStretch: "112%",
          fontSize: 24,
          color: DEEP,
          whiteSpace: "nowrap",
        })}
      >
        Atelier Exemple
      </div>
      {item("shop", "Boutique")}
      {item("workshops", "Ateliers")}
      {item("prices", "Tarifs")}
      {item("contact", "Contact")}
      <div style={abs(48, 90, { width: PAGE - 96, height: 1, background: LINE })} />
    </>
  );
}

const heading = (size: number): CSSProperties => ({
  fontFamily: DISPLAY,
  fontWeight: 560,
  fontStretch: "106%",
  fontSize: size,
  lineHeight: 1.04,
  letterSpacing: "-0.025em",
  color: DEEP,
  whiteSpace: "nowrap",
});
const prose: CSSProperties = {
  fontFamily: SANS,
  fontSize: 21,
  lineHeight: 1.5,
  color: "#55605a",
  whiteSpace: "nowrap",
};

/** Full height of the home page: the last scroll position is this minus the window. */
export const HOME_HEIGHT = 1960;

export function Home({
  focus,
  typed = "",
  caret = false,
}: {
  focus?: BoxName;
  typed?: string;
  caret?: boolean;
}) {
  const ring = focus ? BOXES[focus] : null;
  return (
    <div
      style={{
        position: "relative",
        width: PAGE,
        height: HOME_HEIGHT,
        background: STONE,
        overflow: "hidden",
      }}
    >
      <Header />
      <div style={abs(48, 170, heading(80))}>
        La terre,
        <br />
        tournée
        <br />à la main
      </div>
      <div style={abs(48, 444, prose)}>Réservez une place au tour.</div>
      <div style={abs(48, 498, label)}>Votre nom</div>
      <div
        style={abs(BOXES.field.x, BOXES.field.y, {
          width: BOXES.field.w,
          height: BOXES.field.h,
          boxSizing: "border-box",
          border: `1.5px solid ${DEEP}`,
          borderRadius: 4,
          background: "#fffdf8",
          display: "flex",
          alignItems: "center",
          paddingLeft: 20,
          fontFamily: NAMES,
          fontSize: 25,
          color: "#1c241f",
          whiteSpace: "pre",
        })}
      >
        <bdi>{typed}</bdi>
        {caret ? (
          <span style={{ width: 2, height: 32, marginLeft: 3, background: "#1c241f" }} />
        ) : null}
      </div>
      <div
        style={abs(432, BOXES.field.y, {
          width: 136,
          height: BOXES.field.h,
          borderRadius: 4,
          background: DEEP,
          display: "grid",
          placeItems: "center",
          ...label,
          color: STONE,
        })}
      >
        Réserver
      </div>
      <div style={abs(642, 124, { width: 530, height: 620 })}>
        <StillLife width={530} height={620} />
      </div>

      <div style={abs(48, 860, heading(46))}>Au four cette semaine</div>
      {(
        [
          ["Le bol noir", "bowl", COAL, "#d8cfbd", 1.5],
          ["La bouteille mousse", "bottle", MOSS, "#e0d8c8", 1.3],
          ["La tasse de craie", "cup", CHALK, "#b9a98c", 1.7],
        ] as const
      ).map(([name, form, tone, wall, scale], i) => (
        <div key={name} style={abs(48 + i * 382, 952)}>
          <svg width={360} height={380} aria-hidden="true">
            <rect width={360} height={380} fill={wall} />
            <rect y={310} width={360} height={70} fill="#1a1712" opacity={0.12} />
            <Pot
              form={form}
              tone={[...tone]}
              x={180 - (FORMS[form].w * scale) / 2}
              floor={336}
              scale={scale}
            />
          </svg>
          <div style={{ ...label, fontSize: 21, marginTop: 14 }}>{name}</div>
        </div>
      ))}

      <div style={abs(0, 1480, { width: PAGE, height: 480, background: DEEP })} />
      <div style={abs(48, 1556, { ...heading(64), color: STONE })}>
        Un tour, de la terre,
        <br />
        une matinée
      </div>
      <div style={abs(48, 1716, { ...prose, color: "#c3ccc2" })}>
        Les ateliers ont lieu en petit groupe.
      </div>
      <div style={abs(48, 1870, { ...label, color: "#c3ccc2", fontWeight: 500 })}>
        Atelier Exemple
      </div>
      <div style={abs(1000, 1870, { ...label, color: "#c3ccc2", fontWeight: 500 })}>
        Mentions légales
      </div>

      {ring ? (
        <div
          style={abs(ring.x - 5, ring.y - 5, {
            width: ring.w + 10,
            height: ring.h + 10,
            boxSizing: "border-box",
            border: "4px solid #1d4ed8",
            borderRadius: 8,
          })}
        />
      ) : null}
    </div>
  );
}

export function Prices() {
  const rows = [
    ["Cours d’essai", "Une première séance au tour"],
    ["Carnet", "Plusieurs séances, quand vous voulez"],
    ["Location du tour", "Pour travailler seul, à votre rythme"],
  ];
  return (
    <div
      style={{
        position: "relative",
        width: PAGE,
        height: 900,
        background: STONE,
        overflow: "hidden",
      }}
    >
      <Header current="prices" />
      <div style={abs(48, 158, heading(92))}>Tarifs</div>
      {rows.map(([name, text], i) => (
        <div
          key={name}
          style={abs(48, 318 + i * 138, {
            width: PAGE - 96,
            height: 138,
            boxSizing: "border-box",
            borderTop: `1px solid ${LINE}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          })}
        >
          <div>
            <div style={heading(34)}>{name}</div>
            <div style={{ ...prose, marginTop: 8 }}>{text}</div>
          </div>
          <div
            style={{
              ...label,
              height: 58,
              padding: "0 30px",
              display: "grid",
              placeItems: "center",
              border: `1.5px solid ${DEEP}`,
              borderRadius: 4,
            }}
          >
            Choisir
          </div>
        </div>
      ))}
    </div>
  );
}

/** Drawn at 390 wide. The picture keeps the width it has on a computer. */
export const PHONE = 390;
export const PHOTO = { x: 20, y: 254, w: 530, h: 336 } as const;

export function Phone({ height }: { height: number }) {
  return (
    <div
      style={{ position: "relative", width: PHONE, height, background: STONE, overflow: "hidden" }}
    >
      <div
        style={abs(20, 24, {
          fontFamily: DISPLAY,
          fontWeight: 620,
          fontStretch: "112%",
          fontSize: 20,
          color: DEEP,
        })}
      >
        Atelier Exemple
      </div>
      <svg width="26" height="18" style={abs(342, 28)} aria-hidden="true">
        <path d="M0 1.5h26M0 9h26M0 16.5h26" stroke={DEEP} strokeWidth="2.4" />
      </svg>
      <div style={abs(20, 92, heading(48))}>
        La terre,
        <br />
        tournée
        <br />à la main
      </div>
      <div style={abs(PHOTO.x, PHOTO.y, { width: PHOTO.w, height: PHOTO.h })}>
        <StillLife width={PHOTO.w} height={PHOTO.h} />
      </div>
      <div style={abs(20, 612, { ...label, fontSize: 17 })}>Votre nom</div>
      <div
        style={abs(20, 642, {
          width: 350,
          height: 54,
          boxSizing: "border-box",
          border: `1.5px solid ${DEEP}`,
          borderRadius: 4,
          background: "#fffdf8",
        })}
      />
      <div
        style={abs(20, 708, {
          width: 350,
          height: 54,
          borderRadius: 4,
          background: DEEP,
          display: "grid",
          placeItems: "center",
          ...label,
          color: STONE,
        })}
      >
        Réserver
      </div>
    </div>
  );
}
