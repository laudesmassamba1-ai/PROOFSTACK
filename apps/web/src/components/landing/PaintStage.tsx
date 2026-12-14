import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "../../motion/tokens.js";

/**
 * The painted object of the home page.
 *
 * One closed outline of POINTS points, redrawn on a fixed canvas. Each section of the page
 * that carries `data-shape` is a key pose; scrolling between two sections interpolates the
 * outline, its place and how full it is. Dashed and empty means the same thing as in a
 * report: nobody has checked yet.
 *
 * It draws only when the pose changes, so a page at rest costs nothing.
 */
const POINTS = 180;
type Point = [number, number];
type ShapeName = "disc" | "arch" | "quarter" | "triangle" | "bar";

interface Pose {
  shape: ShapeName;
  x: number;
  y: number;
  scale: number;
  turn: number;
  fill: number;
}

/** Centre as a share of the viewport, scale as a share of its smaller side. */
const DESKTOP: Record<string, Pose> = {
  hero: { shape: "disc", x: 0.74, y: 0.5, scale: 0.43, turn: 0, fill: 1 },
  problem: { shape: "disc", x: 0.78, y: 0.5, scale: 0.36, turn: 0.5, fill: 0 },
  world: { shape: "disc", x: 0.73, y: 0.48, scale: 0.36, turn: 0.9, fill: 1 },
  flow: { shape: "arch", x: 0.73, y: 0.5, scale: 0.36, turn: 0, fill: 1 },
  exit: { shape: "quarter", x: 0.73, y: 0.5, scale: 0.37, turn: 0, fill: 1 },
  fail: { shape: "triangle", x: 0.73, y: 0.5, scale: 0.39, turn: 0, fill: 1 },
  clean: { shape: "bar", x: 0.73, y: 0.48, scale: 0.38, turn: -0.07, fill: 1 },
  report: { shape: "disc", x: 0.08, y: 0.84, scale: 0.17, turn: 1, fill: 1 },
  limits: { shape: "disc", x: 0.86, y: 0.42, scale: 0.3, turn: 1.4, fill: 0 },
  final: { shape: "disc", x: 0.5, y: 0.56, scale: 0.56, turn: 2, fill: 1 },
};

const MOBILE: Record<string, Pose> = {
  hero: { shape: "disc", x: 0.78, y: 0.26, scale: 0.56, turn: 0, fill: 1 },
  problem: { shape: "disc", x: 0.7, y: 0.29, scale: 0.42, turn: 0.5, fill: 0 },
  world: { shape: "disc", x: 0.66, y: 0.31, scale: 0.44, turn: 0.9, fill: 1 },
  flow: { shape: "arch", x: 0.62, y: 0.31, scale: 0.42, turn: 0, fill: 1 },
  exit: { shape: "quarter", x: 0.62, y: 0.31, scale: 0.42, turn: 0, fill: 1 },
  fail: { shape: "triangle", x: 0.58, y: 0.32, scale: 0.46, turn: 0, fill: 1 },
  clean: { shape: "bar", x: 0.62, y: 0.32, scale: 0.46, turn: -0.07, fill: 1 },
  report: { shape: "disc", x: 0.94, y: 0.08, scale: 0.2, turn: 1, fill: 1 },
  limits: { shape: "disc", x: 0.84, y: 0.16, scale: 0.3, turn: 1.4, fill: 0 },
  final: { shape: "disc", x: 0.5, y: 0.5, scale: 0.72, turn: 2, fill: 1 },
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

/** A small seeded generator: the paint is the same on every visit and in every capture. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** The bristle marks, painted once. White text must stay readable on the lightest of them. */
function paintTexture(size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const next = random(7);
  context.fillStyle = "#b3120f";
  context.fillRect(0, 0, size, size);
  const tones = ["#8f0e09", "#a3100c", "#c01813", "#c81e17", "#7d0b07"];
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

/** A hand-cut edge: slow irregularities, with none of the teeth of raw noise. */
const EDGE = (() => {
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

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function PaintStage() {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const still = prefersReducedMotion();
    let width = 0;
    let height = 0;
    let frame = 0;
    let shown = -1;
    let sections: Array<{ key: string; centre: number }> = [];
    let texture: HTMLCanvasElement | null = null;

    const measure = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      sections = [...document.querySelectorAll<HTMLElement>("[data-shape]")].map((element) => {
        const box = element.getBoundingClientRect();
        return {
          key: element.dataset.shape ?? "hero",
          centre: box.top + window.scrollY + box.height / 2,
        };
      });
    };

    /** Where the reader is, as a position between two key poses. */
    const position = () => {
      const eye = window.scrollY + height / 2;
      for (let i = 0; i < sections.length - 1; i += 1) {
        const from = (sections[i] as { centre: number }).centre;
        const to = (sections[i + 1] as { centre: number }).centre;
        if (eye <= from) return i;
        if (eye < to) {
          const raw = (eye - from) / (to - from);
          // Each shape is held while its text is being read, then changes quickly.
          const t = Math.min(1, Math.max(0, (raw - 0.28) / 0.44));
          return i + t * t * (3 - 2 * t);
        }
      }
      return Math.max(0, sections.length - 1);
    };

    const draw = (at: number) => {
      const poses = width < 900 ? MOBILE : DESKTOP;
      const index = Math.min(Math.floor(at), sections.length - 1);
      const t = at - index;
      const from = poses[sections[index]?.key ?? "hero"] as Pose;
      const to = poses[sections[index + 1]?.key ?? ""] ?? from;
      const radius = mix(from.scale, to.scale, t) * Math.min(width, height);
      const turn = mix(from.turn, to.turn, t);
      const cx = mix(from.x, to.x, t) * width;
      const cy = mix(from.y, to.y, t) * height;
      const fill = mix(from.fill, to.fill, t);
      const a = SHAPES[from.shape];
      const b = SHAPES[to.shape];
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);

      const trace = (wobble: number) => {
        context.beginPath();
        for (let i = 0; i < POINTS; i += 1) {
          const [ax, ay] = a[i] as Point;
          const [bx, by] = b[i] as Point;
          const grow = 1 + (EDGE[i] as number) * wobble;
          const x = mix(ax, bx, t) * grow;
          const y = mix(ay, by, t) * grow;
          const px = cx + (x * cos - y * sin) * radius;
          const py = cy + (x * sin + y * cos) * radius;
          if (i === 0) context.moveTo(px, py);
          else context.lineTo(px, py);
        }
        context.closePath();
      };

      context.clearRect(0, 0, width, height);
      if (fill > 0.01) {
        texture ??= paintTexture(900);
        const size = radius * 3.2;
        for (const [wobble, alpha] of [
          [0.1, 0.4],
          [0.045, 1],
        ] as const) {
          context.save();
          context.globalAlpha = alpha * fill;
          trace(wobble);
          context.clip();
          context.translate(cx, cy);
          context.rotate(turn - 0.35);
          context.drawImage(texture, -size / 2, -size / 2, size, size);
          context.restore();
        }
      }
      if (fill < 0.99) {
        context.save();
        context.globalAlpha = 1 - fill;
        context.strokeStyle = "#ff7059";
        context.lineWidth = 2;
        context.setLineDash([10, 9]);
        trace(0);
        context.stroke();
        context.restore();
      }
    };

    const tick = () => {
      frame = 0;
      const target = still ? Math.round(position()) : position();
      const step = shown < 0 || still ? target : mix(shown, target, 0.22);
      const next = Math.abs(target - step) < 0.0015 ? target : step;
      if (next !== shown) {
        shown = next;
        draw(shown);
      }
      if (shown !== target) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      measure();
      shown = -1;
      wake();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(document.body);
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", resize);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="paint-stage" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
