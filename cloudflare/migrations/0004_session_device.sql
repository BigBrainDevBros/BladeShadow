-- cloudflare/migrations/0004_session_device.sql — 0004 Session Device SQL.

ALTER TABLE sessions ADD COLUMN dev TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_sessions_dev ON sessions(dev);

