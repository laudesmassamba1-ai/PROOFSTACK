import { CountUp } from "../app/CountUp.js";
import { PaintedShape } from "../brand/PaintedShape.js";

/**
 * The share of checks that passed, as the product's own object.
 *
 * The disc is painted up to the share that passed; the rest keeps the dashed outline used
 * everywhere for what is still missing. Not measured: the outline alone.
 */
export function ScoreDisc({
  rate,
  label,
  empty,
}: {
  rate: number | null;
  label: string;
  empty: string;
}) {
  return (
    <div
      className="score-disc"
      data-measured={rate !== null || undefined}
      role="img"
      aria-label={rate === null ? empty : `${label} : ${rate} %`}
    >
      <PaintedShape module="world" size={300} share={(rate ?? 0) / 100} className="paint-in" />
      <div aria-hidden="true">
        {rate === null ? (
          <p>{empty}</p>
        ) : (
          <>
            <p className="score-value">
              <CountUp value={rate} />
              <span>%</span>
            </p>
            <p>{label}</p>
          </>
        )}
      </div>
    </div>
  );
}
