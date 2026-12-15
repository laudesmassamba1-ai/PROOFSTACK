import { useLayoutEffect, useRef } from "react";
import { HOT } from "./theme";

/**
 * The painted matter of the home page (apps/web/src/components/landing/PaintStage.tsx): same
 * outlines, same pigment, same hand-cut edge. One thing is added for the film: the pigment is
 * laid down by strokes, so a shape can be seen being filled.
 */
export type ShapeName = "disc" | "arch" | "quarter" | "triangle" | "bar";
type Point = [number, number];
const POINTS = 180;
const TEXTURE = 1600;

function resample(outline: Point[]): Point[] {
  const closed = [...outline, outline[0] as Point];
  const lengths = [0];
  for (let i = 1; i < closed.length; i += 1) {
    lengths.push(
      lengths[i - 1] + Math.hypot(closed[i][0] - closed[i - 1][0], closed[i][1] - closed[i - 1][1])
    );
  }
  const total = lengths[lengths.length - 1];
  const points: Point[] = [];
  let segment = 1;
  for (let i = 0; i < POINTS; i += 1) {
    const at = (i / POINTS) * total;
    while (lengths[segment] < at) segment += 1;
    const ratio = (at - lengths[segment - 1]) / (lengths[segment] - lengths[segment - 1] || 1);
    const [ax, ay] = closed[segment - 1];
    const [bx, by] = closed[segment];
    points.push([ax + (bx - ax) * ratio, ay + (by - ay) * ratio]);
  }
  return points;
}

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps = 60): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });

const SHAPES: Record<ShapeName, Point[]> = {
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
  bar: resample([
    [0, -0.32],
    [1.2, -0.32],
    [1.2, 0.32],
    [-1.2, 0.32],
    [-1.2, -0.32],
  ]),
};

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const board = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d") as CanvasRenderingContext2D] as const;
};

let pigment: HTMLCanvasElement | null = null;
function texture(): HTMLCanvasElement {
  if (pigment) return pigment;
  const [canvas, context] = board(TEXTURE, TEXTURE);
  const next = random(7);
  context.fillStyle = "#b3120f";
  context.fillRect(0, 0, TEXTURE, TEXTURE);
  const tones = ["#8f0e09", "#a3100c", "#c01813", "#c81e17", "#7d0b07"];
  context.lineCap = "round";
  for (let i = 0; i < 620; i += 1) {
    const y = next() * TEXTURE;
    const x = next() * TEXTURE * 1.1 - TEXTURE * 0.1;
    const length = TEXTURE * (0.15 + next() * 0.7);
    const sag = (next() - 0.5) * TEXTURE * 0.05;
    context.globalAlpha = 0.08 + next() * 0.3;
    context.strokeStyle = tones[Math.floor(next() * tones.length)];
    context.lineWidth = (0.6 + next() ** 3 * 12) * (TEXTURE / 900);
    context.beginPath();
    context.moveTo(x, y);
    context.quadraticCurveTo(x + length / 2, y + sag, x + length, y + sag * 0.4);
    context.stroke();
  }
  pigment = canvas;
  return canvas;
}

const EDGE = (() => {
  const next = random(23);
  let values = Array.from({ length: POINTS }, () => next() - 0.5);
  for (let pass = 0; pass < 4; pass += 1) {
    const previous = values;
    values = previous.map(
      (value, i) =>
        (value * 2 + previous[(i + 1) % POINTS] + previous[(i + POINTS - 1) % POINTS]) / 4
    );
  }
  return values;
})();

const BANDS = 4;
const HAIRS = 34;
/** How late each hair of the brush runs behind the fastest one. */
const LAG = (() => {
  const next = random(91);
  const raw = Array.from({ length: BANDS * HAIRS }, () => next());
  return raw.map((value, i) => value * 0.55 + (raw[i + 1] ?? value) * 0.45);
})();

/** What the brush has covered so far: overlapping strokes, out and back, with loose hairs. */
function strokes(context: CanvasRenderingContext2D, radius: number, done: number) {
  const reach = radius * 1.45;
  const tall = (reach * 2) / BANDS;
  context.lineCap = "round";
  context.strokeStyle = "#000";
  for (let band = 0; band < BANDS; band += 1) {
    const share = Math.min(1, Math.max(0, (done - band * 0.2) / 0.4));
    if (share === 0) continue;
    const way = band % 2 === 0 ? 1 : -1;
    for (let hair = 0; hair < HAIRS; hair += 1) {
      const run = Math.min(1, share * 1.3 - LAG[band * HAIRS + hair] * 0.3);
      if (run <= 0) continue;
      const y = -reach + band * tall + ((hair + 0.5) / HAIRS) * tall * 1.12;
      const bow = Math.sin(hair * 1.7 + band) * radius * 0.012;
      context.lineWidth = (tall / HAIRS) * (1.35 + LAG[(band * HAIRS + hair * 7) % LAG.length]);
      context.beginPath();
      context.moveTo(-reach * way, y);
      context.quadraticCurveTo(
        (-reach + reach * run) * way,
        y + bow,
        (-reach + reach * 2 * run) * way,
        y + bow * 0.4
      );
      context.stroke();
    }
  }
}

export interface PaintProps {
  shape: ShapeName;
  /** The shape it is turning into, and how far it has got. */
  to?: ShapeName;
  morph?: number;
  width: number;
  height: number;
  /** Centre and radius, in pixels of this layer. */
  x: number;
  y: number;
  radius: number;
  turn?: number;
  /** 0: bare. 1: fully painted. */
  paint: number;
  /** 0: no outline. 1: the whole dashed outline, which means nobody has checked. */
  outline?: number;
  line?: number;
}

export function Paint(props: PaintProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const {
    shape,
    to = shape,
    morph = 0,
    width,
    height,
    x,
    y,
    radius,
    turn = 0,
    paint,
    outline = 0,
    line = 3,
  } = props;

  useLayoutEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) return;
    // Both outlines start at the top and run clockwise: the paint flows, it never folds.
    const points = SHAPES[shape].map(([px, py], i): Point => {
      const [qx, qy] = SHAPES[to][i];
      return [px + (qx - px) * morph, py + (qy - py) * morph];
    });
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const trace = (target: CanvasRenderingContext2D, wobble: number, share = 1) => {
      target.beginPath();
      const last = Math.round(POINTS * share);
      for (let i = 0; i <= last; i += 1) {
        const [px, py] = points[i % POINTS];
        const grow = 1 + EDGE[i % POINTS] * wobble;
        const tx = x + (px * cos - py * sin) * grow * radius;
        const ty = y + (px * sin + py * cos) * grow * radius;
        if (i === 0) target.moveTo(tx, ty);
        else target.lineTo(tx, ty);
      }
    };
    context.clearRect(0, 0, width, height);
    if (outline > 0 && paint < 1) {
      context.save();
      context.strokeStyle = HOT;
      context.lineWidth = line;
      context.setLineDash([line * 5, line * 4.5]);
      trace(context, 0, outline);
      context.stroke();
      context.restore();
    }
    if (paint <= 0) return;
    const [layer, under] = board(width, height);
    const size = radius * 3.2;
    for (const [wobble, alpha] of [
      [0.1, 0.4],
      [0.045, 1],
    ] as const) {
      under.save();
      under.globalAlpha = alpha;
      trace(under, wobble);
      under.clip();
      under.translate(x, y);
      under.rotate(turn - 0.35);
      under.drawImage(texture(), -size / 2, -size / 2, size, size);
      under.restore();
    }
    if (paint < 1) {
      const [mask, brush] = board(width, height);
      brush.translate(x, y);
      brush.rotate(-0.35);
      strokes(brush, radius, paint);
      under.globalCompositeOperation = "destination-in";
      under.drawImage(mask, 0, 0);
    }
    context.drawImage(layer, 0, 0);
  }, [shape, to, morph, width, height, x, y, radius, turn, paint, outline, line]);

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      style={{ position: "absolute", left: 0, top: 0, width, height }}
    />
  );
}
