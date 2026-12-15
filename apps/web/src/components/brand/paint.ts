/**
 * The paint: outlines, bristle marks and the hand-cut edge.
 *
 * The home page draws its object with it, and the workspace draws the five checks with it,
 * so both are made of the same material. See docs/design/DA.md.
 */
export const POINTS = 180;
export type Point = [number, number];
export type ShapeName = "disc" | "arch" | "quarter" | "triangle" | "bar" | "diamond";
export type Pigment = "red" | "paper" | "ink";

/** The shape that stands for each check, everywhere. */
export const MODULE_SHAPE = {
  world: "disc",
  flow: "arch",
  exit: "quarter",
  fail: "triangle",
  clean: "bar",
  offense: "diamond",
} as const satisfies Record<string, ShapeName>;

/** One hue per pigment, from its shadow to its light: never a gradient between two hues. */
const PIGMENTS: Record<Pigment, { ground: string; tones: string[] }> = {
  red: { ground: "#b3120f", tones: ["#8f0e09", "#a3100c", "#c01813", "#c81e17", "#7d0b07"] },
  paper: { ground: "#dfe2db", tones: ["#c3c8be", "#d1d5cc", "#eceee9", "#f5f6f3", "#b4baaf"] },
  ink: { ground: "#2a2d29", tones: ["#1d201d", "#232622", "#343832", "#3b403a", "#171917"] },
};

/** Walk an outline and place POINTS points at equal distances along it. */
function resample(outline: Point[]): Point[] {
  const closed = [...outline, outline[0] as Point];
  const lengths = [0];
  for (let i = 1; i < closed.length; i += 1) {
    const [ax, ay] = closed[i - 1] as Point;
    const [bx, by] = closed[i] as Point;
    lengths.push((lengths[i - 1] as number) + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths.at(-1) as number;
  const points: Point[] = [];
  let segment = 1;
  for (let i = 0; i < POINTS; i += 1) {
    const at = (i / POINTS) * total;
    while ((lengths[segment] as number) < at) segment += 1;
    const from = lengths[segment - 1] as number;
    const ratio = (at - from) / ((lengths[segment] as number) - from || 1);
    const [ax, ay] = closed[segment - 1] as Point;
    const [bx, by] = closed[segment] as Point;
    points.push([ax + (bx - ax) * ratio, ay + (by - ay) * ratio]);
  }
  return points;
}

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps = 60): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });

/** Every outline starts at the top and runs clockwise, so a morph never turns inside out. */
export const SHAPES: Record<ShapeName, Point[]> = {
  disc: resample(arc(0, 0, 1, -Math.PI / 2, Math.PI * 1.5, 180)),
  arch: resample([
    ...arc(0, 0, 0.92, -Math.PI / 2, 0, 30),
    [0.92, 1],
    [0.36, 1],
    ...arc(0, 0, 0.36, 0, -Math.PI, 40),
    [-0.36, 1],
    [-0.92, 1],
    ...arc(0, 0, 0.92, Math.PI, Math.PI * 1.5, 30),
  ]),
  quarter: resample([...arc(-0.85, 0.85, 1.7, -Math.PI / 2, 0, 60), [-0.85, 0.85]]),
  triangle: resample([
    [0, -0.95],
    [1.05, 0.85],
    [-1.05, 0.85],
  ]),
  diamond: resample([
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]),
  bar: resample([
    [0, -0.32],
    [1.2, -0.32],
    [1.2, 0.32],
    [-1.2, 0.32],
    [-1.2, -0.32],
  ]),
};

/** A small seeded generator: the paint is the same on every visit and in every capture. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** The bristle marks, painted once. White text must stay readable on the lightest of them. */
export function paintTexture(size: number, pigment: Pigment = "red"): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const next = random(7);
  const { ground, tones } = PIGMENTS[pigment];
  context.fillStyle = ground;
  context.fillRect(0, 0, size, size);
  context.lineCap = "round";
  for (let i = 0; i < 620; i += 1) {
    const y = next() * size;
    const x = next() * size * 1.1 - size * 0.1;
    const length = size * (0.15 + next() * 0.7);
    const sag = (next() - 0.5) * size * 0.05;
    context.globalAlpha = 0.08 + next() * 0.3;
    context.strokeStyle = tones[Math.floor(next() * tones.length)] as string;
    context.lineWidth = 0.6 + next() ** 3 * 12;
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(x + length / 2, y + sag, x + length, y + sag * 0.4);
    context.stroke();
  }
  return canvas;
}

const STROKES = 9;

/**
 * The area a brush has covered once `share` of the gesture is done: parallel strokes, one
 * after the other, back and forth. Use it as a clip, in the frame the bristles are drawn in.
 */
export function strokesPath(context: CanvasRenderingContext2D, reach: number, share: number): void {
  context.beginPath();
  const step = (reach * 2) / STROKES;
  for (let i = 0; i < STROKES; i += 1) {
    // Each stroke lasts 40 % of the gesture and starts before the last one ends.
    const own = Math.min(1, Math.max(0, (share - (i / (STROKES - 1)) * 0.6) / 0.4));
    if (own === 0) continue;
    const length = reach * 2 * (1 - (1 - own) ** 2);
    const slant = own === 1 ? 0 : step * 0.45;
    const top = -reach + i * step - 1;
    const bottom = top + step + 2;
    const side = i % 2 === 0 ? 1 : -1;
    context.moveTo(-reach * side, top);
    context.lineTo((-reach + length + slant) * side, top);
    context.lineTo((-reach + length - slant) * side, bottom);
    context.lineTo(-reach * side, bottom);
    context.closePath();
  }
}

/** A hand-cut edge: slow irregularities, with none of the teeth of raw noise. */
export const EDGE = (() => {
  const next = random(23);
  let values = Array.from({ length: POINTS }, () => next() - 0.5);
  for (let pass = 0; pass < 4; pass += 1) {
    const previous = values;
    values = previous.map(
      (value, i) =>
        (value * 2 +
          (previous[(i + 1) % POINTS] as number) +
          (previous[(i + POINTS - 1) % POINTS] as number)) /
        4
    );
  }
  return values;
})();
