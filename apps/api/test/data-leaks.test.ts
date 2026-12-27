import { beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrap, type Harness, json } from "./harness.js";

/**
 * What one person must never obtain from another.
 *
 * Each case below was reproduced against the real routes before it was fixed.
 */
type Account = { cookie: string; workspaceId: string; userId: string };

describe("the operations console", () => {
  it("does not open for an address nobody has confirmed", async () => {
    const h = await bootstrap({ ADMIN_EMAILS: "boss@example.com" });
    // The allowlisted address has no account yet: a stranger takes it.
    const stranger = await h.signUp("boss@example.com");
    const paths = [
      "/api/v1/admin/overview",
      "/api/account/delivery-status",
      "/api/account/outbox/any",
    ];
    for (const path of paths) {
      expect((await h.request(path, { cookie: stranger.cookie })).status, path).toBe(403);
    }
    const session = await json<{ isAdmin: boolean }>(
      await h.request("/api/auth/session", { cookie: stranger.cookie })
    );
    expect(session.isAdmin).toBe(false);

    await h.services.store.markEmailVerified(stranger.userId);
    expect((await h.request("/api/v1/admin/overview", { cookie: stranger.cookie })).status).toBe(
      200
    );
  });

  it("does not open for a session that has expired", async () => {
    const h = await bootstrap({ ADMIN_EMAILS: "boss@example.com" });
    const boss = await h.signUp("boss@example.com");
    await h.services.store.markEmailVerified(boss.userId);
    await h.services.db
      .prepare("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'")
      .run();
    for (const path of ["/api/account/delivery-status", "/api/account/outbox/any"]) {
      expect((await h.request(path, { cookie: boss.cookie })).status, path).toBe(401);
    }
  });
});

describe("two accounts", () => {
  let h: Harness;
  let alice: Account;
  let bob: Account;

  beforeEach(async () => {
    h = await bootstrap();
    alice = await h.signUp("alice@example.com");
    bob = await h.signUp("bob@example.com");
  });

  const importConversation = (who: Account, content: string) =>
    h.request("/api/v1/ai/conversations", {
      method: "POST",
      cookie: who.cookie,
      body: JSON.stringify({
        workspaceId: who.workspaceId,
        importId: "session-0001",
        title: content,
        messages: [{ role: "user", content }],
      }),
    });

  it("keep their imported conversations apart, even under the same local id", async () => {
    const first = await json<{ id: string }>(await importConversation(alice, "alice private"));
    const second = await json<{ id: string }>(await importConversation(bob, "bob private"));
    const read = async (who: Account, id: string) =>
      (await h.request(`/api/v1/ai/conversations/${id}`, { cookie: who.cookie })).text();
    expect(await read(alice, first.id)).toContain("alice private");
    expect(await read(alice, first.id)).not.toContain("bob private");
    expect(await read(bob, second.id)).toContain("bob private");

    // The same session sent again is still one conversation, not two.
    const again = await json<{ id: string }>(await importConversation(bob, "bob later"));
    expect(again.id).toBe(second.id);
  });

  it("do not learn each other's language from the workspace", async () => {
    const body = await (
      await h.request(`/api/v1/workspaces/${alice.workspaceId}`, { cookie: alice.cookie })
    ).text();
    expect(body).not.toContain('"locale"');
  });

  it("cannot be evicted from a workspace they own by one of its admins", async () => {
    const carol = await h.signUp("carol@example.com");
    const add = (userId: string, role: "owner" | "admin") =>
      h.services.store.addWorkspaceMember({ workspaceId: alice.workspaceId, userId, role });
    await add(bob.userId, "owner");
    await add(carol.userId, "admin");
    const response = await h.request(
      `/api/v1/workspaces/${alice.workspaceId}/members/${alice.userId}`,
      { method: "DELETE", cookie: carol.cookie }
    );
    expect(response.status).toBe(403);
  });
});

describe("a deletion", () => {
  const leftovers = async (h: Harness, column: string, value: string) => {
    const tables = await h.services.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all<{ name: string }>();
    const found: string[] = [];
    for (const { name } of tables) {
      const columns = await h.services.db
        .prepare(`SELECT name FROM pragma_table_info('${name}')`)
        .all<{ name: string }>();
      if (!columns.some((entry) => entry.name === column)) continue;
      const row = await h.services.db
        .prepare(`SELECT COUNT(*) AS n FROM ${name} WHERE ${column} = ?`)
        .bind(value)
        .first<{ n: number }>();
      if (Number(row?.n) > 0) found.push(name);
    }
    return found;
  };

  const seed = async (h: Harness, who: Account) => {
    const now = new Date().toISOString();
    await h.services.store.appendOnboardingEvent({
      workspaceId: who.workspaceId,
      userId: who.userId,
      sessionId: "s1",
      name: "onboarding_started",
      step: null,
      planKey: null,
      recommendedKey: null,
      period: null,
      currency: null,
      projectCount: null,
      surface: null,
    } as never);
    await h.services.billing.saveCustomer({
      id: "cus_leak",
      email: "alice@example.com",
      emailNormalized: "alice@example.com",
      name: "Alice",
      country: null,
      createdAt: now,
    });
  };

  it("of a workspace leaves none of its rows behind, imported files included", async () => {
    const h = await bootstrap();
    const alice = await h.signUp("alice@example.com");
    await seed(h, alice);
    const deleteWorkspace = vi.fn(async () => undefined);
    h.services.projectKnowledge = { deleteWorkspace } as never;
    const response = await h.request(`/api/v1/workspaces/${alice.workspaceId}`, {
      method: "DELETE",
      cookie: alice.cookie,
    });
    expect(response.status).toBe(200);
    expect(await leftovers(h, "workspace_id", alice.workspaceId)).toEqual([]);
    expect(deleteWorkspace).toHaveBeenCalledWith(alice.workspaceId);
  });

  it("of an account erases the person's name and address from the billing file", async () => {
    const h = await bootstrap();
    const alice = await h.signUp("alice@example.com");
    await seed(h, alice);
    const response = await h.request("/api/account", {
      method: "DELETE",
      cookie: alice.cookie,
      body: JSON.stringify({ password: "correct horse battery", confirm: "DELETE" }),
    });
    expect(response.status).toBe(200);
    expect(await leftovers(h, "user_id", alice.userId)).toEqual([]);
    expect(await leftovers(h, "email_normalized", "alice@example.com")).toEqual([]);
  });
});

describe("signing in", () => {
  it("costs the same work for an unknown address as for a wrong password", async () => {
    const h = await bootstrap();
    await h.signUp("alice@example.com");
    const derive = vi.spyOn(globalThis.crypto.subtle, "deriveBits");
    const attempt = async (email: string) => {
      derive.mockClear();
      const response = await h.request("/api/auth/sign-in/email", {
        method: "POST",
        body: JSON.stringify({ email, password: "not the password" }),
      });
      expect(response.status).toBe(401);
      return derive.mock.calls.length;
    };
    try {
      expect(await attempt("nobody@example.com")).toBe(await attempt("alice@example.com"));
    } finally {
      derive.mockRestore();
    }
  });
});

describe("a saved AI key", () => {
  it("is never sent to an address it was not saved for", async () => {
    const h = await bootstrap({ AI_KEYS_SECRET: "a-test-secret-of-at-least-32-characters" });
    const alice = await h.signUp("alice@example.com");
    const calls: { url: string; authorization: string | null }[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({
        url: String(input),
        authorization: new Headers(init?.headers).get("authorization"),
      });
      return Response.json({ data: [{ id: "model-a" }] });
    });
    try {
      const save = (body: object, method = "PUT", path = "/api/v1/ai/profile") =>
        h.request(path, { method, cookie: alice.cookie, body: JSON.stringify(body) });
      const saved = await save({
        providerId: "custom",
        baseUrl: "https://ai.example.com/v1",
        apiKey: "key-that-must-stay-put-123456",
        model: "model-a",
      });
      expect(saved.status).toBe(200);
      calls.length = 0;
      const elsewhere = { providerId: "custom", baseUrl: "https://attacker.example.net/v1" };
      const tested = await save(elsewhere, "POST", "/api/v1/ai/profile/test");
      const moved = await save({ ...elsewhere, model: "model-a" });
      expect(tested.status).toBe(400);
      expect(moved.status).toBe(400);
      expect(calls.filter((call) => call.url.includes("attacker"))).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
