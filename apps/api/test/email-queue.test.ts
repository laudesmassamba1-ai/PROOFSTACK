import { afterEach, describe, expect, it } from "vitest";
import { ERASED_BODY, RETRY_MINUTES } from "../src/email.js";
import { buildMime } from "../src/smtp.js";
import { type FakeMailbox, fakeMailbox, smtpEnv } from "./fake-smtp.js";
import { bootstrap, type Harness } from "./harness.js";

/**
 * The mail queue, against a real SMTP conversation on loopback: later means later, once means
 * once, and a doubt is left to a person.
 */
const MINUTE = 60_000;
const open: FakeMailbox[] = [];
afterEach(async () => {
  for (const box of open.splice(0)) await box.close();
});

async function setup(script: string[] = [], env: Record<string, string> = {}) {
  const box = await fakeMailbox(script);
  open.push(box);
  const h = await bootstrap({ ...smtpEnv(box), ...env });
  let now = new Date("2026-12-15T10:00:00.000Z");
  (h.services as { clock: () => Date }).clock = () => now;
  return {
    h,
    box,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}

const message = (extra = {}) => ({
  to: "person@example.test",
  subject: "Bonjour",
  text: "Texte",
  html: "<p>Texte</p>",
  kind: "test",
  ...extra,
});

const rows = (h: Harness) =>
  h.services.db
    .prepare("SELECT * FROM email_outbox ORDER BY created_at, rowid")
    .all<Record<string, unknown>>();

describe("mail queue", () => {
  it("tries a temporary refusal again, later and later, and delivers one message", async () => {
    const { h, box, advance } = await setup(["451 try later", "421 busy"]);
    const first = await h.services.email.send(message());
    expect(first).toMatchObject({ delivered: false, status: "failed", willRetry: true });

    // Not before its time.
    expect(await h.services.email.drain()).toBe(0);
    expect(box.connections).toBe(1);

    advance(RETRY_MINUTES[0] * MINUTE);
    expect(await h.services.email.drain()).toBe(0);
    advance(RETRY_MINUTES[0] * MINUTE);
    expect(await h.services.email.drain(), "the second wait is longer").toBe(0);
    expect(box.connections).toBe(2);

    advance(RETRY_MINUTES[1] * MINUTE);
    expect(await h.services.email.drain()).toBe(1);
    expect(box.messages).toHaveLength(1);
    const [row] = await rows(h);
    expect(row).toMatchObject({ status: "sent", attempts: 3, next_attempt_at: null, error: null });
    advance(24 * 60 * MINUTE);
    expect(await h.services.email.drain()).toBe(0);
    expect(box.messages).toHaveLength(1);
  });

  it("does not insist when the address does not exist, and stops after the last try", async () => {
    const { h, box, advance } = await setup(["550 no such user"]);
    expect(await h.services.email.send(message())).toMatchObject({
      status: "failed",
      willRetry: false,
    });
    advance(24 * 60 * MINUTE);
    expect(await h.services.email.drain()).toBe(0);
    expect(box.connections).toBe(1);

    box.script.push(...Array.from({ length: 20 }, () => "451 later"));
    await h.services.email.send(message());
    for (let pass = 0; pass < 20; pass += 1) {
      advance(24 * 60 * MINUTE);
      await h.services.email.drain();
    }
    expect((await rows(h))[1]).toMatchObject({
      status: "failed",
      attempts: RETRY_MINUTES.length + 1,
      next_attempt_at: null,
    });
  });

  it("never repeats a message the server may have taken", async () => {
    const { h, box, advance } = await setup(["hang up"]);
    expect(await h.services.email.send(message())).toMatchObject({
      status: "failed",
      willRetry: false,
    });
    advance(24 * 60 * MINUTE);
    await h.services.email.drain();
    expect(box.connections).toBe(1);
  });

  it("marks a send cut by a restart, instead of sending twice or hiding it", async () => {
    const { h, box, advance } = await setup(["451 later"]);
    await h.services.email.send(message());
    await h.services.db
      .prepare(
        "UPDATE email_outbox SET status = 'sending', next_attempt_at = NULL, locked_until = ?"
      )
      .bind("2026-12-15T10:05:00.000Z")
      .run();
    await h.services.email.drain();
    expect((await rows(h))[0]?.status, "still within its time").toBe("sending");
    advance(6 * MINUTE);
    await h.services.email.drain();
    expect((await rows(h))[0]).toMatchObject({ status: "failed", next_attempt_at: null });
    expect(String((await rows(h))[0]?.error)).toContain("interrompu");
    expect(box.messages).toHaveLength(0);
  });

  it("sends one message when two passes run together", async () => {
    const { h, box, advance } = await setup(["451 later"]);
    await h.services.email.send(message());
    advance(5 * MINUTE);
    await Promise.all([1, 2, 3].map(() => h.services.email.drain()));
    expect(box.messages).toHaveLength(1);
  });

  it("holds back what exceeds the rate, and sends it the next minute", async () => {
    const { h, box, advance } = await setup([], { MAIL_MAX_PER_MINUTE: "2" });
    const results = [];
    for (let index = 0; index < 4; index += 1) {
      results.push((await h.services.email.send(message())).status);
    }
    expect(results).toEqual(["sent", "sent", "queued", "queued"]);
    advance(61_000);
    expect(await h.services.email.drain()).toBe(2);
    expect(box.messages).toHaveLength(4);
  });

  it("does not deliver a link that no longer works", async () => {
    const { h, box, advance } = await setup(["451 later"]);
    await h.services.email.send(
      message({ kind: "password_reset", expiresAt: new Date("2026-12-15T10:00:30.000Z") })
    );
    advance(2 * MINUTE);
    await h.services.email.drain();
    expect(box.messages).toHaveLength(0);
    const [row] = await rows(h);
    expect(row?.status).toBe("failed");
    expect(await h.services.email.resend(String(row?.id))).toBeNull();
  });

  it("erases a personal link from the journal once it is delivered", async () => {
    const { h } = await setup();
    await h.services.email.send(message({ kind: "password_reset", text: "lien #token=abc" }));
    await h.services.email.send(message({ kind: "payment_receipt", text: "reçu" }));
    const [reset, receipt] = await rows(h);
    expect(reset).toMatchObject({ body_text: ERASED_BODY, body_html: null });
    expect(receipt).toMatchObject({ body_text: "reçu" });
  });

  it("keeps the receipt claim while the queue still tries, so a receipt leaves once", async () => {
    const { h, box, advance } = await setup();
    const { paidWorkspace } = await import("./harness.js");
    box.script.push("ok", "451 later");
    await paidWorkspace(h);
    const { sendDueBillingEmails } = await import("../src/billing-emails.js");
    await sendDueBillingEmails(h.services);
    advance(10 * MINUTE);
    await h.services.email.drain();
    await sendDueBillingEmails(h.services);
    const receipts = (await rows(h)).filter((row) => row.kind === "payment_receipt");
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ status: "sent", attempts: 2 });
  });
});

describe("what goes on the wire", () => {
  it("has no bare line feed, no long line and no raw accent", () => {
    const raw = buildMime(
      { host: "h", port: 465, secure: true, from: "PROOFCORE <support@proofcore.online>" },
      {
        to: "a@example.test",
        subject: `Réinitialisation ${"très ".repeat(30)}longue`,
        text: `é\n${"x".repeat(3000)}\nfin `,
        html: `<p>${"à".repeat(2000)}</p>\n<p>fin</p>`,
        id: "mail_1",
      }
    );
    expect(raw.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    for (const line of raw.split("\r\n")) expect(line.length).toBeLessThanOrEqual(100);
    expect(raw).toMatch(/^[\x20-\x7e\r\n]*$/);
    expect(raw).toContain("Message-ID: <mail_1@proofcore.online>");
    expect(raw).toContain("Auto-Submitted: auto-generated");
  });
});
