import { beforeEach, describe, expect, it } from "vitest";
import { readCookie } from "../src/auth.js";
import { sweepExpired } from "../src/retention-sweep.js";
import { bootstrap, type Harness } from "./harness.js";

/** Sessions that outlive the person: in the table, behind a replaced cookie, in a bad cookie. */
describe("sessions leave nothing behind", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await bootstrap();
  });
  const count = async (table: string) =>
    Number(
      (await h.services.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n
    );
  const signIn = (email: string, cookie?: string) =>
    h.request("/api/auth/sign-in/email", {
      method: "POST",
      body: JSON.stringify({ email, password: "correct horse battery" }),
      ...(cookie ? { cookie } : {}),
    });

  it("purges expired sessions of people who never came back, and keeps the live ones", async () => {
    await h.signUp("gone@example.test");
    const active = await h.signUp("here@example.test");
    const past = new Date(Date.now() - 1000).toISOString();
    await h.services.db
      .prepare(
        "UPDATE sessions SET expires_at = ? WHERE user_id = (SELECT id FROM users WHERE email = 'gone@example.test')"
      )
      .bind(past)
      .run();
    await h.services.db
      .prepare("INSERT INTO auth_attempts (id, scope, at) VALUES ('a', 'signin:ip:1', ?)")
      .bind(new Date(Date.now() - 2 * 86_400_000).toISOString())
      .run();
    await sweepExpired(h.services);
    expect(await count("sessions")).toBe(1);
    expect(await count("auth_attempts")).toBe(0);
    expect((await h.request("/api/account", { cookie: active.cookie })).status).not.toBe(401);
  });

  it("closes the session a new sign-in replaces, and leaves other devices alone", async () => {
    const phone = await h.signUp("awa@example.test");
    const laptop = (await signIn("awa@example.test")).headers.get("set-cookie")?.split(";")[0];
    expect(await count("sessions")).toBe(2);
    expect((await signIn("awa@example.test", laptop)).status).toBe(200);
    expect(await count("sessions")).toBe(2);
    const who = async (cookie = "") =>
      ((await (await h.request("/api/auth/session", { cookie })).json()) as { user: unknown }).user;
    expect(await who(laptop)).toBeNull();
    expect(await who(phone.cookie)).not.toBeNull();
  });

  it("does not close the current session on a wrong password", async () => {
    const { cookie } = await h.signUp("awa@example.test");
    const refused = await h.request("/api/auth/sign-in/email", {
      method: "POST",
      cookie,
      body: JSON.stringify({ email: "awa@example.test", password: "not this one" }),
    });
    expect(refused.status).toBe(401);
    expect(await count("sessions")).toBe(1);
  });

  it("reads a broken cookie as signed out, not as a server error", async () => {
    expect(readCookie("ps_session=%", "ps_session")).toBeUndefined();
    expect((await h.request("/api/auth/session", { cookie: "ps_session=%" })).status).toBe(200);
    expect((await h.request("/api/v1/billing", { cookie: "ps_session=%E0%A4" })).status).toBe(401);
  });

  it("still sends the other clean-ups when one fails", async () => {
    let reached = false;
    h.services.store.purgeSignInLeftovers = async () => {
      throw new Error("locked");
    };
    h.services.store.purgeScanQuestions = async () => {
      reached = true;
    };
    await expect(sweepExpired(h.services)).rejects.toThrow("locked");
    expect(reached).toBe(true);
  });
});
