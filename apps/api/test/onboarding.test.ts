import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { readConfig } from "../src/env.js";

/**
 * Onboarding: one workspace, one answer, and the profile recommendation comes from the
 * same registry the analyses use.
 */

const PASSWORD = "correct horse battery";
const ENV = { NODE_ENV: "test", ADMIN_EMAILS: "ops@example.com" };

async function bootstrap() {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  const built = createApp({ db, env: ENV });
  const config = readConfig(ENV);
  return {
    services: built.services,
    request: (path: string, init: RequestInit = {}) =>
      built.app.request(`http://localhost${path}`, {
        ...init,
        headers: { "content-type": "application/json", origin: config.webOrigin, ...init.headers },
      }),
    close: async () => db.close(),
  };
}

type Harness = Awaited<ReturnType<typeof bootstrap>>;
let harness: Harness;
beforeEach(async () => {
  harness = await bootstrap();
});
afterEach(async () => {
  await harness.close();
});

async function signUp(
  email: string
): Promise<{ cookie: string; workspaceId: string; userId: string }> {
  const response = await harness.request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password: PASSWORD, name: "Tester" }),
  });
  expect(response.status).toBe(201);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const session = (await (
    await harness.request("/api/auth/session", { headers: { cookie } })
  ).json()) as { workspaceId: string; user: { id: string } };
  return { cookie, workspaceId: session.workspaceId, userId: session.user.id };
}

interface OnboardingBody {
  experience: string;
  steps: string[];
  onboarding: {
    completed: boolean;
    target: string | null;
    goal: string | null;
    level: string | null;
    teamScale: string | null;
    role: string | null;
    risk: string | null;
    deadline: string | null;
  };
  progress: { filled: number; total: number; next: string | null; complete: boolean };
  recommendation: { profile: { id: string } | null; modules: string[] } | null;
  freeAnalyses: { used: number; limit: number };
}

interface FunnelBody {
  sessions: number;
  screens: { step: string; viewed: number; completed: number; dropOff: number }[];
  plans: {
    recommended: number;
    selected: number;
    acceptedRecommended: number;
    acceptanceRate: number | null;
    dismissed: number;
    checkoutStarted: number;
    paid: number;
  };
  paywall: {
    shown: number;
    upgradeClicked: number;
    trialStarted: number;
    converted: number;
    conversionRate: number | null;
  };
  windowDays: number;
}

async function recordEvent(
  auth: { cookie: string; workspaceId: string },
  body: Record<string, unknown>
): Promise<Response> {
  return harness.request(`/api/v1/onboarding/events?workspaceId=${auth.workspaceId}`, {
    method: "POST",
    headers: { cookie: auth.cookie },
    body: JSON.stringify(body),
  });
}

async function funnelOf(auth: { cookie: string; workspaceId: string }): Promise<FunnelBody> {
  const response = await harness.request(
    `/api/v1/onboarding/metrics?workspaceId=${auth.workspaceId}`,
    { headers: { cookie: auth.cookie } }
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as FunnelBody;
}

describe("onboarding instrumentation", () => {
  const session = "3f6a1c2e-visit-a";

  it("keeps a screen at zero drop-off only when it was also completed", async () => {
    const auth = await signUp("funnel@example.com");
    await recordEvent(auth, { name: "screen_viewed", sessionId: session, step: "workspace" });
    await recordEvent(auth, { name: "screen_completed", sessionId: session, step: "workspace" });
    await recordEvent(auth, { name: "screen_viewed", sessionId: session, step: "profile" });

    const funnel = await funnelOf(auth);
    expect(funnel.sessions).toBe(1);
    expect(funnel.screens.find((row) => row.step === "workspace")).toMatchObject({
      viewed: 1,
      completed: 1,
      dropOff: 0,
    });
    expect(funnel.screens.find((row) => row.step === "profile")).toMatchObject({
      viewed: 1,
      completed: 0,
      dropOff: 1,
    });
    // Every screen of the seven-step protocol is reported, including the ones nobody
    // reached: a screen missing from the report is a screen whose drop-off is invisible.
    expect(funnel.screens).toHaveLength(7);
  });

  it("counts a plan as accepted only when the recommended key was the one chosen", async () => {
    const auth = await signUp("accept@example.com");
    await recordEvent(auth, {
      name: "plan_recommended",
      sessionId: session,
      step: "plan",
      recommendedKey: "developer",
      projectCount: 2,
    });
    await recordEvent(auth, {
      name: "plan_selected",
      sessionId: session,
      step: "plan",
      planKey: "developer",
      recommendedKey: "developer",
      period: "monthly",
      currency: "USD",
    });
    await recordEvent(auth, { name: "checkout_started", sessionId: session, planKey: "developer" });

    // A second visit chose a different plan: it counts as a selection, not an acceptance.
    await recordEvent(auth, {
      name: "plan_recommended",
      sessionId: "other-visit",
      step: "plan",
      recommendedKey: "developer",
    });
    await recordEvent(auth, {
      name: "plan_selected",
      sessionId: "other-visit",
      step: "plan",
      planKey: "studio",
      recommendedKey: "developer",
      period: "yearly",
      currency: "XOF",
    });
    await recordEvent(auth, { name: "payment_verified", sessionId: session, planKey: "developer" });

    const funnel = await funnelOf(auth);
    expect(funnel.plans).toMatchObject({
      recommended: 2,
      selected: 2,
      acceptedRecommended: 1,
      acceptanceRate: 50,
      checkoutStarted: 1,
      paid: 1,
    });
  });

  it("refuses an event or a step it cannot report on", async () => {
    const auth = await signUp("unknown@example.com");
    const badName = await recordEvent(auth, {
      name: "user_clicked_everything",
      sessionId: session,
    });
    expect(badName.status).toBe(400);
    const badStep = await recordEvent(auth, {
      name: "screen_viewed",
      sessionId: session,
      step: "checkout-secret",
    });
    expect(badStep.status).toBe(400);
    const freeText = await recordEvent(auth, {
      name: "screen_viewed",
      sessionId: session,
      step: "plan",
      email: "leak@example.com",
    });
    expect(freeText.status).toBe(400);
  });

  it("never mixes two workspaces", async () => {
    const first = await signUp("first@example.com");
    const second = await signUp("second@example.com");
    await recordEvent(first, { name: "screen_viewed", sessionId: session, step: "workspace" });
    expect((await funnelOf(first)).sessions).toBe(1);
    expect((await funnelOf(second)).sessions).toBe(0);
  });

  it("requires a session to record or read the funnel", async () => {
    const auth = await signUp("anon@example.com");
    const write = await harness.request(
      `/api/v1/onboarding/events?workspaceId=${auth.workspaceId}`,
      { method: "POST", body: JSON.stringify({ name: "screen_viewed", sessionId: session }) }
    );
    expect(write.status).toBe(401);
    const read = await harness.request(
      `/api/v1/onboarding/metrics?workspaceId=${auth.workspaceId}`
    );
    expect(read.status).toBe(401);
  });
});

describe("workspace onboarding", () => {
  it("starts simple, empty, and honest about what is missing", async () => {
    const auth = await signUp("new@example.com");
    const response = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      headers: { cookie: auth.cookie },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as OnboardingBody;
    expect(body.experience).toBe("simple");
    expect(body.progress).toMatchObject({ filled: 0, next: "projectType", complete: false });
    expect(body.recommendation).toBeNull();
    expect(body.steps).toHaveLength(3);
  });

  it("recommends nothing until both the project type and the goal are known", async () => {
    const auth = await signUp("half@example.com");
    const partial = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({ projectType: "shop" }),
    });
    expect(partial.status).toBe(200);
    const partialBody = (await partial.json()) as OnboardingBody;
    expect(partialBody.recommendation).toBeNull();
    expect(partialBody.progress.next).toBe("goal");
  });

  it("completes with the profile that answers the goal", async () => {
    const auth = await signUp("done@example.com");
    const response = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({
        projectType: "shop",
        goal: "conversion",
        level: "beginner",
        target: "https://shop.example",
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const body = (await response.json()) as OnboardingBody;
    expect(body.progress.complete).toBe(true);
    expect(body.onboarding.completed).toBe(true);
    expect(body.recommendation?.profile?.id).toBe("conversion");
    expect(body.recommendation?.modules.length).toBeGreaterThan(0);
  });

  it("derives the engine's goal and level from the protocol's risk and role", async () => {
    const auth = await signUp("protocol@example.com");
    await harness.services.store.createPageAudit({
      id: "aud_free_protocol",
      workspaceId: auth.workspaceId,
      createdBy: auth.userId,
      url: "https://shop.example/",
      finalUrl: "https://shop.example/",
      status: 200,
      durationMs: 900,
      worstVerdict: "pass",
      failed: 0,
      warnings: 0,
      payload: JSON.stringify({ findings: [] }),
      ownership: "unproven",
      redacted: true,
      freePreview: true,
    });
    const response = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({
        projectType: "site",
        target: "https://shop.example",
        teamScale: "team",
        role: "quality",
        risk: "data",
        deadline: "month",
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const body = (await response.json()) as OnboardingBody;
    // The client sends the protocol's words; the stored profile still gets the engine's.
    expect(body.onboarding.goal).toBe("security");
    expect(body.onboarding.level).toBe("expert");
    expect(body.onboarding.teamScale).toBe("team");
    expect(body.onboarding.role).toBe("quality");
    expect(body.onboarding.risk).toBe("data");
    expect(body.onboarding.deadline).toBe("month");
    expect(body.freeAnalyses).toEqual({ used: 1, limit: 2 });
  });

  it("still accepts an explicit goal and level from an older client", async () => {
    const auth = await signUp("legacy-client@example.com");
    const response = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({
        projectType: "shop",
        goal: "conversion",
        level: "beginner",
        target: "https://shop.example",
      }),
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const body = (await response.json()) as OnboardingBody;
    expect(body.onboarding.goal).toBe("conversion");
    expect(body.onboarding.level).toBe("beginner");
  });

  it("switches to studio without losing the answers already given", async () => {
    const auth = await signUp("studio@example.com");
    await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({
        projectType: "shop",
        goal: "conversion",
        level: "expert",
        target: "https://shop.example",
      }),
    });
    const switched = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({ experience: "studio" }),
    });
    const body = (await switched.json()) as OnboardingBody;
    expect(body.experience).toBe("studio");
    expect(body.steps).toHaveLength(6);
    expect(body.onboarding.target).toBe("https://shop.example");
    expect(body.progress.complete).toBe(true);
  });

  it("rejects an unknown goal instead of silently ignoring it", async () => {
    const auth = await signUp("bad@example.com");
    const response = await harness.request(`/api/v1/onboarding?workspaceId=${auth.workspaceId}`, {
      method: "PUT",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({ goal: "make_money" }),
    });
    expect(response.status).toBe(400);
  });
});

/**
 * The wall, measured on its own surface.
 *
 * Onboarding screens and paywall walls share one table and one reader, so the risk is not
 * that the wall goes unmeasured — it is that the two get mixed and both reports become
 * wrong. These tests pin the separation, the denominator, and the rule that a conversion
 * rate is null rather than zero when nobody was asked.
 */
describe("paywall funnel", () => {
  const wall = "paywall-visit-a";

  it("counts a wall on its own surface, never as an onboarding screen", async () => {
    const auth = await signUp("wall@example.com");

    // Two distinct visits: one walked an onboarding screen, the other only hit the wall.
    // Distinct session ids are what makes the separation observable — with one shared id
    // the two reports would agree by accident and the test would prove nothing.
    await recordEvent(auth, { name: "screen_viewed", sessionId: wall, step: "workspace" });
    await recordEvent(auth, {
      name: "paywall_shown",
      sessionId: "wall-visit-b",
      surface: "paywall",
      recommendedKey: "developer",
    });

    const funnel = await funnelOf(auth);

    // The onboarding report counts one session: the wall visit is not one of its own.
    expect(funnel.sessions).toBe(1);
    expect(funnel.screens.find((row) => row.step === "workspace")).toMatchObject({
      viewed: 1,
      completed: 0,
    });
    // Every onboarding screen stays at zero: the wall is not one of them.
    expect(funnel.screens.reduce((sum, row) => sum + row.viewed, 0)).toBe(1);

    // The wall report sees the wall.
    expect(funnel.paywall.shown).toBe(1);
    expect(funnel.paywall.converted).toBe(0);
  });

  it("reports a null conversion rate when the wall was never shown", async () => {
    const auth = await signUp("nowall@example.com");
    await recordEvent(auth, { name: "screen_viewed", sessionId: wall, step: "workspace" });

    const funnel = await funnelOf(auth);
    expect(funnel.paywall.shown).toBe(0);
    // Zero would read as "nobody converts"; the truth is "nobody was asked".
    expect(funnel.paywall.conversionRate).toBeNull();
  });

  it("counts a session once even when it took both ways out", async () => {
    const auth = await signUp("both@example.com");
    await recordEvent(auth, {
      name: "paywall_shown",
      sessionId: wall,
      surface: "paywall",
    });
    await recordEvent(auth, {
      name: "upgrade_clicked",
      sessionId: wall,
      surface: "paywall",
      planKey: "developer",
    });
    await recordEvent(auth, {
      name: "trial_started",
      sessionId: wall,
      surface: "paywall",
      planKey: "developer",
    });

    const funnel = await funnelOf(auth);
    expect(funnel.paywall.shown).toBe(1);
    expect(funnel.paywall.upgradeClicked).toBe(1);
    expect(funnel.paywall.trialStarted).toBe(1);
    // One person, one conversion: a rate above 100% would be nonsense.
    expect(funnel.paywall.converted).toBe(1);
    expect(funnel.paywall.conversionRate).toBe(100);
  });

  it("computes the rate against the sessions that saw the wall", async () => {
    const auth = await signUp("rate@example.com");
    // Four visits hit the wall; one started a trial.
    // Session ids are at least 8 characters: a 2-character id is refused by the schema.
    for (const visit of ["visit-a1", "visit-a2", "visit-a3", "visit-a4"]) {
      await recordEvent(auth, { name: "paywall_shown", sessionId: visit, surface: "paywall" });
    }
    await recordEvent(auth, {
      name: "trial_started",
      sessionId: "visit-a2",
      surface: "paywall",
      planKey: "developer",
    });

    const funnel = await funnelOf(auth);
    expect(funnel.paywall.shown).toBe(4);
    expect(funnel.paywall.trialStarted).toBe(1);
    expect(funnel.paywall.conversionRate).toBe(25);
  });

  it("keeps a row with no surface as an onboarding row", async () => {
    const auth = await signUp("legacy@example.com");
    // Rows written before the column existed carry no surface. They are onboarding
    // rows, which is what the only writer at the time produced.
    await recordEvent(auth, { name: "screen_viewed", sessionId: wall, step: "profile" });

    const funnel = await funnelOf(auth);
    expect(funnel.screens.find((row) => row.step === "profile")?.viewed).toBe(1);
    expect(funnel.paywall.shown).toBe(0);
  });

  it("refuses an unknown surface instead of storing it", async () => {
    const auth = await signUp("badsurface@example.com");
    const response = await recordEvent(auth, {
      name: "paywall_shown",
      sessionId: wall,
      surface: "somewhere-else",
    });
    expect(response.status).toBe(400);
  });
});

/**
 * Who may read the funnel.
 *
 * These rows say what named colleagues did during onboarding and at the wall, so the
 * reader is restricted to owners and admins. A member of the same workspace is the case
 * that matters: not a stranger (they cannot even name the workspace) but a colleague
 * whose role does not include reading other people's behaviour.
 */
/** The user row of an account that just signed up. Failing here is clearer than a `!`. */
async function userIdOf(email: string): Promise<string> {
  const user = await harness.services.store.findUserByNormalizedEmail(email);
  if (!user) throw new Error(`no user for ${email}`);
  return user.id;
}

describe("funnel access", () => {
  it("refuses a plain member of the same workspace", async () => {
    const owner = await signUp("owner-role@example.com");
    const member = await signUp("member-role@example.com");

    // Put the second account in the owner's workspace with the member role, which is
    // what an accepted invitation produces.
    await harness.services.store.addWorkspaceMember({
      workspaceId: owner.workspaceId,
      userId: await userIdOf("member-role@example.com"),
      role: "member",
    });

    const response = await harness.request(
      `/api/v1/onboarding/metrics?workspaceId=${owner.workspaceId}`,
      { headers: { cookie: member.cookie } }
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("insufficient_role");
  });

  it("refuses a viewer too, and allows an admin", async () => {
    const owner = await signUp("owner-viewer@example.com");
    const viewer = await signUp("viewer-role@example.com");
    const admin = await signUp("admin-role@example.com");

    const viewerUserId = await userIdOf("viewer-role@example.com");
    const adminUserId = await userIdOf("admin-role@example.com");
    await harness.services.store.addWorkspaceMember({
      workspaceId: owner.workspaceId,
      userId: viewerUserId,
      role: "viewer",
    });
    await harness.services.store.addWorkspaceMember({
      workspaceId: owner.workspaceId,
      userId: adminUserId,
      role: "admin",
    });

    const viewerResponse = await harness.request(
      `/api/v1/onboarding/metrics?workspaceId=${owner.workspaceId}`,
      { headers: { cookie: viewer.cookie } }
    );
    expect(viewerResponse.status).toBe(403);

    const adminResponse = await harness.request(
      `/api/v1/onboarding/metrics?workspaceId=${owner.workspaceId}`,
      { headers: { cookie: admin.cookie } }
    );
    expect(adminResponse.status, await adminResponse.clone().text()).toBe(200);
    const funnel = (await adminResponse.json()) as FunnelBody;
    expect(funnel.paywall).toBeDefined();
  });

  it("refuses a viewer who tries to record a wall event", async () => {
    const owner = await signUp("owner-rec@example.com");
    const viewer = await signUp("viewer-rec@example.com");
    const viewerUserId = await userIdOf("viewer-rec@example.com");
    await harness.services.store.addWorkspaceMember({
      workspaceId: owner.workspaceId,
      userId: viewerUserId,
      role: "viewer",
    });

    const response = await harness.request(
      `/api/v1/onboarding/events?workspaceId=${owner.workspaceId}`,
      {
        method: "POST",
        headers: { cookie: viewer.cookie },
        body: JSON.stringify({
          name: "paywall_shown",
          sessionId: "viewer-visit",
          surface: "paywall",
        }),
      }
    );
    expect(response.status).toBe(403);
  });
});
