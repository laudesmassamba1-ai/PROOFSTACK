import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setGlobalDispatcher } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deliverWorkspaceEvent, drainWebhooks, WEBHOOK_RETRY_MINUTES } from "../src/outbound.js";
import { publicAgent } from "../src/public-network.js";
import { bootstrap, type Harness } from "./harness.js";

/** Outgoing webhooks: nothing is lost when a receiver is down, and the owner can read why. */
const MINUTE = 60_000;

let h: Harness;
let now: Date;
let answers: number[];
let calls: { id: string; event: string; timestamp: string; signature: string; body: string }[];
let server: ReturnType<typeof createServer>;
let url: string;
let owner: { cookie: string; workspaceId: string };
let hook: { id: string; secret: string };

beforeEach(async () => {
  h = await bootstrap();
  now = new Date();
  (h.services as { clock: () => Date }).clock = () => now;
  answers = [];
  calls = [];
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => {
      calls.push({
        id: String(request.headers["x-proofcore-delivery"]),
        event: String(request.headers["x-proofcore-event"]),
        timestamp: String(request.headers["x-proofcore-timestamp"]),
        signature: String(request.headers["x-proofcore-signature"]),
        body,
      });
      response.writeHead(answers.shift() ?? 200, { location: "http://127.0.0.1/elsewhere" });
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  owner = await h.signUp("owner@example.test");
  const created = await h.request("/api/v1/webhooks", {
    method: "POST",
    cookie: owner.cookie,
    body: JSON.stringify({ workspaceId: owner.workspaceId, url, events: ["run.completed"] }),
  });
  expect(created.status).toBe(201);
  hook = (await created.json()) as typeof hook;
});
afterEach(() => new Promise((resolve) => server.close(resolve)));

const emit = () =>
  deliverWorkspaceEvent(h.services, {
    event: "run.completed",
    workspaceId: owner.workspaceId,
    occurredAt: now.toISOString(),
    data: { runId: "run_1" },
  });
const advance = (minutes: number) => {
  now = new Date(now.getTime() + minutes * MINUTE);
};
const path = (rest: string, workspaceId = owner.workspaceId) =>
  `/api/v1/webhooks/${hook.id}${rest}?workspaceId=${workspaceId}`;
const journal = async () =>
  (
    (await (await h.request(path("/deliveries"), { cookie: owner.cookie })).json()) as {
      items: {
        id: string;
        status: string;
        attempts: number;
        httpStatus: number | null;
        error: string | null;
        nextAttemptAt: string | null;
      }[];
    }
  ).items;

describe("outgoing webhooks", () => {
  it("tries again when the receiver is down, with the same id and a fresh signature", async () => {
    answers = [503, 500];
    await emit();
    expect((await journal())[0]).toMatchObject({ status: "failed", attempts: 1, httpStatus: 503 });
    expect(await drainWebhooks(h.services), "not before its time").toBe(0);
    advance(WEBHOOK_RETRY_MINUTES[0]);
    expect(await drainWebhooks(h.services)).toBe(0);
    advance(WEBHOOK_RETRY_MINUTES[1]);
    expect(await drainWebhooks(h.services)).toBe(1);

    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((call) => call.id)).size).toBe(1);
    expect(new Set(calls.map((call) => call.timestamp)).size).toBe(3);
    for (const call of calls) {
      const digest = createHmac("sha256", hook.secret)
        .update(`${call.timestamp}.${call.body}`)
        .digest("hex");
      expect(call.signature).toBe(`sha256=${digest}`);
      expect((JSON.parse(call.body) as { id: string }).id).toBe(call.id);
    }
    expect((await journal())[0]).toMatchObject({
      status: "delivered",
      attempts: 3,
      nextAttemptAt: null,
    });
  });

  it("gives up after the last try, and at once on 410 or on a redirect", async () => {
    answers = [410];
    await emit();
    answers = [302];
    await emit();
    for (const row of await journal()) {
      expect(row).toMatchObject({ status: "failed", nextAttemptAt: null });
    }
    answers = Array.from({ length: 50 }, () => 500);
    await emit();
    for (let pass = 0; pass < 12; pass += 1) {
      advance(2000);
      await drainWebhooks(h.services);
    }
    expect(calls).toHaveLength(2 + 1 + WEBHOOK_RETRY_MINUTES.length);
  });

  it("delivers once when two passes run together, and recovers a delivery cut by a restart", async () => {
    answers = [500];
    await emit();
    advance(5);
    await Promise.all([drainWebhooks(h.services), drainWebhooks(h.services)]);
    expect(calls).toHaveLength(2);

    answers = [500];
    await emit();
    await h.services.db
      .prepare(
        "UPDATE webhook_deliveries SET status = 'sending', next_attempt_at = NULL, locked_until = ? WHERE status = 'failed'"
      )
      .bind(now.toISOString())
      .run();
    advance(1);
    expect(await drainWebhooks(h.services)).toBe(1);
  });

  it("lets the owner test and send again, and nobody else read or press", async () => {
    const test = await h.request(path("/test"), { method: "POST", cookie: owner.cookie });
    expect(await test.json()).toMatchObject({ delivery: { status: "delivered", httpStatus: 200 } });
    expect(calls[0]?.event).toBe("webhook.test");

    answers = [410];
    await emit();
    const failed = (await journal())[0];
    const retry = path(`/deliveries/${failed?.id}/retry`);
    const again = await h.request(retry, { method: "POST", cookie: owner.cookie });
    expect(await again.json()).toMatchObject({ delivery: { status: "delivered" } });
    expect((await h.request(retry, { method: "POST", cookie: owner.cookie })).status).toBe(409);

    const other = await h.signUp("other@example.test");
    for (const [rest, method] of [
      ["/deliveries", "GET"],
      ["/test", "POST"],
      [`/deliveries/${failed?.id}/retry`, "POST"],
    ] as const) {
      const foreign = await h.request(path(rest), { method, cookie: other.cookie });
      expect(foreign.status, rest).toBe(404);
      const own = await h.request(path(rest, other.workspaceId), { method, cookie: other.cookie });
      expect(own.status, rest).toBe(404);
    }
  });

  it("deletes the journal with the endpoint", async () => {
    await emit();
    await h.request(path(""), { method: "DELETE", cookie: owner.cookie });
    const left = await h.services.db.prepare("SELECT id FROM webhook_deliveries").all();
    expect(left).toHaveLength(0);
  });

  // Last in the file: the dispatcher is the one the production server installs.
  it("cannot reach a private address through a name, with the production connector", async () => {
    setGlobalDispatcher(
      publicAgent(((_host: string, _options: unknown, done: CallableFunction) =>
        done(null, [{ address: "127.0.0.1", family: 4 }])) as never)
    );
    await h.services.db
      .prepare("UPDATE workspace_webhooks SET url = ?")
      .bind(url.replace("127.0.0.1", "hooks.example.com"))
      .run();
    await emit();
    expect(calls).toHaveLength(0);
    expect((await journal())[0]).toMatchObject({ status: "failed", httpStatus: null });
  });
});
