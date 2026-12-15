-- One row per message that must leave once: a receipt reaches the API from the return page,
-- the webhook and the daily sweep. The claim is taken before sending and given back if the
-- mail server refuses, so a refusal is retried and a success is never repeated.
CREATE TABLE IF NOT EXISTS email_claims (
  claim_key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
