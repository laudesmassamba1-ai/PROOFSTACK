import { beforeEach, describe, expect, it } from "vitest";
import { computeProgress, LEVEL_FLOORS, levelFor, POINTS } from "../src/progress.js";
import { type Harness, json, paidWorkspace, sampleRun, uploadBody } from "./harness.js";

/**
 * Progression, proven twice.
 *
 * The first block pins the accounting: what a streak is, where a level starts,
 * which badge opens on which day. Those are the rules a screen shows, so they
 * are tested without a database.
 *
 * The second block proves the route reads the workspace's real runs and that an
 * empty workspace gets zeros — not a demo streak. A progression system that
 * invents activity would be the one dishonest thing this product cannot ship.
 */

const day = (offset: number, runs = 1, passed = 3, failed = 0) => ({
  day: new Date(Date.UTC(2026, 11, 12) - offset * 86_400_000).toISOString().slice(0, 10),
  runs,
  passed,
  failed,
});

const emptyInput = {
  days: [],
  modulesSeen: [],
  runs: 0,
  passedCases: 0,
  fixesApplied: 0,
  cleanSweepDay: null,
  firstDay: null,
  sixthModuleDay: null,
};

describe("progress accounting", () => {
  const now = new Date("2026-12-12T10:00:00.000Z");

  it("counts a streak backwards from today and keeps it alive until tomorrow", () => {
    const withToday = computeProgress({ ...emptyInput, days: [day(0), day(1), day(2)] }, now);
    expect(withToday.streak.current).toBe(3);
    expect(withToday.streak.todayActive).toBe(true);

    // Today has no run yet: the streak still counts yesterday's, because the day
    // is not over. Losing it at midnight would punish a user who works later.
    const withoutToday = computeProgress({ ...emptyInput, days: [day(1), day(2), day(4)] }, now);
    expect(withoutToday.streak.current).toBe(2);
    expect(withoutToday.streak.todayActive).toBe(false);

    const broken = computeProgress({ ...emptyInput, days: [day(3), day(4)] }, now);
    expect(broken.streak.current).toBe(0);
    expect(broken.streak.best).toBe(2);
  });

  it("scores a day with a failing run as a day of work", () => {
    const progress = computeProgress(
      { ...emptyInput, days: [day(0, 1, 0, 4), day(1)] },
      now
    );
    expect(progress.streak.current).toBe(2);
    expect(progress.totals.activeDays).toBe(2);
  });

  it("awards points from one published rule and has no gap between levels", () => {
    const progress = computeProgress(
      { ...emptyInput, runs: 4, passedCases: 10, fixesApplied: 1 },
      now
    );
    expect(progress.points).toBe(4 * POINTS.run + 10 * POINTS.passedCase + POINTS.appliedFix);
    expect(progress.points).toBe(75);

    for (let index = 1; index < LEVEL_FLOORS.length; index += 1) {
      const atFloor = levelFor(LEVEL_FLOORS[index]);
      expect(atFloor.index).toBe(index);
      expect(atFloor.floor).toBe(LEVEL_FLOORS[index]);
      // One point below the floor, the level is still the previous one.
      expect(levelFor(LEVEL_FLOORS[index] - 1).index).toBe(index - 1);
    }
    expect(levelFor(LEVEL_FLOORS.at(-1) as number).nextAt).toBeNull();
    expect(levelFor(LEVEL_FLOORS.at(-1) as number).toNext).toBe(0);
  });

  it("opens each badge on the day its condition was first reached", () => {
    const week = [0, 1, 2, 3, 4, 5, 6].map((offset) => day(offset));
    const progress = computeProgress(
      {
        ...emptyInput,
        days: week,
        runs: 7,
        passedCases: 21,
        modulesSeen: ["world", "flow", "exit", "fail", "clean", "offense"],
        firstDay: week.at(-1)?.day ?? null,
        sixthModuleDay: week[3].day,
        cleanSweepDay: week[2].day,
      },
      now
    );
    const byKey = Object.fromEntries(progress.badges.map((badge) => [badge.key, badge]));
    expect(byKey.first_scan.unlocked).toBe(true);
    expect(byKey.streak_7.unlocked).toBe(true);
    expect(byKey.streak_7.at).toBe(day(0).day);
    expect(byKey.streak_30.unlocked).toBe(false);
    expect(byKey.streak_30.progress).toBe(7);
    expect(byKey.streak_30.target).toBe(30);
    expect(byKey.six_modules.at).toBe(week[3].day);
    expect(byKey.clean_sweep.at).toBe(week[2].day);
    expect(byKey.runs_50.unlocked).toBe(false);
    expect(byKey.fixes_10.progress).toBe(0);
  });
});

describe("GET /api/v1/progress", () => {
  let h: Harness;
  let paid: Awaited<ReturnType<typeof paidWorkspace>>;

  beforeEach(async () => {
    h = (await import("./harness.js")).harness();
    await (await import("../src/db/d1.js")).migrate(
      h.services.db,
      (await import("../src/db/node-sqlite.js")).migrationFiles()
    );
    paid = await paidWorkspace(h);
  });

  it("is empty, not fake, for a workspace that never ran anything", async () => {
    const response = await h.request(
      `/api/v1/progress?workspaceId=${paid.workspaceId}`,
      { cookie: paid.cookie }
    );
    expect(response.status).toBe(200);
    const body = await json<{
      points: number;
      streak: { current: number; best: number };
      level: { index: number };
      totals: { runs: number };
      badges: { key: string; unlocked: boolean }[];
    }>(response);
    expect(body.points).toBe(0);
    expect(body.totals.runs).toBe(0);
    expect(body.streak.current).toBe(0);
    expect(body.level.index).toBe(0);
    expect(body.badges.every((badge) => !badge.unlocked)).toBe(true);
  });

  it("counts the runs the workspace uploaded, and their passed cases", async () => {
    for (let index = 0; index < 3; index += 1) {
      const run = sampleRun({
        id: `run_progress_${index}`,
        projectId: paid.projectId,
        workspaceId: paid.workspaceId,
        status: index === 2 ? "FAILED" : "COMPLETED",
      });
      const started = new Date(Date.UTC(2026, 11, 12 - index, 9, 0, 0)).toISOString();
      run.startedAt = started;
      run.endedAt = started;
      for (const moduleRun of run.moduleRuns) {
        moduleRun.startedAt = started;
        moduleRun.endedAt = started;
      }
      const response = await h.request("/v1/runs", {
        method: "POST",
        headers: {
          authorization: `Bearer ${paid.token}`,
          "idempotency-key": `idem-progress-${index}`,
        },
        body: uploadBody(run),
      });
      expect(response.status, await response.clone().text()).toBe(201);
    }

    const response = await h.request(`/api/v1/progress?workspaceId=${paid.workspaceId}`, {
      cookie: paid.cookie,
    });
    expect(response.status).toBe(200);
    const body = await json<{
      points: number;
      totals: { runs: number; passedCases: number; activeDays: number };
      streak: { current: number; best: number; days: string[] };
      badges: { key: string; unlocked: boolean }[];
    }>(response);
    expect(body.totals.runs).toBe(3);
    expect(body.totals.passedCases).toBe(2);
    expect(body.points).toBe(3 * POINTS.run + 2 * POINTS.passedCase);
    expect(body.streak.days).toHaveLength(3);
    expect(body.streak.best).toBeGreaterThanOrEqual(3);
    expect(body.badges.find((badge) => badge.key === "first_scan")?.unlocked).toBe(true);
  });
});
