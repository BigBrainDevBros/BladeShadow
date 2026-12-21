/** @module src/game/02-combat/03-skills/00-core.js — 00 Core module. */

// --- Constants & State ---
const SD_SPD = 3525, SD_TURN = 20, SD_DRIFT_MAX = 360, SD_DRIFT_SPD = 1900;
const SD_OVER_VX = 1450, SD_OVER_VY = -950, SD_OVER_G = 3800, SD_OVER_ROOM = 170;

// --- Internal Helpers ---
function sdTarget(f, foe) {   // 多人模式追二维距离最近且存活的对手
  if (typeof isMulti === 'function' && isMulti()) {
    let best = null, bd = Infinity;
    for (const o of foesOf(f)) { if (!o || o.hidden || o.hp <= 0) continue; const d = Math.hypot(o.x - f.x, o.y - f.y); if (d < bd) { bd = d; best = o; } }
    if (best) return best;
  }
  return foe || (typeof foeOf === 'function' ? foeOf(f) : null);
}
const sdAim = (f, t) => Math.atan2(t.y - f.y, t.x - f.x);
function addNeedleMark(target, count = 1) {
  if (!target || target.hp <= 0) return;
  target.needleMark = Math.min(5, (target.needleMark || 0) + count);
  target.needleMarkT = 5.0;
  if (!RESIM) {
    ring(target.x, target.y - 50, 60, '235,110,210', 0.25);
    addP({ type: 'text', text: `✦ 雀芒印记 (${Math.round(target.needleMark)}/5)`, x: target.x, y: target.y - 100, life: 0.8, max: 0.8, rgb: '235,110,210' });
  }
}

// --- Constants & State ---
const MAG = { plusDmg: 1.9, plusKb: [300, -620], minusDmg: 0.62, pullK: 2.6e6, pullMax: 320, chainCap: 15, capStun: 0.3, demagRest: 1.0,
  rPlusDir: 1, rPlusR: 175, rPlusDmg: 80, rPlusKb: [360, 900], rMinusRange: 620, rMinusDmg: 16, rMinusStun: 0.5, rMinusK: 6.4e7, rMinusV: [1100, 2600], rMinusTime: 0.4 };

// --- Internal Helpers ---
const magRGB = pol => pol > 0 ? '255,96,84' : '96,156,255';
const magName = pol => pol > 0 ? '⊕ 正极' : '⊖ 负极';
const magForce = (k, d, lo, hi) => clamp(k / Math.max(40, d) ** 2, lo, hi);
function magHit(att, def, m) {
  if (att.pol > 0) {
    const light = /^l\d/.test(m.name || '');
    return light ? { ...m, dmg: m.dmg * MAG.plusDmg, launch: true, kb: MAG.plusKb, big: true } : { ...m, dmg: m.dmg * MAG.plusDmg };
  }
  if (m.launch || m.spike || m.knock) return { ...m, dmg: m.dmg * MAG.minusDmg };
  att.mT = 0;
  if (att.mChain >= MAG.chainCap) return { ...m, dmg: m.dmg * MAG.minusDmg, kb: [220, 0], stun: m.stun * MAG.capStun };
  att.mChain = (att.mChain || 0) + 1;
  if (att.mChain === MAG.chainCap) {
    addP({ type: 'text', text: '消磁', x: att.x, y: att.y - 125, life: 0.8, max: 0.8, rgb: '200,210,230' });
    ring(att.x, att.y - 60, 70, '200,210,230', 0.3);
    return { ...m, dmg: m.dmg * MAG.minusDmg, kb: [220, 0], stun: m.stun * MAG.capStun };
  }
  const dist = Math.abs(att.x - def.x);
  for (let k = 0; k < 3; k++) addP({ type: 'spark', x: def.x, y: def.y - 60 + rand(-25, 25), vx: Math.sign(att.x - def.x) * rand(160, 320), vy: rand(-30, 30), rgb: magRGB(-1), life: 0.22, max: 0.22, w: 1.6 });
  return { ...m, dmg: m.dmg * MAG.minusDmg, kb: [dist > 58 ? -magForce(MAG.pullK, dist, 60, MAG.pullMax) : 0, 0] };
}
function magMove(tg, x) {
  const cl = (mapNow() || {}).cliff;
  tg.x = x;
  if (cl) mapEdge(tg, cl); else tg.x = clamp(tg.x, WALL, STAGE_W - WALL);
}
function magRelease(f) {
  const S = f.sw; f.sw = null;
  if (S && S.hit) { const v = fighterByIdx(S.v); if (v.state === 'held') toNeutral(v); }
}
function magTick(f) {
  if (f.magTg >= 0 && !(f.state === 'skill' && f.skill === 'magfield')) {   // 吸人吸到一半被打断：把人放开
    const tg = fighterByIdx(f.magTg); f.magTg = -1;
    if (tg.state === 'held') toNeutral(tg);
  }
  if (f.sw && f.state !== 'special') magRelease(f);
  if (f.polT > 0) f.polT = Math.max(0, f.polT - STEP);
  if (f.mChain > 0) { f.mT = (f.mT || 0) + STEP; if (f.mT >= MAG.demagRest) { f.mChain = 0; f.mT = 0; } }
}

// --- Constants & State ---
const SKILLS = {};
const COUNTER = { dmg: 95, kb: [440, -820], stun: 1.05, hs: 0.2, launch: true, big: true, unblockable: true, noScale: true };

