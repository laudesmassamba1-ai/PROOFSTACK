-- The outbox becomes a queue, and every message knows which language to speak.
--
-- `next_attempt_at` is the whole rule: a row that has one will be tried again at that time,
-- a row without one is finished. A temporary refusal is therefore `failed` with a date, a
-- definitive one is `failed` without.
ALTER TABLE email_outbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE email_outbox ADD COLUMN next_attempt_at TEXT;
-- While a message is being handed to the mail server. Past this date the process died.
ALTER TABLE email_outbox ADD COLUMN locked_until TEXT;
-- A link that no longer works is not worth delivering.
ALTER TABLE email_outbox ADD COLUMN expires_at TEXT;

CREATE INDEX IF NOT EXISTS idx_email_outbox_due ON email_outbox (next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_created ON email_outbox (created_at DESC);

-- Last interface language used, 'fr' or 'en'. NULL: never seen, French.
ALTER TABLE users ADD COLUMN locale TEXT;
ALTER TABLE support_messages ADD COLUMN locale TEXT;
