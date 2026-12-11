-- Where a funnel event happened.
--
-- The onboarding funnel and the paywall share one table because they answer one
-- question: where does a person stop, and what do they do next. But they are not the
-- same surface, and counting a wall shown on /app/start as an onboarding screen would
-- make both reports wrong.
--
-- `surface` is nullable on purpose. Rows written before this migration have no surface
-- and stay readable: they are onboarding rows, which is what the only writer at the
-- time produced. A backfill would be a guess dressed as data.
ALTER TABLE onboarding_events ADD COLUMN surface TEXT;
CREATE INDEX IF NOT EXISTS idx_onboarding_events_surface
  ON onboarding_events(workspace_id, surface, at DESC);
