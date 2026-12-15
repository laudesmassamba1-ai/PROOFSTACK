import { receiptRows, receiptText } from "@proofcore/contracts";
import { renderEmail } from "./email.js";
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

function money(amount: { minor: string; currency: string }): string {
  const format = new Intl.NumberFormat("fr-FR", { style: "currency", currency: amount.currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(Number(amount.minor) / 10 ** digits);
}

async function sendOnce(
  services: MailServices,
  claimKey: string,
  message: Parameters<Services["email"]["send"]>[0]
): Promise<boolean> {
  const now = services.clock().toISOString();
  const claimed = await services.db
    .prepare(
      "INSERT INTO email_claims (claim_key, created_at) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING claim_key"
    )
    .bind(claimKey, now)
    .all<{ claim_key: string }>();
  if (claimed.length === 0) return false;
  const result = await services.email.send(message);
  if (result.status === "failed") {
    await services.db.prepare("DELETE FROM email_claims WHERE claim_key = ?").bind(claimKey).run();
  }
  return result.delivered;
}

async function owners(services: MailServices, workspaceId: string) {
  const members = await services.store.listMembers(workspaceId);
  return members.filter((member) => member.role === "owner");
}

function day(value: string): string {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(value)
  );
}

function billingUrl(services: MailServices): string {
  return `${services.config.webOrigin.replace(/\/+$/, "")}/app/billing`;
}

function help(services: MailServices): string {
  return `Une question ? Écrivez à ${services.config.supportEmail}.`;
}

export async function sendReceiptEmail(services: MailServices, intentId: string): Promise<void> {
  const invoice = await services.billing.findInvoiceByIntent(intentId);
  if (!invoice) return;
  const test = invoice.test ?? true;
  const rendered = renderEmail({
    heading: test ? "Paiement de démonstration" : "Votre paiement est confirmé",
    body: test
      ? "Aucun argent n'a été débité. Votre offre est active pour essayer. Rien ne se renouvelle seul."
      : "Merci. Votre offre est active dès maintenant. Rien ne se renouvelle seul : nous vous écrivons avant la fin de la période.",
    receipt: receiptText(receiptRows(invoice, { operator: services.operator, locale: "fr" })),
    action: {
      label: "Télécharger mon reçu",
      url: `${billingUrl(services)}/receipt/${invoice.id}`,
    },
    footer: help(services),
  });
  for (const owner of await owners(services, invoice.workspaceId)) {
    await sendOnce(services, `receipt:${invoice.id}:${owner.userId}`, {
      to: owner.email,
      subject: `Votre reçu PROOFCORE ${invoice.number}`,
      ...rendered,
      kind: "payment_receipt",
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
  const rendered = renderEmail({
    heading: "Votre paiement n'a pas abouti",
    body: [
      `Le paiement de ${money({ minor: intent.amountMinor, currency: intent.currency })} a été refusé. Votre offre n'a pas changé.`,
      "",
      "Vérifiez le solde ou le plafond de votre moyen de paiement, puis réessayez. Vous pouvez aussi en choisir un autre.",
      "Si votre compte a tout de même été débité, répondez à ce message avec la date et le montant.",
    ].join("\n"),
    action: { label: "Réessayer", url: billingUrl(services) },
    footer: help(services),
  });
  for (const owner of await owners(services, intent.workspaceId)) {
    await sendOnce(services, `payment-failed:${intent.id}:${owner.userId}`, {
      to: owner.email,
      subject: "Votre paiement PROOFCORE n'a pas abouti",
      ...rendered,
      kind: "payment_failed",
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
    const rendered = renderEmail({
      heading: ended ? "Votre offre est terminée" : "Votre offre se termine bientôt",
      body: ended
        ? "La période payée est arrivée à son terme. Vos données restent dans votre espace, dans la limite de l'offre gratuite. Vous pouvez reprendre une offre à tout moment."
        : `Votre période payée se termine le ${day(row.ends)}. Elle ne se renouvelle pas seule : sans nouveau paiement, votre espace revient à l'offre gratuite. Aucun débit n'aura lieu sans vous.`,
      action: {
        label: ended ? "Reprendre une offre" : "Renouveler mon offre",
        url: billingUrl(services),
      },
      footer: help(services),
    });
    for (const owner of await owners(services, row.workspace_id)) {
      const delivered = await sendOnce(
        services,
        `period-${step}:${row.id}:${row.ends}:${owner.userId}`,
        {
          to: owner.email,
          subject: ended
            ? "Votre offre PROOFCORE est terminée"
            : `Votre offre PROOFCORE se termine le ${day(row.ends)}`,
          ...rendered,
          kind: `period_${step}`,
          userId: owner.userId,
        }
      );
      if (delivered) sent += 1;
    }
  }
  return sent;
}
