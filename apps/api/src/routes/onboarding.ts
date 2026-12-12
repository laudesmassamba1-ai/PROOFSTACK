import { onboardingEventSchema } from "@proofcore/contracts";
import {
  EXPERIENCE_LEVELS,
  EXPERIENCE_MODES,
  goalForRisk,
  levelForRole,
  ONBOARDING_DEADLINES,
  ONBOARDING_GOALS,
  ONBOARDING_RISKS,
  ONBOARDING_ROLES,
  ONBOARDING_STEPS,
  type OnboardingState,
  onboardingProgress,
  PROJECT_TYPES,
  recommendProfile,
  TEAM_SCALES,
} from "@proofcore/core";
import { Hono } from "hono";
import { z } from "zod";
import { FREE_PREVIEW_LIMIT } from "../free-preview.js";
import { HttpError } from "../http/errors.js";
import { readBody, requireWorkspace } from "../http/guards.js";
import type { AppEnv, Services } from "../http/services.js";
import { buildOnboardingFunnel } from "../onboarding-funnel.js";
import type { OnboardingRecord } from "../store/app-store.js";

/**
 * Workspace onboarding.
 *
 * One endpoint answers where the workspace stands, what it still needs, and which profile
 * its goal maps to. The recommendation comes from the shared registry, so the simple
 * experience and the studio experience run literally the same profile.
 */

const updateSchema = z
  .object({
    experience: z.enum(EXPERIENCE_MODES).optional(),
    projectType: z.enum(PROJECT_TYPES).optional(),
    goal: z.enum(ONBOARDING_GOALS).optional(),
    level: z.enum(EXPERIENCE_LEVELS).optional(),
    target: z.string().trim().min(1).max(2048).optional(),
    teamScale: z.enum(TEAM_SCALES).optional(),
    role: z.enum(ONBOARDING_ROLES).optional(),
    risk: z.enum(ONBOARDING_RISKS).optional(),
    deadline: z.enum(ONBOARDING_DEADLINES).optional(),
  })
  .strict();

function stateOf(record: OnboardingRecord | null): OnboardingState {
  if (!record) {
    return {
      experience: "simple",
      projectType: null,
      goal: null,
      level: null,
      target: null,
      teamScale: null,
      role: null,
      risk: null,
      deadline: null,
      completed: false,
      completedAt: null,
    };
  }
  return {
    experience: record.experience,
    projectType: record.projectType as OnboardingState["projectType"],
    goal: record.goal as OnboardingState["goal"],
    level: record.level as OnboardingState["level"],
    target: record.target,
    teamScale: record.teamScale as OnboardingState["teamScale"],
    role: record.role as OnboardingState["role"],
    risk: record.risk as OnboardingState["risk"],
    deadline: record.deadline as OnboardingState["deadline"],
    completed: record.completed,
    completedAt: record.completedAt,
  };
}

function payload(
  state: OnboardingState,
  freeAnalyses: { used: number; limit: number }
) {
  const progress = onboardingProgress(state);
  const recommendation =
    state.projectType && state.goal
      ? recommendProfile({ projectType: state.projectType, goal: state.goal })
      : null;
  return {
    onboarding: state,
    experience: state.experience,
    steps: ONBOARDING_STEPS[state.experience],
    progress,
    recommendation,
    freeAnalyses,
  };
}

export function onboardingRoutes(services: Services) {
  const app = new Hono<AppEnv>();

  app.get("/onboarding", async (c) => {
    const user = c.get("user");
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    const record = await services.store.getOnboarding(workspace.id);
    return c.json(
      payload(stateOf(record), {
        used: await services.store.countFreePreviews(user.id),
        limit: FREE_PREVIEW_LIMIT,
      })
    );
  });

  /**
   * First-party funnel events.
   *
   * The body is a closed schema: names, steps and plan keys are bounded, and nothing
   * free-form is stored. A failure here must never cost the person a saved answer, so the
   * client sends these fire-and-forget — but the endpoint still refuses an unknown event
   * rather than keeping a row no report can read.
   */
  app.post("/onboarding/events", async (c) => {
    const body = await readBody(c, onboardingEventSchema);
    const { workspace, role } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    if (role === "viewer") {
      throw new HttpError(403, "insufficient_role", "Viewers cannot record onboarding events.");
    }
    await services.store.appendOnboardingEvent({
      workspaceId: workspace.id,
      userId: c.get("user").id,
      sessionId: body.sessionId,
      name: body.name,
      step: body.step ?? null,
      planKey: body.planKey ?? null,
      recommendedKey: body.recommendedKey ?? null,
      period: body.period ?? null,
      currency: body.currency ?? null,
      projectCount: body.projectCount ?? null,
      surface: body.surface ?? null,
    });
    return c.json({ ok: true }, 202);
  });

  /**
   * The funnel for one workspace, over the last 30 days.
   *
   * Owners and admins only: these rows say what a named colleague did during onboarding.
   * The window is fixed rather than a query parameter so two reports read from the same
   * period cannot quietly disagree.
   */
  app.get("/onboarding/metrics", async (c) => {
    const { workspace } = await requireWorkspace(c, services, c.req.query("workspaceId"), [
      "owner",
      "admin",
    ]);
    const windowDays = 30;
    const since = new Date(
      services.clock().getTime() - windowDays * 24 * 60 * 60 * 1000
    ).toISOString();
    const rows = await services.store.listOnboardingEvents(workspace.id, since);
    return c.json(buildOnboardingFunnel(rows, windowDays));
  });

  app.put("/onboarding", async (c) => {
    const body = await readBody(c, updateSchema);
    const user = c.get("user");
    const { workspace, role } = await requireWorkspace(c, services, c.req.query("workspaceId"));
    if (role === "viewer") {
      throw new HttpError(403, "insufficient_role", "Viewers cannot change the onboarding.");
    }
    const current = stateOf(await services.store.getOnboarding(workspace.id));
    // The protocol asks a risk and a role, not the engine's goal and level. Derive the
    // latter here so a stale client cannot store a contradictory pair; an explicit
    // `goal`/`level` is still accepted for older clients and API consumers.
    const goal = body.goal ?? (body.risk ? goalForRisk(body.risk) : current.goal);
    const level = body.level ?? (body.role ? levelForRole(body.role) : current.level);
    const merged: OnboardingState = {
      experience: body.experience ?? current.experience,
      projectType: body.projectType ?? current.projectType,
      goal,
      level,
      target: body.target ?? current.target,
      teamScale: body.teamScale ?? current.teamScale,
      role: body.role ?? current.role,
      risk: body.risk ?? current.risk,
      deadline: body.deadline ?? current.deadline,
      completed: current.completed,
      completedAt: current.completedAt,
    };
    const progress = onboardingProgress(merged);
    const saved = await services.store.saveOnboarding({
      workspaceId: workspace.id,
      experience: merged.experience,
      projectType: merged.projectType,
      goal: merged.goal,
      level: merged.level,
      target: merged.target,
      teamScale: merged.teamScale,
      role: merged.role,
      risk: merged.risk,
      deadline: merged.deadline,
      completed: progress.complete,
      updatedBy: user.id,
      now: services.clock(),
    });
    return c.json(
      payload(stateOf(saved), {
        used: await services.store.countFreePreviews(user.id),
        limit: FREE_PREVIEW_LIMIT,
      })
    );
  });

  return app;
}
