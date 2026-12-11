import {
  ONBOARDING_SURFACE_STEPS,
  type OnboardingFunnel,
  type OnboardingSurfaceStep,
} from "@proofcore/contracts";

/**
 * Turn stored funnel events into the two reports the product needs.
 *
 * The unit of every figure is the session, not the row: a person who reloads the page
 * twice is one person, and counting rows would make "viewed" grow every time the screen
 * re-renders. `dropOff` is deliberately literal — sessions that saw a screen and recorded
 * no completion for it. It is not a forecast and not a percentage of "lost revenue".
 *
 * **Two surfaces, two reports.** Onboarding screens and paywall walls share one table,
 * so they must not share a namespace: a wall shown on /app/start is not an onboarding
 * screen, and counting it as one would make both reports wrong. A row with no surface
 * predates the column and is an onboarding row, which is what the only writer at the
 * time produced — so the default is "onboarding", not "unknown".
 *
 * The wall report has one figure that matters and one that keeps it honest:
 * `shown` is the denominator (sessions that saw the wall), and `trialStarted` /
 * `upgraded` are the outcomes. A conversion rate without the denominator is a number
 * nobody can act on.
 */

export interface OnboardingEventRecord {
  sessionId: string;
  name: string;
  step: string | null;
  planKey: string | null;
  recommendedKey: string | null;
  /** Null on rows written before the column existed: those are onboarding rows. */
  surface?: string | null;
  at: string;
}

function isPaywall(row: OnboardingEventRecord): boolean {
  return row.surface === "paywall";
}

function sessionsMatching(
  rows: readonly OnboardingEventRecord[],
  predicate: (row: OnboardingEventRecord) => boolean
): number {
  const sessions = new Set<string>();
  for (const row of rows) {
    if (predicate(row)) sessions.add(row.sessionId);
  }
  return sessions.size;
}

function rate(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : Math.round((numerator / denominator) * 100);
}

export function buildOnboardingFunnel(
  rows: readonly OnboardingEventRecord[],
  windowDays: number
): OnboardingFunnel {
  // The onboarding report reads only its own rows. A wall event carries no `step`, so it
  // could not inflate a screen anyway — but relying on that would be an accident waiting
  // for the first wall event that does carry one.
  const onboardingRows = rows.filter((row) => !isPaywall(row));
  const paywallRows = rows.filter(isPaywall);

  const sessions = new Set(onboardingRows.map((row) => row.sessionId)).size;

  const screens = ONBOARDING_SURFACE_STEPS.map((step: OnboardingSurfaceStep) => {
    const viewed = sessionsMatching(
      onboardingRows,
      (row) => row.step === step && row.name === "screen_viewed"
    );
    const completed = sessionsMatching(
      onboardingRows,
      (row) => row.step === step && row.name === "screen_completed"
    );
    return { step, viewed, completed, dropOff: Math.max(0, viewed - completed) };
  });

  const recommended = sessionsMatching(onboardingRows, (row) => row.name === "plan_recommended");
  const acceptedRecommended = sessionsMatching(
    onboardingRows,
    (row) =>
      row.name === "plan_selected" &&
      row.recommendedKey !== null &&
      row.planKey === row.recommendedKey
  );

  const wallShown = sessionsMatching(paywallRows, (row) => row.name === "paywall_shown");
  const wallUpgraded = sessionsMatching(paywallRows, (row) => row.name === "upgrade_clicked");
  const wallTrial = sessionsMatching(paywallRows, (row) => row.name === "trial_started");

  return {
    sessions,
    screens,
    plans: {
      recommended,
      selected: sessionsMatching(onboardingRows, (row) => row.name === "plan_selected"),
      acceptedRecommended,
      acceptanceRate: rate(acceptedRecommended, recommended),
      dismissed: sessionsMatching(onboardingRows, (row) => row.name === "plan_dismissed"),
      checkoutStarted: sessionsMatching(onboardingRows, (row) => row.name === "checkout_started"),
      paid: sessionsMatching(onboardingRows, (row) => row.name === "payment_verified"),
    },
    paywall: {
      shown: wallShown,
      upgradeClicked: wallUpgraded,
      trialStarted: wallTrial,
      /** Sessions that took either way out. A person may do both; this counts once. */
      converted: sessionsMatching(
        paywallRows,
        (row) => row.name === "upgrade_clicked" || row.name === "trial_started"
      ),
      conversionRate: rate(
        sessionsMatching(
          paywallRows,
          (row) => row.name === "upgrade_clicked" || row.name === "trial_started"
        ),
        wallShown
      ),
    },
    windowDays,
  };
}
