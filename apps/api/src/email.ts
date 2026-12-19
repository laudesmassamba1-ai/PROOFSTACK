import { uuid } from "@proofcore/core";
import type { Database, Row } from "./db/types.js";
import { nullableStr, num, str } from "./db/types.js";
import { type SmtpConfig, sendSmtp, smtpConfigFromEnv } from "./smtp.js";
import type { AppStore } from "./store/app-store.js";

/**
 * Outbound e-mail: one queue, one journal (`email_outbox`), one provider per deployment.
 *
 * There is exactly one rule here: what the user is told must match what happened.
 *
 *  - With `SMTP_HOST` set, the message goes out through that SMTP server — the path a
 *    self-hosted deployment uses, where the operator already owns a mailbox.
 *  - Otherwise, with the four `EMAILJS_*` values set, it is sent through EmailJS.
 *  - Otherwise, with `RESEND_API_KEY` set, it falls back to Resend's HTTP API.
 *  - Without either, the message is journalled with status `unconfigured` — never
 *    silently dropped, and the API says so — and an operator can deliver it by hand
 *    from the outbox. The UI never claims "we sent you an email" in that case.
 *
 * A message is written down first, then tried at once. A temporary refusal is tried again
 * later, further and further apart. When the provider may have taken the message but did not
 * say so, it is NOT tried again: a person decides, from the console, because the machine
 * cannot tell a lost message from one already delivered.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  kind: string;
  userId?: string | null;
  /** When the message stops being useful, for instance because its link expires. */
  expiresAt?: Date;
}

export interface EmailDelivery {
  delivered: boolean;
  status: "sent" | "failed" | "queued" | "unconfigured";
  /** Not delivered yet, but the queue will try again by itself. */
  willRetry: boolean;
  provider: string | null;
  /** Present when delivery did not happen, phrased for the end user. */
  message: string;
}

export interface EmailSender {
  readonly configured: boolean;
  readonly provider: string | null;
  send(message: EmailMessage): Promise<EmailDelivery>;
  /** Try every message whose time has come. Returns how many were delivered. */
  drain(limit?: number): Promise<number>;
  /** Give a failed message a fresh start. Null when it is not one that can be sent again. */
  resend(id: string): Promise<EmailDelivery | null>;
  /** Resolves when no message is being handed to the provider: a clean stop waits for it. */
  idle(): Promise<void>;
}

/** Minutes before each new try. Seven tries over about sixteen hours, then a person decides. */
export const RETRY_MINUTES = [1, 5, 15, 60, 180, 720] as const;
/** Longer than the slowest SMTP conversation: past it, the process that held the row died. */
const LOCK_MS = 5 * 60_000;
/** These bodies carry a key to an account. Once delivered, the journal has no use for it. */
const SECRET_KINDS = new Set(["password_reset", "email_verify"]);
export const ERASED_BODY = "[contenu effacé après l'envoi : il contenait un lien personnel]";

type Attempt =
  | { ok: true; providerId: string | null }
  /** `retry` only when the provider certainly did not take the message. */
  | { ok: false; retry: boolean; detail: string };

interface Transport {
  name: string;
  deliver(message: EmailMessage, id: string): Promise<Attempt>;
}

export interface EmailEnv {
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  EMAILJS_SERVICE_ID?: string;
  EMAILJS_TEMPLATE_ID?: string;
  EMAILJS_PUBLIC_KEY?: string;
  EMAILJS_PRIVATE_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  SMTP_FROM?: string;
  SMTP_HELO?: string;
}

function smtpTransport(smtp: SmtpConfig, replyTo: string): Transport {
  return {
    name: "smtp",
    async deliver(message, id) {
      const result = await sendSmtp(smtp, {
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
        replyTo,
        id,
      });
      if (result.ok) return { ok: true, providerId: null };
      const code = result.code ?? 0;
      // 4xx is "later" by definition. A refused sign-in (530, 534, 535, 538) is our setting
      // and not the message: it waits for the operator. No answer at all is the network.
      const temporary = code < 500 || [530, 534, 535, 538].includes(code);
      return { ok: false, retry: temporary && !result.uncertain, detail: result.detail };
    },
  };
}

/** One HTTP provider call, and what its answer says about trying again. */
async function callProvider(
  url: string,
  init: RequestInit
): Promise<{ response: Response } | Attempt> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "network error";
    const code = (error as { cause?: { code?: string } })?.cause?.code ?? "";
    // Only a connection that never opened proves that nothing was sent.
    const neverSent = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"];
    return { ok: false, retry: neverSent.includes(code), detail: code || detail };
  }
  if (response.ok) return { response };
  const body = (await response.text().catch(() => "")).slice(0, 300);
  return {
    ok: false,
    retry: response.status === 429 || response.status >= 500,
    detail: `HTTP ${response.status}: ${body}`,
  };
}

function emailjsTransport(
  keys: { serviceId: string; templateId: string; publicKey: string; privateKey: string },
  replyTo: string
): Transport {
  return {
    name: "emailjs",
    async deliver(message) {
      const result = await callProvider("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          service_id: keys.serviceId,
          template_id: keys.templateId,
          user_id: keys.publicKey,
          accessToken: keys.privateKey,
          // The EmailJS template must bind these names. `to_email` is the recipient;
          // the others are the content this backend already rendered.
          template_params: {
            to_email: message.to,
            to_name: message.to.split("@")[0] ?? message.to,
            subject: message.subject,
            message: message.text,
            html: message.html ?? message.text,
            from_name: "PROOFCORE",
            reply_to: replyTo,
            kind: message.kind,
          },
        }),
      });
      return "response" in result ? { ok: true, providerId: null } : result;
    },
  };
}

function resendTransport(apiKey: string, from: string): Transport {
  return {
    name: "resend",
    async deliver(message) {
      const result = await callProvider("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
      });
      if (!("response" in result)) return result;
      const payload = (await result.response.json().catch(() => ({}))) as { id?: string };
      return { ok: true, providerId: payload.id ?? null };
    },
  };
}

function pickTransport(env: EmailEnv): Transport | null {
  const from = env.MAIL_FROM?.trim() || "PROOFCORE <support@proofcore.online>";
  const smtp = smtpConfigFromEnv(env);
  if (smtp) return smtpTransport(smtp, from);
  // EmailJS disables its REST API for non-browser clients by default, and the private
  // key is what proves this call comes from the account owner. All four values are
  // required together; a public key alone would fail at runtime instead of at startup.
  const keys = {
    serviceId: env.EMAILJS_SERVICE_ID?.trim() ?? "",
    templateId: env.EMAILJS_TEMPLATE_ID?.trim() ?? "",
    publicKey: env.EMAILJS_PUBLIC_KEY?.trim() ?? "",
    privateKey: env.EMAILJS_PRIVATE_KEY?.trim() ?? "",
  };
  if (Object.values(keys).every(Boolean)) return emailjsTransport(keys, from);
  const apiKey = env.RESEND_API_KEY?.trim();
  return apiKey ? resendTransport(apiKey, from) : null;
}

const RETURNED = {
  sent: "Message accepté par le serveur d'envoi.",
  queued: "Message en file d'attente : il part dans un instant.",
  unconfigured:
    "L'envoi d'e-mails n'est pas configuré sur ce déploiement. Un opérateur peut lire et remettre le message depuis la console.",
} as const;

export function createEmailSender(
  deps: {
    db: Database;
    store: AppStore;
    clock: () => Date;
    /** Messages handed to the provider in one minute. The rest waits its turn. */
    maxPerMinute?: number;
  },
  env: EmailEnv
): EmailSender {
  const { db, store, clock } = deps;
  const maxPerMinute = deps.maxPerMinute ?? 30;
  const transport = pickTransport(env);
  const running = new Set<Promise<unknown>>();

  const later = (ms: number) => new Date(clock().getTime() + ms).toISOString();

  const finish = (
    id: string,
    status: "sent" | "failed",
    values: {
      providerId?: string | null;
      error?: string | null;
      next?: string | null;
      body?: string;
    }
  ) =>
    db
      .prepare(
        `UPDATE email_outbox
            SET status = ?, provider = ?, provider_id = ?, error = ?, next_attempt_at = ?,
                locked_until = NULL, sent_at = ?,
                body_text = COALESCE(?, body_text),
                body_html = CASE WHEN ? IS NULL THEN body_html ELSE NULL END
          WHERE id = ?`
      )
      .bind(
        status,
        transport?.name ?? null,
        values.providerId ?? null,
        values.error ?? null,
        values.next ?? null,
        status === "sent" ? clock().toISOString() : null,
        values.body ?? null,
        values.body ?? null,
        id
      )
      .run();

  /** Null when another pass already holds this message, or when it is not due. */
  const attempt = async (id: string): Promise<EmailDelivery | null> => {
    if (!transport) return null;
    const now = clock();
    if (maxPerMinute > 0) {
      const { count, resetAt } = await store.hitRateLimit({
        scope: "mail:minute",
        key: "all",
        windowMs: 60_000,
        now,
      });
      if (count > maxPerMinute) {
        await db
          .prepare(
            "UPDATE email_outbox SET next_attempt_at = ? WHERE id = ? AND next_attempt_at IS NOT NULL"
          )
          .bind(resetAt, id)
          .run();
        return {
          delivered: false,
          status: "queued",
          willRetry: true,
          provider: transport.name,
          message: RETURNED.queued,
        };
      }
    }
    // One conditional statement takes the row: two passes at once send one message.
    const row = await db
      .prepare(
        `UPDATE email_outbox
            SET status = 'sending', attempts = attempts + 1, next_attempt_at = NULL, locked_until = ?
          WHERE id = ? AND status IN ('queued', 'failed') AND next_attempt_at <= ?
          RETURNING *`
      )
      .bind(later(LOCK_MS), id, now.toISOString())
      .first<Row>();
    if (!row) return null;

    const failed = (detail: string, willRetry: boolean): EmailDelivery => ({
      delivered: false,
      status: "failed",
      willRetry,
      provider: transport.name,
      message: detail,
    });
    const expiresAt = nullableStr(row, "expires_at");
    if (expiresAt && expiresAt <= now.toISOString()) {
      const detail = "expiré avant d'avoir pu partir : son lien ne fonctionne plus";
      await finish(id, "failed", { error: detail });
      return failed(detail, false);
    }

    const kind = str(row, "kind");
    const html = nullableStr(row, "body_html");
    const result = await transport
      .deliver(
        {
          to: str(row, "to_address"),
          subject: str(row, "subject"),
          text: str(row, "body_text"),
          ...(html ? { html } : {}),
          kind,
        },
        id
      )
      .catch(
        (error: unknown): Attempt => ({
          ok: false,
          retry: false,
          detail: error instanceof Error ? error.message : "unknown failure",
        })
      );
    if (result.ok) {
      await finish(id, "sent", {
        providerId: result.providerId,
        ...(SECRET_KINDS.has(kind) ? { body: ERASED_BODY } : {}),
      });
      return {
        delivered: true,
        status: "sent",
        willRetry: false,
        provider: transport.name,
        message: RETURNED.sent,
      };
    }
    const minutes = result.retry ? RETRY_MINUTES[num(row, "attempts") - 1] : undefined;
    const next = minutes === undefined ? null : later(minutes * 60_000);
    await finish(id, "failed", { error: result.detail, next });
    return failed(result.detail, next !== null);
  };

  const tracked = <T>(task: Promise<T>): Promise<T> => {
    running.add(task);
    const done = () => running.delete(task);
    task.then(done, done);
    return task;
  };

  return {
    configured: transport !== null,
    provider: transport?.name ?? null,

    async send(message) {
      const id = `mail_${uuid().replaceAll("-", "").slice(0, 20)}`;
      await store.enqueueEmail({
        id,
        userId: message.userId ?? null,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html ?? null,
        kind: message.kind,
        status: transport ? "queued" : "unconfigured",
        error: transport ? null : "no e-mail provider is configured",
        nextAttemptAt: transport ? clock().toISOString() : null,
        expiresAt: message.expiresAt?.toISOString() ?? null,
      });
      if (!transport) {
        return {
          delivered: false,
          status: "unconfigured",
          willRetry: false,
          provider: null,
          message: RETURNED.unconfigured,
        };
      }
      return (
        (await tracked(attempt(id))) ?? {
          delivered: false,
          status: "queued",
          willRetry: true,
          provider: transport.name,
          message: RETURNED.queued,
        }
      );
    },

    async drain(limit = 50) {
      if (!transport) return 0;
      const now = clock().toISOString();
      // The process stopped in the middle of a send: nobody knows if the message left.
      await db
        .prepare(
          `UPDATE email_outbox
              SET status = 'failed', locked_until = NULL, next_attempt_at = NULL,
                  error = 'interrompu pendant l''envoi : peut-être déjà reçu'
            WHERE status = 'sending' AND locked_until <= ?`
        )
        .bind(now)
        .run();
      const due = await db
        .prepare(
          `SELECT id FROM email_outbox
            WHERE next_attempt_at <= ? AND status IN ('queued', 'failed')
            ORDER BY next_attempt_at LIMIT ?`
        )
        .bind(now, limit)
        .all<{ id: string }>();
      let delivered = 0;
      for (const { id } of due) {
        const result = await tracked(attempt(id));
        if (result?.delivered) delivered += 1;
        // The minute is full: the others keep their place for the next pass.
        if (result?.status === "queued") break;
      }
      return delivered;
    },

    async resend(id) {
      if (!transport) return null;
      const row = await db
        .prepare(
          `UPDATE email_outbox SET status = 'queued', attempts = 0, next_attempt_at = ?, error = NULL
            WHERE id = ? AND status IN ('failed', 'unconfigured')
              AND (expires_at IS NULL OR expires_at > ?)
            RETURNING id`
        )
        .bind(clock().toISOString(), id, clock().toISOString())
        .first<{ id: string }>();
      if (!row) return null;
      return tracked(attempt(id));
    },

    async idle() {
      while (running.size > 0) await Promise.allSettled([...running]);
    },
  };
}

/**
 * Do something once, ever: the claim is a row, so two processes cannot both win. A claim is
 * given back with `releaseClaim` when what it protected did not happen.
 */
export async function claimOnce(db: Database, key: string, now: Date): Promise<boolean> {
  const rows = await db
    .prepare(
      "INSERT INTO email_claims (claim_key, created_at) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING claim_key"
    )
    .bind(key, now.toISOString())
    .all<{ claim_key: string }>();
  return rows.length > 0;
}

export async function releaseClaim(db: Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM email_claims WHERE claim_key = ?").bind(key).run();
}

/**
 * The link a reset e-mail points at.
 *
 * The reset token travels in the fragment (`#token=…`), not the query string, so it is
 * never sent to the server in a Referer header or captured by an access log.
 */
export function resetUrl(webOrigin: string, token: string): string {
  return `${webOrigin.replace(/\/+$/, "")}/reset-password#token=${encodeURIComponent(token)}`;
}

export function verifyUrl(webOrigin: string, token: string): string {
  return `${webOrigin.replace(/\/+$/, "")}/verify-email#token=${encodeURIComponent(token)}`;
}
