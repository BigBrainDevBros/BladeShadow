// ======================= 飞行道具 =======================
const projs = [];
let projSeq = 0;
function spawnProj(f, o) {
  if (isClient()) return;   // 联机时由房主生成，加入方从快照同步
  if (scOn()) { o = { src: f.state === 'skill' ? f.skill : f.state === 'special' ? 'ult' : '', ...o }; scProj(f, o); }   // 秘卷：认得出是哪一招放的，也能改它
  if (mayhemOn()) {
    o = { ...o };
    if (o.dmg) o.dmg = Math.round(o.dmg * 2.5);
    if (o.w) o.w = Math.round(o.w * 1.8);
    if (o.h) o.h = Math.round(o.h * 1.8);
    ring(o.x, o.y, 110, f.look.slash || '255,215,80', 0.35);
  }
  const skillProjectile = f.state === 'skill' || (f.state === 'special' && o.ult);
  if ((skillProjectile || o.isWave) && Number.isFinite(o.vx) && Math.abs(o.vx) > 1 && o.life < 1000) {
    if (skillProjectile && !o.noRangeBoost) o.life *= 1.15 * (typeof mapSkillReach === 'function' ? mapSkillReach(f) : 1);
    // Ranged skills and Li Ying's shadow waves travel to the edge on every map, even when that map is wider than their old fixed lifetime.
    if (Number.isFinite(o.x) && Math.abs(o.vy || 0) < Math.abs(o.vx) * 0.45) {
      const edge = o.vx > 0 ? STAGE_W - WALL : WALL;
      const travel = Math.max(0, (edge - o.x) * Math.sign(o.vx));
      o.life = Math.max(o.life, (travel + (o.w || 0)) / Math.abs(o.vx));
    }
  }
  const projectile = Object.assign({ id: ++projSeq, owner: f.idx, vy: 0, life: 1, age: 0, hits: 0, hitCD: 0, delay: 0, isProj: true }, o);
  if (projectile.autoAim) {
    const target = typeof nearestFoe2D === 'function' ? nearestFoe2D(f) : foeOf(f), speed = Math.hypot(projectile.vx || 0, projectile.vy || 0);
    if (target && speed > 0) {
      const authored = Math.atan2(projectile.vy || 0, projectile.vx || 0), base = f.face < 0 ? Math.PI : 0;
      const spread = Math.atan2(Math.sin(authored - base), Math.cos(authored - base));
      const tx = target.x + target.vx * 0.12, ty = target.y - 62 + target.vy * 0.08;
      const angle = Math.atan2(ty - projectile.y, tx - projectile.x) + spread;
      projectile.vx = Math.cos(angle) * speed; projectile.vy = Math.sin(angle) * speed;
      projectile.autoAimTurn = projectile.autoAimTurn || 1.4;
    }
  }
  projs.push(projectile);
}
function projBox(p) { return [p.x - p.w / 2, p.y - p.h / 2, p.x + p.w / 2, p.y + p.h / 2]; }
const ironBallInvulnerable = f => f.invul > 0 && !(f.onGround() && ['idle', 'walk', 'block', 'blockstun'].includes(f.state));
const IRONBALL_BASE_SPD = 1450;
const IRONBALL_NUM_LIMIT = 36000;
const IRONBALL_HOLD_SEC = 2.0;
const IRONBALL_DECAY_PER_SEC = 520;
function ironBallCeilingY() {
  const top = typeof arenaTopY === 'function' ? arenaTopY() : 0;
  return Math.min(-680, top - 340);
}
function ironBallAimVec(f, fallbackDir) {
  const h = (f && f.ctrl && f.ctrl.held) || {};
  let ax = (h.right ? 1 : 0) - (h.left ? 1 : 0);
  let ay = (h.down ? 1 : 0) - ((h.jump || h.up) ? 1 : 0);
  if (ax === 0 && f && Math.abs(f.vx || 0) > 45) ax = Math.sign(f.vx);
  if (ay === 0 && f && Math.abs(f.vy || 0) > 95) ay = clamp(f.vy / 720, -0.92, 0.92);
  if (ax === 0 && ay === 0) ax = (fallbackDir || (f && f.face) || 1);
  const mag = Math.hypot(ax, ay);
  return mag > 1e-4 ? [ax / mag, ay / mag] : [(fallbackDir || 1), 0];
}
function ironBallSetVel(p, vx, vy, targetSpd) {
  const spd = clamp(Number.isFinite(targetSpd) ? targetSpd : (p.kineticSpd || IRONBALL_BASE_SPD), IRONBALL_BASE_SPD, IRONBALL_NUM_LIMIT);
  const mag = Math.hypot(vx || 0, vy || 0);
  if (mag > 1e-4 && Number.isFinite(mag)) {
    p.vx = (vx / mag) * spd;
    p.vy = (vy / mag) * spd;
  } else {
    p.vx = (p.yoyoDir || 1) * spd;
    p.vy = 0;
  }
  p.kineticSpd = spd;
  return spd;
}
function ironBallSyncKinetic(p, overrideSpd) {
  const cur = Number.isFinite(overrideSpd) ? overrideSpd : Math.hypot(p.vx || 0, p.vy || 0);
  const raw = Math.max(Number.isFinite(cur) ? cur : IRONBALL_BASE_SPD, Number.isFinite(p.kineticSpd) ? p.kineticSpd : IRONBALL_BASE_SPD);
  const spd = clamp(raw, IRONBALL_BASE_SPD, IRONBALL_NUM_LIMIT);
  p.kineticSpd = spd;
  p.kineticEnergy = Math.max(0, Math.round(((spd - IRONBALL_BASE_SPD) / 5350) * 100));
  const tier = spd >= 5000 ? 4 : spd >= 3600 ? 3 : spd >= 2400 ? 2 : 1;
  p.speedTier = tier;
  p.kineticTier = tier;
  return tier;
}
function ironBallImpactFX(p, source) {
  const now = p.age || 0;
  if (now - (p.lastImpactFxAt || -9) < 0.045) return;
  p.lastImpactFxAt = now;
  const tier = p.speedTier || ironBallSyncKinetic(p);
  const thunder = tier >= 4 && (source === 'hit' || source === 'bat' || now - (p.lastThunderAt || -9) > 0.28);
  if (thunder) p.lastThunderAt = now;
  // The timers are snapshotted; only the audiovisual output is skipped on replay.
  if (RESIM) return;
  const rgb = tier >= 4 ? '230,210,255' : tier === 3 ? '255,140,70' : tier === 2 ? '255,215,110' : '235,165,70';
  const rad = tier >= 4 ? 92 : tier === 3 ? 68 : tier === 2 ? 50 : 38;
  ring(p.x, p.y, rad, rgb, tier >= 3 ? 0.28 : 0.2);
  const spCount = tier >= 4 ? 5 : tier === 3 ? 3 : tier === 2 ? 2 : 0;
  for (let k = 0; k < spCount; k++) {
    const a = rand(0, 6.28), v = rand(120, 220 + tier * 70);
    addP({ type: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rgb, life: 0.18, max: 0.18, w: tier >= 4 ? 2.6 : 2 });
  }
  if (tier >= 4) {
    shake = Math.max(shake, source === 'hit' || source === 'bat' ? 10 : 7);
    flashA = Math.max(flashA, 0.07); flashRGB = '235,220,255';
    SFX.ballHit();
    if (thunder) SFX.thunder();
  } else if (tier === 3) {
    shake = Math.max(shake, source === 'hit' || source === 'bat' ? 6 : 4);
    SFX.ballHit();
    if (source === 'hit' || source === 'bat') SFX.heavy();
  } else {
    SFX.ballHit();
  }
}
function ironBallBoost(p, source, bonus) {
  const now = p.age || 0;
  const rapid = (now - (p.lastBounceAt || -9)) <= 0.42;
  p.cornerChain = rapid ? Math.min(6, (p.cornerChain || 0) + 1) : 1;
  p.lastBounceAt = now;
  const baseGain = source === 'lash' ? 400 : source === 'bat' ? 340 : source === 'ult' ? 300 : source === 'hit' ? 210 : source === 'wall' ? 165 : 120;
  const cornerMul = 1 + Math.min(0.45, (p.cornerChain || 0) * 0.09);
  const cur = Math.max(Number.isFinite(p.kineticSpd) ? p.kineticSpd : IRONBALL_BASE_SPD, Math.hypot(p.vx || 0, p.vy || 0));
  // 高速段增益递减：主动击球/穿丝仍可拉升，但被动弹墙不再无限滚雪球
  const highDamp = cur > 5200 ? Math.max(0.35, 1 - (cur - 5200) / 14000) : 1;
  p.kineticSpd = clamp(cur + (baseGain + (bonus || 0)) * cornerMul * highDamp, IRONBALL_BASE_SPD, IRONBALL_NUM_LIMIT);
  p.kineticHoldT = (source === 'bat' || source === 'lash' || source === 'ult') ? IRONBALL_HOLD_SEC : Math.max(p.kineticHoldT || 0, 1.15);
  p.bounceCount = (p.bounceCount || 0) + 1;
  ironBallSyncKinetic(p, p.kineticSpd);
  ironBallImpactFX(p, source);
  return p.kineticSpd;
}
function ironBallSegHitsBox(x0, y0, x1, y1, hw, hh, box) {
  const minX = box[0] - hw, maxX = box[2] + hw, minY = box[1] - hh, maxY = box[3] + hh;
  const dx = x1 - x0, dy = y1 - y0;
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-6) {
    if (x0 < minX || x0 > maxX) return false;
  } else {
    let tx0 = (minX - x0) / dx, tx1 = (maxX - x0) / dx;
    if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
    t0 = Math.max(t0, tx0); t1 = Math.min(t1, tx1);
    if (t0 > t1) return false;
  }
  if (Math.abs(dy) < 1e-6) {
    if (y0 < minY || y0 > maxY) return false;
  } else {
    let ty0 = (minY - y0) / dy, ty1 = (maxY - y0) / dy;
    if (ty0 > ty1) { const tmp = ty0; ty0 = ty1; ty1 = tmp; }
    t0 = Math.max(t0, ty0); t1 = Math.min(t1, ty1);
    if (t0 > t1) return false;
  }
  return t1 >= 0 && t0 <= 1;
}
const _ironSurfaces = [];
function ironBallSurfaceList() {
  _ironSurfaces.length = 0;
  const ps = typeof mapPlats === 'function' ? mapPlats() : null;
  if (ps && ps.length) {
    for (let i = 0; i < ps.length; i++) {
      const P = ps[i];
      if (!P || P.k === 'stairs' || !Number.isFinite(P.y) || P.y >= -10) continue;
      const l = P.l !== undefined ? P.l : (P.x - (P.w || 0) * 0.5);
      const r = P.r !== undefined ? P.r : (P.x + (P.w || 0) * 0.5);
      _ironSurfaces.push({ l, r, y: P.y });
    }
  }
  return _ironSurfaces;
}
const _projCand = [];
function resolveYoyoBallHits(p, owner, box, prevX, prevY) {
  if (!owner || !p.dmg) return;
  const hw = (p.w || 36) * 0.5, hh = (p.h || 36) * 0.5;
  const hasSeg = Number.isFinite(prevX) && Number.isFinite(prevY);
  const minX = hasSeg ? Math.min(box[0], prevX - hw) : box[0];
  const maxX = hasSeg ? Math.max(box[2], prevX + hw) : box[2];
  const foes = (isMulti() && typeof spatialFoesInXRange === 'function') ? spatialFoesInXRange(owner, minX, maxX, _projCand) : (isMulti() ? foesOf(owner) : [foeOf(owner)]);
  p.yoyoHitAt = p.yoyoHitAt || {};
  p.yoyoUltDealt = p.yoyoUltDealt || {};
  for (const foe of foes) {
    if (!foe || foe.hp <= 0 || ironBallInvulnerable(foe)) continue;
    const hu = hurtbox(foe);
    const hit = overlap(box, hu) || (hasSeg && ironBallSegHitsBox(prevX, prevY, p.x, p.y, hw, hh, hu));
    if (!hit) continue;
    const rehitGap = p.yoyoPhase === 'loop' ? (p.speedTier >= 4 ? 0.56 : p.speedTier === 3 ? 0.62 : 0.78) : 0.36;
    if ((p.yoyoHitAt[foe.idx] || -99) + rehitGap > p.age) continue;
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    const excess = Math.max(0, speed - IRONBALL_BASE_SPD);
    // 收益递减曲线：精准控线加速仍有明显增伤，但不出现超线性秒杀
    const speedDmg = Math.max(0.85, 0.85 + Math.min(1.15, excess / 4200) + Math.pow(excess / 3800, 0.62) * 0.65);
    const energy = Math.max(0, Math.round((excess / 5350) * 100));
    const hitDir = Math.sign(p.vx) || p.yoyoDir || owner.face;
    if (p.yoyoPhase === 'ult-pass' || p.yoyoPhase === 'ult-return' || p.ultBoostT > 0) {
      const remain = 120 - (p.yoyoUltDealt[foe.idx] || 0);
      if (remain <= 0) continue;
      const dmg = Math.min(p.dmg * speedDmg, remain);
      applyHit(owner, foe, { dmg, kb: [260, -300], stun: 0.32, hs: 0.08, launch: true, ult: true, noScale: true, isProj: true, guardDamage: 22, blockGuardDamage: 10, dir: hitDir, srcX: p.x, backAttack: true }, [p.x, p.y]);
      p.yoyoUltDealt[foe.idx] = (p.yoyoUltDealt[foe.idx] || 0) + dmg;
    } else {
      const kbCap = Math.min(energy, 220);
      const kbX = 170 + Math.round(kbCap * 1.65), kbY = -280 - Math.round(kbCap * 1.1);
      applyHit(owner, foe, { dmg: p.dmg * speedDmg, kb: [kbX, kbY], stun: p.yoyoPhase === 'lash' ? 0.34 : Math.min(0.56, 0.22 + kbCap * 0.001), hs: p.speedTier >= 4 ? 0.08 : 0.055, launch: foe.ballGuardBreakT > 0 || p.speedTier >= 4, isProj: true, meterMul: 0.55, guardDamage: (p.yoyoPhase === 'lash' ? 34 : 26) + Math.round(kbCap * 0.12), blockGuardDamage: p.yoyoPhase === 'lash' ? 14 : 10, dir: hitDir, srcX: p.x, backAttack: true }, [p.x, p.y]);
    }
    p.yoyoHitAt[foe.idx] = p.age;
    p.hits = (p.hits || 0) + 1;
    const boosted = ironBallBoost(p, 'hit', p.yoyoPhase === 'lash' ? 160 : 0);
    ironBallSetVel(p, p.vx, p.vy, boosted);
  }
}
function updateProjs() {
  for (const p of projs) {
    if (p.dead) continue;
    p.age += STEP; p.life -= STEP; p.hitCD -= STEP;
    const wasDelay = p.delay > 0;
    if (p.autoAim && p.delay <= 0) {
      const owner = fighterByIdx(p.owner), target = owner && (typeof nearestFoe2D === 'function' ? nearestFoe2D(owner) : foeOf(owner)), speed = Math.hypot(p.vx || 0, p.vy || 0);
      if (target && target.hp > 0 && speed > 0) {
        const desired = Math.atan2(target.y - 62 - p.y, target.x - p.x), current = Math.atan2(p.vy || 0, p.vx || 0);
        let turn = Math.atan2(Math.sin(desired - current), Math.cos(desired - current));
        turn = clamp(turn, -(p.autoAimTurn || 1.4) * STEP, (p.autoAimTurn || 1.4) * STEP);
        const angle = current + turn;
        p.vx = Math.cos(angle) * speed; p.vy = Math.sin(angle) * speed;
      }
    }
    if (p.track || p.home || p.stick) {
      const owner = fighterByIdx(p.owner);
      const tg = owner && (typeof nearestFoe2D === 'function' ? nearestFoe2D(owner) : foeOf(owner));
      if (tg && tg.hp > 0) {
        if (p.track && p.delay > (p.trackEnd || 0)) p.x = clamp(damp(p.x, tg.x, p.track, STEP), WALL, STAGE_W - WALL);
        if (p.home && p.delay <= 0) p.vx = damp(p.vx, clamp((tg.x - p.x) * 2, -p.homeV, p.homeV), p.home, STEP);
        if (p.stick && !p.stuck && overlap(projBox(p), hurtbox(tg))) { p.vx *= p.stick; p.stuck = true; }
        else if (p.stick && p.stuck && !overlap(projBox(p), hurtbox(tg))) { p.vx /= p.stick; p.stuck = false; }
      }
    }
    if (p.delay > 0) { const gy = p.groundY !== undefined ? p.groundY : 0; p.delay -= STEP; if (p.delay <= 0 && p.kind === 'net') { shake = Math.max(shake, 18); dust(p.x, gy, 22); SFX.thud(); } if (p.delay <= 0 && p.kind === 'popcorn') { SFX.poof(); for (let k = 0; k < 9; k++) { const a = rand(0, 6.28), v = rand(80, 260); addP({ type: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.35, max: 0.35, rgb: k % 3 ? '255,240,200' : '255,200,90', w: 2.2, drag: 2 }); } } if (p.delay <= 0 && p.kind === 'bolt') { if (p.small) { dust(p.x, gy, 8); SFX.thunder(); flashA = Math.max(flashA, 0.1); flashRGB = '255,245,200'; } else boltFX(p); } continue; }
    // Moving enemy projectiles bend gently in Ci Xian's magnetic field.
    if (p.vx && !p.fx) for (const f of allFighters()) {
      if (f.hidden || f.hp <= 0 || !f.ch || f.ch.passive !== 'magnet' || fighterTeam(f) === fighterTeam(fighterByIdx(p.owner))) continue;
      const dx = f.x - p.x, dy = f.y - 65 - p.y, d = Math.hypot(dx, dy);
      if (d > 20 && d < 420) p.vy += clamp(dy / d * f.pol * 100 * (1 - d / 420), -100, 100) * STEP;
    }
    if (p.kind === 'ironball' && p.yoyo) {
      const owner = fighterByIdx(p.owner), phase = p.yoyoPhase || 'loop';
      if (!owner || owner.hp <= 0) { p.dead = true; continue; }
      const ice = !!(mapNow() && mapNow().ice), qRange = STAGE_W - WALL * 2;
      const arenaMin = WALL + 18, arenaMax = STAGE_W - WALL - 18;
      const ceilY = ironBallCeilingY();
      if (!Number.isFinite(p.x)) p.x = clamp(owner.x, arenaMin, arenaMax);
      if (!Number.isFinite(p.y)) p.y = clamp(owner.y - 58, ceilY, -20);
      if (!Number.isFinite(p.vx)) p.vx = (owner.face || 1) * IRONBALL_BASE_SPD;
      if (!Number.isFinite(p.vy)) p.vy = 0;
      const gearBoost = p.yoyoBoostT > 0 ? (p.yoyoGearBoost ? 1.4 : 1.25) : 1;
      p.yoyoBoostT = Math.max(0, (p.yoyoBoostT || 0) - STEP);
      p.yoyoFreeT = Math.max(0, (p.yoyoFreeT || 0) - STEP);
      p.kineticHoldT = Math.max(0, (p.kineticHoldT || 0) - STEP);
      // 机轮三穿：1 秒三倍速，时间到就回到发动前的速度
      if (p.ultBoostT > 0) {
        p.ultBoostT = Math.max(0, p.ultBoostT - STEP);
        if (p.ultBoostT <= 0) {
          const base = clamp(p.ultBaseSpd || IRONBALL_BASE_SPD, IRONBALL_BASE_SPD, IRONBALL_NUM_LIMIT);
          p.ultBaseSpd = 0; p.yoyoUltDealt = {};
          ironBallSetVel(p, p.vx, p.vy, base); ironBallSyncKinetic(p, base);
        }
      }
      if (p.ultBoostT <= 0 && p.kineticHoldT <= 0 && (p.kineticSpd || IRONBALL_BASE_SPD) > IRONBALL_BASE_SPD) {
        const overDrag = Math.max(0, (p.kineticSpd || IRONBALL_BASE_SPD) - 6500) * 0.16;
        p.kineticSpd = Math.max(IRONBALL_BASE_SPD, (p.kineticSpd || IRONBALL_BASE_SPD) - (IRONBALL_DECAY_PER_SEC + overDrag) * STEP);
      }
      const baseLoop = (ice ? 2050 : 2300) * gearBoost;
      const loopSpeed = clamp(Math.max(baseLoop, p.kineticSpd || baseLoop), baseLoop, IRONBALL_NUM_LIMIT);
      const ovx = Number.isFinite(owner.vx) ? owner.vx : 0;
      const ovy = Number.isFinite(owner.vy) ? owner.vy : 0;
      if (phase === 'loop') {
        if (p.yoyoDmgT > 0) { p.yoyoDmgT = Math.max(0, p.yoyoDmgT - STEP); if (!p.yoyoDmgT) { p.dmg = 24; p.yoyoGearBoost = false; } }
        p.yoyoRange = qRange;
        p.yoyoDir = p.yoyoDir || owner.face || 1;
        if (!p.yoyoLeg) p.yoyoLeg = 'out';
        if (p.yoyoLeg === 'return' && Math.abs(p.x - owner.x) < 58 && Math.abs(p.y - (owner.y - 58)) < 120) {
          p.yoyoLeg = 'out';
          const facing = owner.face || p.yoyoDir;
          p.yoyoDir = (facing < 0 && owner.x - arenaMin < 56) || (facing > 0 && arenaMax - owner.x < 56) ? -facing : facing;
          p.yoyoCycle = (p.yoyoCycle || 0) + 1;
          if (owner.x - arenaMin < 170 || arenaMax - owner.x < 170) ironBallBoost(p, 'surface', 40);
        }
        if (p.yoyoLeg === 'out' && Math.abs(p.x - owner.x) >= qRange - 8) p.yoyoLeg = 'return';
        const effSpd = p.ultBoostT > 0
          ? clamp(Math.max(p.kineticSpd || 0, (p.ultBaseSpd || loopSpeed) * 3), loopSpeed, IRONBALL_NUM_LIMIT)
          : clamp(Math.max(loopSpeed, p.kineticSpd || loopSpeed), loopSpeed, IRONBALL_NUM_LIMIT);
        p.spin = clamp((Number.isFinite(p.spin) ? p.spin : 0) * (1 - 0.55 * STEP), -48, 48);
        if (p.yoyoFreeT > 0) {
          // Free 2D flight: responds dynamically to hero movement + Magnus curve from spin while preserving 100% kinetic speed.
          const curVx = p.vx || p.yoyoDir * effSpd, curVy = p.vy || 0;
          const curMag = Math.hypot(curVx, curVy) || effSpd;
          const magAccel = clamp((p.spin || 0) * 14, -620, 620);
          const nvx = curVx + ovx * 0.55 * STEP + (-curVy / curMag) * magAccel * STEP;
          const nvy = curVy + ovy * 1.45 * STEP + (curVx / curMag) * magAccel * STEP;
          ironBallSetVel(p, nvx, nvy, effSpd);
          if (Math.abs(p.vx) > 60) p.yoyoDir = Math.sign(p.vx);
        } else {
          // Tethered loop: smoothly climbs/dives to match any hero height or arena layer and responds to vertical hero motion.
          const moveDir = p.yoyoLeg === 'return' ? (Math.sign(owner.x - p.x) || -p.yoyoDir) : p.yoyoDir;
          const desiredVy = clamp((owner.y - 58 - p.y) * 5.8 + ovy * 0.72, -effSpd * 0.85, effSpd * 0.85);
          const nvy = damp(p.vy || 0, desiredVy, 8, STEP);
          const vxMag = Math.sqrt(Math.max(effSpd * effSpd - nvy * nvy, effSpd * effSpd * 0.12));
          ironBallSetVel(p, moveDir * vxMag, nvy, effSpd);
        }
      } else if (phase === 'lash') {
        p.yoyoRange = qRange;
        const lashSpd = clamp(Math.max(2700, p.kineticSpd || 2700), 2700, IRONBALL_NUM_LIMIT);
        p.spin = clamp((Number.isFinite(p.spin) ? p.spin : 0) * (1 - 0.35 * STEP), -48, 48);
        const nvx = p.yoyoFreeT > 0 ? (p.vx || (p.yoyoDir || owner.face) * lashSpd) : ((p.yoyoDir || owner.face) * lashSpd);
        const nvy = p.yoyoFreeT > 0 ? ((p.vy || 0) + ovy * 0.65 * STEP) : clamp((owner.y - 58 - p.y) * 4 + ovy * 0.45, -lashSpd * 0.7, lashSpd * 0.7);
        ironBallSetVel(p, nvx, nvy, lashSpd);
        p.yoyoActionT -= STEP;
        if (p.yoyoActionT <= 0 || Math.abs(p.x - owner.x) >= qRange) { p.yoyoPhase = 'loop'; p.yoyoLeg = 'return'; p.yoyoActionT = 0; }
      } else if (phase === 'ult-pass') {
        p.yoyoRange = STAGE_W;
        const ultSpd = clamp(Math.max(2700, p.kineticSpd || 2700), 2700, IRONBALL_NUM_LIMIT);
        const nvy = clamp((owner.y - 58 - p.y) * 4.5, -ultSpd * 0.5, ultSpd * 0.5);
        ironBallSetVel(p, (p.yoyoDir || owner.face) * ultSpd, nvy, ultSpd);
      } else if (phase === 'ult-return') {
        const dx = owner.x - p.x, dy = (owner.y - 58) - p.y;
        const ultSpd = clamp(Math.max(2700, p.kineticSpd || 2700), 2700, IRONBALL_NUM_LIMIT);
        p.yoyoRange = STAGE_W;
        ironBallSetVel(p, dx || (p.yoyoDir || 1), dy, ultSpd);
        if (Math.abs(dx) < 48 && Math.abs(dy) < 90) { p.yoyoArrived = true; p.vx = 0; p.vy = 0; }
      }
      p.g = 0; p.resting = false; ironBallSyncKinetic(p);
      p.ang = (Number.isFinite(p.ang) ? p.ang : 0) + ((Number.isFinite(p.spin) && Math.abs(p.spin) > 0.5) ? p.spin : (p.vx || 0) * 0.015) * STEP;
      // Bounded adaptive sub-stepping + swept segment-vs-AABB CCD: zero tunneling and O(1) cost even at extreme velocity.
      const stepDist = Math.hypot((p.vx || 0) * STEP, (p.vy || 0) * STEP);
      const subSteps = clamp(Math.ceil(stepDist / 16), 1, 24);
      const subDt = STEP / subSteps;
      const surfaces = ironBallSurfaceList();
      const range = p.yoyoRange || qRange;
      const surfGrip = ice ? 0.14 : 0.34;
      for (let s = 0; s < subSteps; s++) {
        const prevX = p.x, prevY = p.y;
        p.x += p.vx * subDt; p.y += p.vy * subDt;
        if (p.y >= -20 && p.vy > 0) {
          p.y = -20;
          const boosted = ironBallBoost(p, 'surface', 0);
          const spinKick = clamp((p.spin || 0) * 18 * surfGrip, -420, 420);
          p.spin = clamp((p.spin || 0) * (1 - surfGrip) + clamp(p.vx * 0.008 * surfGrip, -18, 18), -48, 48);
          ironBallSetVel(p, p.vx + spinKick, -Math.max(240, Math.abs(p.vy)), boosted);
        } else if (p.y <= ceilY && p.vy < 0) {
          p.y = ceilY;
          const boosted = ironBallBoost(p, 'surface', 0);
          const spinKick = clamp(-(p.spin || 0) * 18 * surfGrip, -420, 420);
          p.spin = clamp((p.spin || 0) * (1 - surfGrip) - clamp(p.vx * 0.008 * surfGrip, -18, 18), -48, 48);
          ironBallSetVel(p, p.vx + spinKick, Math.max(240, Math.abs(p.vy)), boosted);
        }
        if (p.x <= arenaMin && p.vx < 0) {
          p.x = arenaMin;
          if (p.yoyoPhase === 'loop') { p.yoyoLeg = 'return'; p.yoyoDir = Math.sign(owner.x - p.x) || 1; }
          else if (p.yoyoPhase === 'lash') { p.yoyoPhase = 'loop'; p.yoyoLeg = 'return'; p.yoyoActionT = 0; p.yoyoDir = Math.sign(owner.x - p.x) || 1; }
          else if (p.yoyoPhase === 'ult-pass') { p.yoyoPasses = (p.yoyoPasses || 0) + 1; if (p.yoyoPasses >= 3) p.yoyoPhase = 'ult-return'; else p.yoyoDir = 1; }
          const boosted = ironBallBoost(p, 'wall', 0);
          const wallKickY = p.yoyoFreeT > 0 ? clamp((p.spin || 0) * 16 * surfGrip, -380, 380) : 0;
          p.spin = clamp(-(p.spin || 0) * 0.72 + clamp(p.vy * 0.009 * surfGrip, -16, 16), -48, 48);
          ironBallSetVel(p, Math.max(240, Math.abs(p.vx)), p.vy + wallKickY, boosted);
          if (!p.fx && p.dmg > 0) { const box = projBox(p); resolveYoyoBallHits(p, owner, box, prevX, prevY); hitClones(box, p.owner, p.dmg); }
          break;
        } else if (p.x >= arenaMax && p.vx > 0) {
          p.x = arenaMax;
          if (p.yoyoPhase === 'loop') { p.yoyoLeg = 'return'; p.yoyoDir = Math.sign(owner.x - p.x) || -1; }
          else if (p.yoyoPhase === 'lash') { p.yoyoPhase = 'loop'; p.yoyoLeg = 'return'; p.yoyoActionT = 0; p.yoyoDir = Math.sign(owner.x - p.x) || -1; }
          else if (p.yoyoPhase === 'ult-pass') { p.yoyoPasses = (p.yoyoPasses || 0) + 1; if (p.yoyoPasses >= 3) p.yoyoPhase = 'ult-return'; else p.yoyoDir = -1; }
          const boosted = ironBallBoost(p, 'wall', 0);
          const wallKickY = p.yoyoFreeT > 0 ? clamp(-(p.spin || 0) * 16 * surfGrip, -380, 380) : 0;
          p.spin = clamp(-(p.spin || 0) * 0.72 - clamp(p.vy * 0.009 * surfGrip, -16, 16), -48, 48);
          ironBallSetVel(p, -Math.max(240, Math.abs(p.vx)), p.vy + wallKickY, boosted);
          if (!p.fx && p.dmg > 0) { const box = projBox(p); resolveYoyoBallHits(p, owner, box, prevX, prevY); hitClones(box, p.owner, p.dmg); }
          break;
        }
        // Platforms/decks: bounce cleanly off tops on descent (preserving 100% momentum + spin kick) while letting rising shots reach upper layers.
        if (p.vy > 0 && (p.yoyoFreeT > 0 || p.yoyoPhase === 'lash' || Math.abs(owner.y - p.y) < 110)) {
          for (let pi = 0; pi < surfaces.length; pi++) {
            const sf = surfaces[pi];
            if (p.x < sf.l - 14 || p.x > sf.r + 14) continue;
            if (prevY <= sf.y - 12 && p.y >= sf.y - 12) {
              p.y = sf.y - 12;
              const boosted = ironBallBoost(p, 'surface', 40);
              const spinKick = clamp((p.spin || 0) * 18 * surfGrip, -420, 420);
              p.spin = clamp((p.spin || 0) * (1 - surfGrip) + clamp(p.vx * 0.008 * surfGrip, -18, 18), -48, 48);
              ironBallSetVel(p, p.vx + spinKick, -Math.max(220, Math.abs(p.vy)), boosted);
              break;
            }
          }
        }
        if (p.yoyoPhase === 'loop' || p.yoyoPhase === 'lash') {
          p.x = clamp(p.x, Math.max(arenaMin, owner.x - range), Math.min(arenaMax, owner.x + range));
        }
        p.y = clamp(p.y, ceilY, -20);
        if (!p.fx && p.dmg > 0) { const box = projBox(p); resolveYoyoBallHits(p, owner, box, prevX, prevY); hitClones(box, p.owner, p.dmg); }
        if (p.yoyoPhase === 'ult-return' && Math.hypot(owner.x - p.x, (owner.y - 58) - p.y) < 62) {
          p.yoyoArrived = true; p.vx = 0; p.vy = 0; break;
        }
      }
      mapWindProj(p);
      continue;
    } else if (p.g) p.vy += p.g * STEP;
    if (p.kind === 'ironball' && !p.yoyo) {
      // 玄铁傀丸专属物理：永动反弹、金丝牵引回弹与传动加速
      if (p.recalling) {
        // 大招收球中：直线贯穿，不受重力与反弹限制
      } else {
        const floorY = -18;
        if (p.y >= floorY) {
          p.y = floorY;
          const terrainMap = mapNow(), ballOwner = fighterByIdx(p.owner), ice = terrainMap && terrainMap.ice;
          // 触地弹性高反弹，保持充沛动能
          const minVy = -260;
          if (p.vy > 60 || Math.abs(p.vy) > 80) {
            const eavesBonus = terrainMap === MAPS.pagoda && mapFavOn(ballOwner) && ballOwner.ch.id === 'qianji';
            p.vy = -Math.abs(p.vy) * (eavesBonus ? 0.99 : 0.92);
            if (p.vy > minVy) p.vy = minVy;
            p.vx *= ice ? (mapFavOn(ballOwner) && ballOwner.ch.id === 'qianji' ? 0.99 : 0.985) : 0.975;
            p.bounceCount = (p.bounceCount || 0) + 1;
            dust(p.x, 0, 7); ring(p.x, 0, 36, '235,165,70', 0.18); SFX.ballHit();
          } else {
            // 贴地滚动时保留弹跳机能，受金丝牵拉轻微浮起
            p.vy = minVy * 0.6;
            p.vx *= ice ? (mapFavOn(ballOwner) && ballOwner.ch.id === 'qianji' ? 0.99 : 0.985) : 0.96;
          }
        }
        // 墙壁弹性高反弹（保留 94% 水平动能并获得轻微上弹）
        if (p.x + p.vx * STEP <= WALL + 18) {
          p.x = WALL + 18;
          p.vx = Math.max(520, Math.abs(p.vx) * 0.94);
          p.vy = Math.min(p.vy, -160);
          ring(p.x, p.y, 42, '235,165,70', 0.25); SFX.ballHit();
        } else if (p.x + p.vx * STEP >= STAGE_W - WALL - 18) {
          p.x = STAGE_W - WALL - 18;
          p.vx = -Math.max(520, Math.abs(p.vx) * 0.94);
          p.vy = Math.min(p.vy, -160);
          ring(p.x, p.y, 42, '235,165,70', 0.25); SFX.ballHit();
        }

        // 天工金丝弹性牵引回弹机制（Golden Silk Tension Return）：
        // 随着傀丸飞离主人，金丝产生轻柔弹簧牵引力将球拉回主人方向，便于主人连环击球形成对拉
        const owner = fighterByIdx(p.owner);
        if (owner && owner.hp > 0) {
          const dx = owner.x - p.x;
          const dist = Math.abs(dx);
          if (dist > 140) {
            // 距离越远，金丝拉力适度增强；飞离主人时减速更快，返程时加速送回主人身前
            const pullDir = Math.sign(dx);
            const springK = p.vx * pullDir < 0 ? 560 : 320; // 背向飞离拉力更明显
            p.vx += pullDir * springK * STEP;
          }
          // 速度极低时保持最低活跃动能，不轻易停滞
          if (Math.abs(p.vx) < 120) {
            p.vx = (Math.sign(dx) || 1) * 160;
          }
        }

        p.speedTier = Math.abs(p.vx) > 1300 ? 3 : Math.abs(p.vx) > 420 ? 2 : 1;
        p.resting = false;
      }
    }
    if (p.boomer && p.age > p.turn) {
      const o = fighterByIdx(p.owner), dx = o.x - p.x;
      p.vx = damp(p.vx, Math.sign(dx) * 860, 7, STEP); p.vy = damp(p.vy, (o.y - 65 - p.y) * 4, 7, STEP);
      if (Math.abs(dx) < 34 && p.age > p.turn + 0.15) { p.dead = true; continue; }
    }
    p.x += p.vx * STEP; p.y += p.vy * STEP;
    if (p.kind === 'ironball' && !p.recalling) {
      p.x = clamp(p.x, WALL + 18, STAGE_W - WALL - 18);
    }
    mapWindProj(p);   // 竹海悬岩的风
    if (p.kind === 'ironball' && p.yoyo) {
      const owner = fighterByIdx(p.owner), range = p.yoyoRange || 600;
      const wallL = WALL + 18, wallR = STAGE_W - WALL - 18;
      p.x = clamp(p.x, wallL, wallR);
      if (owner && p.yoyoPhase === 'loop' && ((p.x <= wallL && p.vx < 0) || (p.x >= wallR && p.vx > 0))) {
        p.yoyoLeg = 'return'; p.yoyoDir = Math.sign(owner.x - p.x) || (p.x <= wallL ? 1 : -1);
        ring(p.x, p.y, 42, '235,165,70', 0.25); SFX.ballHit();
      } else if (owner && p.yoyoPhase === 'lash' && ((p.x <= wallL && p.vx < 0) || (p.x >= wallR && p.vx > 0))) {
        p.yoyoPhase = 'loop'; p.yoyoLeg = 'return'; p.yoyoActionT = 0;
        p.yoyoDir = Math.sign(owner.x - p.x) || (p.x <= wallL ? 1 : -1);
        ring(p.x, p.y, 42, '235,165,70', 0.25); SFX.ballHit();
      }
      if (owner && (p.yoyoPhase === 'loop' || p.yoyoPhase === 'lash')) p.x = clamp(p.x, Math.max(wallL, owner.x - range), Math.min(wallR, owner.x + range));
      p.y = clamp(p.y, -560, -24);
    }
    if (p.grow) { p.w += p.grow * STEP; p.h += p.grow * STEP; }
    const lobFloor = p.groundY !== undefined ? p.groundY : 0;
    if (p.lob && p.y >= lobFloor - 8) { p.dead = true; for (let i = 0; i < 10; i++) addP({ type: 'ink', x: p.x, y: lobFloor - 4, vx: rand(-160, 160), vy: rand(-200, -40), g: 1400, life: 0.5, max: 0.5, r: rand(2, 4), rgb: '15,15,22' }); continue; }
    if (p.kind === 'dragon' || p.kind === 'tornado' || p.kind === 'wind') { if (Math.random() < 0.6) addP({ type: 'ink', x: p.x - Math.sign(p.vx) * p.w * 0.4, y: p.y + rand(-p.h / 3, p.h / 3), vx: -p.vx * 0.1, vy: rand(-40, 40), life: 0.5, max: 0.5, r: rand(2, 5), rgb: p.kind === 'dragon' ? '20,20,28' : CHARS[fighterByIdx(p.owner).chIdx].look.slash }); }
    if (p.life <= 0 || p.x < -300 || p.x > STAGE_W + 300) { p.dead = true; continue; }
    if (p.fx || p.dmg <= 0) continue;
    const owner = fighterByIdx(p.owner), box = projBox(p);
    if (p.kind === 'ironball' && p.yoyo) { resolveYoyoBallHits(p, owner, box); hitClones(box, p.owner, p.dmg); continue; }
    const candidates = (isMulti() && typeof spatialFoesInXRange === 'function') ? spatialFoesInXRange(owner, box[0] - 80, box[2] + 80, _projCand) : (isMulti() ? foesOf(owner) : [foeOf(owner)]);
    // 斩弹：对手的刀砍中飞行道具就把它打散
    if (!p.unbreakable) {
      let cut = false;
      for (const ef of candidates) {
        if (ef && ef.hp > 0 && ef.state === 'attack' && ef.move && ef.t >= ef.move.su && ef.t < ef.move.su + ef.move.ac && overlap(hitbox(ef, ef.move.box), box)) {
          p.dead = true; blockFX(p.x, p.y, ef.face); SFX.block();
          ef.meter = Math.min(100, ef.meter + 1.5);
          addP({ type: 'text', text: '斩', x: p.x, y: p.y - 30, life: 0.5, max: 0.5, rgb: ef.look.slash });
          cut = true; break;
        }
      }
      if (cut) continue;
    }
    hitClones(box, p.owner, p.dmg);
    if (hitDecoyBox(box, p.owner)) { if (!p.pierce) p.dead = true; continue; }
    p.hitAt = p.hitAt || {};
    let hitThisStep = 0;
    for (const foe of candidates) {
      if (p.dead) break;
      if (!foe || foe.hidden || foe.hp <= 0) continue;
      if (p.kind === 'ironball' ? ironBallInvulnerable(foe) : invulVs(foe, owner)) continue;
      const lastHit = p.hitAt[foe.idx];
      if (lastHit !== undefined && (p.age - lastHit) < (p.rehit || 99)) continue;
      if (p.groundOnly || p.kind === 'quake') {
        const refY = p.groundY !== undefined ? p.groundY : 0;
        if (airH(foe) > 28 || foe.flying || Math.abs(foe.y - refY) > 74) continue;
      }
      if (!overlap(box, hurtbox(foe))) continue;
      if (p.feast) {
        p.dead = true;
        if (!isClient()) {
          foe.hp = Math.min(foe.maxHp, foe.hp + Math.round(85 * HERO_HP_SCALE));
          foe.state = 'hitstun'; foe.t = 0; foe.stun = 1.0; foe.drinkT = 1.0; foe.vx = 0; foe.move = null; foe.skill = null; foe.sp = null; foe.rooted = true;
        }
        SFX.drink(); addP({ type: 'text', text: '与民同乐 · 干！', x: foe.x, y: foe.y - 130, life: 1.0, max: 1.0, rgb: '255,190,90' });
        addP({ type: 'text', text: `+${Math.round(85 * HERO_HP_SCALE)}`, x: foe.x, y: foe.y - 105, life: 0.8, max: 0.8, rgb: '130,230,140' });
        break;
      }
      if (foe.reflectT > 0 && !p.ult && !p.groundOnly && !['trap', 'bolt', 'quake', 'dragon', 'tornado', 'net', 'chord', 'pavilion', 'popcorn'].includes(p.kind)) {
        p.owner = foe.idx; p.vx = -p.vx || foe.face * 700; p.vy = -p.vy * 0.4; p.hits = 0; p.hitAt = {}; p.hitCD = 0.05; p.life = Math.max(p.life, 0.8);
        p.boomer = false; p.lob = false; p.g = 0; p.sk = true; p.hook = false;
        foe.notes = Math.min(3, (foe.notes || 0) + 1);
        ring(p.x, p.y, 60, foe.look.slash, 0.25); SFX.parry();
        addP({ type: 'text', text: '回音', x: p.x, y: p.y - 30, life: 0.6, max: 0.6, rgb: foe.look.slash });
        break;
      }
      if (foe.armorT > 0 && !p.ult && !p.pierce) {
        p.dead = true; ring(p.x, p.y, 50, '255,215,120', 0.25); SFX.block();
        armorPerk(foe);   // 暗器被霸体挡住，回报同样按各自的侠客（10-hits-03-signatures.js）
        addP({ type: 'text', text: '霸体', x: foe.x, y: foe.y - 130, life: 0.6, max: 0.6, rgb: '255,215,120' });
        break;
      }
      p.dir = p.vx !== 0 ? Math.sign(p.vx) : (foe.x >= p.x ? 1 : -1); p.srcX = p.x - p.dir * 10;
      let hitM = p.lastBig && p.hits === (p.maxHits || 1) - 1 ? { ...p, kb: [420, -780], hs: 0.14, big: true } : p;
      if (p.kind === 'moonring') {
        const returning = p.boomer && p.age > p.turn;
        if (returning) {
          hitM = { ...p, dmg: 38, stun: 0.78, hs: 0.12, launch: true, kb: [180, -580], big: true };
          addP({ type: 'text', text: '背袭破防', x: foe.x, y: foe.y - 100, life: 0.8, max: 0.8, rgb: '230,200,255' });
        } else {
          hitM = { ...p, dmg: 28, stun: 0.25, hs: 0.04, launch: false, kb: [100, 0] };
        }
      } else if (p.kind === 'inkblob') {
        foe.slowT = 2.5;
        addP({ type: 'text', text: '墨迹遮目', x: foe.x, y: foe.y - 100, life: 0.9, max: 0.9, rgb: '160,160,190' });
      } else if (p.kind === 'note' && p.notes >= 3) {
        foe.slowT = 2.2;
        addP({ type: 'text', text: '绕梁 · 失律', x: foe.x, y: foe.y - 100, life: 0.9, max: 0.9, rgb: '150,240,200' });
      } else if (p.kind === 'spindle' || p.mark) {
        addNeedleMark(foe, 1);
      }
      const scaleMul = typeof multiTargetScale === 'function' ? multiTargetScale(hitThisStep) : 1;
      if (scaleMul < 1) hitM = { ...hitM, dmg: Math.round(hitM.dmg * scaleMul * 10) / 10 };
      const hitPt = [clamp(foe.x, box[0], box[2]), clamp(foe.y - 60, box[1], box[3])];
      applyHit(owner, foe, hitM, hitPt);
      p.hitAt[foe.idx] = p.age;
      hitThisStep++;
      const struck = foe.hp > 0 && (foe.state === 'hitstun' || foe.state === 'launched');
      if (p.burn && struck) { foe.burnT = 2; addP({ type: 'text', text: '酒火灼身', x: foe.x, y: foe.y - 110, life: 0.8, max: 0.8, rgb: '255,150,60' }); }
      if (p.jail && foe.hp > 0 && !isClient()) {
        foe.jailT = 1.0; foe.jailX = clamp(foe.x, WALL + 30, STAGE_W - WALL - 30); foe.jailY = foe.y; foe.jailPlat = foe.plat;
        shake = Math.max(shake, 12); dust(foe.x, foe.y, 16); SFX.thud();
        addP({ type: 'text', text: '醉翁亭 · 留客片刻', x: foe.x, y: foe.y - 290, life: 1.1, max: 1.1, rgb: '255,190,90' });
      }
      if (p.hook && struck && !isClient()) {
        foe.x = clamp(owner.x + owner.face * 72, WALL, STAGE_W - WALL);
        if (owner.plat >= 0 && typeof mapPutOn === 'function') mapPutOn(foe, owner.plat);
        else { foe.y = owner.y; foe.plat = owner.plat; }
        foe.vx = 0; foe.vy = 0;
        foe.state = 'hitstun'; foe.t = 0; foe.stun = Math.max(foe.stun || 0, 0.42); foe.hookedT = 1.2;
        dust(foe.x, foe.y, 6); SFX.heavy();
      }
      // 连锁闪电传导（跨层跳电，适配雷系与大团战）
      if (p.chain > 0 && !isClient()) {
        let cur = foe;
        const chained = [foe.idx];
        const range = p.chainRange || 340;
        const chainPool = isMulti() ? foesOf(owner) : candidates;
        for (let ci = 0; ci < p.chain; ci++) {
          const next = chainPool.find(ef => ef && !ef.hidden && ef.hp > 0 && !invulVs(ef, owner) && !chained.includes(ef.idx) && Math.hypot(ef.x - cur.x, (ef.y - 55) - (cur.y - 55)) <= range);
          if (!next) break;
          chained.push(next.idx);
          const cDmg = Math.max(6, Math.round(p.dmg * Math.pow(0.75, ci + 1)));
          if (!RESIM) {
            addP({ type: 'lightning', x: cur.x, y: cur.y - 58, x2: next.x, y2: next.y - 58, life: 0.24, max: 0.24, rgb: p.chainRGB || '255,240,140', w: 3 });
            ring(next.x, next.y - 58, 52, p.chainRGB || '255,240,140', 0.2);
          }
          applyHit(owner, next, { dmg: cDmg, kb: [Math.sign(next.x - cur.x || 1) * 120, -240], stun: 0.3, hs: 0.04, isProj: true, ult: !!p.ult, noScale: true }, [next.x, next.y - 58]);
          cur = next;
        }
      }
      // 范围溅射（箭矢爆炸、陨火、寒冰裂片等）
      if (p.aoeR > 0 && !isClient()) {
        const splash = findTargetsInRadius(owner, hitPt[0], hitPt[1], p.aoeR, p.aoeY || p.aoeR * 0.85, { exclude: [foe.idx] });
        if (!RESIM) ring(hitPt[0], hitPt[1], p.aoeR, owner.look.slash || '255,210,120', 0.26);
        for (let si = 0; si < splash.length; si++) {
          const sf = splash[si];
          const sDmg = Math.max(5, Math.round(p.dmg * (p.aoeMul || 0.65) * multiTargetScale(si + 1)));
          applyHit(owner, sf, { dmg: sDmg, kb: [Math.sign(sf.x - hitPt[0] || 1) * 140, -180], stun: 0.25, hs: 0.03, isProj: true, ult: !!p.ult, noScale: true }, [sf.x, sf.y - 55]);
        }
      }
      p.hits++; p.hitCD = p.rehit || 99;
      if (p.kind === 'ironball') {
        // 玄铁傀丸永不消散
      } else if (!p.pierce) {
        p.dead = true; break;
      } else if (p.maxHits && p.hits >= p.maxHits && !isMulti()) {
        p.dead = true; break;
      }
    }
  }
  const NO_CLASH = ['quake', 'bolt', 'trap', 'pavilion', 'chord', 'net', 'popcorn'];
  for (let i = 0; i < projs.length; i++) {
    const p1 = projs[i];
    if (p1.dead || p1.dmg <= 0 || p1.groundOnly || NO_CLASH.includes(p1.kind)) continue;
    const b1 = projBox(p1);
    for (let j = i + 1; j < projs.length; j++) {
      const p2 = projs[j];
      if (p2.dead || p2.dmg <= 0 || p1.owner === p2.owner || p2.groundOnly || NO_CLASH.includes(p2.kind)) continue;
      if (isMulti() && fighterTeam(fighterByIdx(p1.owner)) === fighterTeam(fighterByIdx(p2.owner))) continue;
      const b2 = projBox(p2);
      if (overlap(b1, b2)) {
        if (p1.kind === 'ironball' && p1.speedTier >= 2 && !p2.ult && !p2.unbreakable) {
          p2.dead = true;
          const cx = p2.x, cy = p2.y;
          ring(cx, cy, 50, '255,220,130', 0.2);
          for (let k = 0; k < 4; k++) addP({ type: 'spark', x: cx, y: cy, vx: rand(-140, 140), vy: rand(-140, 140), rgb: '255,220,130', life: 0.15, max: 0.15 });
          SFX.block(); addP({ type: 'text', text: '碾碎', x: cx, y: cy - 20, life: 0.4, max: 0.4, rgb: '255,220,130' });
          continue;
        }
        if (p2.kind === 'ironball' && p2.speedTier >= 2 && !p1.ult && !p1.unbreakable) {
          p1.dead = true;
          const cx = p1.x, cy = p1.y;
          ring(cx, cy, 50, '255,220,130', 0.2);
          for (let k = 0; k < 4; k++) addP({ type: 'spark', x: cx, y: cy, vx: rand(-140, 140), vy: rand(-140, 140), rgb: '255,220,130', life: 0.15, max: 0.15 });
          SFX.block(); addP({ type: 'text', text: '碾碎', x: cx, y: cy - 20, life: 0.4, max: 0.4, rgb: '255,220,130' });
          break;
        }
        if (p1.unbreakable || p2.unbreakable || p1.ult || p2.ult) continue;
        p1.dead = true; p2.dead = true;
        const cx = (p1.x + p2.x) / 2, cy = (p1.y + p2.y) / 2;
        ring(cx, cy, 60, '255,220,130', 0.25);
        for (let k = 0; k < 5; k++) addP({ type: 'spark', x: cx, y: cy, vx: rand(-160, 160), vy: rand(-160, 160), rgb: '255,220,130', life: 0.18, max: 0.18 });
        SFX.block();
        addP({ type: 'text', text: '破', x: cx, y: cy - 20, life: 0.45, max: 0.45, rgb: '255,220,130' });
        break;
      }
    }
  }
  for (let i = projs.length - 1; i >= 0; i--) if (projs[i].dead) projs.splice(i, 1);
}
function boltFX(p) {
  const gy = p.groundY !== undefined ? p.groundY : 0;
  shake = Math.max(shake, 10); flashA = Math.max(flashA, 0.35); flashRGB = '255,245,200';
  dust(p.x, gy, 12); ring(p.x, gy, 95, '255,240,150', 0.3);
  if (!RESIM) {
    for (let k = 0; k < 2; k++) {
      addP({ type: 'lightning', x: p.x + rand(-22, 22), y: gy - (p.h || 540) * 0.55, x2: p.x + (k ? 75 : -75), y2: gy - rand(20, 140), life: 0.22, max: 0.22, rgb: '255,240,160', w: 2.2 });
    }
  }
  SFX.thunder();
}
