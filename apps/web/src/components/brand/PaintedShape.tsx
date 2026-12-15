import { useEffect, useRef } from "react";
import type { AnyModule } from "../../lib/modules.js";
import { useTheme } from "../../lib/theme.js";
import { prefersReducedMotion } from "../../motion/tokens.js";
import {
  EDGE,
  MODULE_SHAPE,
  type Pigment,
  POINTS,
  type Point,
  paintTexture,
  SHAPES,
} from "./paint.js";

const textures = new Map<Pigment, HTMLCanvasElement>();
function texture(pigment: Pigment): HTMLCanvasElement {
  const known = textures.get(pigment);
  if (known) return known;
  const made = paintTexture(640, pigment);
  textures.set(pigment, made);
  return made;
}

/**
 * A check, painted.
 *
 * `share` is how much of the shape has been covered: 1 is a finished measure, 0 is the
 * dashed outline that means "nobody has checked yet", and a score stops where it stops.
 */
export function PaintedShape({
  module,
  size,
  share = 1,
  pigment = "red",
  className = "",
}: {
  module: AnyModule;
  size: number;
  share?: number;
  pigment?: Pigment;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const shown = useRef(share);
  const { theme } = useTheme();
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const name = MODULE_SHAPE[module];
    const radius = size * (name === "bar" ? 0.39 : name === "triangle" ? 0.43 : 0.455);
    const trace = (wobble: number) => {
      context.beginPath();
      SHAPES[name].forEach(([x, y]: Point, i) => {
        const grow = radius * (1 + (EDGE[i % POINTS] as number) * wobble);
        if (i === 0) context.moveTo(size / 2 + x * grow, size / 2 + y * grow);
        else context.lineTo(size / 2 + x * grow, size / 2 + y * grow);
      });
      context.closePath();
    };
    const draw = (level: number) => {
      context.clearRect(0, 0, size, size);
      if (level < 1) {
        context.save();
        context.strokeStyle = getComputedStyle(canvas).color;
        context.lineWidth = Math.max(1.5, size / 110);
        context.setLineDash([size / 22 + 2, size / 26 + 2]);
        trace(0);
        context.stroke();
        context.restore();
      }
      if (level > 0) {
        for (const [wobble, alpha] of [
          [0.1, 0.4],
          [0.045, 1],
        ] as const) {
          context.save();
          context.globalAlpha = alpha;
          context.beginPath();
          context.rect(0, size * (1 - level), size, size * level);
          context.clip();
          trace(wobble);
          context.clip();
          context.translate(size / 2, size / 2);
          context.rotate(-0.35);
          context.drawImage(
            texture(pigment === "paper" && theme === "light" ? "ink" : pigment),
            -size * 0.8,
            -size * 0.8,
            size * 1.6,
            size * 1.6
          );
          context.restore();
        }
      }
    };
    // A measure that arrives while the shape is on screen is painted, not swapped. The very
    // first drawing is already what it has to be.
    const from = shown.current;
    shown.current = share;
    if (from === share || prefersReducedMotion()) {
      draw(share);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const stroke = (now: number) => {
      const passed = Math.min(1, Math.max(0, (now - start) / 600));
      draw(from + (share - from) * (1 - (1 - passed) ** 4));
      if (passed < 1) frame = requestAnimationFrame(stroke);
    };
    frame = requestAnimationFrame(stroke);
    return () => cancelAnimationFrame(frame);
  }, [module, size, share, pigment, theme]);
  return (
    <span
      className={`painted ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <canvas ref={ref} />
    </span>
  );
}
