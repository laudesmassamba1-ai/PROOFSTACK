/**
 * PROOFCORE identity: a symbol and a drawn word. No letter stands for the brand.
 *
 * ## The symbol: the target under test
 *
 * The round mark engineers stick on a crash-test car, cut in four. Three quarters are the
 * target; the fourth is a pointer, aimed at the core. A browser that goes and uses the
 * software, right where it can break: that is the product.
 *
 * Its parts also tell the state of a test. While one runs, the quarters come in one by one,
 * then the pointer. When something failed, the pointer turns red: it shows where.
 *
 * ## The word: nine letters made of the module shapes
 *
 * Disc, arch, quarter, triangle, bar: the product draws its five modules with five flat
 * shapes, and these letters are cut out of the same ones, with one stem and one gap. The O of
 * CORE is the symbol, so the word and the icon are one object.
 *
 * ## Why the path data lives here
 *
 * The same numbers feed the React components, the static SVGs, the film and the PNG icons
 * (through `packaging/assets.mjs`). A logo that drifts between the header and the tab is not
 * an identity, it is a set of drawings.
 */

/** The symbol is drawn on a 256-unit square, with a margin of 16. */
export const LOGO_VIEWBOX = 256;

/** Centre of the target, its radius, and the gap between its parts: one pixel of sixteen. */
const CENTRE = 120;
const RADIUS = 104;
const GAP = 16;

type Point = readonly [number, number];
type Polygon = readonly Point[];

/** The three quarters, in the order a test fills them. Each is `[toward x, toward y]`. */
const QUARTERS = [
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;
/** The pointer: tip on the core, symmetrical about the diagonal. */
const POINTER: Polygon = [
  [128, 128],
  [166, 240],
  [184, 184],
  [240, 166],
];

const FLAT = GAP / 2;
const EDGE = Math.sqrt(RADIUS ** 2 - FLAT ** 2);

export const LOGO_QUARTERS: readonly string[] = QUARTERS.map(([dx, dy]) => {
  const x = CENTRE + dx * FLAT;
  const y = CENTRE + dy * FLAT;
  const sweep = dx * dy > 0 ? 0 : 1;
  return `M${x} ${y}V${n(CENTRE + dy * EDGE)}A${RADIUS} ${RADIUS} 0 0 ${sweep} ${n(CENTRE + dx * EDGE)} ${y}Z`;
});
export const LOGO_POINTER = path(POINTER);
/** The whole symbol in one path. */
export const LOGO_PATH = LOGO_QUARTERS.join("") + LOGO_POINTER;

/* ------------------------------------------------------------------ the word */

/** Height of the capitals, in word units. */
export const WORD_HEIGHT = 100;
const STEM = "h24v100h-24z";

/** One letter: its outline, drawn from x = 0, and its width. */
const LETTERS = {
  P: { d: `M0 0${STEM}M28 0h8a32 32 0 0 1 0 64h-8z`, w: 68 },
  R: { d: `M0 0${STEM}M28 0h8a32 32 0 0 1 0 64h-8zM28 68a42 32 0 0 1 42 32h-42z`, w: 70 },
  O: { d: "M50 0a50 50 0 0 1 0 100a50 50 0 0 1 0 -100z", w: 100 },
  F: { d: `M0 0${STEM}M28 0h36v24h-36zM28 38h28v24h-28z`, w: 64 },
  C: {
    d: "M50 0a50 50 0 0 0 0 100zM54 .16a50 50 0 0 1 37.5 22.1L54 40zM54 99.84a50 50 0 0 0 37.5 -22.1L54 60z",
    w: 91,
  },
  E: { d: `M0 0${STEM}M28 0h36v24h-36zM28 38h30v24h-30zM28 76h36v24h-36z`, w: 64 },
} as const;

const SPACE = 9;

export interface WordLetter {
  key: string;
  /** Where the letter starts. */
  x: number;
  /** Its outline, or null for the O of CORE: the symbol stands there. */
  d: string | null;
}

/** The symbol's scale and place when it is the O of CORE: the target is as tall as a capital. */
export const WORD_SYMBOL = { scale: 100 / (RADIUS * 2), offset: -(CENTRE - RADIUS) };

export const LOGO_WORD: { letters: readonly WordLetter[]; width: number } = (() => {
  let x = 0;
  const letters = [..."PROOFCORE"].map((char, index) => {
    const symbol = index === 6;
    const letter = { key: `${char}${index}`, x, d: symbol ? null : LETTERS[char as "P"].d };
    // The pointer leaves the target: the next letter makes room for it.
    x += (symbol ? 108 : LETTERS[char as "P"].w) + SPACE;
    return letter;
  });
  return { letters, width: x - SPACE };
})();

/** The word as SVG markup, for the files and the film. The pointer goes a little lower. */
export const WORD_VIEWBOX = `0 0 ${LOGO_WORD.width} 108`;
export function wordMarkup(): string {
  return LOGO_WORD.letters
    .map(({ x, d }) =>
      d
        ? `<path transform="translate(${x})" d="${d}"/>`
        : `<path transform="translate(${x}) scale(${n4(WORD_SYMBOL.scale)}) translate(${WORD_SYMBOL.offset} ${WORD_SYMBOL.offset})" d="${LOGO_PATH}"/>`
    )
    .join("");
}

function path(polygon: Polygon): string {
  return `M${polygon.map(([x, y]) => `${x} ${y}`).join("L")}Z`;
}

/** The two tones the mark is ever drawn in. Both are charter tokens, not new colours. */
export const LOGO_COLORS = {
  /** `--da-encre`: the ink the product prints in. */
  ink: "#0b0b0b",
  /** `--da-fond`: the paper the product prints on. */
  paper: "#eef0ec",
} as const;

/** The surface the mark is drawn on when a caller does not say. */
export const LOGO_DEFAULT_BACKGROUND: string = LOGO_COLORS.ink;

export type LogoVariant = "default" | "onLight" | "mono";

/** A rounded plate behind the mark: the app-icon silhouette. */
export interface LogoPlate {
  /** Plate tone. Defaults to ink. */
  background?: string;
  /** Corner radius as a fraction of the side. iOS rounds at about 22 %. */
  radius?: number;
  /** How much of the plate the mark covers. */
  span?: number;
}

export interface MarkOptions {
  variant?: LogoVariant;
  /** Width and height attributes. */
  size?: number;
  plate?: LogoPlate | null;
  title?: string | null;
}

/** The tone for one variant. */
export function logoTone(
  variant: LogoVariant = "default",
  background: string = LOGO_DEFAULT_BACKGROUND
): string {
  if (variant === "mono") return "currentColor";
  if (variant === "onLight") return LOGO_COLORS.ink;
  return background === LOGO_DEFAULT_BACKGROUND ? LOGO_COLORS.paper : LOGO_COLORS.ink;
}

/**
 * The mark as a standalone SVG string.
 *
 * Used to write every file in `public/`, so those can never disagree with the component.
 */
export function logoSvg({
  variant = "default",
  size = 200,
  plate = null,
  title = "PROOFCORE",
}: MarkOptions = {}): string {
  const tone = logoTone(variant, plate?.background);
  const label = title ? `<title>${title}</title>` : "";
  const scale = plate?.span ?? 0.75;
  const offset = n((LOGO_VIEWBOX * (1 - scale)) / 2);
  const plateEl = plate
    ? `<rect width="${LOGO_VIEWBOX}" height="${LOGO_VIEWBOX}" rx="${n(LOGO_VIEWBOX * (plate.radius ?? 0.22))}" fill="${plate.background ?? LOGO_COLORS.ink}"/>`
    : "";
  const mark = `<path d="${LOGO_PATH}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}" width="${size}" height="${size}" fill="${tone}">`,
    label,
    plateEl,
    plate ? `<g transform="translate(${offset} ${offset}) scale(${scale})">${mark}</g>` : mark,
    "</svg>",
  ].join("");
}

/**
 * Signed distance from a point to the mark, in view-box units: negative inside.
 *
 * The PNG rasteriser reads its anti-aliasing from this, which needs no font, no canvas and
 * no image library, and gives the same bytes on every machine.
 */
export function logoDistance(x: number, y: number): number {
  const quarters = QUARTERS.map(([dx, dy]) =>
    Math.max(
      Math.hypot(x - CENTRE, y - CENTRE) - RADIUS,
      FLAT - dx * (x - CENTRE),
      FLAT - dy * (y - CENTRE)
    )
  );
  return Math.min(...quarters, toPolygon(x, y, POINTER));
}

function toPolygon(x: number, y: number, polygon: Polygon): number {
  let nearest = Number.POSITIVE_INFINITY;
  let inside = false;
  let [ax, ay] = polygon[polygon.length - 1] as Point;
  for (const [bx, by] of polygon) {
    const ex = bx - ax;
    const ey = by - ay;
    const along = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    nearest = Math.min(nearest, Math.hypot(x - ax - along * ex, y - ay - along * ey));
    if (ay > y !== by > y && x < (ex * (y - ay)) / ey + ax) inside = !inside;
    ax = bx;
    ay = by;
  }
  return inside ? -nearest : nearest;
}

/** Two decimals is more precision than any of these numbers need. */
function n(value: number): number {
  return Math.round(value * 100) / 100;
}
function n4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
