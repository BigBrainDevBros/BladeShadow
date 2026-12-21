-- cloudflare/migrations/0009_ai_training.sql — 0009 Ai Training SQL.

CREATE TABLE IF NOT EXISTS ai_training_matches (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  result INTEGER NOT NULL CHECK (result IN (-1, 0, 1)),
  rows_json TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_training_received ON ai_training_matches (received_at);

