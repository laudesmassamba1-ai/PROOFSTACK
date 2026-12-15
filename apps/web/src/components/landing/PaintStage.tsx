import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "../../motion/tokens.js";
import {
  EDGE,
  POINTS,
  type Point,
  paintTexture,
  SHAPES,
  type ShapeName,
  strokesPath,
} from "../brand/paint.js";

/**
 * The painted object of the home page.
 *
 * One closed outline of POINTS points, redrawn on a fixed canvas. Each section of the page
 * that carries `data-shape` is a key pose; scrolling between two sections interpolates the
 * outline, its place and how full it is. Dashed and empty means the same thing as in a
 * report: nobody has checked yet.
 *
 * The paint is laid in brush strokes: once on arrival, then each time the reader goes from a
 * check nobody made to one that was. It draws only when the pose changes, so a page at rest costs nothing.
 */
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

/** The first coat, from the dashed outline to the painted object. */
const ARRIVAL_MS = 1250;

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
    let arrived = still ? 1 : 0;
    let started = 0;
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
      const fill = mix(from.fill, to.fill, t) * arrived;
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
      // The outline goes first: paint covers it as it is laid.
      if (fill < 0.995) {
        context.save();
        context.globalAlpha = Math.min(1, (1 - fill) * 3);
        context.strokeStyle = "#ff7059";
        context.lineWidth = 2;
        context.setLineDash([10, 9]);
        trace(0);
        context.stroke();
        context.restore();
      }
      if (fill > 0.005) {
        texture ??= paintTexture(900);
        const size = radius * 3.2;
        for (const [wobble, alpha] of [
          [0.1, 0.4],
          [0.045, 1],
        ] as const) {
          context.save();
          context.globalAlpha = alpha;
          trace(wobble);
          context.clip();
          context.translate(cx, cy);
          context.rotate(turn - 0.35);
          if (fill < 0.995) {
            strokesPath(context, radius * 1.35, fill);
            context.clip();
          }
          context.drawImage(texture, -size / 2, -size / 2, size, size);
          context.restore();
        }
      }
    };

    const tick = (time: number) => {
      frame = 0;
      const coating = arrived < 1;
      if (coating) {
        started ||= time;
        arrived = Math.min(1, (time - started) / ARRIVAL_MS);
      }
      const target = still ? Math.round(position()) : position();
      const step = shown < 0 || still ? target : mix(shown, target, 0.22);
      const next = Math.abs(target - step) < 0.0015 ? target : step;
      if (next !== shown || coating) {
        shown = next;
        draw(shown);
      }
      if (shown !== target || arrived < 1) frame = requestAnimationFrame(tick);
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
