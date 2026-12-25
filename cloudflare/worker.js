/** @module cloudflare/worker/00-runtime-and-http.js — 00 Runtime And Http module. */

import '../src/armory-core.js';
import { MIGRATIONS } from './migrations.gen.js';
import '../src/data/13-chron.js';

// --- Constants & State ---
const C = globalThis.ArmoryCore;

const CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};
const CORS_ORIGINS = ['https://bigbraindevbros.github.io', 'https://amfi-disable.github.io'];
const DEV_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2[0-9]|3[0-1])\.\d{1,3}\.\d{1,3}|[a-z0-9_-]+\.local)(:\d{1,5})?$/i;

// --- Internal Helpers ---
function corsOrigin(env, origin) {
  if (!origin) return '';
  const extra = String((env && env.CORS_ORIGINS) || '').split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);
  return CORS_ORIGINS.includes(origin) || extra.includes(origin) || DEV_ORIGIN.test(origin) ? origin : '';
}
async function withCors(request, env, ctx) {
  const url = new URL(request.url), origin = request.headers.get('Origin') || '';
  const rid = reqId(), t0 = Date.now();
  if (url.pathname.startsWith('/api/admin/')) {
    if (origin && origin !== url.origin) return error('管理接口只能从管理网页用', 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
    return tagged(await route(request, env, ctx, rid), request, url, env, ctx, rid, t0);
  }
  const allow = corsOrigin(env, origin);
  const res = request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await route(request, env, ctx, rid);
  if (res.status === 101 || res.webSocket) return res;
  const out = tagged(res, request, url, env, ctx, rid, t0);
  out.headers.append('Vary', 'Origin');
  if (allow) {
    out.headers.set('Access-Control-Allow-Origin', allow);
    for (const [k, v] of Object.entries(CORS_HEADERS)) out.headers.set(k, v);
  }
  return out;
}

// --- Constants & State ---
const D1_SHIELD_COOLDOWN_MS = 5 * 60e3;
const D1_SHIELD = {
  startedAt: Date.now(),
  winAt: 0,
  telemetryWritesWin: 0,
  telemetryWritesTotal: 0,
  telemetryShed: 0,
  rateMemHits: 0,
  playStatsCoalesced: 0,
  presenceDoHits: 0,
  presenceD1Coalesced: 0,
  v120CacheHits: 0,
  v120CacheMisses: 0,
  circuitOpenUntil: 0,
  lastQuotaErr: '',
};

// --- Internal Helpers ---
function d1QuotaError(err) {
  const msg = String((err && (err.message || err.cause || err)) || '');
  return /D1_ERROR|quota|limit exceeded|too many requests|exceeded.*writes|database.*overload/i.test(msg);
}
function d1ShieldTrip(err, now) {
  D1_SHIELD.circuitOpenUntil = Math.max(D1_SHIELD.circuitOpenUntil, now + D1_SHIELD_COOLDOWN_MS);
  D1_SHIELD.lastQuotaErr = String((err && err.message) || err || 'quota').slice(0, 120);
}
function d1TelemetryAllowed(env, now, weight = 1) {
  if (env && String(env.D1_TELEMETRY_SHED || '') === '1') { D1_SHIELD.telemetryShed++; return false; }
  if (now < D1_SHIELD.circuitOpenUntil) { D1_SHIELD.telemetryShed++; return false; }
  if (!D1_SHIELD.winAt || now - D1_SHIELD.winAt >= 60e3) { D1_SHIELD.winAt = now; D1_SHIELD.telemetryWritesWin = 0; }
  const rawBudget = env && env.D1_TELEMETRY_BUDGET_PER_MIN !== undefined ? Number(env.D1_TELEMETRY_BUDGET_PER_MIN) : 120;
  const budget = Number.isFinite(rawBudget) && rawBudget >= 0 ? rawBudget : 120;
  if (D1_SHIELD.telemetryWritesWin + weight > budget) { D1_SHIELD.telemetryShed++; return false; }
  D1_SHIELD.telemetryWritesWin += weight;
  D1_SHIELD.telemetryWritesTotal += weight;
  return true;
}
function d1ShieldSnapshot(env, now) {
  return {
    presenceMode: env && env.PRESENCE ? 'durable_object' : 'd1_fallback',
    telemetryWritesWin: D1_SHIELD.telemetryWritesWin,
    telemetryWritesTotal: D1_SHIELD.telemetryWritesTotal,
    telemetryShed: D1_SHIELD.telemetryShed,
    rateMemHits: D1_SHIELD.rateMemHits,
    playStatsCoalesced: D1_SHIELD.playStatsCoalesced,
    presenceDoHits: D1_SHIELD.presenceDoHits,
    presenceD1Coalesced: D1_SHIELD.presenceD1Coalesced,
    v120CacheHits: D1_SHIELD.v120CacheHits,
    v120CacheMisses: D1_SHIELD.v120CacheMisses,
    circuitOpen: now < D1_SHIELD.circuitOpenUntil,
    circuitOpenUntil: D1_SHIELD.circuitOpenUntil,
    lastQuotaErr: D1_SHIELD.lastQuotaErr,
    uptimeSec: Math.max(0, Math.floor((now - D1_SHIELD.startedAt) / 1000)),
  };
}

// --- Constants & State ---
const SLOW_MS = 1000;

// --- Internal Helpers ---
const reqId = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('');
function tagged(res, request, url, env, ctx, rid, t0) {
  if (res.status === 101 || res.webSocket) return res;
  const out = new Response(res.body, res);
  out.headers.set('X-Request-Id', rid);
  const ms = Date.now() - t0;
  const now = Date.now();
  if (ms >= SLOW_MS && env.DB && d1TelemetryAllowed(env, now, 1)) {
    const p = errRecord(env, 'slow', { msg: request.method + ' ' + url.pathname.replace(/\d+/g, ':n'), meta: { status: res.status, rid }, ms }, now)
      .catch(e => { if (d1QuotaError(e)) d1ShieldTrip(e, Date.now()); });
    if (ctx && ctx.waitUntil) ctx.waitUntil(p);
  }
  return out;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

// --- Constants & State ---
const ERR_CODE = { 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'too_large',
  426: 'upgrade_required', 429: 'rate_limited', 500: 'internal', 503: 'unavailable' };

// --- Internal Helpers ---
function error(message, status = 400, extra) {
  return json({ ok: false, error: message, code: ERR_CODE[status] || (status >= 500 ? 'internal' : 'bad_request'), ...(extra || {}) }, status);
}

// --- Constants & State ---
const ICE_STUN = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'];
const ICE_TTL = 6 * 3600;

// --- Internal Helpers ---
async function iceServers(env) {
  const out = { ok: true, iceServers: [{ urls: ICE_STUN }], turn: false };
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return out;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: ICE_TTL }),
    });
    if (!r.ok) { console.warn('turn creds', r.status); return out; }
    const d = await r.json();
    const list = (Array.isArray(d.iceServers) ? d.iceServers : [d.iceServers]).filter(x => x && x.username && x.credential);
    const turn = list.map(x => ({ urls: (Array.isArray(x.urls) ? x.urls : [x.urls]).filter(u => /^turns?:/.test(u)), username: x.username, credential: x.credential })).filter(x => x.urls.length);
    if (turn.length) { out.iceServers.push(...turn); out.turn = true; out.ttl = ICE_TTL; }
  } catch (e) { console.warn('turn creds', (e && e.message) || e); }
  return out;
}

// --- Constants & State ---
const DAY_MS = 86400e3;
const INK_OWE_ONE = 2500, INK_OWE_MAX = 4000;
const INK_IMPORT_CAP = 100000;
const REG_INK_CAP = 5000;
const INK_SPIKE = 50000;
const BODY_MAX = 300000;
const SKIN_RE = /^[a-z0-9_]{1,24}$/;
const BAN_MS = 24 * 3600e3;
const CODE_USES = 100000;
const RDM_MAX = 10, RDM_IP_MAX = 30;
const CODE_LOCAL = ['LOCK', 'RELOCK', 'RENYING666', 'RENYING888', 'SWORD2026', 'MOYUGIFT', 'ZODIAC2026STAR', C.UNIVERSAL_PROMO_CODE, C.HEIRLOOM_PROMO_CODE];
const LEGACY_CUTOFF = Date.UTC(2026, 9, 31);
const CODE_BUILTIN = {
  [C.UNIVERSAL_PROMO_CODE]: () => ({
    note: '全服全内容解锁礼',
    promoAll: true,
    ink: C.UNIVERSAL_PROMO_INK,
    cases: Object.fromEntries(C.CASES.map(c => [c, C.UNIVERSAL_PROMO_CASES])),
    term: 10,
    tags: 10,
    sigils: 100,
  }),
  [C.HEIRLOOM_PROMO_CODE]: () => ({
    note: '天工传世 · 器灵典藏全集',
    heirloomPromo: true,
    ink: 0,
    cases: {},
    term: 0,
    tags: 0,
  }),
};
const CODE_VOID = { ZODIAC2026STAR: it => it && it.src === 'code' && !!C.ITEM[it.k] && C.ITEM[it.k].col === 'c8' };

let schemaReady = null;
/** @module cloudflare/worker/10-auth-and-sessions.js — 10 Auth And Sessions: exports PW_ITER. */

// --- Internal Helpers ---
async function hasColumn(env, table, col) {
  try {
    const rows = (await env.DB.prepare('SELECT name FROM pragma_table_info(?)').bind(table).all()).results || [];
    return rows.some(r => String(r.name).toLowerCase() === col.toLowerCase());
  } catch (e) { return null; }
}
async function migrate(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sum TEXT NOT NULL, applied_at INTEGER NOT NULL)').run();
  const done = new Map(((await env.DB.prepare('SELECT id, sum FROM schema_migrations').all()).results || []).map(r => [r.id, r.sum]));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) {
      if (done.get(m.id) !== m.sum) console.warn(`迁移 ${m.name} 跑过以后又改了（sum ${done.get(m.id)} → ${m.sum}），不会重跑；要改表请加新的迁移文件`);
      continue;
    }
    const st = [env.DB.prepare('INSERT INTO schema_migrations (id, name, sum, applied_at) VALUES (?, ?, ?, ?)').bind(m.id, m.name, m.sum, Date.now())];
    for (const sql of m.sql) {
      const add = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/i.exec(sql);
      const has = add ? await hasColumn(env, add[1], add[2]) : false;
      if (has) continue;
      if (has === null) {   // 读不了表结构：单独加一次，已经有了 SQLite 会说 duplicate column
        try { await env.DB.prepare(sql).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
        continue;
      }
      st.push(env.DB.prepare(sql));
    }
    try { await env.DB.batch(st); }
    catch (e) {
      if (!(await env.DB.prepare('SELECT id FROM schema_migrations WHERE id = ?').bind(m.id).first())) throw e;
    }
  }
}
function ensureSchema(env) {
  if (!schemaReady) schemaReady = migrate(env).catch(e => { schemaReady = null; throw e; });
  return schemaReady;
}

// --- Constants & State ---
export const PW_ITER = 25000;
const PW_ALGO = 'pbkdf2-sha256:' + PW_ITER;

// --- Internal Helpers ---
async function pbkdf2(password, salt, iter) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: iter }, key, 256);
  return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function makePassword(env, user, password, now) {
  const salt = randHex(16);
  if (await flagOn(env, 'auth.pbkdf2', user, now)) return { hash: await pbkdf2(password, salt, PW_ITER), salt, algo: PW_ALGO };
  return { hash: await hashPassword(password, salt), salt, algo: 'sha256-v1' };
}
async function checkPassword(user, password) {
  const m = /^pbkdf2-sha256:(\d+)$/.exec(String(user.password_algo || ''));
  if (m) {
    const n = +m[1];
    return n >= 1000 && n <= 100000 && sameStr(await pbkdf2(password, user.salt, n), user.password_hash);
  }
  return sameStr(await hashPassword(password, user.salt), user.password_hash);
}

// --- Constants & State ---
const DUMMY_LOGIN_USER = {
  password_hash: '0'.repeat(64),
  salt: '0000000000000000',
  password_algo: 'pbkdf2-sha256:' + PW_ITER,
};

// --- Internal Helpers ---
async function burnPasswordCheck(password) {
  await checkPassword(DUMMY_LOGIN_USER, password);
}

async function hashPassword(password, salt) {
  const enc = new TextEncoder();
  const data = enc.encode(salt + ':' + password + ':renying_sword_salt_2026');
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(str) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}
const tokenKey = async token => 'h1:' + await sha256Hex(token);

// --- Constants & State ---
const PLAIN_TOKEN = /^[0-9a-f]{64}$/;

// --- Internal Helpers ---
async function sessionOf(env, token, cols, now) {
  if (!token || token.length > 128) return null;
  const key = await tokenKey(token);
  const r = await env.DB.prepare(`SELECT s.token AS stok, ${cols} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token IN (?1, ?2) AND s.expires_at > ?3 AND u.deleted_at = 0 ORDER BY s.token = ?1 DESC LIMIT 1`)
    .bind(key, PLAIN_TOKEN.test(token) ? token : key, now).first();
  if (r && r.stok !== key && await flagOn(env, 'auth.token_hash', r, now)) await env.DB.prepare('UPDATE sessions SET token = ?1 WHERE token = ?2').bind(key, token).run();
  return r;
}
async function newSession(env, user, now, dev = '', ttl = REFRESH_TTL) {
  const token = generateToken();
  const stored = (await flagOn(env, 'auth.token_hash', user, now)) ? await tokenKey(token) : token;
  await env.DB.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at, dev) VALUES (?, ?, ?, ?, ?)').bind(stored, user.id, now, now + ttl, dev).run();
  return token;
}

// --- Constants & State ---
const ACCESS_TTL = 30 * 60e3, REFRESH_TTL = 30 * 24 * 3600e3, REFRESH_RACE = 60e3;

// --- Internal Helpers ---
function deviceLabel(request) {
  const ua = String(request.headers.get('User-Agent') || '');
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || '未知设备';
}
async function newDevice(env, user, now, request) {
  const id = 'd_' + randHex(8), refresh = generateToken();
  await env.DB.prepare('INSERT INTO devices (id, user_id, refresh, created_at, expires_at, label, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, user.id, await tokenKey(refresh), now, now + REFRESH_TTL, deviceLabel(request), now).run();
  const token = await newSession(env, user, now, id, ACCESS_TTL);
  return { token, refresh, expiresIn: ACCESS_TTL / 1000, device: id };
}
async function issueLogin(env, user, now, request, body) {
  if (body && body.rt === 1 && await flagOn(env, 'auth.refresh', user, now)) return newDevice(env, user, now, request);
  return { token: await newSession(env, user, now) };
}
function dropDevice(env, id) {
  return env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE dev = ?').bind(id),
    env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id),
  ]);
}

// --- Constants & State ---
const AUTH_LOG_DAYS = 90;
const AUTH_ACTS = ['register', 'login', 'login_fail', 'logout', 'device_out', 'device_all', 'refresh_reuse', 'pw_admin'];

// --- Internal Helpers ---
async function authIp(env, ip) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(String(env.LOG_SALT || 'renying-auth-log')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(ip || '')));
  return Array.from(new Uint8Array(sig).slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function authLog(env, request, act, o = {}) {
  try {
    await env.DB.prepare('INSERT INTO auth_log (at, uid, name, act, ip, dev, note) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(Date.now(), o.uid || '', String(o.name || '').slice(0, 24), act, await authIp(env, clientIp(request)), o.dev || '', String(o.note || '').slice(0, 100)).run();
  } catch (e) { console.warn('auth_log', e && e.message); }
}

async function turnstileOn(env, user, now) {
  return !!(env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY) && flagOn(env, 'auth.turnstile', user, now);
}
async function turnstileOk(env, token, ip) {
  if (!token || typeof token !== 'string' || token.length > 2048) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }) });
    const j = await r.json();
    return j && j.success === true;
  } catch (e) { return false; }
}
const needTurnstile = msg => error(msg || '请先完成人机验证', 400, { need: 'turnstile' });

async function handleRefresh(env, request, body, now) {
  const refresh = String(body.refresh || '');
  if (!refresh) {   // 老式的 30 天令牌换成新的一套（换完老令牌就删掉）
    const token = getBearerToken(request);
    const r = await sessionOf(env, token, 'u.id AS id, u.username AS username, s.dev AS dev', now);
    if (!r || r.dev) return error('登录已过期，请重新登录', 401);
    if (!(await flagOn(env, 'auth.refresh', r, now))) return error('服务器还没开这个功能', 400);
    const out = await newDevice(env, r, now, request);
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(r.stok).run();
    return json({ ok: true, ...out });
  }
  if (refresh.length > 128) return error('登录已过期，请重新登录', 401);
  const h = await tokenKey(refresh);
  const d = await env.DB.prepare('SELECT d.id, d.user_id, u.username FROM devices d JOIN users u ON u.id = d.user_id WHERE d.refresh = ? AND d.expires_at > ? AND u.deleted_at = 0').bind(h, now).first();
  if (d) {
    const next = generateToken(), nh = await tokenKey(next);
    const up = await env.DB.prepare('UPDATE devices SET refresh = ?, prev = ?, rotated_at = ?, expires_at = ?, last_seen = ? WHERE id = ? AND refresh = ?')
      .bind(nh, h, now, now + REFRESH_TTL, now, d.id, h).run();
    if (!up.meta || !up.meta.changes) return error('别的标签页刚换过，读一下新的', 409, { race: true });
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO refresh_used (h, dev, at) VALUES (?, ?, ?)').bind(h, d.id, now),
      env.DB.prepare('DELETE FROM sessions WHERE dev = ? AND expires_at < ?').bind(d.id, now),
    ]);
    const token = await newSession(env, { id: d.user_id, username: d.username }, now, d.id, ACCESS_TTL);
    return json({ ok: true, token, refresh: next, expiresIn: ACCESS_TTL / 1000, device: d.id });
  }
  const used = await env.DB.prepare('SELECT dev FROM refresh_used WHERE h = ?').bind(h).first();
  if (!used) {
    const pending = await env.DB.prepare('SELECT rotated_at FROM devices WHERE prev = ? AND expires_at > ?').bind(h, now).first();
    if (pending && now - pending.rotated_at < REFRESH_RACE && body.insist !== true) return error('别的标签页刚换过，读一下新的', 409, { race: true });
    return error('登录已过期，请重新登录', 401);
  }
  const cur = await env.DB.prepare('SELECT id, user_id, prev, rotated_at FROM devices WHERE id = ?').bind(used.dev).first();
  if (!cur) return error('登录已过期，请重新登录', 401);
  if (cur.prev === h && now - cur.rotated_at < REFRESH_RACE && body.insist !== true) return error('别的标签页刚换过，读一下新的', 409, { race: true });
  await dropDevice(env, cur.id);
  await authLog(env, request, 'refresh_reuse', { uid: cur.user_id, dev: cur.id, note: body.insist === true ? '网页说本机没有更新的' : '' });
  return error('这个账号在这台设备上的登录已失效，请重新登录', 401, { reused: true });
}

function generateToken() {
  return randHex(32);
}
function randHex(nBytes) {
  const bytes = new Uint8Array(nBytes);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function rnd() {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return (a[0] * 2097152 + (a[1] >>> 11)) / 9007199254740992;
}

function sameStr(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

function getBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

async function authenticate(env, request) {
  const token = getBearerToken(request), now = Date.now();
  const r = await sessionOf(env, token, 'u.id AS id, u.username AS username, u.profile_json AS profile_json, u.created_at AS created_at, s.dev AS dev, (SELECT last_seen FROM devices WHERE id = s.dev) AS dseen', now);
  if (!r) return null;
  const { stok, dev, dseen, ...user } = r;
  if (dev && now - (dseen || 0) > 5 * 60e3) await env.DB.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').bind(now, dev).run();
  return { token, user, dev: dev || '' };
}

async function readBody(request) {
  const txt = await request.text().catch(() => '');
  if (txt.length > BODY_MAX) return null;
  try { const v = JSON.parse(txt || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
}

async function hit(env, k, limit, windowMs, now) {
  const r = await env.DB.prepare(
    'INSERT INTO rate (k, n, reset) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN rate.reset <= ?3 THEN 1 ELSE rate.n + 1 END, reset = CASE WHEN rate.reset <= ?3 THEN ?2 ELSE rate.reset END RETURNING n'
  ).bind(k, now + windowMs, now).first();
  return (r ? r.n : 1) <= limit;
}
async function peek(env, k, now) {
  const r = await env.DB.prepare('SELECT n, reset FROM rate WHERE k = ?').bind(k).first();
  return r && r.reset > now ? r.n : 0;
}

// --- Constants & State ---
const MEM_RATE = new Map();
const MEM_RATE_MAX = 8192;

// --- Internal Helpers ---
function hitMem(k, limit, windowMs, now) {
  D1_SHIELD.rateMemHits++;
  if (MEM_RATE.size > 4096) {
    for (const [mk, mv] of MEM_RATE) { if (mv.reset <= now) MEM_RATE.delete(mk); }
    while (MEM_RATE.size >= MEM_RATE_MAX) {
      const first = MEM_RATE.keys().next().value;
      if (first === undefined) break;
      MEM_RATE.delete(first);
    }
  }
  let e = MEM_RATE.get(k);
  if (!e || e.reset <= now) e = { n: 1, reset: now + windowMs };
  else e.n += 1;
  MEM_RATE.set(k, e);
  return e.n <= limit;
}
const clientIp = request => (request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown').split(',')[0].trim().slice(0, 64);

async function sanctionOf(env, uid) {
  const r = await env.DB.prepare('SELECT strikes, ban_until, perm, log_json, at, pardon FROM sanctions WHERE uid = ?').bind(uid).first();
  let log = [];
  try { log = r ? JSON.parse(r.log_json) : []; } catch (e) {}
  return { strikes: r ? r.strikes : 0, banUntil: r ? r.ban_until : 0, perm: !!(r && r.perm), log: Array.isArray(log) ? log : [], at: r ? r.at : 0, pardon: r ? r.pardon : 0 };
}
const isBanned = (rec, now) => rec.perm || rec.banUntil > now;
async function banOf(env, uid, now) {
  const rec = await sanctionOf(env, uid);
  return isBanned(rec, now) ? rec : null;
}
function banned(rec) {
  return error(rec.perm ? '账号已被永久封禁，如有异议请联系作者' : '账号封禁中，解封后才能同步存档和交易', 403, { ban: { perm: rec.perm, banUntil: rec.banUntil, strikes: rec.strikes } });
}
async function strike(env, uid, reason, now, src) {
  const rec = await sanctionOf(env, uid);
  rec.strikes += 1; rec.at = now;
  rec.log = rec.log.concat({ r: String(reason).slice(0, 60), at: now, src }).slice(-20);
  if (rec.strikes === 2) rec.banUntil = Math.max(rec.banUntil, now + BAN_MS);
  if (rec.strikes >= 3) rec.perm = true;
  await env.DB.prepare(
    'INSERT INTO sanctions (uid, strikes, ban_until, perm, log_json, at, pardon) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0) ON CONFLICT(uid) DO UPDATE SET strikes = ?2, ban_until = ?3, perm = ?4, log_json = ?5, at = ?6'
  ).bind(uid, rec.strikes, rec.banUntil, rec.perm ? 1 : 0, JSON.stringify(rec.log), now).run();
  await logRow(env, uid, now, 'strike', 1, null, null, `${src}:${reason}`);
  return rec;
}

function logStmt(env, uid, now, act, ok, ink0, ink1, detail) {
  return env.DB.prepare('INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid, now, act, ok ? 1 : 0, ink0, ink1, String(detail || '').slice(0, 400));
}
function logRow(...a) { return logStmt(...a).run(); }

function parseProfile(txt, name) {
  let p = null;
  try { p = JSON.parse(txt); } catch (e) {}
  if (!p || typeof p !== 'object' || Array.isArray(p)) p = { name, ink: 100, owned: ['qingfeng'] };
  return p;
}
function cleanSkins(a) {
  return Array.isArray(a) ? Array.from(new Set(a.filter(k => typeof k === 'string' && SKIN_RE.test(k)))).slice(0, 300) : [];
}
/** @module cloudflare/worker/20-economy-and-profiles.js — 20 Economy And Profiles: exports FLAGS. */

// --- Internal Helpers ---
function cleanEquip(e) {
  const o = {};
  if (e && typeof e === 'object' && !Array.isArray(e)) for (const [c, k] of Object.entries(e)) if (SKIN_RE.test(c) && typeof k === 'string' && (k === '' || SKIN_RE.test(k))) o[c] = k;
  return o;
}
const clampInk = (x, hi = 1e9) => Math.max(0, Math.min(hi, Math.floor(+x || 0)));
function srvBlank() { return { ap: {}, rv: {}, ed: 0, en: 0, ow: 0, gone: {} }; }
function parseObj(txt) { try { const v = JSON.parse(txt); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch (e) { return null; } }

async function loadEcon(env, uid, prof, now) {
  const sel = () => env.DB.prepare('SELECT state_json, srv_json, ink, ver FROM econ WHERE uid = ?').bind(uid).first();
  let row = await sel();
  if (!row) {
    const ink0 = clampInk(prof.ink), ink = Math.min(ink0, INK_IMPORT_CAP);
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO econ (uid, state_json, srv_json, ink, ver, updated_at) VALUES (?, ?, ?, ?, 0, ?)')
      .bind(uid, JSON.stringify(C.blank()), JSON.stringify(srvBlank()), ink, now).run();
    if (ins.meta && ins.meta.changes) await logRow(env, uid, now, 'open_account', 1, ink0, ink, ink < ink0 ? '老存档墨锭超过上限，按上限建账' : '');
    row = await sel();
  }
  const state = parseObj(row.state_json) || C.blank();
  return { state, stateJson: row.state_json, srv: Object.assign(srvBlank(), parseObj(row.srv_json) || {}), ink: row.ink, ver: row.ver };
}

function mergeSkins(list, st, srv, ev) {
  const via = new Set(Array.isArray(st.via) ? st.via : []), out = [];
  for (const k of cleanSkins(list)) {
    if (C.CS_KEYS.includes(k) && !via.has(k)) continue;
    if (C.isRetired(k) && srv.rh) continue;
    const g = srv.gone[k];
    if (g && !(ev >= g[0]) && !via.has(k)) continue;
    out.push(k);
  }
  for (const k of via) if (!out.includes(k)) out.push(k);
  return out;
}
function fixEquip(eq, skins) {
  const o = { ...eq };
  for (const [c, k] of Object.entries(o)) if (k && C.CS_KEYS.includes(k) && !skins.includes(k)) delete o[c];
  return o;
}
function overlay(prof, eco) {
  const p = { ...prof };
  delete p.armory; delete p.ledger;
  p.ink = eco.ink;
  p.skins = mergeSkins(p.skins, eco.state, eco.srv, eco.ver);
  p.equip = fixEquip(cleanEquip(p.equip), p.skins);
  if (eco && eco.state && eco.state.promoAll) {
    p.owned = Array.from(new Set([...(Array.isArray(p.owned) ? p.owned : []), ...C.HERO_IDS]));
  }
  return p;
}
function ledgerOut(eco, now) {
  const acks = Object.entries(eco.srv.ap).filter(([, v]) => now - v[0] < 3 * DAY_MS).sort((a, b) => b[1][0] - a[1][0]).slice(0, 200).map(([id]) => id);
  return { ink: eco.ink, ver: eco.ver, acks };
}
function inkAllow(eco, day, cfg) {
  const dm = eco.state && eco.state.dm, n = dm && dm.d === day ? Math.max(0, Math.min(C.MATCH_DAY_CAP, Math.floor(+dm.n || 0))) : 0;
  return Math.min(C.cv(cfg, 'ink.cap'), C.cv(cfg, 'ink.base') + C.cv(cfg, 'ink.match') * n);
}

// --- Constants & State ---
const LID = /^[0-9a-z]{8,32}$/;

// --- Internal Helpers ---
function applyDeltas(eco, deltas, now, cfg) {
  const day = C.day(now), srv = eco.srv, allow = inkAllow(eco, day, cfg);
  if (srv.ed !== day) { srv.ed = day; srv.en = 0; }
  srv.ow = Math.max(0, Math.min(INK_OWE_MAX, Math.floor(+srv.ow || 0)));
  if (!srv.rv || typeof srv.rv !== 'object') srv.rv = {};
  let capped = 0, forged = 0, n = 0, paid = 0, revoked = 0;
  for (const x of deltas.slice(0, 80)) {
    if (!x || typeof x.id !== 'string' || !LID.test(x.id) || srv.ap[x.id]) continue;
    if (Array.isArray(x.r)) {   // 撤回（本机反作弊抓到凭空多出来的墨锭）：点名的几条收入作废。只能扣，不能退花销
      for (const rid of x.r.slice(0, 40)) {
        if (typeof rid !== 'string' || !LID.test(rid)) continue;
        const a = srv.ap[rid];
        if (!a) { srv.rv[rid] = now; continue; }
        const g = Math.max(0, Math.floor(+a[1] || 0)), q = Math.max(0, Math.floor(+a[2] || 0));
        eco.ink = Math.max(0, eco.ink - g); srv.ow = Math.max(0, srv.ow - q); revoked += g;
        srv.ap[rid] = [a[0], 0, 0];
      }
      srv.ap[x.id] = [now, 0, 0]; n++;
      continue;
    }
    let d = Math.trunc(+x.d);
    if (!Number.isFinite(d)) d = 0;
    d = Math.max(-1e9, Math.min(1e9, d));
    if (d > 0 && srv.rv[x.id]) { delete srv.rv[x.id]; srv.ap[x.id] = [now, 0, 0]; n++; continue; }
    let q = 0;
    if (d > 0) {
      if (d > INK_SPIKE) forged = Math.max(forged, d);
      const g = Math.min(d, Math.max(0, allow - srv.en)), rest = d - g;
      srv.en += g;
      if (rest > 0) { capped += rest; if (d <= INK_OWE_ONE) { q = Math.min(rest, INK_OWE_MAX - srv.ow); srv.ow += q; } }
      d = g;
    }
    eco.ink = Math.max(0, eco.ink + d);
    srv.ap[x.id] = [now, Math.max(0, d), q];
    n++;
  }
  const pay = Math.min(srv.ow, Math.max(0, allow - srv.en));
  if (pay > 0) {
    srv.ow -= pay; srv.en += pay; eco.ink += pay; paid = pay;
    let left = pay;
    for (const [id, a] of Object.entries(srv.ap).filter(([, a]) => Array.isArray(a) && a[2] > 0).sort((x, y) => x[1][0] - y[1][0])) {
      if (left <= 0) break;
      const t = Math.min(a[2], left);
      srv.ap[id] = [a[0], a[1] + t, a[2] - t]; left -= t;
    }
  }
  const ids = Object.entries(srv.ap).filter(([, v]) => Array.isArray(v) && now - v[0] < 14 * DAY_MS).sort((a, b) => b[1][0] - a[1][0]).slice(0, 600);
  srv.ap = Object.fromEntries(ids);
  srv.rv = Object.fromEntries(Object.entries(srv.rv).filter(([, t]) => now - t < 14 * DAY_MS).sort((a, b) => a[1] - b[1]).slice(-200));
  return { capped, forged, n, paid, owed: srv.ow, allow, revoked };
}
function pruneGone(srv, now) {
  srv.gone = Object.fromEntries(Object.entries(srv.gone).filter(([, v]) => Array.isArray(v) && now - v[1] < 30 * DAY_MS).slice(-200));
}

// --- Constants & State ---
const TXC = ' AND EXISTS (SELECT 1 FROM mkt WHERE id = ? AND tx = ?)';
const TXM = ' AND (SELECT COUNT(*) FROM mkt WHERE seller = ? AND tx = ?) = ?';

// --- Internal Helpers ---
const txSql = tx => !tx ? '' : Array.isArray(tx) ? TXC : TXM;
const txBinds = tx => !tx ? [] : Array.isArray(tx) ? tx : [tx.seller, tx.tag, tx.n];
const guard = (env, sql, binds, uid, ver, tx) => env.DB.prepare(`${sql} EXISTS (SELECT 1 FROM econ WHERE uid = ? AND ver = ?)${txSql(tx)}`).bind(...binds, uid, ver, ...txBinds(tx));
const ins = (env, sql, binds, uid, ver, tx) => guard(env, sql + ' WHERE', binds, uid, ver, tx);
function userWrite(env, uid, prof, now, ver, tx) {
  return guard(env, 'UPDATE users SET profile_json = ?, updated_at = ? WHERE id = ? AND', [JSON.stringify(prof), now, uid], uid, ver, tx);
}
function econWrite(env, uid, ver, now, srv, ink, stateJson, tx) {
  return env.DB.prepare(`UPDATE econ SET state_json = ?, srv_json = ?, ink = ?, ver = ver + 1, updated_at = ? WHERE uid = ? AND ver = ?${txSql(tx)}`)
    .bind(stateJson, JSON.stringify(srv), ink, now, uid, ver, ...txBinds(tx));
}

// --- Constants & State ---
let CFG_CACHE = { at: 0, id: 0, cfg: {} };

// --- Internal Helpers ---
async function cfgNow(env, now) {
  if (CFG_CACHE.at && now - CFG_CACHE.at < 30e3 && now >= CFG_CACHE.at) return CFG_CACHE.cfg;
  const r = await env.DB.prepare('SELECT id, json FROM cfg ORDER BY id DESC LIMIT 1').first();
  const c = r ? C.cleanCfg(parseObj(r.json) || {}) : { cfg: {} };
  CFG_CACHE = { at: now, id: r ? r.id : 0, cfg: c.cfg || {} };
  return CFG_CACHE.cfg;
}

// --- Constants & State ---
export const FLAGS = {
  'auth.turnstile': ['all', '注册、输错几次后的登录要过人机验证（Worker 里没设 TURNSTILE_SITEKEY 和 TURNSTILE_SECRET 时不管开没开都跳过）', false],
  'auth.refresh': ['dev', '登录令牌 30 分钟过期，网页用续期令牌自己换新的；偷来的续期令牌一用，整台设备退出（关掉：发老式的 30 天令牌，已经发出去的照样能用）', false],
  'auth.pbkdf2': ['all', '新密码用 PBKDF2 存，老号登录成功时换成 PBKDF2（关掉：新密码用老办法存；两种照样都认）', false],
  'auth.token_hash': ['all', '新登录的令牌在数据库里只存哈希，旧的用到时换成哈希（关掉：新令牌存原文；两种照样都认）', false],
};
const FLAG_MODES = ['off', 'dev', 'all'];
let FLAG_CACHE = { db: null, at: 0, rows: {} };

// --- Internal Helpers ---
async function flagRows(env, now) {
  const c = FLAG_CACHE;
  if (c.db === env.DB && c.at && now - c.at < 30e3 && now >= c.at) return c.rows;
  const rows = {};
  for (const r of (await env.DB.prepare('SELECT k, mode, by, note, at FROM flags').all()).results || []) rows[r.k] = r;
  FLAG_CACHE = { db: env.DB, at: now, rows };
  return rows;
}
const isDevUser = user => !!user && String(user.username || '').toLowerCase() === 'dev';
function flagMode(rows, k) { const r = rows[k]; return r && FLAG_MODES.includes(r.mode) ? r.mode : (FLAGS[k] ? FLAGS[k][0] : 'off'); }
async function flagOn(env, k, user, now) {
  const m = flagMode(await flagRows(env, now), k);
  return m === 'all' || (m === 'dev' && isDevUser(user));
}
async function flagsFor(env, user, now) {
  const rows = await flagRows(env, now), out = {};
  for (const [k, [, , client]] of Object.entries(FLAGS)) if (client) { const m = flagMode(rows, k); out[k] = m === 'all' || (m === 'dev' && isDevUser(user)); }
  return out;
}

async function giftsFor(env, user, now) {
  return (await env.DB.prepare("SELECT id, ink, items_json, note FROM gift WHERE (uid = ? OR uid = '*') AND off = 0 AND at <= ? AND until > ? AND born > ? AND NOT EXISTS (SELECT 1 FROM gift_got x WHERE x.gid = gift.id AND x.uid = ?) ORDER BY at LIMIT 10")
    .bind(user.id, now, now, Math.floor(+user.created_at || 0), user.id).all()).results || [];
}
function giftItems(txt) {   // 一份补偿里的东西：{ cases: { c1: 2 }, term: 1, tags: 1, skins: [{ k, st }] }，数都夹在 0 ~ 100；全服肉鸽发的还有 skin（只认星座武器箱的款）
  const o = parseObj(txt) || {}, cases = {};
  for (const c of C.CASES) { const n = Math.floor(+(o.cases && o.cases[c]) || 0); if (n > 0) cases[c] = Math.min(100, n); }
  const one = x => Math.max(0, Math.min(100, Math.floor(+x || 0)));
  const out = { cases, term: one(o.term), tags: one(o.tags), skins: [] };
  if (typeof o.skin === 'string' && C.isItem(o.skin) && C.ITEM[o.skin].col === 'c8') out.skin = o.skin;
  if (Array.isArray(o.skins)) {
    out.skins = o.skins.map(x => {
      const k = typeof x === 'string' ? x : (x && x.k);
      if (!C.isItem(k)) return null;
      const st = x && x.st !== undefined ? (x.st >= 0 ? Math.floor(+x.st || 0) : -1) : -1;
      return { k, st };
    }).filter(Boolean).slice(0, 20);
  }
  return out;
}

// --- Constants & State ---
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// --- Internal Helpers ---
const codeKey = x => { const k = String(x || '').trim().toUpperCase(); return /^[A-Z0-9]{4,20}$/.test(k) ? k : ''; };
function randCode(n = 10) {   // 只收 248（31 的 8 倍）以下的字节，每个字符出现的机会一样
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < n) out += CODE_ABC[b % 31];
  return out;
}

const itemRef = it => `${it.k}#${it.i}${+it.st >= 0 ? ' st' + (+it.st | 0) : ''}`;
function itemDiff(a, b) {
  const ids = x => { const m = new Map(); for (const it of Array.isArray(x && x.inv) ? x.inv : []) if (it && Number.isInteger(+it.i)) m.set(+it.i, it);
    for (const L of Array.isArray(x && x.lst) ? x.lst : []) if (L && L.it && Number.isInteger(+L.it.i)) m.set(+L.it.i, L.it); return m; };
  const m0 = ids(a), m1 = ids(b);
  const rm = [...m0.values()].filter(it => !m1.has(+it.i)).map(itemRef), ad = [...m1.values()].filter(it => !m0.has(+it.i)).map(itemRef);
  return { rm: rm.length ? rm : undefined, ad: ad.length ? ad : undefined };
}
function logDetail(d) {
  const n = k => Array.isArray(d[k]) ? d[k].length : undefined;
  let txt = JSON.stringify(d);
  for (const keep of [60, 20, 5, 0]) {
    if (txt.length <= 2000) return txt;
    const o = { ...d };
    for (const k of ['rm', 'ad']) if (Array.isArray(d[k]) && d[k].length > keep) { o[k] = d[k].slice(0, keep); o[k + 'N'] = d[k].length; }
    if (!keep) o.a = undefined;
    txt = JSON.stringify(o);
  }
  return txt.length <= 2000 ? txt : JSON.stringify({ r: String(d.r).slice(0, 200), rmN: n('rm'), adN: n('ad') });
}

// --- Constants & State ---
const QUIET = ['sync', 'matchStart', 'claimCode'];

// --- Internal Helpers ---
async function handleEcon(env, auth, body, now, ip) {
  const uid = auth.user.id;
  const act = String(body.act || ''), nonce = String(body.nonce || '');
  const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
  if (!C.ACTIONS.includes(act)) return error('不认识的操作');
  if (!/^[0-9a-f]{16,64}$/.test(nonce)) return error('请求格式不对');
  if (JSON.stringify(args).length > 4000) return error('请求太大', 413);
  const ban = await banOf(env, uid, now);
  if (ban) return banned(ban);
  if (!(await hit(env, 'econ:' + uid, 90, 60e3, now))) return error('操作太快了，歇一会儿再试', 429);
  if (!(await hit(env, 'econday:' + uid, 4000, DAY_MS, now))) return error('今天的操作次数用完了，明天再来', 429);
  const cfg = await cfgNow(env, now);
  const freshProfile = async () => {
    const r = await env.DB.prepare('SELECT profile_json FROM users WHERE id = ?').bind(uid).first();
    return parseProfile(r ? r.profile_json : '', auth.user.username);
  };
  const requestKey = await sha256Hex(JSON.stringify([act, args], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value));
  const readReceipt = async () => {
    const seen = await env.DB.prepare('SELECT res_json FROM econ_nonce WHERE uid = ? AND nonce = ?').bind(uid, nonce).first();
    if (!seen) return null;
    const { requestKey: savedKey, ...out } = JSON.parse(seen.res_json);
    if (savedKey !== undefined && savedKey !== requestKey) return error('请求编号已用于其他操作', 409);
    const eco = await loadEcon(env, uid, await freshProfile(), now);
    return json({ ok: true, ...out, state: C.publicState(C.normalize(eco.state, { now, uid })), ledger: ledgerOut(eco, now), cfg, replay: true });
  };
  const receipt = await readReceipt();
  if (receipt) return receipt;
  let code = null;
  if (act === 'claimCode') {
    if ((await peek(env, 'rdm:' + uid, now)) >= RDM_MAX || (await peek(env, 'rdmip:' + ip, now)) >= RDM_IP_MAX) return error('兑换码输错太多次了，一小时后再试', 429);
    const k = codeKey(args.code);
    if (k && CODE_BUILTIN[k]) {
      const alreadyGot = !!(await env.DB.prepare('SELECT 1 FROM code_got WHERE code = ? AND uid = ?').bind(k, uid).first());
      const def = CODE_BUILTIN[k]();
      if (alreadyGot && !def.promoAll && !def.heirloomPromo) return (await readReceipt()) || error('这个兑换码你已经领过了');
      code = { code: k, ink: 0, cases: {}, term: 0, tags: 0, builtin: true, alreadyGot, ...def };
    }
    const row = code ? null : k ? await env.DB.prepare('SELECT code, ink, items_json, note, until, uses, got, off, EXISTS (SELECT 1 FROM code_got x WHERE x.code = code.code AND x.uid = ?) AS mine FROM code WHERE code = ?').bind(uid, k).first() : null;
    if (code) { /* 游戏里自带的码，上面已经核对过 */ }
    else if (!row || row.off || row.until <= now) {
      await hit(env, 'rdm:' + uid, 1e9, 3600e3, now);
      await hit(env, 'rdmip:' + ip, 1e9, 3600e3, now);
      return error('兑换码无效或已过期');
    }
    else {
      if (row.mine) return (await readReceipt()) || error('这个兑换码你已经领过了');
      if (row.got >= row.uses) return (await readReceipt()) || error('这个兑换码已经被领完了');
      code = { code: row.code, note: row.note, ink: clampInk(row.ink, 1e6), ...giftItems(row.items_json) };
    }
  }
  const ttl = C.cv(cfg, 'mktDays') * DAY_MS;
  await env.DB.prepare('UPDATE mkt SET state = 2, done_at = ? WHERE seller = ? AND state = 0 AND at < ?').bind(now, uid, now - ttl).run();
  for (let attempt = 0; attempt < 5; attempt++) {
    const prof = await freshProfile();
    const eco = await loadEcon(env, uid, prof, now);
    const existing = await readReceipt();
    if (existing) return existing;
    const skins0 = mergeSkins(prof.skins, eco.state, eco.srv, eco.ver);
    const paid = (await env.DB.prepare('SELECT id, k, st, price, done_at AS at FROM mkt WHERE seller = ? AND state = 1 AND paid = 0 ORDER BY done_at LIMIT 40').bind(uid).all()).results || [];
    const dupeNeed = act === 'listDupes' ? Math.max(C.LIST_BATCH, Math.min(2000, C.dupePlan(eco.state).items.length)) : 0;
    const openMarketIds = act === 'fullAuto' ? new Set(((await env.DB.prepare('SELECT id FROM mkt WHERE seller = ? AND state = 0').bind(uid).all()).results || []).map(r => r.id)) : null;
    const mkt = { id: randHex(8), ids: act === 'listDupes' ? Array.from({ length: dupeNeed }, () => randHex(8)) : null, openIds: openMarketIds, row: null, out: null };
    if ((act === 'buy' || act === 'cancel') && C.isLid(args.l)) {
      const r0 = await env.DB.prepare('SELECT id, seller, k, st, item_json, price, state, at FROM mkt WHERE id = ?').bind(args.l).first();
      if (r0) mkt.row = { id: r0.id, seller: r0.seller, k: r0.k, st: r0.st, price: r0.price, state: r0.state, item: parseObj(r0.item_json), expired: r0.state === 0 && r0.at < now - ttl };
    }
    const lst0 = (Array.isArray(eco.state.lst) ? eco.state.lst : []).filter(L => L && C.isLid(L.l)).sort((a, b) => (+a.t || 0) - (+b.t || 0)).slice(0, C.LIST_CHECK);
    let back = [];
    if (lst0.length) {
      const rows = (await env.DB.prepare(`SELECT id, state FROM mkt WHERE id IN (${lst0.map(() => '?').join(', ')})`).bind(...lst0.map(L => L.l)).all()).results || [];
      const stOf = new Map(rows.map(r => [r.id, r.state]));
      back = lst0.filter(L => !stOf.has(L.l) || stOf.get(L.l) === 2).map(L => L.l);
    }
    const gifts = await giftsFor(env, auth.user, now), got = [];
    let state0 = eco.state, ink0 = eco.ink;
    const giftSkins = [];
    if (gifts.length || code) {
      state0 = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid });
      for (const g of gifts) {
        const it = giftItems(g.items_json), ink = clampInk(g.ink, 1e6);
        ink0 += ink;
        for (const [c, n] of Object.entries(it.cases)) state0.cases[c] += n;
        state0.term += it.term; state0.tags += it.tags;
        if (it.skin) giftSkins.push({ k: it.skin, st: -1, src: 'rouge' });
        if (Array.isArray(it.skins)) for (const sk of it.skins) giftSkins.push({ ...sk, src: 'gift' });
        got.push({ id: g.id, note: g.note, ink, ...it });
      }
      if (code && !code.promoAll) {   // 普通兑换码里的东西先放进去（全服通用解锁码走下面的 C.applyPromoAll）
        ink0 += code.ink;
        for (const [c, n] of Object.entries(code.cases)) state0.cases[c] += n;
        state0.term += code.term; state0.tags += code.tags;
        if (code.skin) giftSkins.push({ k: code.skin, st: -1, src: 'code' });
        if (Array.isArray(code.skins)) for (const sk of code.skins) giftSkins.push({ ...sk, src: 'code' });
      }
    }
    const E = { now, rnd, uid, ink: ink0, skins: skins0.slice(), equip: fixEquip(cleanEquip(prof.equip), skins0), server: true, paid, back, mkt, cfg };
    if (!(eco.state && eco.state.rw && eco.state.rw.seeded)) E.seed = { ss: prof.stageStars, sg: prof.saga };
    let legacy = null;
    if (!eco.srv.lg && Math.floor(+auth.user.created_at || 0) < LEGACY_CUTOFF) {
      legacy = skins0.filter(k => C.isItem(k) && !eco.state.inv.some(x => x.k === k) && !(eco.state.via || []).includes(k));
      if (legacy.length) {
        if (state0 === eco.state) state0 = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid });
        for (const k of legacy) { C.addItem(state0, C.mkItem(state0, k, 'legacy', rnd, { st: -1 }), E); if (!state0.via.includes(k)) state0.via.push(k); }
      }
    }
    let retired = null;
    if (!eco.srv.rh) {
      const s1 = state0 === eco.state ? C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid }) : state0;
      retired = await retiredRestore(env, uid, s1, E, retiredGone(eco.state, prof), now);
      if (retired) state0 = s1;
    }
    let voided = null;
    if (!eco.srv.zv) {
      for (const [k, isV] of Object.entries(CODE_VOID)) {
        if (!(await env.DB.prepare('SELECT 1 FROM code_got WHERE code = ? AND uid = ?').bind(k, uid).first())) continue;
        if (state0 === eco.state) state0 = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid });
        voided = voided || { code: [], inv: [], lst: [] };
        voided.code.push(k);
        for (const it of state0.inv.filter(isV)) { C.dropItem(state0, it.i, E); voided.inv.push(it.k); }
        const open = new Set(((await env.DB.prepare('SELECT id FROM mkt WHERE seller = ? AND state = 0').bind(uid).all()).results || []).map(r => r.id));
        state0.lst = state0.lst.filter(L => { if (!isV(L.it) || !open.has(L.l)) return true; voided.lst.push(L.l); return false; });
      }
    }
    for (const sk of giftSkins) {
      const k = typeof sk === 'string' ? sk : (sk && sk.k), st = sk && sk.st !== undefined ? sk.st : -1;
      const src = (sk && sk.src) || (C.ITEM[k] && C.ITEM[k].col === 'c8' ? 'rouge' : 'gift');
      if (state0.inv.length < C.INV_MAX && C.isItem(k)) {
        C.addItem(state0, C.mkItem(state0, k, src, rnd, { st }), E);
      }
    }
    if (code && code.heirloomPromo) {
      const hrRes = C.applyHeirloomPromo(state0, E);
      if (code.alreadyGot && !hrRes.changed) return error('这个兑换码你已经领过了');
      code.n = hrRes.added;
      code.synced = !!code.alreadyGot;
    } else if (code && code.promoAll) {
      const promoRes = C.applyPromoAll(state0, E, { firstClaim: !code.alreadyGot && !state0.promoAll });
      if (code.alreadyGot && !promoRes.changed) return error('这个兑换码你已经领过了');
      code.n = promoRes.addedSkins;
      code.synced = !!code.alreadyGot;
      if (code.alreadyGot) { code.ink = 0; code.cases = {}; code.term = 0; code.tags = 0; code.sigils = 0; }
    } else if (state0 && state0.promoAll) {
      const needSync = Object.keys(C.ITEM).some(k => !(state0.promoKeys || []).includes(k))
        || Object.keys(C.BADGES).some(b => !state0.badgeOwned || state0.badgeOwned[b] !== 'purpgold')
        || Object.keys(C.PETS).some(p => !state0.petOwned || state0.petOwned[p] !== 'immortal')
        || C.HERO_IDS.some(h => !state0.heroKOs || (state0.heroKOs[h] || 0) < 300);
      if (needSync) {
        if (state0 === eco.state) state0 = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid });
        C.applyPromoAll(state0, E, { firstClaim: false });
      }
    }
    if (code && code.items) {   // 兑换码送的饰品：库存里没有这一款的才放一件进去（普通版）
      let n = 0;
      for (const k of code.items) if (C.isItem(k) && !state0.inv.some(x => x.k === k) && state0.inv.length < C.INV_MAX) { C.addItem(state0, C.mkItem(state0, k, 'code', rnd, { st: -1 }), E); n++; }
      code.n = n;
    }
    const equip0 = { ...E.equip };
    const r = C.run(state0, act, args, E);
    const res = r.res || {}, st = r.state, stJson = JSON.stringify(st);
    const add = E.skins.filter(k => !skins0.includes(k)), del = skins0.filter(k => !E.skins.includes(k));
    const eq = {};
    for (const c of new Set([...Object.keys(equip0), ...Object.keys(E.equip)])) if (equip0[c] !== E.equip[c]) eq[c] = E.equip[c] === undefined ? null : E.equip[c];
    const out = { res, sold: r.sold || [] };
    if (r.back && r.back.length) out.back = r.back.map(({ k, st }) => ({ k, st }));
    if (code) { const { items, builtin, ...c } = code; out.code = c; }
    const bad = [E.ink, st.tags, st.term, ...Object.values(st.cases), ...st.inv.map(x => x.st + 1)].find(v => !Number.isSafeInteger(v) || v < 0 || v > 1e12);
    if (bad !== undefined || st.inv.length > C.INV_MAX) {
      await logRow(env, uid, now, 'invariant', 0, eco.ink, null, JSON.stringify({ act, args, bad }).slice(0, 400));
      return error('操作失败，已记录', 500);
    }
    const mo = mkt.out, settled = E.settled || [];
    if (!legacy && !retired && !code && !out.sold.length && !out.back && !mo && !(voided && voided.lst.length) && E.ink === eco.ink && stJson === eco.stateJson && !add.length && !del.length && !Object.keys(eq).length) {
      return json({ ok: true, ...out, state: C.publicState(st), ledger: ledgerOut(eco, now), skinsAdd: [], skinsDel: [], equip: {}, cfg });
    }
    const ver = eco.ver, srv = eco.srv;
    if (legacy) srv.lg = now;
    if (!srv.rh) srv.rh = now;
    if (!srv.zv) srv.zv = now;
    for (const k of del) srv.gone[k] = [ver + 1, now];
    for (const k of add) delete srv.gone[k];
    pruneGone(srv, now);
    const p = { ...prof, ink: E.ink, skins: E.skins, equip: E.equip, updatedAt: now };
    if (st.promoAll) p.owned = Array.from(new Set([...(Array.isArray(prof.owned) ? prof.owned : []), ...C.HERO_IDS]));
    delete p.armory; delete p.ledger;
    const quiet = QUIET.includes(act) && !out.sold.length && !out.back;
    const moved = itemDiff(eco.state, st);
    const detail = logDetail({ a: args, r: res.err ? res.err : res.item ? itemRef(res.item) : res.gain || res.price || '', n: (act === 'openAll' || act === 'termOpenAll') && res.items ? res.items.length : undefined, cases: act === 'openAll' ? res.cases : undefined, soldMarket: act === 'fullAuto' ? res.soldMarketCount || undefined : undefined, s: out.sold.length || undefined, b: out.back ? out.back.length : undefined, ...moved });
    const id = mo && (mo.buy || mo.cancel);
    const cancelMany = mo && Array.isArray(mo.cancelMany) && mo.cancelMany.length ? mo.cancelMany : null;
    const txTag = randHex(16);
    const tx = id ? [id, txTag] : cancelMany ? { seller: uid, tag: txTag, n: cancelMany.length } : null;
    const stmts = [];
    if (mo && mo.buy) stmts.push(guard(env, 'UPDATE mkt SET state = 1, buyer = ?, done_at = ?, tx = ? WHERE id = ? AND state = 0 AND seller <> ? AND at >= ? AND', [uid, now, txTag, id, uid, now - ttl], uid, ver));
    if (mo && mo.cancel) stmts.push(guard(env, 'UPDATE mkt SET state = 2, done_at = ?, tx = ? WHERE id = ? AND seller = ? AND state = 0 AND', [now, txTag, id, uid], uid, ver));
    if (cancelMany) {
      for (let ci = 0; ci < cancelMany.length; ci += 40) {
        const chunk = cancelMany.slice(ci, ci + 40);
        const ph = chunk.map(() => '?').join(', ');
        stmts.push(env.DB.prepare(`UPDATE mkt SET state = 2, done_at = ?, tx = ? WHERE seller = ? AND state = 0 AND id IN (${ph}) AND EXISTS (SELECT 1 FROM econ WHERE uid = ? AND ver = ?) AND (SELECT COUNT(*) FROM mkt WHERE seller = ? AND state = 0 AND id IN (${ph})) = ?`)
          .bind(now, txTag, uid, ...chunk, uid, ver, uid, ...chunk, chunk.length));
      }
    }
    if (mo && mo.list) {
      const L = mo.list;
      stmts.push(ins(env, 'INSERT INTO mkt (id, seller, k, st, item_json, price, at, state, paid) SELECT ?, ?, ?, ?, ?, ?, ?, 0, 0', [L.l, uid, L.it.k, L.it.st, JSON.stringify(L.it), L.price, now], uid, ver));
    }
    if (mo && Array.isArray(mo.lists)) {
      for (const L of mo.lists) {
        stmts.push(ins(env, 'INSERT INTO mkt (id, seller, k, st, item_json, price, at, state, paid) SELECT ?, ?, ?, ?, ?, ?, ?, 0, 0', [L.l, uid, L.it.k, L.it.st, JSON.stringify(L.it), L.price, now], uid, ver));
      }
    }
    if (settled.length) stmts.push(guard(env, `UPDATE mkt SET paid = 1 WHERE seller = ? AND state = 1 AND paid = 0 AND id IN (${settled.map(() => '?').join(', ')}) AND`, [uid, ...settled], uid, ver, tx));
    for (const g of got) {   // 补偿：记下领过了（同一份同时领两次，只有一次写得进去）；流水记成 gift_got（gift 是新手礼）
      stmts.push(ins(env, 'INSERT INTO gift_got (gid, uid, at) SELECT ?, ?, ?', [g.id, uid, now], uid, ver, tx));
      stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, 'gift_got', 1, null, null, JSON.stringify({ id: g.id, note: g.note, ink: g.ink || undefined, cases: Object.keys(g.cases).length ? g.cases : undefined, term: g.term || undefined, tags: g.tags || undefined })], uid, ver, tx));
    }
    stmts.push(ins(env, 'INSERT INTO econ_nonce (uid, nonce, at, res_json) SELECT ?, ?, ?, ?', [uid, nonce, now, JSON.stringify({ ...out, requestKey })], uid, ver, tx));
    if (code) {   // 兑换码：记下这个号领过了、这个码又被领走一份（领满了 CHECK 让这一批整个作废）；流水记成 code_got
      if (!code.alreadyGot) stmts.push(ins(env, `INSERT INTO code_got (code, uid, at) SELECT ?, ?, ?`, [code.code, uid, now], uid, ver, tx));
      if (!code.builtin) stmts.push(guard(env, 'UPDATE code SET got = got + 1 WHERE code = ? AND', [code.code], uid, ver, tx));
      stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, 'code_got', 1, null, null, JSON.stringify({ code: code.code, note: code.note, promoAll: code.promoAll || undefined, synced: code.synced || undefined, n: code.n || undefined, ink: code.ink || undefined, cases: Object.keys(code.cases).length ? code.cases : undefined, term: code.term || undefined, tags: code.tags || undefined })], uid, ver, tx));
    }
    if (voided) {   // 作废兑换码收回的挂单：还在卖的撤下来；同一刻被别人买走的不受影响，钱照常结给卖家
      for (const l of voided.lst) stmts.push(guard(env, 'UPDATE mkt SET state = 2, done_at = ? WHERE id = ? AND seller = ? AND state = 0 AND', [now, l, uid], uid, ver, tx));
      stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, 'code_void', 1, null, null, JSON.stringify(voided).slice(0, 400)], uid, ver, tx));
    }
    if (retired) stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, 'retire', 1, null, null, logDetail({ k: retired.k, ad: [...retired.inv, ...retired.fill], lst: retired.lst.length ? retired.lst : undefined })], uid, ver, tx));
    if (legacy && legacy.length) stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, 'legacy', 1, null, null, JSON.stringify({ k: legacy }).slice(0, 400)], uid, ver, tx));
    if (!quiet) stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, act, res.err ? 0 : 1, eco.ink, E.ink, detail], uid, ver, tx));
    stmts.push(userWrite(env, uid, p, now, ver, tx));
    stmts.push(econWrite(env, uid, ver, now, srv, E.ink, stJson, tx));
    let results;
    try { results = await env.DB.batch(stmts); }
    catch (e) {
      const m = String(e && e.message || e);
      if (/econ_nonce/.test(m)) continue;
      if (/UNIQUE/.test(m) && mo && mo.list) continue;
      if (/gift_got/.test(m)) continue;
      if (code && /code_got/.test(m)) return (await readReceipt()) || error('这个兑换码你已经领过了');
      if (code && /CHECK constraint/i.test(m)) return (await readReceipt()) || error('这个兑换码已经被领完了');
      throw e;
    }
    if (!(results[results.length - 1].meta && results[results.length - 1].meta.changes === 1)) continue;
    eco.ink = E.ink; eco.ver = ver + 1;
    return json({ ok: true, ...out, state: C.publicState(st), ledger: ledgerOut(eco, now), skinsAdd: add, skinsDel: del, equip: eq, owned: st.promoAll ? p.owned : undefined, cfg, gifts: got.length ? got.map(({ id, ...g }) => g) : undefined });
  }
  return error('服务器忙，请再试一次', 503);
}

// --- Constants & State ---
const PG_KEY = /^(netWins|netLosses|frags\.[a-z]{2,16})$/, PG_MAX = 1e6, PG_STEP = 10000, PG_KEEP = 10 * DAY_MS;
const PG_NET_DAY = 60;

// --- Internal Helpers ---
function clampPg(x) { return Math.max(0, Math.min(PG_MAX, Math.floor(+x || 0))); }
function pgVals(p) {
  const v = { netWins: clampPg(p.netWins), netLosses: clampPg(p.netLosses) };
  if (p.frags && typeof p.frags === 'object' && !Array.isArray(p.frags)) for (const [h, n] of Object.entries(p.frags)) if (PG_KEY.test('frags.' + h) && clampPg(n)) v['frags.' + h] = clampPg(n);
  return v;
}
function pgPut(p, v) {
  p.netWins = v.netWins || 0; p.netLosses = v.netLosses || 0;
  const frags = {};
  for (const [k, n] of Object.entries(v)) if (k.startsWith('frags.') && n > 0) frags[k.slice(6)] = n;
  p.frags = frags;
}
function pgApply(srv, vals, deltas, now) {
  const pg = srv.pg && typeof srv.pg === 'object' && !Array.isArray(srv.pg) ? srv.pg : (srv.pg = {});
  const acks = [];
  const day = Math.floor((now + 8 * 3600e3) / DAY_MS);
  const nd = srv.pgNet && typeof srv.pgNet === 'object' && srv.pgNet.d === day ? srv.pgNet : (srv.pgNet = { d: day, n: 0 });
  for (const e of (Array.isArray(deltas) ? deltas : []).slice(0, 60)) {
    if (!e || typeof e.id !== 'string' || !/^[0-9a-f]{8,32}$/.test(e.id) || !e.d || typeof e.d !== 'object') continue;
    if (pg[e.id]) { acks.push(e.id); continue; }
    for (const [k, d] of Object.entries(e.d)) {
      const n = Math.trunc(+d);
      if (!PG_KEY.test(k) || !Number.isFinite(n) || n === 0 || Math.abs(n) > PG_STEP || (n < 0 && !k.startsWith('frags.'))) continue;
      if (k === 'netWins' || k === 'netLosses') {
        const ok = Math.max(0, Math.min(n, PG_NET_DAY - nd.n));
        nd.n += ok;
        if (ok) vals[k] = clampPg((vals[k] || 0) + ok);
        continue;
      }
      vals[k] = clampPg((vals[k] || 0) + n);
    }
    pg[e.id] = now; acks.push(e.id);
  }
  for (const [id, at] of Object.entries(pg)) if (now - at > PG_KEEP) delete pg[id];
  const ids = Object.keys(pg);
  if (ids.length > 3000) ids.sort((a, b) => pg[a] - pg[b]).slice(0, ids.length - 3000).forEach(id => delete pg[id]);
  return acks;
}
function pgOut(prof, srv, now) {
  const pg = srv.pg && typeof srv.pg === 'object' ? srv.pg : {};
  const acks = Object.keys(pg).filter(id => now - pg[id] <= PG_KEEP).sort((a, b) => pg[b] - pg[a]).slice(0, 500);
  return { vals: pgVals(prof), acks };
}
function mergeStored(stored, inc) {
  const out = {};
  const own = new Set([...(Array.isArray(stored.owned) ? stored.owned : []), ...(Array.isArray(inc.owned) ? inc.owned : [])].filter(h => typeof h === 'string' && /^[a-z]{2,16}$/.test(h)));
  out.owned = own.size ? [...own] : ['qingfeng'];
  const stars = {};
  for (const src of [stored.stageStars, inc.stageStars]) if (src && typeof src === 'object' && !Array.isArray(src)) for (const [k, v] of Object.entries(src)) if (/^[\w.-]{1,32}$/.test(k)) stars[k] = Math.max(stars[k] || 0, Math.max(0, Math.min(3, Math.floor(+v || 0))));
  out.stageStars = stars;
  out.qfx = Math.max(clampPg(stored.qfx), clampPg(inc.qfx));
  out.online10Unlocked = !!(stored.online10Unlocked || inc.online10Unlocked);
  if (stored.saga || inc.saga) out.saga = mergeSagaSrv(stored.saga, inc.saga);
  const sr = stored.rk && typeof stored.rk === 'object' ? stored.rk : null, ir = inc.rk && typeof inc.rk === 'object' ? inc.rk : null;
  if (sr || ir) out.rk = !ir ? sr : !sr ? ir : ((+sr.at || 0) > (+ir.at || 0) ? sr : ir);
  return out;
}
function cleanSagaSrv(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [h, r] of Object.entries(v)) {
    if (!/^[a-z]{2,16}$/.test(h) || !r || typeof r !== 'object') continue;
    out[h] = { r: Math.max(0, Math.min(1e6, Math.floor(+r.r || 0))), s: Math.max(0, Math.min(20, Math.floor(+r.s || 0))), f: /^[a-z0-9_]{0,16}$/.test(r.f || '') ? (r.f || '') : '', c: r.c ? 1 : 0,
      e: Array.isArray(r.e) ? Array.from(new Set(r.e.filter(x => typeof x === 'string' && /^[a-z0-9_]{1,16}$/.test(x)))).slice(0, 8) : [], t: Math.max(0, +r.t || 0) };
  }
  return out;
}
function mergeSagaSrv(a, b) {
  const A = cleanSagaSrv(a), B = cleanSagaSrv(b), out = {};
  for (const h of new Set([...Object.keys(A), ...Object.keys(B)])) {
    const x = A[h], y = B[h];
    if (!x || !y) { out[h] = x || y; continue; }
    const win = x.r !== y.r ? (x.r > y.r ? x : y) : x.s !== y.s ? (x.s > y.s ? x : y) : (x.t >= y.t ? x : y);
    out[h] = { ...win, e: Array.from(new Set([...x.e, ...y.e])) };
  }
  return out;
}

async function handleProfilePost(env, auth, body, now) {
  const uid = auth.user.id;
  const ban = await banOf(env, uid, now);
  if (ban) return banned(ban);
  if (!(await hit(env, 'prof:' + uid, 40, 60e3, now))) return error('同步太频繁了，稍后自动重试', 429);
  const incoming = body.profile || body;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return error('无效的存档数据');
  const ledger = body.ledger && typeof body.ledger === 'object' && Array.isArray(body.ledger.deltas) ? body.ledger : null;
  const prog = body.prog && typeof body.prog === 'object' && Array.isArray(body.prog.deltas) ? body.prog : null;
  const cfg = await cfgNow(env, now);
  for (let attempt = 0; attempt < 5; attempt++) {
    const urow = await env.DB.prepare('SELECT profile_json FROM users WHERE id = ?').bind(uid).first();
    const stored = parseProfile(urow ? urow.profile_json : '', auth.user.username);
    const eco = await loadEcon(env, uid, stored, now);
    const ink0 = eco.ink, ver = eco.ver;
    const p = { ...incoming };
    delete p.armory; delete p.ledger; delete p.prog;
    p.name = auth.user.username;
    p.updatedAt = now;
    let pgAcks = [];
    const vals = pgVals(stored);
    if (prog) pgAcks = pgApply(eco.srv, vals, prog.deltas, now);
    pgPut(p, vals);
    Object.assign(p, mergeStored(stored, incoming));
    const deltas = ledger ? ledger.deltas : [{ id: 'abs' + now.toString(36) + Math.floor(rnd() * 1e9).toString(36), d: clampInk(p.ink) - eco.ink }];
    const { capped, forged, paid, owed, allow, revoked } = applyDeltas(eco, deltas, now, cfg);
    p.ink = eco.ink;
    const sent = cleanSkins(p.skins), ev = ledger ? Math.floor(+ledger.ev) : -1;
    p.skins = mergeSkins(sent, eco.state, eco.srv, Number.isFinite(ev) ? ev : -1);
    p.equip = fixEquip(cleanEquip(p.equip), p.skins);
    const fix = { skinsAdd: p.skins.filter(k => !sent.includes(k)), skinsDel: sent.filter(k => !p.skins.includes(k)) };
    const stmts = [userWrite(env, uid, p, now, ver)];
    if (eco.ink !== ink0 || capped) stmts.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [uid, now, forged ? 'ink_spike' : 'ledger', 1, ink0, eco.ink, [capped ? `超过今天的额度 ${allow}，没认 ${capped}` : '', paid ? `补上以前记下的 ${paid}` : '', owed ? `还记着 ${owed}` : '', forged ? `一条上报 ${forged}` : '', revoked ? `反作弊撤回 ${revoked}` : ''].filter(Boolean).join('；')], uid, ver));
    stmts.push(econWrite(env, uid, ver, now, eco.srv, eco.ink, eco.stateJson));
    const results = await env.DB.batch(stmts);
    if (!(results[results.length - 1].meta && results[results.length - 1].meta.changes === 1)) continue;
    eco.ver = ver + 1;
    const rankingFields = ['rk', 'rkHist', 'netWins', 'netLosses', 'modeStats'];
    if (rankingFields.some(key => JSON.stringify(stored[key]) !== JSON.stringify(p[key]))) lbCacheClear(env);
    return json({ ok: true, updatedAt: now, ledger: ledgerOut(eco, now), capped, owed, fix: fix.skinsAdd.length || fix.skinsDel.length ? fix : undefined, prog: prog ? { vals: pgVals(p), acks: pgAcks } : undefined });
  }
  return error('服务器忙，请稍后再试', 503);
}

const newProfile = (name, now) => ({ name, ink: 100, owned: ['qingfeng'], frags: {}, pity: 0, spity: 0, skins: [], equip: {}, netWins: 0, netLosses: 0, rating: 1100, placed: 0, stageStars: {}, updatedAt: now });
function cleanInitial(prof, name, now) {
  const p = newProfile(name, now);
  p.ink = Math.min(clampInk(prof && prof.ink), REG_INK_CAP);
  p.skins = cleanSkins(prof && prof.skins).filter(k => !C.CS_KEYS.includes(k));
  p.equip = fixEquip(cleanEquip(prof && prof.equip), p.skins);
  return p;
}

// --- Constants & State ---
const RESERVED = /^(dev|dev_master|admin|administrator|root|system|gm|official|staff|guest|官方|系统|管理员|开发者|开发组|客服|刃影官方|游客)$/i;

// --- Internal Helpers ---
async function profileOut(env, user, now) {
  const prof = parseProfile(user.profile_json, user.username);
  const eco = await loadEcon(env, user.id, prof, now);
  return { profile: overlay(prof, eco), ledger: ledgerOut(eco, now), prog: pgOut(prof, eco.srv, now) };
}

const mktTtl = () => C.cv(CFG_CACHE.cfg, 'mktDays') * DAY_MS;
async function handleMarket(env, uid, k, now) {
  await cfgNow(env, now);
  if (k) {
    if (!C.isItem(k)) return error('没有这件饰品', 404);
    const open = (await env.DB.prepare('SELECT id, st, price, at, seller = ? AS mine FROM mkt WHERE k = ? AND state = 0 AND at >= ? AND seller NOT IN (SELECT id FROM users WHERE deleted_at > 0) ORDER BY price, at LIMIT 80').bind(uid, k, now - mktTtl()).all()).results || [];
    const deals = (await env.DB.prepare('SELECT st, price, done_at AS at FROM mkt WHERE k = ? AND state = 1 ORDER BY done_at DESC LIMIT 120').bind(k).all()).results || [];
    return json({ ok: true, now, k, open: open.map(r => ({ l: r.id, st: r.st, price: r.price, at: r.at, mine: !!r.mine })), deals: deals.map(r => ({ st: r.st, price: r.price, at: r.at })) });
  }
  const open = (await env.DB.prepare('SELECT k, st >= 0 AS s, COUNT(*) AS n, MIN(price) AS lo FROM mkt WHERE state = 0 AND at >= ? AND seller NOT IN (SELECT id FROM users WHERE deleted_at > 0) GROUP BY k, st >= 0').bind(now - mktTtl()).all()).results || [];
  const deals = (await env.DB.prepare('SELECT k, st >= 0 AS s, price FROM mkt WHERE state = 1 AND done_at > ? ORDER BY done_at DESC LIMIT 3000').bind(now - 30 * DAY_MS).all()).results || [];
  const items = {}, of = k => items[k] || (items[k] = { n: 0, lo: 0, sn: 0, slo: 0, last: 0, slast: 0, d: 0 });
  for (const r of open) { if (!C.isItem(r.k)) continue; const x = of(r.k); if (r.s) { x.sn = r.n; x.slo = r.lo; } else { x.n = r.n; x.lo = r.lo; } }
  for (const r of deals) { if (!C.isItem(r.k)) continue; const x = of(r.k); x.d++; if (r.s) x.slast = x.slast || r.price; else x.last = x.last || r.price; }
  return json({ ok: true, now, items });
}

/** @module cloudflare/worker/30-admin-helpers.js — 30 Admin Helpers module. */

// --- Constants & State ---
const ADMIN_MIN = 16;

// --- Internal Helpers ---
function adminOf(env, request) {
  const tok = getBearerToken(request) || '', raw = String(env.ADMIN_SECRET || '').trim();
  if (!raw || tok.length < ADMIN_MIN || tok.length > 256) return '';
  let who = sameStr(tok, raw) ? 'admin' : '';
  if (raw.includes(':')) for (const part of raw.split(/[,\n]/)) {
    const i = part.indexOf(':'), name = part.slice(0, i).trim(), sec = part.slice(i + 1).trim();
    if (i > 0 && sec && sameStr(tok, sec) && !who) who = name.slice(0, 20);
  }
  return who;
}

// --- Constants & State ---
const ADMIN_TTL = 60 * 60e3;
const ADMIN_ROLES = ['view', 'econ', 'ban', 'all'];
const ADMIN_ROLE_NAME = { view: '只能看', econ: '经济', ban: '封禁和账号', all: '全部' };
const ADMIN_NEED = {
  'POST /api/admin/adjust': 'econ', 'POST /api/admin/restore': 'econ', 'POST /api/admin/gift': 'econ', 'POST /api/admin/gift/off': 'econ',
  'GET /api/admin/lost/scan': 'econ',
  'POST /api/admin/code': 'econ', 'POST /api/admin/code/off': 'econ', 'POST /api/admin/cfg': 'econ', 'POST /api/admin/cfg/undo': 'econ', 'POST /api/admin/mkt/cancel': 'econ',
  'POST /api/admin/ban': 'ban', 'POST /api/admin/pardon': 'ban', 'POST /api/admin/password': 'ban', 'POST /api/admin/batch': 'ban', 'GET /api/admin/export': 'ban',
  'POST /api/admin/player/devices/drop': 'ban', 'POST /api/admin/player/clear-history': 'ban', 'GET /api/admin/player/export': 'ban',
  'POST /api/admin/errors/delete': 'ban', 'POST /api/admin/audit/compact': 'all', 'POST /api/admin/maint/prune': 'all', 'POST /api/admin/world/act': 'all',
  'POST /api/admin/audit/reset-reasons': 'all',
  'GET /api/admin/ai-players': 'view', 'POST /api/admin/ai-players/update': 'econ',
  'POST /api/admin/logout': 'view', 'POST /api/admin/refresh': 'view', 'GET /api/admin/admins': 'all',
};

// --- Internal Helpers ---
const adminCan = (role, need) => role === 'all' || need === 'view' || role === need;
function secretNames(env) {
  const raw = String(env.ADMIN_SECRET || '');
  return raw.includes(':') ? raw.split(/[,\n]/).map(p => p.slice(0, Math.max(0, p.indexOf(':'))).trim().toLowerCase()).filter(Boolean) : [];
}
async function adminAuth(env, request, now) {
  const tok = getBearerToken(request) || '';
  if (tok.startsWith('as_')) {
    if (tok.length > 80) return null;
    const r = await env.DB.prepare('SELECT s.name, COALESCE(a.role, s.role) AS role, s.expires_at, a.disabled FROM admin_sessions s LEFT JOIN admins a ON a.name = s.name WHERE s.token = ?').bind(await tokenKey(tok)).first();
    if (!r || r.expires_at <= now || r.disabled) return { expired: true };
    return { who: r.name, role: ADMIN_ROLES.includes(r.role) ? r.role : 'view', tok };
  }
  const who = adminOf(env, request);
  return who ? { who, role: 'all' } : null;
}
async function adminLogin(env, request, now, ip) {
  if ((await peek(env, 'admf:' + ip, now)) >= 20) return error('管理口令试错太多次了，一小时后再试', 429);
  const body = await readBody(request);
  if (!body) return error('请求太大', 413);
  const name = String(body.name || '').trim().slice(0, 20), pw = String(body.password || '');
  let who = '', role = '';
  if (name) {
    const a = await env.DB.prepare('SELECT name, role, password_hash, salt, password_algo, disabled FROM admins WHERE name = ?').bind(name).first();
    if (a && !a.disabled && pw.length <= 128 && await checkPassword(a, pw)) { who = a.name; role = a.role; }
  } else {
    const fake = new Request(request.url, { headers: { Authorization: 'Bearer ' + pw } });
    who = adminOf(env, fake); role = who ? 'all' : '';
  }
  if (!who) {
    await hit(env, 'admf:' + ip, 1e9, 3600e3, now);
    return error(name ? '名字或密码不对（或者这个管理员账号停用了）' : '口令不对', 403);
  }
  const token = 'as_' + randHex(32);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO admin_sessions (token, name, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await tokenKey(token), who, role, now, now + ADMIN_TTL),
    env.DB.prepare('UPDATE admins SET last_login = ? WHERE name = ?').bind(now, who),
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now),
  ]);
  await logRow(env, '*', now, 'adm_login', 1, null, null, JSON.stringify({ by: who, role, how: name ? 'account' : 'secret' }));
  return json({ ok: true, token, who, role, expiresIn: ADMIN_TTL / 1000 });
}

const isPlain = o => !!o && typeof o === 'object' && !Array.isArray(o);
const intIn = (v, lo, hi) => {   // 是整数、在范围里就给这个数，不然给 null；没填当 0
  if (v === undefined || v === null || v === '') return 0;
  const x = typeof v === 'number' ? v : typeof v === 'string' ? +v.trim() : NaN;
  return Number.isInteger(x) && x >= lo && x <= hi ? x : null;
};

// --- Constants & State ---
const ADJ_INK = 1000000, ADJ_N = 1000;
const ADMIN_GIVE_MAX = Object.keys(C.ITEM).length;

// --- Internal Helpers ---
async function adminAdjust(env, u, body, who, why, now) {
  const dInk = intIn(body.ink, -ADJ_INK, ADJ_INK), dTerm = intIn(body.term, -ADJ_N, ADJ_N), dTags = intIn(body.tags, -ADJ_N, ADJ_N);
  const dSigils = body.sigils !== undefined ? intIn(body.sigils, -ADJ_N, ADJ_N) : 0;
  if (dInk === null) return error(`墨锭一次最多加减 ${ADJ_INK}，要填整数`);
  if (dTerm === null || dTags === null || dSigils === null) return error(`货郎、改名标签、徽记碎片一次最多加减 ${ADJ_N} 个，要填整数`);
  const cases = {};
  for (const [c, v] of Object.entries(isPlain(body.cases) ? body.cases : {})) {
    const n = intIn(v, -ADJ_N, ADJ_N);
    if (!C.CASES.includes(c) || n === null) return error(`武器箱 ${c} 不对：要是 ${C.CASES.join(' / ')}，一次最多加减 ${ADJ_N} 个`);
    if (n) cases[c] = n;
  }
  const give = Array.isArray(body.give) ? body.give : [], take = Array.isArray(body.take) ? body.take : [];
  if (give.length > ADMIN_GIVE_MAX || take.length > 200) return error(`一次最多发 ${ADMIN_GIVE_MAX} 件、收 200 件`);
  const gv = [];
  for (const g of give) {
    const k = isPlain(g) ? String(g.k || '') : String(g || ''), st = isPlain(g) && g.st !== undefined && g.st !== null && g.st !== '' && +g.st >= 0 ? intIn(g.st, 0, 1e7) : -1;
    if (!C.isItem(k)) return error(`没有这件饰品：${k}`);
    if (st === null) return error('斩数要是 0 到 10000000 的整数');
    gv.push({ k, st });
  }
  const tk = take.map(Number);
  if (tk.some(i => !Number.isInteger(i) || i < 1)) return error('要收的饰品编号不对');
  const badgesPatch = isPlain(body.badges) ? body.badges : null;
  const petsPatch = isPlain(body.pets) ? body.pets : null;
  const petEqPatch = isPlain(body.petEquip) ? body.petEquip : null;
  const badgeEqPatch = isPlain(body.badgeEquip) ? body.badgeEquip : null;
  const stancesPatch = isPlain(body.stances) ? body.stances : null;
  const skillsPatch = isPlain(body.skills) ? body.skills : null;
  const unlockAll = !!body.unlockAll;
  const hasLoadoutPatch = !!(dSigils || badgesPatch || petsPatch || petEqPatch || badgeEqPatch || stancesPatch || skillsPatch || unlockAll);
  if (!dInk && !dTerm && !dTags && !Object.keys(cases).length && !gv.length && !tk.length && !hasLoadoutPatch) return error('什么都没填，没有要改的');
  for (let attempt = 0; attempt < 5; attempt++) {
    const urow = await env.DB.prepare('SELECT profile_json FROM users WHERE id = ?').bind(u.id).first();
    const prof = parseProfile(urow ? urow.profile_json : '', u.username);
    const eco = await loadEcon(env, u.id, prof, now);
    const s = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid: u.id });
    const skins0 = mergeSkins(prof.skins, eco.state, eco.srv, eco.ver);
    const E = { now, rnd, uid: u.id, ink: eco.ink + dInk, skins: skins0.slice(), equip: fixEquip(cleanEquip(prof.equip), skins0), server: true };
    if (E.ink < 0) return error(`这个号只有 ${eco.ink} 墨锭，扣不了 ${-dInk}`);
    for (const [c, n] of Object.entries(cases)) {
      if (s.cases[c] + n < 0) return error(`这个号只有 ${s.cases[c]} 个${C.COLS[c].name}武器箱，扣不了 ${-n} 个`);
      s.cases[c] += n;
    }
    if (s.term + dTerm < 0) return error(`这个号只有 ${s.term} 台货郎`);
    if (s.tags + dTags < 0) return error(`这个号只有 ${s.tags} 张改名标签`);
    if ((s.badgeSigils || 0) + dSigils < 0) return error(`这个号只有 ${s.badgeSigils || 0} 枚徽记碎片`);
    s.term += dTerm; s.tags += dTags; s.badgeSigils = (s.badgeSigils || 0) + dSigils;
    if (unlockAll) {
      s.badgeGift = 1;
      for (const id of Object.keys(C.BADGES)) s.badgeOwned[id] = 'purpgold';
      for (const id of Object.keys(C.PETS)) s.petOwned[id] = 'immortal';
      for (const h of C.HERO_IDS) {
        s.heroKOs[h] = Math.max(s.heroKOs[h] || 0, 20);
        s.skillUnlocks[h] = { q: ['swift', 'heavy'], r: ['swift', 'heavy'], e: ['swift', 'heavy'] };
      }
    }
    if (badgesPatch) {
      for (const [id, tier] of Object.entries(badgesPatch)) {
        if (!C.own(C.BADGES, id)) return error(`没有这枚徽记：${id}`);
        if (!tier) { delete s.badgeOwned[id]; for (const h of Object.keys(s.badgeEquip)) if (s.badgeEquip[h] === id) delete s.badgeEquip[h]; }
        else if (C.own(C.BADGE_TIER, tier)) { s.badgeOwned[id] = tier; s.badgeGift = 1; }
        else return error(`徽记阶位不对：${tier}`);
      }
    }
    if (petsPatch) {
      for (const [id, tier] of Object.entries(petsPatch)) {
        if (!C.own(C.PETS, id)) return error(`没有这只灵宠：${id}`);
        if (!tier) { delete s.petOwned[id]; for (const h of Object.keys(s.petEquip)) if (s.petEquip[h] === id) delete s.petEquip[h]; }
        else if (C.own(C.PET_TIER, tier)) s.petOwned[id] = tier;
        else return error(`灵宠阶位不对：${tier}`);
      }
    }
    if (petEqPatch) {
      for (const [h, id] of Object.entries(petEqPatch)) {
        if (!C.HERO_IDS.includes(h)) return error(`没有这位侠客：${h}`);
        if (!id) delete s.petEquip[h];
        else if (C.own(C.PETS, id)) { if (!s.petOwned[id]) s.petOwned[id] = 'basic'; s.petEquip[h] = id; }
        else return error(`没有这只灵宠：${id}`);
      }
    }
    if (badgeEqPatch) {
      for (const [h, id] of Object.entries(badgeEqPatch)) {
        if (!C.HERO_IDS.includes(h)) return error(`没有这位侠客：${h}`);
        for (const k of Object.keys(s.badgeEquip)) if (k === h || (id && s.badgeEquip[k] === id)) delete s.badgeEquip[k];
        if (id) {
          if (!C.own(C.BADGES, id)) return error(`没有这枚徽记：${id}`);
          if (!s.badgeOwned[id]) { s.badgeOwned[id] = 'silver'; s.badgeGift = 1; }
          s.badgeEquip[h] = id;
        }
      }
    }
    if (stancesPatch) {
      for (const [h, st] of Object.entries(stancesPatch)) {
        if (!C.HERO_IDS.includes(h)) return error(`没有这位侠客：${h}`);
        const v = +st ? 1 : 0;
        if (v) s.heroKOs[h] = Math.max(s.heroKOs[h] || 0, 20);
        s.stances[h] = v;
      }
    }
    if (skillsPatch) {
      for (const [h, slots] of Object.entries(skillsPatch)) {
        if (!C.HERO_IDS.includes(h) || !isPlain(slots)) return error(`侠客招式配置不对：${h}`);
        if (!s.skillUnlocks[h]) s.skillUnlocks[h] = {};
        if (!s.skillLoadout[h]) s.skillLoadout[h] = {};
        for (const [sl, v] of Object.entries(slots)) {
          if (!C.SKILL_SLOTS.includes(sl) || !C.own(C.SKILL_VARIANTS, v)) return error(`招式槽位或流派不对：${sl}=${v}`);
          if (v !== 'std') {
            const cur = s.skillUnlocks[h][sl] || [];
            if (!cur.includes(v)) s.skillUnlocks[h][sl] = [...cur, v];
          }
          s.skillLoadout[h][sl] = v;
        }
      }
    }
    const given = gv.map(g => C.addItem(s, C.mkItem(s, g.k, 'admin', rnd, { st: g.st }), E)), taken = [];
    for (const i of tk) {
      if (s.lst.some(L => L.it.i === i)) return error(`第 ${i} 号饰品挂在玩家市场上，要等玩家撤下或者卖掉才能收`);
      const it = C.dropItem(s, i, E);
      if (!it) return error(`库存里没有第 ${i} 号饰品`);
      taken.push(it);
    }
    const bad = [E.ink, s.tags, s.term, s.badgeSigils, ...Object.values(s.cases)].find(v => !Number.isSafeInteger(v) || v < 0 || v > 1e12);
    if (bad !== undefined) return error('算出来的数不对，没有改');
    const add = E.skins.filter(k => !skins0.includes(k)), del = skins0.filter(k => !E.skins.includes(k));
    const ver = eco.ver, srv = eco.srv;
    for (const k of del) srv.gone[k] = [ver + 1, now];
    for (const k of add) delete srv.gone[k];
    pruneGone(srv, now);
    const p = { ...prof, ink: E.ink, skins: E.skins, equip: E.equip, updatedAt: now };
    delete p.armory; delete p.ledger;
    const detail = JSON.stringify({ by: who, why, ink: dInk || undefined, cases: Object.keys(cases).length ? cases : undefined, term: dTerm || undefined, tags: dTags || undefined,
      sigils: dSigils || undefined, unlockAll: unlockAll || undefined,
      badges: badgesPatch || undefined, pets: petsPatch || undefined, petEquip: petEqPatch || undefined, badgeEquip: badgeEqPatch || undefined, stances: stancesPatch || undefined, skills: skillsPatch || undefined,
      give: given.length ? given.map(itemRef) : undefined, take: taken.length ? taken.map(itemRef) : undefined });
    const results = await env.DB.batch([
      ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [u.id, now, 'admin', 1, eco.ink, E.ink, detail.slice(0, 12000)], u.id, ver),
      userWrite(env, u.id, p, now, ver),
      econWrite(env, u.id, ver, now, srv, E.ink, JSON.stringify(s)),
    ]);
    if (!(results[results.length - 1].meta && results[results.length - 1].meta.changes === 1)) continue;
    return json({ ok: true, uid: u.id, ink: E.ink, cases: s.cases, term: s.term, tags: s.tags, badgeSigils: s.badgeSigils, badgeOwned: s.badgeOwned, petOwned: s.petOwned, petEquip: s.petEquip, badgeEquip: s.badgeEquip, stances: s.stances, skillLoadout: s.skillLoadout, given, taken });
  }
  return error('服务器忙，请再试一次', 503);
}

// --- Constants & State ---
const LOST_WHY = { trade: '熔铸掉了', sellDupes: '一键卖掉了重复的', sold: '在玩家市场卖掉了', admin: '管理员收走了' };

// --- Internal Helpers ---
const parseItemRef = t => { const m = /^([a-z]{2}_[a-z0-9]+)#(\d+)( st(\d+)?)?$/.exec(String(t)); return m && C.isItem(C.liveKey(m[1])) ? { k: C.liveKey(m[1]), i: +m[2], st: m[3] ? +(m[4] || 0) : -1, n: m[4] !== undefined, ...(C.isRetired(m[1]) ? { was: m[1] } : {}) } : null; };
async function lostItems(env, uid, all = false) {
  const row = await env.DB.prepare('SELECT state_json FROM econ WHERE uid = ?').bind(uid).first();
  const st = parseObj(row && row.state_json) || C.blank(), here = new Set();
  for (const it of Array.isArray(st.inv) ? st.inv : []) if (it) here.add(+it.i);
  for (const L of Array.isArray(st.lst) ? st.lst : []) if (L && L.it) here.add(+L.it.i);
  const sold = new Set();
  for (const r of (await env.DB.prepare('SELECT item_json FROM mkt WHERE seller = ? AND state = 1').bind(uid).all()).results || []) { const it = parseObj(r.item_json); if (it) sold.add(+it.i); }
  const log = []; let after = 0;
  for (;;) {
    const page = (await env.DB.prepare('SELECT id, at, act, ok, detail FROM econ_log WHERE uid = ? AND id > ? ORDER BY id LIMIT 5000').bind(uid, after).all()).results || [];
    log.push(...page);
    if (page.length < 5000) break;
    after = page[page.length - 1].id;
  }
  const seen = new Map();
  const one = (x, fresh) => { let o = seen.get(x.i); if (!o) seen.set(x.i, o = { i: x.i, k: x.k, st: x.st }); else if (fresh || x.n) { o.k = x.k; o.st = x.st; } if (x.was) o.was = x.was; return o; };
  const got = (t, r) => { const x = parseItemRef(t); if (x) { const o = one(x, true); if (!o.got) o.got = { at: r.at, act: r.act }; } };
  const gone = (t, r, why) => { const x = typeof t === 'number' ? seen.get(t) : parseItemRef(t); if (!x) return; const o = one(x); o.gone = { at: r.at, act: r.act, why }; o.restored = null; };
  for (const r of log) {
    const d = parseObj(r.detail); if (!d) continue;
    if (r.act === 'restore') { for (const x of Array.isArray(d.items) ? d.items : []) { const o = seen.get(+x.from); if (o) o.restored = { at: r.at, to: x.to }; } for (const t of d.ad || []) got(t, r); continue; }
    if (r.act === 'admin') { for (const t of d.give || []) got(t, r); for (const t of d.take || []) gone(t, r, 'admin'); continue; }
    if (!r.ok && !d.rm && !d.ad) continue;
    if (typeof d.r === 'string') got(d.r, r);
    for (const t of Array.isArray(d.ad) ? d.ad : []) got(t, r);
    for (const t of Array.isArray(d.rm) ? d.rm : []) gone(t, r);
    if (r.act === 'trade' && r.ok && !d.rm && d.a && Array.isArray(d.a.ids)) for (const i of d.a.ids) gone(+i, r);
  }
  const out = [];
  for (const o of seen.values()) {
    if (here.has(o.i)) continue;
    const g = o.gone, why = o.restored ? 'restored' : sold.has(o.i) ? 'sold' : g && g.why === 'admin' ? 'admin' : g && LOST_WHY[g.act] ? g.act : g ? 'odd' : 'unknown';
    out.push({ i: o.i, k: o.k, st: o.st, ...(o.was ? { was: o.was } : {}), got: o.got || null, gone: g || null, why, can: ['admin', 'odd', 'unknown'].includes(why) });
  }
  out.sort((a, b) => ((b.gone && b.gone.at) || 0) - ((a.gone && a.gone.at) || 0) || b.i - a.i);
  return all ? out : out.slice(0, 300);
}
function retiredGone(st, prof) {
  const raw = st && typeof st === 'object' ? st : {}, has = new Set();
  for (const it of Array.isArray(raw.inv) ? raw.inv : []) if (it) has.add(it.k);
  for (const L of Array.isArray(raw.lst) ? raw.lst : []) if (L && L.it) has.add(L.it.k);
  const seen = [...cleanSkins(prof && prof.skins), ...(Array.isArray(raw.via) ? raw.via : [])];
  return Array.from(new Set(seen.filter(k => C.isRetired(k) && !has.has(k))));
}
async function retiredRestore(env, uid, s, E, keys, now) {
  const want = new Set(keys), live = new Set(Object.values(C.RETIRED)), out = { k: keys, inv: [], lst: [], fill: [] };
  const taken = new Set([...s.inv.map(x => x.i), ...s.lst.map(L => L.it.i)]), open = new Set();
  for (const r of (await env.DB.prepare('SELECT id, k, item_json, price, at FROM mkt WHERE seller = ? AND state = 0').bind(uid).all()).results || []) {
    const it = parseObj(r.item_json); if (!it || !Number.isInteger(+it.i)) continue;
    open.add(+it.i);
    if (!live.has(C.liveKey(r.k)) || taken.has(+it.i) || s.lst.some(L => L.l === r.id)) continue;
    const x = { i: +it.i, k: C.liveKey(r.k), st: Math.floor(+it.st) >= 0 ? Math.floor(+it.st) : -1 };
    s.lst.push({ l: r.id, it: { ...x, n: '', t: now, src: 'retire' }, price: r.price, t: r.at });
    taken.add(x.i); s.nid = Math.max(s.nid, x.i + 1);
    out.lst.push(itemRef(x));
  }
  if (!want.size && !out.lst.length) return null;
  const lost = want.size ? (await lostItems(env, uid, true)).filter(x => x.why === 'unknown' && want.has(x.was) && !open.has(x.i)) : [];
  for (const x of lost) {
    const to = taken.has(x.i) ? s.nid++ : x.i;
    taken.add(to); s.nid = Math.max(s.nid, to + 1);
    const it = C.addItem(s, { i: to, k: x.k, st: x.st, n: '', t: now, src: 'retire' }, E);
    if (!s.via.includes(it.k)) s.via.push(it.k);
    out.inv.push(itemRef(it));
  }
  for (const k of want) {
    if (lost.some(x => x.was === k)) continue;
    const it = C.addItem(s, C.mkItem(s, C.liveKey(k), 'retire', E.rnd, { st: -1 }), E);
    if (!s.via.includes(it.k)) s.via.push(it.k);
    out.fill.push(itemRef(it));
  }
  return out;
}
async function adminRestore(env, u, body, who, why, now) {
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number))] : [];
  if (!ids.length || ids.length > 50 || ids.some(i => !Number.isInteger(i) || i < 1)) return error('要找回的饰品编号不对（一次最多 50 件）');
  for (let attempt = 0; attempt < 5; attempt++) {
    const urow = await env.DB.prepare('SELECT profile_json FROM users WHERE id = ?').bind(u.id).first();
    const prof = parseProfile(urow ? urow.profile_json : '', u.username);
    const eco = await loadEcon(env, u.id, prof, now);
    const lost = new Map((await lostItems(env, u.id, true)).map(x => [x.i, x]));
    for (const i of ids) {
      const x = lost.get(i);
      if (!x) return error(`第 ${i} 号饰品不在“找不到的饰品”里（可能还在库存里，或者流水里没有它）`);
      if (!x.can) return error(`第 ${i} 号饰品${x.why === 'restored' ? '已经找回过了' : LOST_WHY[x.why] || '是正常没的'}，不能找回`);
      if (body.onlyUnknown === true && x.why !== 'unknown') return error(`第 ${i} 号饰品的去向已改变，请重新扫描`);
    }
    const s = C.normalize(JSON.parse(JSON.stringify(eco.state)), { now, uid: u.id });
    const skins0 = mergeSkins(prof.skins, eco.state, eco.srv, eco.ver);
    const E = { now, rnd, uid: u.id, ink: eco.ink, skins: skins0.slice(), equip: fixEquip(cleanEquip(prof.equip), skins0), server: true };
    const taken = new Set([...s.inv.map(x => x.i), ...s.lst.map(L => L.it.i)]), items = [];
    for (const i of ids) {
      const x = lost.get(i), to = taken.has(i) ? s.nid++ : i;
      taken.add(to); s.nid = Math.max(s.nid, to + 1);
      C.addItem(s, { i: to, k: x.k, st: x.st, n: '', t: now, src: 'restore' }, E);
      items.push({ from: i, to, k: x.k, st: x.st });
    }
    const add = E.skins.filter(k => !skins0.includes(k)), ver = eco.ver, srv = eco.srv;
    for (const k of add) delete srv.gone[k];
    const p = { ...prof, ink: E.ink, skins: E.skins, equip: E.equip, updatedAt: now };
    delete p.armory; delete p.ledger;
    const logs = [];
    for (let i = 0; i < items.length; i += 10) {
      const chunk = items.slice(i, i + 10);
      const detail = JSON.stringify({ by: who, why, items: chunk, ad: chunk.map(x => itemRef({ k: x.k, i: x.to, st: x.st })) });
      logs.push(ins(env, 'INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) SELECT ?, ?, ?, ?, ?, ?, ?', [u.id, now, 'restore', 1, eco.ink, E.ink, detail], u.id, ver));
    }
    const results = await env.DB.batch([
      ...logs,
      userWrite(env, u.id, p, now, ver),
      econWrite(env, u.id, ver, now, srv, E.ink, JSON.stringify(s)),
    ]);
    if (!(results[results.length - 1].meta && results[results.length - 1].meta.changes === 1)) continue;
    return json({ ok: true, uid: u.id, items });
  }
  return error('服务器忙，请再试一次', 503);
}

async function cfgRow(env, id) {
  const r = id ? await env.DB.prepare('SELECT id, json, by, note, at FROM cfg WHERE id = ?').bind(id).first()
    : await env.DB.prepare('SELECT id, json, by, note, at FROM cfg ORDER BY id DESC LIMIT 1').first();
  return r ? { id: r.id, cfg: parseObj(r.json) || {}, by: r.by, note: r.note, at: r.at } : null;
}
async function cfgSave(env, cfg, who, why, now) {   // 存成新的一版，这个实例马上换成新的
  const r = await env.DB.prepare('INSERT INTO cfg (json, by, note, at) VALUES (?, ?, ?, ?)').bind(JSON.stringify(cfg), who, why, now).run();
  const id = r.meta && r.meta.last_row_id ? Number(r.meta.last_row_id) : ((await cfgRow(env)) || {}).id || 0;
  CFG_CACHE = { at: now, id, cfg };
  return id;
}
const sameCfg = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
/** @module cloudflare/worker/40-admin-routes.js — 40 Admin Routes module. */

// --- Internal Helpers ---
async function handleAdmin(env, request, path, now, ip) {
  if (path === '/api/admin/login' && request.method === 'POST') return adminLogin(env, request, now, ip);
  if ((await peek(env, 'admf:' + ip, now)) >= 20) return error('管理口令试错太多次了，一小时后再试', 429);
  const me = await adminAuth(env, request, now);
  if (me && me.expired) return error('管理登录过期了，请重新登录', 401);
  if (!me) { await hit(env, 'admf:' + ip, 1e9, 3600e3, now); return error('没有权限', 403); }
  const who = me.who, role = me.role;
  const url = new URL(request.url), q = k => String(url.searchParams.get(k) || '').trim().slice(0, 64);
  const post = request.method === 'POST', body = post ? (await readBody(request)) : {};
  if (!body) return error('请求太大', 413);
  const why = String(body.why || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
  const needWhy = () => why.length >= 2 ? null : error('要写上原因（至少 2 个字），会记进流水');
  const findUser = key => key ? env.DB.prepare('SELECT id, username, created_at, deleted_at FROM users WHERE id = ? OR username = ?').bind(key, key).first() : null;
  const banUser = async (u, perm, days) => {
    const rec = await sanctionOf(env, u.id);
    const until = perm ? rec.banUntil : Math.max(rec.banUntil, now + days * DAY_MS), log = rec.log.concat({ r: why.slice(0, 60), at: now, src: 'admin:' + who }).slice(-20);
    await env.DB.prepare('INSERT INTO sanctions (uid, strikes, ban_until, perm, log_json, at, pardon) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0) ON CONFLICT(uid) DO UPDATE SET ban_until = ?3, perm = ?4, log_json = ?5, at = ?6')
      .bind(u.id, rec.strikes, until, perm || rec.perm ? 1 : 0, JSON.stringify(log), now).run();
    await logRow(env, u.id, now, 'admin_ban', 1, null, null, JSON.stringify({ by: who, why, days: perm ? 'perm' : days }));
    lbCacheClear(env);
    return { banUntil: until, perm: perm || rec.perm };
  };
  const pardonUser = async (u, note) => {
    await env.DB.prepare("INSERT INTO sanctions (uid, strikes, ban_until, perm, log_json, at, pardon) VALUES (?1, 0, 0, 0, '[]', ?2, ?2) ON CONFLICT(uid) DO UPDATE SET strikes = 0, ban_until = 0, perm = 0, log_json = '[]', at = ?2, pardon = ?2").bind(u.id, now).run();
    await logRow(env, u.id, now, 'pardon', 1, null, null, JSON.stringify({ by: who, why: note }));
    lbCacheClear(env);
  };
  const bundleIn = (noun, eg) => {   // 补偿、兑换码里的东西：墨锭、每种武器箱、货郎、改名标签，还有饰品和给玩家看的说明
    const ink = intIn(body.ink, 0, ADJ_INK), term = intIn(body.term, 0, 100), tags = intIn(body.tags, 0, 100);
    if (ink === null) return { err: `墨锭要填 0 到 ${ADJ_INK} 的整数` };
    if (term === null || tags === null) return { err: '货郎、改名标签每份最多 100 个' };
    const cases = {};
    for (const [c, v] of Object.entries(isPlain(body.cases) ? body.cases : {})) {
      const n = intIn(v, 0, 100);
      if (!C.CASES.includes(c) || n === null) return { err: `武器箱 ${c} 不对：每份每种最多 100 个` };
      if (n) cases[c] = n;
    }
    const skins = [];
    const rawSkins = Array.isArray(body.skins) ? body.skins : Array.isArray(body.give) ? body.give : [];
    for (const item of rawSkins) {
      const k = typeof item === 'string' ? item : (item && item.k);
      if (!C.isItem(k)) return { err: `不认识的饰品：${k}` };
      const st = item && item.st !== undefined ? (item.st >= 0 ? Math.floor(+item.st || 0) : -1) : -1;
      skins.push({ k, st });
    }
    if (skins.length > 20) return { err: '每份最多附带 20 件饰品' };
    if (!ink && !term && !tags && !Object.keys(cases).length && !skins.length) return { err: noun + '里什么都没有' };
    const note = String(body.note || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 60);
    if (note.length < 2) return { err: `要写给玩家看的说明（至少 2 个字），比如「${eg}」` };
    return { ink, cases, term, tags, skins, note };
  };
  const bundleLog = b => ({ ink: b.ink || undefined, cases: Object.keys(b.cases).length ? b.cases : undefined, term: b.term || undefined, tags: b.tags || undefined, skins: (b.skins && b.skins.length) ? b.skins : undefined });
  const route = (post ? 'POST ' : 'GET ') + path;
  const need = ADMIN_NEED[route] || (post ? 'all' : 'view');
  if (!adminCan(role, need)) return error(`你的管理员角色（${ADMIN_ROLE_NAME[role]}）不能做这件事，要「${ADMIN_ROLE_NAME[need]}」`, 403, { role });

  if (route === 'GET /api/admin/whoami') return json({ ok: true, who, role, now });
  if (route === 'GET /api/admin/ai-training/export') {
    const after = Math.max(0, Number(q('after')) || 0), limit = Math.max(1, Math.min(20, Number(q('limit')) || 10));
    return json(await aiTrainingExport(env, after, limit));
  }
  if (route === 'POST /api/admin/refresh') {
    if (me.tok && me.tok.startsWith('as_')) {
      await env.DB.prepare('UPDATE admin_sessions SET expires_at = ? WHERE token = ?').bind(now + ADMIN_TTL, await tokenKey(me.tok)).run();
    }
    return json({ ok: true, who, role, expiresIn: ADMIN_TTL / 1000, now });
  }
  if (route === 'POST /api/admin/logout') {
    if (me.tok) await env.DB.prepare('DELETE FROM admin_sessions WHERE token = ?').bind(await tokenKey(me.tok)).run();
    return json({ ok: true });
  }
  if (route === 'GET /api/admin/admins') {   // 管理员账号（不含密码）；ADMIN_SECRET 里写了名字的也列出来（只有名字）
    const rows = (await env.DB.prepare('SELECT name, role, disabled, created_at, created_by, last_login FROM admins ORDER BY created_at').all()).results || [];
    return json({ ok: true, admins: rows, secrets: secretNames(env) });
  }
  if (route === 'POST /api/admin/admins') {   // 建管理员账号，或者改它的角色、密码、停用 / 启用
    const w = needWhy(); if (w) return w;
    const name = String(body.name || '').trim();
    if (!/^[A-Za-z0-9_\-\u4e00-\u9fa5]{2,20}$/.test(name)) return error('名字要 2 到 20 个字（字母、数字、汉字、_、-）');
    if (name.toLowerCase() === 'admin' || secretNames(env).includes(name.toLowerCase())) return error('这个名字是 ADMIN_SECRET 口令用的，换一个');
    const old = await env.DB.prepare('SELECT name, role, disabled FROM admins WHERE name = ?').bind(name).first();
    const r = body.role === undefined && old ? old.role : String(body.role || '');
    if (!ADMIN_ROLES.includes(r)) return error('角色要是 view（只能看）、econ（经济）、ban（封禁和账号）或 all（全部）');
    const pw = body.password === undefined ? '' : String(body.password);
    if ((!old || pw) && (pw.length < 12 || pw.length > 128)) return error('密码要 12 到 128 位');
    const off = body.disabled === undefined ? (old ? old.disabled : 0) : (body.disabled ? 1 : 0);
    if (old && old.name.toLowerCase() === who.toLowerCase() && (off || r !== 'all')) return error('不能停用自己、也不能给自己降角色');
    const salt = randHex(16), hash = pw ? await pbkdf2(pw, salt, PW_ITER) : '';
    const st = [];
    if (!old) st.push(env.DB.prepare('INSERT INTO admins (name, role, password_hash, salt, password_algo, disabled, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(name, r, hash, salt, PW_ALGO, off, now, who));
    else if (pw) st.push(env.DB.prepare('UPDATE admins SET role = ?, disabled = ?, password_hash = ?, salt = ?, password_algo = ? WHERE name = ?').bind(r, off, hash, salt, PW_ALGO, name));
    else st.push(env.DB.prepare('UPDATE admins SET role = ?, disabled = ? WHERE name = ?').bind(r, off, name));
    if (old && (pw || off)) st.push(env.DB.prepare('DELETE FROM admin_sessions WHERE name = ?').bind(name));
    await env.DB.batch(st);
    await logRow(env, '*', now, 'adm_acct', 1, null, null, JSON.stringify({ by: who, why, name, role: r, from: old ? old.role : undefined, disabled: off || undefined, pw: pw ? 1 : undefined, created: old ? undefined : 1 }));
    return json({ ok: true, name, role: r, disabled: off, created: !old });
  }
  if (route === 'GET /api/admin/catalog') {   // 管理网页用：武器箱、品质、饰品、侠客、徽记、灵宠、招式流派与经济数值
    return json({ ok: true, tiers: C.TIERS.map(t => ({ id: t, n: C.TIER[t].n, c: C.TIER[t].c })),
      cols: C.CASES.map(c => ({ id: c, name: C.COLS[c].name, prem: !!C.COLS[c].prem, themed: !!C.COLS[c].themed })),
      items: Object.keys(C.ITEM).map(k => ({ k, col: C.ITEM[k].col, tier: C.ITEM[k].tier, char: C.charOf(k) })),
      heroes: C.HERO_IDS, badges: C.BADGES, pets: C.PETS, skillVariants: C.SKILL_VARIANTS, cfg: C.CFG_INFO });
  }
  if (route === 'GET /api/admin/banner') {
    const row = await env.DB.prepare("SELECT note, by, at FROM flags WHERE k = '__banner__'").first();
    let banner = null;
    try { banner = row && row.note ? JSON.parse(row.note) : null; } catch (e) {}
    return json({ ok: true, banner, by: row ? row.by : '', at: row ? row.at : 0 });
  }
  if (route === 'POST /api/admin/banner') {
    const w = needWhy(); if (w) return w;
    const tag = String(body.tag || '').trim().slice(0, 24);
    const title = String(body.title || '').trim().slice(0, 80);
    const items = Array.isArray(body.items) ? body.items.slice(0, 6).map(x => ({ k: String((x && x.k) || '').trim().slice(0, 24), v: String((x && x.v) || '').trim().slice(0, 90) })).filter(x => x.k || x.v) : [];
    const payload = title ? JSON.stringify({ tag: tag || '最新大更新', title, items }) : '';
    await env.DB.prepare("INSERT INTO flags (k, mode, by, note, at) VALUES ('__banner__', 'all', ?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET by = ?1, note = ?2, at = ?3").bind(who, payload, now).run();
    await logRow(env, '*', now, 'flag', 1, null, null, JSON.stringify({ by: who, why, k: '__banner__', title: title || '(reset)' }));
    return json({ ok: true, banner: payload ? JSON.parse(payload) : null });
  }
  if (route === 'GET /api/admin/stats') {   // 总览与深度数据统计
    await cfgNow(env, now);
    const one = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
    const safeOne = (sql, ...b) => one(sql, ...b).catch(() => null);
    const safeAll = (sql, ...b) => env.DB.prepare(sql).bind(...b).all().catch(() => ({ results: [] }));
    const [users, fresh, eco, open, deals, banned, gone, inkFlow, opens24, signups, inkFlow7, caseOpens, pres, errs24, logRows, authRows, mktRows, errRows, topModesRes] = await Promise.all([
      one("SELECT COUNT(*) AS n FROM users WHERE deleted_at = 0 AND COALESCE(password_algo, '') != 'ai-bot-locked'"),
      one("SELECT COUNT(*) AS n FROM users WHERE created_at > ? AND COALESCE(password_algo, '') != 'ai-bot-locked'", now - DAY_MS),
      one("SELECT COUNT(*) AS n, COALESCE(SUM(e.ink), 0) AS ink FROM econ e LEFT JOIN users u ON u.id = e.uid WHERE COALESCE(u.password_algo, '') != 'ai-bot-locked'"),
      one('SELECT COUNT(*) AS n FROM mkt WHERE state = 0'),
      one('SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS v FROM mkt WHERE state = 1 AND done_at > ?', now - DAY_MS),
      one('SELECT COUNT(*) AS n FROM sanctions WHERE perm = 1 OR ban_until > ?', now),
      one("SELECT COUNT(*) AS n FROM users WHERE deleted_at > 0 AND COALESCE(password_algo, '') != 'ai-bot-locked'"),
      one("SELECT COALESCE(SUM(CASE WHEN ink1 > ink0 THEN ink1 - ink0 ELSE 0 END), 0) AS inkIn, COALESCE(SUM(CASE WHEN ink0 > ink1 THEN ink0 - ink1 ELSE 0 END), 0) AS inkOut FROM econ_log WHERE at > ?", now - DAY_MS),
      one("SELECT COALESCE(SUM(CASE WHEN act = 'open' THEN 1 WHEN json_valid(detail) THEN COALESCE(json_extract(detail, '$.n'), 0) ELSE 0 END), 0) AS n FROM econ_log WHERE act IN ('open', 'openAll') AND ok = 1 AND at > ?", now - DAY_MS),
      env.DB.prepare("SELECT CAST((created_at / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM users WHERE created_at > ? AND COALESCE(password_algo, '') != 'ai-bot-locked' GROUP BY d ORDER BY d").bind(now - 7 * DAY_MS).all(),
      env.DB.prepare("SELECT CAST((at / 86400000) AS INTEGER) AS d, COALESCE(SUM(CASE WHEN ink1 > ink0 THEN ink1 - ink0 ELSE 0 END), 0) AS inkIn, COALESCE(SUM(CASE WHEN ink0 > ink1 THEN ink0 - ink1 ELSE 0 END), 0) AS inkOut FROM econ_log WHERE at > ? GROUP BY d ORDER BY d").bind(now - 7 * DAY_MS).all(),
      env.DB.prepare("SELECT detail FROM econ_log WHERE act IN ('open', 'openAll') AND ok = 1 AND at > ? LIMIT 1000").bind(now - 7 * DAY_MS).all(),
      presenceCounts(env, now),
      safeOne('SELECT COUNT(*) AS types, COALESCE(SUM(n), 0) AS total FROM errs WHERE last_at > ?', now - DAY_MS),
      safeOne('SELECT COUNT(*) AS n FROM econ_log'),
      safeOne('SELECT COUNT(*) AS n FROM auth_log'),
      safeOne('SELECT COUNT(*) AS n FROM mkt'),
      safeOne('SELECT COUNT(*) AS n FROM errs'),
      safeAll("SELECT substr(k, 3) AS mode, SUM(n) AS n FROM play_counts WHERE day >= ? AND k LIKE 'm:%' GROUP BY k ORDER BY n DESC LIMIT 5", statDay(now) - 6),   // play_counts 的列是 k，day 是北京时间的天序号
    ]);
    const signups7d = (signups && signups.results || []).map(r => r.n);
    const inkFlow7d = (inkFlow7 && inkFlow7.results || []).map(r => ({ d: r.d, inkIn: r.inkIn || 0, inkOut: r.inkOut || 0 }));
    const caseCounts = {};
    for (const r of (caseOpens && caseOpens.results || [])) {
      const d = parseObj(r.detail);
      const c = d && d.a && d.a.c;
      if (c) caseCounts[c] = (caseCounts[c] || 0) + 1;
      for (const [id, count] of Object.entries(d && d.cases || {})) if (C.CASES.includes(id)) caseCounts[id] = (caseCounts[id] || 0) + count;
    }
    return json({
      ok: true, who, now,
      users: users.n, newToday: fresh.n, accounts: eco.n, inkTotal: eco.ink,
      open: open.n, deals24: deals.n, dealInk24: deals.v, banned: banned.n, deleted: gone.n,
      inkIn24: (inkFlow && inkFlow.inkIn) || 0,
      inkOut24: (inkFlow && inkFlow.inkOut) || 0,
      open24: (opens24 && opens24.n) || 0,
      signups7d,
      inkFlow7d,
      caseCounts7d: caseCounts,
      online: (pres && pres.online) || 0,
      playing: (pres && pres.playing) || 0,
      waiting: (pres && pres.waiting) || 0,
      d1Shield: d1ShieldSnapshot(env, now),
      errors24: { types: (errs24 && errs24.types) || 0, total: (errs24 && errs24.total) || 0 },
      dbRows: {
        users: (users && users.n) || 0,
        econ: (eco && eco.n) || 0,
        econ_log: (logRows && logRows.n) || 0,
        mkt: (mktRows && mktRows.n) || 0,
        auth_log: (authRows && authRows.n) || 0,
        errs: (errRows && errRows.n) || 0,
      },
      topModes7d: (topModesRes && topModesRes.results) || [],
      version: '1.1.0',
      aiSummary: { heroes: C.HERO_IDS.length, modes: C.MODES.length, difficulties: C.LEVELS.length },
      cfgId: CFG_CACHE.id,
    });
  }
  if (route === 'GET /api/admin/playstats') {   // 匿名游玩统计：每天人数、新玩家留存、各模式开局数、新手教学
    return json(await playStatsReport(env, now, Math.max(7, Math.min(90, +q('days') || 30))));
  }
  if (route === 'GET /api/admin/errors') {   // 错误记录：最近出现的在前；kind 不填就全部
    const kind = q('kind'), days = Math.max(1, Math.min(30, +q('days') || 7));
    const rows = (await env.DB.prepare(
      `SELECT sig, kind, msg, src, stack, meta, n, first_at, last_at, ms, ms_sum FROM errs WHERE last_at > ?1 ${kind ? 'AND kind = ?2' : ''} ORDER BY last_at DESC LIMIT 200`
    ).bind(...(kind ? [now - days * DAY_MS, kind] : [now - days * DAY_MS])).all()).results || [];
    return json({ ok: true, days, rows });
  }
  if (route === 'POST /api/admin/errors/delete') {   // 清理 / 删除错误日志（按 sig、按类别 kind、按天数 olderThanDays、或全部 all）
    const w = needWhy(); if (w) return w;
    const sig = String(body.sig || '').trim();
    const kind = String(body.kind || '').trim();
    const older = intIn(body.olderThanDays, 0, 365);
    let res;
    if (sig) {
      res = await env.DB.prepare('DELETE FROM errs WHERE sig = ?').bind(sig).run();
    } else if (kind && ['client', 'server', 'slow'].includes(kind)) {
      res = older ? await env.DB.prepare('DELETE FROM errs WHERE kind = ? AND last_at < ?').bind(kind, now - older * DAY_MS).run()
                  : await env.DB.prepare('DELETE FROM errs WHERE kind = ?').bind(kind).run();
    } else if (older && older > 0) {
      res = await env.DB.prepare('DELETE FROM errs WHERE last_at < ?').bind(now - older * DAY_MS).run();
    } else if (body.all === true) {
      res = await env.DB.prepare('DELETE FROM errs').run();
    } else {
      return error('请指定要清理的错误签名、类别或天数');
    }
    const deleted = (res && res.meta && res.meta.changes) || 0;
    await logRow(env, '*', now, 'err_clean', 1, null, null, JSON.stringify({ by: who, why, sig: sig || undefined, kind: kind || undefined, older: older || undefined, all: body.all || undefined, deleted }));
    return json({ ok: true, deleted });
  }
  if (route === 'GET /api/admin/errors/export' || (route === 'GET /api/admin/errors' && q('export') === '1')) {   // 导出全部错误单文件，供 Agent 诊断调试
    const kind = q('kind'), days = q('days') !== null && q('days') !== '' ? Math.max(0, Math.min(365, +q('days') || 0)) : 30;
    const format = (q('format') || 'json').toLowerCase();
    const where = [], args = [];
    if (days > 0) {
      where.push('last_at > ?');
      args.push(now - days * DAY_MS);
    }
    if (kind) {
      where.push('kind = ?');
      args.push(kind);
    }
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const rows = (await env.DB.prepare(
      `SELECT sig, kind, msg, src, stack, meta, n, first_at, last_at, ms, ms_sum FROM errs ${whereSql} ORDER BY last_at DESC LIMIT 5000`
    ).bind(...args).all()).results || [];

    let totalOccurrences = 0;
    const kindCounts = { client: { types: 0, occurrences: 0 }, server: { types: 0, occurrences: 0 }, slow: { types: 0, occurrences: 0 } };
    const items = rows.map(r => {
      let metaObj = {};
      try { metaObj = JSON.parse(r.meta) || {}; } catch (e) { metaObj = { raw: r.meta }; }
      const occurrences = Math.max(1, r.n || 1);
      totalOccurrences += occurrences;
      if (kindCounts[r.kind]) {
        kindCounts[r.kind].types++;
        kindCounts[r.kind].occurrences += occurrences;
      }
      const avgMs = r.ms_sum && occurrences ? Math.round(r.ms_sum / occurrences) : 0;
      return {
        signature: r.sig,
        kind: r.kind,
        message: r.msg,
        source: r.src || '',
        occurrences,
        first_seen: new Date(r.first_at).toISOString(),
        last_seen: new Date(r.last_at).toISOString(),
        first_at_ms: r.first_at,
        last_at_ms: r.last_at,
        timing: {
          max_ms: r.ms || 0,
          avg_ms: avgMs,
          sum_ms: r.ms_sum || 0,
        },
        meta: metaObj,
        stack: r.stack || '',
      };
    });

    const dateStr = new Date(now).toISOString().slice(0, 10);
    await logRow(env, '*', now, 'err_export', 1, null, null, JSON.stringify({ by: who, kind: kind || undefined, days, format, n: rows.length }));

    if (format === 'md' || format === 'markdown') {
      const lines = [
        '# 刃影 (RenYing) 错误诊断报告 (Agent Debug Report)',
        '',
        `> 生成时间: ${new Date(now).toISOString()} | 操作管理员: ${who} | 检索范围: ${days > 0 ? `最近 ${days} 天` : '全部历史'} | 来源过滤: ${kind || '全部 (client, server, slow)'}`,
        '',
        '## 1. 概览 (Summary)',
        `- **不同错误种类 (Signatures)**: ${rows.length}`,
        `- **累计发生总次数 (Total Occurrences)**: ${totalOccurrences}`,
        '- **按类别分布**:',
        `  - 网页客户端 (client): ${kindCounts.client.types} 种 / ${kindCounts.client.occurrences} 次`,
        `  - 服务器异常 (server): ${kindCounts.server.types} 种 / ${kindCounts.server.occurrences} 次`,
        `  - 慢请求 (slow): ${kindCounts.slow.types} 种 / ${kindCounts.slow.occurrences} 次`,
        '',
        '## 2. 错误详情列表 (Error Details)',
        '',
      ];
      if (!items.length) {
        lines.push('_所选时间范围和过滤条件下无错误记录。_');
      } else {
        items.forEach((item, idx) => {
          lines.push(`### #${idx + 1} [${item.kind.toUpperCase()}] ${item.message}`);
          lines.push(`- **Signature**: \`${item.signature}\``);
          lines.push(`- **Source**: \`${item.source || '—'}\``);
          lines.push(`- **频次**: 发生 ${item.occurrences} 次 (首次: ${item.first_seen} | 最近: ${item.last_seen})`);
          if (item.timing.max_ms > 0) {
            lines.push(`- **耗时**: 最慢 ${item.timing.max_ms}ms | 平均 ${item.timing.avg_ms}ms`);
          }
          if (Object.keys(item.meta).length) {
            lines.push(`- **上下文元数据 (Meta)**: \`${JSON.stringify(item.meta)}\``);
          }
          if (item.stack) {
            lines.push('', '**调用栈 (Stack Trace)**:', '```', item.stack, '```');
          }
          lines.push('');
        });
      }
      return new Response(lines.join('\n'), {
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="renying-errors-debug-${dateStr}.md"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const payload = {
      report: {
        title: '刃影 (RenYing) 错误诊断导出文件 (Agent Debug Export)',
        generated_at: new Date(now).toISOString(),
        generated_ms: now,
        exported_by: who,
        scope: {
          days,
          kind: kind || 'all',
          total_signatures: rows.length,
          total_occurrences: totalOccurrences,
          breakdown: kindCounts,
        },
        instruction_for_agent: '本文件汇集了刃影 (RenYing) 的客户端运行报错 (client)、服务端未捕获异常 (server) 以及慢请求 (slow)。请重点检查 occurrences 较高或 last_seen 较新的项，结合 source 位置、meta 上下文 (浏览器、屏幕、游戏模式、版本号) 以及 stack 调用栈进行根因排查。',
      },
      errors: items,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="renying-errors-debug-${dateStr}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  if (route === 'GET /api/admin/find') {   // 按昵称或账号找号；支持子串、账号ID、状态筛选、多维排序与分页
    const key = q('q').trim(), escKey = key.replace(/[\\%_]/g, m => '\\' + m), del = q('del') === '1', flt = q('filter');
    const sort = q('sort') || '', dir = q('dir') === 'asc' ? 'ASC' : 'DESC';
    const limit = Math.max(1, Math.min(100, parseInt(q('limit')) || 20));
    const offset = Math.max(0, parseInt(q('offset')) || 0);
    const cols = 'u.id, u.username, u.created_at, u.deleted_at, e.ink, COALESCE(e.updated_at, u.updated_at) AS updated_at, COALESCE(s.strikes, 0) AS strikes, COALESCE(s.perm, 0) AS perm, COALESCE(s.ban_until, 0) AS ban_until';
    const fltCond = flt === 'banned' ? ` AND (s.perm = 1 OR s.ban_until > ${now})`
      : flt === 'wealth' ? ' AND e.ink >= 10000'
      : flt === 'flagged' ? ' AND s.strikes > 0'
      : flt === 'active24h' ? ` AND COALESCE(e.updated_at, u.updated_at) > ${now - DAY_MS}`
      : '';
    const sortSql = sort === 'ink' ? `COALESCE(e.ink, -1) ${dir}, u.created_at DESC`
      : sort === 'created' ? `u.created_at ${dir}`
      : sort === 'strikes' ? `COALESCE(s.strikes, 0) ${dir}, COALESCE(e.updated_at, u.updated_at) DESC`
      : sort === 'username' ? `u.username ${dir}`
      : sort === 'updated' ? `COALESCE(e.updated_at, u.updated_at) ${dir}`
      : '';
    const humanOnly = "COALESCE(u.password_algo, '') != 'ai-bot-locked'";
    let total = 0, rows = [];
    if (key) {
      const prefix = escKey + '%', substr = '%' + escKey + '%';
      const w = `${humanOnly} AND (u.username LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.id = ? OR u.id LIKE ? ESCAPE '\\')${del ? ' AND u.deleted_at > 0' : ''}${fltCond}`;
      const tot = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w}`).bind(prefix, substr, key, prefix).first();
      total = (tot && tot.n) || 0;
      const orderClause = sortSql || `(u.username = ?) DESC, (u.username LIKE ? ESCAPE '\\') DESC, length(u.username), u.username`;
      const binds = sortSql ? [prefix, substr, key, prefix, limit, offset] : [prefix, substr, key, prefix, key, prefix, limit, offset];
      rows = (await env.DB.prepare(`SELECT ${cols} FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w} ORDER BY ${orderClause} LIMIT ? OFFSET ?`)
        .bind(...binds).all()).results || [];
    } else if (del) {
      const w = `${humanOnly} AND u.deleted_at > 0${fltCond}`;
      const tot = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w}`).first();
      total = (tot && tot.n) || 0;
      rows = (await env.DB.prepare(`SELECT ${cols} FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w} ORDER BY ${sortSql || 'u.deleted_at DESC'} LIMIT ? OFFSET ?`).bind(limit, offset).all()).results || [];
    } else {
      const w = `${humanOnly}${fltCond}`;
      const tot = await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w}`).first();
      total = (tot && tot.n) || 0;
      rows = (await env.DB.prepare(`SELECT ${cols} FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id WHERE ${w} ORDER BY ${sortSql || 'COALESCE(e.updated_at, u.updated_at) DESC'} LIMIT ? OFFSET ?`).bind(limit, offset).all()).results || [];
    }
    return json({ ok: true, users: rows, total, limit, offset });
  }
  if (route === 'GET /api/admin/econ') {   // 一个号的武库存档、处罚、流水、市场记录、登录设备
    const u = await findUser(q('uid'));
    if (!u) return error('没有这个账号', 404);
    const [row, log, mk, pr, devs, legacySess] = await Promise.all([
      env.DB.prepare('SELECT state_json, ink, ver, updated_at FROM econ WHERE uid = ?').bind(u.id).first(),
      env.DB.prepare('SELECT id, at, act, ok, ink0, ink1, detail FROM econ_log WHERE uid = ? ORDER BY id DESC LIMIT 100').bind(u.id).all(),
      env.DB.prepare('SELECT id, seller, buyer, k, st, price, at, state, done_at, paid FROM mkt WHERE seller = ? OR buyer = ? ORDER BY at DESC LIMIT 60').bind(u.id, u.id).all(),
      env.DB.prepare('SELECT profile_json FROM users WHERE id = ?').bind(u.id).first(),
      env.DB.prepare('SELECT id, label, created_at, last_seen, expires_at FROM devices WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC').bind(u.id, now).all(),
      env.DB.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM sessions WHERE user_id = ? AND dev = '' AND expires_at > ?").bind(u.id, now).first(),
    ]);
    const p = parseProfile(pr ? pr.profile_json : '', u.username);
    return json({ ok: true, uid: u.id, username: u.username, createdAt: u.created_at, deletedAt: u.deleted_at || 0, econ: row ? { ink: row.ink, ver: row.ver, at: row.updated_at, state: parseObj(row.state_json) } : null,
      profile: { rating: p.rating, placed: p.placed, netWins: p.netWins, netLosses: p.netLosses, skins: cleanSkins(p.skins).length, updatedAt: p.updatedAt },
      devices: (devs && devs.results) || [],
      legacySessions: (legacySess && legacySess.n) || 0,
      sanction: await sanctionOf(env, u.id), log: log.results || [], mkt: mk.results || [] });
  }
  const auditActions = "'admin', 'restore', 'admin_ban', 'pardon', 'admin_pw', 'gift_new', 'gift_off', 'code_new', 'code_off', 'cfg', 'flag', 'adm_login', 'adm_acct', 'acct_del', 'acct_restore', 'acct_export', 'err_export', 'err_clean', 'adm_digest', 'maint_prune', 'world_act', 'dev_drop', 'hist_clear', 'mkt_cancel', 'audit_reason_reset'";
  const auditWhere = `(l.act IN (${auditActions}) OR CASE WHEN json_valid(l.detail) THEN json_type(l.detail, '$.by') = 'text' ELSE 0 END)`;
  if (route === 'GET /api/admin/audit/groups') {
    const act = q('act'), by = q('by').toLowerCase(), before = Number(q('before')), requested = Number(q('snapshot'));
    const latest = await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM econ_log').first();
    const snapshot = Number.isSafeInteger(requested) && requested > 0 ? requested : (latest && latest.id || 0);
    const cursor = Number.isSafeInteger(before) && before > 0 ? before : 0;
    const rows = (await env.DB.prepare(`SELECT strftime('%Y-%m-%d', l.at / 1000, 'unixepoch', '+8 hours') AS day, l.act, COUNT(*) AS n, MAX(l.id) AS last_id FROM econ_log l WHERE ${auditWhere} AND l.id <= ? AND (? = '' OR l.act = ?) AND (? = '' OR instr(lower(CASE WHEN json_valid(l.detail) THEN coalesce(json_extract(l.detail, '$.by'), '') ELSE '' END), ?) > 0) GROUP BY day, l.act HAVING (? = 0 OR MAX(l.id) < ?) ORDER BY last_id DESC LIMIT 101`).bind(snapshot, act, act, by, by, cursor, cursor).all()).results || [];
    const page = rows.slice(0, 100);
    return json({ ok: true, groups: page, snapshot, nextBefore: rows.length > 100 ? page[page.length - 1].last_id : null });
  }
  if (route === 'GET /api/admin/audit') {   // 管理员做过的事（谁、什么时候、改了谁、为什么），支持按类型或管理员筛选
    const actFilter = q('act'), byFilter = q('by').trim().toLowerCase();
    const before = Number(q('before'));
    const day = q('day'), snapshot = Number(q('snapshot'));
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return error('日期格式不对');
    const dayStart = day ? Date.parse(day + 'T00:00:00+08:00') : 0;
    if (day && !Number.isFinite(dayStart)) return error('日期格式不对');
    const cursor = Number.isSafeInteger(before) && before > 0 ? before : 0, ceiling = Number.isSafeInteger(snapshot) && snapshot > 0 ? snapshot : 0;
    const byTime = q('order') === 'time', rawAt = Number(q('beforeAt'));
    const beforeAt = Number.isSafeInteger(rawAt) && rawAt > 0 && cursor ? rawAt : 0;
    const paging = byTime ? 'AND (? = 0 OR l.at < ? OR (l.at = ? AND l.id < ?))' : 'AND (? = 0 OR l.id < ?)';
    const pagingArgs = byTime ? [beforeAt, beforeAt, beforeAt, cursor] : [cursor, cursor];
    const rows = (await env.DB.prepare(`SELECT l.id, l.at, l.uid, u.username, l.act, l.ink0, l.ink1, l.detail FROM econ_log l LEFT JOIN users u ON u.id = l.uid WHERE ${auditWhere} AND (? = '' OR l.act = ?) AND (? = '' OR instr(lower(CASE WHEN json_valid(l.detail) THEN coalesce(json_extract(l.detail, '$.by'), '') ELSE '' END), ?) > 0) ${paging} AND (? = 0 OR l.id <= ?) AND (? = '' OR (l.at >= ? AND l.at < ?)) ORDER BY ${byTime ? 'l.at DESC, l.id DESC' : 'l.id DESC'} LIMIT 101`)
      .bind(actFilter, actFilter, byFilter, byFilter, ...pagingArgs, ceiling, ceiling, day, dayStart, dayStart + DAY_MS).all()).results || [];
    const more = rows.length > 100;
    const page = rows.slice(0, 100);
    return json({ ok: true, rows: page, nextBefore: more ? page[page.length - 1].id : null, nextBeforeAt: more && byTime ? page[page.length - 1].at : null });
  }
  if (route === 'POST /api/admin/audit/reset-reasons') {
    const w = needWhy(); if (w) return w;
    const labels = { admin: '管理员调整', restore: '找回饰品', admin_ban: '封号', pardon: '解封', admin_pw: '重设密码', gift_new: '发补偿', gift_off: '停发补偿', code_new: '建兑换码', code_off: '停用兑换码', cfg: '改经济数值', flag: '改功能开关', adm_login: '管理员登录', adm_acct: '改管理员账号', acct_del: '删除账号', acct_restore: '恢复账号', acct_export: '导出账号', err_export: '导出错误日志', err_clean: '清理错误日志', adm_digest: '智能归档摘要', maint_prune: '数据库清理', world_act: '世界进度调控', dev_drop: '强制下线设备', hist_clear: '清理玩家历史', mkt_cancel: '强制撤下挂单', audit_reason_reset: '恢复默认原因' };
    const after = Number(body.after || 0), requested = Number(body.snapshot || 0);
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(requested) || requested < 0) return error('分页参数不对');
    const latest = requested ? null : await env.DB.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM econ_log').first();
    const snapshot = requested || (latest && latest.id) || 0;
    const rows = (await env.DB.prepare(`SELECT l.id, l.act, l.detail FROM econ_log l WHERE ${auditWhere} AND l.id > ? AND l.id <= ? ORDER BY l.id LIMIT 101`).bind(after, snapshot).all()).results || [];
    const page = rows.slice(0, 100), updates = []; let skipped = 0;
    for (const r of page) {
      const detail = parseObj(r.detail);
      if (!detail) { skipped++; continue; }
      const def = ('管理操作：' + (labels[r.act] || r.act)).slice(0, 100);
      if (detail.why === def) continue;
      if (!Object.prototype.hasOwnProperty.call(detail, '_auditReasonOriginal')) detail._auditReasonOriginal = { present: Object.prototype.hasOwnProperty.call(detail, 'why'), value: detail.why };
      detail.why = def;
      updates.push(env.DB.prepare('UPDATE econ_log SET detail = ? WHERE id = ? AND detail = ?').bind(JSON.stringify(detail), r.id, r.detail));
    }
    const results = updates.length ? await env.DB.batch(updates) : [];
    const changed = results.reduce((n, r) => n + (r.meta && r.meta.changes || 0), 0), conflicts = updates.length - changed;
    await logRow(env, '*', now, 'audit_reason_reset', 1, null, null, JSON.stringify({ by: who, why, changed, skipped, conflicts, after, snapshot }));
    return json({ ok: true, changed, skipped, conflicts, snapshot, nextAfter: rows.length > 100 ? page[page.length - 1].id : null });
  }
  if (route === 'POST /api/admin/audit/compact') {   // 智能审计归档与自动摘要：将冗余的管理员日志合并为结构化摘要 (adm_digest)
    const w = needWhy(); if (w) return w;
    const mode = String(body.mode || 'routine');
    const rawDays = body.olderThanDays !== undefined ? body.olderThanDays : body.keepDays;
    const keepDays = rawDays !== undefined ? Math.max(0, Math.min(365, +rawDays || 0)) : 0;
    const cutoff = keepDays > 0 ? now - keepDays * DAY_MS : now + 1000;
    const targetActs = mode === 'all'
      ? ['adm_login', 'acct_export', 'err_export', 'err_clean', 'maint_prune', 'world_act', 'dev_drop', 'hist_clear', 'mkt_cancel', 'admin', 'restore', 'admin_ban', 'pardon', 'admin_pw', 'gift_new', 'gift_off', 'code_new', 'code_off', 'cfg', 'flag', 'acct_del', 'acct_restore']
      : ['adm_login', 'acct_export', 'err_export', 'err_clean', 'maint_prune', 'world_act', 'dev_drop', 'hist_clear', 'mkt_cancel'];
    const placeholders = targetActs.map(() => '?').join(',');
    const rawRows = (await env.DB.prepare(
      `SELECT id, uid, at, act, ink0, ink1, detail FROM econ_log WHERE act IN (${placeholders}) AND at <= ? ORDER BY at ASC LIMIT 2000`
    ).bind(...targetActs, cutoff).all()).results || [];

    if (rawRows.length < 2) {
      return json({ ok: true, compacted: 0, digests: 0, days: 0, msg: '可合并的日志不足 2 条，无需归档' });
    }

    const groups = new Map();
    for (const r of rawRows) {
      const dayKey = new Date(r.at).toISOString().slice(0, 10);
      if (!groups.has(dayKey)) groups.set(dayKey, []);
      groups.get(dayKey).push(r);
    }

    const stmts = [];
    let totalCompacted = 0, digestCount = 0;
    for (const [dayKey, list] of groups.entries()) {
      if (list.length < 2 && groups.size > 1) continue;
      const actors = {}, acts = {};
      let netInk = 0, inkOps = 0;
      const highlights = [];
      for (const r of list) {
        const d = parseObj(r.detail) || {};
        const actor = d.by || 'system';
        actors[actor] = (actors[actor] || 0) + 1;
        acts[r.act] = (acts[r.act] || 0) + 1;
        if (r.ink0 !== null && r.ink1 !== null && r.ink0 !== undefined && r.ink1 !== undefined) {
          netInk += (r.ink1 - r.ink0);
          inkOps++;
        }
        if (['admin_ban', 'pardon', 'gift_new', 'code_new', 'cfg', 'flag', 'acct_del'].includes(r.act) && highlights.length < 8) {
          highlights.push(`${actor}:${r.act}${d.why ? '(' + d.why.slice(0, 20) + ')' : ''}`);
        }
      }
      const fromAt = list[0].at, toAt = list[list.length - 1].at;
      const summaryParts = [];
      for (const [k, cnt] of Object.entries(acts)) summaryParts.push(`${k}×${cnt}`);
      const digestDetail = JSON.stringify({
        by: who,
        why,
        day: dayKey,
        n: list.length,
        fromAt,
        toAt,
        actors,
        acts,
        netInk: inkOps ? netInk : undefined,
        highlights: highlights.length ? highlights : undefined,
        summary: `${dayKey} 归档 ${list.length} 条记录（${summaryParts.join('、')}）`,
      });
      const ids = list.map(x => x.id);
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        stmts.push(env.DB.prepare(`DELETE FROM econ_log WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk));
      }
      stmts.push(env.DB.prepare('INSERT INTO econ_log (uid, at, act, ok, ink0, ink1, detail) VALUES (?, ?, ?, 1, NULL, NULL, ?)')
        .bind('*', toAt, 'adm_digest', digestDetail.slice(0, 1000)));
      totalCompacted += list.length;
      digestCount++;
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true, compacted: totalCompacted, digests: digestCount, days: digestCount });
  }
  if (route === 'POST /api/admin/adjust') {
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    return needWhy() || await adminAdjust(env, u, body, who, why, now);
  }
  if (route === 'GET /api/admin/lost/scan') {
    const accounts = (await env.DB.prepare('SELECT u.id, u.username FROM users u JOIN econ e ON e.uid = u.id WHERE u.deleted_at = 0 AND u.id > ? ORDER BY u.id LIMIT 11').bind(q('after')).all()).results || [];
    const page = accounts.slice(0, 10), matches = [];
    for (const u of page) {
      const ids = (await lostItems(env, u.id, true)).filter(x => x.why === 'unknown' && x.can).map(x => x.i);
      if (ids.length) matches.push({ uid: u.id, username: u.username, ids });
    }
    return json({ ok: true, scanned: page.length, matches, next: accounts.length > 10 ? page[page.length - 1].id : null });
  }
  if (route === 'GET /api/admin/lost') {   // 找回饰品：这个号拿到过、现在没有的饰品，各自是哪一步没的
    const u = await findUser(q('uid'));
    if (!u) return error('没有这个账号', 404);
    return json({ ok: true, uid: u.id, username: u.username, items: await lostItems(env, u.id) });
  }
  if (route === 'POST /api/admin/restore') {   // 把找不到的饰品放回库存（只认去向不明、管理员收走的）
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    return needWhy() || await adminRestore(env, u, body, who, why, now);
  }
  if (route === 'POST /api/admin/ban') {   // 封几天或者永久；解封用 pardon
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    const w = needWhy(); if (w) return w;
    const perm = body.perm === true, days = intIn(body.days, 1, 3650);
    if (!perm && !days) return error('封几天要填 1 到 3650 的整数，永久封号选永久');
    return json({ ok: true, uid: u.id, ...(await banUser(u, perm, days)) });
  }
  if (route === 'POST /api/admin/pardon') {   // 解封，清空处罚记录（玩家刷新网页后生效）
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    await pardonUser(u, why || String(body.note || '').trim().slice(0, 100));
    return json({ ok: true, uid: u.id });
  }
  if (route === 'POST /api/admin/batch') {
    const w = needWhy(); if (w) return w;
    const op = String(body.op || '');
    if (!['delete', 'restore', 'ban', 'pardon'].includes(op)) return error('op 要是 delete、restore、ban 或 pardon');
    const keys = [...new Set((Array.isArray(body.uids) ? body.uids : []).map(x => String(x || '').trim().slice(0, 40)).filter(Boolean))];
    if (!keys.length || keys.length > 100) return error('一次选 1 到 100 个号');
    const perm = body.perm === true, days = intIn(body.days, 1, 3650);
    if (op === 'ban' && !perm && !days) return error('封几天要填 1 到 3650 的整数，永久封号选永久');
    const done = [], skip = [];
    for (const key of keys) {
      const u = await findUser(key);
      if (!u) { skip.push({ uid: key, why: '没有这个账号' }); continue; }
      if ((op === 'delete' || op === 'restore') && isDevUser(u) && role !== 'all') { skip.push({ uid: u.id, name: u.username, why: '删除、恢复 Dev 要「全部」角色' }); continue; }
      if (op === 'delete') {
        if (u.deleted_at) { skip.push({ uid: u.id, name: u.username, why: '已经删除了' }); continue; }
        await env.DB.batch([
          env.DB.prepare('UPDATE users SET deleted_at = ? WHERE id = ? AND deleted_at = 0').bind(now, u.id),
          env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
          env.DB.prepare('DELETE FROM devices WHERE user_id = ?').bind(u.id),
        ]);
        await logRow(env, u.id, now, 'acct_del', 1, null, null, JSON.stringify({ by: who, why }));
        lbCacheClear(env);
      } else if (op === 'restore') {
        if (!u.deleted_at) { skip.push({ uid: u.id, name: u.username, why: '没有删除' }); continue; }
        await env.DB.prepare('UPDATE users SET deleted_at = 0 WHERE id = ?').bind(u.id).run();
        await logRow(env, u.id, now, 'acct_restore', 1, null, null, JSON.stringify({ by: who, why, since: u.deleted_at }));
        lbCacheClear(env);
      } else if (op === 'ban') await banUser(u, perm, days);
      else await pardonUser(u, why);
      done.push({ uid: u.id, name: u.username });
    }
    return json({ ok: true, op, done, skip });
  }
  if (route === 'GET /api/admin/export') {
    const key = q('q'), del = q('del'), where = ["COALESCE(u.password_algo, '') != 'ai-bot-locked'"], args = [];
    if (key) { where.push("(u.username LIKE ? ESCAPE '\\' OR u.id = ?)"); args.push(key.replace(/[\\%_]/g, m => '\\' + m) + '%', key); }
    if (del === '1') where.push('u.deleted_at > 0');
    if (del === '0') where.push('u.deleted_at = 0');
    const rows = (await env.DB.prepare(`SELECT u.id, u.username, u.created_at, u.updated_at, u.deleted_at, e.ink, e.updated_at AS econ_at, s.perm, s.ban_until, s.strikes FROM users u LEFT JOIN econ e ON e.uid = u.id LEFT JOIN sanctions s ON s.uid = u.id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.created_at LIMIT 5000`).bind(...args).all()).results || [];
    const iso = t => t ? new Date(t).toISOString() : '';
    const cell = v => { let t = String(v === null || v === undefined ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const lines = [['uid', 'username', 'created_at', 'updated_at', 'econ_at', 'ink', 'strikes', 'ban', 'deleted_at'].join(',')];
    for (const r of rows) lines.push([r.id, r.username, iso(r.created_at), iso(r.updated_at), iso(r.econ_at), r.ink === null ? '' : r.ink, r.strikes || 0, r.perm ? 'perm' : r.ban_until > now ? iso(r.ban_until) : '', iso(r.deleted_at)].map(cell).join(','));
    await logRow(env, '*', now, 'acct_export', 1, null, null, JSON.stringify({ by: who, q: key || undefined, del: del || undefined, n: rows.length }));
    return new Response('\ufeff' + lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="renying-users-${new Date(now).toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' } });
  }
  if (route === 'POST /api/admin/password') {   // 重设密码（新密码由管理员给，至少 12 位），这个号在别处的登录全部退出。create 为 true 时没有这个号就新建：dev 这类保留的昵称只能这样建
    const w = needWhy(); if (w) return w;
    const key = String(body.uid || '').trim(), pw = String(body.password || '');
    if (pw.length < 12 || pw.length > 128) return error('新密码要 12 到 128 位');
    let u = await findUser(key), created = false;
    if (role !== 'all' && (u ? isDevUser(u) : body.create === true)) return error('建号、改 Dev 的密码要「全部」角色', 403, { role });
    const pwr = await makePassword(env, u || { username: key }, pw, now);
    if (!u) {
      if (body.create !== true) return error('没有这个账号', 404);
      if (key.length < 2 || key.length > 20 || /^u_/i.test(key) || /[\u0000-\u001f\u007f<>]/.test(key)) return error('新账号的昵称要 2 到 20 个字，不能用 u_ 开头');
      u = { id: 'u_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16), username: key };
      await env.DB.prepare('INSERT INTO users (id, username, password_hash, salt, profile_json, created_at, updated_at, password_algo, password_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(u.id, key, pwr.hash, pwr.salt, JSON.stringify(newProfile(key, now)), now, now, pwr.algo, now).run();
      created = true;
    } else {
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, password_algo = ?, password_updated_at = ?, updated_at = ? WHERE id = ?').bind(pwr.hash, pwr.salt, pwr.algo, now, now, u.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
        env.DB.prepare('DELETE FROM devices WHERE user_id = ?').bind(u.id),
        env.DB.prepare('DELETE FROM rate WHERE k = ?').bind('lf:' + String(u.username).toLowerCase().slice(0, 40)),
      ]);
    }
    await logRow(env, u.id, now, 'admin_pw', 1, null, null, JSON.stringify({ by: who, why, created: created || undefined }));
    await authLog(env, request, 'pw_admin', { uid: u.id, name: u.username, note: who });
    return json({ ok: true, uid: u.id, username: u.username, created });
  }
  if (route === 'GET /api/admin/gifts') {
    const rows = await env.DB.prepare('SELECT g.id, g.uid, u.username, g.ink, g.items_json, g.note, g.by, g.at, g.until, g.born, g.off, (SELECT COUNT(*) FROM gift_got x WHERE x.gid = g.id) AS got FROM gift g LEFT JOIN users u ON u.id = g.uid ORDER BY g.at DESC LIMIT 50').all();
    return json({ ok: true, now, gifts: (rows.results || []).map(r => ({ ...r, items: giftItems(r.items_json), items_json: undefined })) });
  }
  if (route === 'POST /api/admin/gift') {   // 发补偿：to 是 all（所有人）或者一个号
    const to = String(body.to || 'all').trim();
    let uid = '*';
    if (to !== 'all' && to !== '*') { const u = await findUser(to); if (!u) return error('没有这个账号', 404); uid = u.id; }
    const b = bundleIn('补偿', '服务器维护补偿'), days = intIn(body.days === undefined ? 14 : body.days, 1, 90);
    if (b.err) return error(b.err);
    if (!days) return error('有效天数要填 1 到 90');
    const id = randHex(8), until = now + days * DAY_MS, born = uid === '*' && !body.newToo ? now : until;
    await env.DB.prepare('INSERT INTO gift (id, uid, ink, items_json, note, by, at, until, born, off) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
      .bind(id, uid, b.ink, JSON.stringify({ cases: b.cases, term: b.term, tags: b.tags, skins: b.skins }), b.note, who, now, until, born).run();
    await logRow(env, uid, now, 'gift_new', 1, null, null, JSON.stringify({ by: who, why: why || b.note, id, ...bundleLog(b), days, newToo: uid === '*' ? !!body.newToo : undefined }));
    return json({ ok: true, id, until });
  }
  if (route === 'POST /api/admin/gift/off') {   // 停发：还没领的就领不到了，已经领了的不收回
    const g = await env.DB.prepare('SELECT id, uid FROM gift WHERE id = ?').bind(String(body.id || '')).first();
    if (!g) return error('没有这份补偿', 404);
    const w = needWhy(); if (w) return w;
    await env.DB.prepare('UPDATE gift SET off = 1 WHERE id = ?').bind(g.id).run();
    await logRow(env, g.uid, now, 'gift_off', 1, null, null, JSON.stringify({ by: who, why, id: g.id }));
    return json({ ok: true });
  }
  if (route === 'GET /api/admin/codes') {
    const rows = await env.DB.prepare('SELECT code, ink, items_json, note, by, at, until, uses, got, off FROM code ORDER BY at DESC LIMIT 50').all();
    return json({ ok: true, now, codes: (rows.results || []).map(r => ({ ...r, items: giftItems(r.items_json), items_json: undefined })) });
  }
  if (route === 'POST /api/admin/code') {   // 建兑换码：code 不填就随机生成 10 位；uses 是最多几个号能领，每个号一次
    const b = bundleIn('兑换码', '新春礼包');
    if (b.err) return error(b.err);
    const uses = intIn(body.uses === undefined ? 100 : body.uses, 1, CODE_USES), days = intIn(body.days === undefined ? 14 : body.days, 1, 90);
    if (!uses) return error(`最多几个号能领要填 1 到 ${CODE_USES}`);
    if (!days) return error('有效天数要填 1 到 90');
    const raw = String(body.code || '').trim(), k = raw ? codeKey(raw) : randCode();
    if (!k) return error('兑换码只能用 4 到 20 位英文字母和数字');
    if (CODE_LOCAL.includes(k)) return error('游戏里已经有这个码了，换一个');
    const until = now + days * DAY_MS;
    try {
      await env.DB.prepare('INSERT INTO code (code, ink, items_json, note, by, at, until, uses, got, off) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)')
        .bind(k, b.ink, JSON.stringify({ cases: b.cases, term: b.term, tags: b.tags, skins: b.skins }), b.note, who, now, until, uses).run();
    } catch (e) {
      if (/UNIQUE|PRIMARY/i.test(String(e && e.message || e))) return error('已经有这个兑换码了，换一个', 409);
      throw e;
    }
    await logRow(env, '*', now, 'code_new', 1, null, null, JSON.stringify({ by: who, why: why || b.note, code: k, ...bundleLog(b), uses, days }));
    return json({ ok: true, code: k, until });
  }
  if (route === 'POST /api/admin/code/off') {   // 停用：还没领的就领不到了，已经领了的不收回
    const k = codeKey(body.code), c = k ? await env.DB.prepare('SELECT code FROM code WHERE code = ?').bind(k).first() : null;
    if (!c) return error('没有这个兑换码', 404);
    const w = needWhy(); if (w) return w;
    await env.DB.prepare('UPDATE code SET off = 1 WHERE code = ?').bind(c.code).run();
    await logRow(env, '*', now, 'code_off', 1, null, null, JSON.stringify({ by: who, why, code: c.code }));
    return json({ ok: true });
  }
  if (route === 'GET /api/admin/cfg') {   // 现在的经济数值、每一项的范围和说明、最近改过的 30 版
    const cur = await cfgRow(env), hist = await env.DB.prepare('SELECT id, json, by, note, at FROM cfg ORDER BY id DESC LIMIT 30').all();
    return json({ ok: true, id: cur ? cur.id : 0, cfg: cur ? cur.cfg : {}, info: C.CFG_INFO, hist: (hist.results || []).map(r => ({ id: r.id, by: r.by, note: r.note, at: r.at, cfg: parseObj(r.json) || {} })) });
  }
  if (route === 'GET /api/admin/authlog') {   // 登录记录：q 是昵称或账号编号（不填就是全部最近的），act 只看某一种
    const key = q('q'), act = q('act'), u = key ? await findUser(key) : null;
    const where = [], args = [];
    if (u) { where.push("(l.uid = ? OR (l.uid = '' AND l.name = ? COLLATE NOCASE))"); args.push(u.id, u.username); }
    else if (key) { where.push('l.name = ? COLLATE NOCASE'); args.push(key); }
    if (AUTH_ACTS.includes(act)) { where.push('l.act = ?'); args.push(act); }
    const rows = (await env.DB.prepare(`SELECT l.id, l.at, l.uid, l.name, u.username, l.act, l.ip, l.dev, l.note FROM auth_log l LEFT JOIN users u ON u.id = l.uid ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.id DESC LIMIT 200`).bind(...args).all()).results || [];
    return json({ ok: true, uid: u ? u.id : '', rows });
  }
  if (route === 'GET /api/admin/flags') {   // 所有登记过的开关：现在是什么、默认是什么、谁什么时候改的
    const rows = await flagRows(env, 0);
    return json({ ok: true, flags: Object.entries(FLAGS).map(([k, [def, desc, client]]) => ({ k, mode: flagMode(rows, k), def, desc, client: !!client, by: rows[k] ? rows[k].by : '', note: rows[k] ? rows[k].note : '', at: rows[k] ? rows[k].at : 0 })) });
  }
  if (route === 'POST /api/admin/flags') {   // k 是开关名，mode 是 off / dev / all
    const w = needWhy(); if (w) return w;
    const k = String(body.k || ''), mode = String(body.mode || '');
    if (!FLAGS[k]) return error('没有这个开关');
    if (!FLAG_MODES.includes(mode)) return error('mode 要是 off（关）、dev（只开 Dev 账号）或 all（所有人）');
    const before = flagMode(await flagRows(env, 0), k);
    await env.DB.prepare('INSERT INTO flags (k, mode, by, note, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(k) DO UPDATE SET mode = ?2, by = ?3, note = ?4, at = ?5').bind(k, mode, who, why, now).run();
    FLAG_CACHE = { db: null, at: 0, rows: {} };
    await logRow(env, '*', now, 'flag', 1, null, null, JSON.stringify({ by: who, why, k, from: before, to: mode }));
    return json({ ok: true, k, mode });
  }
  if (route === 'POST /api/admin/cfg') {   // set 里写要改的项；填 null 回到默认值
    const w = needWhy(); if (w) return w;
    if (!isPlain(body.set) || !Object.keys(body.set).length) return error('没写要改哪一项');
    const cur = await cfgRow(env), merged = { ...(cur ? cur.cfg : {}) };
    for (const [k, v] of Object.entries(body.set)) { if (v === null || v === '') delete merged[k]; else merged[k] = v; }
    const c = C.cleanCfg(merged);
    if (c.err) return error(c.err);
    if (sameCfg(c.cfg, cur ? cur.cfg : {})) return error('和现在的一样，没有要改的');
    const id = await cfgSave(env, c.cfg, who, why, now);
    await logRow(env, '*', now, 'cfg', 1, null, null, JSON.stringify({ by: who, why, id, set: body.set }).slice(0, 400));
    return json({ ok: true, id, cfg: c.cfg });
  }
  if (route === 'POST /api/admin/cfg/undo') {   // 退回到以前的某一版（to 填 0 就是全部回到默认值），存成新的一版
    const w = needWhy(); if (w) return w;
    const to = intIn(body.to, 0, 1e12);
    if (to === null) return error('要退回到第几版？');
    const old = to ? await cfgRow(env, to) : { cfg: {} };
    if (!old) return error('没有这一版', 404);
    const c = C.cleanCfg(old.cfg), cur = await cfgRow(env);
    if (c.err) return error('那一版的数值现在用不了：' + c.err);
    if (sameCfg(c.cfg, cur ? cur.cfg : {})) return error('现在用的就是这一版');
    const id = await cfgSave(env, c.cfg, who, (to ? `退回到第 ${to} 版：` : '全部回到默认值：') + why, now);
    await logRow(env, '*', now, 'cfg', 1, null, null, JSON.stringify({ by: who, why, id, undo: to }));
    return json({ ok: true, id, cfg: c.cfg });
  }
  if (route === 'POST /api/admin/player/devices/drop') {   // 强制退出玩家的指定设备或全部设备
    const w = needWhy(); if (w) return w;
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    const devId = String(body.dev || '').trim();
    if (devId && devId !== 'all') {
      await dropDevice(env, devId);
    } else {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
        env.DB.prepare('DELETE FROM devices WHERE user_id = ?').bind(u.id),
      ]);
    }
    await logRow(env, u.id, now, 'dev_drop', 1, null, null, JSON.stringify({ by: who, why, dev: devId || 'all' }));
    return json({ ok: true, uid: u.id, dev: devId || 'all' });
  }
  if (route === 'POST /api/admin/player/clear-history') {   // 清理玩家的处罚记过历史、流水记录或登录记录
    const w = needWhy(); if (w) return w;
    const u = await findUser(String(body.uid || '').trim());
    if (!u) return error('没有这个账号', 404);
    const kind = String(body.kind || '');
    if (!['sanctions', 'econ_log', 'auth_log'].includes(kind)) return error('kind 要是 sanctions、econ_log 或 auth_log');
    let deleted = 0;
    if (kind === 'sanctions') {
      const r = await env.DB.prepare("UPDATE sanctions SET strikes = 0, log_json = '[]' WHERE uid = ?").bind(u.id).run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else if (kind === 'econ_log') {
      const r = await env.DB.prepare('DELETE FROM econ_log WHERE uid = ?').bind(u.id).run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else if (kind === 'auth_log') {
      const r = await env.DB.prepare('DELETE FROM auth_log WHERE uid = ? OR name = ? COLLATE NOCASE').bind(u.id, u.username).run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    }
    await logRow(env, u.id, now, 'hist_clear', 1, null, null, JSON.stringify({ by: who, why, kind, deleted }));
    return json({ ok: true, uid: u.id, kind, deleted });
  }
  if (route === 'POST /api/admin/mkt/cancel') {   // 强制撤下玩家市场上的挂单（退回卖家下次同步）
    const w = needWhy(); if (w) return w;
    const lid = String(body.id || '').trim();
    const m = lid ? await env.DB.prepare('SELECT id, seller, k, st, price, state FROM mkt WHERE id = ?').bind(lid).first() : null;
    if (!m) return error('找不到这一单', 404);
    if (m.state !== 0) return error('这一单已经不是在卖状态了');
    await env.DB.prepare('UPDATE mkt SET state = 2, done_at = ? WHERE id = ? AND state = 0').bind(now, lid).run();
    await logRow(env, m.seller, now, 'mkt_cancel', 1, null, null, JSON.stringify({ by: who, why, id: lid, k: m.k, price: m.price }));
    return json({ ok: true, id: lid });
  }
  if (route === 'GET /api/admin/player/export') {   // 导出单个玩家的完整存档快照 JSON（供本地复现与调试）
    const u = await findUser(q('uid'));
    if (!u) return error('没有这个账号', 404);
    const [urow, erow, srow, mrows, lrows] = await Promise.all([
      env.DB.prepare('SELECT id, username, profile_json, created_at, updated_at, deleted_at FROM users WHERE id = ?').bind(u.id).first(),
      env.DB.prepare('SELECT state_json, srv_json, ink, ver, updated_at FROM econ WHERE uid = ?').bind(u.id).first(),
      sanctionOf(env, u.id),
      env.DB.prepare('SELECT id, seller, buyer, k, st, price, at, state, done_at, paid FROM mkt WHERE seller = ? OR buyer = ? ORDER BY at DESC LIMIT 100').bind(u.id, u.id).all(),
      env.DB.prepare('SELECT id, at, act, ok, ink0, ink1, detail FROM econ_log WHERE uid = ? ORDER BY id DESC LIMIT 200').bind(u.id).all(),
    ]);
    const snap = {
      exported_at: new Date(now).toISOString(),
      exported_by: who,
      user: {
        id: u.id,
        username: u.username,
        created_at: urow ? urow.created_at : 0,
        updated_at: urow ? urow.updated_at : 0,
        deleted_at: urow ? urow.deleted_at : 0,
        profile: urow ? parseObj(urow.profile_json) : null,
      },
      econ: erow ? {
        ink: erow.ink,
        ver: erow.ver,
        updated_at: erow.updated_at,
        state: parseObj(erow.state_json),
        srv: parseObj(erow.srv_json),
      } : null,
      sanction: srow,
      market: (mrows && mrows.results) || [],
      recent_log: (lrows && lrows.results) || [],
    };
    const dateStr = new Date(now).toISOString().slice(0, 10);
    return new Response(JSON.stringify(snap, null, 2), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="renying-player-${u.id}-${dateStr}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  if (route === 'GET /api/admin/maint') {   // 数据库各表行数统计与天魔 / 江湖长卷实时监控
    const one = (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
    const tableNames = ['users', 'sessions', 'devices', 'refresh_used', 'econ', 'econ_nonce', 'econ_log', 'sanctions', 'rate', 'mkt', 'gift', 'gift_got', 'code', 'code_got', 'cfg', 'presence', 'flags', 'auth_log', 'admins', 'admin_sessions', 'errs', 'gboss', 'gboss_hit', 'gboss_try', 'saga_mark', 'chron', 'chron_done', 'chron_part', 'chron_claim', 'chron_rep', 'play_visitors', 'play_days', 'play_counts'];
    const counts = {};
    await Promise.all(tableNames.map(async t => {
      try {
        const r = await one(`SELECT COUNT(*) AS n FROM ${t}`);
        counts[t] = (r && r.n) || 0;
      } catch (e) { counts[t] = 0; }
    }));
    const b = await gbNow(env, now);
    const gb = await gbState(env, b, null, now);
    const cq = await chronGet(env, null);
    const curNode = cq.s && cq.s.node < CQ.N ? cqNode(cq.s.node) : null;
    return json({
      ok: true,
      now,
      tables: counts,
      gboss: gb,
      chron: { ...cq, curNode },
    });
  }
  if (route === 'POST /api/admin/maint/prune') {   // 手动清理数据库过期或历史冗余数据
    const w = needWhy(); if (w) return w;
    const target = String(body.target || 'expired');
    let deleted = 0;
    if (target === 'expired') {
      await cleanup(env, now);
      deleted = 1;
    } else if (target === 'econ_nonce') {
      const r = await env.DB.prepare('DELETE FROM econ_nonce').run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else if (target === 'rate') {
      const r = await env.DB.prepare('DELETE FROM rate').run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else if (target === 'presence') {
      deleted = await presencePrune(env, now);
    } else if (target === 'auth_log_30d') {
      const r = await env.DB.prepare('DELETE FROM auth_log WHERE at < ?').bind(now - 30 * DAY_MS).run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else if (target === 'econ_log_player_30d') {
      const r = await env.DB.prepare("DELETE FROM econ_log WHERE uid != '*' AND at < ? AND act IN ('sync', 'ledger', 'matchStart', 'matchEnd', 'equip', 'unequip')").bind(now - 30 * DAY_MS).run();
      deleted = (r && r.meta && r.meta.changes) || 0;
    } else {
      return error('不支持的清理项');
    }
    await logRow(env, '*', now, 'maint_prune', 1, null, null, JSON.stringify({ by: who, why, target, deleted }));
    return json({ ok: true, target, deleted });
  }
  if (route === 'POST /api/admin/world/act') {   // 调整全服天魔讨伐或全服肉鸽长卷进度
    const w = needWhy(); if (w) return w;
    const op = String(body.op || '');
    const b = await gbNow(env, now);
    if (op === 'gboss_hp') {
      const hp = intIn(body.hp, 1, 100000000);
      if (!hp) return error('血量要填 1 到 100,000,000 的整数');
      const maxHp = intIn(body.maxHp, hp, 100000000) || Math.max(hp, b.max_hp);
      await env.DB.prepare('UPDATE gboss SET hp = ?, max_hp = ? WHERE gen = ?').bind(hp, maxHp, b.gen).run();
      await logRow(env, '*', now, 'world_act', 1, null, null, JSON.stringify({ by: who, why, op, gen: b.gen, hp, maxHp }));
    } else if (op === 'gboss_reroll') {
      const bag = GB_AFFIX.slice(), affix = [];
      for (let n = Math.min(4, 2 + Math.floor((b.gen - 1) / 4)); n > 0; n--) affix.push(bag.splice(Math.floor(rnd() * bag.length), 1)[0]);
      await env.DB.prepare('UPDATE gboss SET affix = ? WHERE gen = ?').bind(affix.join(','), b.gen).run();
      await logRow(env, '*', now, 'world_act', 1, null, null, JSON.stringify({ by: who, why, op, gen: b.gen, affix: affix.join(',') }));
    } else if (op === 'gboss_next') {
      await env.DB.prepare('UPDATE gboss SET ended = ? WHERE gen = ? AND ended = 0').bind(now, b.gen).run();
      const b2 = await gbLatest(env);
      if (b2 && b2.ended && !b2.paid) await gbSettle(env, b2, now);
      await logRow(env, '*', now, 'world_act', 1, null, null, JSON.stringify({ by: who, why, op, gen: b.gen }));
    } else if (op === 'chron_advance') {
      const s = await chronRead(env);
      if (!s || s.node >= CQ.N) return error('全服长卷已经全部通关了');
      await env.DB.prepare('UPDATE chron SET got = need, at = ? WHERE id = 1 AND node = ?').bind(now, s.node).run();
      const s2 = await chronRead(env);
      await chronAdvance(env, s2, 0, now);
      await logRow(env, '*', now, 'world_act', 1, null, null, JSON.stringify({ by: who, why, op, node: s.node + 1 }));
    } else {
      return error('不支持的操作');
    }
    return json({ ok: true, op, gboss: await gbNow(env, now), chron: await chronRead(env) });
  }
  return error('Not found', 404);
}

// --- Constants & State ---
const ADMIN_PAGE = { html: '', sha: '' };

// --- Internal Helpers ---
function adminPage() {
  const html = ADMIN_PAGE.html || '<!doctype html><meta charset="utf-8"><title>刃影管理后台</title><p>管理网页在打包好的 cloudflare/worker.bundle.js 里，先运行 python3 tools/build.py。</p>';
  const script = ADMIN_PAGE.sha ? `'sha256-${ADMIN_PAGE.sha}'` : "'none'";
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src ${script}; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}
/** @module cloudflare/worker/50-maintenance-and-presence.js — 50 Maintenance And Presence: exports PresenceHub. */

// --- Constants & State ---
const CLEANUP_INTERVAL_MS = 30 * 60e3;
let lastCleanupAt = 0;

// --- Internal Helpers ---
async function cleanup(env, now) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM errs WHERE last_at < ?').bind(now - 30 * DAY_MS),                              // 错误记录留 30 天
    env.DB.prepare('DELETE FROM econ_nonce WHERE at < ?').bind(now - 2 * DAY_MS),
    env.DB.prepare('DELETE FROM rate WHERE reset < ?').bind(now - DAY_MS),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('UPDATE mkt SET state = 2, done_at = ? WHERE state = 0 AND at < ?').bind(now, now - mktTtl()),   // 到期没卖出的撤下；饰品在卖家下次动武库时退回
    env.DB.prepare('DELETE FROM mkt WHERE state = 2 AND done_at < ?').bind(now - 7 * DAY_MS),               // 撤下的单留一周（删了也没关系：存档里还挂着、表里找不到的一样退回）
    env.DB.prepare('DELETE FROM devices WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM refresh_used WHERE at < ?').bind(now - REFRESH_TTL),
    env.DB.prepare('DELETE FROM auth_log WHERE at < ?').bind(now - AUTH_LOG_DAYS * DAY_MS),
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM mkt WHERE state = 1 AND paid = 1 AND done_at < ?').bind(now - 120 * DAY_MS),   // 成交记录留四个月（价格走势用）
    env.DB.prepare('DELETE FROM presence WHERE seen < ?').bind(now - 10 * 60e3),
    env.DB.prepare('DELETE FROM gboss_try WHERE started < ?').bind(now - 7 * DAY_MS),
    env.DB.prepare('DELETE FROM chron_rep WHERE at < ?').bind(now - 2 * DAY_MS),                         // 分线上报的去重编号：重报只会在几分钟里，留两天够了
    env.DB.prepare('DELETE FROM play_days WHERE day < ?').bind(Math.floor((now + 8 * 3600e3) / DAY_MS) - 120),   // 匿名统计每天来过谁：留 120 天（够算留存）
    env.DB.prepare('DELETE FROM ai_training_matches WHERE received_at < ?').bind(now - 180 * DAY_MS),             // AI 对局训练样本留 180 天
  ]);
}

// --- Constants & State ---
const ERR_KINDS = ['client'];

// --- Internal Helpers ---
function errScrub(s, cap) {
  return String(s == null ? '' : s)
    .replace(/(?:https?|file|blob):\/\/[^\s)'"]*?([^/\s)'"?#]*)(?:[?#][^\s)'":]*)?(?=[\s)'":]|$)/g, (m, f) => f || '(url)')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '*@*')
    .replace(/\b(?:[0-9a-f]{20,}|[A-Za-z0-9_-]{32,})\b/g, '*')
    .replace(/\d{6,}/g, '*')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .slice(0, cap);
}
async function errRecord(env, kind, e, now) {
  const msg = errScrub(e.msg, 300) || '未知错误', src = errScrub(e.src, 200), stack = errScrub(e.stack, 1500);
  const meta = {};
  for (const [k, v] of Object.entries(isPlain(e.meta) ? e.meta : {}).slice(0, 12)) {
    if (/^[a-z]{1,8}$/i.test(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) meta[k] = typeof v === 'string' ? (kind === 'client' ? errScrub(v, 60) : v.slice(0, 60)) : v;
  }
  const sig = (await sha256Hex(kind + '|' + msg + '|' + src)).slice(0, 32), ms = Math.max(0, Math.round(+e.ms || 0));
  await ensureSchema(env);
  await env.DB.prepare(
    'INSERT INTO errs (sig, kind, msg, src, stack, meta, n, first_at, last_at, ms, ms_sum) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?7, ?8, ?8) ' +
    'ON CONFLICT(sig) DO UPDATE SET n = errs.n + 1, last_at = ?7, meta = ?6, stack = CASE WHEN ?5 = \'\' THEN errs.stack ELSE ?5 END, ms = MAX(errs.ms, ?8), ms_sum = errs.ms_sum + ?8'
  ).bind(sig, kind, msg, src, stack, JSON.stringify(meta), now, ms).run();
}
async function errReport(env, request, ip, now) {
  const txt = await request.text().catch(() => '');
  if (txt.length > 8000) return error('请求太大', 413);
  if (!hitMem('err:' + ip, 30, 3600e3, now) || !hitMem('err:*', 2000, 3600e3, now)) return json({ ok: true, kept: false });
  const body = parseObj(txt);
  if (!body || !ERR_KINDS.includes(body.k) || typeof body.msg !== 'string') return error('格式不对');
  if (!d1TelemetryAllowed(env, now, 1)) return json({ ok: true, kept: false, shed: true });
  try {
    await errRecord(env, body.k, body, now);
  } catch (e) {
    if (d1QuotaError(e)) { d1ShieldTrip(e, now); return json({ ok: true, kept: false, shed: true }); }
    throw e;
  }
  return json({ ok: true, kept: true });
}

// --- Constants & State ---
const PRESENCE_WINDOW = 90e3, PRESENCE_PER_IP = 16, PRESENCE_ST = ['menu', 'queue', 'match'];
const PRESENCE_EVERY_SEC = 45, PRESENCE_D1_COALESCE_MS = 30e3;

// --- Internal Helpers ---
async function ipTag(ip) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('renying-presence:' + ip));
  return Array.from(new Uint8Array(d).slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// --- Public API & Implementation ---
export class PresenceHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sessions = new Map();
  }
  prune(now) {
    const cut = now - PRESENCE_WINDOW;
    let deleted = 0;
    for (const [sid, rec] of this.sessions) {
      if (rec.seen <= cut) { this.sessions.delete(sid); deleted++; }
    }
    return deleted;
  }
  counts(now) {
    this.prune(now);
    let online = 0, playing = 0, waiting = 0;
    for (const rec of this.sessions.values()) {
      online++;
      if (rec.st === 'match') playing++;
      else if (rec.st === 'queue') waiting++;
    }
    return { online, playing, waiting };
  }
  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    if (url.pathname === '/counts' && request.method === 'GET') {
      const c = this.counts(now);
      return json({ ok: true, ...c, mode: 'do' });
    }
    if (url.pathname === '/prune' && request.method === 'POST') {
      return json({ ok: true, deleted: this.prune(now) });
    }
    if (url.pathname === '/beat' && request.method === 'POST') {
      const body = await readBody(request) || {};
      const sid = String(body.sid || '');
      const tag = String(body.ip || '');
      const ts = Number.isFinite(+body.now) && +body.now > 0 ? +body.now : now;
      if (!/^[a-z0-9]{12,40}$/.test(sid) || !tag) return error('sid 不对');
      this.prune(ts);
      if (body.bye) {
        const prev = this.sessions.get(sid);
        if (prev && prev.ip === tag) this.sessions.delete(sid);
      } else {
        const st = PRESENCE_ST.includes(body.st) ? body.st : 'menu';
        const prev = this.sessions.get(sid);
        if (prev && prev.ip !== tag) return error('sid 不对');
        if (prev) {
          prev.st = st; prev.seen = ts;
        } else {
          let ipCount = 0;
          for (const rec of this.sessions.values()) { if (rec.ip === tag) ipCount++; }
          if (ipCount < PRESENCE_PER_IP) this.sessions.set(sid, { ip: tag, st, seen: ts });
        }
      }
      const c = this.counts(ts);
      return json({
        ok: true,
        online: c.online,
        playing: c.playing,
        waiting: c.waiting,
        humanOnline: c.online,
        humanPlaying: c.playing,
        humanWaiting: c.waiting,
        every: PRESENCE_EVERY_SEC,
        mode: 'do',
      });
    }
    return error('Not found', 404);
  }
}

// --- Internal Helpers ---
async function presenceCounts(env, now) {
  if (env && env.PRESENCE) {
    try {
      const stub = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
      const r = await stub.fetch('https://presence.internal/counts');
      if (r.ok) {
        const d = await r.json();
        if (d && typeof d.online === 'number') return { online: d.online, playing: d.playing || 0, waiting: d.waiting || 0 };
      }
    } catch (e) {}
  }
  const c = await env.DB.prepare("SELECT COUNT(*) AS online, COALESCE(SUM(st = 'match'), 0) AS playing, COALESCE(SUM(st = 'queue'), 0) AS waiting FROM presence WHERE seen > ?").bind(now - PRESENCE_WINDOW).first();
  return { online: (c && c.online) || 0, playing: (c && c.playing) || 0, waiting: (c && c.waiting) || 0 };
}
async function presencePrune(env, now) {
  let deleted = 0;
  if (env && env.PRESENCE) {
    try {
      const stub = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
      const r = await stub.fetch('https://presence.internal/prune', { method: 'POST' });
      if (r.ok) { const d = await r.json(); deleted += (d && d.deleted) || 0; }
    } catch (e) {}
  }
  const r = await env.DB.prepare('DELETE FROM presence WHERE seen < ?').bind(now - PRESENCE_WINDOW).run();
  deleted += (r && r.meta && r.meta.changes) || 0;
  return deleted;
}
async function presence(env, body, ip, now) {
  const sid = String(body.sid || '');
  if (!/^[a-z0-9]{12,40}$/.test(sid)) return error('sid 不对');
  const tag = await ipTag(ip);
  if (env && env.PRESENCE) {
    D1_SHIELD.presenceDoHits++;
    const stub = env.PRESENCE.get(env.PRESENCE.idFromName('global'));
    return await stub.fetch('https://presence.internal/beat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid, ip: tag, st: body.st, bye: !!body.bye, now }),
    });
  }
  if (body.bye) {
    await env.DB.prepare('DELETE FROM presence WHERE sid = ? AND ip = ?').bind(sid, tag).run();
  } else {
    const st = PRESENCE_ST.includes(body.st) ? body.st : 'menu';
    const mine = await env.DB.prepare('SELECT (SELECT ip FROM presence WHERE sid = ?1) AS owner, (SELECT st FROM presence WHERE sid = ?1) AS prevSt, (SELECT seen FROM presence WHERE sid = ?1) AS prevSeen, (SELECT COUNT(*) FROM presence WHERE ip = ?2 AND seen > ?3) AS n').bind(sid, tag, now - PRESENCE_WINDOW).first();
    if (mine && mine.owner && mine.owner !== tag) return error('sid 不对');
    if (mine && mine.owner === tag && mine.prevSt === st && now - (mine.prevSeen || 0) < PRESENCE_D1_COALESCE_MS) {
      D1_SHIELD.presenceD1Coalesced++;
    } else if ((mine && mine.owner) || !mine || mine.n < PRESENCE_PER_IP) {
      await env.DB.prepare('INSERT INTO presence (sid, ip, st, seen) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(sid) DO UPDATE SET st = ?3, seen = ?4').bind(sid, tag, st, now).run();
    }
  }
  const c = await env.DB.prepare("SELECT COUNT(*) AS online, SUM(st = 'match') AS playing, SUM(st = 'queue') AS waiting FROM presence WHERE seen > ?").bind(now - PRESENCE_WINDOW).first();
  const humanOnline = (c && c.online) || 0, humanPlaying = (c && c.playing) || 0, humanWaiting = (c && c.waiting) || 0;
  return json({
    ok: true,
    online: humanOnline,
    playing: humanPlaying,
    waiting: humanWaiting,
    humanOnline,
    humanPlaying,
    humanWaiting,
    every: PRESENCE_EVERY_SEC,
    mode: 'd1'
  });
}

// --- Constants & State ---
const STAT_EVENTS = ['open', 'tut_start', 'tut_done', 'tut_skip', 'disconnect', 'rematch', 'review_yes', 'review_no'];
const STAT_MODES = ['cpu', 'tag3', 'tower', 'chaos', 'mayhem', 'maps', '2v2', 'watch2v2', 'saga', 'stage', 'train', 'raid', 'world', 'boss', 'net', 'netrk', 'pvp', 'replay', 'qfx',
  'cuju', 'koth', 'party', 'bastion', 'melee', 'ctf', 'quad', 'gauntlet', 'tournament'];
const STAT_MAPS = ['cliff', 'ice', 'bamboo', 'thunder', 'pagoda', 'wine'];

// --- Internal Helpers ---
const statKeyOk = k => {
  if (typeof k !== 'string' || k.length > 64) return false;
  if (STAT_EVENTS.includes(k)) return true;
  const p = k.split(':');
  if (p[0] === 'm') return p.length === 2 && STAT_MODES.includes(p[1]);
  if (p[0] === 'out') return p.length === 3 && STAT_MODES.includes(p[1]) && ['w', 'l', 'd'].includes(p[2]);
  if (p[0] === 'dur') return p.length === 3 && STAT_MODES.includes(p[1]) && /^[0-4]$/.test(p[2]);
  if (p[0] === 'quit') return p.length === 2 && STAT_MODES.includes(p[1]);
  if (p[0] === 'queue') return p.length === 2 && (/^[0-4]$/.test(p[1]) || p[1] === 'cancel');
  if (p[0] === 'h') return p.length === 3 && C.HERO_IDS.includes(p[1]) && ['w', 'l', 'd'].includes(p[2]);
  if (p[0] === 'map') return p.length === 3 && STAT_MAPS.includes(p[1]) && ['w', 'l', 'd'].includes(p[2]);
  return false;
};
const statDay = now => Math.floor((now + 8 * 3600e3) / DAY_MS);
async function statVid(raw) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('renying-stats:' + raw));
  return Array.from(new Uint8Array(d).slice(0, 12)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// --- Constants & State ---
const PLAY_DAY_SEEN = new Set();

// --- Internal Helpers ---
async function playStats(env, body, ip, now) {
  const raw = String(body.vid || '');
  if (!/^[a-z0-9]{12,40}$/.test(raw)) return error('编号不对');
  const tag = await ipTag(ip);
  if (!hitMem('st:' + tag, 120, 3600e3, now) || !hitMem('st:*', 20000, 3600e3, now)) return json({ ok: true, kept: false });
  const ev = (Array.isArray(body.ev) ? body.ev : []).slice(0, 30).filter(statKeyOk);
  const day = statDay(now), vid = await statVid(raw);
  const counts = {};
  for (const k of ev) counts[k] = Math.min(10, (counts[k] || 0) + 1);
  const seenKey = day + ':' + vid;
  const alreadySeen = PLAY_DAY_SEEN.has(seenKey);
  const st = [];
  if (!alreadySeen) {
    st.push(env.DB.prepare('INSERT INTO play_visitors (vid, first_day, last_day) VALUES (?1, ?2, ?2) ON CONFLICT(vid) DO UPDATE SET last_day = MAX(last_day, ?2)').bind(vid, day));
    st.push(env.DB.prepare('INSERT OR IGNORE INTO play_days (day, vid) VALUES (?, ?)').bind(day, vid));
  } else {
    D1_SHIELD.playStatsCoalesced++;
  }
  for (const [k, n] of Object.entries(counts)) st.push(env.DB.prepare('INSERT INTO play_counts (day, k, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, k) DO UPDATE SET n = n + ?3').bind(day, k, n));
  if (!st.length) return json({ ok: true, kept: true, coalesced: true });
  if (!d1TelemetryAllowed(env, now, st.length)) return json({ ok: true, kept: false, shed: true });
  try {
    await env.DB.batch(st);
    if (!alreadySeen) {
      if (PLAY_DAY_SEEN.size >= 4096) PLAY_DAY_SEEN.clear();
      PLAY_DAY_SEEN.add(seenKey);
    }
  } catch (e) {
    if (d1QuotaError(e)) { d1ShieldTrip(e, now); return json({ ok: true, kept: false, shed: true }); }
    throw e;
  }
  return json({ ok: true, kept: true });
}
async function playStatsReport(env, now, days) {
  const today = statDay(now), from = today - days + 1;
  const [dau, cohort, counts, total] = await Promise.all([
    env.DB.prepare('SELECT day, COUNT(*) AS n FROM play_days WHERE day >= ? GROUP BY day').bind(from).all(),
    env.DB.prepare(
      'SELECT v.first_day AS day, COUNT(*) AS n, ' +
      'SUM(EXISTS (SELECT 1 FROM play_days p WHERE p.vid = v.vid AND p.day = v.first_day + 1)) AS r1, ' +
      'SUM(EXISTS (SELECT 1 FROM play_days p WHERE p.vid = v.vid AND p.day = v.first_day + 7)) AS r7 ' +
      'FROM play_visitors v WHERE v.first_day >= ? GROUP BY v.first_day').bind(from).all(),
    env.DB.prepare('SELECT day, k, n FROM play_counts WHERE day >= ?').bind(from).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM play_visitors').first(),
  ]);
  const rows = {};
  const row = d => rows[d] || (rows[d] = { day: d, date: new Date(d * DAY_MS).toISOString().slice(0, 10), players: 0, fresh: 0, back1: null, back7: null, ev: {} });
  for (let d = from; d <= today; d++) row(d);
  for (const r of dau.results || []) row(r.day).players = r.n;
  for (const r of cohort.results || []) {
    const o = row(r.day); o.fresh = r.n;
    o.back1 = r.day + 1 <= today ? (r.r1 || 0) : null;
    o.back7 = r.day + 7 <= today ? (r.r7 || 0) : null;
  }
  for (const r of counts.results || []) row(r.day).ev[r.k] = r.n;
  return { ok: true, days, today: row(today).date, visitors: (total && total.n) || 0, rows: Object.values(rows).sort((a, b) => b.day - a.day), modes: STAT_MODES };
}

// --- Constants & State ---
const AI_TRAIN_MODES = ['cpu', 'net', '2v2', 'pvp', 'maps', 'tag3', 'chaos', 'mayhem', 'tower', 'saga', 'raid', 'stage', 'boss', 'world', 'qfx'];

// --- Internal Helpers ---
function cleanAiRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 480) return null;
  const clean = [];
  for (const row of rows) {
    if (!isPlain(row) || !C.HERO_IDS.includes(row.hero) || !Array.isArray(row.s) || row.s.length !== 19 || !row.s.every(v => Number.isFinite(v) && v >= -1 && v <= 1.2)) return null;
    const a = intIn(row.a, 0, 8191), reward = +row.r, done = intIn(row.done, 0, 1);
    if (a === null || done === null || !Number.isFinite(reward) || reward < -30 || reward > 30) return null;
    clean.push({ hero: row.hero, s: row.s.map(v => Math.round(v * 10000) / 10000), a, r: Math.round(reward * 1000) / 1000, done });
  }
  if (clean[clean.length - 1].done !== 1) return null;
  return clean;
}
async function aiTrainingIngest(env, body, ip, now) {
  const id = String(body.id || ''), mode = String(body.mode || '');
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(id)) return error('对局编号不对');
  if (!AI_TRAIN_MODES.includes(mode) || ![-1, 0, 1].includes(body.result)) return error('对局信息不完整');
  const rows = cleanAiRows(body.rows);
  if (!rows) return error('训练样本格式不对');
  const tag = await ipTag(ip);
  if (!hitMem('ait:' + tag, 120, DAY_MS, now) || !hitMem('ait:*', 20000, DAY_MS, now)) return json({ ok: true, kept: false, limited: true });
  if (!d1TelemetryAllowed(env, now, 1)) return json({ ok: true, kept: false, shed: true });
  try {
    const res = await env.DB.prepare('INSERT OR IGNORE INTO ai_training_matches (id, mode, result, rows_json, received_at) VALUES (?, ?, ?, ?, ?)').bind(id, mode, body.result, JSON.stringify(rows), now).run();
    return json({ ok: true, kept: !!(res && res.meta && res.meta.changes), duplicate: !(res && res.meta && res.meta.changes) });
  } catch (e) {
    if (d1QuotaError(e)) { d1ShieldTrip(e, now); return json({ ok: true, kept: false, shed: true }); }
    throw e;
  }
}
async function aiTrainingExport(env, after, limit) {
  const rows = (await env.DB.prepare('SELECT rowid AS seq, mode, result, rows_json, received_at FROM ai_training_matches WHERE rowid > ? ORDER BY rowid LIMIT ?').bind(after, limit).all()).results || [];
  const data = [];
  for (const row of rows) {
    let samples = [];
    try { samples = JSON.parse(row.rows_json); } catch (e) {}
    for (const s of samples) data.push({ ...s, mode: row.mode, result: row.result, receivedDay: Math.floor(row.received_at / DAY_MS) });
  }
  return { ok: true, count: rows.length, next: rows.length ? rows[rows.length - 1].seq : after, samples: data };
}

/** @module cloudflare/worker/60-world-services.js — 60 World Services module. */

// --- Constants & State ---
const GB_TRY_MAX = 9000, GB_DPS = 110, GB_LIFE = 3 * DAY_MS, GB_TICKET = 3600e3, GB_HP0 = 30000;
const GB_AFFIX = ['bx_enrage', 'bx_thunder', 'bx_regen', 'bx_thorns', 'bx_armor', 'bx_frost', 'bx_venom', 'bx_haste'];

// --- Internal Helpers ---
const gbLatest = env => env.DB.prepare('SELECT * FROM gboss ORDER BY gen DESC LIMIT 1').first();
function gbNext(prev, now) {
  const gen = prev ? prev.gen + 1 : 1;
  const heroes = C.HERO_IDS.filter(h => !prev || h !== prev.hero);
  const hero = heroes[Math.floor(rnd() * heroes.length)];
  const bag = GB_AFFIX.slice(), affix = [];
  for (let n = Math.min(4, 2 + Math.floor((gen - 1) / 4)); n > 0; n--) affix.push(bag.splice(Math.floor(rnd() * bag.length), 1)[0]);
  const hp = !prev ? GB_HP0 : prev.killer ? Math.min(300000, Math.round(prev.max_hp * 1.2)) : Math.max(15000, Math.round(prev.max_hp * 0.8));
  return env => env.DB.prepare('INSERT OR IGNORE INTO gboss (gen, hero, affix, max_hp, hp, started, until) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(gen, hero, affix.join(','), hp, hp, now, now + GB_LIFE);
}
async function gbSettle(env, b, now) {
  const rows = (await env.DB.prepare('SELECT uid, dmg FROM gboss_hit WHERE gen = ? AND dmg > 0 ORDER BY dmg DESC').bind(b.gen).all()).results || [];
  const kill = !!b.killer, stmts = [];
  rows.forEach((r, i) => {
    const share = Math.min(1, r.dmg / b.max_hp);
    let ink = kill ? 120 + Math.min(880, Math.round(3000 * share)) : 60 + Math.min(440, Math.round(1500 * share));
    const killer = kill && r.uid === b.killer;
    if (killer) ink += 300;
    const items = kill && (i < 3 || killer) ? { cases: { [C.CASES[Math.floor(rnd() * C.CASES.length)]]: 1 } } : {};
    const note = kill ? `天魔讨伐 · 第 ${b.gen} 代被斩杀${killer ? ' · 斩杀一击' : i < 3 ? ` · 伤害第 ${i + 1}` : ''}` : `天魔讨伐 · 第 ${b.gen} 代遁走 · 参战奖励`;
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO gift (id, uid, ink, items_json, note, by, at, until, born) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(`gb${b.gen}_${r.uid}`, r.uid, ink, JSON.stringify(items), note, 'gboss', now, now + 30 * DAY_MS, now));
  });
  stmts.push(gbNext(b, now)(env));
  stmts.push(env.DB.prepare('UPDATE gboss SET paid = 1 WHERE gen = ?').bind(b.gen));
  stmts.push(logStmt(env, '*', now, 'gboss_end', 1, null, null, JSON.stringify({ gen: b.gen, killer: b.killer || null, players: rows.length })));
  await env.DB.batch(stmts);
}
async function gbNow(env, now) {
  let b = await gbLatest(env);
  if (!b) { await gbNext(null, now)(env).run(); b = await gbLatest(env); }
  if (!b.ended && b.until <= now) {
    await env.DB.prepare('UPDATE gboss SET ended = ? WHERE gen = ? AND ended = 0').bind(now, b.gen).run();
    b = await gbLatest(env);
  }
  if (b.ended && !b.paid) { await gbSettle(env, b, now); b = await gbLatest(env); }
  return b;
}
async function gbState(env, b, uid, now) {
  const [top, cnt, me, kills, last, feed, live] = await Promise.all([
    env.DB.prepare('SELECT u.username AS name, h.dmg, h.runs FROM gboss_hit h LEFT JOIN users u ON u.id = h.uid WHERE h.gen = ? ORDER BY h.dmg DESC LIMIT 8').bind(b.gen).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM gboss_hit WHERE gen = ?').bind(b.gen).first(),
    uid ? env.DB.prepare('SELECT dmg, runs FROM gboss_hit WHERE gen = ? AND uid = ?').bind(b.gen, uid).first() : null,
    env.DB.prepare('SELECT COUNT(*) AS n FROM gboss WHERE killer IS NOT NULL').first(),
    env.DB.prepare('SELECT g.gen, g.hero, g.max_hp, g.ended, u.username AS killer, g.killer IS NOT NULL AS killed FROM gboss g LEFT JOIN users u ON u.id = g.killer WHERE g.gen = ?').bind(b.gen - 1).first(),
    env.DB.prepare('SELECT u.username AS name, t.dmg, t.done AS at, t.killed FROM gboss_try t LEFT JOIN users u ON u.id = t.uid WHERE t.gen = ? AND t.done > 0 AND t.dmg > 0 ORDER BY t.done DESC LIMIT 6').bind(b.gen).all(),
    env.DB.prepare('SELECT COUNT(DISTINCT uid) AS n FROM gboss_try WHERE done = 0 AND started > ?').bind(now - 150e3).first(),
  ]);
  const name = x => x || '已注销的侠客';
  return {
    ok: true, now,
    boss: { gen: b.gen, hero: b.hero, affix: b.affix.split(',').filter(Boolean), maxHp: b.max_hp, hp: b.hp, started: b.started, until: b.until, ended: b.ended },
    kills: (kills && kills.n) || 0,
    players: (cnt && cnt.n) || 0,
    fighting: (live && live.n) || 0,
    top: ((top && top.results) || []).map(r => ({ name: name(r.name), dmg: r.dmg, runs: r.runs })),
    feed: ((feed && feed.results) || []).map(r => ({ name: name(r.name), dmg: r.dmg, at: r.at, killed: !!r.killed })),
    me: uid ? { dmg: (me && me.dmg) || 0, runs: (me && me.runs) || 0 } : null,
    last: last ? { gen: last.gen, hero: last.hero, maxHp: last.max_hp, ended: last.ended, killed: !!last.killed, killer: last.killed ? name(last.killer) : null } : null,
    rules: { fight: 90, tryMax: GB_TRY_MAX, life: GB_LIFE },
  };
}
async function gbStart(env, auth, now) {
  const uid = auth.user.id;
  const ban = await banOf(env, uid, now);
  if (ban) return banned(ban);
  if (!(await hit(env, 'gbs:' + uid, 1, 15e3, now))) return error('刚出战过，稍等几秒再来', 429);
  if (!(await hit(env, 'gbd:' + uid, 40, DAY_MS, now))) return error('今天已经讨伐很多次了，明天再来', 429);
  const b = await gbNow(env, now);
  const id = randHex(10);
  await env.DB.prepare('INSERT INTO gboss_try (id, uid, gen, started) VALUES (?, ?, ?, ?)').bind(id, uid, b.gen, now).run();
  return json({ ...(await gbState(env, b, uid, now)), ticket: id });
}
async function gbHit(env, auth, body, now) {
  const uid = auth.user.id, id = String(body.id || '');
  if (!/^[0-9a-f]{20}$/.test(id)) return error('出战记录不对');
  if (!(await hit(env, 'gbh:' + uid, 30, 60e3, now))) return error('交得太快了，稍等再试', 429);
  const t = await env.DB.prepare('SELECT * FROM gboss_try WHERE id = ? AND uid = ?').bind(id, uid).first();
  if (!t) return error('找不到这次出战', 404);
  const done = async (extra) => {
    const t2 = await env.DB.prepare('SELECT dmg, killed, gen FROM gboss_try WHERE id = ?').bind(id).first();
    const b = await gbNow(env, now);
    return json({ ...(await gbState(env, b, uid, now)), credited: t2.dmg, killed: !!t2.killed, tryGen: t2.gen, ...extra });
  };
  if (t.done) return await done({ dup: true });
  const asked = Math.max(0, Math.floor(+body.dmg || 0));
  const late = now - t.started > GB_TICKET;
  const cap = late ? 0 : Math.max(0, Math.min(GB_TRY_MAX, Math.floor((now - t.started - 3000) / 1000 * GB_DPS)));
  const dmg = Math.min(asked, cap);
  const tx = randHex(8);
  const stmts = [env.DB.prepare('UPDATE gboss_try SET done = ?, tx = ? WHERE id = ? AND uid = ? AND done = 0').bind(now, tx, id, uid)];
  if (dmg > 0) {
    stmts.push(env.DB.prepare(`UPDATE gboss SET last = MIN(hp, ?1), last_tx = ?2, killer = CASE WHEN hp <= ?1 THEN ?3 ELSE killer END,
        ended = CASE WHEN hp <= ?1 THEN ?4 ELSE 0 END, hp = MAX(0, hp - ?1)
        WHERE gen = ?5 AND hp > 0 AND ended = 0 AND until > ?4 AND EXISTS (SELECT 1 FROM gboss_try WHERE id = ?6 AND tx = ?2)`).bind(dmg, tx, uid, now, t.gen, id));
    stmts.push(env.DB.prepare(`INSERT INTO gboss_hit (gen, uid, dmg, runs, last) SELECT ?1, ?2, last, 1, ?3 FROM gboss WHERE gen = ?1 AND last_tx = ?4
        ON CONFLICT(gen, uid) DO UPDATE SET dmg = gboss_hit.dmg + excluded.dmg, runs = gboss_hit.runs + 1, last = excluded.last`).bind(t.gen, uid, now, tx));
    stmts.push(env.DB.prepare(`UPDATE gboss_try SET dmg = COALESCE((SELECT last FROM gboss WHERE gen = ?1 AND last_tx = ?2), 0),
        killed = COALESCE((SELECT hp = 0 FROM gboss WHERE gen = ?1 AND last_tx = ?2), 0) WHERE id = ?3 AND tx = ?2`).bind(t.gen, tx, id));
  }
  await env.DB.batch(stmts);
  if (asked > cap) await logRow(env, uid, now, 'gboss_cap', 1, null, null, JSON.stringify({ id, asked, cap, gen: t.gen }));
  return await done({ capped: asked > cap, late });
}

// --- Constants & State ---
const LB_N = 100, RK_PLACE = 3, RK_MIN = 1000, RK_MAX = 25000, LB_WIN_FAKE = 1000, LB_WIN_CLEAN = 30;
const LB_SEASONS = ['S2', 'S1'];
const LB_CACHE_BY_DB = new WeakMap(), LB_CACHE_TTL_MS = 60e3, LB_CACHE_MAX = 32;
const TOUR_CACHE_BY_DB = new WeakMap(), TOUR_CACHE_TTL_MS = 60e3, TOUR_TTL_MS = 14 * 86400e3;

// --- Internal Helpers ---
function lbCacheFor(env) {
  const db = env && env.DB;
  if (!db || typeof db !== 'object') return new Map();
  let m = LB_CACHE_BY_DB.get(db);
  if (!m) { m = new Map(); LB_CACHE_BY_DB.set(db, m); }
  return m;
}
function lbCacheClear(env) {
  const db = env && env.DB;
  if (db && typeof db === 'object') { const m = LB_CACHE_BY_DB.get(db); if (m) m.clear(); }
}
function tourCacheFor(env) {
  const db = env && env.DB;
  if (!db || typeof db !== 'object') return { list: null, at: 0 };
  let c = TOUR_CACHE_BY_DB.get(db);
  if (!c) { c = { list: null, at: 0 }; TOUR_CACHE_BY_DB.set(db, c); }
  return c;
}
function lbCacheSet(cache, key, val, now) {
  if (cache.size >= LB_CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, { val, at: now });
}
function lbMaterialize(payload, me) {
  return {
    ...payload,
    resultSource: payload.kind === 'gboss' ? 'server-recorded' : 'client-reported',
    list: (payload.list || []).map(({ _uid, ...rest }) => ({ ...rest, me: !!me && _uid === me })),
  };
}
async function leaderboard(env, kind, season, me, now) {
  const safeKind = ['rank', 'wins', 'tag3', 'duo', 'gboss'].includes(kind) ? kind : 'rank';
  const safeSeason = /^S\d{1,3}$/.test(season) ? season : LB_SEASONS[0];
  const cache = lbCacheFor(env);
  const cacheKey = `${safeKind}:${safeKind === 'rank' ? safeSeason : 'all'}`;
  const hitEntry = cache.get(cacheKey);
  if (hitEntry && now - hitEntry.at < LB_CACHE_TTL_MS) {
    D1_SHIELD.v120CacheHits++;
    return lbMaterialize({ ...hitEntry.val, cached: true }, me);
  }
  if (now < D1_SHIELD.circuitOpenUntil) {
    if (hitEntry) { D1_SHIELD.v120CacheHits++; return lbMaterialize({ ...hitEntry.val, cached: true, stale: true }, me); }
    return lbMaterialize({ ok: true, kind: safeKind, season: safeSeason, seasons: LB_SEASONS, list: [], shed: true }, me);
  }
  D1_SHIELD.v120CacheMisses++;
  const notBanned = "deleted_at = 0 AND COALESCE(password_algo, '') != 'ai-bot-locked' AND id NOT IN (SELECT uid FROM sanctions WHERE perm = 1 OR ban_until > ?1)";
  const n = v => Math.max(0, Math.min(1e6, Math.floor(+v || 0)));
  let payload;
  if (safeKind === 'rank') {
    const histPath = `$.rkHist.${safeSeason}.pts`;
    const rows = (await env.DB.prepare(
      `WITH scores AS (SELECT id, username, updated_at,
         CASE
           WHEN json_extract(profile_json, '$.rk.season') = ?2 AND json_extract(profile_json, '$.rk.placed') >= ?3
             THEN CASE WHEN COALESCE(json_extract(profile_json, '$.rk.pts'), 0) > 0 THEN json_extract(profile_json, '$.rk.pts') ELSE json_extract(profile_json, '$.rk.est') END
           WHEN COALESCE(json_extract(profile_json, '${histPath}'), 0) > 0
             THEN json_extract(profile_json, '${histPath}')
           WHEN json_extract(profile_json, '$.rk.last.season') = ?2 AND COALESCE(json_extract(profile_json, '$.rk.last.pts'), 0) > 0
             THEN json_extract(profile_json, '$.rk.last.pts')
           ELSE NULL
         END AS raw_pts
       FROM users WHERE ${notBanned}
       AND (
         (json_extract(profile_json, '$.rk.season') = ?2 AND json_extract(profile_json, '$.rk.placed') >= ?3)
         OR COALESCE(json_extract(profile_json, '${histPath}'), 0) > 0
         OR (json_extract(profile_json, '$.rk.last.season') = ?2 AND COALESCE(json_extract(profile_json, '$.rk.last.pts'), 0) > 0)
       ))
       SELECT id, username, MAX(?5, MIN(?6, ROUND(COALESCE(CAST(raw_pts AS REAL), 0)))) AS pts
       FROM scores ORDER BY pts DESC, updated_at, id LIMIT ?4`).bind(now, safeSeason, RK_PLACE, LB_N, RK_MIN, RK_MAX).all()).results || [];
    payload = { ok: true, kind: safeKind, season: safeSeason, seasons: LB_SEASONS, cachedAt: now, list: rows.map(r => ({ _uid: r.id, name: r.username, pts: r.pts })) };
  } else if (safeKind === 'tag3' || safeKind === 'duo') {
    const wPath = `$.modeStats.${safeKind}.w`, lPath = `$.modeStats.${safeKind}.l`;
    const rows = (await env.DB.prepare(
      `SELECT id, username, COALESCE(json_extract(profile_json, '${wPath}'), 0) AS w, COALESCE(json_extract(profile_json, '${lPath}'), 0) AS l
       FROM users WHERE ${notBanned}
       AND COALESCE(json_extract(profile_json, '${wPath}'), 0) > 0 AND COALESCE(json_extract(profile_json, '${wPath}'), 0) < ?3
       ORDER BY w DESC, l, updated_at LIMIT ?2`).bind(now, LB_N, LB_WIN_FAKE).all()).results || [];
    payload = { ok: true, kind: safeKind, seasons: LB_SEASONS, cachedAt: now, list: rows.map(r => ({ _uid: r.id, name: r.username, wins: n(r.w), losses: n(r.l) })) };
  } else if (safeKind === 'gboss') {
    const rows = (await env.DB.prepare(
      `SELECT d.uid AS id, u.username AS username, SUM(d.dmg) AS dmg, SUM(d.runs) AS runs
       FROM gboss_hit d JOIN users u ON u.id = d.uid
       WHERE u.deleted_at = 0 AND COALESCE(u.password_algo, '') != 'ai-bot-locked'
       AND u.id NOT IN (SELECT uid FROM sanctions WHERE perm = 1 OR ban_until > ?1)
       GROUP BY d.uid, u.username
       ORDER BY dmg DESC, runs ASC LIMIT ?2`).bind(now, LB_N).all()).results || [];
    payload = { ok: true, kind: safeKind, seasons: LB_SEASONS, cachedAt: now, list: rows.map(r => ({ _uid: r.id, name: r.username, dmg: Math.max(0, Math.round(+r.dmg || 0)), runs: n(r.runs) })) };
  } else {
    const [rows, cnt] = await Promise.all([
      env.DB.prepare(
        `SELECT id, username, json_extract(profile_json, '$.netWins') AS w, json_extract(profile_json, '$.netLosses') AS l FROM users WHERE ${notBanned}
         AND json_extract(profile_json, '$.netWins') > 0 AND json_extract(profile_json, '$.netWins') < ?3
         AND NOT (COALESCE(json_extract(profile_json, '$.netLosses'), 0) = 0 AND json_extract(profile_json, '$.netWins') > ?4)
         ORDER BY w DESC, l, updated_at LIMIT ?2`).bind(now, LB_N, LB_WIN_FAKE, LB_WIN_CLEAN).all(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE deleted_at = 0 AND COALESCE(password_algo, '') != 'ai-bot-locked'").first(),
    ]);
    payload = { ok: true, kind: safeKind, seasons: LB_SEASONS, cachedAt: now, players: (cnt && cnt.n) || 0, list: (rows.results || []).map(r => ({ _uid: r.id, name: r.username, wins: n(r.w), losses: n(r.l) })) };
  }
  lbCacheSet(cache, cacheKey, payload, now);
  return lbMaterialize({ ...payload, cached: false }, me);
}

async function listPublicTournaments(env, now) {
  const tCache = tourCacheFor(env);
  if (tCache.list && now - tCache.at < TOUR_CACHE_TTL_MS) {
    D1_SHIELD.v120CacheHits++;
    return { ok: true, cached: true, cachedAt: tCache.at, list: tCache.list };
  }
  if (now < D1_SHIELD.circuitOpenUntil) {
    if (tCache.list) { D1_SHIELD.v120CacheHits++; return { ok: true, cached: true, stale: true, cachedAt: tCache.at, list: tCache.list }; }
    return { ok: true, cached: false, shed: true, list: [] };
  }
  D1_SHIELD.v120CacheMisses++;
  const rows = (await env.DB.prepare(
    `SELECT id, host_name, title, size, status, code, updated_at, created_at
     FROM public_tournaments WHERE updated_at > ?1 ORDER BY updated_at DESC LIMIT 24`).bind(now - TOUR_TTL_MS).all()).results || [];
  const list = rows.map(r => ({
    id: r.id, hostName: r.host_name, title: r.title, size: r.size | 0,
    status: r.status, code: r.code, updatedAt: +r.updated_at || 0, createdAt: +r.created_at || 0,
  }));
  tCache.list = list;
  tCache.at = now;
  return { ok: true, cached: false, cachedAt: now, list };
}
async function publishPublicTournament(env, auth, body, now) {
  if (now < D1_SHIELD.circuitOpenUntil) return error('服务繁忙，请稍后再发布赛程', 503);
  if (!hitMem('tourp:' + auth.user.id, 12, 3600e3, now)) return error('发布太频繁了，请稍后再试', 429);
  const code = String((body && body.code) || '').trim();
  if (!/^RYTR1:[A-Za-z0-9_-]{8,}$/.test(code) || code.length > 8192) return error('赛果分享码格式不正确或超出长度限制');
  const size = +((body && body.size) || 0);
  if (![4, 8, 16].includes(size)) return error('赛制人数仅支持 4、8 或 16 强');
  const title = String((body && body.title) || `${auth.user.username}的武林大会`).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 48) || '武林大会';
  const status = body && body.status === 'completed' ? 'completed' : 'active';
  const rawId = String((body && body.id) || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  const id = rawId || ('t_' + randHex(8));
  try {
    await env.DB.prepare(
      `INSERT INTO public_tournaments (id, host_uid, host_name, title, size, status, code, updated_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
       ON CONFLICT(id) DO UPDATE SET title = excluded.title, size = excluded.size, status = excluded.status, code = excluded.code, updated_at = excluded.updated_at
       WHERE public_tournaments.host_uid = excluded.host_uid`)
      .bind(id, auth.user.id, auth.user.username, title, size, status, code, now).run();
    const tCache = tourCacheFor(env);
    tCache.list = null;
    tCache.at = 0;
  } catch (err) {
    if (d1QuotaError(err)) { d1ShieldTrip(err, now); return error('服务繁忙，请稍后再试', 503); }
    throw err;
  }
  return json({ ok: true, id, title, size, status, updatedAt: now });
}

async function sagaFoot(env, hero) {
  const [rows, recent] = await Promise.all([
    env.DB.prepare('SELECT node, pick, COUNT(*) AS n FROM saga_mark WHERE hero = ? GROUP BY node, pick').bind(hero).all(),
    env.DB.prepare("SELECT u.username AS name, m.pick, m.at FROM saga_mark m JOIN users u ON u.id = m.uid WHERE m.hero = ? AND m.node = 'end' ORDER BY m.at DESC LIMIT 5").bind(hero).all(),
  ]);
  const nodes = {};
  for (const r of (rows && rows.results) || []) {
    const x = nodes[r.node] || (nodes[r.node] = { n: 0, picks: {} });
    x.n += r.n; x.picks[r.pick] = r.n;
  }
  return { ok: true, hero, nodes, recent: ((recent && recent.results) || []).map(r => ({ name: r.name, pick: r.pick, at: r.at })) };
}
async function sagaMarkPost(env, auth, body, now) {
  const hero = String(body.hero || ''), node = String(body.node || ''), pick = String(body.pick || '');
  if (!C.HERO_IDS.includes(hero) || !/^(n[1-9]|c[1-9]|end)$/.test(node) || !/^[a-z0-9_]{1,16}$/.test(pick)) return error('记录格式不对');
  if (!(await hit(env, 'saga:' + auth.user.id, 120, 3600e3, now))) return error('记得太频繁了', 429);
  await env.DB.prepare('INSERT INTO saga_mark (hero, node, uid, pick, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(hero, node, uid) DO UPDATE SET pick = ?4, at = ?5')
    .bind(hero, node, auth.user.id, pick, now).run();
  return json({ ok: true });
}

// --- Constants & State ---
const CQ_COLS = 'node, got, need, g, v';

// --- Internal Helpers ---
const cqAmt = base => `CASE g ${CQ_KEYS.map((k, i) => `WHEN '${k}' THEN ?${base + i}`).join(' ')} ELSE 0 END`;
async function chronRead(env) {
  await ensureSchema(env);
  return await env.DB.prepare(`SELECT ${CQ_COLS} FROM chron WHERE id = 1`).first();
}
async function chronReport(env, line, out, now) {
  await ensureSchema(env);
  const DB = env.DB, nonce = randHex(8), num = n => Math.max(0, Math.min(1e6, Math.floor(+n) || 0));
  const mine = 'EXISTS (SELECT 1 FROM chron_rep WHERE rid = ?1 AND nonce = ?2)', amt = cqAmt(3);
  const st = [DB.prepare('INSERT OR IGNORE INTO chron_rep (rid, nonce, at) VALUES (?, ?, ?)').bind(String(out.rid).slice(0, 64), nonce, now)];
  for (const [uid, v] of Object.entries(out.by || {}).slice(0, CQ_T.MAX_UID)) {
    st.push(DB.prepare(`INSERT INTO chron_part (node, uid, amt) SELECT node, ?11, ${amt} FROM chron WHERE id = 1 AND node < ?12 AND ${amt} > 0 AND ${mine} ON CONFLICT(node, uid) DO UPDATE SET amt = amt + excluded.amt`)
      .bind(String(out.rid).slice(0, 64), nonce, ...CQ_KEYS.map((_, i) => num(v[i])), String(uid), CQ.N));
  }
  st.push(DB.prepare(`UPDATE chron SET got = MIN(need, got + ${amt}), at = ?11 WHERE id = 1 AND node < ?12 AND ${mine}`)
    .bind(String(out.rid).slice(0, 64), nonce, ...CQ_KEYS.map((_, i) => num(out.v[i])), now, CQ.N));
  st.push(DB.prepare(`SELECT ${CQ_COLS} FROM chron WHERE id = 1`));
  const res = await DB.batch(st);
  return chronAdvance(env, (res[res.length - 1].results || [])[0], line, now);
}
async function chronAdvance(env, s, line, now) {
  const DB = env.DB;
  for (let k = 0; k < 3 && s && s.node < CQ.N && s.got >= s.need; k++) {
    const cur = cqNode(s.node), nx = cqNode(s.node + 1);
    const res = await DB.batch([
      DB.prepare('UPDATE chron SET node = node + 1, got = 0, need = ?, g = ?, v = v + 1, at = ? WHERE id = 1 AND node = ? AND got >= need').bind(nx ? nx.need : 1, nx ? nx.key : 'done', now, s.node),
      DB.prepare('INSERT OR IGNORE INTO chron_done (node, at, line, ink, mj) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT node FROM chron WHERE id = 1) > ?1').bind(s.node, now, line | 0, cur.ink, cur.mj ? cqMj(cur.i) : ''),
      DB.prepare(`SELECT ${CQ_COLS} FROM chron WHERE id = 1`),
    ]);
    s = (res[2].results || [])[0];
  }
  return s;
}
async function chronMine(env, uid) {
  const [mj, todo] = await env.DB.batch([
    env.DB.prepare("SELECT d.mj AS mj FROM chron_claim c JOIN chron_done d ON d.node = c.node WHERE c.uid = ? AND d.mj != '' ORDER BY c.node DESC LIMIT 300").bind(uid),
    env.DB.prepare('SELECT COUNT(*) AS n FROM chron_part p JOIN chron_done d ON d.node = p.node WHERE p.uid = ?1 AND p.amt > 0 AND NOT EXISTS (SELECT 1 FROM chron_claim c WHERE c.node = p.node AND c.uid = ?1)').bind(uid),
  ]);
  return { mj: [...new Set((mj.results || []).map(r => r.mj).filter(id => RG.PERKS.includes(id)))], todo: ((todo.results || [])[0] || {}).n || 0 };
}
async function chronGet(env, uid) {
  const s = await chronRead(env);
  const done = (await env.DB.prepare('SELECT node, at, line FROM chron_done ORDER BY node DESC LIMIT 5').all()).results || [];
  return { ok: true, n: CQ.N, s: s || null, done, mine: uid ? await chronMine(env, uid) : null };
}
async function chronClaim(env, auth, now) {
  const uid = auth.user.id, DB = env.DB;
  const ban = await banOf(env, uid, now);
  if (ban) return banned(ban);
  if (!(await hit(env, 'cqc:' + uid, 20, 60e3, now))) return error('领得太快了，歇一会儿再试', 429);
  await ensureSchema(env);
  const cn = randHex(8);
  const res = await DB.batch([
    DB.prepare('INSERT OR IGNORE INTO chron_claim (node, uid, cn, at) SELECT d.node, ?1, ?2, ?3 FROM chron_done d JOIN chron_part p ON p.node = d.node AND p.uid = ?1 WHERE p.amt > 0 AND NOT EXISTS (SELECT 1 FROM chron_claim c WHERE c.node = d.node AND c.uid = ?1) ORDER BY d.node LIMIT 500').bind(uid, cn, now),
    DB.prepare("INSERT OR IGNORE INTO gift (id, uid, ink, items_json, note, by, at, until, born) SELECT 'cq' || ?2 || '_' || ?1, ?1, SUM(d.ink), '{}', ?4, 'chron', ?3, ?5, ?3 + 1 FROM chron_claim c JOIN chron_done d ON d.node = c.node WHERE c.uid = ?1 AND c.cn = ?2 GROUP BY c.uid HAVING COUNT(*) > 0 AND SUM(d.ink) > 0")
      .bind(uid, cn, now, '全服肉鸽 · 江湖长卷奖励', now + 30 * DAY_MS),
    DB.prepare('SELECT c.node AS node, d.ink AS ink, d.mj AS mj FROM chron_claim c JOIN chron_done d ON d.node = c.node WHERE c.uid = ? AND c.cn = ? ORDER BY c.node').bind(uid, cn),
  ]);
  const rows = res[2].results || [], ink = rows.reduce((a, r) => a + (+r.ink || 0), 0), mj = rows.map(r => r.mj).filter(Boolean);
  if (rows.length) await logRow(env, uid, now, 'chron_claim', 1, null, null, JSON.stringify({ n: rows.length, from: rows[0].node, to: rows[rows.length - 1].node, ink, mj }));
  return json({ ok: true, got: rows.length, ink, mj, mine: await chronMine(env, uid) });
}

// --- Constants & State ---
const WL = {
  CAP: 40, W: 24000, WALL: 60, TICK: 100, AOI: 2000, NEAR: 24, AGGRO: 700, IDLE: 15e3,
  HIT_MAX: 160, HIT_RANGE: 420, DPS: 320, BURST: 900,   // 单次伤害上限、离妖物多远还算打得到、每秒伤害上限和攒着的上限
  BOSS_EVERY: 40, BOSS_LIFE: 360,                         // 全线每斩 40 只妖物，魔窟里出一次妖王；6 分钟没打死就遁走
  ZONES: [
    { a: 60, b: 2000, hp: 1, dk: 1, keys: ['blade', 'archer', 'owl'] },                          // 竹林
    { a: 2000, b: 4000, hp: 1.5, dk: 1.25, keys: ['blade', 'archer', 'owl', 'binder'] },         // 古道
    { a: 4000, b: 6000, hp: 2.2, dk: 1.5, keys: ['blade', 'archer', 'binder', 'caster'] },       // 山寨
    { a: 6000, b: 8000, hp: 3, dk: 1.8, keys: ['blade', 'archer', 'owl', 'binder', 'caster'] },  // 魔窟
    { a: 8000, b: 12000, hp: 3.5, dk: 2.0, keys: ['blade', 'archer', 'owl', 'binder', 'caster'] }, // 荒村
    { a: 12000, b: 16000, hp: 4.2, dk: 2.3, keys: ['blade', 'binder', 'caster'] },                // 寒渊
    { a: 16000, b: 20000, hp: 5.0, dk: 2.6, keys: ['archer', 'owl', 'caster'] },                 // 绝峰
    { a: 20000, b: 23940, hp: 6.0, dk: 3.0, keys: ['blade', 'archer', 'owl', 'binder', 'caster'] }, // 祭坛
  ],
  MON: { blade: { hp: 40, spd: 150, keep: 70 }, archer: { hp: 30, spd: 120, keep: 380 }, binder: { hp: 34, spd: 90, keep: 260 }, caster: { hp: 32, spd: 100, keep: 320 }, owl: { hp: 24, spd: 220, keep: 0 } },
};
const RG = {
  JIE: 5, VOTE_T: 15, PERK_MAX: 24, TOTAL_STORIES: 1080,
  NEED0: 20, NEED_PER: 5, NEED_MAX: 150, CYC_HP: 0.15, CYC_HP_MAX: 3,   // 每劫要斩几只：20 + 每人 5 只；每过一轮妖物血量 +15%
  BOSS_MIN: 3, BOSS_HP: 1500, BOSS_T: 180,                              // 几个真人打 Boss、Boss 每人份的血、限时（秒）
  TRIO_T: 420,                                                          // 真人不够时改打 3 位天道 AI 的车轮战，限时（秒）
  KEY_DPS: 90, KEY_HIT_MAX: 600,                                        // 关键战伤害封顶：开战秒数 × 每秒上限，一次最多交多少
  ZOD_PER_DAY: 1, MIN_AGE_H: 24, MIN_JIE: 3, MIN_SHARE: 0.25, INK: 200, // 星座皮肤：每号每天几件、注册满几小时、这一轮至少在场几劫、伤害至少平均份额的几成、附带墨锭
  PERKS: ['ink_resonance', 'storm_wrath', 'air_burst', 'ink_blade', 'first_blood', 'executioner', 'giant_slayer', 'crescendo', 'heavy_hand', 'needle_rain', 'counter_master', 'backstab', 'sniper', 'brawler', 'momentum', 'crit_eye', 'lethal_rhythm', 'sunder', 'double_strike', 'shockwave', 'ult_amp', 'piercing_wind', 'golden_bell', 'parry_refresh', 'iron_skin', 'thorns', 'last_stand', 'guard_wall', 'retaliation', 'second_wind', 'evasion', 'stone_stance', 'aegis', 'counter_guard', 'jg_window', 'meditation', 'bulwark', 'proj_ward', 'ult_resist', 'after_armor', 'lifeline', 'recoil_guard', 'thunder_dash', 'sky_master', 'swift_feet', 'phantom_step', 'jump_guard', 'dash_strike', 'aerial_ace', 'feather_fall', 'jg_blink', 'wind_runner', 'dash_cd', 'slipstream', 'air_reset', 'ground_slam', 'escape_meter', 'sidestep', 'light_cdr', 'skill_echo', 'haste', 'ult_cdr', 'alternate', 'break_reset', 'hurt_cdr', 'full_meter_cdr', 'low_hp_haste', 'patient_power', 'jg_escape', 'combo_cdr', 'link_skill', 'opening_haste', 'cd_shield', 'flow_combo', 'meter_start', 'meter_block', 'meter_drain', 'meter_heal', 'ult_refund', 'meter_power', 'jg_meter', 'meter_shield', 'overflow', 'meter_bank', 'foe_meter_cut', 'ult_heal', 'guard_regen', 'fury', 'full_hp', 'berserker', 'far_reach', 'wall_pin', 'clutch', 'opener', 'untouched', 'juggler', 'low_leech', 'stance_switch', 'stun_bonus', 'block_punish', 'full_meter_foe', 'odd_even', 'heat', 'frost_lock', 'bleed_rend', 'venom', 'virulent', 'ignite', 'wildfire', 'shatter', 'hemorrhage', 'marked_prey', 'static', 'weaken', 'expose', 'root_strike', 'plague', 'cauterize', 'toxic_guard', 'frost_aura', 'chill_proj', 'frost_armor', 'deep_freeze', 'chain_lightning', 'thunder_mark', 'overcharge', 'storm_guard', 'charge_break', 'proj_absorb', 'listen_wind', 'skill_heal', 'guard_crush', 'after_skill_light', 'pressure', 'escape_strike', 'jg_heal'],
};
const RG_STORY_PREFIX = ['风起', '月落', '雪漫', '雷动', '剑啸', '残阳', '雾锁', '夜伏', '血染', '霜降', '影潜', '寒夜', '破晓', '云涌', '铁马', '金戈', '碧血', '幽冥', '赤霄', '孤鸿', '裂地', '踏碎', '断空', '伏虎', '屠龙', '定海', '惊蛰', '白露', '玄冰', '炎狱', '万象', '千重', '渡劫', '问道', '归墟', '封魔', '诛邪', '荡寇', '斩魄', '镇魂'];
const RG_STORY_PLACES = ['竹林', '古道', '山寨', '魔窟', '荒村', '寒渊', '绝峰', '祭坛', '剑冢', '黑水', '落雁坡', '断魂桥', '望月阁', '幽冥谷', '藏剑阁', '百妖窟', '流沙城', '苍梧峰', '洗剑池', '锁妖塔', '青玉坛', '万劫谷', '天机崖', '凌霄顶', '无妄海', '九幽殿', '赤水滩', '孤竹亭', '伏魔殿', '寒晶洞', '烈火峡', '紫竹林'];
const RG_STORY_OBJS = ['平妖乱', '破妖阵', '斩妖魁', '护灵脉', '寻古印', '渡险关', '诛凶灵', '定天道'];

// --- Internal Helpers ---
function rgStory(num) {
  num = Math.max(1, (num | 0) || 1);
  if (typeof cqNode === 'function' && typeof CQ !== 'undefined' && num <= CQ.N) {
    const node = cqNode(num - 1);
    if (node) {
      const chName = (CQ.CH[node.ch] && CQ.CH[node.ch].n) || '江湖长卷';
      return {
        num,
        name: `第 ${num} 回 · ${chName}`,
        lore: `${node.t}。${node.line}`,
        need: node.need,
      };
    }
  }
  const p = RG_STORY_PREFIX[(num * 17) % RG_STORY_PREFIX.length];
  const l = RG_STORY_PLACES[(num * 31) % RG_STORY_PLACES.length];
  const o = RG_STORY_OBJS[(num * 13) % RG_STORY_OBJS.length];
  return {
    num,
    name: `第 ${num} 回 · ${p}${l}`,
    lore: `侠客们齐聚${l}，携手同心${o}。`,
    need: 20 + (num % 20) * 3,
  };
}
const rgNew = () => ({ cyc: 1, jie: 1, got: 0, need: RG.NEED0, perks: [], vote: null, key: null, seq: 0, story: 1, totalStories: RG.TOTAL_STORIES });

// --- Constants & State ---
const { CHRON: CQ, chronNode: cqNode } = globalThis.RenyingChron;
const CQ_KEYS = ['kill', 'z0', 'z1', 'z2', 'z3', 'king', 'jie', 'key'];
const CQ_T = { REP: 20, READ: 10, MAX_UID: 60 };

// --- Internal Helpers ---
const cqVec = () => CQ_KEYS.map(() => 0);
const cqMj = i => RG.PERKS[(i * 37 + 11) % RG.PERKS.length];
const ZOD_KEYS = () => Object.keys(C.ITEM).filter(k => C.ITEM[k].col === 'c8');
const wlNum = (v, lo, hi, d = 0) => { v = +v; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const wlStr = v => (typeof v === 'string' && /^[a-z0-9_]{0,16}$/i.test(v) ? v : '');
const wlName = (v, id) => (String(v || '').match(/[\w\u4e00-\u9fff]/g) || []).join('').slice(0, 12) || `游侠${id}`;
const r1 = v => Math.round(v * 10) / 10;
/** @module cloudflare/worker/70-world-simulation.js — 70 World Simulation: exports WorldLine. */

// --- Internal Helpers ---
class WorldSim {
  constructor(rnd = Math.random) {
    this.rnd = rnd; this.t = 0; this.players = new Map(); this.mons = []; this.nid = 1; this.mid = 1;
    this.kills = 0; this.sinceBoss = 0; this.boss = null; this.spawnT = 0; this.events = [];
    this.run = rgNew(); this.rewards = []; this.dirty = false; this.line = 0;
    this.cq = { v: cqVec(), by: {} }; this.chron = null;
  }
  get count() { return this.players.size; }
  join(meta) {
    if (this.line > 0 && this.players.size >= WL.CAP) return 0;
    const id = this.nid++;
    const ch = C.HERO_IDS.includes(meta && meta.ch) ? meta.ch : 'qingfeng';
    const skin = typeof (meta && meta.skin) === 'string' && /^[a-z]{2}_[a-z0-9]{1,20}$/.test(meta.skin) ? meta.skin : '';
    this.players.set(id, { id, name: wlName(meta && meta.name, id), ch, skin, x: 200 + this.rnd() * 400, y: 0, vx: 0, f: 1, st: 'idle', tt: 0, mv: '', sk: '', sp: '', ph: 0,
      hp: 100, mh: 100, seen: this.t, budget: WL.BURST, bt: this.t, uid: '', born: 0, jies: 0, inKey: false, keyIn: 0, keyDmg: 0 });
    return id;
  }
  setAuth(id, uid, born) { const p = this.players.get(id); if (p) { p.uid = String(uid || ''); p.born = +born || 0; } }
  leave(id) {
    this.players.delete(id); if (this.boss && this.boss.dmg) delete this.boss.dmg[id];
    const v = this.run.vote; if (v) delete v.votes[id];
  }
  meta(p) { return [p.id, p.name, p.ch, p.skin]; }
  state(id, s) {
    const p = this.players.get(id); if (!p || !s) return false;
    p.x = wlNum(s.x, 0, WL.W, p.x); p.y = wlNum(s.y, -3000, 0, 0); p.vx = wlNum(s.vx, -3000, 3000); p.f = s.f < 0 ? -1 : 1;
    p.st = wlStr(s.st) || 'idle'; p.tt = wlNum(s.tt, 0, 60); p.mv = wlStr(s.mv); p.sk = wlStr(s.sk); p.sp = wlStr(s.sp); p.ph = wlNum(s.ph, 0, 9) | 0;
    p.mh = wlNum(s.mh, 1, 9999, 100); p.hp = wlNum(s.hp, 0, p.mh, p.mh);
    p.inKey = !!(s.kf && this.run.key);
    if (p.inKey) this.run.key.in[id] = 1;
    if (C.HERO_IDS.includes(s.ch) && s.ch !== p.ch) { p.ch = s.ch; p.skin = ''; this.events.push({ t: 'j', p: this.meta(p), x: p.x }); }
    p.seen = this.t;
    return true;
  }
  hit(id, mid, d) {
    const p = this.players.get(id); d = +d;
    if (!p || !(d > 0)) return 0;
    const m = (this.boss && this.boss.id === mid) ? this.boss : this.mons.find(q => q.id === mid);
    if (!m || m.hp <= 0 || Math.abs(p.x - m.x) > WL.HIT_RANGE + (m.boss ? 160 : 0)) return 0;
    p.budget = Math.min(WL.BURST, p.budget + (this.t - p.bt) * WL.DPS); p.bt = this.t;
    d = Math.min(d, WL.HIT_MAX, p.budget); if (d <= 0) return 0;
    p.budget -= d; m.hp -= d;
    if (m.boss) m.dmg[id] = (m.dmg[id] || 0) + d;
    else { m.stag = Math.max(m.stag, 0.3); m.wind = 0; m.act = null; m.vx = (m.x >= p.x ? 1 : -1) * 140; }
    if (m.hp <= 0) this.kill(m, p);
    return d;
  }
  kill(m, p) {
    m.hp = 0; this.kills++;
    if (m.boss) {
      const top = Object.entries(m.dmg).sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([pid, n]) => [(this.players.get(+pid) || { name: '已离开的侠客' }).name, Math.round(n)]);
      this.events.push({ t: 'bk', by: p.name, top, all: true });
      this.cqAdd('king', Object.keys(m.dmg).map(pid => (this.players.get(+pid) || {}).uid));
      this.boss = null; this.sinceBoss = 0;
    } else {
      this.sinceBoss++;
      this.events.push({ t: 'x', m: m.id, by: p.id, x: m.x });
      this.cqAdd('kill', [p.uid]); this.cqAdd('z' + m.zi, [p.uid]);
      const R = this.run;
      if (!R.vote && !R.key && R.got < R.need) { R.got++; if (R.got >= R.need) this.jieDone(); }
    }
  }
  zoneOf(x) { const i = WL.ZONES.findIndex(z => x < z.b); return i < 0 ? WL.ZONES.length - 1 : i; }
  spawn() {
    const want = Math.min(70, 10 + 3 * this.players.size);
    if (this.mons.length >= want) return;
    const w = WL.ZONES.map(() => 1);
    for (const p of this.players.values()) w[this.zoneOf(p.x)] += 2;
    let r = this.rnd() * w.reduce((s, v) => s + v, 0), zi = 0;
    while (zi < w.length - 1 && r >= w[zi]) { r -= w[zi]; zi++; }
    const z = WL.ZONES[zi], key = z.keys[(this.rnd() * z.keys.length) | 0], T = WL.MON[key];
    let x = 0;
    for (let k = 0; k < 5; k++) {   // 别刷在侠客脸上
      x = z.a + 80 + this.rnd() * (z.b - z.a - 160);
      let near = false; for (const p of this.players.values()) if (Math.abs(p.x - x) < 450) near = true;
      if (!near) break;
    }
    const hp = Math.round(T.hp * z.hp * Math.min(RG.CYC_HP_MAX, 1 + RG.CYC_HP * (this.run.cyc - 1)));
    this.mons.push({ id: this.mid++, key, x, y: key === 'owl' ? -230 : 0, vx: 0, vy: 0, hp, mh: hp, f: 1, cd: 1 + this.rnd(), wind: 0, act: null, stag: 0,
      home: x, ph: this.rnd() * 6, zi, dk: z.dk, spd: T.spd, keep: T.keep });
  }
  spawnBoss() {
    const hp = 1500 + 600 * this.players.size, x = 6970;
    this.boss = { id: this.mid++, key: 'king', boss: true, x, y: 0, vx: 0, hp, mh: hp, f: -1, cd: 2.5, wind: 0, act: null, life: WL.BOSS_LIFE, dmg: {}, dk: 2, zi: 3 };
    this.events.push({ t: 'bs', all: true });
  }
  target(x, range) {
    let best = null, bd = range;
    for (const p of this.players.values()) { const d = Math.abs(p.x - x); if (p.hp > 0 && !p.inKey && d < bd) { bd = d; best = p; } }
    return best;
  }
  step(dt) {
    this.t += dt;
    for (const p of [...this.players.values()]) if (this.t - p.seen > WL.IDLE / 1000) this.leave(p.id);
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.players.size && !this.run.key) { this.spawn(); this.spawnT = 0.5; }
    this.rgStep();
    if (!this.boss && this.sinceBoss >= WL.BOSS_EVERY && this.players.size) this.spawnBoss();
    for (const m of this.mons) this.monStep(m, dt);
    this.mons = this.mons.filter(m => m.hp > 0);
    if (this.boss) this.bossStep(this.boss, dt);
  }
  monStep(m, dt) {
    m.ph += dt;
    const tgt = this.target(m.x, WL.AGGRO), dx = tgt ? tgt.x - m.x : m.home - m.x, d = Math.abs(dx), dir = Math.sign(dx) || m.f;
    if (m.stag > 0) { m.stag -= dt; m.vx *= 0.7; }
    else if (m.key === 'owl') {
      if (m.act === 'dive') { m.x += m.vx * dt; m.y += m.vy * dt; if (m.y > -30 || m.y < -320) { m.act = null; m.vx = 0; m.vy = 0; m.y = Math.min(-40, m.y); } }
      else {
        const tx = (tgt ? tgt.x : m.home) + Math.sin(m.ph * 0.8) * 200;
        m.vx = Math.max(-m.spd, Math.min(m.spd, (tx - m.x) * 2)); m.y += (-230 - m.y) * Math.min(1, 3 * dt); m.f = dir;
        if (m.wind > 0) { m.wind -= dt; m.vx *= 0.3; if (m.wind <= 0 && tgt) { const ty = tgt.y - 60 - m.y, l = Math.hypot(dx, ty) || 1; m.vx = dx / l * 760; m.vy = ty / l * 760; m.act = 'dive'; this.attack(m, { k: 'dive', vx: r1(m.vx), vy: r1(m.vy) }); } }
        else if (tgt && (m.cd -= dt) <= 0) { m.wind = 0.45; m.cd = 2.6 + this.rnd(); }
      }
    } else if (m.wind > 0) {
      m.wind -= dt; m.vx *= 0.5;
      if (m.wind <= 0) {
        if (m.key === 'blade') this.attack(m, { k: 'blade' });
        if (m.key === 'archer') this.attack(m, { k: 'shot', vx: m.f * 620 });
        if (m.key === 'binder') this.attack(m, { k: 'trap', at: r1(m.mark), delay: 0.8 });
        if (m.key === 'caster') this.attack(m, { k: 'fire', at: r1(m.mark), delay: 0.9 });
      }
    } else {
      m.f = dir;
      const want = !tgt ? (d > 60 ? dir * 0.35 : 0) : m.key === 'blade' ? (d > m.keep ? dir : 0) : (d > m.keep + 60 ? dir : d < m.keep - 60 ? -dir : 0);
      m.vx += (want * m.spd - m.vx) * Math.min(1, 6 * dt);
      if (tgt && (m.cd -= dt) <= 0 && (m.key !== 'blade' || d < 110) && d < 600) {
        m.wind = { blade: 0.5, archer: 0.4, binder: 0.5, caster: 0.5 }[m.key]; m.cd = { blade: 2.2, archer: 2.8, binder: 4.5, caster: 4.5 }[m.key] * (0.8 + 0.4 * this.rnd());
        m.mark = tgt.x;
      }
    }
    if (m.act !== 'dive') m.x += m.vx * dt;
    const z = WL.ZONES[m.zi];
    m.x = Math.max(z.a, Math.min(z.b, m.x));
  }
  bossStep(b, dt) {
    b.life -= dt;
    if (b.life <= 0) { this.boss = null; this.sinceBoss = 0; this.events.push({ t: 'bg', all: true }); return; }
    const tgt = this.target(b.x, 1400);
    if (b.act === 'charge') {
      b.x += b.vx * dt; b.ct -= dt;
      if (b.ct <= 0 || b.x < 6000 || b.x > 7940) { b.act = null; b.vx = 0; b.x = Math.max(6000, Math.min(7940, b.x)); }
      return;
    }
    if (b.wind > 0) {
      b.wind -= dt;
      if (b.wind <= 0) {
        if (b.act === 'slam') this.attack(b, { k: 'slam', r: 300 });
        if (b.act === 'rain') for (const p of this.players.values()) if (p.hp > 0 && Math.abs(p.x - b.x) < 1400) this.attack(b, { k: 'fire', at: r1(p.x), delay: 0.9 });
        if (b.act === 'chargeW') { b.act = 'charge'; b.ct = 0.7; b.vx = b.f * 900; this.attack(b, { k: 'charge', vx: b.vx, len: 0.7 }); return; }
        b.act = null;
      }
      return;
    }
    if (!tgt) { b.vx = 0; return; }
    const dx = tgt.x - b.x; b.f = Math.sign(dx) || b.f;
    b.vx = Math.abs(dx) > 200 ? b.f * 110 : 0; b.x = Math.max(6000, Math.min(7940, b.x + b.vx * dt));
    if ((b.cd -= dt) <= 0) {
      const r = this.rnd();
      if (Math.abs(dx) < 320 && r < 0.5) { b.act = 'slam'; b.wind = 0.9; }
      else if (r < 0.75) { b.act = 'chargeW'; b.wind = 0.6; }
      else { b.act = 'rain'; b.wind = 0.7; }
      b.cd = 2.6 + this.rnd() * 1.2;
      this.events.push({ t: 'bw', a: b.act, x: r1(b.x), f: b.f, w: b.wind });
    }
  }
  attack(m, o) { this.events.push({ t: 'a', m: m.id, x: r1(m.x), y: r1(m.y), f: m.f, dk: m.dk, ...o }); }
  frameFor(id) {
    const me = this.players.get(id); if (!me) return null;
    const ps = [];
    for (const p of this.players.values()) if (p.id !== id && Math.abs(p.x - me.x) <= WL.AOI) ps.push(p);
    if (ps.length > WL.NEAR) { ps.sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x)); ps.length = WL.NEAR; }
    const b = this.boss;
    return {
      t: 'k', n: this.players.size, kills: this.kills, nb: Math.max(0, WL.BOSS_EVERY - this.sinceBoss),
      p: ps.map(p => [p.id, r1(p.x), r1(p.y), r1(p.vx), p.f, p.st, r1(p.tt), p.mv, p.sk, p.sp, p.ph, Math.round(p.hp), Math.round(p.mh)]),
      m: this.mons.filter(m => Math.abs(m.x - me.x) <= WL.AOI + 300).map(m => [m.id, m.key, r1(m.x), r1(m.y), Math.ceil(m.hp), m.mh, m.f, m.wind > 0 || m.act === 'dive' ? 1 : 0, m.zi]),
      b: b ? [b.id, r1(b.x), Math.ceil(b.hp), b.mh, b.f, b.act || '', Math.round(b.life)] : null,
      r: this.rgView(id),
      u: [...this.players.values()].filter(p => p.id !== id).map(p => [p.id, Math.round(p.x), Math.round(p.y), this.zoneOf(p.x)]),
      q: this.cqView(),
    };
  }
  real() { return new Set([...this.players.values()].map(p => p.uid || 'g' + p.id)).size; }
  needOf() { return Math.min(RG.NEED_MAX, RG.NEED0 + RG.NEED_PER * this.players.size); }
  rgView(id) {
    const R = this.run, v = R.vote, k = R.key, me = this.players.get(id);
    const st = rgStory(R.story || 1);
    return {
      c: R.cyc, j: R.jie, g: R.got, nd: R.need, pk: R.perks, n: this.real(),
      story: R.story || 1, totalStories: R.totalStories || RG.TOTAL_STORIES,
      stName: st.name, stLore: st.lore,
      v: v ? { o: v.opts, u: Math.max(0, Math.ceil(v.until - this.t)), n: v.opts.map((_, i) => Object.values(v.votes).filter(x => x === i).length), my: v.votes[id] === undefined ? -1 : v.votes[id] } : null,
      k: k ? { kind: k.kind, s: k.seq, h: k.heroes, hp: Math.ceil(k.hp), mh: k.mh, u: Math.max(0, Math.ceil(k.until - this.t)), my: me ? Math.round(me.keyDmg) : 0 } : null,
    };
  }
  jieDone() {
    const R = this.run;
    for (const p of this.players.values()) p.jies++;
    this.cqAdd('jie', [...this.players.values()].map(p => p.uid));
    const st = rgStory(R.story || 1);
    this.events.push({ t: 'story_clear', story: R.story || 1, name: st.name, all: true });
    if (R.jie < RG.JIE) this.startVote(); else this.startKey();
    this.dirty = true;
  }
  startVote() {
    const pool = RG.PERKS.filter(id => !this.run.perks.includes(id)), opts = [];
    const source = pool.length >= 3 ? pool : RG.PERKS.slice();
    while (opts.length < 3 && source.length) opts.push(source.splice((this.rnd() * source.length) | 0, 1)[0]);
    this.run.vote = { opts, until: this.t + RG.VOTE_T, votes: {} };
    this.events.push({ t: 'rv', all: true });
  }
  vote(id, i) {
    const v = this.run.vote; i = +i;
    if (!v || !this.players.has(id) || !(i >= 0 && i < v.opts.length) || (i | 0) !== i) return false;
    v.votes[id] = i;
    if (Object.keys(v.votes).length >= this.players.size) v.until = Math.min(v.until, this.t);
    return true;
  }
  endVote() {
    const R = this.run, v = R.vote, cnt = v.opts.map((_, i) => Object.values(v.votes).filter(x => x === i).length);
    const top = Math.max(...cnt), best = cnt.map((n, i) => n === top ? i : -1).filter(i => i >= 0);
    const pick = v.opts[best[(this.rnd() * best.length) | 0]];
    if (R.perks.length >= RG.PERK_MAX) R.perks.shift();
    R.perks.push(pick);
    R.vote = null; R.jie++; R.got = 0; R.need = this.needOf();
    R.story = (R.story || 1) + 1;
    if (R.story > (R.totalStories || RG.TOTAL_STORIES)) R.story = 1;
    const nextSt = rgStory(R.story);
    this.events.push({ t: 'rp', pick, perks: R.perks, j: R.jie, story: R.story, stName: nextSt.name, all: true });
    this.dirty = true;
  }
  startKey() {
    const R = this.run, n = this.real(), boss = n >= RG.BOSS_MIN;
    const bag = C.HERO_IDS.slice(), heroes = [];
    while (heroes.length < 3) heroes.push(bag.splice((this.rnd() * bag.length) | 0, 1)[0]);
    const mh = boss ? RG.BOSS_HP * n : 0, T = boss ? RG.BOSS_T : RG.TRIO_T;
    R.key = { kind: boss ? 'boss' : 'trio', seq: ++R.seq, heroes, mh, hp: mh, t0: this.t, until: this.t + T, dmg: {}, in: {}, rep: {}, uids: {} };
    for (const p of this.players.values()) { p.keyDmg = 0; p.keyIn = this.t; }
    this.mons.length = 0; this.boss = null;
    this.events.push({ t: 'ks', kind: R.key.kind, all: true });
    this.dirty = true;
  }
  keyReport(id, seq, w) {
    const k = this.run.key;
    if (!k || k.kind !== 'trio' || k.seq !== +seq || !this.players.has(id) || id in k.rep) return false;
    k.rep[id] = w ? 1 : 0; k.in[id] = 1;
    if (w && this.players.get(id).uid) k.uids[this.players.get(id).uid] = 1;
    const left = Object.keys(k.in).filter(x => this.players.has(+x) && !(x in k.rep));
    if (!left.length) this.endKey(Object.values(k.rep).some(Boolean));
    return true;
  }
  keyHit(id, seq, d) {
    const k = this.run.key, p = this.players.get(id); d = +d;
    if (!k || k.kind !== 'boss' || k.seq !== +seq || !p || !(d > 0) || k.hp <= 0) return 0;
    if (!p.keyIn || p.keyIn < k.t0) { p.keyIn = this.t; p.keyDmg = 0; }
    const cap = Math.max(0, (this.t - p.keyIn - 3) * RG.KEY_DPS) - p.keyDmg;
    d = Math.min(d, RG.KEY_HIT_MAX, cap); if (d <= 0) return 0;
    p.keyDmg += d; k.hp -= d;
    const who = p.uid || 'g' + p.id; k.dmg[who] = (k.dmg[who] || 0) + d;
    if (p.uid) k.uids[p.uid] = 1;
    if (k.hp <= 0) this.endKey(true);
    return d;
  }
  endKey(win) {
    const R = this.run, k = R.key; if (!k) return;
    k.hp = Math.max(0, k.hp);
    let top = [];
    if (k.kind === 'boss') {
      top = Object.entries(k.dmg).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, n]) => {
        const p = [...this.players.values()].find(q => (q.uid || 'g' + q.id) === w); return [p ? p.name : '已离开的侠客', Math.round(n)];
      });
      if (win) this.payout(k);
    } else top = Object.entries(k.rep).filter(([, w]) => w).slice(0, 5).map(([id]) => { const p = this.players.get(+id); return [p ? p.name : '已离开的侠客', 1]; });
    this.events.push({ t: 'ke', kind: k.kind, win: !!win, top, all: true });
    if (win) this.cqAdd('key', Object.keys(k.uids || {}));
    R.key = null; R.cyc++; R.jie = 1; R.got = 0; R.need = this.needOf();
    R.story = (R.story || 1) + 1;
    if (R.story > (R.totalStories || RG.TOTAL_STORIES)) R.story = 1;
    for (const p of this.players.values()) { p.jies = 0; p.keyDmg = 0; }
    this.dirty = true;
  }
  payout(k) {
    const now = Date.now(), parts = Object.keys(k.dmg).length || 1, fair = k.mh / parts, seen = new Set();
    for (const p of this.players.values()) {
      if (!p.uid || seen.has(p.uid)) continue;
      const dmg = k.dmg[p.uid] || 0;
      if (now - p.born < RG.MIN_AGE_H * 3600e3 || p.jies < RG.MIN_JIE || dmg < fair * RG.MIN_SHARE) continue;
      seen.add(p.uid); this.rewards.push({ uid: p.uid, dmg: Math.round(dmg), cyc: this.run.cyc });
    }
  }
  rgStep() {
    const R = this.run;
    if (R.vote && this.t >= R.vote.until) this.endVote();
    const k = R.key;
    if (k && k.kind === 'trio' && Object.keys(k.rep).length && Object.keys(k.in).every(x => x in k.rep || !this.players.has(+x))) this.endKey(Object.values(k.rep).some(Boolean));
    else if (k && this.t >= k.until) this.endKey(false);
  }
  saveRun() { const R = this.run; return { cyc: R.cyc, jie: R.jie, got: R.got, need: R.need, perks: R.perks.slice(), seq: R.seq, story: R.story || 1, totalStories: R.totalStories || RG.TOTAL_STORIES, at: Date.now() }; }
  loadRun(o) {
    if (!o || typeof o !== 'object') return;
    const R = this.run;
    R.cyc = wlNum(o.cyc, 1, 1e6, 1) | 0; R.jie = wlNum(o.jie, 1, RG.JIE, 1) | 0; R.got = wlNum(o.got, 0, RG.NEED_MAX, 0) | 0; R.need = wlNum(o.need, 1, RG.NEED_MAX, RG.NEED0) | 0;
    R.story = wlNum(o.story, 1, RG.TOTAL_STORIES, 1) | 0;
    R.totalStories = RG.TOTAL_STORIES;
    if (R.got >= R.need) R.got = R.need - 1;
    R.perks = Array.isArray(o.perks) ? o.perks.filter(id => RG.PERKS.includes(id)).slice(-RG.PERK_MAX) : []; R.seq = wlNum(o.seq, 0, 1e9, 0) | 0;
  }
  cqAdd(key, uids) {
    const i = CQ_KEYS.indexOf(key); if (i < 0) return;
    this.cq.v[i]++;
    for (const u of new Set(uids)) if (u) (this.cq.by[u] || (this.cq.by[u] = cqVec()))[i]++;
  }
  cqPending() { return this.cq.v.some(n => n > 0); }
  cqTake() { const o = this.cq; this.cq = { v: cqVec(), by: {} }; return o; }
  cqMine(s) { const i = s ? CQ_KEYS.indexOf(s.g) : -1; return i < 0 ? 0 : this.cq.v[i] + (this.cqFly ? this.cqFly.v[i] : 0); }
  cqDue() { const s = this.chron; return !!s && s.node < CQ.N && this.cqMine(s) > 0 && s.got + this.cqMine(s) >= s.need; }
  cqSet(s) {
    if (!s || !(s.node >= 0)) return;
    const old = this.chron;
    if (old && (s.v < old.v || (s.v === old.v && s.got < old.got))) return;
    this.chron = { node: s.node | 0, got: s.got | 0, need: s.need | 0, g: String(s.g || ''), v: s.v | 0 };
    if (old && s.node > old.node) this.events.push({ t: 'qa', from: old.node, i: s.node, all: true });
  }
  cqView() {
    const s = this.chron; if (!s) return null;
    return { i: s.node, g: Math.min(s.need, s.got + this.cqMine(s)), nd: s.need, v: s.v };
  }
  takeEvents() { const e = this.events; this.events = []; return e; }
  wants(id, ev) { const me = this.players.get(id); return !!me && (ev.all || ev.x === undefined || Math.abs(ev.x - me.x) <= WL.AOI + 300); }
}

// --- Public API & Implementation ---
export class WorldLine {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sim = new WorldSim(); this.timer = 0; this.line = 0;
    this.cqAt = 0; this.cqReadAt = 0; this.cqBusy = null;
    if (ctx.storage && ctx.blockConcurrencyWhile) ctx.blockConcurrencyWhile(async () => { try { this.sim.loadRun(await ctx.storage.get('run')); } catch (e) {} });
  }
  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const line = wlNum(new URL(request.url).pathname.split('/').pop(), 0, 9999, 0) | 0;
    const pair = new WebSocketPair(), client = pair[0], server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ line, id: 0 }); this.line = line; this.sim.line = line;
    if (line > 0 && this.ctx.getWebSockets().length > WL.CAP) { this.send(server, { t: 'full', line }); server.close(4001, 'full'); }
    return new Response(null, { status: 101, webSocket: client });
  }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (e) {} }
  sockOf(id) { for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a && a.id === id) return ws; } return null; }
  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > 2000) return;
    let o; try { o = JSON.parse(data); } catch (e) { return; }
    if (!o || typeof o !== 'object') return;
    const a = ws.deserializeAttachment() || { line: 1, id: 0 }, sim = this.sim;
    const now = Date.now();
    if (now - (a.rt || 0) > 1000) { a.rt = now; a.rn = 0; }
    if (++a.rn > 25) { ws.serializeAttachment(a); return; }
    if (o.t === 'hi') {
      this.sim.line = a.line;
      if (a.id && sim.players.has(a.id)) { ws.serializeAttachment(a); return; }
      const id = sim.join(o);
      if (!id) { this.send(ws, { t: 'full', line: a.line }); ws.close(4001, 'full'); return; }
      a.id = id; ws.serializeAttachment(a);
      if (o.tk && this.env && this.env.DB) this.auth(id, String(o.tk).slice(0, 200));
      const roster = [...sim.players.values()].map(p => sim.meta(p));
      this.send(ws, { t: 'w', id, line: a.line, cap: WL.CAP, w: WL.W, roster });
      sim.events.push({ t: 'j', p: sim.meta(sim.players.get(id)), all: true });
      this.ensureTimer();
      this.cqSync(false);
      return;
    }
    ws.serializeAttachment(a);
    if (!a.id || !sim.players.has(a.id)) { this.send(ws, { t: 're' }); return; }
    if (o.t === 's') sim.state(a.id, o);
    if ((o.t === 's' || o.t === 'h') && Array.isArray(o.h)) for (const h of o.h.slice(0, 12)) if (Array.isArray(h)) sim.hit(a.id, +h[0], +h[1]);
    if (o.t === 'tp') {
      const me = sim.players.get(a.id);
      if (me) {
        if (o.to) {
          const tgt = sim.players.get(+o.to);
          if (tgt) { me.x = wlNum(tgt.x + (tgt.f > 0 ? -60 : 60), 60, WL.W - 60, me.x); me.y = tgt.y; sim.events.push({ t: 'tp', id: a.id, to: +o.to, x: me.x }); }
        } else if (Number.isFinite(o.x)) {
          me.x = wlNum(o.x, 60, WL.W - 60, me.x);
        }
      }
    }
    if (o.t === 'v') sim.vote(a.id, o.i);
    if (o.t === 'kd') sim.keyHit(a.id, o.s, o.d);
    if (o.t === 'kr') sim.keyReport(a.id, o.s, o.w);
  }
  async auth(id, tk) {
    try {
      const now = Date.now();
      const r = await sessionOf(this.env, String(tk || ''), 'u.id AS id, u.username AS username, u.created_at AS created_at', now);
      if (r && !(await banOf(this.env, r.id, now))) this.sim.setAuth(id, r.id, r.created_at);
    } catch (e) {}
  }
  async pay(list) {
    const env = this.env; if (!env || !env.DB) return;
    const now = Date.now(), day = C.day(now), all = ZOD_KEYS();
    for (const w of list) {
      try {
        const have = await env.DB.prepare("SELECT COUNT(*) AS n FROM gift WHERE uid = ? AND id LIKE ?").bind(w.uid, `rz${day}_%`).first();
        const n = (have && have.n) || 0; if (n >= RG.ZOD_PER_DAY) continue;
        const e = await env.DB.prepare('SELECT state_json FROM econ WHERE uid = ?').bind(w.uid).first();
        const own = new Set(((parseObj(e && e.state_json) || {}).inv || []).map(x => x && x.k));
        const fresh = all.filter(k => !own.has(k)), pool = fresh.length ? fresh : all, k = pool[Math.floor(rnd() * pool.length)];
        await env.DB.batch([
          env.DB.prepare('INSERT OR IGNORE INTO gift (id, uid, ink, items_json, note, by, at, until, born) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(`rz${day}_${n}_${w.uid}`, w.uid, RG.INK, JSON.stringify({ skin: k }), `全服肉鸽 · 天道 Boss 讨伐大捷`, 'rouge', now, now + 30 * DAY_MS, now),
          logStmt(env, w.uid, now, 'rouge_zod', 1, null, null, JSON.stringify({ k, dmg: w.dmg, cyc: w.cyc })),
        ]);
      } catch (e) { console.error('rouge pay', e); }
    }
  }
  async webSocketClose(ws) { this.drop(ws); }
  async webSocketError(ws) { this.drop(ws); }
  drop(ws) {
    const a = ws.deserializeAttachment();
    if (a && a.id && this.sim.players.has(a.id)) { this.sim.leave(a.id); this.sim.events.push({ t: 'l', id: a.id, all: true }); }
  }
  ensureTimer() { if (!this.timer) this.timer = setInterval(() => this.tick(), WL.TICK); }
  tick() {
    const sim = this.sim;
    sim.step(WL.TICK / 1000);
    const evs = sim.takeEvents();
    if (sim.rewards.length) { const list = sim.rewards; sim.rewards = []; this.paying = this.pay(list); }
    if (sim.dirty && this.ctx.storage) { sim.dirty = false; this.ctx.storage.put('run', sim.saveRun()).catch(() => {}); }
    const now = Date.now();
    if ((sim.cqPending() || this.cqRetry) && (sim.cqDue() || now - this.cqAt >= CQ_T.REP * 1000)) this.cqSync(true);
    else if (now - this.cqReadAt >= CQ_T.READ * 1000) this.cqSync(false);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment(); if (!a || !a.id) continue;
      if (!sim.players.has(a.id)) { this.send(ws, { t: 're' }); continue; }
      const fr = sim.frameFor(a.id), mine = evs.filter(e => sim.wants(a.id, e));
      if (mine.length) fr.e = mine;
      this.send(ws, fr);
    }
    if (!sim.players.size) {   // 没人了：停表，让它休眠；攒着的出力先报上去
      clearInterval(this.timer); this.timer = 0;
      if (this.ctx.storage) this.ctx.storage.put('run', sim.saveRun()).catch(() => {});
      if (sim.cqPending() || this.cqRetry) this.cqSync(true);
    }
  }
  cqSync(report) {
    const env = this.env, sim = this.sim;
    if (this.cqBusy || !env || !env.DB) return this.cqBusy;
    const now = Date.now(); this.cqReadAt = now;
    let out = null;
    if (report) { this.cqAt = now; out = sim.cqFly = this.cqRetry || { ...sim.cqTake(), rid: `l${this.line}_${now.toString(36)}_${randHex(4)}` }; this.cqRetry = null; }
    this.cqBusy = (async () => {
      try {
        sim.cqSet(out ? await chronReport(env, this.line, out, now) : await chronRead(env));
        if (out) sim.cqFly = null;
      } catch (e) {
        if (out) { this.cqRetry = out; sim.cqFly = out; }
        console.error('chron sync', e);
      } finally { this.cqBusy = null; }
      if (!sim.players.size && sim.cqPending() && !this.cqRetry) this.cqSync(true);
    })();
    return this.cqBusy;
  }
}

// --- Module Execution ---
globalThis.RenyingWorldSim = { WorldSim, WL, RG, rgStory };

// --- Public API & Implementation ---
export default {
  fetch: withCors,
};
/** @module cloudflare/worker/80-request-router.js — 80 Request Router module. */

// --- Internal Helpers ---
async function route(request, env, ctx, rid = reqId()) {
    if (!env.DB) {
      return error('D1 Database binding "DB" is missing in Worker configuration.', 500);
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const now = Date.now();

    try {
      const wm = path.match(/^\/api\/world\/line\/(\d{1,4})$/);
      if (wm) {
        if (!env.WORLD) return error('开放世界还没部署', 503);
        if (request.headers.get('Upgrade') !== 'websocket') return json({ ok: true, world: true, cap: WL.CAP });
        const n = Math.max(0, Math.min(9999, +wm[1] || 0));
        return env.WORLD.get(env.WORLD.idFromName('line-' + n)).fetch(request);
      }

      if (path === '/' || path === '/health' || path === '/api/health') {
        return json({ ok: true, name: 'RenYing Cloud API', time: now, econ: C.VER });
      }
      if (path === '/admin' || path === '/admin/') return adminPage();

      await ensureSchema(env);
      if (path === '/api/banner' && request.method === 'GET') {
        const row = await env.DB.prepare("SELECT note FROM flags WHERE k = '__banner__'").first();
        let banner = null;
        try { banner = row && row.note ? JSON.parse(row.note) : null; } catch (e) {}
        return json({ ok: true, banner });
      }
      if (now - lastCleanupAt >= CLEANUP_INTERVAL_MS && now >= D1_SHIELD.circuitOpenUntil) {
        lastCleanupAt = now;
        const p = cleanup(env, now).catch(e => { if (d1QuotaError(e)) d1ShieldTrip(e, Date.now()); });
        if (ctx && ctx.waitUntil) ctx.waitUntil(p);
      }
      const ip = clientIp(request);

      if (path === '/api/ice' && request.method === 'GET') {
        if (!hitMem('ice:' + ip, 60, 3600e3, now)) return error('请求太频繁了，过一会儿再试', 429);
        return json(await iceServers(env));
      }

      if (path === '/api/register' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        const ts = await turnstileOn(env, null, now);
        if (ts && !body.turnstile) return needTurnstile();
        if (!(await hit(env, 'reg:' + ip, 6, 3600e3, now))) return error('注册太频繁了，过一会儿再试', 429);
        if (ts && !(await turnstileOk(env, body.turnstile, ip))) return needTurnstile('人机验证没通过，再试一次');
        const username = String(body.username || '').trim();
        const password = String(body.password || '');

        if (!username || username.length < 2) {
          return error('昵称至少需要 2 个字符');
        }
        if (username.length > 20) {
          return error('昵称不能超过 20 个字符');
        }
        if (!password || password.length < 6) {
          return error('密码至少需要 6 个字符');
        }
        if (password.length > 128) {
          return error('密码太长了');
        }
        if (RESERVED.test(username.replace(/\s+/g, ''))) {
          return error('这个昵称不能用，换一个吧');
        }

        const existing = await env.DB.prepare(
          'SELECT id FROM users WHERE username = ?'
        ).bind(username).first();

        if (existing) {
          return error('该昵称已被注册，请直接点击“登录”');
        }

        const userId = 'u_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
        const pwr = await makePassword(env, { username }, password, now);

        const initialProf = cleanInitial((body.profile && typeof body.profile === 'object' && !Array.isArray(body.profile)) ? body.profile : {}, username, now);
        initialProf.name = username;
        initialProf.updatedAt = now;

        try {
          await env.DB.prepare(
            'INSERT INTO users (id, username, password_hash, salt, profile_json, created_at, updated_at, password_algo, password_updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(userId, username, pwr.hash, pwr.salt, JSON.stringify(initialProf), now, now, pwr.algo, now).run();
        } catch (e) {
          if (/UNIQUE/i.test(String(e && e.message))) return error('该昵称已被注册，请直接点击“登录”');
          throw e;
        }

        const tok = await issueLogin(env, { id: userId, username }, now, request, body);
        await authLog(env, request, 'register', { uid: userId, name: username, dev: tok.device });

        const out = await profileOut(env, { id: userId, username, profile_json: JSON.stringify(initialProf) }, now);
        return json({
          ok: true,
          uid: userId,
          username,
          ...tok,
          profile: out.profile,
          ledger: out.ledger,
          prog: out.prog
        });
      }

      if (path === '/api/login' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');

        if (!username || !password) {
          return error('请输入昵称和密码');
        }
        const nameKey = 'lf:' + username.toLowerCase().slice(0, 40), ipKey = 'lfip:' + ip;
        if ((await peek(env, nameKey, now)) >= 8 || (await peek(env, ipKey, now)) >= 40) {
          await authLog(env, request, 'login_fail', { name: username, note: 'locked' });
          return error('密码输错太多次了，请 15 分钟后再试', 429);
        }
        const fail = async () => { await hit(env, nameKey, 1e9, 15 * 60e3, now); await hit(env, ipKey, 1e9, 15 * 60e3, now); };
        if (((await peek(env, nameKey, now)) >= 3 || (await peek(env, ipKey, now)) >= 10) && await turnstileOn(env, null, now)) {
          if (!body.turnstile) return needTurnstile('输错好几次了，先完成人机验证');
          if (!(await turnstileOk(env, body.turnstile, ip))) return needTurnstile('人机验证没通过，再试一次');
        }

        const user = await env.DB.prepare(
          'SELECT id, username, password_hash, salt, password_algo, profile_json, deleted_at FROM users WHERE username = ?'
        ).bind(username).first();

        if (!user) {
          await burnPasswordCheck(password);
          await fail();
          await authLog(env, request, 'login_fail', { name: username, note: 'noacct' });
          return error('昵称或密码不对', 401);
        }

        if (!(await checkPassword(user, password))) {
          await fail();
          await authLog(env, request, 'login_fail', { uid: user.id, name: username, note: 'pw' });
          return error('昵称或密码不对', 401);
        }
        if (user.deleted_at) {   // 管理后台删除的号：密码对了也不让登录（数据都还在，管理员恢复以后照常用）
          await authLog(env, request, 'login_fail', { uid: user.id, name: username, note: 'deleted' });
          return error('这个账号已经删除了，要恢复请联系开发组', 403, { deleted: true });
        }
        await env.DB.prepare('DELETE FROM rate WHERE k = ?').bind(nameKey).run();
        if (user.password_algo !== PW_ALGO && await flagOn(env, 'auth.pbkdf2', user, now)) {
          const pwr = await makePassword(env, user, password, now);
          await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, password_algo = ?, password_updated_at = ? WHERE id = ? AND password_hash = ?')
            .bind(pwr.hash, pwr.salt, pwr.algo, now, user.id, user.password_hash).run();
        }

        const tok = await issueLogin(env, user, now, request, body);
        await authLog(env, request, 'login', { uid: user.id, name: user.username, dev: tok.device });

        const out = await profileOut(env, user, now);
        return json({
          ok: true,
          uid: user.id,
          username: user.username,
          ...tok,
          profile: out.profile,
          ledger: out.ledger,
          prog: out.prog
        });
      }

      if (path === '/api/profile' && request.method === 'GET') {
        const auth = await authenticate(env, request);
        if (!auth) {
          return error('未登录或登录已过期，请重新登录', 401);
        }
        const out = await profileOut(env, auth.user, now);
        return json({
          ok: true,
          uid: auth.user.id,
          username: auth.user.username,
          profile: out.profile,
          ledger: out.ledger,
          prog: out.prog
        });
      }

      if (path === '/api/profile' && request.method === 'POST') {
        const auth = await authenticate(env, request);
        if (!auth) {
          return error('未登录或登录已过期，请重新登录', 401);
        }
        const body = await readBody(request);
        if (!body) return error('存档太大', 413);
        return await handleProfilePost(env, auth, body, now);
      }

      if (path === '/api/econ' && request.method === 'POST') {
        const auth = await authenticate(env, request);
        if (!auth) return error('未登录或登录已过期，请重新登录', 401);
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await handleEcon(env, auth, body, now, ip);
      }

      if (path === '/api/market' && request.method === 'GET') {
        const auth = await authenticate(env, request);
        if (!auth) return error('未登录或登录已过期，请重新登录', 401);
        if (!hitMem('mkt:' + auth.user.id, 60, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        return await handleMarket(env, auth.user.id, String(url.searchParams.get('k') || '').slice(0, 24), now);
      }

      if (path === '/api/ac') {
        const auth = await authenticate(env, request);
        if (!auth) return error('未登录或登录已过期，请重新登录', 401);
        if (request.method === 'GET') return json({ ok: true, rec: await sanctionOf(env, auth.user.id), now });
        if (request.method === 'POST') {
          const body = await readBody(request) || {};
          const rec = await sanctionOf(env, auth.user.id);
          if (now - rec.at < 10 * 60e3) return json({ ok: true, rec, now });
          return json({ ok: true, rec: await strike(env, auth.user.id, String(body.reason || '客户端检测到作弊').slice(0, 60), now, 'client'), now });
        }
      }

      if (path.startsWith('/api/admin/')) return await handleAdmin(env, request, path, now, ip);

      if (path === '/api/err' && request.method === 'POST') return await errReport(env, request, ip, now);

      if (path === '/api/presence' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await presence(env, body, ip, now);
      }

      if (path === '/api/stats' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await playStats(env, body, ip, now);
      }
      if (path === '/api/ai-training' && request.method === 'POST') {
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await aiTrainingIngest(env, body, ip, now);
      }

      if (path === '/api/gboss' && request.method === 'GET') {
        if (!hitMem('gbg:' + ip, 120, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        const auth = await authenticate(env, request);
        return json(await gbState(env, await gbNow(env, now), auth && auth.user.id, now));
      }
      if ((path === '/api/gboss/start' || path === '/api/gboss/hit') && request.method === 'POST') {
        const auth = await authenticate(env, request);
        if (!auth) return error('登录云端账号才能出战', 401);
        if (path === '/api/gboss/start') return await gbStart(env, auth, now);
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await gbHit(env, auth, body, now);
      }

      if (path === '/api/saga' && request.method === 'GET') {
        if (!hitMem('sgg:' + ip, 120, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        const hero = String(url.searchParams.get('hero') || '');
        if (!C.HERO_IDS.includes(hero)) return error('没有这位侠客');
        return json(await sagaFoot(env, hero));
      }
      if (path === '/api/saga' && request.method === 'POST') {
        const auth = await authenticate(env, request);
        if (!auth) return error('未登录或登录已过期，请重新登录', 401);
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await sagaMarkPost(env, auth, body, now);
      }

      if (path === '/api/world/chron' && request.method === 'GET') {
        if (!hitMem('cqg:' + ip, 60, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        const auth = await authenticate(env, request);
        return json(await chronGet(env, auth && auth.user.id));
      }
      if (path === '/api/world/chron/claim' && request.method === 'POST') {
        const auth = await authenticate(env, request);
        if (!auth) return error('登录云端账号才能领长卷奖励', 401);
        return await chronClaim(env, auth, now);
      }

      if (path === '/api/flags' && request.method === 'GET') {
        if (!hitMem('flg:' + ip, 60, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        const auth = await authenticate(env, request);
        const user = auth && auth.user;
        return json({ ok: true, flags: await flagsFor(env, user, now), turnstile: (await turnstileOn(env, user, now)) ? String(env.TURNSTILE_SITEKEY) : '' });
      }

      if (path === '/api/leaderboard' && request.method === 'GET') {
        if (!hitMem('lbg:' + ip, 30, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
        const auth = await authenticate(env, request);
        const rawK = String(url.searchParams.get('k') || 'rank');
        const kind = ['rank', 'wins', 'tag3', 'duo', 'gboss'].includes(rawK) ? rawK : 'rank';
        return json(await leaderboard(env, kind, String(url.searchParams.get('s') || ''), auth && auth.user.id, now));
      }

      if (path === '/api/tournaments') {
        if (request.method === 'GET') {
          if (!hitMem('tourg:' + ip, 30, 60e3, now)) return error('刷新太快了，歇一会儿再试', 429);
          return json(await listPublicTournaments(env, now));
        }
        if (request.method === 'POST') {
          const auth = await authenticate(env, request);
          if (!auth) return error('未登录或登录已过期，请重新登录', 401);
          const body = await readBody(request);
          if (!body) return error('请求太大', 413);
          return await publishPublicTournament(env, auth, body, now);
        }
      }

      if (path === '/api/logout' && request.method === 'POST') {
        const token = getBearerToken(request);
        if (token) {   // 这台设备整组退出（它的 refresh 也作废）；老式令牌只删这一个
          const r = await sessionOf(env, token, 'u.id AS id, s.dev AS dev', now);
          if (r && r.dev) await dropDevice(env, r.dev);
          if (r) await authLog(env, request, 'logout', { uid: r.id, dev: r.dev });
          await env.DB.prepare('DELETE FROM sessions WHERE token IN (?, ?)').bind(await tokenKey(token), PLAIN_TOKEN.test(token) ? token : '-').run();
        }
        return json({ ok: true });
      }

      if (path === '/api/devices') {
        const auth = await authenticate(env, request);
        if (!auth) return error('未登录或登录已过期，请重新登录', 401);
        const uid = auth.user.id;
        if (request.method === 'GET') {
          const rows = (await env.DB.prepare('SELECT id, label, created_at, last_seen FROM devices WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC LIMIT 50').bind(uid, now).all()).results || [];
          const legacy = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND dev = '' AND expires_at > ?").bind(uid, now).first('n');
          return json({ ok: true, current: auth.dev, legacy: legacy || 0, devices: rows.map(d => ({ ...d, current: d.id === auth.dev })) });
        }
        if (request.method === 'POST') {
          const body = await readBody(request);
          if (!body) return error('请求太大', 413);
          if (body.all === true) {
            await env.DB.batch([
              env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
              env.DB.prepare('DELETE FROM devices WHERE user_id = ?').bind(uid),
            ]);
            await authLog(env, request, 'device_all', { uid, dev: auth.dev });
            return json({ ok: true, all: true });
          }
          const id = String(body.id || '');
          if (id === 'legacy') {
            await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND dev = ''").bind(uid).run();
            await authLog(env, request, 'device_out', { uid, dev: auth.dev, note: 'legacy' });
            return json({ ok: true, id });
          }
          const d = await env.DB.prepare('SELECT id FROM devices WHERE id = ? AND user_id = ?').bind(id, uid).first();
          if (!d) return error('没有这台设备', 404);
          await dropDevice(env, d.id);
          await authLog(env, request, 'device_out', { uid, dev: auth.dev, note: d.id });
          return json({ ok: true, id: d.id, current: d.id === auth.dev });
        }
      }

      if (path === '/api/refresh' && request.method === 'POST') {
        if (!(await hit(env, 'rfs:' + ip, 60, 60e3, now))) return error('请求太频繁，稍后再试', 429);
        const body = await readBody(request);
        if (!body) return error('请求太大', 413);
        return await handleRefresh(env, request, body, now);
      }

      return error('Not found', 404);
    } catch (err) {
      console.error('Worker error:', rid, err);
      const p = errRecord(env, 'server', { msg: (err && (err.message || err.name)) || String(err), src: request.method + ' ' + path.replace(/\d+/g, ':n'), stack: err && err.stack, meta: { rid } }, Date.now()).catch(() => {});
      if (ctx && ctx.waitUntil) ctx.waitUntil(p);
      return error(`服务器内部错误（编号 ${rid}）`, 500, { rid });
    }
}
