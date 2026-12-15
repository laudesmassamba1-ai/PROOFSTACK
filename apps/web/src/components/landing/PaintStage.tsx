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
 * The painted object of the home page: a soft body, not a slide.
 *
 * One closed outline of POINTS points. Every point is a small spring with its own stiffness,
 * so a shape that changes peels away from one side, overshoots and settles; the pointer dents
 * it. Each section of the page that carries `data-shape` is a key pose.
 *
 * On arrival it is laid in brush strokes, runs through the five module shapes, then is cut
 * into the symbol: three quarters of a target, and the pointer that strikes its core. The whole
 * opening lasts under five seconds. Dashed and empty means the same thing as in a report:
 * nobody has checked yet. Once everything is at rest, nothing is drawn any more.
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
  hero: { shape: "disc", x: 0.74, y: 0.5, scale: 0.345, turn: 0, fill: 1 },
  auth: { shape: "disc", x: 0.71, y: 0.36, scale: 0.27, turn: 0, fill: 1 },
  problem: { shape: "disc", x: 0.76, y: 0.5, scale: 0.36, turn: 0.5, fill: 0 },
  world: { shape: "disc", x: 0.73, y: 0.5, scale: 0.38, turn: 1.6, fill: 1 },
  flow: { shape: "arch", x: 0.73, y: 0.5, scale: 0.38, turn: 0, fill: 1 },
  exit: { shape: "quarter", x: 0.73, y: 0.5, scale: 0.39, turn: 0, fill: 1 },
  fail: { shape: "triangle", x: 0.73, y: 0.51, scale: 0.38, turn: 0, fill: 1 },
  clean: { shape: "bar", x: 0.73, y: 0.5, scale: 0.38, turn: -0.07, fill: 1 },
  report: { shape: "disc", x: 0.74, y: 0.5, scale: 0.46, turn: 1, fill: 1 },
  limits: { shape: "disc", x: 0.86, y: 0.42, scale: 0.3, turn: 1.4, fill: 0 },
  final: { shape: "disc", x: 0.5, y: 0.56, scale: 0.56, turn: 2, fill: 1 },
};

/** On a phone the object has its own place: always above the words. */
const MOBILE: Record<string, Pose> = {
  hero: { shape: "disc", x: 0.27, y: 0.2, scale: 0.2, turn: 0, fill: 1 },
  auth: { shape: "disc", x: 0.8, y: 0.1, scale: 0.17, turn: 0, fill: 1 },
  problem: { shape: "disc", x: 0.5, y: 0.31, scale: 0.3, turn: 0.5, fill: 0 },
  world: { shape: "disc", x: 0.5, y: 0.31, scale: 0.34, turn: 1.6, fill: 1 },
  flow: { shape: "arch", x: 0.5, y: 0.31, scale: 0.34, turn: 0, fill: 1 },
  exit: { shape: "quarter", x: 0.5, y: 0.31, scale: 0.34, turn: 0, fill: 1 },
  fail: { shape: "triangle", x: 0.5, y: 0.31, scale: 0.36, turn: 0, fill: 1 },
  clean: { shape: "bar", x: 0.5, y: 0.31, scale: 0.34, turn: -0.07, fill: 1 },
  report: { shape: "disc", x: 0.98, y: 0.94, scale: 0.24, turn: 1, fill: 1 },
  limits: { shape: "disc", x: 0.9, y: 0.92, scale: 0.24, turn: 1.4, fill: 0 },
  final: { shape: "disc", x: 0.5, y: 0.5, scale: 0.72, turn: 2, fill: 1 },
};

/** The opening: the coat, then one shape after the other, then the cut. In milliseconds. */
const ARRIVAL_MS = 900;
const OPENING: readonly ShapeName[] = ["arch", "quarter", "triangle", "bar", "disc"];
const SHAPE_MS = 640;
const CUT_MS = ARRIVAL_MS + OPENING.length * SHAPE_MS + 260;

/** The symbol, in the object's own unit: the gap between its parts, and its pointer. */
const GAP = 16 / 104;
const POINTER: Point[] = [
  [8 / 104, 8 / 104],
  [46 / 104, 120 / 104],
  [64 / 104, 64 / 104],
  [120 / 104, 46 / 104],
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A damped spring. `bounce` under 1 overshoots a little before it settles. */
class Spring {
  velocity = 0;
  constructor(
    public value: number,
    private readonly stiffness: number,
    private readonly bounce = 0.62
  ) {}
  to(target: number, dt: number): number {
    const pull = (target - this.value) * this.stiffness;
    const brake = this.velocity * 2 * this.bounce * Math.sqrt(this.stiffness);
    this.velocity += (pull - brake) * dt;
    this.value += this.velocity * dt;
    return Math.abs(this.velocity) + Math.abs(target - this.value);
  }
  snap(target: number): void {
    this.value = target;
    this.velocity = 0;
  }
}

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
    let last = 0;
    let started = 0;
    let placed = false;
    let sections: Array<{ key: string; centre: number }> = [];
    let texture: HTMLCanvasElement | null = null;
    // Other pages keep the stage inside their opening: it already leaves with it.
    const pinned = getComputedStyle(canvas.parentElement as HTMLElement).position === "fixed";
    const mouse = { x: -1e4, y: -1e4 };

    const x = new Spring(0, 90, 0.8);
    const y = new Spring(0, 90, 0.8);
    const radius = new Spring(0, 110, 0.6);
    const turn = new Spring(0, 60, 0.75);
    const cut = new Spring(0, 170, 0.6);
    const aimX = new Spring(0, 120, 0.55);
    const aimY = new Spring(0, 120, 0.55);
    // The top of the outline leads and the bottom follows: the shape peels, it does not fade.
    const body = SHAPES.disc.map(([px, py], i) => {
      const lead = 1 - Math.abs(i / POINTS - 0.5) * 2;
      const stiffness = 210 - lead * 120;
      return [new Spring(px, stiffness, 0.5), new Spring(py, stiffness, 0.5)] as const;
    });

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
          const t = Math.min(1, Math.max(0, (raw - 0.3) / 0.36));
          return i + t * t * (3 - 2 * t);
        }
      }
      return Math.max(0, sections.length - 1);
    };

    /** One step of the springs towards where the reader is. Returns what is still moving. */
    const step = (elapsed: number, dt: number) => {
      const poses = width < 900 ? MOBILE : DESKTOP;
      const at = still ? Math.round(position()) : position();
      const index = Math.min(Math.floor(at), sections.length - 1);
      const t = at - index;
      const key = sections[index]?.key ?? "hero";
      const from = poses[key] as Pose;
      const to = poses[sections[index + 1]?.key ?? ""] ?? from;
      const first = key === "hero" || key === "auth";
      const opening = first && t < 0.02 && !still;
      const beat = Math.floor((elapsed - ARRIVAL_MS) / SHAPE_MS);
      const shape = opening && elapsed > ARRIVAL_MS ? OPENING[beat] : undefined;
      const a = SHAPES[shape ?? from.shape];
      const b = SHAPES[shape ?? to.shape];
      const small = Math.min(width, height);
      // On a phone the first object belongs to the page and leaves with it.
      const away = width < 900 && key === "hero" && pinned ? window.scrollY * (1 - t) : 0;
      const goal = {
        x: mix(from.x, to.x, t) * width,
        y: mix(from.y, to.y, t) * height - away,
        radius: mix(from.scale, to.scale, t) * small,
        turn: mix(from.turn, to.turn, t),
        cut: first && (still || elapsed > CUT_MS) ? Math.max(0, 1 - t * 5) : 0,
      };
      if (!placed || still) {
        placed = true;
        x.snap(goal.x);
        y.snap(goal.y);
        radius.snap(still ? goal.radius : goal.radius * 0.9);
        turn.snap(goal.turn);
        if (still) cut.snap(goal.cut);
      }
      let moving =
        (x.to(goal.x, dt) + y.to(goal.y, dt) + radius.to(goal.radius, dt)) / small +
        turn.to(goal.turn, dt) +
        cut.to(goal.cut, dt);
      if (away) y.snap(goal.y);

      // Where the pointer is, in the object's own frame.
      const cos = Math.cos(turn.value);
      const sin = Math.sin(turn.value);
      const dx = (mouse.x - x.value) / radius.value;
      const dy = (mouse.y - y.value) / radius.value;
      const mx = dx * cos + dy * sin;
      const my = -dx * sin + dy * cos;
      const near = Math.hypot(dx, dy) < 2.2;
      moving += aimX.to(near ? Math.max(-0.05, Math.min(0.16, dx * 0.1)) : 0, dt);
      moving += aimY.to(near ? Math.max(-0.05, Math.min(0.16, dy * 0.1)) : 0, dt);

      for (let i = 0; i < POINTS; i += 1) {
        const [sx, sy] = body[i] as (typeof body)[number];
        const [ax, ay] = a[i] as Point;
        const [bx, by] = b[i] as Point;
        let px = mix(ax, bx, t);
        let py = mix(ay, by, t);
        if (near) {
          const ox = px - mx;
          const oy = py - my;
          const gap = Math.hypot(ox, oy) || 1;
          const push = 0.2 * Math.max(0, 1 - gap / 0.62) ** 2;
          px += (ox / gap) * push;
          py += (oy / gap) * push;
        }
        if (still) {
          sx.snap(px);
          sy.snap(py);
        } else moving += (sx.to(px, dt) + sy.to(py, dt)) / POINTS;
      }
      const arrived = still ? 1 : Math.min(1, elapsed / ARRIVAL_MS);
      draw(mix(from.fill, to.fill, t) * arrived);
      return moving > 0.004 || (opening && elapsed < CUT_MS + 100) || arrived < 1;
    };

    const draw = (fill: number) => {
      const r = radius.value;
      const cos = Math.cos(turn.value);
      const sin = Math.sin(turn.value);
      const trace = (points: (i: number) => Point, count: number) => {
        context.beginPath();
        for (let i = 0; i < count; i += 1) {
          const [px, py] = points(i);
          const sx = x.value + (px * cos - py * sin) * r;
          const sy = y.value + (px * sin + py * cos) * r;
          if (i === 0) context.moveTo(sx, sy);
          else context.lineTo(sx, sy);
        }
        context.closePath();
      };
      const edge = (wobble: number) =>
        trace((i) => {
          const [sx, sy] = body[i] as (typeof body)[number];
          const grow = 1 + (EDGE[i] as number) * wobble;
          return [sx.value * grow, sy.value * grow];
        }, POINTS);
      const paint = (share: number) => {
        texture ??= paintTexture(900);
        const size = r * 3.2;
        context.clip();
        context.translate(x.value, y.value);
        context.rotate(turn.value - 0.35);
        if (share < 0.995) {
          strokesPath(context, r * 1.35, share);
          context.clip();
        }
        context.drawImage(texture, -size / 2, -size / 2, size, size);
      };

      context.clearRect(0, 0, width, height);
      // The outline goes first: paint covers it as it is laid.
      if (fill < 0.995) {
        context.save();
        context.globalAlpha = Math.min(1, (1 - fill) * 3);
        context.strokeStyle = "#ff7059";
        context.lineWidth = 2;
        context.setLineDash([10, 9]);
        edge(0);
        context.stroke();
        context.restore();
      }
      if (fill <= 0.005) return;
      for (const [wobble, alpha] of [
        [0.1, 0.4],
        [0.045, 1],
      ] as const) {
        context.save();
        context.globalAlpha = alpha;
        edge(wobble);
        paint(fill);
        context.restore();
      }
      // The cut: a cross opens from the core, the last quarter goes, the pointer strikes.
      const open = Math.max(0, cut.value);
      if (open < 0.004) return;
      const half = (GAP / 2) * r * open;
      const reach = r * 1.5 * Math.min(1, open * 1.25);
      context.save();
      context.globalCompositeOperation = "destination-out";
      context.translate(x.value, y.value);
      context.rotate(turn.value);
      context.fillRect(-half, -reach, half * 2, reach * 2);
      context.fillRect(-reach, -half, reach * 2, half * 2);
      context.fillRect(0, 0, reach, reach);
      context.restore();
      const back = (1 - open) * 0.9;
      context.save();
      context.globalAlpha = Math.min(1, open * 1.6);
      trace((i) => {
        const [px, py] = POINTER[i] as Point;
        return [px + back + aimX.value, py + back + aimY.value];
      }, POINTER.length);
      paint(1);
      context.restore();
    };

    const tick = (time: number) => {
      frame = 0;
      started ||= time;
      // A tab that was hidden comes back with one long step: the springs never see it.
      const dt = last ? Math.min(0.032, (time - last) / 1000) : 0.016;
      last = time;
      if (step(time - started, dt)) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      const before = `${width}x${height}`;
      measure();
      if (before !== `${width}x${height}`) placed = false;
      wake();
    };
    const move = (event: PointerEvent) => {
      if (still || event.pointerType !== "mouse") return;
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      wake();
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(document.body);
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", move);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="paint-stage" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
