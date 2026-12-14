import { CountUp } from "../app/CountUp.js";

/**
 * The share of checks that passed, as the product's own object.
 *
 * Measured: a full red disc with the figure on it and a ring that stops where the share
 * stops. Not measured: the dashed outline used everywhere for "nobody has checked".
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
  const circumference = 2 * Math.PI * 94;
  return (
    <div
      className="score-disc"
      data-measured={rate !== null || undefined}
      role="img"
      aria-label={rate === null ? empty : `${label} : ${rate} %`}
    >
      <svg viewBox="0 0 200 200" aria-hidden="true">
        {rate === null ? (
          <circle
            cx="100"
            cy="100"
            r="94"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="9 8"
          />
        ) : (
          <>
            <circle cx="100" cy="100" r="82" fill="var(--da-accent)" />
            <circle cx="100" cy="100" r="94" fill="none" stroke="var(--border)" strokeWidth="4" />
            <circle
              className="score-ring"
              cx="100"
              cy="100"
              r="94"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeDasharray={`${(circumference * rate) / 100} ${circumference}`}
              transform="rotate(-90 100 100)"
            />
          </>
        )}
      </svg>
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
