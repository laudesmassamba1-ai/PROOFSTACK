import { normalizeEmail } from "@proofcore/billing";
import type { Database, Row } from "../db/types.js";
import { nullableStr, str } from "../db/types.js";

/**
 * Subscription statuses that grant paid access.
 *
 * The choice follows Paddle's own lifecycle, not optimism:
 *   - active    paid and current;
 *   - trialing  no card charge yet, but the trial was promised;
 *   - past_due  the renewal charge failed, yet Paddle keeps retrying and the customer
 *               can still pay through the portal: cutting access on the first failed
 *               retry would punish a card that simply expired;
 *   - paused    billing stopped, nothing is owed or being collected: no access;
 *   - canceled  terminal: no access.
 * A scheduled cancellation (`scheduledChange: cancel`) keeps status `active`, so access
 * continues until Paddle actually reports `canceled`.
 */
export const PADDLE_ACCESS_STATUSES: readonly string[] = ["active", "trialing", "past_due"];

export type PaddleEventOutcome = "new" | "retry" | "duplicate";

export interface PaddleCustomerInput {
  id: string;
  email: string;
  name: string | null;
  status: string | null;
  customData: Record<string, unknown> | null;
  paddleUpdatedAt: string | null;
  occurredAt: string;
}

export interface PaddleSubscriptionInput {
  id: string;
  customerId: string;
  status: string;
  priceId: string | null;
  productId: string | null;
  currencyCode: string | null;
  quantity: number;
  startedAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBilledAt: string | null;
  trialEndsAt: string | null;
  scheduledChangeAction: string | null;
  scheduledChangeAt: string | null;
  cancelAtPeriodEnd: boolean;
  pausedAt: string | null;
  canceledAt: string | null;
  paddleCreatedAt: string | null;
  paddleUpdatedAt: string | null;
  customData: Record<string, unknown> | null;
  occurredAt: string;
}

export interface PaddleTransactionInput {
  id: string;
  customerId: string | null;
  subscriptionId: string | null;
  status: string;
  currencyCode: string | null;
  total: string | null;
  billedAt: string | null;
  paddleUpdatedAt: string | null;
  occurredAt: string;
}

export interface PaddleCustomerRecord {
  id: string;
  userId: string | null;
  email: string;
  emailNormalized: string;
  name: string | null;
  status: string | null;
  paddleUpdatedAt: string | null;
  lastEventAt: string;
}

export interface PaddleSubscriptionRecord {
  id: string;
  customerId: string;
  userId: string | null;
  status: string;
  priceId: string | null;
  productId: string | null;
  currencyCode: string | null;
  quantity: number;
  startedAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  nextBilledAt: string | null;
  trialEndsAt: string | null;
  scheduledChangeAction: string | null;
  scheduledChangeAt: string | null;
  cancelAtPeriodEnd: boolean;
  pausedAt: string | null;
  canceledAt: string | null;
  paddleCreatedAt: string | null;
  paddleUpdatedAt: string | null;
  lastEventAt: string;
}

export interface PaddleAccess {
  entitled: boolean;
  /** Status of the decisive subscription, or `none` when no subscription is linked. */
  status: string;
  customerId: string | null;
  subscription: PaddleSubscriptionRecord | null;
}

/**
 * Paddle's mirror in our database.
 *
 * Writes are guarded twice: the delivery ledger dedupes by `event_id`, and every mirror
 * upsert applies only when its `occurred_at` is newer than the row's `last_event_at`.
 * Paddle does not order deliveries, so the guard is what keeps a stale event from
 * overwriting a newer state.
 */
export class PaddleStore {
  constructor(
    private readonly db: Database,
    private readonly clock: () => Date = () => new Date()
  ) {}

  async recordEvent(event: {
    eventId: string;
    eventType: string;
    occurredAt: string;
  }): Promise<PaddleEventOutcome> {
    const now = this.clock().toISOString();
    const inserted = await this.db
      .prepare(
        "INSERT OR IGNORE INTO paddle_webhook_events (event_id, event_type, occurred_at, status, received_at) VALUES (?, ?, ?, 'received', ?)"
      )
      .bind(event.eventId, event.eventType, event.occurredAt, now)
      .run();
    if (inserted.changes > 0) return "new";
    const existing = await this.db
      .prepare("SELECT status FROM paddle_webhook_events WHERE event_id = ?")
      .bind(event.eventId)
      .first<{ status: string }>();
    // A 'received' row left behind by a failed attempt is safe to process again: the
    // mirror writes are idempotent and guarded by their own timestamps.
    return existing?.status === "processed" ? "duplicate" : "retry";
  }

  async markEventProcessed(eventId: string): Promise<void> {
    await this.db
      .prepare(
        "UPDATE paddle_webhook_events SET status = 'processed', processed_at = ? WHERE event_id = ?"
      )
      .bind(this.clock().toISOString(), eventId)
      .run();
  }

  async upsertCustomer(input: PaddleCustomerInput): Promise<void> {
    const now = this.clock().toISOString();
    const emailNormalized = normalizeEmail(input.email);
    const existing = await this.db
      .prepare("SELECT user_id FROM paddle_customers WHERE id = ?")
      .bind(input.id)
      .first<{ user_id: string | null }>();
    const userId =
      (await this.verifiedUserId(input.customData)) ??
      existing?.user_id ??
      (await this.userIdForEmail(emailNormalized));
    await this.db
      .prepare(
        `INSERT INTO paddle_customers
          (id, user_id, email, email_normalized, name, status, custom_data, paddle_updated_at, last_event_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id,
           email = excluded.email,
           email_normalized = excluded.email_normalized,
           name = excluded.name,
           status = excluded.status,
           custom_data = excluded.custom_data,
           paddle_updated_at = excluded.paddle_updated_at,
           last_event_at = excluded.last_event_at,
           updated_at = excluded.updated_at
         WHERE excluded.last_event_at > paddle_customers.last_event_at`
      )
      .bind(
        input.id,
        userId,
        input.email,
        emailNormalized,
        input.name,
        input.status,
        input.customData ? JSON.stringify(input.customData) : null,
        input.paddleUpdatedAt,
        input.occurredAt,
        now,
        now
      )
      .run();
  }

  async upsertSubscription(input: PaddleSubscriptionInput): Promise<void> {
    const now = this.clock().toISOString();
    const existing = await this.db
      .prepare("SELECT user_id FROM paddle_subscriptions WHERE id = ?")
      .bind(input.id)
      .first<{ user_id: string | null }>();
    // Resolution order: the checkout's explicit custom_data.userId, then whatever this
    // subscription was already linked to, then the customer's own link (which includes
    // the email bridge written by customer.created/updated).
    const userId =
      (await this.verifiedUserId(input.customData)) ??
      existing?.user_id ??
      (await this.userIdForCustomer(input.customerId));
    await this.db
      .prepare(
        `INSERT INTO paddle_subscriptions
          (id, customer_id, user_id, status, price_id, product_id, currency_code, quantity,
           started_at, current_period_start, current_period_end, next_billed_at, trial_ends_at,
           scheduled_change_action, scheduled_change_at, cancel_at_period_end, paused_at, canceled_at,
           paddle_created_at, paddle_updated_at, last_event_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           customer_id = excluded.customer_id,
           user_id = excluded.user_id,
           status = excluded.status,
           price_id = excluded.price_id,
           product_id = excluded.product_id,
           currency_code = excluded.currency_code,
           quantity = excluded.quantity,
           started_at = excluded.started_at,
           current_period_start = excluded.current_period_start,
           current_period_end = excluded.current_period_end,
           next_billed_at = excluded.next_billed_at,
           trial_ends_at = excluded.trial_ends_at,
           scheduled_change_action = excluded.scheduled_change_action,
           scheduled_change_at = excluded.scheduled_change_at,
           cancel_at_period_end = excluded.cancel_at_period_end,
           paused_at = excluded.paused_at,
           canceled_at = excluded.canceled_at,
           paddle_created_at = excluded.paddle_created_at,
           paddle_updated_at = excluded.paddle_updated_at,
           last_event_at = excluded.last_event_at,
           updated_at = excluded.updated_at
         WHERE excluded.last_event_at > paddle_subscriptions.last_event_at`
      )
      .bind(
        input.id,
        input.customerId,
        userId,
        input.status,
        input.priceId,
        input.productId,
        input.currencyCode,
        input.quantity,
        input.startedAt,
        input.currentPeriodStart,
        input.currentPeriodEnd,
        input.nextBilledAt,
        input.trialEndsAt,
        input.scheduledChangeAction,
        input.scheduledChangeAt,
        input.cancelAtPeriodEnd ? 1 : 0,
        input.pausedAt,
        input.canceledAt,
        input.paddleCreatedAt,
        input.paddleUpdatedAt,
        input.occurredAt,
        now,
        now
      )
      .run();
  }

  async upsertTransaction(input: PaddleTransactionInput): Promise<void> {
    const now = this.clock().toISOString();
    await this.db
      .prepare(
        `INSERT INTO paddle_transactions
          (id, customer_id, subscription_id, status, currency_code, total, billed_at,
           paddle_updated_at, last_event_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           customer_id = excluded.customer_id,
           subscription_id = excluded.subscription_id,
           status = excluded.status,
           currency_code = excluded.currency_code,
           total = excluded.total,
           billed_at = excluded.billed_at,
           paddle_updated_at = excluded.paddle_updated_at,
           last_event_at = excluded.last_event_at,
           updated_at = excluded.updated_at
         WHERE excluded.last_event_at > paddle_transactions.last_event_at`
      )
      .bind(
        input.id,
        input.customerId,
        input.subscriptionId,
        input.status,
        input.currencyCode,
        input.total,
        input.billedAt,
        input.paddleUpdatedAt,
        input.occurredAt,
        now,
        now
      )
      .run();
  }

  /**
   * The Paddle customer that belongs to this account.
   *
   * A customer linked by `user_id` wins. Failing that, an unlinked customer whose email
   * normalizes to the account's is the email bridge: Paddle creates the customer during
   * checkout, possibly before any of our webhooks run.
   */
  async customerForUser(
    userId: string,
    emailNormalized: string
  ): Promise<PaddleCustomerRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM paddle_customers
         WHERE user_id = ? OR (user_id IS NULL AND email_normalized = ?)
         ORDER BY CASE WHEN user_id = ? THEN 0 ELSE 1 END, updated_at DESC
         LIMIT 1`
      )
      .bind(userId, emailNormalized, userId)
      .first<Row>();
    return row ? mapCustomer(row) : null;
  }

  async subscriptionIdsForCustomer(customerId: string): Promise<string[]> {
    const rows = await this.db
      .prepare(
        `SELECT id FROM paddle_subscriptions
         WHERE customer_id = ?
         ORDER BY COALESCE(paddle_created_at, created_at) DESC
         LIMIT 25`
      )
      .bind(customerId)
      .all<{ id: string }>();
    return rows.map((row) => row.id);
  }

  async getSubscription(id: string): Promise<PaddleSubscriptionRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM paddle_subscriptions WHERE id = ?")
      .bind(id)
      .first<Row>();
    return row ? mapSubscription(row) : null;
  }

  async getCustomer(id: string): Promise<PaddleCustomerRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM paddle_customers WHERE id = ?")
      .bind(id)
      .first<Row>();
    return row ? mapCustomer(row) : null;
  }

  /**
   * Whether this account currently has paid access, and the subscription that decides it.
   *
   * The query accepts a subscription linked directly to the account or through its
   * customer row, and prefers a subscription that grants access over an older inactive
   * one. It reads only the local mirror: a request never waits on Paddle.
   */
  async accessForUser(user: { id: string; emailNormalized: string }): Promise<PaddleAccess> {
    const customer = await this.customerForUser(user.id, user.emailNormalized);
    const customerId = customer?.id ?? null;
    const row = await this.db
      .prepare(
        `SELECT s.* FROM paddle_subscriptions s
         LEFT JOIN paddle_customers c ON c.id = s.customer_id
         WHERE s.user_id = ? OR c.user_id = ? OR (? IS NOT NULL AND s.customer_id = ?)
         ORDER BY
           CASE WHEN s.status IN ('active', 'trialing', 'past_due') THEN 0 ELSE 1 END,
           COALESCE(s.paddle_created_at, s.created_at) DESC
         LIMIT 1`
      )
      .bind(user.id, user.id, customerId, customerId ?? "")
      .first<Row>();
    const subscription = row ? mapSubscription(row) : null;
    return {
      entitled: subscription ? PADDLE_ACCESS_STATUSES.includes(subscription.status) : false,
      status: subscription?.status ?? "none",
      customerId: subscription?.customerId ?? customerId,
      subscription,
    };
  }

  private async verifiedUserId(customData: Record<string, unknown> | null): Promise<string | null> {
    const raw = customData?.userId;
    if (typeof raw !== "string" || raw.trim().length === 0) return null;
    const candidate = raw.trim();
    const found = await this.db
      .prepare("SELECT id FROM users WHERE id = ?")
      .bind(candidate)
      .first<{ id: string }>();
    return found ? candidate : null;
  }

  private async userIdForEmail(emailNormalized: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT id FROM users WHERE email_normalized = ? LIMIT 1")
      .bind(emailNormalized)
      .first<{ id: string }>();
    return row?.id ?? null;
  }

  private async userIdForCustomer(customerId: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT user_id FROM paddle_customers WHERE id = ?")
      .bind(customerId)
      .first<{ user_id: string | null }>();
    return row?.user_id ?? null;
  }
}

function mapCustomer(row: Row): PaddleCustomerRecord {
  return {
    id: str(row, "id"),
    userId: nullableStr(row, "user_id"),
    email: str(row, "email"),
    emailNormalized: str(row, "email_normalized"),
    name: nullableStr(row, "name"),
    status: nullableStr(row, "status"),
    paddleUpdatedAt: nullableStr(row, "paddle_updated_at"),
    lastEventAt: str(row, "last_event_at"),
  };
}

function mapSubscription(row: Row): PaddleSubscriptionRecord {
  return {
    id: str(row, "id"),
    customerId: str(row, "customer_id"),
    userId: nullableStr(row, "user_id"),
    status: str(row, "status"),
    priceId: nullableStr(row, "price_id"),
    productId: nullableStr(row, "product_id"),
    currencyCode: nullableStr(row, "currency_code"),
    quantity: Number(row.quantity ?? 1),
    startedAt: nullableStr(row, "started_at"),
    currentPeriodStart: nullableStr(row, "current_period_start"),
    currentPeriodEnd: nullableStr(row, "current_period_end"),
    nextBilledAt: nullableStr(row, "next_billed_at"),
    trialEndsAt: nullableStr(row, "trial_ends_at"),
    scheduledChangeAction: nullableStr(row, "scheduled_change_action"),
    scheduledChangeAt: nullableStr(row, "scheduled_change_at"),
    cancelAtPeriodEnd: Number(row.cancel_at_period_end ?? 0) === 1,
    pausedAt: nullableStr(row, "paused_at"),
    canceledAt: nullableStr(row, "canceled_at"),
    paddleCreatedAt: nullableStr(row, "paddle_created_at"),
    paddleUpdatedAt: nullableStr(row, "paddle_updated_at"),
    lastEventAt: str(row, "last_event_at"),
  };
}
