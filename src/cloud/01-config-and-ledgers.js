/** @module src/cloud/01-config-and-ledgers.js — 01 Config And Ledgers module. */

// --- Constants & State ---
  const DEFAULT_ENDPOINT = 'https://renying.evengao6688.workers.dev';

// --- Internal Helpers ---
  function getEndpoint() {
    if (typeof window !== 'undefined' && window.RENYING_CLOUD_API) {
      return String(window.RENYING_CLOUD_API).replace(/\/+$/, '');
    }
    try {
      const saved = localStorage.getItem('renying-cloud-endpoint');
      if (saved) return String(saved).replace(/\/+$/, '');
    } catch (e) {}
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
      if (/\.workers\.dev$/i.test(window.location.hostname)) return window.location.origin;
    }
    return DEFAULT_ENDPOINT;
  }

  function setEndpoint(url) {
    try {
      if (url && typeof url === 'string' && url.trim()) {
        localStorage.setItem('renying-cloud-endpoint', url.trim().replace(/\/+$/, ''));
      } else {
        localStorage.removeItem('renying-cloud-endpoint');
      }
    } catch (e) {}
  }

  function getConfig() {
    return {
      endpoint: getEndpoint(),
      provider: 'Cloudflare Workers + D1'
    };
  }

  function setConfig(cfg) {
    if (cfg && typeof cfg === 'object' && cfg.endpoint) {
      setEndpoint(cfg.endpoint);
    } else if (typeof cfg === 'string') {
      setEndpoint(cfg);
    }
  }

  function hasValidConfig() {
    return !!getEndpoint();
  }

// --- Constants & State ---
  let currentUser = null;
  const authListeners = [];
  const syncListeners = [];
  let saveTimer = null;
  let pendingData = null;
  let pendingUid = null;
  let retryN = 0;

  const sync = { state: 'local', at: 0, err: '' };

  const LEDGER = { uid: '', s: null, v: -1, un: [] };

// --- Internal Helpers ---
  const ledgerKey = uid => 'renying-ledger-' + uid;
  const rhex = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); };
  function ledgerLoad(uid) {
    if (LEDGER.uid === uid) return LEDGER;
    let o = null;
    try { o = JSON.parse(localStorage.getItem(ledgerKey(uid)) || 'null'); } catch (e) {}
    LEDGER.uid = uid;
    LEDGER.s = o && typeof o.s === 'number' ? o.s : null;
    LEDGER.v = o && typeof o.v === 'number' ? o.v : -1;
    LEDGER.un = o && Array.isArray(o.un) ? o.un.filter(x => x && typeof x.id === 'string' && Number.isFinite(x.d) && Number.isFinite(x.t)) : [];
    return LEDGER;
  }
  function ledgerSave() { try { localStorage.setItem(ledgerKey(LEDGER.uid), JSON.stringify({ s: LEDGER.s, v: LEDGER.v, un: LEDGER.un })); } catch (e) {} }
  const pendSum = () => LEDGER.un.reduce((a, x) => a + x.d, 0);
  function ledgerNote(uid, ink) {
    ledgerLoad(uid);
    if (LEDGER.s === null || !Number.isFinite(+ink)) return;
    const d = Math.floor(+ink) - LEDGER.s - pendSum();
    if (d) { LEDGER.un.push({ id: rhex(8), d, t: Date.now() }); ledgerSave(); }
  }
  function ledgerRevert(amount, since) {
    const u = getUser();
    if (!u || !u.isCloud) return null;
    ledgerLoad(u.uid);
    if (LEDGER.s === null) return null;
    let left = Math.floor(+amount) || 0;
    const ids = [];
    for (let i = LEDGER.un.length - 1; i >= 0 && left > 0; i--) {
      const x = LEDGER.un[i];
      if (x.t < since) break;
      if (x.d > 0 && !x.r) { ids.push(x.id); left -= x.d; LEDGER.un.splice(i, 1); }
    }
    if (!ids.length) return null;
    LEDGER.un.push({ id: rhex(8), d: 0, t: Date.now(), r: ids });
    ledgerSave();
    return Math.max(0, LEDGER.s + pendSum());
  }
  function ledgerSync(L, curInk) {
    const u = getUser();
    if (!u || !L || typeof L.ink !== 'number') return curInk;
    if (curInk !== null && curInk !== undefined) ledgerNote(u.uid, curInk);
    ledgerLoad(u.uid);
    const acks = new Set(Array.isArray(L.acks) ? L.acks : []), now = Date.now();
    LEDGER.un = LEDGER.un.filter(x => !acks.has(x.id) && now - x.t < 10 * 86400e3);
    if (L.ver >= LEDGER.v || LEDGER.s === null) { LEDGER.s = L.ink; LEDGER.v = L.ver; }
    ledgerSave();
    return Math.max(0, LEDGER.s + pendSum());
  }

// --- Constants & State ---
  const ledgerListeners = [], syncHooks = [];

  const PROG = { uid: '', seen: null, s: null, un: [] };

// --- Internal Helpers ---
  const progKey = uid => 'renying-prog-' + uid;

// --- Constants & State ---
  const progListeners = [];
  const PROG_KEY = /^(netWins|netLosses|frags\.[a-z]{2,16})$/;

// --- Internal Helpers ---
  function progLoad(uid) {
    if (PROG.uid === uid) return PROG;
    let o = null;
    try { o = JSON.parse(localStorage.getItem(progKey(uid)) || 'null'); } catch (e) {}
    const map = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
    PROG.uid = uid; PROG.dropped = new Set(); PROG.seen = map(o && o.seen); PROG.s = map(o && o.s);
    PROG.un = o && Array.isArray(o.un) ? o.un.filter(x => x && typeof x.id === 'string' && x.d && typeof x.d === 'object' && Number.isFinite(x.t)) : [];
    return PROG;
  }
  function progSave() {
    try {
      const o = JSON.parse(localStorage.getItem(progKey(PROG.uid)) || 'null'), have = new Set(PROG.un.map(x => x.id)), dropped = PROG.dropped || new Set();
      if (o && Array.isArray(o.un)) for (const x of o.un) if (x && typeof x.id === 'string' && !have.has(x.id) && !dropped.has(x.id) && x.d && Number.isFinite(x.t)) PROG.un.push(x);
    } catch (e) {}
    try { localStorage.setItem(progKey(PROG.uid), JSON.stringify({ seen: PROG.seen, s: PROG.s, un: PROG.un })); } catch (e) {}
  }
  const progNum = x => Math.max(0, Math.floor(+x || 0));
  function progFlat(p) {
    const v = { netWins: progNum(p && p.netWins), netLosses: progNum(p && p.netLosses) };
    if (p && p.frags && typeof p.frags === 'object') for (const [h, n] of Object.entries(p.frags)) if (PROG_KEY.test('frags.' + h) && progNum(n)) v['frags.' + h] = progNum(n);
    return v;
  }
  function progPend() {
    const t = {};
    for (const x of PROG.un) for (const [k, d] of Object.entries(x.d)) t[k] = (t[k] || 0) + (Math.trunc(+d) || 0);
    return t;
  }
  function progView() {
    const v = { ...(PROG.s || {}) };
    for (const [k, d] of Object.entries(progPend())) v[k] = Math.max(0, (v[k] || 0) + d);
    return v;
  }
  function progPut(p, v) {
    p.netWins = v.netWins || 0; p.netLosses = v.netLosses || 0;
    const frags = {};
    for (const [k, n] of Object.entries(v)) if (k.startsWith('frags.') && n > 0) frags[k.slice(6)] = n;
    p.frags = frags;
    return p;
  }
  function progNote(uid, prof) {
    progLoad(uid);
    if (PROG.seen === null) return;
    const cur = progFlat(prof), d = {};
    for (const k of new Set([...Object.keys(cur), ...Object.keys(PROG.seen)])) {
      const x = (cur[k] || 0) - (PROG.seen[k] || 0);
      if (x > 0 || (k.startsWith('frags.') && x < 0)) d[k] = x;
    }
    if (Object.keys(d).length) {
      PROG.un.push({ id: rhex(8), d, t: Date.now() });
      for (const [k, n] of Object.entries(cur)) PROG.seen[k] = Math.max(PROG.seen[k] || 0, n);
      progSave();
    }
  }
  function progDrop(acks) {
    const set = new Set(Array.isArray(acks) ? acks : []), now = Date.now(), gone = [];
    PROG.dropped = PROG.dropped || new Set();
    PROG.un = PROG.un.filter(x => { const keep = !set.has(x.id) && now - x.t < 10 * 86400e3; if (!keep) { PROG.dropped.add(x.id); if (set.has(x.id)) gone.push(x); } return keep; });
    return gone;
  }
  function progAdopt(uid, P, local) {
    if (!P || !P.vals || typeof P.vals !== 'object') return null;
    progLoad(uid);
    progDrop(P.acks);
    if (PROG.seen === null) {
      PROG.s = { ...P.vals };
      PROG.un.forEach(x => PROG.dropped.add(x.id));
      PROG.un = [];
      if (local) {
        const L = progFlat(local), d = {};
        for (const [k, n] of Object.entries(L)) if (n > (P.vals[k] || 0)) d[k] = n - (P.vals[k] || 0);
        if (Object.keys(d).length) PROG.un.push({ id: rhex(8), d, t: Date.now(), m: 1 });
      }
    } else {
      PROG.s = { ...P.vals };
    }
    PROG.seen = progView();
    progSave();
    return PROG.seen;
  }
  function progAck(uid, P) {
    if (!P || !P.vals) return;
    progLoad(uid);
    if (PROG.seen === null) return;
    const old = PROG.s || {}, mine = {};
    for (const x of progDrop(P.acks)) for (const [k, d] of Object.entries(x.d)) mine[k] = (mine[k] || 0) + (Math.trunc(+d) || 0);
    const other = {};
    for (const k of new Set([...Object.keys(old), ...Object.keys(P.vals), ...Object.keys(mine)])) {
      const x = (P.vals[k] || 0) - (old[k] || 0) - (mine[k] || 0);
      if (x) other[k] = x;
    }
    PROG.s = { ...P.vals };
    if (Object.keys(other).length && progListeners.length) {
      progListeners.forEach(fn => { try { fn(other); } catch (e) { console.warn('progress listener', e); } });
      for (const [k, x] of Object.entries(other)) PROG.seen[k] = Math.max(0, (PROG.seen[k] || 0) + x);
    }
    progSave();
  }
  function onProgress(fn) { if (typeof fn === 'function') progListeners.push(fn); }
  function onLedger(fn) { if (typeof fn === 'function') ledgerListeners.push(fn); }
  function onBeforeSync(fn) { if (typeof fn === 'function') syncHooks.push(fn); }

// --- Constants & State ---
  const GRANTS = [];
  let grantGiven = false;

// --- Internal Helpers ---
  function grantAdd(n) { n = Math.floor(+n || 0); if (n > 0) GRANTS.push([Date.now(), n]); }
  function grantTake(n) {
    const now = Date.now();
    let got = 0;
    while (GRANTS.length && got < n) {
      const g = GRANTS[0];
      if (now - g[0] > 15000) { GRANTS.shift(); continue; }
      const t = Math.min(g[1], n - got);
      g[1] -= t; got += t;
      if (!g[1]) GRANTS.shift();
    }
    return got;
  }
  function inkGrantKey() { if (grantGiven) return null; grantGiven = true; return grantAdd; }

// --- Constants & State ---
  const PW_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
