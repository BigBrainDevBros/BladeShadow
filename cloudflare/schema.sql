-- cloudflare/schema.sql — Schema SQL.

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    profile_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    password_algo TEXT NOT NULL DEFAULT 'sha256-v1',
    password_updated_at INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_users_deleted ON users(deleted_at) WHERE deleted_at > 0;

CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    dev TEXT NOT NULL DEFAULT '',   -- 属于哪台设备（devices.id）；老式 30 天令牌是空的
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    refresh TEXT NOT NULL UNIQUE,
    prev TEXT NOT NULL DEFAULT '',
    rotated_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    last_seen INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_dev ON sessions(dev);
CREATE TABLE IF NOT EXISTS refresh_used (
    h TEXT PRIMARY KEY,
    dev TEXT NOT NULL,
    at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS econ (
    uid TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    srv_json TEXT NOT NULL,
    ink INTEGER NOT NULL CHECK (ink >= 0),
    ver INTEGER NOT NULL CHECK (ver >= 0),
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS econ_nonce (
    uid TEXT NOT NULL,
    nonce TEXT NOT NULL,
    at INTEGER NOT NULL,
    res_json TEXT NOT NULL,
    PRIMARY KEY (uid, nonce)
);

CREATE TABLE IF NOT EXISTS econ_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    at INTEGER NOT NULL,
    act TEXT NOT NULL,
    ok INTEGER NOT NULL,
    ink0 INTEGER,
    ink1 INTEGER,
    detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_econ_log_uid ON econ_log (uid, at);
CREATE INDEX IF NOT EXISTS idx_econ_log_act ON econ_log (act, id);

CREATE TABLE IF NOT EXISTS sanctions (
    uid TEXT PRIMARY KEY,
    strikes INTEGER NOT NULL DEFAULT 0 CHECK (strikes >= 0),
    ban_until INTEGER NOT NULL DEFAULT 0,
    perm INTEGER NOT NULL DEFAULT 0 CHECK (perm IN (0, 1)),
    log_json TEXT NOT NULL DEFAULT '[]',
    at INTEGER NOT NULL DEFAULT 0,
    pardon INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate (
    k TEXT PRIMARY KEY,
    n INTEGER NOT NULL,
    reset INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mkt (
    id TEXT PRIMARY KEY,
    seller TEXT NOT NULL,
    k TEXT NOT NULL,
    st INTEGER NOT NULL CHECK (st >= -1),
    item_json TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 1),
    at INTEGER NOT NULL,
    state INTEGER NOT NULL DEFAULT 0 CHECK (state IN (0, 1, 2)),
    buyer TEXT,
    done_at INTEGER,
    paid INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
    tx TEXT
);
CREATE INDEX IF NOT EXISTS idx_mkt_k ON mkt (k, state, price);
CREATE INDEX IF NOT EXISTS idx_mkt_seller ON mkt (seller, state, paid);
CREATE INDEX IF NOT EXISTS idx_mkt_done ON mkt (state, done_at);

CREATE TABLE IF NOT EXISTS gift (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    ink INTEGER NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '{}',
    note TEXT NOT NULL,
    by TEXT NOT NULL,
    at INTEGER NOT NULL,
    until INTEGER NOT NULL,
    born INTEGER NOT NULL,
    off INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_gift_uid ON gift (uid, until);
CREATE TABLE IF NOT EXISTS gift_got (
    gid TEXT NOT NULL,
    uid TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (gid, uid)
);

CREATE TABLE IF NOT EXISTS code (
    code TEXT PRIMARY KEY,
    ink INTEGER NOT NULL DEFAULT 0,
    items_json TEXT NOT NULL DEFAULT '{}',
    note TEXT NOT NULL,
    by TEXT NOT NULL,
    at INTEGER NOT NULL,
    until INTEGER NOT NULL,
    uses INTEGER NOT NULL,
    got INTEGER NOT NULL DEFAULT 0,
    off INTEGER NOT NULL DEFAULT 0,
    CHECK (got <= uses)
);
CREATE TABLE IF NOT EXISTS code_got (
    code TEXT NOT NULL,
    uid TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (code, uid)
);

CREATE TABLE IF NOT EXISTS cfg (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    json TEXT NOT NULL,
    by TEXT NOT NULL,
    note TEXT NOT NULL,
    at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS presence (
    sid TEXT PRIMARY KEY,
    ip TEXT NOT NULL,
    st TEXT NOT NULL,
    seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_presence_seen ON presence (seen);

CREATE TABLE IF NOT EXISTS flags (
    k TEXT PRIMARY KEY,
    mode TEXT NOT NULL CHECK (mode IN ('off', 'dev', 'all')),
    by TEXT NOT NULL,
    note TEXT NOT NULL,
    at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    uid TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    act TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    dev TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_auth_log_uid ON auth_log(uid, at);
CREATE INDEX IF NOT EXISTS idx_auth_log_at ON auth_log(at);

CREATE TABLE IF NOT EXISTS admins (
    name TEXT PRIMARY KEY COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('view', 'econ', 'ban', 'all')),
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_algo TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    last_login INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS admin_sessions (
    token TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS errs (
    sig TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    msg TEXT NOT NULL,
    src TEXT NOT NULL,
    stack TEXT NOT NULL,
    meta TEXT NOT NULL,
    n INTEGER NOT NULL,
    first_at INTEGER NOT NULL,
    last_at INTEGER NOT NULL,
    ms INTEGER NOT NULL DEFAULT 0,
    ms_sum INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_errs_last ON errs (kind, last_at);

CREATE TABLE IF NOT EXISTS gboss (
    gen INTEGER PRIMARY KEY,
    hero TEXT NOT NULL,
    affix TEXT NOT NULL,
    max_hp INTEGER NOT NULL,
    hp INTEGER NOT NULL,
    started INTEGER NOT NULL,
    until INTEGER NOT NULL,
    ended INTEGER NOT NULL DEFAULT 0,
    killer TEXT,
    paid INTEGER NOT NULL DEFAULT 0,
    last INTEGER NOT NULL DEFAULT 0,
    last_tx TEXT
);
CREATE TABLE IF NOT EXISTS gboss_hit (
    gen INTEGER NOT NULL,
    uid TEXT NOT NULL,
    dmg INTEGER NOT NULL,
    runs INTEGER NOT NULL,
    last INTEGER NOT NULL,
    PRIMARY KEY (gen, uid)
);
CREATE TABLE IF NOT EXISTS gboss_try (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    gen INTEGER NOT NULL,
    started INTEGER NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    tx TEXT,
    dmg INTEGER NOT NULL DEFAULT 0,
    killed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_gboss_try_uid ON gboss_try (uid, started);
CREATE INDEX IF NOT EXISTS idx_gboss_try_done ON gboss_try (done, started);

CREATE TABLE IF NOT EXISTS saga_mark (
    hero TEXT NOT NULL,
    node TEXT NOT NULL,
    uid TEXT NOT NULL,
    pick TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (hero, node, uid)
);

CREATE TABLE IF NOT EXISTS chron (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    node INTEGER NOT NULL DEFAULT 0 CHECK (node >= 0),
    got INTEGER NOT NULL DEFAULT 0 CHECK (got >= 0),
    need INTEGER NOT NULL DEFAULT 1 CHECK (need >= 1),
    g TEXT NOT NULL DEFAULT 'kill',
    v INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS chron_rep (
    rid TEXT PRIMARY KEY,
    nonce TEXT NOT NULL,
    at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chron_rep_at ON chron_rep (at);
CREATE TABLE IF NOT EXISTS chron_part (
    node INTEGER NOT NULL,
    uid TEXT NOT NULL,
    amt INTEGER NOT NULL DEFAULT 0 CHECK (amt >= 0),
    PRIMARY KEY (node, uid)
);
CREATE INDEX IF NOT EXISTS idx_chron_part_uid ON chron_part (uid, node);
CREATE TABLE IF NOT EXISTS chron_done (
    node INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    line INTEGER NOT NULL DEFAULT 0,
    ink INTEGER NOT NULL DEFAULT 0 CHECK (ink >= 0),
    mj TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS chron_claim (
    node INTEGER NOT NULL,
    uid TEXT NOT NULL,
    cn TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (node, uid)
);
CREATE INDEX IF NOT EXISTS idx_chron_claim_uid ON chron_claim (uid, cn);

CREATE TABLE IF NOT EXISTS play_visitors (
    vid TEXT PRIMARY KEY,
    first_day INTEGER NOT NULL,
    last_day INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_play_visitors_first ON play_visitors (first_day);
CREATE TABLE IF NOT EXISTS play_days (
    day INTEGER NOT NULL,
    vid TEXT NOT NULL,
    PRIMARY KEY (day, vid)
);
CREATE TABLE IF NOT EXISTS play_counts (
    day INTEGER NOT NULL,
    k TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, k)
);

CREATE TABLE IF NOT EXISTS ai_training_matches (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    result INTEGER NOT NULL CHECK (result IN (-1, 0, 1)),
    rows_json TEXT NOT NULL,
    received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_training_received ON ai_training_matches (received_at);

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
