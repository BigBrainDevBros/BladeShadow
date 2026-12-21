-- cloudflare/migrations/0005_account_soft_delete.sql — 0005 Account Soft Delete SQL.

ALTER TABLE users ADD COLUMN deleted_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_users_deleted ON users(deleted_at) WHERE deleted_at > 0;

