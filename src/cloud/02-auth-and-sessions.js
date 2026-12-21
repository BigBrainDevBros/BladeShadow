/** @module src/cloud/02-auth-and-sessions.js — 02 Auth And Sessions module. */

// --- Internal Helpers ---
  async function pwHash(password) {
    const pw = String(password);
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ry_pw_v2|' + pw));
        return 'v2$' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    return 'v2u$' + encodeURIComponent('ry_pw_v2|' + pw);
  }
  function pwLegacy(password) {
    try { return btoa(String(password)); } catch (e) { return null; }
  }
  async function pwMatches(rec, password) {
    if (!rec || typeof rec !== 'object') return false;
    if (rec.pwv === 2) return rec.pw === await pwHash(password);
    const legacy = pwLegacy(password);
    return !!legacy && rec.pw === legacy;
  }
  function localAccounts() {
    try { const v = JSON.parse(localStorage.getItem('renying-local-accounts') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
  }
  function localKeyOf(table, name) {
    if (Object.prototype.hasOwnProperty.call(table, name)) return name;
    const low = String(name).toLowerCase();
    return Object.keys(table).find(k => k.toLowerCase() === low) || '';
  }

// --- Constants & State ---
  const RESERVED_NAME = /^(dev|dev_master|admin|administrator|root|system|gm|official|staff|guest|官方|系统|管理员|开发者|开发组|客服|刃影官方|游客)$/i;

// --- Internal Helpers ---
  function tempPassword() {
    const buf = new Uint8Array(9);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
    else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
    return Array.from(buf, b => PW_ALPHABET[b % PW_ALPHABET.length]).join('');
  }

// --- Constants & State ---
  const TOKEN_KEY = 'renying-cloud-token', REFRESH_KEY = 'renying-cloud-refresh', EXP_KEY = 'renying-cloud-exp';

// --- Internal Helpers ---
  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || (currentUser && currentUser.token) || '';
    } catch (e) {
      return '';
    }
  }
  function getRefresh() {
    try { return localStorage.getItem(REFRESH_KEY) || ''; } catch (e) { return ''; }
  }

  function setToken(tok) {
    try {
      if (tok) localStorage.setItem(TOKEN_KEY, tok);
      else { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(REFRESH_KEY); localStorage.removeItem(EXP_KEY); }
    } catch (e) {}
    if (currentUser) currentUser.token = tok || '';
    if (!tok && refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
  }
  function setSession(data) {
    setToken(data.token);
    try {
      if (data.refresh) {
        localStorage.setItem(REFRESH_KEY, data.refresh);
        localStorage.setItem(EXP_KEY, String(Date.now() + (+data.expiresIn || 1800) * 1000));
      } else { localStorage.removeItem(REFRESH_KEY); localStorage.removeItem(EXP_KEY); }
    } catch (e) {}
    scheduleRefresh();
  }

// --- Constants & State ---
  let refreshTimer = null, refreshing = null;

// --- Internal Helpers ---
  function tokenExp() {
    try { return +localStorage.getItem(EXP_KEY) || 0; } catch (e) { return 0; }
  }
  function tokenFresh() {
    return !getRefresh() || tokenExp() - Date.now() > 60e3;
  }
  function scheduleRefresh() {
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    if (!getRefresh()) return;
    const wait = Math.min(Math.max(5e3, tokenExp() - Date.now() - 2 * 60e3), 2147483647);
    refreshTimer = setTimeout(() => { refreshTimer = null; refreshNow(false).then(ok => { if (ok) scheduleRefresh(); }); }, wait);
    if (refreshTimer && refreshTimer.unref) refreshTimer.unref();
  }
  function refreshNow(force, used) {
    if (refreshing) return refreshing;
    const run = async () => {
      const r0 = getRefresh(), u = getUser();
      if (!r0 || !u || !hasValidConfig()) return false;
      if (force ? getToken() !== used : tokenFresh()) return true;
      const post = async insist => {
        const res = await fetch(getEndpoint() + '/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(insist ? { refresh: r0, insist: true } : { refresh: r0 }) });
        return { status: res.status, data: await res.json().catch(() => ({})) };
      };
      let r;
      try {
        r = await post(false);
        if (r.status === 409) {
          for (let i = 0; i < 6 && getRefresh() === r0; i++) await new Promise(ok => setTimeout(ok, 250));
          if (getRefresh() !== r0) return !!getRefresh();
          r = await post(true);
        }
      } catch (e) { return false; }
      if (!getUser() || getUser().uid !== u.uid || getRefresh() !== r0) return false;
      if (r.status === 200 && r.data.token) { setSession(r.data); return true; }
      if (r.status === 401) authLost(r.data.error);
      return false;
    };
    const go = (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) ? navigator.locks.request('renying-refresh', run) : run();
    refreshing = Promise.resolve(go).catch(() => false).finally(() => { refreshing = null; });
    return refreshing;
  }
  function authLost(msg) {
    try { localStorage.removeItem(REFRESH_KEY); localStorage.removeItem(EXP_KEY); } catch (e) {}
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    setSync({ state: 'expired', err: (msg || '登录已过期') + '，重新登录后会自动补传存档' });
  }

// --- Constants & State ---
  let upgraded = false;

// --- Internal Helpers ---
  async function upgradeLegacy() {
    if (upgraded) return;
    upgraded = true;
    const u = getUser(), tok = getToken();
    if (!u || !u.isCloud || !tok || getRefresh() || !hasValidConfig()) return;
    try {
      const res = await fetch(getEndpoint() + '/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${tok}` }, body: '{}' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.token && data.refresh && getUser() && getUser().uid === u.uid && getToken() === tok) setSession(data);
    } catch (e) {}
  }

  function cloudActive() {
    const u = getUser();
    return !!(hasValidConfig() && u && u.isCloud && getToken());
  }

  function dirtyKey() {
    return 'renying-sync-dirty-' + (currentUser && currentUser.uid);
  }
  function profKey(uid) { return 'renying-prof-' + uid; }
  function readMirror(uid) {
    if (!uid) return null;
    try { const raw = localStorage.getItem(profKey(uid)); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function migrateLegacyCache() {
    try {
      const legacy = localStorage.getItem('renying-cloud-cache');
      if (!legacy) return;
      const u = getUser();
      if (!u || !u.uid) return;
      if (!localStorage.getItem(profKey(u.uid))) {
        JSON.parse(legacy);
        localStorage.setItem(profKey(u.uid), legacy);
      }
      localStorage.removeItem('renying-cloud-cache');
    } catch (e) {
      try { localStorage.removeItem('renying-cloud-cache'); } catch (e2) {}
    }
  }

  function setSync(patch) {
    Object.assign(sync, patch);
    try {
      if (sync.at && currentUser) {
        localStorage.setItem('renying-sync-at-' + currentUser.uid, String(sync.at));
      }
    } catch (e) {}
    const snap = getSyncState();
    syncListeners.forEach(fn => { try { fn(snap); } catch (e) {} });
  }

  function getSyncState() {
    let at = sync.at;
    if (!at && currentUser) {
      try { at = +localStorage.getItem('renying-sync-at-' + currentUser.uid) || 0; } catch (e) {}
    }
    let state = cloudActive() ? sync.state : 'local';
    if (state === 'local' && cloudActive()) state = at ? 'ok' : 'idle';
    return { state, at, err: sync.err, cloud: cloudActive(), pending: !!pendingData };
  }

  function onSyncChange(fn) {
    if (typeof fn === 'function') syncListeners.push(fn);
  }

  function onAuthChange(fn) {
    if (typeof fn === 'function') authListeners.push(fn);
  }

  function notifyAuthChange(user, fromTab) {
    srvFlags = null;
    if (typeof window !== 'undefined' && window.CloudSave) loadFlags();
    if (!fromTab) tellTabs(user && user.uid);
    authListeners.forEach(fn => {
      try { fn(user, !!fromTab); } catch (err) { console.warn('Auth listener error:', err); }
    });
  }

// --- Constants & State ---
  const TAB_ID = rhex(8);
  const otherTabListeners = [];
  let tabChan = null;

// --- Module Execution ---
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      tabChan = new BroadcastChannel('renying-auth');
      tabChan.onmessage = e => { if (e.data && e.data.from !== TAB_ID) fromOtherTab(); };
    }
  } catch (e) { tabChan = null; }

// --- Internal Helpers ---
  function tellTabs(uid) {
    try { if (tabChan) tabChan.postMessage({ from: TAB_ID, uid: uid || '' }); } catch (e) {}
  }
  function storedUid() {
    try { const o = JSON.parse(localStorage.getItem('renying-local-current') || 'null'); return (o && o.uid) || ''; } catch (e) { return ''; }
  }
  function fromOtherTab() {
    const mine = (currentUser && currentUser.uid) || '', now = storedUid();
    if (mine === now) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    pendingData = null; pendingUid = null;
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    currentUser = null;
    const u = getUser();
    scheduleRefresh();
    setSync({ state: u && u.isCloud ? 'idle' : 'local', err: '' });
    const info = { type: now ? 'login' : 'logout', uid: now, was: mine };
    otherTabListeners.forEach(fn => { try { fn(info); } catch (err) { console.warn('other tab listener', err); } });
    notifyAuthChange(u, true);
  }

// --- Module Execution ---
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => { if (e.key === 'renying-local-current' || e.key === null) fromOtherTab(); });
  }

// --- Internal Helpers ---
  function onOtherTab(fn) { if (typeof fn === 'function') otherTabListeners.push(fn); }

// --- Constants & State ---
  const authErrListeners = [];

// --- Internal Helpers ---
  function onAuthError(fn) { if (typeof fn === 'function') authErrListeners.push(fn); }
  function authError(kind, data) {
    if (kind === 'expired') authLost(data && data.error);
    authErrListeners.forEach(fn => { try { fn({ kind, error: (data && data.error) || '', ban: data && data.ban }); } catch (err) { console.warn('auth error listener', err); } });
  }

