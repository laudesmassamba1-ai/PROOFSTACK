import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { readConfig } from "../src/env.js";

/**
 * The trial route.
 *
 * `plan.trialDays` (14) and `CheckoutService.startTrial` both existed before any route
 * exposed them, which made the trial a number in a catalogue nobody could act on. These
 * tests pin the three properties that make it honest rather than a marketing device:
 *
 *   1. it grants real access, resolved through the same entitlements code as a paid plan;
 *   2. it is once per workspace, ever — a second call refuses instead of extending;
 *   3. it refuses a plan that offers no trial, and a workspace that already has access.
 *
 * The last one matters most: a trial route that fires on an already-entitled workspace
 * would let someone reset their own clock by asking twice.
 */

const PASSWORD = "correct horse battery";
const ENV = { NODE_ENV: "test", ADMIN_EMAILS: "ops@example.com" };

async function bootstrap() {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  const built = createApp({ db, env: ENV });
  const config = readConfig(ENV);
  return {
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

async function signUp(email: string): Promise<{ cookie: string; workspaceId: string }> {
  const response = await harness.request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password: PASSWORD, name: "Tester" }),
  });
  expect(response.status).toBe(201);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  const session = (await (
    await harness.request("/api/auth/session", { headers: { cookie } })
  ).json()) as { workspaceId: string };
  return { cookie, workspaceId: session.workspaceId };
}

function startTrial(
  auth: { cookie: string; workspaceId: string },
  planKey = "developer"
): Promise<Response> {
  return harness.request("/api/v1/billing/trial", {
    method: "POST",
    headers: { cookie: auth.cookie },
    body: JSON.stringify({ workspaceId: auth.workspaceId, planKey }),
  });
}

async function billingOf(auth: { cookie: string; workspaceId: string }) {
  const response = await harness.request(`/api/v1/billing?workspaceId=${auth.workspaceId}`, {
    headers: { cookie: auth.cookie },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()) as {
    subscription: {
      planKey: string;
      state: string;
      entitled: boolean;
      accessEndsAt: string | null;
    };
    entitlements: Record<string, number | boolean>;
  };
}

describe("POST /billing/trial", () => {
  it("grants real access, resolved like a paid plan", async () => {
    const auth = await signUp("trial@example.com");

    // Before: the free baseline, one project, five runs.
    const before = await billingOf(auth);
    expect(before.subscription.entitled).toBe(false);
    expect(before.entitlements.project_limit).toBe(1);

    const response = await startTrial(auth);
    expect(response.status, await response.clone().text()).toBe(201);
    const body = (await response.json()) as {
      subscription: { planKey: string; state: string; trialEndsAt: string };
      trialDays: number;
    };
    expect(body.subscription.state).toBe("TRIALING");
    expect(body.subscription.planKey).toBe("developer");
    expect(body.trialDays).toBe(14);
    expect(body.subscription.trialEndsAt).not.toBeNull();

    // After: the paid entitlements, through the same resolver every gate uses.
    const after = await billingOf(auth);
    expect(after.subscription.entitled).toBe(true);
    expect(after.subscription.state).toBe("TRIALING");
    expect(after.entitlements.project_limit).toBe(10);
    expect(after.subscription.accessEndsAt).not.toBeNull();
  });

  it("refuses a second trial instead of extending the first", async () => {
    const auth = await signUp("twice@example.com");
    expect((await startTrial(auth)).status).toBe(201);

    const second = await startTrial(auth);
    // Already entitled is the first refusal: the workspace has access right now.
    expect(second.status).toBe(409);
    const body = (await second.json()) as { error: { code: string } };
    expect(["already_subscribed", "trial_already_used"]).toContain(body.error.code);
  });

  it("refuses a second trial after the first one lapsed", async () => {
    const auth = await signUp("lapsed@example.com");
    expect((await startTrial(auth)).status).toBe(201);

    // The engine's rule is "one trial per workspace, ever", so a lapsed trial must not
    // be re-grantable. Cancelling the subscription is how a lapsed trial looks here.
    const cancel = await harness.request("/api/v1/billing/cancel", {
      method: "POST",
      headers: { cookie: auth.cookie },
      body: JSON.stringify({ workspaceId: auth.workspaceId, atPeriodEnd: false }),
    });
    expect(cancel.status, await cancel.clone().text()).toBe(200);

    const again = await startTrial(auth);
    expect(again.status).toBe(409);
    const body = (await again.json()) as { error: { code: string } };
    expect(body.error.code).toBe("trial_already_used");
  });

  it("refuses a plan that is not in the catalogue", async () => {
    const auth = await signUp("unknown@example.com");
    const response = await startTrial(auth, "plan-qui-n-existe-pas");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("unknown_plan");
  });

  it("refuses a workspace the caller does not own", async () => {
    const owner = await signUp("owner@example.com");
    const stranger = await signUp("stranger@example.com");

    // The stranger names the owner's workspace: the guard must refuse, not grant.
    const response = await harness.request("/api/v1/billing/trial", {
      method: "POST",
      headers: { cookie: stranger.cookie },
      body: JSON.stringify({ workspaceId: owner.workspaceId, planKey: "developer" }),
    });
    expect(response.status).toBeGreaterThanOrEqual(403);

    // And the owner's workspace is untouched by the attempt.
    const ownerBilling = await billingOf(owner);
    expect(ownerBilling.subscription.entitled).toBe(false);
  });
});
