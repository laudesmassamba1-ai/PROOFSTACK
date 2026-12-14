-- Durable scan queue.
--
-- A scan is network work with an unpredictable duration: holding the HTTP request open
-- for a thousand URLs is how a batch turns into a lobby of timeouts. Jobs are written
-- first, then claimed by a worker, so the request only pays for validation and insertion.
--
-- The queue stores the target, not the request body. Credentials (`headers`, `login`)
-- must never be persisted: a queued job is a public URL and nothing else, which is also
-- why batch scanning stays a paid feature with no secret replay.
--
-- `available_at` carries retry backoff. `lease_until` is how a worker that died stops
-- owning its job: another worker may claim a running row whose lease expired, and the
-- attempt counter bounds the retries.
CREATE TABLE scan_jobs (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  project_id TEXT,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL,
  lease_until TEXT,
  audit_id TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

-- The claim query is always "oldest eligible job", so the index carries exactly that
-- order. The workspace index serves the status list a client polls.
CREATE INDEX idx_scan_jobs_claim ON scan_jobs(status, available_at, created_at);
CREATE INDEX idx_scan_jobs_workspace ON scan_jobs(workspace_id, status, created_at DESC);
-- Reclaiming a crashed worker is "oldest expired lease", not "oldest available job".
CREATE INDEX idx_scan_jobs_running_lease ON scan_jobs(status, lease_until);
