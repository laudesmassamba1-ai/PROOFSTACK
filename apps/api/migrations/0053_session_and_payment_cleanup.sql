-- Indexes for the scheduled clean-ups and the payment sweep.
--
--   sessions(expires_at), auth_attempts(at), auth_tokens(expires_at), browser_sessions(updated_at)
--     The daily purge. Until now an expired session left the table only if the same person
--     signed in again, so every abandoned one stayed for good.
--   payment_intents(created_at), partial
--     The sweep of open payments runs every quarter of an hour and after an unmatched webhook.
--   subscriptions(current_period_end)
--     The daily reminder before a prepaid period ends.
--
-- Indexes only: no table or row changes.

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_at ON auth_attempts(at);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens(expires_at);

CREATE INDEX IF NOT EXISTS idx_browser_sessions_updated ON browser_sessions(updated_at);

CREATE INDEX IF NOT EXISTS idx_intents_open
  ON payment_intents(created_at) WHERE credited = 0 AND provider_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_period_end ON subscriptions(current_period_end);
