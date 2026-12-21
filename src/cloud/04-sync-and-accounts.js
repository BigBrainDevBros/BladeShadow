/** @module src/cloud/04-sync-and-accounts.js — 04 Sync And Accounts module. */

// --- Internal Helpers ---
  function adoptProfile(uid, profile, L) {
    if (!profile || !L) return profile;
    ledgerLoad(uid);
    const acks = new Set(Array.isArray(L.acks) ? L.acks : []), now = Date.now();
    LEDGER.un = LEDGER.un.filter(x => !acks.has(x.id) && now - x.t < 10 * 86400e3);
    if (L.ver >= LEDGER.v || LEDGER.s === null) { LEDGER.s = L.ink; LEDGER.v = L.ver; }
    ledgerSave();
    profile.ink = Math.max(0, LEDGER.s + pendSum());
    return profile;
  }

  async function doSync(leaving) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    syncHooks.forEach(fn => { try { fn(); } catch (e) { console.warn('before sync', e); } });
    const data = pendingData;
    if (!data || !cloudActive()) return;
    if (storedUid() !== getUser().uid) { fromOtherTab(); return; }
    if (pendingUid && pendingUid !== getUser().uid) {   // 存档不属于当前账号了：丢弃，绝不写进别人的档
      pendingData = null; pendingUid = null;
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSync({ state: 'offline' });
      return;
    }
    setSync({ state: 'syncing' });
    const uid = getUser().uid;
    ledgerLoad(uid);
    const ledger = LEDGER.s !== null ? { deltas: LEDGER.un.slice(0, 60).map(x => x.r ? { id: x.id, d: 0, r: x.r } : { id: x.id, d: x.d }), ev: LEDGER.v } : undefined;
    try {
      progLoad(uid);
      const prog = PROG.seen !== null ? { deltas: PROG.un.slice(0, 60).map(x => ({ id: x.id, d: x.d })) } : undefined;
      const body = JSON.stringify({ profile: data, ledger, prog });
      const res = await api('/api/profile', {
        method: 'POST',
        body,
        ...(leaving === true && body.length < 60000 ? { keepalive: true } : {})
      });
      if (res && res.prog && getUser() && getUser().uid === uid) progAck(uid, res.prog);
      if (res && res.ledger && getUser() && getUser().uid === uid) {
        ledgerListeners.forEach(fn => { try { fn(res.ledger, res.fix || null, res.capped || 0, res.owed || 0); } catch (e) { console.warn('ledger listener', e); } });
      }
      if (pendingData === data) {
        pendingData = null; pendingUid = null;
        try { localStorage.removeItem(dirtyKey()); } catch (e) {}
      }
      retryN = 0;
      setSync({ state: pendingData ? 'pending' : 'ok', at: res.updatedAt || Date.now(), err: '' });
      if (pendingData) saveTimer = setTimeout(doSync, 800);
    } catch (err) {
      console.warn('Sync profile to Cloudflare failed:', err);
      const code = err && err.status;
      if (code === 401) {
        setSync({ state: 'expired', err: '登录已过期，请重新登录，登录后会自动补传这次存档' });
        return;
      }
      if (code && code >= 400 && code < 500 && code !== 429) {
        if (pendingData === data) { pendingData = null; pendingUid = null; }
        try { localStorage.removeItem(dirtyKey()); } catch (e) {}
        setSync({ state: 'blocked', err: (err.message || '云端拒绝了这次存档') + '，本机存档不受影响，可先导出备份' });
        return;
      }
      retryN++;
      const wait = [2, 5, 15, 30, 60][Math.min(retryN, 5) - 1] * 1000;
      setSync({ state: 'error', err: `上传失败，${Math.round(wait / 1000)} 秒后自动重试` });
      saveTimer = setTimeout(doSync, wait);
    }
  }

  function flush(leaving) {
    if (pendingData && cloudActive()) doSync(leaving === true);
  }

// --- Module Execution ---
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => flush());
    window.addEventListener('offline', () => { if (pendingData) setSync({ state: 'offline' }); });
    window.addEventListener('pagehide', () => flush(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
  }

// --- Internal Helpers ---
  async function register(username, password, carryProf) {
    const name = String(username).trim();
    if (!name || name.length < 2) throw new Error('昵称至少需要 2 个字符');
    if (!password || password.length < 6) throw new Error('密码至少需要 6 个字符');
    if (RESERVED_NAME.test(name.replace(/\s+/g, ''))) throw new Error('这个昵称不能用，换一个吧');

    let initialProf = carryProf || null;
    try {
      const guestRaw = initialProf ? null : localStorage.getItem('renying-guest-profile');
      if (guestRaw) initialProf = JSON.parse(guestRaw);
    } catch (e) {}

    try {
      const data = await api('/api/register', {
        method: 'POST',
        body: JSON.stringify({
          username: name,
          password: password,
          profile: initialProf ? toCloudData(initialProf) : null,
          rt: 1
        })
      });

      setSession(data);
      const userObj = {
        uid: data.uid,
        name: data.username,
        displayName: data.username,
        token: data.token,
        isCloud: true
      };
      currentUser = userObj;
      localStorage.setItem('renying-local-current', JSON.stringify(userObj));

      try {
        const mockUsers = localAccounts();
        mockUsers[data.username] = { uid: data.uid, name: data.username, pw: await pwHash(password), pwv: 2, isCloud: true, created: Date.now() };
        localStorage.setItem('renying-local-accounts', JSON.stringify(mockUsers));
      } catch (e) {}

      if (data.profile) {
        adoptProfile(data.uid, data.profile, data.ledger);
        try {
          localStorage.setItem(profKey(data.uid), JSON.stringify(data.profile));
          localStorage.removeItem('renying-guest-profile');
        } catch (e) {}
      }

      setSync({ state: 'ok', at: Date.now(), err: '' });
      notifyAuthChange(currentUser);
      return userObj;
    } catch (err) {
      if (err.message && err.message.includes('已') && err.message.includes('注册')) {
        throw err;
      }
      if (err && err.status >= 400 && err.status < 500 && err.status !== 404) throw err;
      console.warn('Cloudflare Worker register failed, falling back to local account:', err);
      const mockUsers = localAccounts();
      if (localKeyOf(mockUsers, name)) throw new Error('该昵称已在本机注册');
      const rndBuf = new Uint8Array(4);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(rndBuf);
      else for (let i = 0; i < 4; i++) rndBuf[i] = (Math.random() * 256) | 0;
      const rndHex = Array.from(rndBuf, b => b.toString(16).padStart(2, '0')).join('');
      const uid = 'local_' + Date.now() + '_' + rndHex;
      mockUsers[name] = { uid, name, pw: await pwHash(password), pwv: 2, created: Date.now() };
      localStorage.setItem('renying-local-accounts', JSON.stringify(mockUsers));
      const userObj = { uid, name, displayName: name, isCloud: false };
      localStorage.setItem('renying-local-current', JSON.stringify(userObj));
      currentUser = userObj;
      notifyAuthChange(currentUser);
      return { ...userObj, note: hasValidConfig() ? '连不上云端服务器，账号先建在这台设备上：进度只存在这里，联网后可在账号页一键升级为云端账号' : '' };
    }
  }

  async function login(username, password) {
    const name = String(username).trim();
    if (!name) throw new Error('请输入昵称');
    if (!password) throw new Error('请输入密码');

    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username: name, password: password, rt: 1 })
      });

      setSession(data);
      const userObj = {
        uid: data.uid,
        name: data.username,
        displayName: data.username,
        token: data.token,
        isCloud: true
      };
      currentUser = userObj;
      localStorage.setItem('renying-local-current', JSON.stringify(userObj));

      try {
        const mockUsers = localAccounts();
        mockUsers[data.username] = { uid: data.uid, name: data.username, pw: await pwHash(password), pwv: 2, isCloud: true, lastLogin: Date.now() };
        localStorage.setItem('renying-local-accounts', JSON.stringify(mockUsers));
      } catch (e) {}

      if (data.profile) {
        adoptProfile(data.uid, data.profile, data.ledger);
        if (!readMirror(data.uid)) try {
          localStorage.setItem(profKey(data.uid), JSON.stringify(data.profile));
        } catch (e) {}
      }

      setSync({ state: 'ok', at: Date.now(), err: '' });
      notifyAuthChange(currentUser);
      return userObj;
    } catch (err) {
      if (err && (err.need || err.deleted)) throw err;
      const mockUsers = localAccounts();
      const localName = localKeyOf(mockUsers, name);
      const localU = localName ? mockUsers[localName] : null;
      const pwOk = await pwMatches(localU, password);
      if (localU && !pwOk && err && (err.isNetwork || /failed to fetch|network|load failed/i.test(err.message))) {
        throw new Error('密码不对');
      }
      if (!localU && err && (err.isNetwork || /failed to fetch|network|load failed/i.test(err.message))) {
        err.message = '无法连接到云端服务器，请检查网络连接；若需离线游玩请点击“注册”创建本机账号';
      }
      const cloudHasName = err && err.status === 401;
      if (localU && pwOk) {
        if (localU.pwv !== 2) {   // 老记录：登录成功时顺手升级成散列
          localU.pw = await pwHash(password); localU.pwv = 2;
          mockUsers[localName] = localU;
          try { localStorage.setItem('renying-local-accounts', JSON.stringify(mockUsers)); } catch (e) {}
        }
        try {
          let localProf = null;
          try {
            localProf = readMirror(localU.uid);
          } catch (e) {}

          const data = await api('/api/register', {
            method: 'POST',
            body: JSON.stringify({
              username: name,
              password: password,
              profile: localProf ? toCloudData(localProf) : null,
              rt: 1
            })
          });

          setSession(data);
          const userObj = {
            uid: data.uid,
            name: data.username,
            displayName: data.username,
            token: data.token,
            isCloud: true,
            migrated: true
          };
          currentUser = userObj;
          localU.uid = data.uid;
          localU.migratedToCloud = true;
          mockUsers[localName] = localU;
          localStorage.setItem('renying-local-accounts', JSON.stringify(mockUsers));
          localStorage.setItem('renying-local-current', JSON.stringify(userObj));
          setSync({ state: 'ok', at: Date.now(), err: '' });
          notifyAuthChange(currentUser);
          return userObj;
        } catch (regErr) {
          const userObj = { uid: localU.uid, name: localName, displayName: localName, isCloud: false };
          localStorage.setItem('renying-local-current', JSON.stringify(userObj));
          currentUser = userObj;
          notifyAuthChange(currentUser);
          const note = cloudHasName ? '已登录这台设备上的本机账号。云端也有一个叫这个名字的号，但密码不一样，两个号没有合并'
            : hasValidConfig() ? '连不上云端服务器，先登录这台设备上的本机账号，进度只存在这里' : '';
          return { ...userObj, note };
        }
      }
      throw err;
    }
  }

  async function logout() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    pendingData = null; pendingUid = null;
    try {
      await api('/api/logout', { method: 'POST' }).catch(() => {});
    } catch (e) {}
    setToken('');
    currentUser = null;
    try { localStorage.removeItem('renying-local-current'); } catch (e) {}
    notifyAuthChange(null);
  }

  async function devices() {
    if (!cloudActive()) { const e = new Error('当前是本地存档'); e.status = 0; throw e; }
    return api('/api/devices', { method: 'GET' });
  }
  async function logoutDevice(id) {
    if (!cloudActive()) { const e = new Error('当前是本地存档'); e.status = 0; throw e; }
    return api('/api/devices', { method: 'POST', body: JSON.stringify(id === 'all' ? { all: true } : { id }) });
  }

  function getUser() {
    if (currentUser) {
      return {
        uid: currentUser.uid,
        name: currentUser.displayName || currentUser.name || '大侠',
        isCloud: !!(currentUser.isCloud && currentUser.token),
        token: getToken() || currentUser.token
      };
    }
    try {
      const local = JSON.parse(localStorage.getItem('renying-local-current') || 'null');
      if (local && local.uid) {
        const token = getToken();
        const isCloud = !!(token && local.isCloud !== false);
        const { isDevMaster, ...rest } = local;
        currentUser = { ...rest, token, isCloud, displayName: local.name };
        return currentUser;
      }
    } catch (e) {}
    return null;
  }

  async function loadProfile() {
    const u = getUser();
    if (!u) {
      try {
        const guest = localStorage.getItem('renying-guest-profile');
        const p = guest ? JSON.parse(guest) : null;
        if (p && typeof p === 'object') return { ...p, guest: true };
      } catch (e) {}
      return null;
    }

    if (cloudActive()) {
      try {
        const res = await api('/api/profile', { method: 'GET' });
        if (res && res.profile) {
          const cloudData = res.profile;
          let local = null;
          try {
            local = JSON.parse(localStorage.getItem('renying-prof-' + u.uid) || 'null');
          } catch (e) {}

          const merged = mergeProfiles(local, cloudData);
          const pv = progAdopt(u.uid, res.prog, local);
          if (pv) progPut(merged, pv);

          let hasDirty = false;
          try { hasDirty = !!localStorage.getItem(dirtyKey()); } catch (e) {}

          if (res.ledger) {
            ledgerLoad(u.uid);
            if (LEDGER.s === null) {
              LEDGER.s = res.ledger.ink; LEDGER.v = -1;
              if (hasDirty && local && Number.isFinite(+local.ink) && local.ink > res.ledger.ink) ledgerNote(u.uid, local.ink);
            } else if (hasDirty && LEDGER.un.length === 0 && local && Number.isFinite(+local.ink)) {
              ledgerNote(u.uid, local.ink);
            }
            adoptProfile(u.uid, merged, res.ledger);
          }

          const localChanged = (!!local && progressKey(merged) !== progressKey(cloudData)) ||
            (res.ledger ? LEDGER.un.length > 0 : (hasDirty && (merged.ink || 0) > (cloudData.ink || 0)));

          try {
            localStorage.removeItem(dirtyKey());
            localStorage.setItem(profKey(u.uid), JSON.stringify(merged));
          } catch (e) {}

          if (localChanged) {
            setTimeout(() => saveProfile(merged, true), 1000);
          } else if (!pendingData) {
            setSync({ state: 'ok', at: Date.now(), err: '' });
          }

          return merged;
        }
      } catch (err) {
        console.warn('Load cloud profile error, reading local cache:', err);
      }
    }

    const localProf = readMirror(u.uid);
    if (localProf) return localProf;
    return null;
  }

  function saveProfile(prof, immediate) {
    const u = getUser();
    const dataToSave = toCloudData(prof);
    if (u && u.name) dataToSave.name = u.name;

    if (!u) {
      try { localStorage.setItem('renying-guest-profile', JSON.stringify(dataToSave)); } catch (e) {}
      return;
    }

    try { localStorage.setItem(profKey(u.uid), JSON.stringify(dataToSave)); } catch (e) {}

    if (!cloudActive()) {
      setSync({ state: 'local' });
      return;
    }

    ledgerNote(u.uid, dataToSave.ink);
    progNote(u.uid, dataToSave);
    pendingData = dataToSave; pendingUid = u.uid;
    try { localStorage.setItem(dirtyKey(), String(dataToSave.updatedAt)); } catch (e) {}
    if (sync.state !== 'syncing') setSync({ state: 'pending' });
    if (saveTimer) clearTimeout(saveTimer);
    if (immediate) doSync();
    else saveTimer = setTimeout(doSync, 1200);
  }

  async function syncNow() {
    if (!cloudActive()) throw new Error('当前是本地存档，未连接云端');
    if (!pendingData) {
      const local = readMirror(getUser().uid);
      if (!local) throw new Error('本机没有可上传的存档');
      pendingData = Object.assign(toCloudData(local), { name: getUser().name, updatedAt: Date.now() });
      pendingUid = getUser().uid;
    }
    await doSync();
    if (sync.state === 'error' || sync.state === 'blocked' || sync.state === 'expired') throw new Error(sync.err || '云端拒绝了这次存档');
  }

  async function pullNow() {
    if (!cloudActive()) throw new Error('当前是本地存档，未连接云端');
    const res = await api('/api/profile', { method: 'GET' });
    if (!res || !res.profile) throw new Error('云端还没有这个账号的存档');
    const cloudData = res.profile;

    let local = null;
    const uid = getUser().uid;
    try {
      local = JSON.parse(localStorage.getItem('renying-prof-' + uid) || 'null');
    } catch (e) {}

    const merged = mergeProfiles(local, cloudData);
    const pv = progAdopt(uid, res.prog, local);
    if (pv) progPut(merged, pv);

    adoptProfile(uid, merged, res.ledger);
    pendingData = null; pendingUid = null;

    try {
      localStorage.removeItem(dirtyKey());
      localStorage.setItem(profKey(uid), JSON.stringify(merged));
    } catch (e) {}

    saveProfile(merged, true);
    setSync({ state: 'ok', at: Date.now(), err: '' });
    return merged;
  }

  function triggerDownload(filename, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

// --- Constants & State ---
  const SIGNED_KEYS = ['name', 'ink', 'owned', 'frags', 'pity', 'spity', 'skins', 'equip',
    'netWins', 'netLosses', 'rating', 'placed', 'online10Unlocked', 'stageStars', 'qfx', 'rk'];

// --- Internal Helpers ---
  function canonicalProfile(p) {
    const norm = v => {
      if (Array.isArray(v)) return v.map(norm);
      if (v && typeof v === 'object') return Object.keys(v).sort().map(k => [k, norm(v[k])]);
      return v === undefined ? null : v;
    };
    return JSON.stringify(SIGNED_KEYS.map(k => [k, norm(p[k])]));
  }
  async function computeProfileDigest(p, salt = 'ry_sword_auth_2026') {
    if (!p) return '';
    const raw = `RY_V2|${canonicalProfile(p)}|${salt}`;
    if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
      const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return '';
  }
  async function computeLegacyDigest(p, salt = 'ry_sword_auth_2026') {
    if (!p) return '';
    const ink = Math.floor(p.ink || 0);
    const wins = Math.floor(p.netWins || 0);
    const losses = Math.floor(p.netLosses || 0);
    const name = String(p.name || '').trim();
    const owned = Array.isArray(p.owned) ? p.owned.slice().sort().join(',') : 'qingfeng';
    const skins = Array.isArray(p.skins) ? p.skins.slice().sort().join(',') : '';
    const raw = `RY_V1|${name}|${ink}|${owned}|${skins}|${wins}|${losses}|${salt}`;
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
        const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
        return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (e) {}
    let h1 = 0x811c9dc5, h2 = 0x27d4eb2f;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ ch, 0x5bd1e995);
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  async function verifyProfileDigest(data) {
    if (!data || typeof data !== 'object') return 'unsigned';
    const p = data.profile || data;
    const sig = data._sig || (data.profile && data.profile._sig);
    if (!sig) return 'unsigned';
    const expected = await computeProfileDigest(p);
    if (expected && expected === sig) return 'ok';
    const legacy = await computeLegacyDigest(p);
    if (legacy && legacy === sig) return 'weak';
    return expected ? 'tampered' : 'weak';
  }

  async function exportCurrentAccount(prof) {
    const u = getUser();
    let activeProf = prof;
    if (!activeProf) activeProf = (u && readMirror(u.uid)) || {};
    const name = (u && u.name) || activeProf.name || '大侠';
    const profData = toCloudData(activeProf);
    profData.name = name;
    const sig = await computeProfileDigest(profData);
    if (!sig) {
      throw new Error('当前页面无法安全签名（需要 https 或 localhost）。请用 https 打开后再导出，否则备份文件无法校验');
    }
    const payload = {
      app: 'renying',
      format: 'single-account',
      version: 2,
      exportedAt: new Date().toISOString(),
      account: {
        uid: (u && u.uid) || ('local_' + Date.now()),
        name: name
      },
      profile: profData,
      _sig: sig,
      _alg: 'sha256-v2'
    };
    const safeName = String(name).replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_') || 'player';
    triggerDownload(`renying-account-${safeName}.json`, JSON.stringify(payload, null, 2));
    return payload;
  }

  async function exportAllAccounts() {
    let mockUsers = {};
    try {
      mockUsers = JSON.parse(localStorage.getItem('renying-local-accounts') || '{}');
    } catch (e) {}
    const accounts = [];
    for (const [name, u] of Object.entries(mockUsers)) {
      let prof = null;
      try {
        const profRaw = localStorage.getItem('renying-prof-' + u.uid);
        if (profRaw) prof = JSON.parse(profRaw);
      } catch (e) {}
      accounts.push({ account: u, profile: prof, _sig: prof ? await computeProfileDigest(prof) : '' });
    }
    const payload = {
      app: 'renying',
      format: 'all-accounts-backup',
      version: 2,
      exportedAt: new Date().toISOString(),
      count: accounts.length,
      accounts: accounts
    };
    triggerDownload('renying-all-accounts-backup.json', JSON.stringify(payload, null, 2));
    return payload;
  }

  async function importAccountData(data) {
    if (!data || typeof data !== 'object') throw new Error('无效的存档文件数据');
    if (Array.isArray(data.owned) && !data.profile) data = { format: 'single-account', profile: data };
    if (data.format === 'single-account' && data.profile) {
      const sigState = await verifyProfileDigest(data);
      if (sigState === 'tampered') {
        throw new Error('⚠️ 存档校验和不匹配：该备份文件已被外部篡改');
      }
      const weakNote = sigState === 'weak' ? '旧版备份：只有墨锭与胜负经过校验' : '';
      const p = data.profile;
      const uid = (data.account && data.account.uid) || ('imported_' + Date.now());
      const name = (data.account && data.account.name) || p.name || '大侠';
      localStorage.setItem(profKey(uid), JSON.stringify(p));
      localStorage.setItem('renying-local-current', JSON.stringify({ uid, name, isCloud: false }));
      currentUser = { uid, name, displayName: name, isCloud: false };
      notifyAuthChange(currentUser);
      if (cloudActive()) {
        saveProfile(p, true);
      }
      return { uid, name, profile: p, note: weakNote };
    }
    throw new Error('不支持的文件格式');
  }

  async function promoteLocalToCloud(password) {
    const u = getUser();
    if (!u) throw new Error('当前未登录任何账号');
    if (u.isCloud && getToken()) return { success: true, alreadyCloud: true, uid: u.uid };

    const name = u.name;
    let localProf = null;
    try {
      localProf = readMirror(u.uid) || {};
    } catch (e) {}

    const res = await register(name, password, localProf && Object.keys(localProf).length ? localProf : null);
    return { success: true, uid: res.uid, name: res.name, isCloud: true };
  }

  function init() {
    migrateLegacyCache();
    dropDevSession();
    getUser();
    loadFlags();
    scheduleRefresh();
    upgradeLegacy();
  }
  function dropDevSession() {
    try {
      const cur = JSON.parse(localStorage.getItem('renying-local-current') || 'null');
      if (!cur || typeof cur !== 'object') return;
      if (cur.uid === 'dev_master' || (cur.isDevMaster && !cur.isCloud)) { localStorage.removeItem('renying-local-current'); return; }
      if ('isDevMaster' in cur) { delete cur.isDevMaster; localStorage.setItem('renying-local-current', JSON.stringify(cur)); }
    } catch (e) {}
    try { sessionStorage.removeItem('renying-dev-unlock'); } catch (e) {}
  }

// --- Module Execution ---
  dropDevSession();

  if (typeof window !== 'undefined') {
    window.CloudSave = {
      init,
      getConfig,
      setConfig,
      hasValidConfig,
      register,
      login,
      logout,
      onOtherTab,
      onAuthError,
      devices,
      logoutDevice,
      getUser,
      loadProfile,
      saveProfile,
      syncNow,
      pullNow,
      getSyncState,
      onSyncChange,
      onAuthChange,
      exportCurrentAccount,
      exportAllAccounts,
      importAccountData,
      leaderboard,
      tournaments,
      publishTournament,
      onProgress,
      loadFlags,
      flag,
      computeProfileDigest,
      verifyProfileDigest,
      toCloudData,
      mergeProfiles,
      promoteLocalToCloud,
      isCloudAvailable: () => true,
      getEndpoint,
      setEndpoint,
      worldToken: () => { const u = getUser(); return u && u.isCloud ? (getToken() || '') : ''; },
      econ,
      market,
      gboss,
      chron,
      saga,
      sagaMark,
      flushNow,
      acGet,
      acReport,
      ledgerSync,
      ledgerRevert,
      onLedger,
      onBeforeSync,
      inkGrantKey,
      inkGrantTake: grantTake
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
