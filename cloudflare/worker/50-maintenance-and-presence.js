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

