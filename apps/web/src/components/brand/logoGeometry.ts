/**
 * PROOFCORE identity — the knot.
 *
 * ## What this mark is
 *
 * One arm, drawn four times at exact quarter turns. The arm is a hairpin: it leaves the
 * centre, sweeps outward while curving clockwise, turns at the rim, and comes back
 * shorter than it went. Four of them interlock without ever touching, which is the whole
 * idea — four passes that hold together because each one is anchored in the same centre.
 *
 * The arm is asymmetric on purpose. A rotationally symmetric pinwheel (four equal hooks)
 * reads as a generic ornament; a hairpin whose outbound leg is longer than its return
 * reads as movement, and the eye can tell which way the thing is turning. That is what
 * stops it looking like a flower at 16 px.
 *
 * ## Where it comes from
 *
 * `logo.zip` shipped the identity as a 96 px raster (`public/favicon.png`) and nothing
 * else — no outline, no grid, no export. That PNG is the reference this file reproduces:
 * the arm centreline was traced from its skeleton, converted to polar coordinates around
 * the mark's centre, and refitted as a cubic chain. The result is resolution-independent,
 * so the tab icon, the PWA icon, the desktop icon and the header are the same drawing
 * instead of four re-traced copies. The raster is deliberately *not* the source any more:
 * a 96 px file cannot be a 1024 px app icon without turning into a blur.
 *
 * ## Why the path data lives here
 *
 * The same strings feed the React component, the canvas sampler, the static SVGs and the
 * PNG icons (through `packaging/assets.mjs`). A logo that drifts between the header and
 * the tab is not an identity, it is a set of drawings. One source, every surface, and
 * `logoGeometry.test.ts` regenerates the shipped files to prove they still match.
 *
 * ## The three variants
 *
 * - `default` — on ink: the mark in paper. This is the app shell, the tab bar, the plate.
 * - `onLight` — on paper: the same strokes in ink. No plate, no second colour.
 * - `mono` — `currentColor`, for stamps, watermarks and anything that cannot carry a tone.
 *
 * There is no fourth colour. The charte allows one signal red and it is spent on failure,
 * never on décor, so the mark is two tones of the page it sits on.
 */

/**
 * The mark is drawn on a 100-unit square, and `100 / 2 = 50` is its centre for every
 * rotation. That is not cosmetic: `LOGO_TURNS` rotates about exactly `(50, 50)`, so the
 * geometry cannot drift off-centre by a rounding error.
 */
export const LOGO_VIEWBOX = 100;

/** The centre of rotation, in view-box units. */
export const LOGO_CENTER = LOGO_VIEWBOX / 2;

/**
 * One arm: hairpin, centre-out, clockwise, longer on the way out than on the way back.
 *
 * The tail sits at 10.4 units from the centre (inside the gap the other three arms leave),
 * the bend reaches 33.4 at the rim, and the tip returns to 21.4 — so the three rings the
 * mark is read as (core gap, body, rim) are all present at once. Rounded caps close the
 * ends; the shape never relies on a fill rule, because it is a stroke.
 */
export const LOGO_ARM =
  "M 40.65 45.44 C 40.23 44.91 38.89 43.95 38.09 42.27 " +
  "C 37.29 40.58 36.04 38 35.83 35.33 " +
  "C 35.62 32.65 35.73 28.91 36.81 26.21 " +
  "C 37.89 23.51 40.11 20.75 42.31 19.14 " +
  "C 44.5 17.54 47.74 16.46 50 16.6 " +
  "C 52.26 16.74 54.61 18.41 55.84 19.96 " +
  "C 57.07 21.51 57.12 24.25 57.37 25.9 " +
  "C 57.61 27.56 57.33 29.23 57.32 29.89";

/**
 * The four quarter turns, in the order the animation draws them.
 *
 * Clockwise from the top: the arm that leaves the centre upward is drawn first, and each
 * following one trails by a few frames, so the mark assembles in the direction it turns.
 */
export const LOGO_TURNS = [0, 90, 180, 270] as const;

/**
 * Stroke weights, in view-box units.
 *
 * `small` exists because a 8.6-unit stroke on a 16 px icon is 1.4 px: the gaps between
 * arms fall below one pixel and the mark turns into a blob. Below 30 px the component
 * switches to the heavy weight automatically — the same drawing, dialled for the size it
 * is actually seen at. This is the one respect in which the mark is not identical at every
 * size, and it is the difference between a favicon that reads and one that smudges.
 */
export const LOGO_WEIGHTS = {
  regular: 8.6,
  small: 11.4,
} as const;

export type LogoWeight = keyof typeof LOGO_WEIGHTS;

/** Below this width, the mark is drawn with `small`. */
export const LOGO_SMALL_SIZE = 30;

/** The two tones the mark is ever drawn in. Both are charte tokens, not new colours. */
export const LOGO_COLORS = {
  /** `--da-encre`: the ink the product prints in. */
  ink: "#0b0b0b",
  /** `--da-fond`: the paper the product prints on. */
  paper: "#eef0ec",
} as const;

/** The surface the mark is drawn on when a caller does not say. */
export const LOGO_DEFAULT_BACKGROUND: string = LOGO_COLORS.ink;

export type LogoVariant = "default" | "onLight" | "mono";

/** A rounded plate behind the mark — the app-icon silhouette. */
export interface LogoPlate {
  /** Plate tone. Defaults to ink. */
  background?: string;
  /** Corner radius as a fraction of the side. iOS rounds at ~22 %, so 0.22 matches. */
  radius?: number;
  /** Inset as a fraction of the side, for maskable icons and their safe zone. */
  padding?: number;
}

export interface MarkOptions {
  variant?: LogoVariant;
  /** Stroke width in view-box units. Defaults to the optical weight for `size`. */
  weight?: LogoWeight | number;
  /** The size the mark will be rendered at, used to pick the weight. */
  size?: number;
  /** A plate behind the mark, as the icons have. */
  plate?: LogoPlate | null;
  title?: string | null;
}

/** The stroke tone for one variant. */
export function logoStroke(
  variant: LogoVariant = "default",
  background: string = LOGO_DEFAULT_BACKGROUND
): string {
  if (variant === "mono") return "currentColor";
  // On ink the mark is paper; on paper it is ink; on anything else the caller's surface
  // decides, which is why `background` is honoured rather than guessed from the variant.
  if (variant === "onLight") return LOGO_COLORS.ink;
  return background === LOGO_DEFAULT_BACKGROUND ? LOGO_COLORS.paper : LOGO_COLORS.ink;
}

/** The optical weight for a rendered size. */
export function logoWeightFor(size: number | undefined): LogoWeight {
  if (size === undefined) return "regular";
  return size < LOGO_SMALL_SIZE ? "small" : "regular";
}

/** Resolve `weight` (a token, a number, or nothing) into a stroke width. */
export function logoStrokeWidth(weight: LogoWeight | number | undefined, size?: number): number {
  if (typeof weight === "number") return weight;
  if (weight) return LOGO_WEIGHTS[weight];
  return LOGO_WEIGHTS[logoWeightFor(size)];
}

/** Where a plate sits on the view box, given its inset. A square, so one offset serves both axes. */
function plateRect(padding: number): { offset: number; side: number } {
  const inset = LOGO_VIEWBOX * Math.max(0, Math.min(0.24, padding));
  return { offset: inset / 2, side: LOGO_VIEWBOX - inset };
}

/**
 * The mark as a standalone SVG string.
 *
 * Used to write every file in `public/` — the favicon, the brand sheet, the PWA icons and
 * the Open Graph card — so those can never disagree with the component. `size` only sets
 * the width and height attributes; the view box stays 100, so the drawing scales without
 * being redrawn.
 */
export function logoSvg({
  variant = "default",
  weight,
  size = 200,
  plate = null,
  title = "PROOFCORE",
}: MarkOptions = {}): string {
  const stroke = logoStroke(variant);
  const strokeWidth = logoStrokeWidth(weight, size);
  const label = title ? `<title>${title}</title>` : "";
  const rect = plate ? plateRect(plate.padding ?? 0) : null;
  const plateEl = plate
    ? `<rect x="${round(rect?.offset ?? 0)}" y="${round(rect?.offset ?? 0)}" width="${round(rect?.side ?? LOGO_VIEWBOX)}" height="${round(rect?.side ?? LOGO_VIEWBOX)}" rx="${round(LOGO_VIEWBOX * (plate.radius ?? 0.22))}" fill="${plate.background ?? LOGO_COLORS.ink}"/>`
    : "";
  const arms = LOGO_TURNS.map(
    (turn) =>
      `<path d="${LOGO_ARM}"${turn === 0 ? "" : ` transform="rotate(${turn} ${LOGO_CENTER} ${LOGO_CENTER})"`}/>`
  ).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_VIEWBOX} ${LOGO_VIEWBOX}" width="${size}" height="${size}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round">`,
    label,
    plateEl,
    arms,
    "</svg>",
  ].join("");
}

/** Two decimals is more precision than any of these numbers need. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The arm's centreline, sampled into points.
 *
 * The component does not need this — it draws the path. The PNG rasteriser does: it fills
 * the stroke as a chain of capsules, which is cheap, exact, and needs no font, no canvas
 * and no image library. `perSegment` samples each cubic evenly; 32 is far past the point
 * where a capsule chain stops being visible.
 */
export function logoArmPoints(perSegment = 32): Array<[number, number]> {
  const [, startX, startY] = /M\s*([-\d.]+)\s+([-\d.]+)/.exec(LOGO_ARM) ?? [];
  const segments = LOGO_ARM.match(/C[^C]+/g) ?? [];
  const points: Array<[number, number]> = [];
  if (startX === undefined || startY === undefined) return points;
  let cursor: [number, number] = [Number(startX), Number(startY)];
  points.push(cursor);
  for (const segment of segments) {
    const numbers = segment
      .replace(/C\s*/, "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [c1x, c1y, c2x, c2y, x, y] = numbers;
    if (x === undefined || y === undefined) continue;
    const from = cursor;
    for (let index = 1; index <= perSegment; index += 1) {
      const t = index / perSegment;
      points.push([
        cubic(from[0], c1x as number, c2x as number, x, t),
        cubic(from[1], c1y as number, c2y as number, y, t),
      ]);
    }
    cursor = [x, y];
  }
  return points;
}

/** The four arms, sampled: one arm rotated to each quarter turn. */
export function logoArms(
  perSegment = 32
): Array<{ turn: number; points: Array<[number, number]> }> {
  const arm = logoArmPoints(perSegment);
  return LOGO_TURNS.map((turn) => {
    const angle = (turn * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      turn,
      points: arm.map(([x, y]): [number, number] => {
        const dx = x - LOGO_CENTER;
        const dy = y - LOGO_CENTER;
        return [LOGO_CENTER + dx * cos - dy * sin, LOGO_CENTER + dx * sin + dy * cos];
      }),
    };
  });
}

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}
