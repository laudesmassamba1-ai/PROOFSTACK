/**
 * Progress: what an account has actually accumulated.
 *
 * Everything here is derived from rows the workspace really produced — runs,
 * passed cases, applied remediations. Nothing is seeded, nothing is estimated,
 * and no number is displayed that this module did not compute from the ledger.
 *
 * Three decisions:
 *
 * 1. A streak counts days with at least one run, not days with a passing run.
 *    A day spent finding a defect is a day of work; scoring only clean days
 *    would push people to stop running when the product is broken, which is
 *    the exact opposite of the point.
 * 2. A day with no run does not break today's streak until tomorrow: the day
 *    is still going. `current` therefore counts back from today, or from
 *    yesterday when today has not been used yet.
 * 3. Points have one published rule (see POINTS), so the level always has a
 *    visible explanation on screen. A second rule elsewhere would make the
 *    number un-auditable.
 */

/** Points awarded by the ledger. Changing one of these changes every level. */
export const POINTS = {
  run: 10,
  passedCase: 1,
  appliedFix: 25,
} as const;

/** Points needed to reach each level. Index 0 is level 1, so level = index + 1. */
export const LEVEL_FLOORS = [0, 200, 600, 1400, 2800, 5000, 9000] as const;

export type BadgeKey =
  | "first_scan"
  | "green_day"
  | "six_modules"
  | "streak_7"
  | "streak_30"
  | "runs_50"
  | "fixes_10"
  | "clean_sweep";

export interface ProgressDay {
  /** UTC calendar day, `YYYY-MM-DD`. */
  day: string;
  runs: number;
  passed: number;
  failed: number;
}

export interface ProgressInput {
  /** One entry per day that had at least one run, any order. */
  days: ProgressDay[];
  /** Modules that have run at least once, as the engine names them. */
  modulesSeen: string[];
  /** Total runs recorded for the workspace. */
  runs: number;
  passedCases: number;
  fixesApplied: number;
  /** The day of the first run in which every covered module passed, if any. */
  cleanSweepDay: string | null;
  /** Day of the first run, used for the first badge. */
  firstDay: string | null;
  /** Day of the run that completed the set of six modules, if it ever did. */
  sixthModuleDay: string | null;
}

export interface ProgressBadge {
  key: BadgeKey;
  unlocked: boolean;
  /** Day the badge was earned, or null while locked. */
  at: string | null;
  progress: number;
  target: number;
}

export interface ProgressSummary {
  points: number;
  level: { index: number; floor: number; nextAt: number | null; toNext: number };
  streak: {
    current: number;
    best: number;
    todayActive: boolean;
    lastDay: string | null;
    /** Days with a run, oldest first, within the window the caller loaded. */
    days: string[];
  };
  totals: {
    runs: number;
    passedCases: number;
    fixesApplied: number;
    activeDays: number;
  };
  badges: ProgressBadge[];
}

const DAY_MS = 86_400_000;

function dayNumber(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Points and level for a ledger total. Exported so the test can pin the curve. */
export function levelFor(points: number): ProgressSummary["level"] {
  let index = 0;
  for (let cursor = 0; cursor < LEVEL_FLOORS.length; cursor += 1) {
    const threshold = LEVEL_FLOORS[cursor];
    if (threshold !== undefined && points >= threshold) index = cursor;
  }
  const floor = LEVEL_FLOORS[index] ?? 0;
  const nextAt = LEVEL_FLOORS[index + 1] ?? null;
  return {
    index,
    floor,
    nextAt,
    toNext: nextAt === null ? 0 : Math.max(0, nextAt - points),
  };
}

export function computeProgress(input: ProgressInput, now = new Date()): ProgressSummary {
  const days = [...input.days].sort((a, b) => a.day.localeCompare(b.day));
  const daySet = new Set(days.map((entry) => entry.day));
  const today = isoDay(now);
  const todayActive = daySet.has(today);

  // Walking the sorted day list once gives the best streak and the date each
  // milestone was first reached: no second pass, no guessed date.
  let best = 0;
  let running = 0;
  let previous: number | null = null;
  let streakSevenAt: string | null = null;
  let streakThirtyAt: string | null = null;
  let runsAtFifty: string | null = null;
  let runsSoFar = 0;
  let greenDayAt: string | null = null;

  for (const entry of days) {
    const number = dayNumber(entry.day);
    running = previous !== null && number === previous + 1 ? running + 1 : 1;
    previous = number;
    if (running > best) best = running;
    if (running === 7 && streakSevenAt === null) streakSevenAt = entry.day;
    if (running === 30 && streakThirtyAt === null) streakThirtyAt = entry.day;
    runsSoFar += entry.runs;
    if (runsAtFifty === null && runsSoFar >= 50) runsAtFifty = entry.day;
    if (greenDayAt === null && entry.failed === 0 && entry.passed > 0) greenDayAt = entry.day;
  }

  // The current streak walks back from today; a day that has not been used yet
  // still belongs to the streak, so it starts at yesterday instead.
  let current = 0;
  const anchor = todayActive ? dayNumber(today) : dayNumber(today) - 1;
  for (let cursor = anchor; daySet.has(isoDay(new Date(cursor * DAY_MS))); cursor -= 1) {
    current += 1;
  }

  const badges: ProgressBadge[] = [
    {
      key: "first_scan",
      unlocked: input.runs >= 1,
      at: input.firstDay,
      progress: Math.min(1, input.runs),
      target: 1,
    },
    {
      key: "green_day",
      unlocked: greenDayAt !== null,
      at: greenDayAt,
      progress: greenDayAt !== null ? 1 : 0,
      target: 1,
    },
    {
      key: "six_modules",
      unlocked: input.modulesSeen.length >= 6,
      at: input.sixthModuleDay,
      progress: Math.min(6, input.modulesSeen.length),
      target: 6,
    },
    {
      key: "streak_7",
      unlocked: best >= 7,
      at: streakSevenAt,
      progress: Math.min(7, best),
      target: 7,
    },
    {
      key: "streak_30",
      unlocked: best >= 30,
      at: streakThirtyAt,
      progress: Math.min(30, best),
      target: 30,
    },
    {
      key: "runs_50",
      unlocked: input.runs >= 50,
      at: runsAtFifty,
      progress: Math.min(50, input.runs),
      target: 50,
    },
    {
      key: "fixes_10",
      unlocked: input.fixesApplied >= 10,
      at: null,
      progress: Math.min(10, input.fixesApplied),
      target: 10,
    },
    {
      key: "clean_sweep",
      unlocked: input.cleanSweepDay !== null,
      at: input.cleanSweepDay,
      progress: input.cleanSweepDay !== null ? 1 : 0,
      target: 1,
    },
  ];

  const points =
    input.runs * POINTS.run +
    input.passedCases * POINTS.passedCase +
    input.fixesApplied * POINTS.appliedFix;

  return {
    points,
    level: levelFor(points),
    streak: {
      current,
      best,
      todayActive,
      lastDay: days.at(-1)?.day ?? null,
      days: days.map((entry) => entry.day),
    },
    totals: {
      runs: input.runs,
      passedCases: input.passedCases,
      fixesApplied: input.fixesApplied,
      activeDays: days.length,
    },
    badges,
  };
}
