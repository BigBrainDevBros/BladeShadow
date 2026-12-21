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
