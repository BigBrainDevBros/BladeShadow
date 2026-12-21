-- cloudflare/migrations/0002_password_columns.sql — 0002 Password Columns SQL.

ALTER TABLE users ADD COLUMN password_algo TEXT NOT NULL DEFAULT 'sha256-v1';
ALTER TABLE users ADD COLUMN password_updated_at INTEGER NOT NULL DEFAULT 0;

