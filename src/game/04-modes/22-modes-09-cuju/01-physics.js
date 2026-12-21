/** @module src/game/04-modes/22-modes-09-cuju/01-physics.js — 01 Physics module. */

// --- Constants & State ---
const CUJU = {
  W: 2400,          // 球场宽度（含两边的墙）
  R: 24,            // 墨球默认半径
  G: 1500,          // 墨球的重力，比侠客轻一些，飘得更久
  GD: 110,          // 球门进深：墙到门柱的距离
  GH: 190,          // 球门高度（横梁下沿），比侠客高一截，跳起来够得着
  BAR: 14,          // 横梁厚度
  target: 3,        // 默认先进几球获胜
  time: 150,        // 一局多少秒
  pause: 2.2,       // 进球后停多久再开球
  floorE: 0.58,     // 落地弹性（速度自适应：高速弹跳脆，低速平滑贴地不抖动）
  wallE: 0.66,      // 撞墙弹性
  barE: 0.64,       // 撞横梁弹性
  maxV: 2300,       // 墨球最快速度
  roll: 1.6,        // 地上滚动的阻力：越大停得越快（轻击一脚大约滚四五百）
  airLin: 0.24,     // 线性空气阻力
  airQuad: 0.00009, // 二次气动阻力（高速下形成自然弧线）
  magnus: 0.00024,  // 二维马格努斯旋球偏移系数
  friction: 0.34,   // 触地/撞墙切向摩擦与自旋扭矩耦合系数
  restV: 115,       // 低速休眠弹跳阈值（消除贴地微抖）
  sleepV: 14,       // 静止吸附阈值
  ceil: -1150,      // 天顶
};
const CUJU_CHAOS_LIST = [
  { id: 'big', name: '巨型墨球' },
  { id: 'lowg', name: '轻功低重' },
  { id: 'fire', name: '烈焰疾球' },
  { id: 'fastmeter', name: '双倍蓄气' },
];

// --- Internal Helpers ---
const cujuOn = () => M.mode === 'cuju' || !!(typeof netRoom === 'function' && netRoom() && netRoom().rule === 'cuju');
const cujuBall = () => (M.cuju && M.cuju.ball) || null;
const cujuTarget = () => (M.cuju && M.cuju.target) || M.cujuTarget || CUJU.target;
const cujuBallR = () => (M.cuju && M.cuju.chaos === 'big' ? 36 : CUJU.R);
const cujuSide = f => (f && f.idx % 2) || 0;
const cujuAttackDir = f => cujuSide(f) === 0 ? 1 : -1;
const cujuFighters = () => (typeof allFighters === 'function' ? allFighters() : [A, B]);

// --- Constants & State ---
const CUJU_TRAIL = [];

// --- Internal Helpers ---
function cujuNewBall() {
  return { x: STAGE_W / 2, y: -320, vx: 0, vy: 0, spin: 0, spinV: 0, iced: 0, last: -1, cd: [0, 0, 0, 0], held: 0, resting: false };
}
function cujuPickChaos() {
  if (!M.cuju || !M.cujuChaos) return;
  const idx = (Math.abs((M.cuju.score[0] + M.cuju.score[1] + Math.round(M.timer || 0)) * 7 + (M.cuju.touches[0] || 0)) % CUJU_CHAOS_LIST.length);
  const chosen = CUJU_CHAOS_LIST[idx];
  M.cuju.chaos = chosen.id;
  M.cuju.chaosT = 25;
  if (!RESIM) say(`球场异象 · ${chosen.name}`, 1.4, 'big');
}
function cujuRoundInit() {
  const target = M.cujuTarget || CUJU.target;
  if (!M.cuju) {
    M.cuju = {
      score: [0, 0], pause: 0, golden: false, target,
      touches: [0, 0, 0, 0], shots: [0, 0], saves: [0, 0],
      topSpeed: 0, lastGoalSpeed: 0, netRipple: [0, 0],
      lastGoal: -1, kick: 0, chaos: null, chaosT: 0,
    };
  }
  M.cuju.ball = cujuNewBall();
  M.cuju.pause = 0;
  if (is2v2()) {
    A.x = STAGE_W / 2 - 420; A.face = 1;
    C.x = STAGE_W / 2 - 220; C.face = 1;
    B.x = STAGE_W / 2 + 220; B.face = -1;
    D.x = STAGE_W / 2 + 420; D.face = -1;
  } else {
    A.x = STAGE_W / 2 - 300; A.face = 1;
    B.x = STAGE_W / 2 + 300; B.face = -1;
  }
  M.timer = M.cuju.golden ? 0 : CUJU.time;
  CUJU_TRAIL.length = 0;
  if (M.cujuChaos) cujuPickChaos();
}
function cujuKickoff() {
  const cj = M.cuju;
  const spots = is2v2()
    ? [[A, STAGE_W / 2 - 420, 1], [C, STAGE_W / 2 - 220, 1], [B, STAGE_W / 2 + 220, -1], [D, STAGE_W / 2 + 420, -1]]
    : [[A, STAGE_W / 2 - 300, 1], [B, STAGE_W / 2 + 300, -1]];
  for (const [f, x, face] of spots) {
    if (!f || f.hidden) continue;
    const keep = { meter: f.meter, pol: f.pol, skillCD: f.skillCD, skill2CD: f.skill2CD, breakCD: f.breakCD, drunk: f.drunk, ink: f.ink, fu: f.fu, notes: f.notes };
    f.reset(x); Object.assign(f, keep); f.face = face;
    if (f.ctrl && f.ctrl.clear) f.ctrl.clear();
  }
  projs.length = 0; decoys.length = 0;
  cj.ball = cujuNewBall();
  cj.pause = 0; cj.kick = 0.6;
  CUJU_TRAIL.length = 0;
  if (!RESIM) { ring(STAGE_W / 2, -320, 80, '233,196,106', 0.4); SFX.gong(); }
}

function cujuHit(f, hb, m) {
  if (!cujuOn() || !M.cuju || M.cuju.pause > 0 || M.phase !== 'fight') return false;
  const b = M.cuju.ball, R = cujuBallR();
  if (!b || b.cd[f.idx] > 0 || !overlap(hb, [b.x - R, b.y - R, b.x + R, b.y + R])) return false;
  const dir = m.dir || f.face || 1;
  const kb = m.kb || [0, 0], dmg = m.dmg || 10;
  const fireMul = M.cuju.chaos === 'fire' ? 1.18 : 1;
  let power = (330 + Math.abs(kb[0]) * 0.85 + dmg * 10) * fireMul;
  if (m.ult) power *= 1.25;
  let vy = kb[1] > 0 ? kb[1] * 0.9 : kb[1] * 0.85 - 220;
  let spinV = dir * 6;
  const held = f.ctrl && f.ctrl.held;
  if (!f.onGround()) {
    if (held && held.down) { vy = Math.max(vy, 420); spinV = dir * 12; }
    else { power *= 1.12; vy = Math.min(vy, -180); spinV = dir * 10; }
  } else if (held && held.up) {
    power *= 0.86;
    vy = Math.min(vy, -760) - 160;
    spinV = -dir * 8;
  } else if (held && held.down) {
    power *= 1.08;
    vy = -70;
    spinV = dir * 10;
  }
  const hid = f.ch && f.ch.id;
  if (hid === 'tieshan' && (kb[1] > 100 || f.state === 'skill')) {
    vy = Math.min(vy, -680);
  } else if (hid === 'lingshuang' && (f.state === 'skill' || f.state === 'special')) {
    b.iced = 2.2;
  } else if (hid === 'yuxiao' && (f.state === 'skill' || f.state === 'special')) {
    const goalY = -CUJU.GH * 0.5;
    vy = lerp(vy, (goalY - b.y) * 1.4, 0.35);
  }
  const maxV = M.cuju.chaos === 'fire' ? 2700 : CUJU.maxV;
  const strikeVx = clamp((f.vx || 0) * 0.35, -240, 240);
  const volleyBoost = (b.vx * dir < -260) ? Math.min(340, Math.abs(b.vx) * 0.2) : 0;
  const offCenter = clamp((b.y - (hb[1] + hb[3]) * 0.5) / Math.max(12, R), -1.2, 1.2);
  power = Math.min(power + volleyBoost, maxV);
  if (power > 1200) spinV = dir * 14;
  spinV = clamp(spinV + offCenter * dir * 6, -24, 24);
  b.vx = clamp(dir * power + strikeVx, -maxV, maxV);
  b.vy = clamp(vy + clamp((f.vy || 0) * 0.22, -220, 220), -1500, 1500);
  b.spinV = spinV;
  b.resting = false;
  b.last = f.idx; b.cd[f.idx] = 0.14; b.held = 0;
  M.cuju.touches[f.idx] = (M.cuju.touches[f.idx] || 0) + 1;
  const meterGain = M.cuju.chaos === 'fastmeter' ? 6 : 3;
  f.meter = Math.min(100, f.meter + meterGain);
  const sp = Math.hypot(b.vx, b.vy);
  M.cuju.topSpeed = Math.max(M.cuju.topSpeed || 0, Math.round(sp));
  hitstop = Math.max(hitstop, power > 1300 ? 0.06 : 0.03);
  if (!RESIM) {
    const rgb = f.look.slash || '233,196,106';
    ring(b.x, b.y, power > 1300 ? 110 : 70, rgb, 0.3);
    for (let i = 0; i < 8; i++) { const a = rand(0, Math.PI * 2), v = rand(140, 360); addP({ type: 'ink', x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 900, life: 0.45, max: 0.45, r: rand(2, 4), rgb: '18,18,24' }); }
    SFX.ballHit();
    if (power > 1300) { shake = Math.max(shake, 9); addP({ type: 'text', text: '劲射', x: b.x, y: b.y - 50, life: 0.6, max: 0.6, rgb }); }
  }
  return true;
}
function cujuProjHits(b) {
  const R = cujuBallR(), box = [b.x - R, b.y - R, b.x + R, b.y + R];
  for (const p of projs) {
    if (p.dead || p.delay > 0 || p.cujuHit || !(p.dmg > 0) || !p.w || !p.h) continue;
    if (!overlap(projBox(p), box)) continue;
    const owner = fighterByIdx(p.owner);
    p.cujuHit = true;
    if (p.kind === 'hook' && owner) {
      const dir = Math.sign(owner.x - b.x) || -owner.face;
      b.vx = dir * 980; b.vy = -460; b.spinV = -dir * 6; p.dead = true;
      if (!RESIM) addP({ type: 'text', text: '勾球', x: b.x, y: b.y - 50, life: 0.6, max: 0.6, rgb: owner.look.slash });
    } else if (p.kind === 'ironball' && owner) {
      const dir = cujuAttackDir(owner);
      b.vx = dir * 1300; b.vy = -440; b.spinV = dir * 12;
      if (!RESIM) addP({ type: 'text', text: '傀儡轰球', x: b.x, y: b.y - 50, life: 0.6, max: 0.6, rgb: owner.look.slash });
    } else {
      const dir = Math.sign(p.vx || 0) || (owner ? owner.face : 1);
      const power = Math.min(920, 420 + p.dmg * 10);
      b.vx = dir * power; b.vy = Math.min(b.vy, -320); b.spinV = dir * 5;
    }
    b.last = p.owner; b.held = 0;
    M.cuju.touches[p.owner] = (M.cuju.touches[p.owner] || 0) + 1;
    M.cuju.topSpeed = Math.max(M.cuju.topSpeed || 0, Math.round(Math.hypot(b.vx, b.vy)));
    if (!RESIM) { ring(b.x, b.y, 60, owner ? owner.look.slash : '255,255,255', 0.25); SFX.ballHit(); }
  }
}
function cujuDeflectors(b) {
  const R = cujuBallR(), box = [b.x - R, b.y - R, b.x + R, b.y + R];
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > 1050) return;
  for (const d of decoys) {
    if (!d || d.life <= 0) continue;
    const owner = fighterByIdx(d.owner);
    if (!owner || b.cd[owner.idx] > 0) continue;
    if (overlap([d.x - 24, (d.y || 0) - 90, d.x + 24, (d.y || 0) + 4], box)) {
      const dir = cujuAttackDir(owner);
      b.vx = dir * Math.max(760, sp * 0.9); b.vy = -360; b.last = owner.idx; b.cd[owner.idx] = 0.25;
      M.cuju.touches[owner.idx] = (M.cuju.touches[owner.idx] || 0) + 1;
      if (!RESIM) { ring(b.x, b.y, 65, owner.look.slash || '233,196,106', 0.25); addP({ type: 'text', text: '傀儡截球', x: b.x, y: b.y - 50, life: 0.5, max: 0.5, rgb: owner.look.slash }); SFX.ballHit(); }
      return;
    }
  }
  for (const f of cujuFighters()) {
    if (!f.clones || !f.clones.length || b.cd[f.idx] > 0) continue;
    for (const c of f.clones) {
      if (overlap(cloneBox(c), box)) {
        const dir = cujuAttackDir(f);
        b.vx = dir * Math.max(740, sp * 0.85); b.vy = -330; b.last = f.idx; b.cd[f.idx] = 0.25;
        M.cuju.touches[f.idx] = (M.cuju.touches[f.idx] || 0) + 1;
        if (!RESIM) { ring(b.x, b.y, 65, f.look.slash || '140,200,255', 0.25); addP({ type: 'text', text: '影截', x: b.x, y: b.y - 50, life: 0.5, max: 0.5, rgb: f.look.slash }); SFX.ballHit(); }
        return;
      }
    }
  }
}
function cujuMagnet(b) {
  for (const f of cujuFighters()) {
    if (!f.ch || f.ch.passive !== 'magnet') continue;
    const dx = f.x + f.face * 46 - b.x, dy = f.y - 40 - b.y, d = Math.hypot(dx, dy);
    if (f.state === 'skill' && f.skill === 'magfield' && f.skPh === 1) {
      if (f.magN > 0 && !f.cujuMag) {
        f.cujuMag = true;
        if (d < MAG.rPlusR * 1.6) {
          const dir = Math.sign(b.x - f.x) || f.face;
          b.vx = dir * 1650; b.vy = -620; b.last = f.idx; b.held = 0;
          M.cuju.touches[f.idx] = (M.cuju.touches[f.idx] || 0) + 1;
          if (!RESIM) { ring(b.x, b.y, 90, magRGB(1), 0.3); SFX.ballHit(); }
        }
      } else if (f.magN < 0 && d < MAG.rMinusRange && d > 8) {
        const v = clamp(2.2e7 / Math.max(60, d) ** 2, 500, 1500);
        b.vx = damp(b.vx, dx / d * v, 14, STEP); b.vy = damp(b.vy, dy / d * v, 14, STEP);
        b.last = f.idx;
      }
    } else {
      f.cujuMag = false;
      if (f.pol < 0 && d < 230 && d > 8 && f.state !== 'hitstun' && f.state !== 'launched') {   // 负极：身边的墨球慢慢靠过来，好控球
        b.vx += dx / d * 520 * STEP; b.vy += dy / d * 320 * STEP;
      }
    }
  }
}
function cujuBodies(b) {
  const R = cujuBallR();
  for (const f of cujuFighters()) {
    if (f.hidden || b.cd[f.idx] > 0) continue;
    const hu = hurtbox(f);
    const cx = clamp(b.x, hu[0], hu[2]), cy = clamp(b.y, hu[1], hu[3]);
    let nx = b.x - cx, ny = b.y - cy, d = Math.hypot(nx, ny);
    if (d >= R) continue;
    const speed = Math.hypot(b.vx, b.vy);
    const saving = (f.state === 'block' || f.state === 'blockstun') && f.onGround();
    if (!saving && speed > 900) continue;
    if (d < 0.01) { nx = Math.sign(b.x - f.x) || -f.face; ny = 0; d = 1; }
    nx /= d; ny /= d;
    b.x = cx + nx * R; b.y = Math.min(cy + ny * R, -R);
    if (saving) {
      const justParry = f.blockT <= 0.16 && speed > 800;
      if (justParry) {
        b.vx = f.face * Math.max(880, speed * 0.72); b.vy = -420;
        b.cd[f.idx] = 0.2; b.last = f.idx;
        f.meter = Math.min(100, f.meter + 15);
        M.cuju.saves[cujuSide(f)] = (M.cuju.saves[cujuSide(f)] || 0) + 1;
        if (!RESIM) { ring(b.x, b.y, 110, '140,220,255', 0.35); SFX.parry(); addP({ type: 'text', text: '神扑', x: b.x, y: b.y - 55, life: 0.85, max: 0.85, rgb: '140,240,255' }); }
      } else {
        b.vx = f.face * Math.max(320, Math.abs(b.vx) * 0.45); b.vy = -Math.max(240, Math.abs(b.vy) * 0.3);
        b.cd[f.idx] = 0.2; b.last = f.idx;
        f.guard = Math.max(0, (f.guard || 0) - (speed > 900 ? 14 : 6));
        if (speed > 650) M.cuju.saves[cujuSide(f)] = (M.cuju.saves[cujuSide(f)] || 0) + 1;
        if (!RESIM) { blockFX(b.x, b.y, f.face); SFX.block(); if (speed > 900) addP({ type: 'text', text: '扑救', x: b.x, y: b.y - 50, life: 0.7, max: 0.7, rgb: '140,220,255' }); }
      }
      continue;
    }
    if (f.onGround() && Math.abs(f.vx) > 40 && speed < 520 && -b.y < 85 && Math.sign(b.x - f.x) === f.face) {
      b.vx = damp(b.vx, f.vx * 1.08, 12, STEP);
      b.vy = Math.min(b.vy, -40);
      b.last = f.idx;
      continue;
    }
    const fvx = clamp(f.vx, -400, 400), fvy = clamp(f.vy, -400, 400);
    const rvx = b.vx - fvx, rvy = b.vy - fvy, dot = rvx * nx + rvy * ny;
    if (dot < 0) { b.vx -= 1.5 * dot * nx; b.vy -= 1.5 * dot * ny; }
    if (Math.sign(fvx) === Math.sign(nx)) b.vx += fvx * 0.25;
    const after = Math.hypot(b.vx, b.vy), cap = Math.max(850, speed);
    if (after > cap) { b.vx *= cap / after; b.vy *= cap / after; }
    if (ny > 0.5 && b.vy < 60) b.vy = 60;
    if (Math.abs(ny) < 0.5 && b.y > -R - 2) b.vy = Math.min(b.vy, -70);
  }
}
function cujuRect(b, r, e) {
  const R = cujuBallR(), cx = clamp(b.x, r[0], r[2]), cy = clamp(b.y, r[1], r[3]);
  let nx = b.x - cx, ny = b.y - cy; const d = Math.hypot(nx, ny);
  if (d >= R) return false;
  if (d < 0.001) {   // 球心已经钻进横梁里（球很快时）：从最近的一边推出去，不能直接穿过
    const pen = [b.x - r[0], r[2] - b.x, b.y - r[1], r[3] - b.y], k = pen.indexOf(Math.min(...pen));
    nx = k === 0 ? -1 : k === 1 ? 1 : 0; ny = k === 2 ? -1 : k === 3 ? 1 : 0;
    b.x = k === 0 ? r[0] - R : k === 1 ? r[2] + R : b.x; b.y = k === 2 ? r[1] - R : k === 3 ? r[3] + R : b.y;
  } else {
    nx /= d; ny /= d;
    b.x = cx + nx * R; b.y = cy + ny * R;
  }
  const dot = b.vx * nx + b.vy * ny;
  if (dot < 0) { b.vx -= (1 + e) * dot * nx; b.vy -= (1 + e) * dot * ny; }
  return true;
}
const cujuBars = () => [[WALL, -CUJU.GH - CUJU.BAR, WALL + CUJU.GD, -CUJU.GH], [STAGE_W - WALL - CUJU.GD, -CUJU.GH - CUJU.BAR, STAGE_W - WALL, -CUJU.GH]];
function cujuBallStep(b) {
  const R = cujuBallR();
  const grav = M.cuju && M.cuju.chaos === 'lowg' ? 950 : CUJU.G;
  const maxV = M.cuju && M.cuju.chaos === 'fire' ? 2700 : CUJU.maxV;
  if (!Number.isFinite(b.x)) b.x = STAGE_W / 2;
  if (!Number.isFinite(b.y)) b.y = -320;
  if (!Number.isFinite(b.vx)) b.vx = 0;
  if (!Number.isFinite(b.vy)) b.vy = 0;
  if (!Number.isFinite(b.spinV)) b.spinV = 0;
  for (let i = 0; i < b.cd.length; i++) if (b.cd[i] > 0) b.cd[i] -= STEP;
  if (b.iced > 0) b.iced = Math.max(0, b.iced - STEP);
  if (b.resting && b.y >= -R - 0.5 && Math.abs(b.vx) < CUJU.sleepV && Math.abs(b.vy) < 1 && Math.abs(b.spinV) < 0.25) {
    b.y = -R; b.vx = 0; b.vy = 0; b.spinV = 0;
    return;
  }
  b.resting = false;
  b.vy += grav * STEP;
  const magK = CUJU.magnus;
  const sp0 = Math.hypot(b.vx, b.vy);
  const axMag = -b.spinV * b.vy * magK;
  const ayMag = b.spinV * b.vx * magK;
  b.vx += axMag * STEP;
  b.vy += ayMag * STEP;
  b.spinV = clamp(b.spinV * Math.exp(-0.55 * STEP), -26, 26);
  const dragMul = Math.exp(-(CUJU.airLin + CUJU.airQuad * sp0) * STEP);
  b.vx *= dragMul;
  b.vy *= dragMul;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > maxV) { b.vx *= maxV / sp; b.vy *= maxV / sp; }
  const stepDist = Math.hypot(b.vx * STEP, b.vy * STEP);
  const subSteps = clamp(Math.ceil(stepDist / 8), 1, 8);
  const subDt = STEP / subSteps;
  const bars = cujuBars();
  const mu = b.iced > 0 ? CUJU.friction * 0.35 : CUJU.friction;
  let barHitFx = false;
  for (let s = 0; s < subSteps; s++) {
    b.x += b.vx * subDt; b.y += b.vy * subDt;
    if (b.y >= -R) {
      b.y = -R;
      const vn = b.vy;
      if (vn > CUJU.restV) {
        const effE = CUJU.floorE * clamp((vn - CUJU.restV * 0.5) / 220, 0.45, 1);
        b.vy = -vn * effE;
        const vSlip = b.vx - b.spinV * R;
        const jTan = clamp(-vSlip * mu * 0.45, -vn * mu * 1.4, vn * mu * 1.4);
        b.vx += jTan;
        b.spinV = clamp(b.spinV - (jTan / Math.max(12, R)) * 1.6, -26, 26);
        if (!RESIM && b.vy < -260) { dust(b.x, 0, 4); SFX.thud(); }
      } else {
        b.vy = 0;
        const rollF = b.iced > 0 ? CUJU.roll * 0.35 : CUJU.roll;
        b.vx = damp(b.vx, 0, rollF, subDt);
        b.spinV = damp(b.spinV, b.vx / Math.max(12, R), b.iced > 0 ? 3 : 10, subDt);
      }
    }
    if (b.y < CUJU.ceil) { b.y = CUJU.ceil; b.vy = Math.abs(b.vy) * 0.55; }
    if (b.x < WALL + R) {
      b.x = WALL + R;
      const vn = -b.vx;
      if (vn > 0) {
        const effE = vn < CUJU.restV * 0.7 ? 0.25 : CUJU.wallE;
        b.vx = vn * effE;
        const kickY = clamp(b.spinV * R * mu * 0.5, -240, 240);
        b.vy += kickY;
        b.spinV = clamp(-b.spinV * 0.65 + (b.vy / Math.max(12, R)) * mu * 0.4, -26, 26);
      }
    } else if (b.x > STAGE_W - WALL - R) {
      b.x = STAGE_W - WALL - R;
      const vn = b.vx;
      if (vn > 0) {
        const effE = vn < CUJU.restV * 0.7 ? 0.25 : CUJU.wallE;
        b.vx = -vn * effE;
        const kickY = clamp(-b.spinV * R * mu * 0.5, -240, 240);
        b.vy += kickY;
        b.spinV = clamp(-b.spinV * 0.65 - (b.vy / Math.max(12, R)) * mu * 0.4, -26, 26);
      }
    }
    for (let bi = 0; bi < bars.length; bi++) {
      if (cujuRect(b, bars[bi], CUJU.barE)) {
        b.spinV = clamp(b.spinV * 0.7 + (b.vx / Math.max(12, R)) * 0.25, -26, 26);
        barHitFx = true;
      }
    }
  }
  if (barHitFx && !RESIM && sp > 400) {
    SFX.wood(); ring(b.x, b.y, 50, '255,230,180', 0.25);
    if (sp > 900) addP({ type: 'text', text: '横梁!', x: b.x, y: b.y - 40, life: 0.6, max: 0.6, rgb: '255,230,150' });
  }
  if (b.y >= -R - 0.5 && Math.abs(b.vy) < 1 && Math.abs(b.vx) < CUJU.sleepV && Math.abs(b.spinV) < 0.25) {
    b.y = -R; b.vx = 0; b.vy = 0; b.spinV = 0; b.resting = true;
  }
  b.spin += (Math.abs(b.spinV) > 0.2 ? b.spinV : b.vx / Math.max(12, R)) * STEP;
}
function cujuGoalCheck(b) {
  const R = cujuBallR();
  if (b.y < -CUJU.GH + R * 0.2) return -1;
  if (b.x < WALL + CUJU.GD - R) return 1;
  if (b.x > STAGE_W - WALL - CUJU.GD + R) return 0;
  return -1;
}
function cujuGoal(side) {
  const cj = M.cuju, b = cj.ball, scorer = b.last >= 0 ? fighterByIdx(b.last) : null;
  const sp = Math.round(Math.hypot(b.vx, b.vy));
  cj.score[side]++; cj.lastGoal = side; cj.pause = CUJU.pause;
  cj.lastGoalSpeed = sp;
  cj.topSpeed = Math.max(cj.topSpeed || 0, sp);
  cj.netRipple[1 - side] = 1;
  if (b.last >= 0 && cujuSide(scorer) === side) cj.shots[side]++;
  b.vx *= 0.25; b.vy *= 0.25;
  const own = scorer && cujuSide(scorer) !== side;
  hitstop = Math.max(hitstop, 0.12);
  if (!RESIM) {
    const gx = side === 0 ? STAGE_W - WALL - CUJU.GD / 2 : WALL + CUJU.GD / 2, rgb = side === 0 ? '143,240,255' : '255,138,112';
    shake = Math.max(shake, 16); flashA = Math.max(flashA, 0.35); flashRGB = rgb;
    ring(gx, -CUJU.GH / 2, 200, rgb, 0.6);
    for (let i = 0; i < 26; i++) { const a = rand(-Math.PI, 0), v = rand(200, 700); addP({ type: 'ink', x: gx, y: -CUJU.GH / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 1200, life: 0.9, max: 0.9, r: rand(3, 6), rgb: '18,18,24' }); }
    SFX.gong(); SFX.heavy();
  }
  const win = cj.score[side] >= cujuTarget() || cj.golden;
  const sub = scorer ? `${scorer.look.name} · ${sp} 速` : `${sp} 速`;
  say(own ? '乌龙球' : '进球', 1.8, 'big', sub);
  if (win) cujuFinish(side);
}
function cujuFinish(w) {
  const cj = M.cuju;
  cj.pause = 99;
  M.phase = 'ko'; M.t = 0; M.koWinner = w;
}
function cujuMatch() {
  const cj = M.cuju; if (!cj) return;
  if (cj.netRipple) {
    cj.netRipple[0] = Math.max(0, cj.netRipple[0] - STEP * 1.4);
    cj.netRipple[1] = Math.max(0, cj.netRipple[1] - STEP * 1.4);
  }
  if (cj.pause > 0) {
    cj.pause -= STEP;
    if (cj.pause <= 0 && M.phase === 'fight') cujuKickoff();
    return;
  }
  if (M.cujuChaos) {
    cj.chaosT = (cj.chaosT || 0) - STEP;
    if (cj.chaosT <= 0) cujuPickChaos();
  }
  if (cj.kick > 0) cj.kick -= STEP;
  if (cj.golden) return;
  M.timer = Math.max(0, M.timer - STEP);
  if (M.timer <= 0) {
    if (cj.score[0] !== cj.score[1]) { say('时间到', 1.2); cujuFinish(cj.score[0] > cj.score[1] ? 0 : 1); }
    else { cj.golden = true; sayNet('金球决胜', 1.6, 'big', 'gong'); }
  }
}
function cujuTick() {
  if (!cujuOn() || !M.cuju || !M.cuju.ball) return;
  for (const f of cujuFighters()) { f.hp = f.lagHp = f.maxHp; }
  if (M.phase === 'intro') return;
  const cj = M.cuju, b = cj.ball, R = cujuBallR();
  if (cj.pause > 0) {   // 进球以后：球留在网里慢慢停下
    b.vy += CUJU.G * STEP; b.x += b.vx * STEP; b.y = Math.min(-R, b.y + b.vy * STEP); if (b.y >= -R) b.vy = 0; b.vx = damp(b.vx, 0, 3, STEP);
    b.x = clamp(b.x, WALL + R, STAGE_W - WALL - R);
    return;
  }
  if (M.phase !== 'fight') return;
  if (cj.kick > 0 && b.y < -R) { b.vy = Math.min(b.vy, 260); }
  cujuMagnet(b);
  cujuProjHits(b);
  cujuDeflectors(b);
  cujuBallStep(b);
  cujuBodies(b);
  const g = cujuGoalCheck(b);
  if (g >= 0) cujuGoal(g);
  if (!RESIM) {
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 700) { CUJU_TRAIL.push({ x: b.x, y: b.y, life: 0.22, max: 0.22, iced: b.iced > 0 }); if (CUJU_TRAIL.length > 40) CUJU_TRAIL.shift(); }
    for (const t of CUJU_TRAIL) t.life -= STEP;
    while (CUJU_TRAIL.length && CUJU_TRAIL[0].life <= 0) CUJU_TRAIL.shift();
  }
}
function cujuAimHook() {
  if (!cujuOn() || !M.cuju || !M.cuju.ball) return;
  const b = M.cuju.ball;
  for (const p of projs) {
    if (p.kind !== 'hook' || p.cujuAimed || p.dead) continue;
    p.cujuAimed = true;
    const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy), sp = Math.hypot(p.vx || 0, p.vy || 0);
    if (d < 560 && Math.sign(dx) === Math.sign(p.vx || 1) && sp > 0) { p.autoAim = false; p.vx = dx / d * sp; p.vy = dy / d * sp; p.life = Math.max(p.life, d / sp + 0.05); }
  }
}

