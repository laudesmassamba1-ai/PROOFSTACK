import { useEffect, useRef } from "react";
import type { AnyModule } from "../../lib/modules.js";
import { useTheme } from "../../lib/theme.js";
import {
  EDGE,
  type Pigment,
  POINTS,
  type Point,
  paintTexture,
  SHAPES,
  type ShapeName,
} from "./paint.js";

const SHAPE_OF: Record<AnyModule, ShapeName> = {
  world: "disc",
  flow: "arch",
  exit: "quarter",
  fail: "triangle",
  clean: "bar",
  offense: "diamond",
};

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
  const { theme } = useTheme();
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * ratio);
    canvas.height = Math.round(size * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const name = SHAPE_OF[module];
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
    context.clearRect(0, 0, size, size);
    if (share < 1) {
      context.save();
      context.strokeStyle = getComputedStyle(canvas).color;
      context.lineWidth = Math.max(1.5, size / 110);
      context.setLineDash([size / 22 + 2, size / 26 + 2]);
      trace(0);
      context.stroke();
      context.restore();
    }
    if (share > 0) {
      for (const [wobble, alpha] of [
        [0.1, 0.4],
        [0.045, 1],
      ] as const) {
        context.save();
        context.globalAlpha = alpha;
        context.beginPath();
        context.rect(0, size * (1 - share), size, size * share);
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
