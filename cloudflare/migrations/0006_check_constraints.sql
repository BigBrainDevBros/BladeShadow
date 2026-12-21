-- cloudflare/migrations/0006_check_constraints.sql — 0006 Check Constraints SQL.

CREATE TABLE econ_new (uid TEXT PRIMARY KEY, state_json TEXT NOT NULL, srv_json TEXT NOT NULL, ink INTEGER NOT NULL CHECK (ink >= 0), ver INTEGER NOT NULL CHECK (ver >= 0), updated_at INTEGER NOT NULL);
INSERT INTO econ_new (uid, state_json, srv_json, ink, ver, updated_at) SELECT uid, state_json, srv_json, MAX(ink, 0), MAX(ver, 0), updated_at FROM econ;
DROP TABLE econ;
ALTER TABLE econ_new RENAME TO econ;

CREATE TABLE mkt_new (id TEXT PRIMARY KEY, seller TEXT NOT NULL, k TEXT NOT NULL, st INTEGER NOT NULL CHECK (st >= -1), item_json TEXT NOT NULL, price INTEGER NOT NULL CHECK (price >= 1), at INTEGER NOT NULL, state INTEGER NOT NULL DEFAULT 0 CHECK (state IN (0, 1, 2)), buyer TEXT, done_at INTEGER, paid INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)), tx TEXT);
INSERT INTO mkt_new (id, seller, k, st, item_json, price, at, state, buyer, done_at, paid, tx)
  SELECT id, seller, k, MAX(st, -1), item_json, MAX(price, 1), at, CASE WHEN state IN (0, 1, 2) THEN state ELSE 2 END, buyer, done_at, CASE WHEN paid = 0 THEN 0 ELSE 1 END, tx FROM mkt;
DROP TABLE mkt;
ALTER TABLE mkt_new RENAME TO mkt;
CREATE INDEX IF NOT EXISTS idx_mkt_k ON mkt (k, state, price);
CREATE INDEX IF NOT EXISTS idx_mkt_seller ON mkt (seller, state, paid);
CREATE INDEX IF NOT EXISTS idx_mkt_done ON mkt (state, done_at);

CREATE TABLE sanctions_new (uid TEXT PRIMARY KEY, strikes INTEGER NOT NULL DEFAULT 0 CHECK (strikes >= 0), ban_until INTEGER NOT NULL DEFAULT 0, perm INTEGER NOT NULL DEFAULT 0 CHECK (perm IN (0, 1)), log_json TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL DEFAULT 0, pardon INTEGER NOT NULL DEFAULT 0);
INSERT INTO sanctions_new (uid, strikes, ban_until, perm, log_json, at, pardon) SELECT uid, MAX(strikes, 0), ban_until, CASE WHEN perm = 0 THEN 0 ELSE 1 END, log_json, at, pardon FROM sanctions;
DROP TABLE sanctions;
ALTER TABLE sanctions_new RENAME TO sanctions;

