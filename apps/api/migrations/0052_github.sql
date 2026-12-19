-- A workspace's GitHub account, and the repository behind each project.
--
-- The token is stored encrypted (AES-GCM under AI_KEYS_SECRET) and never sent back: the
-- interface only ever learns the account's login. The assistant writes to a repository
-- only through a branch of its own and a pull request a person merges.
CREATE TABLE IF NOT EXISTS github_connections (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  connected_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  login TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('token', 'oauth')),
  token_cipher TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_repositories (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  repo TEXT NOT NULL,
  default_branch TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_repositories_workspace
  ON project_repositories(workspace_id);

-- Every pull request the assistant opened, so the project page can list them.
CREATE TABLE IF NOT EXISTS repository_changes (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  branch TEXT NOT NULL,
  pull_number INTEGER NOT NULL,
  pull_url TEXT NOT NULL,
  title TEXT NOT NULL,
  files INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_repository_changes_project
  ON repository_changes(workspace_id, project_id, created_at);
