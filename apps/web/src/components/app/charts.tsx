import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * The chart primitives, drawn by hand.
 *
 * No charting dependency: the product ships one accent colour and one ink, and every
 * library brings its own palette, its own tooltip chrome and 80 kB of code to undo. These
 * are SVG, they inherit the theme tokens, and they animate with CSS so a chart costs no
 * JavaScript per frame.
 *
 * Three rules they all keep, because a chart is the easiest place to lie in a product
 * that claims its numbers are true:
 *
 *   1. **A missing value is not a zero.** `null` breaks the line and leaves a gap. Drawing
 *      a zero there would claim something was measured and found empty.
 *   2. **The axis starts at zero** unless the caller says otherwise, and the caller has to
 *      say so explicitly. A truncated axis exaggerates every difference.
 *   3. **Reduced motion means no motion**, not faster motion: the entrance animation is
 *      skipped entirely, and the final geometry is what renders.
 */

const CHART_WIDTH = 640;
/** Hoisted: a padding object recreated per render makes every memo below unstable. */
const CHART_PAD = { top: 14, right: 10, bottom: 24, left: 34 } as const;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** One point in a series. `value: null` is a gap, never a zero. */
export interface SeriesPoint {
  label: string;
  value: number | null;
  /** Optional second value drawn under the first, for stacked comparisons. */
  secondary?: number | null;
}

function extent(values: readonly (number | null)[]): { min: number; max: number } {
  const real = values.filter((value): value is number => typeof value === "number");
  if (real.length === 0) return { min: 0, max: 1 };
  const max = Math.max(...real);
  // Zero-based by default: a chart that starts at the minimum exaggerates every change.
  return { min: 0, max: max === 0 ? 1 : max };
}

/** Catmull-Rom to cubic Bézier: a smooth line that still passes through every point. */
function smoothPath(points: readonly { x: number; y: number }[]): string {
  const first = points[0];
  if (!first) return "";
  if (points.length === 1) return `M ${first.x} ${first.y}`;
  let path = `M ${first.x} ${first.y}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p1 = points[index];
    const p2 = points[index + 1];
    if (!p1 || !p2) continue;
    const p0 = points[index - 1] ?? p1;
    const p3 = points[index + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

/**
 * A line chart with a hover readout.
 *
 * The pointer position decides which point is read, not which element was hit: a 2 px
 * line is impossible to hover, and a chart that only responds on the stroke feels broken.
 * The readout is a real element, so it is readable by a screen reader and testable.
 */
export function LineChart({
  points,
  height = 180,
  fr,
  formatValue = (value: number) => String(value),
  label,
  tone = "ink",
}: {
  points: readonly SeriesPoint[];
  height?: number;
  fr: boolean;
  formatValue?: (value: number) => string;
  label: string;
  tone?: "ink" | "accent";
}) {
  const width = CHART_WIDTH;
  const pad = CHART_PAD;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const [hover, setHover] = useState<number | null>(null);
  const [entered, setEntered] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setEntered(true);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const { min, max } = extent(points.map((point) => point.value));
  const step = points.length > 1 ? innerW / (points.length - 1) : 0;
  const xOf = useCallback((index: number) => pad.left + index * step, [step]);
  const yOf = useCallback(
    (value: number) => pad.top + innerH - ((value - min) / (max - min)) * innerH,
    [innerH, max, min]
  );

  // A null breaks the line: segments are built between consecutive real values only.
  const segments = useMemo(() => {
    const built: { x: number; y: number }[][] = [];
    let current: { x: number; y: number }[] = [];
    points.forEach((point, index) => {
      if (point.value === null) {
        if (current.length > 0) built.push(current);
        current = [];
        return;
      }
      current.push({ x: xOf(index), y: yOf(point.value) });
    });
    if (current.length > 0) built.push(current);
    return built;
  }, [points, xOf, yOf]);

  const onMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const svg = svgRef.current;
      if (!svg || points.length === 0) return;
      const rect = svg.getBoundingClientRect();
      // Map the pointer from screen space into the viewBox, then to the nearest index.
      const ratio = (event.clientX - rect.left) / rect.width;
      const x = ratio * width;
      const index = Math.round((x - pad.left) / (step || 1));
      setHover(Math.max(0, Math.min(points.length - 1, index)));
    },
    [points.length, step]
  );

  const active = hover === null ? null : points[hover];
  const stroke = tone === "accent" ? "var(--accent)" : "var(--ink)";

  return (
    <div className="chart">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="chart-svg"
        role="img"
        aria-label={label}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((fraction) => {
          const y = pad.top + innerH * (1 - fraction);
          return (
            <g key={fraction}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                className="chart-grid"
                strokeDasharray="2 4"
              />
              <text x={pad.left - 6} y={y + 3} textAnchor="end" className="chart-axis">
                {formatValue(Math.round(min + (max - min) * fraction))}
              </text>
            </g>
          );
        })}

        {segments.map((segment) => (
          <path
            key={`${segment[0]?.x ?? 0}-${segment[0]?.y ?? 0}`}
            d={smoothPath(segment)}
            fill="none"
            stroke={stroke}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="chart-line"
            style={{
              // The dash offset runs the line in from the left once, on mount.
              strokeDasharray: entered ? undefined : 2000,
              strokeDashoffset: entered ? 0 : 2000,
              transition: prefersReducedMotion() ? undefined : "stroke-dashoffset 900ms ease-out",
            }}
          />
        ))}

        {points.map((point, index) =>
          point.value === null ? null : (
            <circle
              key={point.label}
              cx={xOf(index)}
              cy={yOf(point.value)}
              r={hover === index ? 4 : 2}
              fill={stroke}
              className="chart-dot"
            />
          )
        )}

        {hover !== null && active ? (
          <line
            x1={xOf(hover)}
            x2={xOf(hover)}
            y1={pad.top}
            y2={pad.top + innerH}
            className="chart-cursor"
          />
        ) : null}

        {points.map((point, index) => {
          // Thin the labels so they never collide: at most seven on the axis.
          const every = Math.max(1, Math.ceil(points.length / 7));
          if (index % every !== 0) return null;
          return (
            <text
              key={`x-${point.label}`}
              x={xOf(index)}
              y={height - 6}
              textAnchor="middle"
              className="chart-axis"
            >
              {point.label}
            </text>
          );
        })}
      </svg>

      <p className="chart-readout" role="status">
        {active ? (
          <>
            <span className="chart-readout-label">{active.label}</span>
            <span className="chart-readout-value">
              {active.value === null
                ? fr
                  ? "non mesuré"
                  : "not measured"
                : formatValue(active.value)}
            </span>
          </>
        ) : (
          <span className="chart-readout-hint">
            {fr ? "Survolez la courbe pour lire une valeur." : "Hover the line to read a value."}
          </span>
        )}
      </p>
    </div>
  );
}

/**
 * A ring gauge for one ratio, with the number in the middle.
 *
 * Used where the question is "how much of the allowance is left", not "how did it evolve":
 * a ring reads a proportion faster than a bar when there is only one.
 */
export function RingGauge({
  value,
  total,
  label,
  fr,
  size = 116,
  tone = "ink",
}: {
  value: number;
  total: number;
  label: string;
  fr: boolean;
  size?: number;
  tone?: "ink" | "accent";
}) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setEntered(true);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const radius = size / 2 - 8;
  const circumference = 2 * Math.PI * radius;
  // An unlimited allowance (-1) is drawn full: it is not "0 % used".
  const ratio = total < 0 ? 1 : total === 0 ? 0 : Math.min(1, Math.max(0, value / total));
  const stroke = tone === "accent" ? "var(--accent)" : "var(--ink)";

  return (
    <div className="ring">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          className="ring-track"
          strokeWidth={6}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth={6}
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={entered ? circumference * (1 - ratio) : circumference}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{
            transition: prefersReducedMotion() ? undefined : "stroke-dashoffset 800ms ease-out",
          }}
        />
        <text x={size / 2} y={size / 2 - 2} textAnchor="middle" className="ring-value">
          {total < 0 ? "∞" : Math.round(ratio * 100)}
        </text>
        <text x={size / 2} y={size / 2 + 14} textAnchor="middle" className="ring-unit">
          {total < 0 ? (fr ? "sans limite" : "unlimited") : "%"}
        </text>
      </svg>
      <p className="ring-label">{label}</p>
    </div>
  );
}

/**
 * A stacked bar column chart, one column per period.
 *
 * Two values per column (measured / failed) drawn as one bar, because the question is
 * "how much of what ran went wrong", not two separate histories.
 */
export function StackedBars({
  points,
  height = 150,
  fr,
  label,
}: {
  points: readonly { label: string; primary: number; secondary: number }[];
  height?: number;
  fr: boolean;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setEntered(true);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const max = Math.max(1, ...points.map((point) => point.primary + point.secondary));
  const active = hover === null ? null : points[hover];

  return (
    <div className="chart">
      {/* biome-ignore lint/a11y/useSemanticElements: a chart is not a form, so no fieldset */}
      <div
        className="bars"
        style={{ height }}
        role="group"
        aria-label={label}
        onPointerLeave={() => setHover(null)}
      >
        {points.map((point, index) => {
          const total = point.primary + point.secondary;
          const heightPct = (total / max) * 100;
          return (
            <button
              key={point.label}
              type="button"
              className={`bars-col${hover === index ? " is-active" : ""}`}
              onPointerEnter={() => setHover(index)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
              aria-label={`${point.label}: ${point.primary} ${fr ? "mesurés" : "measured"}, ${point.secondary} ${fr ? "en échec" : "failed"}`}
            >
              <span
                className="bars-stack"
                style={{
                  height: entered ? `${Math.max(total > 0 ? 2 : 0, heightPct)}%` : "0%",
                  transition: prefersReducedMotion()
                    ? undefined
                    : `height 620ms cubic-bezier(0.2, 0.8, 0.2, 1) ${index * 40}ms`,
                }}
              >
                {point.secondary > 0 ? (
                  <span
                    className="bars-failed"
                    style={{ height: `${(point.secondary / Math.max(1, total)) * 100}%` }}
                  />
                ) : null}
                <span className="bars-passed" />
              </span>
            </button>
          );
        })}
        {points.length === 0 ? (
          <p className="bars-empty">
            {fr ? "Aucune exécution sur la période." : "No run in this period."}
          </p>
        ) : null}
      </div>
      <p className="chart-readout" role="status">
        {active ? (
          <>
            <span className="chart-readout-label">{active.label}</span>
            <span className="chart-readout-value">
              {active.primary} {fr ? "mesurés" : "measured"} · {active.secondary}{" "}
              {fr ? "en échec" : "failed"}
            </span>
          </>
        ) : (
          <span className="chart-readout-hint">
            {fr ? "Survolez une colonne." : "Hover a column."}
          </span>
        )}
      </p>
    </div>
  );
}
