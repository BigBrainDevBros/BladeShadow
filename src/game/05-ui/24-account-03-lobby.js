/** @module src/game/05-ui/24-account-03-lobby.js — 24 Account 03 Lobby module. */

// --- Internal Helpers ---
function netStatus(t) { if ($id('netStatus')) $id('netStatus').textContent = t; }

// --- Module Execution ---
setTimeout(renderAcc, 0);

// --- Internal Helpers ---
function updateVerLine() {
  const el = $id('verLine');
  if (!el) return;
  const isEn = window.I18N && I18N.getLang() === 'en';
  const tag = TOY_BUILD ? (isEn ? ' Bilibili Edition' : ' B站版') : OFFLINE_BUILD ? (isEn ? ' Offline' : ' 离线版') : '';
  const pre = isEn ? `RenYing v${VERSION}${tag}　Created by: ` : `刃影 v${VERSION}${tag}　制作：`;
  const names = isEn ? 'Even, Luffy, Opus 5.5, Gemini 4 Argon' : 'Even、Luffy、Opus 5.5、Gemini 4 Argon';
  el.textContent = pre + names;
}

// --- Module Execution ---
updateVerLine();
if (OFFLINE_BUILD) { PROF.skins = Object.keys(SKINS); try { PROF.equip = JSON.parse(localStorage.getItem('renying-equip') || '{}'); } catch (e) {} }
document.body.classList.toggle('offline', OFFLINE_BUILD);
if (OFFLINE_BUILD) {
  const mp = $id('mPlay'); mp.className = 'mcard right'; mp.setAttribute('data-kb-default', '');
  $id('mMatch').removeAttribute('data-kb-default');
  mp.innerHTML = '<span class="mk">习武</span><span class="ms">对战电脑 · 闯关 · 车轮战 · 木人桩</span>';
  const ts = document.querySelector('#tutask .sub'); if (ts) ts.textContent = '一分钟学会基本招式，再去挑战电脑与闯关。';
}

// --- Internal Helpers ---
function updateNetDiagRtt(ms) {
  if (typeof ms !== 'number' || isNaN(ms)) return;
  const dot = $id('diagRttDot'), val = $id('diagRttVal');
  if (val) val.textContent = `${ms}ms`;
  if (dot) {
    dot.className = 'diag-dot' + (ms > 200 ? ' bad' : ms > 90 ? ' warn' : '');
  }
  const lping = $id('lobbyPingText');
  if (lping) {
    lping.textContent = `延迟 ${ms}ms`;
    lping.style.color = ms > 200 ? 'var(--cinnabar)' : ms > 90 ? 'var(--gold)' : 'var(--jade)';
  }
}

// --- Constants & State ---
let netSlowN = 0, netSlowTold = false;

// --- Internal Helpers ---
function updateNetDiagPath(kind, ms) {
  const el = $id('diagProtoVal');
  if (!kind) { netSlowN = 0; netSlowTold = false; if (el) el.textContent = 'WebRTC P2P'; return; }
  const name = kind === 'lan' ? '同一网络直连' : kind === 'relay' ? '中转' : '公网直连';
  if (el) el.textContent = ms > 0 ? `${name} · 网络 ${ms}ms` : name;
  netSlowN = ms >= 250 ? netSlowN + 1 : 0;
  if (netSlowN >= 2 && !netSlowTold) {
    netSlowTold = true;
    netStatus(`你们之间的网络本身来回就要 ${ms}ms，游戏自己只多几十毫秒。开着 VPN 或加速器的话，关掉或改成规则模式再试；离得很远、用手机热点也会慢`);
    toast(`网络本身就要 ${ms}ms，开着 VPN 或加速器的话关掉再试`);
  }
}

// --- Module Execution ---
window.updateNetDiagRtt = updateNetDiagRtt;

// --- Internal Helpers ---
function updateNetLobby(active, hostName, peerName, roomCode, peerReady) {
  const box = $id('netLobbyBox'), cols = $id('netCols');
  if (!box) return;
  if (!active) {
    box.classList.add('hidden');
    if (cols) cols.classList.remove('hidden');
    for (const btn of document.querySelectorAll('#lobbyModesSeg button')) btn.disabled = false;
    return;
  }
  box.classList.remove('hidden');
  if (cols) cols.classList.add('hidden');
  roomWrapShow();
  if ($id('lobbyRoomBadge')) $id('lobbyRoomBadge').textContent = `房间密令：${roomCode || '----'}`;
  if ($id('lobbyHostName')) $id('lobbyHostName').textContent = hostName || '擂主 (房主)';
  if ($id('lobbyPeerName')) $id('lobbyPeerName').textContent = peerName || (NET.role === 'host' ? '静候应战者入局…' : '正在连线…');
  if ($id('lobbyHostState')) $id('lobbyHostState').textContent = '● 设擂就绪';
  if ($id('lobbyPeerState')) {
    $id('lobbyPeerState').textContent = peerReady ? '● 应战就绪' : (NET.role === 'host' ? '○ 等待加入' : '○ 连接中');
    $id('lobbyPeerState').style.color = peerReady ? '#2bd49a' : 'var(--dim)';
  }
}

// --- Module Execution ---
window.updateNetLobby = updateNetLobby;

// --- Internal Helpers ---
function roomWrapShow() { const w = $id('roomWrap'); if (w) w.classList.remove('hidden'); }

const netTeamMutator = () => !NET.isRanked && ['normal', 'pp_cc', 'pp_pp', 'melee', 'ctf', 'quad', 'maps'].includes(netRoomMode) && teamMutator === 'mayhem' ? 'mayhem' : 'normal';

// --- Constants & State ---
let netRoomMode = 'normal';
let netTeamSize = 0;
const ROOM_TEAM_SIZES = {
  melee: [3, 5, 8, 10, 16],
  ctf: [2, 3, 5, 8, 10],
  quad: [2, 4, 5, 8],
};
const ROOM_RULE_NAMES = { normal: '3v3 车轮战', pp_cc: '2v2 · 两人打两电脑', pp_pp: '2v2 · 两人对两人', raid: '联机打魔首', chaos: '常规标准', mayhem: '通天神决', maps: '山河异境', cuju: '墨球蹴鞠', cuju2v2: '墨球蹴鞠 (2v2)', koth: '灵坛争锋', koth2v2: '灵坛争锋 (2v2)', party: '江湖百戏', bastion: '天枢守境', melee: '群雄会战', ctf: '夺旗争锋', quad: '四象争锋', tournament: '联机武林大会' };

// --- Internal Helpers ---
function roomRuleLabel(rule, sz) {
  const base = ROOM_RULE_NAMES[rule] || ROOM_RULE_NAMES.normal;
  const opts = ROOM_TEAM_SIZES[rule];
  if (!opts) return base;
  const n = opts.includes(sz) ? sz : (ROOM_MODES[rule]?.teamSize || opts[0]);
  return rule === 'quad' ? `${base} · ${n}v${n}v${n}v${n} (${n * 4}人)` : `${base} · ${n}v${n} (${n * 2}人)`;
}

// --- Constants & State ---
const lobbyModesSegEl = $id('lobbyModesSeg');

// --- Module Execution ---
if (lobbyModesSegEl) {
  lobbyModesSegEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b || !b.dataset.mode) return;
    if (NET.role === 'client') {   // 建房前谁都能选；进了房间只有房主能改
      toast('仅擂主可调整切磋模式');
      return;
    }
    setRoomModeUI(b.dataset.mode);
    if (NET.open && NET.role === 'host') send({ sys: 'room_rule', rule: netRoomMode, mut: netTeamMutator(), size: netTeamSize });
    toast(`已设定切磋规则：${roomRuleLabel(netRoomMode, netTeamSize)}`);
    SFX.slice();
  });
}

// --- Constants & State ---
const lobbyTeamSizeSegEl = $id('lobbyTeamSizeSeg');

// --- Module Execution ---
if (lobbyTeamSizeSegEl) {
  lobbyTeamSizeSegEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-rtsize]');
    if (!b || (NET.role === 'client' && NET.open)) return;
    const opts = ROOM_TEAM_SIZES[netRoomMode];
    if (!opts) return;
    const sz = +b.dataset.rtsize || opts[0];
    netTeamSize = opts.includes(sz) ? sz : opts[0];
    renderLobbyTeamSize();
    if ($id('roomRuleNow')) $id('roomRuleNow').textContent = roomRuleLabel(netRoomMode, netTeamSize);
    if (NET.open && NET.role === 'host') send({ sys: 'room_rule', rule: netRoomMode, mut: netTeamMutator(), size: netTeamSize });
    SFX.slice();
  });
}

// --- Internal Helpers ---
function renderLobbyTeamSize() {
  if (!lobbyTeamSizeSegEl) return;
  const opts = ROOM_TEAM_SIZES[netRoomMode];
  lobbyTeamSizeSegEl.hidden = !opts;
  if (!opts) { netTeamSize = 0; return; }
  if (!opts.includes(netTeamSize)) netTeamSize = ROOM_MODES[netRoomMode]?.teamSize || opts[0];
  const dis = NET.role === 'client' && NET.open;
  lobbyTeamSizeSegEl.innerHTML = opts.map(n => {
    const lbl = netRoomMode === 'quad' ? `${n}v${n}v${n}v${n} · ${n * 4}人` : `${n}v${n} · ${n * 2}人`;
    const sel = n === netTeamSize;
    return `<button class="ghost small${sel ? ' sel' : ''}" data-rtsize="${n}" type="button" aria-pressed="${sel}"${dis ? ' disabled' : ''}>${lbl}</button>`;
  }).join('');
}

function setRoomModeUI(rule, sizeOverride) {
  netRoomMode = ROOM_MODES[rule] ? rule : 'normal';
  const opts = ROOM_TEAM_SIZES[netRoomMode];
  if (opts) netTeamSize = opts.includes(sizeOverride) ? sizeOverride : (opts.includes(netTeamSize) ? netTeamSize : (ROOM_MODES[netRoomMode]?.teamSize || opts[0]));
  else netTeamSize = 0;
  if (lobbyModesSegEl) {
    for (const btn of lobbyModesSegEl.querySelectorAll('button')) {
      btn.classList.toggle('sel', btn.dataset.mode === netRoomMode);
      btn.setAttribute('aria-pressed', btn.dataset.mode === netRoomMode);
      btn.disabled = NET.role === 'client' && NET.open;
    }
  }
  renderLobbyTeamSize();
  if ($id('roomRuleNow')) $id('roomRuleNow').textContent = roomRuleLabel(netRoomMode, netTeamSize);
  if (netRoomMode !== 'normal' && $id('roomMore')) $id('roomMore').open = true;
  renderLobbyMaps();
  renderLobbyMutator();
}
function renderLobbyMutator() {
  const el = $id('lobbyMutator'); if (!el) return;
  el.hidden = NET.isRanked || !['normal', 'pp_cc', 'pp_pp', 'melee', 'ctf', 'quad', 'maps'].includes(netRoomMode);
  for (const b of el.querySelectorAll('button')) { b.disabled = NET.role === 'client' && NET.open; b.classList.toggle('sel', b.dataset.mut === netTeamMutator()); b.setAttribute('aria-pressed', String(b.dataset.mut === netTeamMutator())); }
}

// --- Module Execution ---
if ($id('lobbyMutator')) $id('lobbyMutator').addEventListener('click', e => {
  const b = e.target.closest('button[data-mut]'); if (!b || (NET.role === 'client' && NET.open)) return;
  teamMutator = b.dataset.mut === 'mayhem' ? 'mayhem' : 'normal';
  renderLobbyMutator(); if (NET.open && NET.role === 'host') send({ sys: 'room_rule', rule: netRoomMode, mut: netTeamMutator(), size: netTeamSize });
});

// --- Constants & State ---
const NET_MAPV = { host: null, client: null };

// --- Internal Helpers ---
const netMapVotes = () => !NET.isRanked && (netRoomMode === 'normal' || netRoomMode === 'maps') ? [NET_MAPV.host, NET_MAPV.client] : undefined;
function netMapVoteSend() {
  NET_MAPV[NET.role === 'client' ? 'client' : 'host'] = mapVote;
  if (NET.open) send({ sys: 'map_vote', v: mapVote });
}
function netMapVoteRecv(v) {
  NET_MAPV[NET.role === 'client' ? 'host' : 'client'] = MAPS[v] ? v : null;
  renderLobbyMaps();
}
function renderLobbyMaps() {
  const wrap = $id('lobbyMapVote');
  if (!wrap) return;
  const on = !NET.isRanked && (netRoomMode === 'normal' || netRoomMode === 'maps');
  wrap.classList.toggle('hidden', !on);
  if (!on) return;
  NET_MAPV[NET.role === 'client' ? 'client' : 'host'] = mapVote;
  mapVoteCards($id('lobbyMapCards'), [NET_MAPV.host, NET_MAPV.client], mapVote, id => { setMapVote(mapVote === id ? null : id); netMapVoteSend(); renderLobbyMaps(); });
  const random = $id('lobbyMapRandom');
  if (random) random.setAttribute('aria-pressed', String(!mapVote));
}

// --- Module Execution ---
if ($id('lobbyCancelBtn')) $id('lobbyCancelBtn').addEventListener('click', () => {
  netLeave();
  updateNetLobby(false);
  netStatus('已退出武林擂台');
});

// --- Internal Helpers ---
function copyRoomInvite() {
  const code = (NET.code || ($id('roomCode') && $id('roomCode').textContent) || '').trim();
  if (!code) return;
  const isWeb = /^https?:$/.test(location.protocol);
  const link = isWeb ? (location.origin + location.pathname + '?room=' + code) : '';
  const text = link ? `【刃影 · 月下一决】房间码：${code}\n点此链接直接入局：${link}` : code;
  const doFeedback = (ok) => {
    const btn = $id('copyCodeBtn');
    if (btn) {
      const orig = btn.dataset.orig || (btn.dataset.orig = btn.textContent);
      btn.textContent = ok ? '已复制房间码与链接！' : '复制失败，请手动记下';
      btn.style.color = ok ? 'var(--jade)' : 'var(--cinnabar)';
      btn.style.borderColor = ok ? 'var(--jade)' : 'var(--cinnabar)';
      setTimeout(() => {
        btn.textContent = orig;
        btn.style.color = '';
        btn.style.borderColor = '';
      }, 1800);
    }
    netStatus(ok ? '已复制！把 4 位房间码或链接发给同学，静候他入局' : '复制失败，房间码为：' + code);
  };
  const fallbackCopy = (txt) => {
    try {
      const t = document.createElement('textarea');
      t.value = txt; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      const res = document.execCommand('copy');
      document.body.removeChild(t);
      return res;
    } catch (e) { return false; }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => doFeedback(true)).catch(() => {
      fallbackCopy(text) ? doFeedback(true) : doFeedback(false);
    });
  } else {
    fallbackCopy(text) ? doFeedback(true) : doFeedback(false);
  }
}

// --- Module Execution ---
if ($id('copyCodeBtn')) $id('copyCodeBtn').addEventListener('click', copyRoomInvite);
if ($id('roomCode')) $id('roomCode').addEventListener('click', copyRoomInvite);
$id('hostBtn').addEventListener('click', () => { initAudio(); roomWrapShow(); netConnect(true); });

// --- Constants & State ---
let mmKind = null;

// --- Internal Helpers ---
function mmUI(kind) {
  mmKind = kind || null;
  const box = $id('mmSearch');
  if (!box) return;
  box.classList.toggle('hidden', !kind);
  if ($id('mmRankBtn')) {
    $id('mmRankBtn').textContent = kind === 'ranked' ? '排位中…' : '开始排位';
    $id('mmRankBtn').disabled = !!kind;
  }
  if ($id('mmRankCard')) $id('mmRankCard').classList.toggle('searching', kind === 'ranked');
  const tp = document.querySelector('#topNav .tn-play');
  if (tp) { tp.classList.toggle('searching', !!kind); tp.textContent = kind ? '排位中' : '对战'; }
  if (kind) {
    $id('mmSearchTitle').textContent = '排位赛 · 正在寻找真实对手';
    mmTick();
  }
}
function mmTick() {
  if (!mmKind || typeof MM === 'undefined' || !MM.on) return;
  const t = Math.floor((Date.now() - MM.t0) / 1000);
  let sub = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  if (mmKind === 'ranked') {
    const span = mmSpan(), L = RK_TIERS.map(x => x.l), b = MM.band;
    const lo = L[Math.max(0, b - span)], hi = L[Math.min(4, b + span)];
    sub += ` · 匹配范围 ${lo === hi ? lo + ' 段' : lo + '–' + hi + ' 段'}`;
  }
  $id('mmSearchSub').textContent = sub;
}

// --- Module Execution ---
setInterval(mmTick, 1000);
setInterval(() => { if ($id('netp').classList.contains('on') && !mmKind) renderLobby(); }, 30000);

// --- Internal Helpers ---
function mmGo(kind) {
  if (kind !== 'ranked') { toast('已移除快速匹配，请使用排位赛或好友约战'); return; }
  initAudio();
  if (!rkOwner()) { netStatus('排位赛需先登录（右上角）'); toast('排位赛需先登录'); return; }
  rkCheckPending();
  STATQ.queueStarted = Date.now();
  mmStart('ranked');
  netStatus(`排位赛：${rkLabel()}`);
}

// --- Module Execution ---
if ($id('mmRankBtn')) $id('mmRankBtn').addEventListener('click', () => mmGo('ranked'));
$id('mmCancelBtn').addEventListener('click', () => { statQueueResult(false); netReset(); netStatus('已取消'); });
$id('mmRankInfoBtn').addEventListener('click', () => {
  renderRankInfo();
  const sea = rkSeason();
  $id('rkInfoSeason').textContent = sea.pre ? `季前赛 · 第一赛季 10 月 22 日开启` : `${SEASON.name} · ${SEASON.span}${sea.over ? ' · 已结束' : ' · 剩余 ' + fmtLeft(sea.left)}`;
  if (typeof openUiModal === 'function') openUiModal('rkInfo');
  else $id('rkInfo').classList.remove('hidden');
});
$id('rkInfoClose').addEventListener('click', () => {
  if (typeof closeUiModal === 'function') closeUiModal('rkInfo');
  else $id('rkInfo').classList.add('hidden');
});
setTimeout(() => { try { rkCheckPending(); } catch (e) {} }, 2500);

// --- Constants & State ---
const PRES = { sid: '', srv: null, at: 0, busy: false, fail: 0, last: 0, timer: 0, again: false, burst: 0 };

// --- Internal Helpers ---
function presSid() {
  if (PRES.sid) return PRES.sid;
  try { PRES.sid = sessionStorage.getItem('renying-presence-sid') || ''; } catch (e) {}
  if (!/^[a-z0-9]{12,40}$/.test(PRES.sid)) {
    PRES.sid = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
    try { sessionStorage.setItem('renying-presence-sid', PRES.sid); } catch (e) {}
  }
  return PRES.sid;
}
function presRotateSid() {
  PRES.sid = '';
  try { sessionStorage.removeItem('renying-presence-sid'); } catch (e) {}
  return presSid();
}
const presUrl = () => (window.CloudSave && CloudSave.getEndpoint ? CloudSave.getEndpoint() : '') + '/api/presence';
const presState = () => (M.mode !== 'demo' && M.phase !== 'end') ? 'match' : (mmKind ? 'queue' : 'menu');
const presLive = () => typeof SOC !== 'undefined' && SOC.state === 'on';
function presGap() {
  const srvMs = PRES.srv && Number.isFinite(+PRES.srv.every) ? Math.max(15000, Math.min(120000, +PRES.srv.every * 1000)) : 45000;
  if (typeof document !== 'undefined' && document.hidden) return Math.max(60000, srvMs);
  if (PRES.fail >= 3) return 60000;
  if (presLive()) return Math.max(45000, srvMs);
  return srvMs;
}
function presSchedule(ms) { clearTimeout(PRES.timer); PRES.timer = setTimeout(() => presBeat(), ms); }
async function presBeat(again) {
  if (PRES.busy) { PRES.again = true; return; }
  PRES.busy = true; PRES.last = Date.now();
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const cut = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) {} }, 8000) : 0;
  let rotate = false;
  try {
    const r = await fetch(presUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sid: presSid(), st: presState() }), signal: ctl ? ctl.signal : undefined });
    const d = await r.json().catch(() => null);
    if (r.ok && d && typeof d.online === 'number') {
      PRES.srv = d; PRES.at = Date.now(); PRES.fail = 0;
    }
    else if (d && !d.ok && d.error === 'sid 不对') rotate = true;
    else PRES.fail++;
  } catch (e) { PRES.fail++; }
  clearTimeout(cut);
  PRES.busy = false;
  if (rotate && !again) { presRotateSid(); return presBeat(true); }
  refreshOnline();
  if (PRES.again) { PRES.again = false; presSchedule(500); } else presSchedule(presGap());
}
function presKick() {
  if (PRES.busy) { PRES.again = true; return; }
  const wait = 5000 - (Date.now() - PRES.last);
  if (wait > 0) { presSchedule(wait); return; }
  presBeat();
}
function presBye() {
  try { if (navigator.sendBeacon) navigator.sendBeacon(presUrl(), new Blob([JSON.stringify({ sid: presSid(), bye: true })], { type: 'text/plain' })); } catch (e) {}
}

// --- Module Execution ---
window.addEventListener('pagehide', presBye);

// --- Constants & State ---
const STATQ = { q: [], timer: 0, skip: false, match: null, queueStarted: 0, reviewVote: '' };

// --- Internal Helpers ---
function statId() {
  let id = '';
  try { id = localStorage.getItem('renying-anon-id') || ''; } catch (e) {}
  if (!/^[a-z0-9]{12,40}$/.test(id)) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
    try { localStorage.setItem('renying-anon-id', id); } catch (e) {}
  }
  return id;
}
const statUrl = () => (window.CloudSave && CloudSave.getEndpoint ? CloudSave.getEndpoint() : '') + '/api/stats';
const statOn = () => !OFFLINE_BUILD && SETTINGS.stats !== false && !!(window.CloudSave && CloudSave.getEndpoint && CloudSave.getEndpoint());
function statEv(k) {
  if (!statOn()) return;
  STATQ.q.push(k);
  if (STATQ.q.length >= 20) statFlush();
  else if (!STATQ.timer) STATQ.timer = setTimeout(statFlush, 15000);
}
function statFlush(beacon) {
  clearTimeout(STATQ.timer); STATQ.timer = 0;
  if (!STATQ.q.length || !statOn()) { STATQ.q.length = 0; return; }
  const body = JSON.stringify({ vid: statId(), ev: STATQ.q.splice(0, 30) });
  try {
    if (beacon && navigator.sendBeacon) navigator.sendBeacon(statUrl(), new Blob([body], { type: 'text/plain' }));
    else fetch(statUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body, keepalive: true }).catch(() => {});
  } catch (e) {}
}
function statMode() {
  let k = M.mode;
  if (k === 'net' && NET.isRanked) k = 'netrk';
  else if (k === 'cpu' && typeof FOREST !== 'undefined' && FOREST.on) k = 'stage';
  return k;
}
function statBucket(seconds) { return seconds < 30 ? '0' : seconds < 60 ? '1' : seconds < 120 ? '2' : seconds < 240 ? '3' : '4'; }
function statMatch() {
  if (typeof RESIM !== 'undefined' && RESIM) return;
  if (STATQ.skip || M.mode === 'demo' || TUT || M.round !== 1 || M.wins[0] || M.wins[1]) return;
  const k = statMode();
  if (STATQ.match && STATQ.match.mode === k) return;
  STATQ.disconnected = false;
  if (STATQ.lastEnd && STATQ.lastEnd.mode === k && Date.now() - STATQ.lastEnd.at < 120000) statEv('rematch');
  STATQ.reviewVote = '';
  const ci = (M.ch || [])[typeof localIdx === 'function' ? localIdx() : 0] || 0;
  STATQ.match = { mode: k, at: Date.now(), hero: CHARS[ci] && CHARS[ci].id || '', map: M.map || '' };
  statEv('m:' + k);
  if (STATQ.queueStarted) statQueueResult(true);
}
function statQueueResult(found) {
  if (!STATQ.queueStarted) return;
  const seconds = Math.max(0, (Date.now() - STATQ.queueStarted) / 1000);
  statEv(`queue:${statBucket(seconds)}`);
  if (!found) statEv('queue:cancel');
  STATQ.queueStarted = 0;
}
function statMatchEnd(winner) {
  const run = STATQ.match; if (!run) return;
  STATQ.match = null;
  const seconds = Math.max(0, (Date.now() - run.at) / 1000), mode = run.mode;
  STATQ.lastEnd = { mode, at: Date.now() };
  let side = typeof localTeam === 'function' ? localTeam() : (typeof localIdx === 'function' ? localIdx() : 0);
  if (M.mode !== 'net' && !M.four && !M.raid && typeof localIdx === 'function') side = localIdx();
  const result = winner < 0 ? 'd' : winner === side ? 'w' : 'l';
  statEv(`out:${mode}:${result}`); statEv(`dur:${mode}:${statBucket(seconds)}`);
  if (run.hero) statEv(`h:${run.hero}:${result}`);
  if (run.map) statEv(`map:${run.map}:${result}`);
}
function statMatchQuit() {
  const run = STATQ.match; if (!run) return;
  STATQ.match = null;
  const seconds = Math.max(0, (Date.now() - run.at) / 1000);
  statEv(`quit:${run.mode}`); statEv(`dur:${run.mode}:${statBucket(seconds)}`);
}

// --- Constants & State ---
const AIQ_KEY = 'renying-ai-match-queue', AIQ_MAX = 30;

// --- Internal Helpers ---
const aiTrainOn = () => !OFFLINE_BUILD && SETTINGS.aiTraining !== false && !!(window.CloudSave && CloudSave.getEndpoint && CloudSave.getEndpoint());
const aiTrainUrl = () => (window.CloudSave && CloudSave.getEndpoint ? CloudSave.getEndpoint() : '') + '/api/ai-training';
function aiTrainQueue() { try { const q = JSON.parse(localStorage.getItem(AIQ_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
function aiTrainClearQueue() { try { localStorage.removeItem(AIQ_KEY); } catch (e) {} }
function aiTrainMatch(m, modeOverride) {
  if (!aiTrainOn() || !m || !Array.isArray(m.tr) || !m.tr.length || m.w === undefined || m.mode === 'demo' || m.mode === 'train') return;
  const matches = Array.isArray(m.segments) && m.segments.length ? m.segments : [m], q = aiTrainQueue();
  for (const part of matches) {
    if (!part || !Array.isArray(part.tr) || !part.tr.length || part.w === undefined) continue;
    let episodes;
    try { episodes = trEpisodes(part); } catch (e) { continue; }
    for (const episode of episodes) {
      const rows = episode.rows.map(x => ({ hero: x.hero, s: x.s, a: x.a, r: x.r, done: x.done ? 1 : 0 }));
      if (!rows.length) continue;
      const result = part.w === -1 ? -1 : episode.side ? 1 - part.w : part.w;
      q.push({ id: crypto.randomUUID(), mode: String(modeOverride || part.mode || m.mode || 'cpu'), result, rows });
    }
  }
  if (!q.length) return;
  try { localStorage.setItem(AIQ_KEY, JSON.stringify(q.slice(-AIQ_MAX))); } catch (e) { return; }
  aiTrainFlush();
}

// --- Constants & State ---
let aiTrainBusy = false;

// --- Internal Helpers ---
async function aiTrainFlush() {
  if (aiTrainBusy || !aiTrainOn() || !navigator.onLine) return;
  aiTrainBusy = true;
  try {
    let q = aiTrainQueue();
    while (q.length && aiTrainOn() && navigator.onLine) {
      const r = await fetch(aiTrainUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(q[0]), keepalive: true });
      if (!r.ok) break;
      const ack = await r.json();
      if (!ack || !ack.ok || ack.limited) break;
      q.shift();
      try { localStorage.setItem(AIQ_KEY, JSON.stringify(q)); } catch (e) { break; }
    }
  } catch (e) {} finally { aiTrainBusy = false; }
}

// --- Module Execution ---
window.addEventListener('online', aiTrainFlush);
setTimeout(aiTrainFlush, 5000);
setInterval(aiTrainFlush, 60000);
window.addEventListener('pagehide', () => statFlush(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) statFlush(true); });
setTimeout(() => { statEv('open'); statFlush(); }, 3000);

// --- Internal Helpers ---
function onlineNow() {
  const fresh = PRES.srv && Date.now() - PRES.at < 120e3 && PRES.fail < 2 && !(typeof navigator !== 'undefined' && navigator.onLine === false);
  if (!fresh) return null;
  const hall = (typeof SOC !== 'undefined' && SOC.online) ? SOC.online.length : 0;
  const s = PRES.srv;
  return { total: Math.max(s.online || 0, hall), playing: s.playing || 0, waiting: s.waiting || 0 };
}
function refreshOnline() {
  const o = onlineNow(), set = (id, t) => { const el = $id(id); if (el && el.textContent !== t) el.textContent = t; };
  const pill = $id('homeOnlinePill'); if (pill) pill.classList.toggle('online-unknown', !o);
  if (!o) {
    set('netOnlineOverview', '在线人数未知 · 连不上服务器');
    set('homeOnlineCount', '全服在线人数未知');
    return;
  }
  const parts = [`对局中 ${o.playing} 人`]; if (o.waiting) parts.push(`匹配中 ${o.waiting} 人`);
  set('netOnlineOverview', `${o.total} 人在线 · ` + parts.join(' · '));
  set('homeOnlineCount', `全服 ${o.total} 人在线`);
  const others = o.waiting - (mmKind ? 1 : 0);
  const card = $id('mMatch'), ms = card && card.querySelector('.ms');
  if (card) card.classList.toggle('mm-hot', others > 0);
  if (ms) set2(ms, others > 0 ? '有人正在排位等对手 · 现在点就能开打' : '3v3 车轮战 · 排位与好友约战');
}
function set2(el, t) { if (el.textContent !== t && el.textContent !== (window.t ? window.t(t) : t)) el.textContent = t; }

// --- Module Execution ---
setInterval(refreshOnline, 1000);
setTimeout(refreshOnline, 300);
setTimeout(() => presBeat(), 1200);

// --- Constants & State ---
let presSt = '';

// --- Module Execution ---
setInterval(() => { const st = presState(); if (st !== presSt) { presSt = st; presKick(); } }, 2000);
['focus', 'pageshow', 'online'].forEach(ev => window.addEventListener(ev, () => { presKick(); refreshOnline(); }));
window.addEventListener('offline', refreshOnline);
document.addEventListener('visibilitychange', () => { if (!document.hidden) presKick(); else presSchedule(presGap()); refreshOnline(); });

// --- Internal Helpers ---
function joinByCode() {
  initAudio();
  const code = $id('codeIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  roomWrapShow();
  if (code.length !== 4) return netStatus('房间码是 4 位');
  netConnect(false, code);
}
function spectateByCode() {
  initAudio();
  const code = $id('codeIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  roomWrapShow();
  if (code.length !== 4) return netStatus('房间码是 4 位');
  if (typeof netSpectateP2P === 'function') netSpectateP2P(code);
}

// --- Module Execution ---
$id('joinBtn').addEventListener('click', joinByCode);
if ($id('specJoinBtn')) $id('specJoinBtn').addEventListener('click', spectateByCode);
$id('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') joinByCode(); });

// --- Internal Helpers ---
function checkUrlRoom() {
  try {
    const p = new URLSearchParams(location.search);
    const rm = (p.get('room') || p.get('code') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (p.has('room') || p.has('code')) {   // 邀请码只用一次：从地址栏拿掉，刷新页面就不会再去加入已经散掉的房间
      p.delete('room'); p.delete('code');
      const qs = p.toString();
      try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) {}
    }
    if (rm.length === 4) {
      if ($id('codeIn')) $id('codeIn').value = rm;
      openScreen('netp');
      netStatus(`检测到邀请房间码 ${rm}，正在自动加入…`);
      setTimeout(() => {
        if ($id('codeIn') && $id('codeIn').value === rm && !NET.open && !(typeof p2pActive === 'function' && p2pActive())) {
          joinByCode();
        }
      }, 600);
    }
  } catch (e) {}
}

// --- Module Execution ---
setTimeout(checkUrlRoom, 300);

if ($id('lobbyMapRandom')) $id('lobbyMapRandom').addEventListener('click', () => { setMapVote(null); netMapVoteSend(); renderLobbyMaps(); });
