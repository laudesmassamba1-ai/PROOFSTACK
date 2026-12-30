-- Paddle Billing fulfillment mirror.
--
-- Paddle stays the authority for money. These tables are a local, queryable shadow that
-- answers "which account is this customer?" and "does this account have paid access
-- right now?" without calling Paddle on every request.
--
-- Two columns on every mirror row explain how concurrent deliveries were resolved:
--   paddle_updated_at  the resource's updated_at as Paddle reported it
--   last_event_at      occurred_at of the last webhook applied to the row
-- Paddle does not order deliveries, so a handler writes only when its event is newer
-- than the last one applied. A late subscription.updated cannot roll an active
-- subscription back to trialing.
--
-- customer_id on subscriptions and transactions is deliberately not a foreign key:
-- Paddle does not promise that customer.created arrives before the events naming the
-- customer, and a foreign-key failure would drop an authentic subscription.

CREATE TABLE IF NOT EXISTS paddle_customers (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL,
  name TEXT,
  status TEXT,
  custom_data TEXT,
  paddle_updated_at TEXT,
  last_event_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paddle_customers_user ON paddle_customers(user_id);
CREATE INDEX IF NOT EXISTS idx_paddle_customers_email ON paddle_customers(email_normalized);

CREATE TABLE IF NOT EXISTS paddle_subscriptions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  price_id TEXT,
  product_id TEXT,
  currency_code TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  started_at TEXT,
  current_period_start TEXT,
  current_period_end TEXT,
  next_billed_at TEXT,
  trial_ends_at TEXT,
  scheduled_change_action TEXT,
  scheduled_change_at TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  paused_at TEXT,
  canceled_at TEXT,
  paddle_created_at TEXT,
  paddle_updated_at TEXT,
  last_event_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paddle_subscriptions_customer ON paddle_subscriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_paddle_subscriptions_user ON paddle_subscriptions(user_id, status);

CREATE TABLE IF NOT EXISTS paddle_transactions (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  subscription_id TEXT,
  status TEXT NOT NULL,
  currency_code TEXT,
  total TEXT,
  billed_at TEXT,
  paddle_updated_at TEXT,
  last_event_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_paddle_transactions_customer ON paddle_transactions(customer_id);
CREATE INDEX IF NOT EXISTS idx_paddle_transactions_subscription ON paddle_transactions(subscription_id);

-- Delivery ledger. Paddle retries a failed delivery with the same event_id, so the id
-- is the dedupe key. A row is written as 'received' before work starts and flipped to
-- 'processed' once every mirror row is written; a retry of a 'received' row is safe to
-- run again, a 'processed' row answers 200 duplicate and changes nothing.
CREATE TABLE IF NOT EXISTS paddle_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('received', 'processed')),
  received_at TEXT NOT NULL,
  processed_at TEXT
);
