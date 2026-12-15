import {
  ADDRESS,
  type BoxName,
  Home,
  PAGE,
  PHONE,
  PHOTO,
  Phone,
  Prices,
  StillLife,
} from "./DemoSite";
import { SANS } from "./fonts";
import { HOT, INK, mix, OUT } from "./theme";

/** One reading of the visit: everything the window needs to draw a frame. */
export interface VisitState {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  bar: number;
  /** 0: the address field. 1: the bar of a browser. The address never leaves the screen. */
  open?: number;
  /** 0: no page yet. 1: the page is there. */
  loaded: number;
  tag?: string;
  scroll: number;
  focus?: BoxName;
  typed: string;
  caret: boolean;
  page: "home" | "prices";
  /** Camera: how close, and on which point of the page. */
  zoom: number;
  aim: { x: number; y: number };
  /** 0: computer. 1: phone. */
  phone: number;
  /** How much of the overflowing picture is marked. */
  overflow: number;
  overflowLabel: number;
  /** Words and placing of the label; the film keeps the default. */
  note?: { lines: readonly string[]; size: number; above: boolean; color: string };
  pointer?: { x: number; y: number; press: number; opacity: number };
}

/** The address field, as it stands before the scan. */
export const FIELD = { x: 360, y: 474, w: 1200, h: 132, pad: 44, size: 52 };

export function Pointer({ size = 40, press = 0 }: { size?: number; press?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ scale: String(1 - press * 0.14), transformOrigin: "15% 10%", display: "block" }}
    >
      <path
        d="M4 2.2v17.2l4.5-4 2.9 6.6 3.1-1.4-2.9-6.4 6.2-.5Z"
        fill="#0b0b0b"
        stroke="#fff"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Tag({
  size,
  light = false,
  text = "Exemple",
}: {
  size: number;
  light?: boolean;
  text?: string;
}) {
  return (
    <span
      style={{
        fontFamily: SANS,
        fontWeight: 650,
        fontSize: size,
        lineHeight: 1,
        padding: `${size * 0.42}px ${size * 0.62}px`,
        borderRadius: size * 0.42,
        border: `1.5px solid ${light ? "#565b54" : "#0b0b0b"}`,
        color: "#0b0b0b",
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  );
}

export function VisitWindow({ state }: { state: VisitState }) {
  const s = state;
  const open = s.open ?? 1;
  /** A phone narrower than 340 px has no room for the address and the tag at full size. */
  const tight = s.phone === 1 && s.w < 340 ? 0.84 : 1;
  const body = s.h - s.bar;
  const desk = s.w / PAGE;
  const hand = s.w / PHONE;
  const deskShown = s.loaded * (1 - Math.min(1, Math.max(0, (s.phone - 0.35) / 0.3)));
  const handShown = Math.min(1, Math.max(0, (s.phone - 0.4) / 0.3));
  const zoom = `translate(${(1 - s.zoom) * s.aim.x * desk}px, ${(1 - s.zoom) * s.aim.y * desk}px) scale(${desk * s.zoom})`;
  const note = s.note ?? {
    lines: ["L’image", "dépasse", "de l’écran"],
    size: 34,
    above: false,
    color: HOT,
  };
  const spill = PHOTO.x + PHOTO.w - PHONE;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: s.x,
          top: s.y,
          width: s.w,
          height: s.h,
          borderRadius: s.radius,
          overflow: "hidden",
          background: "#fff",
        }}
      >
        <div
          style={{
            position: "absolute",
            left: 0,
            top: s.bar,
            width: s.w,
            height: body,
            overflow: "hidden",
            background: "#ece8df",
            opacity: s.loaded,
          }}
        >
          {deskShown > 0 ? (
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                opacity: deskShown,
                transformOrigin: "0 0",
                transform: zoom,
              }}
            >
              <div style={{ position: "absolute", left: 0, top: 0, translate: `0 ${-s.scroll}px` }}>
                {s.page === "home" ? (
                  <Home focus={s.focus} typed={s.typed} caret={s.caret} />
                ) : (
                  <Prices />
                )}
              </div>
            </div>
          ) : null}
          {handShown > 0 ? (
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                opacity: handShown,
                transformOrigin: "0 0",
                transform: `scale(${hand})`,
              }}
            >
              <Phone height={Math.max(760, body / hand + 2)} />
            </div>
          ) : null}
          {s.pointer && s.pointer.opacity > 0 ? (
            <div
              style={{
                position: "absolute",
                left: s.pointer.x * desk,
                top: s.pointer.y * desk,
                opacity: s.pointer.opacity,
              }}
            >
              <Pointer size={46} press={s.pointer.press} />
            </div>
          ) : null}
        </div>
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: s.w,
            height: s.bar,
            boxSizing: "border-box",
            background: "#fff",
            borderBottom: "1px solid #d7dad3",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            paddingRight: 18,
            opacity: s.loaded,
          }}
        >
          <Tag size={19 * tight} light text={s.tag} />
        </div>
        <div
          style={{
            position: "absolute",
            left: mix(FIELD.pad, 26, open),
            top: 0,
            height: mix(FIELD.h, s.bar, open),
            display: "flex",
            alignItems: "center",
            fontFamily: SANS,
            fontWeight: 540,
            fontSize: FIELD.size,
            color: "#0b0b0b",
            transformOrigin: "0 50%",
            scale: String(mix(1, (24 * tight) / FIELD.size, open)),
          }}
        >
          {ADDRESS}
        </div>
      </div>

      {s.overflow > 0 ? (
        <>
          <div
            style={{
              position: "absolute",
              left: s.x + s.w,
              top: s.y + s.bar + PHOTO.y * hand,
              width: spill * hand,
              height: PHOTO.h * hand,
              overflow: "hidden",
              background: INK,
              clipPath: `inset(0 ${(1 - s.overflow) * 100}% 0 0)`,
            }}
          >
            <div
              style={{
                position: "absolute",
                right: 0,
                top: 0,
                transformOrigin: "100% 0",
                transform: `scale(${hand})`,
                opacity: 0.42,
              }}
            >
              <StillLife width={PHOTO.w} height={PHOTO.h} />
            </div>
            <svg
              width={spill * hand}
              height={PHOTO.h * hand}
              style={{ position: "absolute", left: 0, top: 0 }}
              aria-hidden="true"
            >
              <path
                d={`M0 2H${spill * hand - 2}V${PHOTO.h * hand - 2}H0`}
                fill="none"
                stroke={note.color}
                strokeWidth="4"
                strokeDasharray="16 12"
              />
            </svg>
          </div>
          <div
            style={{
              position: "absolute",
              left: s.x + s.w + (note.above ? 14 : spill * hand + 28),
              top:
                s.y +
                s.bar +
                PHOTO.y * hand -
                (note.above ? note.lines.length * note.size * 1.12 + 16 : 4),
              opacity: s.overflowLabel,
              translate: `${mix(-14, 0, OUT(s.overflowLabel))}px 0`,
              fontFamily: SANS,
              fontWeight: 600,
              fontSize: note.size,
              lineHeight: note.above ? 1.12 : 1.2,
              color: note.color,
            }}
          >
            {note.lines.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
