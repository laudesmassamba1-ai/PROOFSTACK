import { receiptRows, receiptText } from "@proofcore/contracts";
import { claimOnce, releaseClaim } from "./email.js";
import { emailMessages, mailLocale } from "./email-messages.js";
import type { Services } from "./http/services.js";

/**
 * The e-mails a paying customer is owed: the receipt, the decline, the reminder before a
 * prepaid period ends, and its end. Nothing renews by itself, so without the reminder a
 * customer would find out by losing access.
 *
 * Every message has a claim key, so the return page, the webhook and the daily sweep can all
 * ask for the same one.
 */
type MailServices = Pick<
  Services,
  "operator" | "db" | "store" | "billing" | "email" | "config" | "clock"
>;

const DAY_MS = 24 * 60 * 60_000;
/** How far back the sweep looks for a receipt or an end-of-period mail that never left. */
const CATCH_UP_MS = 3 * DAY_MS;

async function sendOnce(
  services: MailServices,
  claimKey: string,
  message: Parameters<Services["email"]["send"]>[0]
): Promise<boolean> {
  if (!(await claimOnce(services.db, claimKey, services.clock()))) return false;
  const result = await services.email.send(message);
  // While the queue still tries, the claim stays: giving it back would send two messages.
  if (result.status === "failed" && !result.willRetry) await releaseClaim(services.db, claimKey);
  return result.delivered;
}

async function owners(services: MailServices, workspaceId: string) {
  const members = await services.store.listMembers(workspaceId);
  return members.filter((member) => member.role === "owner");
}

export async function sendReceiptEmail(services: MailServices, intentId: string): Promise<void> {
  const invoice = await services.billing.findInvoiceByIntent(intentId);
  if (!invoice) return;
  for (const owner of await owners(services, invoice.workspaceId)) {
    const locale = mailLocale(owner.locale);
    await sendOnce(services, `receipt:${invoice.id}:${owner.userId}`, {
      to: owner.email,
      ...emailMessages(services.config, locale).receipt({
        number: invoice.number,
        invoiceId: invoice.id,
        test: invoice.test ?? true,
        receipt: receiptText(receiptRows(invoice, { operator: services.operator, locale })),
      }),
      userId: owner.userId,
    });
  }
}

export async function sendPaymentFailedEmail(
  services: MailServices,
  intentId: string
): Promise<void> {
  const intent = await services.billing.getIntent(intentId);
  if (!intent || intent.credited) return;
  for (const owner of await owners(services, intent.workspaceId)) {
    await sendOnce(services, `payment-failed:${intent.id}:${owner.userId}`, {
      to: owner.email,
      ...emailMessages(services.config, mailLocale(owner.locale)).paymentFailed({
        minor: intent.amountMinor,
        currency: intent.currency,
      }),
      userId: owner.userId,
    });
  }
}

/**
 * The daily pass: receipts that never left, reminders seven days and one day before the end,
 * and the end itself. Returns how many messages were accepted by the mail server.
 */
export async function sendDueBillingEmails(services: MailServices): Promise<number> {
  const now = services.clock().getTime();
  const iso = (time: number) => new Date(time).toISOString();
  let sent = 0;

  const unpaid = await services.db
    .prepare("SELECT payment_attempt_id AS id FROM invoices WHERE issued_at >= ? LIMIT 500")
    .bind(iso(now - CATCH_UP_MS))
    .all<{ id: string | null }>();
  for (const row of unpaid) if (row.id) await sendReceiptEmail(services, row.id);

  const ending = await services.db
    .prepare(
      `SELECT id, workspace_id, current_period_end AS ends, cancel_at_period_end AS stopped
         FROM subscriptions
        WHERE state IN ('ACTIVE', 'CANCEL_AT_PERIOD_END', 'PAST_DUE')
          AND current_period_end BETWEEN ? AND ?
        ORDER BY current_period_end LIMIT 1000`
    )
    .bind(iso(now - CATCH_UP_MS), iso(now + 7 * DAY_MS))
    .all<{ id: string; workspace_id: string; ends: string; stopped: number }>();

  for (const row of ending) {
    const left = new Date(row.ends).getTime() - now;
    const ended = left <= 0;
    // Someone who asked to stop is not asked to renew.
    if (!ended && Number(row.stopped) === 1) continue;
    const step = ended ? "ended" : left <= DAY_MS ? "1d" : "7d";
    for (const owner of await owners(services, row.workspace_id)) {
      const delivered = await sendOnce(
        services,
        `period-${step}:${row.id}:${row.ends}:${owner.userId}`,
        {
          to: owner.email,
          ...emailMessages(services.config, mailLocale(owner.locale)).periodEnding(step, row.ends),
          userId: owner.userId,
        }
      );
      if (delivered) sent += 1;
    }
  }
  return sent;
}
