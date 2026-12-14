/**
 * A status is a shape and a word. The colour repeats them, it never replaces them.
 */
export type Verdict = "pass" | "warn" | "fail" | "untested";

const LABELS: Record<Verdict, { fr: string; en: string }> = {
  pass: { fr: "Réussi", en: "Passed" },
  warn: { fr: "Alerte", en: "Warning" },
  fail: { fr: "Échec", en: "Failed" },
  untested: { fr: "Non testé", en: "Not tested" },
};

export function verdictLabel(verdict: Verdict, locale: "fr" | "en"): string {
  return LABELS[verdict][locale];
}

export function StatusIcon({ verdict, size = 14 }: { verdict: Verdict; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false">
      {verdict === "pass" ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path
            d="m4.8 8.2 2.2 2.2 4.2-4.6"
            fill="none"
            stroke="var(--v2-on-status)"
            strokeWidth="1.8"
          />
        </>
      ) : verdict === "warn" ? (
        <>
          <path d="M8 1.2 15.4 14.6H.6Z" fill="currentColor" />
          <path d="M8 6v4M8 11.4v1.6" stroke="var(--v2-on-status)" strokeWidth="1.6" />
        </>
      ) : verdict === "fail" ? (
        <>
          <path d="M1 1h14v14H1Z" fill="currentColor" />
          <path d="m5 5 6 6M11 5l-6 6" stroke="var(--v2-on-status)" strokeWidth="1.8" />
        </>
      ) : (
        <circle
          cx="8"
          cy="8"
          r="6.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="2.6 2.4"
        />
      )}
    </svg>
  );
}

export function StatusMark({ verdict, locale }: { verdict: Verdict; locale: "fr" | "en" }) {
  return (
    <span className="v2-status" data-verdict={verdict}>
      <StatusIcon verdict={verdict} />
      {LABELS[verdict][locale]}
    </span>
  );
}
