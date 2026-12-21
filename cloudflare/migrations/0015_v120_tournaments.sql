-- cloudflare/migrations/0015_v120_tournaments.sql — 0015 V120 Tournaments SQL.

CREATE TABLE IF NOT EXISTS public_tournaments (
    id TEXT PRIMARY KEY,
    host_uid TEXT NOT NULL,
    host_name TEXT NOT NULL,
    title TEXT NOT NULL,
    size INTEGER NOT NULL CHECK (size IN (4, 8, 16)),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
    code TEXT NOT NULL CHECK (length(code) <= 8192),
    updated_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_public_tournaments_updated ON public_tournaments (updated_at DESC);

