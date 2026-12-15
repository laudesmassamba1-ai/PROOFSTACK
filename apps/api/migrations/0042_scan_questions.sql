-- A scan that reaches a sign-in page asks the person for an account and waits. The answer may
-- arrive on another server than the one running the scan, so it passes through here: encrypted
-- in the browser for that one scan, whose key never leaves its memory, and deleted on pick-up.
CREATE TABLE IF NOT EXISTS scan_questions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  answer TEXT,
  expires_at TEXT NOT NULL
);
