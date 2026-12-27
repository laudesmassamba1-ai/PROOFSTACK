import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deviceLabel, emailMessages, headerLocale } from "../src/email-messages.js";
import { type FakeMailbox, fakeMailbox, smtpEnv } from "./fake-smtp.js";
import { bootstrap, type Harness } from "./harness.js";

/**
 * What a person receives: each journey is driven through the API, and the message is read as
 * their mailbox gets it.
 */
const CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
const CHROME_NEXT = CHROME.replace("140", "141");
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const PASSWORD = "correct horse battery";

let box: FakeMailbox;
let h: Harness;
beforeEach(async () => {
  box = await fakeMailbox();
  h = await bootstrap({
    ...smtpEnv(box),
    WEB_ORIGIN: "https://proofcore.online",
    ADMIN_EMAILS: "boss@example.test",
  });
});
afterEach(() => box.close());

async function mails(count: number) {
  for (let turn = 0; turn < 100 && box.messages.length < count; turn += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await h.services.email.idle();
  expect(box.messages.map((mail) => mail.subject)).toHaveLength(count);
  return box.messages;
}

async function signUp(email: string, headers: Record<string, string> = {}) {
  const response = await h.request("/api/auth/sign-up/email", {
    method: "POST",
    headers,
    body: JSON.stringify({ email, password: PASSWORD, name: "Awa", workspace: "Boutique" }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { workspace: { id: string } };
  return {
    cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
    workspaceId: body.workspace.id,
  };
}
/** What the link in the confirmation message does. The console asks for it. */
const confirmEmail = (email: string) =>
  h.services.db
    .prepare("UPDATE users SET email_verified_at = ? WHERE email = ?")
    .bind(new Date().toISOString(), email)
    .run();
const signIn = (email: string, userAgent: string, password = PASSWORD) =>
  h.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "user-agent": userAgent },
    body: JSON.stringify({ email, password }),
  });

describe("every message", () => {
  const all = (locale: "fr" | "en") => {
    const m = emailMessages(
      { webOrigin: "https://proofcore.online", supportEmail: "support@proofcore.online" },
      locale
    );
    const at = new Date("2026-12-15T10:00:00Z");
    return [
      m.welcomeConfirm("Awa", "https://proofcore.online/verify-email#token=a"),
      m.welcome("Awa"),
      m.confirmAddress("https://proofcore.online/verify-email#token=a"),
      m.passwordReset("https://proofcore.online/reset-password#token=a"),
      m.passwordChanged(at),
      m.newDevice("Chrome / Linux", at),
      m.identityLinked("Google"),
      m.accountDeleted(),
      m.invitation({ inviter: "A", inviterEmail: "a@b.c", workspace: "W", role: "viewer" }),
      m.runFailed({
        runId: "r",
        projectId: "p",
        projectName: "P",
        failed: 2,
        endedAt: at.toISOString(),
      }),
      m.supportReceived("sup_1"),
      m.supportReply({ reference: "sup_1", subject: "S", reply: "R" }),
      m.supportNotice({ reference: "sup_1", from: "a@b.c", subject: "S", body: "B" }),
      m.receipt({ number: "PC-R-1", invoiceId: "inv_1", test: false, receipt: "TOTAL" }),
      m.paymentFailed({ minor: "1900", currency: "USD" }),
      m.periodEnding("7d", at.toISOString()),
      m.periodEnding("1d", at.toISOString()),
      m.periodEnding("ended", at.toISOString()),
      m.test(at),
    ];
  };

  it.each(["fr", "en"] as const)(
    "uses the one layout and links only to the site (%s)",
    (locale) => {
      for (const mail of all(locale)) {
        expect(mail.html, mail.kind).toContain(`<html lang="${locale}">`);
        expect(mail.html, mail.kind).toContain("#eef0ec");
        expect(mail.html, mail.kind).toContain("KICHUB");
        expect(mail.html, mail.kind).not.toMatch(/undefined|NaN|\[object/);
        const links = [...mail.html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
        for (const link of links) {
          expect(link, mail.kind).toMatch(/^(https:\/\/proofcore\.online(\/|$)|mailto:support@)/);
        }
        expect(mail.text, mail.kind).not.toMatch(/<\/?[a-z]+/);
        expect(mail.text, mail.kind).toContain("support@proofcore.online");
        // Gmail cuts a message over 102 KB.
        expect(mail.html.length, mail.kind).toBeLessThan(20_000);
      }
    }
  );

  it("says different things in each language", () => {
    const [fr, en] = [all("fr"), all("en")];
    fr.forEach((mail, index) => {
      expect(mail.text, mail.kind).not.toBe(en[index]?.text);
    });
  });

  it("escapes what people typed", () => {
    const mail = emailMessages(
      { webOrigin: "https://proofcore.online", supportEmail: "s@p.o" },
      "fr"
    ).invitation({
      inviter: "<img src=x onerror=alert(1)>",
      inviterEmail: "a@b.c",
      workspace: '"><script>',
      role: "member",
    });
    expect(mail.html).not.toContain("<img src=x");
    expect(mail.html).not.toContain("<script>");
  });
});

describe("language", () => {
  it("reads the browser's first choice", () => {
    expect(headerLocale("fr-FR,fr;q=0.9,en;q=0.8")).toBe("fr");
    expect(headerLocale("en")).toBe("en");
    expect(headerLocale("de-DE,fr;q=0.5")).toBe("en");
    expect(headerLocale("*")).toBeNull();
    expect(headerLocale(undefined)).toBeNull();
  });

  it("writes to each person in the language of their interface, and follows a change", async () => {
    const english = await signUp("en@example.test", { "accept-language": "en-US,en;q=0.9" });
    expect((await mails(1))[0]).toMatchObject({ subject: "Confirm your PROOFCORE address" });

    const changed = await h.request("/api/account/preferences", {
      method: "PATCH",
      cookie: english.cookie,
      body: JSON.stringify({ locale: "fr" }),
    });
    expect(await changed.json()).toEqual({ locale: "fr" });
    const session = await h.request("/api/auth/session", { cookie: english.cookie });
    expect(((await session.json()) as { user: { locale: string } }).user.locale).toBe("fr");
    await h.request("/api/account/verify-email/request", {
      method: "POST",
      cookie: english.cookie,
    });
    expect((await mails(2))[1]?.subject).toBe("Confirmez votre adresse e-mail PROOFCORE");
  });
});

describe("account security", () => {
  it("tells the owner their password changed, by reset and from the settings", async () => {
    const { cookie } = await signUp("awa@example.test");
    await mails(1);
    await h.request("/api/account/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email: "awa@example.test" }),
    });
    const reset = (await mails(2))[1];
    const token = /https:\/\/proofcore\.online\/reset-password#token=(\w+)/.exec(
      reset?.text ?? ""
    )?.[1];
    expect(token).toBeTruthy();
    const done = await h.request("/api/account/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, password: "another long password" }),
    });
    expect(done.status).toBe(200);
    expect((await mails(3))[2]?.subject).toBe("Votre mot de passe PROOFCORE a changé");
    expect(cookie).toBeTruthy();

    const back = await signIn("awa@example.test", CHROME, "another long password");
    const changed = await h.request("/api/account/password", {
      method: "POST",
      cookie: back.headers.get("set-cookie")?.split(";")[0] ?? "",
      body: JSON.stringify({
        currentPassword: "another long password",
        newPassword: "a third long password",
      }),
    });
    expect(changed.status).toBe(200);
    expect((await mails(4))[3]?.subject).toBe("Votre mot de passe PROOFCORE a changé");
  });

  it("announces a device once, and stays quiet for the first one and for an update", async () => {
    await signUp("awa@example.test", { "user-agent": CHROME });
    await mails(1);
    await signIn("awa@example.test", CHROME);
    await signIn("awa@example.test", CHROME_NEXT);
    await mails(1);
    await signIn("awa@example.test", IPHONE);
    const alert = (await mails(2))[1];
    expect(alert?.subject).toBe("Nouvel appareil sur votre compte PROOFCORE");
    expect(alert?.text).toContain("Safari sur iPhone");
    await signIn("awa@example.test", IPHONE);
    await mails(2);
    expect(deviceLabel("curl/8")).toBeNull();
  });

  it("says goodbye after a deletion, and keeps no device record", async () => {
    const { cookie } = await signUp("awa@example.test", { "user-agent": CHROME });
    await mails(1);
    const response = await h.request("/api/account", {
      method: "DELETE",
      cookie,
      body: JSON.stringify({ password: PASSWORD, confirm: "DELETE" }),
    });
    expect(response.status).toBe(200);
    expect((await mails(2))[1]?.subject).toBe("Votre compte PROOFCORE est supprimé");
    const left = await h.services.db
      .prepare("SELECT claim_key FROM email_claims WHERE claim_key LIKE 'device:%'")
      .all();
    expect(left).toHaveLength(0);
  });

  it("says whether the confirmation link left, and stops once the address is confirmed", async () => {
    const { cookie } = await signUp("awa@example.test");
    await mails(1);
    const ask = async () =>
      (await (
        await h.request("/api/account/verify-email/request", { method: "POST", cookie })
      ).json()) as Record<string, unknown>;
    expect(await ask()).toMatchObject({
      alreadyVerified: false,
      delivered: true,
      willRetry: false,
    });
    const token = /verify-email#token=(\w+)/.exec((await mails(2))[1]?.text ?? "")?.[1];
    const confirmed = await h.request("/api/account/verify-email/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
    expect(confirmed.status).toBe(200);
    expect(await ask()).toMatchObject({ alreadyVerified: true });
  });

  it("limits how often one account can send a confirmation link", async () => {
    const { cookie } = await signUp("awa@example.test");
    const statuses = [];
    for (let index = 0; index < 6; index += 1) {
      const response = await h.request("/api/account/verify-email/request", {
        method: "POST",
        cookie,
      });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("answers forgot-password in the same time for a known and an unknown address", async () => {
    await signUp("awa@example.test");
    const time = async (email: string) => {
      const start = performance.now();
      await h.request("/api/account/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      return performance.now() - start;
    };
    expect(await time("nobody@example.test")).toBeGreaterThan(380);
    expect(await time("awa@example.test")).toBeGreaterThan(380);
  });
});

describe("team and support", () => {
  it("invites in the guest's language, with a link to the site", async () => {
    const owner = await signUp("owner@example.test");
    await signUp("guest@example.test", { "accept-language": "en" });
    await mails(2);
    const response = await h.request(`/api/v1/workspaces/${owner.workspaceId}/invitations`, {
      method: "POST",
      cookie: owner.cookie,
      body: JSON.stringify({ email: "guest@example.test", role: "viewer" }),
    });
    expect(response.status).toBe(201);
    const mail = (await mails(3))[2];
    expect(mail?.to).toBe("guest@example.test");
    expect(mail?.subject).toBe("Awa invites you to join Boutique");
    expect(mail?.html).toContain('href="https://proofcore.online/app"');
  });

  it("acknowledges a support message without repeating it, and answers in its language", async () => {
    const write = () =>
      h.request("/api/account/support", {
        method: "POST",
        headers: { "accept-language": "en" },
        body: JSON.stringify({
          email: "client@example.test",
          subject: "BUY CHEAP THINGS",
          body: "Visit my wonderful site today",
        }),
      });
    const { reference } = (await (await write()).json()) as { reference: string };
    const first = await mails(2);
    const notice = first.find((mail) => mail.to === "support@proofcore.online");
    const ack = first.find((mail) => mail.to === "client@example.test");
    expect(notice?.text).toContain("Visit my wonderful site today");
    expect(ack?.subject).toBe("We received your message");
    expect(ack?.raw).not.toMatch(/CHEAP|wonderful/);
    // Somebody else's mailbox cannot be filled with this form.
    for (let index = 0; index < 4; index += 1) await write();
    const later = await mails(8);
    expect(later.filter((mail) => mail.to === "client@example.test")).toHaveLength(3);

    const boss = await signUp("boss@example.test");
    await confirmEmail("boss@example.test");
    await mails(9);
    const reply = await h.request(`/api/v1/admin/support/${reference}/reply`, {
      method: "POST",
      cookie: boss.cookie,
      body: JSON.stringify({ reply: "Here is the answer." }),
    });
    expect(await reply.json()).toMatchObject({ delivered: true });
    const answer = (await mails(10))[9];
    expect(answer?.text).toContain("Answer to your message");
    expect(answer?.text).toContain("Here is the answer.");
  });
});

describe("the console", () => {
  it("is closed to everyone but the administrators", async () => {
    const other = await signUp("other@example.test");
    for (const [path, method] of [
      ["/api/v1/admin/emails", "GET"],
      ["/api/v1/admin/emails/mail_x", "GET"],
      ["/api/v1/admin/emails/mail_x/resend", "POST"],
      ["/api/v1/admin/emails/test", "POST"],
    ] as const) {
      expect((await h.request(path, { method })).status, path).toBe(401);
      expect((await h.request(path, { method, cookie: other.cookie })).status, path).toBe(403);
    }
    await mails(1);
  });

  it("lists, filters, sends a failure again once, and sends a test to oneself", async () => {
    box.script.push("ok", "550 mailbox full");
    const boss = await signUp("boss@example.test");
    await confirmEmail("boss@example.test");
    await mails(1);
    await h.services.email.send({
      to: "lost@example.test",
      subject: "Perdu",
      text: "corps",
      kind: "test",
    });
    const list = async (query = "") =>
      (await (await h.request(`/api/v1/admin/emails${query}`, { cookie: boss.cookie })).json()) as {
        configured: boolean;
        total: number;
        counts: Record<string, number>;
        items: { id: string; to: string; canResend: boolean; error: string | null }[];
      };
    const failed = await list("?status=failed");
    expect(failed).toMatchObject({
      configured: true,
      total: 1,
      counts: { sent: 1, waiting: 0, failed: 1 },
    });
    expect(failed.items[0]).toMatchObject({ to: "lost@example.test", canResend: true });
    expect(failed.items[0]?.error).toContain("mailbox full");
    expect(JSON.stringify(await list())).not.toMatch(/corps|token=/);
    expect(
      (await h.request("/api/v1/admin/emails?status=constructor", { cookie: boss.cookie })).status
    ).toBe(400);

    const resend = () =>
      h.request(`/api/v1/admin/emails/${failed.items[0]?.id}/resend`, {
        method: "POST",
        cookie: boss.cookie,
      });
    expect(await (await resend()).json()).toMatchObject({ delivered: true });
    expect((await resend()).status).toBe(409);
    expect((await mails(2))[1]?.to).toBe("lost@example.test");

    const test = await h.request("/api/v1/admin/emails/test", {
      method: "POST",
      cookie: boss.cookie,
      body: JSON.stringify({ to: "victim@example.test" }),
    });
    expect(await test.json()).toMatchObject({ to: "boss@example.test", delivered: true });
    expect((await mails(3))[2]?.to).toBe("boss@example.test");
  });
});
