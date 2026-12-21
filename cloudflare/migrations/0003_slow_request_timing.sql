-- cloudflare/migrations/0003_slow_request_timing.sql — 0003 Slow Request Timing SQL.

ALTER TABLE errs ADD COLUMN ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE errs ADD COLUMN ms_sum INTEGER NOT NULL DEFAULT 0;

