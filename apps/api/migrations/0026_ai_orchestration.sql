-- AI orchestrator: a persisted ledger of what each chat turn actually consumed, and
-- project-scoped memory.
--
-- The ledger exists because the provider's token counts used to live only inside the
-- conversation JSON: a month could be spent without any row saying so. One row per
-- turn records the provider's own counts (never an estimate) and who paid for them
-- ('personal' key or 'managed' deployment key). No money amount is stored here: the
-- plan catalogue has no per-token price, and a price invented in code would be wrong.
--
-- `project_id` on workspace_memory scopes a fact to one project. NULL means the fact is
-- workspace-wide. Existing rows stay workspace-wide, which is what they already were.

CREATE TABLE IF NOT EXISTS ai_usage_ledger (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  conversation_id TEXT,
  project_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('personal', 'managed')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  calls INTEGER NOT NULL CHECK (calls >= 0),
  input_tokens INTEGER NOT NULL CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL CHECK (output_tokens >= 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_user_month
  ON ai_usage_ledger (workspace_id, user_id, created_at);

ALTER TABLE workspace_memory ADD COLUMN project_id TEXT;

CREATE INDEX IF NOT EXISTS idx_workspace_memory_project
  ON workspace_memory (workspace_id, project_id);
