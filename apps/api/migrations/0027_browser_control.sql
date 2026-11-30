-- Browser control handoff.
--
-- A shared session has exactly one driver at a time. The assistant may act only while
-- controller = 'ai'; a person clicking in the panel becomes the controller and the next
-- assistant action stops with browser_control_user instead of fighting over the page.
ALTER TABLE browser_sessions ADD COLUMN controller TEXT NOT NULL DEFAULT 'ai';
UPDATE browser_sessions SET controller = 'user' WHERE id LIKE 'bws_%';
CREATE INDEX IF NOT EXISTS browser_sessions_controller_idx
  ON browser_sessions (user_id, controller, updated_at DESC);
