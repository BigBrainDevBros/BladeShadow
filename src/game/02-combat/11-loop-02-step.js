/** @module src/game/02-combat/11-loop-02-step.js — 11 Loop 02 Step module. */

// --- Internal Helpers ---
function step() {
  if (M.mode === 'net' && NET.hold) return;
  if (REC.on && REC.kind === 'loc') REC.f++;
  if (REPLAY.on) REPLAY.f++;
  clock += STEP;
  if (M.mode === 'demo') { updateFX(STEP); return; }
  if (hitstop > 0) { hitstop -= STEP; if (!RESIM) updateFX(STEP * 0.3); return; }
  if (superFreeze > 0) {
    superFreeze -= STEP;
    rpPoint(); updateFighter(superOwner, foeOf(superOwner)); rpPost(); if (!RESIM) { animFighter(superOwner); updateFX(STEP); }
    return;
  }
  if (M.worldKey) worldKeyStep();
  if (M.mode === 'world') worldUpdate(); else if (!isClient()) updateMatch(); else M.t += STEP;
  const fs = allFighters();
  if (isMulti() && M.phase !== 'ko') {
    for (let i = 0; i < fs.length; i++) { const f = fs[i]; if (!f.hidden && f.hp > 0) foeOf(f); }
  }
  if (M.cmd) cmdTick();
  else if (typeof squadAutoTick === 'function') squadAutoTick();
  if (typeof teamAiTick === 'function') teamAiTick();
  if (!ROLL.on && !REPLAY.on) {
    for (let i = 0; i < fs.length; i++) { if (fs[i].ctrl === human[0]) { secretThink(fs[i]); if (typeof devAutoThink === 'function') devAutoThink(fs[i]); break; } }
  }
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i];
    if (!f.hidden && f.hp > 0 && f.ctrl && f.ctrl.think) {
      if (M.phase === 'ko') f.ctrl.clear();
      else f.ctrl.think(f, foeOf(f));
    }
  }
  rpPoint();
  const hasSpatial = typeof spatialInvalidate === 'function';
  if (hasSpatial) spatialInvalidate();
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i];
    if (f.hidden) continue;
    const ox = f.x;
    updateFighter(f, foeOf(f));
    if (hasSpatial && Math.abs(f.x - ox) > 24) spatialInvalidate();
  }
  if (isMulti() && !battleMapOn()) updateArena2v2(STEP);
  if (M.mode === 'train' && TRAIN.frameProbe && !RESIM) {
    const p = TRAIN.frameProbe, ready = f => f.state === 'idle' || f.state === 'walk' || f.state === 'air' || f.state === 'block';
    if (p.attacker === null && ready(A)) p.attacker = clock;
    if (p.defender === null && ready(B)) p.defender = clock;
    if (p.attacker !== null && p.defender !== null) { TRAIN.advantage = Math.round((p.defender - p.attacker) / STEP); TRAIN.frameProbe = null; }
  }
  mapTick(STEP);
  if (typeof tag3AssistTick === 'function') tag3AssistTick();
  if (typeof inkZoneTick === 'function') inkZoneTick();
  if (typeof replayTakeoverTick === 'function') replayTakeoverTick();
  if (M.mode !== 'train' && (M.phase === 'ko' || M.phase === 'end' || (isMulti() && M.phase === 'fight'))) {
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (!f.hidden && f.hp <= 0 && f.onGround() && f.state !== 'knockdown' && f.state !== 'launched') {
        f.state = 'knockdown'; f.t = 0; f.vx *= 0.5; f.invul = 99; f.move = null; f.skill = null; f.airRecover = false; f.escInvul = false;
      }
    }
  }
  rpPost();
  pushApart();
  if (hasSpatial) spatialInvalidate();
  if (!RESIM) { for (let i = 0; i < fs.length; i++) if (!fs[i].hidden) animFighter(fs[i]); }
  updateDecoys();
  cujuAimHook();
  updateProjs();
  cujuTick();
  if (typeof partyTick === 'function') partyTick();
  if (typeof bastionTick === 'function') bastionTick();
  if (typeof petTickAll === 'function') petTickAll();
  trSample();
  if (FOREST.on) forestUpdate();
  if (!RESIM) updateFX(STEP);
  if (!RESIM) {
    for (let i = 0; i < petals.length; i++) {
      const p = petals[i];
      p.x += (p.vx + Math.sin(clock + p.ph) * 20) * STEP; p.y += p.vy * STEP; p.r += STEP * 2;
      if (p.y > 30) { p.y = rand(-800, -500); p.x = rand(cam.x - 900, cam.x + 900); }
    }
    for (let i = 0; i < comboUI.length; i++) if (comboUI[i].t > 0) comboUI[i].t -= STEP;
  }
}

// --- Constants & State ---
const cam = { x: STAGE_W / 2, y: 0, zoom: 1, userZoom: 1, userZoomTarget: 1, userZoomT: 0 };
const CAM_USER_ZOOM_MIN = 0.55;
const CAM_USER_ZOOM_MAX = 1.85;

// --- Internal Helpers ---
function adjustCamZoom(delta) {
  const next = clamp((cam.userZoomTarget || 1) * (1 + delta), CAM_USER_ZOOM_MIN, CAM_USER_ZOOM_MAX);
  cam.userZoomTarget = Math.abs(next - 1) < 0.025 ? 1 : next;
  cam.userZoomT = 1.8;
}
function resetCamZoom(silent) {
  cam.userZoom = 1;
  cam.userZoomTarget = 1;
  cam.userZoomT = silent ? 0 : 1.2;
}

// --- Constants & State ---
let camPunch = { zoom: 0, x: STAGE_W / 2, y: 0, t: 0, maxT: 0 };
let camFocusPingT = 0;

// --- Internal Helpers ---
function camImpact(x, y, zoomBoost, duration) {
  if (isLargeTeam()) {
    if (x !== undefined && Math.abs(x - cam.x) > 420) return;
    zoomBoost = Math.min(zoomBoost * 0.25, 0.08);
    duration = Math.min(duration, 0.22);
  } else if (M.mode === 'watch2v2') {
    zoomBoost *= 0.6;
  }
  if (camPunch.t <= 0 || zoomBoost >= camPunch.zoom) {
    camPunch.zoom = zoomBoost;
    camPunch.x = x !== undefined ? x : cam.x;
    camPunch.y = y !== undefined ? y : 0;
    camPunch.t = duration;
    camPunch.maxT = duration;
  }
}

// --- Constants & State ---
let acc = 0, last = performance.now(), FPS = 0, fpsN = 0, fpsT = 0;
let lastDraw = 0, bgLast = 0;

// --- Internal Helpers ---
function updateAim() {
  for (let i = 0; i < human.length; i++) {
    const h = human[i];
    if (!h) continue;
    if (!SETTINGS.aim || M.mode === 'demo') h.held.aim = 0;
    else if (h.held.left && !h.held.right) h.held.aim = -1;
    else if (h.held.right && !h.held.left) h.held.aim = 1;
    else if (!h.held.aim) {
      const f = allFighters().find(x => x && x.ctrl === h);
      h.held.aim = (f && f.face) ? f.face : (i % 2 === 0 ? 1 : -1);
    }
  }
}
function faceDir(f, foe) {
  const h = f.ctrl && f.ctrl.held;
  const dir = h ? ((h.right ? 1 : 0) - (h.left ? 1 : 0)) : 0;
  const a = dir || (h && h.aim);
  const isLocHuman = human.includes(f.ctrl) || (REPLAY.on && REPLAY.kind === 'loc' && !!(f.ctrl && f.ctrl.net));
  const on = a && !h.down && (SETTINGS.aim || !isLocHuman);
  if (on) return a;
  if (h && !h.down && isLocHuman && SETTINGS.aim) return f.face;
  const dx = (cujuOn() && M.cuju && M.cuju.ball ? M.cuju.ball.x : foe.x) - f.x;
  return Math.abs(dx) > 3 ? (dx > 0 ? 1 : -1) : f.face;
}
function simTick(real) {
  if (ROLL.on && M.mode === 'net') return rollTick(real);
  if (slowmo > 0) slowmo -= real;
  if (REPLAY.on) return replayTick(real);
  if (trainingInspectTick(real)) return;
  acc += real * GAME_SPEED * (slowmo > 0 ? 0.28 : 1) * cineSpeed();
  if (acc > STEP * 5) acc = STEP * 5;
  let n = 0;
  while (acc >= STEP && n < 5) { step(); acc -= STEP; n++; }
  if (n >= 5) acc = 0;
}
function trainingInspectTick(real) {
  if (M.mode !== 'train') return false;
  if (TRAIN.inspectPaused) { TRAIN.inspectAcc = 0; acc = 0; return true; }
  const hz = Math.max(1, Math.min(120, Math.round(TRAIN.inspectHz || 120)));
  if (hz >= 120) { TRAIN.inspectAcc = 0; return false; }
  TRAIN.inspectAcc += real * hz;
  let n = 0;
  while (TRAIN.inspectAcc >= 1 && n < 5) { step(); TRAIN.inspectAcc -= 1; n++; }
  if (n >= 5) TRAIN.inspectAcc = 0;
  acc = 0;
  return true;
}
function backgroundLocalActive() {
  return SETTINGS.backgroundPlay === true && M.mode !== 'net' && M.mode !== 'demo' && !REPLAY.on && !isAiVsAi() && !paused && !EXT.on && !document.querySelector('.scr.on');
}

// --- Constants & State ---
let bgWorker = null, bgUrl = '';

// --- Internal Helpers ---
function bgWorkerSet(on) {
  if (!on) { if (bgWorker) { bgWorker.terminate(); bgWorker = null; } bgLast = 0; return; }
  if (bgWorker) return;
  try {
    bgUrl = bgUrl || URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},8)'], { type: 'text/javascript' }));
    bgWorker = new Worker(bgUrl);
    bgWorker.onmessage = () => {
      if (!document.hidden || (M.mode !== 'net' && !backgroundLocalActive())) { bgLast = 0; return; }
      const now = performance.now(), real = bgLast ? Math.min(0.05, (now - bgLast) / 1000) : 0; bgLast = now;
      if (real > 0 && !paused) { simTick(real); if (M.mode === 'net') netTick(real); }
    };
  } catch (e) { bgWorker = null; }
}

// --- Module Execution ---
document.addEventListener('visibilitychange', () => bgWorkerSet(document.hidden));
window.addEventListener('pagehide', () => {
  bgWorkerSet(false);
  if (bgUrl) { try { URL.revokeObjectURL(bgUrl); } catch (e) {} bgUrl = ''; }
});
if (document.hidden) bgWorkerSet(true);

// --- Constants & State ---
const EXT = { on: false, url: '' };

// --- Internal Helpers ---
function openQfx() {
  initAudio();
  if (!EXT.url) {
    const qfxEl = $id('qfxData'), raw = qfxEl ? qfxEl.textContent.trim() : '';
    if (raw) {
      const bin = atob(raw), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      EXT.url = URL.createObjectURL(new Blob([u8], { type: 'text/html;charset=utf-8' }));
    } else {
      EXT.url = 'assets/qingfengxing.html';
    }
  }
  const fr = $id('extFrame');
  const host = $id('extGame');
  host.classList.remove('hidden'); EXT.on = true;
  RYLoad.show(host, '正在载入青锋行');
  fr.onload = () => { RYLoad.hide(host); try { fr.focus(); fr.contentWindow.focus(); } catch (e) {} };
  fr.src = EXT.url;
  try { if (AC) AC.suspend(); } catch (e) {}
}
function closeQfx() {
  EXT.on = false; RYLoad.hide($id('extGame'), true); $id('extFrame').onload = null; $id('extFrame').src = 'about:blank'; $id('extGame').classList.add('hidden');
  try { if (AC) AC.resume(); } catch (e) {}
}

// --- Module Execution ---
$id('extBack').addEventListener('click', closeQfx);

