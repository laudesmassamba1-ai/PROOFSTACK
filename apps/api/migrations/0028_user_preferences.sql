-- Per-user interface preferences.
--
-- Haptics used to live only in the browser's localStorage, so enabling or disabling
-- them on a phone did not follow the same person to a desktop. The flag belongs to the
-- account: it is not a security boundary, and every query that reads a user already
-- has the row.

ALTER TABLE users ADD COLUMN haptics_enabled INTEGER NOT NULL DEFAULT 1;
