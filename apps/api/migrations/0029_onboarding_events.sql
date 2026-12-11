-- Onboarding funnel, first-party only.
--
-- No cookie, no IP address, no user agent: a client-generated session id groups the
-- screens of one visit, and the workspace and user are the ones the session already
-- proved. Rows are append-only. The onboarding state itself stays in
-- workspace_onboarding — this table answers "who saw what", not "where they are".
CREATE TABLE IF NOT EXISTS onboarding_events (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  step TEXT,
  plan_key TEXT,
  recommended_key TEXT,
  period TEXT,
  currency TEXT,
  project_count INTEGER,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_onboarding_events_workspace
  ON onboarding_events(workspace_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_events_session
  ON onboarding_events(workspace_id, session_id);
