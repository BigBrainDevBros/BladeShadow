-- cloudflare/migrations/0008_play_stats.sql — 0008 Play Stats SQL.

CREATE TABLE IF NOT EXISTS play_visitors (vid TEXT PRIMARY KEY, first_day INTEGER NOT NULL, last_day INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_play_visitors_first ON play_visitors (first_day);
CREATE TABLE IF NOT EXISTS play_days (day INTEGER NOT NULL, vid TEXT NOT NULL, PRIMARY KEY (day, vid));
CREATE TABLE IF NOT EXISTS play_counts (day INTEGER NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0), PRIMARY KEY (day, k));

