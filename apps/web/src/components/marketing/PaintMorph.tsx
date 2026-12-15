import { useEffect, useRef } from "react";
import type { LeadModule } from "../../lib/modules.js";
import { prefersReducedMotion } from "../../motion/tokens.js";
import {
  EDGE,
  MODULE_SHAPE,
  POINTS,
  type Point,
  paintTexture,
  SHAPES,
  strokesPath,
} from "../brand/paint.js";

const SIZE = 352;
const MORPH_MS = 560;
const LAY_MS = 900;

/**
 * One painted shape that becomes the shape of the check being read.
 *
 * It starts from the outline it has at that instant, so a quick scroll never makes it jump,
 * and it is laid in brush strokes the first time it comes on screen.
 */
export function PaintMorph({ module }: { module: LeadModule }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const aim = useRef<(shape: Point[]) => void>(() => undefined);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the first shape only; later ones go through `aim`
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const still = prefersReducedMotion();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SIZE * ratio;
    canvas.height = SIZE * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const texture = paintTexture(640);
    const radius = SIZE * 0.4;

    let from = SHAPES[MODULE_SHAPE[module]];
    let to = from;
    let now = from;
    let morphStart = 0;
    let layStart = 0;
    let laid = still ? 1 : 0;
    let frame = 0;

    const draw = () => {
      context.clearRect(0, 0, SIZE, SIZE);
      for (const [wobble, alpha] of [
        [0.1, 0.4],
        [0.045, 1],
      ] as const) {
        context.save();
        context.globalAlpha = alpha;
        context.translate(SIZE / 2, SIZE / 2);
        context.beginPath();
        now.forEach(([x, y], i) => {
          const grow = radius * (1 + (EDGE[i % POINTS] as number) * wobble);
          if (i === 0) context.moveTo(x * grow, y * grow);
          else context.lineTo(x * grow, y * grow);
        });
        context.closePath();
        context.clip();
        context.rotate(-0.35);
        if (laid < 1) {
          strokesPath(context, radius * 1.35, laid);
          context.clip();
        }
        context.drawImage(texture, -SIZE * 0.8, -SIZE * 0.8, SIZE * 1.6, SIZE * 1.6);
        context.restore();
      }
    };

    const tick = (time: number) => {
      frame = 0;
      const t = still ? 1 : Math.min(1, (time - morphStart) / MORPH_MS);
      const ease = 1 - (1 - t) ** 4;
      now = to.map(([x, y], i) => {
        const [fx, fy] = from[i] as Point;
        return [fx + (x - fx) * ease, fy + (y - fy) * ease];
      });
      if (layStart > 0) laid = Math.min(1, (time - layStart) / LAY_MS);
      draw();
      if (t < 1 || (layStart > 0 && laid < 1)) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    aim.current = (shape) => {
      if (shape === to) return;
      from = now;
      to = shape;
      morphStart = performance.now();
      wake();
    };
    draw();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || laid > 0) return;
        layStart = performance.now();
        wake();
      },
      { threshold: 0.35 }
    );
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => aim.current(SHAPES[MODULE_SHAPE[module]]), [module]);

  return (
    <div className="st-morph" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
