-- Indexes for statements that read a whole table today.
--
-- Found by running EXPLAIN QUERY PLAN on every literal statement of the store layer
-- (Docs/architecture/SCALE-500K.md). Each one below answered `SCAN <table>`:
--
--   reports(workspace_id, retained_until)
--     The lazy retention purge runs before every run list and every report read
--     (routes/workspace.ts). Without it the DELETE reads every tenant's reports. It also
--     serves the cascade when a workspace is deleted.
--   reports(retained_until), partial
--     The daily sweep across all workspaces.
--   findings(report_id)
--     Deleting a report cascades into findings. Without it each deleted report reads the
--     whole findings table.
--   payment_intents(provider_reference)
--     The lookup by provider reference alone. The existing unique index starts with
--     `provider`, so it cannot serve that query.
--   idempotency_keys(created_at), device_grants(expires_at)
--     The scheduled clean-ups.
--
-- Numbered 0040 on purpose: the master checkout carries 0032_scan_jobs.sql and other
-- sessions may add 0033 to 0039. The number only orders files. Indexes only: no table
-- or row changes, so applying it twice is a no-op.

CREATE INDEX IF NOT EXISTS idx_reports_workspace_retention
  ON reports(workspace_id, retained_until);

CREATE INDEX IF NOT EXISTS idx_reports_retention
  ON reports(retained_until) WHERE retained_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_findings_report ON findings(report_id);

CREATE INDEX IF NOT EXISTS idx_intents_provider_reference
  ON payment_intents(provider_reference);

CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);

CREATE INDEX IF NOT EXISTS idx_device_grants_expires ON device_grants(expires_at);
