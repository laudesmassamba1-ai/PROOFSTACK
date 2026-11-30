import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { AgentAction, AgentView } from "../src/browser-agent.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import type { Services } from "../src/http/services.js";

/**
 * A panel session and an assistant session are the same browser.
 *
 * The Node server has no Cloudflare binding: the panel must fall back to the local agent,
 * read the same session the assistant drives, and hand control back and forth explicitly.
 */

const ENV = {
  NODE_ENV: "test",
  WEB_ORIGIN: "http://localhost:5173",
  API_ORIGIN: "http://localhost:8787",
};

function fakeView(controller: "ai" | "user"): AgentView {
  return {
    sessionId: "bas_shared",
    url: "https://example.com/",
    title: "Shared",
    text: "Shared page",
    elements: [],
    engine: "local-chromium",
    controller,
  };
}

async function bootstrap() {
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  const built = createApp({ db, env: ENV });
  const calls: { method: string; action?: AgentAction; actor?: string }[] = [];
  let controller: "ai" | "user" = "user";
  const agent = {
    async open() {
      calls.push({ method: "open" });
      controller = "user";
      return fakeView(controller);
    },
    async act(input: { action: AgentAction; actor?: "ai" | "user" }) {
      calls.push({ method: "act", action: input.action, actor: input.actor });
      if (input.actor === "user") controller = "user";
      if (input.actor === "ai" && controller === "user") {
        throw new Error("browser_control_user");
      }
      return fakeView(controller);
    },
    async read() {
      calls.push({ method: "read" });
      return fakeView(controller);
    },
    async control(input: { controller: "ai" | "user" }) {
      calls.push({ method: "control" });
      controller = input.controller;
    },
    async close() {
      calls.push({ method: "close" });
    },
  };
  built.services.browserAgent = agent as unknown as NonNullable<Services["browserAgent"]>;

  const request = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set("cookie", init.cookie);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    return built.app.request(path, { ...init, headers });
  };
  const signUp = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({
      email: "shared-browser@example.com",
      password: "correct horse battery",
      name: "Owner",
    }),
  });
  expect(signUp.status).toBe(201);
  const cookie = (signUp.headers.get("set-cookie") ?? "").split(";")[0];
  const body = (await signUp.json()) as { workspace: { id: string } };
  return { request, cookie, workspaceId: body.workspace.id, calls };
}

afterEach(() => {
  // Each harness owns an in-memory database; nothing global to reset.
});

describe("shared browser panel", () => {
  it("opens, reads, acts and hands control through the local agent", async () => {
    const { request, cookie, workspaceId, calls } = await bootstrap();
    const started = await request("/api/v1/browser/session", {
      method: "POST",
      cookie,
      body: JSON.stringify({ workspaceId, url: "https://example.com/" }),
    });
    expect(started.status).toBe(200);
    const session = (await started.json()) as { sessionId: string; controller: string };
    expect(session.sessionId).toBe("bas_shared");
    expect(session.controller).toBe("user");

    const attached = await request("/api/v1/browser/attach", {
      method: "POST",
      cookie,
      body: JSON.stringify({ sessionId: session.sessionId }),
    });
    expect(attached.status).toBe(200);
    expect(((await attached.json()) as { controller: string }).controller).toBe("user");

    const read = await request("/api/v1/browser/read", {
      method: "POST",
      cookie,
      body: JSON.stringify({ sessionId: session.sessionId }),
    });
    expect(read.status).toBe(200);

    const acted = await request("/api/v1/browser/action", {
      method: "POST",
      cookie,
      body: JSON.stringify({
        sessionId: session.sessionId,
        action: { kind: "click", x: 10, y: 20 },
      }),
    });
    expect(acted.status).toBe(200);
    expect(calls.find((call) => call.method === "act")?.actor).toBe("user");
    expect(calls.find((call) => call.method === "act")?.action).toEqual({
      kind: "click",
      x: 10,
      y: 20,
    });

    const back = await request("/api/v1/browser/control", {
      method: "POST",
      cookie,
      body: JSON.stringify({ sessionId: session.sessionId, controller: "ai" }),
    });
    expect(back.status).toBe(200);

    const closed = await request("/api/v1/browser/close", {
      method: "POST",
      cookie,
      body: JSON.stringify({ sessionId: session.sessionId }),
    });
    expect(closed.status).toBe(200);
    expect(calls.map((call) => call.method)).toEqual([
      "open",
      "read",
      "read",
      "act",
      "control",
      "close",
    ]);
  });
});
