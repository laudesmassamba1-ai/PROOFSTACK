-- Identities linked through "Continuer avec Google" / "Continuer avec GitHub".
--
-- One row per (provider, provider account). The provider's stable subject id is the key,
-- never the e-mail: an address can change hands at a provider, its id cannot. The e-mail
-- kept here is the verified address the provider returned when the link was made, for
-- the account page and the audit trail; identity decisions never read it back.
--
-- Numbered 0035 on purpose: 0033 and 0034 are left free for migrations prepared in a
-- parallel branch, so this file does not collide with them when both land.
CREATE TABLE IF NOT EXISTS oauth_identities (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github')),
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (provider, provider_user_id)
);

CREATE INDEX IF NOT EXISTS idx_oauth_identities_user ON oauth_identities (user_id);
