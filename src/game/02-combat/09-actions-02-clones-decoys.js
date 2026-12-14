// ======================= 腾空闪状态机 =======================
// 按冲刺键（左键 + 右键）触发，有两种：
//   rise  地上或挨打时：解除硬直、倒地、定身，向后上方闪起。无敌到落地、自己出手、开始飞，最长 ESC.riseMax 秒；落地有 ESC.landLag 秒落地硬直
//   hover 在空中不按方向：原地凝住 ESC.hover 秒（秘卷「凌霄御风」1.5 秒），悬停期间无敌，悬停结束或自己出手就结束
// 用不了的情况都在 escapeBlock 里：冷却没好、被抓住（投技、扯链、大招锁定）、自己在放大招、被灌醉（挨一下就醒）。醉翁亭可用腾空闪脱困。
// 冷却：rise 用侠客的 escCD（没写就是 BREAK_CD），hover 最多 ESC.hoverCdCap 秒；秘卷「轻身」「如履薄冰」在 esc 时机改冷却
// 被月华太阴绝罚、被月镜格开会把冷却顶到一个下限（见 03-skills.js 的 mirror、本文件的 parry）
const ESC = { riseMax: 1.1, hover: 0.85, hoverCdCap: 4.5, landLag: 0.15, riseVy: 1000, riseVx: 150 };
function escapeBlock(f) {
  if (f.hp <= 0) return 'dead';
  if (M.phase !== 'fight') return 'phase';
  if (f.breakCD > 0) return 'cd';
  if (f.state === 'held') return 'held';
  if (f.state === 'special') return 'ult';
  if (f.state === 'victory') return 'victory';
  if (f.drinkT > 0) return 'drink';
  return '';
}
// 每帧：rise 的无敌最长 ESC.riseMax 秒，开始飞（燕翎）也结束；hover 的无敌跟着悬停走（physics 里悬停结束就 endEscape）
function escapeTick(f) {
  if (!f.escInvul) return;
  f.escT += STEP;
  if (f.flying || (f.escMode !== 'hover' && f.escT > ESC.riseMax)) endEscape(f);
}
const ESC_FX = { qingfeng: 'wind', feiying: 'smoke', tieshan: 'quake', lingshuang: 'wind', liuyun: 'wind', leiming: 'bolt', moyu: 'ink', yuehua: 'moon', yanling: 'wing', yuxiao: 'wind', zuixian: 'smoke', gouchen: 'smoke', cixian: 'bolt', qianji: 'smoke' };
function tryEscape(f, foe) {
  if (escapeBlock(f)) return false;
  if (!f.ctrl.consume('dash')) return false;
  // 亭中留客会在 updateFighter 后段把目标钉回 jailX。清除禁锢再执行闪身，
  // 避免脱困后的物理更新仍被旧的 jail 状态拉回原位。
  f.jailT = 0;
  const noDir = !f.ctrl.held.left && !f.ctrl.held.right && !f.ctrl.held.down;
  const inAir = airH(f) > 15 || !f.onGround();
  if (inAir && noDir) {
    // 腾空·凌空凝势 (TengKong Air Freeze / Hover)
    f.breakCD = Math.min(f.ch.escCD || BREAK_CD, ESC.hoverCdCap);
    f.state = 'air'; f.t = 0; f.move = null; f.skill = null; f.sp = null; f.rooted = false; f.stun = 0;
    f.vx = 0; f.vy = 0;
    f.airHover = ESC.hover;
    f.escInvul = true; f.escMode = 'hover'; f.escT = 0; f.invul = f.airHover;
    f.juggle = 0; f.comboHits = 0; f.spiked = false; f.bounced = false; f.jumps = 1; f.rot = 0; f.armorT = 0;
    f.airRecover = false;   // 腾空闪接管这次下落：不然落地会走受身那条路，腾空闪的无敌不会结束
    f.beaconT = 0.5;
    delete f.ctrl.buf.light; delete f.ctrl.buf.heavy; f.ctrl.atkT = clock + 1e6;
    comboUI[foe.idx].t = Math.min(comboUI[foe.idx].t, 0.3);
    if (scOn()) scFire(f, 'esc', foe, true);
    const c = f.look.slash;
    ring(f.x, f.y - 50, 150, c, 0.5); ring(f.x, f.y - 50, 80, '255,255,255', 0.35);
    for (let i = 0; i < 24; i++) {
      const a = rand(0, Math.PI * 2), v = rand(80, 260);
      addP({ type: 'spark', x: f.x, y: f.y - 50, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, max: 0.5, rgb: c });
    }
    addP({ type: 'text', text: '✨ 腾空·凌空凝势', x: f.x, y: f.y - 100, life: 1.0, max: 1.0, rgb: '235,245,255' });
    SFX.escape();
    SFX.chargeFull();
    return true;
  }
  const away = f.x >= foe.x ? 1 : -1;
  f.breakCD = f.ch.escCD || BREAK_CD;
  f.state = 'air'; f.t = 0; f.move = null; f.skill = null; f.sp = null; f.rooted = false; f.stun = 0;
  f.vy = -ESC.riseVy * (f.ch.id === 'yanling' ? 1.15 : f.ch.id === 'tieshan' ? 0.9 : 1); f.vx = away * ESC.riseVx; f.y = Math.min(f.y, -2);
  f.escInvul = true; f.escMode = 'rise'; f.escT = 0; f.invul = 99;
  f.juggle = 0; f.comboHits = 0; f.spiked = false; f.bounced = false; f.jumps = 1; f.rot = 0; f.armorT = 0;
  f.airRecover = false;
  f.beaconT = 0.5;
  delete f.ctrl.buf.light; delete f.ctrl.buf.heavy; f.ctrl.atkT = clock + 1e6;   // 松开左键前不会开始蓄力
  comboUI[foe.idx].t = Math.min(comboUI[foe.idx].t, 0.3);
  if (scOn()) scFire(f, 'esc', foe, false);
  const kind = ESC_FX[f.ch.id] || 'wind', c = f.look.slash;
  ring(f.x, f.y - 50, 100, c, 0.35); ring(f.x, f.y - 50, 50, '255,255,255', 0.25);
  for (let i = 0; i < 20; i++) { const a = rand(Math.PI * 0.15, Math.PI * 0.85), v = rand(200, 600); addP({ type: kind === 'smoke' || kind === 'ink' ? 'ink' : 'spark', x: f.x + rand(-20, 20), y: f.y - rand(10, 80), vx: Math.cos(a) * v * (Math.random() < 0.5 ? 1 : -1), vy: Math.sin(a) * v * 0.6, g: kind === 'ink' ? 900 : 0, life: 0.4, max: 0.4, r: rand(2, 4), rgb: kind === 'ink' || kind === 'smoke' ? '20,18,30' : c, w: 1.8, drag: 5 }); }
  if (kind === 'quake') { dust(f.x, 0, 16); shake = Math.max(shake, 6); }
  if (kind === 'smoke' || kind === 'ink') smoke(f.x, f.y - 40, 12);
  if (kind === 'bolt') { flashA = Math.max(flashA, 0.15); flashRGB = c; }
  SFX.escape();
  return true;
}
function endEscape(f) { if (f.escInvul) { f.escInvul = false; f.invul = 0; } f.escMode = ''; }
// 绝境受击反击（Breakout Skill）：在硬直/受击/浮空状态下消耗带 breakout 标记的技能反制脱困
function tryBreakoutSkill(f, foe) {
  if (f.hp <= 0 || M.phase !== 'fight') return false;
  if (f.state === 'held' || f.jailT > 0 || f.drinkT > 0 || f.state === 'special' || f.state === 'victory') return false;
  const isVictim = f.state === 'hitstun' || f.state === 'blockstun' || f.state === 'launched';
  if (!isVictim) return false;
  const c = f.ctrl;
  if (!c || !c.consume) return false;
  for (const slot of [2, 1]) {
    const id = slot === 2 ? f.ch.skill2 : f.ch.skill;
    const cd = slot === 2 ? f.skill2CD : f.skillCD;
    const key = slot === 2 ? 'skill2' : 'skill';
    const S = SKILLS[id];
    if (S && S.breakout && cd <= 0 && c.consume(key)) {
      if (S.can && !S.can(f)) {
        if (f.idx === localIdx()) addP({ type: 'text', text: S.lack ? S.lack(f) : '还不能用', x: f.x, y: f.y - 120, life: 0.6, max: 0.6, rgb: '255,190,90' });
        continue;
      }
      f.comboHits = 0; f.juggle = 0; f.spiked = false; f.bounced = false; f.airRecover = false;
      f.stun = 0; f.rooted = false; f.rot = 0;
      delete c.buf.light; delete c.buf.heavy; c.atkT = clock + 1e6;
      comboUI[foe.idx].t = Math.min(comboUI[foe.idx].t, 0.3);

      ring(f.x, f.y - 50, 110, f.look.slash || '255,230,120', 0.4);
      ring(f.x, f.y - 50, 60, '255,255,255', 0.3);
      for (let i = 0; i < 12; i++) {
        const a = rand(0, Math.PI * 2), v = rand(100, 260);
        addP({ type: 'spark', x: f.x, y: f.y - 50, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35, max: 0.35, rgb: f.look.slash || '255,230,120' });
      }
      addP({ type: 'text', text: '⚡ 破势受击 · 绝境反击', x: f.x, y: f.y - 110, life: 0.9, max: 0.9, rgb: '255,230,120' });
      SFX.escape();

      startSkill(f, foe, slot);
      if (slot === 2) f.skill2CD += 1.5; else f.skillCD += 1.5;
      f.breakCD = Math.max(f.breakCD, 2.0);
      return true;
    }
  }
  return false;
}
const decoys = [];
function updateDecoys() {
  for (const d of decoys) {
    d.life -= STEP;
    d.age += STEP;
    if (d.landed) d.rot += ((d.vr > 0 ? 1.4 : -1.4) * clamp((d.age - 0.25) / 0.35, 0, 1) - d.rot) * 0.2;
    if (!d.landed) {
      d.vy += GRAV * LAUNCH_GRAV * STEP; d.x += d.vx * STEP; d.y += d.vy * STEP; d.rot += d.vr * STEP;
      if (d.y >= 0) { d.y = 0; d.landed = true; d.vx = 0; d.age = 0.4; dust(d.x, 0, 6); SFX.wood(); }
    }
    if (d.life <= 0 && !d.gone) { d.gone = true; smoke(d.x, d.y - 40, 12); }
  }
  for (let i = decoys.length - 1; i >= 0; i--) if (decoys[i].gone) decoys.splice(i, 1);
}
// 攻击先打到假人：假人碎掉，这一刀作废
function hitDecoy(att, box) { hitClones(box, att.idx); if (hitDecoyBox(box, att.idx)) { att.hitDone = true; return true; } return false; }
// 击打场上的玄铁傀丸（保留既有动能、墙角连击蓄能与任意变向爆射）
function hitBall(att, box, m) {
  for (const p of projs) {
    if (p.dead || p.kind !== 'ironball' || p.owner !== att.idx || !p.yoyo) continue;
    const bBox = [p.x - 32, p.y - 32, p.x + 32, p.y + 32];
    if (overlap(box, bBox)) {
      att.hitDone = true;
      const isDl = att.moveName === 'dl';
      const isCs = att.moveName === 'cs1' || att.moveName === 'cs2';
      const isAir = att.moveName === 'a1' || att.moveName === 'a2';
      const dir = att.face || 1;
      const nearWall = p.x <= WALL + 150 || p.x >= STAGE_W - WALL - 150;
      const baseAdd = isCs ? (att.moveName === 'cs2' ? 520 : 360) : (isDl || isAir) ? 280 : 240;
      const bonus = nearWall ? Math.round(baseAdd * 1.12) : baseAdd;
      const preservedSpd = typeof ironBallBoost === 'function'
        ? ironBallBoost(p, 'bat', bonus)
        : Math.max(Math.hypot(p.vx || 0, p.vy || 0), p.kineticSpd || 1450) + bonus;
      const aim = typeof ironBallAimVec === 'function' ? ironBallAimVec(att, dir) : [dir, 0];
      let ax = aim[0], ay = aim[1];
      const h = (att.ctrl && att.ctrl.held) || {};
      if (isDl && !h.down) ay = Math.min(ay, -0.62);
      else if (isAir && !(h.jump || h.up)) ay = Math.max(ay, 0.55);
      p.resting = false; p.yoyoPhase = 'loop'; p.yoyoLeg = 'out'; p.yoyoDir = Math.abs(ax) > 0.08 ? Math.sign(ax) : dir;
      p.yoyoBoostT = 1.0; p.yoyoDmgT = 1.05; p.yoyoFreeT = 1.35; p.yoyoHitAt = p.yoyoHitAt || {}; p.yoyoHitAt[att.idx] = p.age;
      p.hitCD = 0.06; p.rehit = 0.18; p.unbreakable = true; p.g = 0;
      let spd = preservedSpd;
      if (isDl) {
        p.dmg = 26;
      } else if (isAir) {
        p.dmg = 28;
      } else if (isCs) {
        spd = Math.max(att.moveName === 'cs2' ? 2500 : 2050, preservedSpd);
        p.dmg = att.moveName === 'cs2' ? 36 : 30;
        shake = Math.max(shake, att.moveName === 'cs2' ? 12 : 8);
      } else {
        spd = Math.max(1650, preservedSpd);
        p.dmg = 26;
      }
      if (typeof ironBallSetVel === 'function') ironBallSetVel(p, ax, ay, spd);
      else { const mag = Math.hypot(ax, ay) || 1; p.vx = (ax / mag) * spd; p.vy = (ay / mag) * spd; p.kineticSpd = spd; }
      const strikeSpin = isDl ? -dir * 26 : isAir ? dir * 28 : isCs ? dir * 32 : (dir * 14 + clamp((att.vx || 0) * 0.025, -14, 14));
      p.spin = clamp((p.spin || 0) * 0.35 + strikeSpin, -48, 48);
      if (typeof ironBallSyncKinetic === 'function') ironBallSyncKinetic(p, spd);
      if (scHas(att, 'qj_geardrive')) { p.yoyoBoostT = 1.25; p.yoyoGearBoost = true; p.dmg = Math.min(54, p.dmg * 1.2); p.yoyoDmgT = 1.25; }
      else p.yoyoGearBoost = false;
      p.bounceCount = (p.bounceCount || 0) + 1;
      if (!RESIM) {
        const tier = p.kineticTier || 1;
        const label = tier >= 4 ? '极速 · 破空！' : tier === 3 ? '高能 · 聚势' : '击丸 · 传动';
        const rgb = tier >= 4 ? '210,175,255' : tier === 3 ? '255,145,85' : '255,215,110';
        SFX.block();
        addP({ type: 'text', text: label, x: p.x, y: p.y - 40, life: 0.65, max: 0.65, rgb });
      }
      return true;
    }
  }
  return false;
}
function hitDecoyBox(box, attIdx) {
  for (const d of decoys) {
    if (d.gone || d.owner === attIdx) continue;
    if (overlap(box, [d.x - 22, d.y - 100, d.x + 22, d.y + 2])) {
      d.gone = true;
      smoke(d.x, d.y - 50, 10);
      for (let i = 0; i < 14; i++) { const a = rand(-Math.PI, 0), v = rand(150, 500); addP({ type: 'ink', x: d.x, y: d.y - 50, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 1500, life: 0.7, max: 0.7, r: rand(2, 4), rgb: '176,138,90' }); }
      hitstop = Math.max(hitstop, 0.04); SFX.wood();
      return true;
    }
  }
  return false;
}
// ======================= 雾身（离影） =======================
// 雾身存在主人身上（f.clones = [{ id, x, y, p, t, hp, maxHp, vx, face, atkCD, swingT, swingHit, hurtT, dashT, dashTg }]，t 是已经存在了几秒），
// 回滚存档跟着侠客一起存、一起回；全程不用随机数。规则的数都在 char.clone（src/data/heroes/13-liying.js）。
// 2026-12 改版（同学投稿）：雾身不放剑气，也不再跟着本体出招；它自己走向最近的对手、走到身前就出刀（低伤害、不削架势、叠影印）。
// 雾身的 hp 是「还能挨几下」：每挨一下扣 1（同一下攻击 0.2 秒内只算一次），扣完就碎，碎时「碎影余波」叠 2 层影印。
// 渡影（R）瞬移到雾身那里，获得 0.25 秒霸体并回少量血；万影归一（E）让雾身冲向对手（cloneTick 的 dash 段）。
const cloneBox = c => [c.x - 22, (c.y || 0) - 100, c.x + 22, (c.y || 0) + 2];
let swapFreezeTimer = 0;
function triggerSwapFreeze(f, dur = 0.5) {
  swapFreezeTimer = Math.max(swapFreezeTimer, dur);
  if (!RESIM) {
    flashA = Math.max(flashA, 0.15);
    flashRGB = f.look && f.look.slash ? f.look.slash : '127,214,224';
    ring(f.x, f.y - 50, 110, f.look.slash || '127,214,224', 0.4);
  }
}
function plantClone(f, x) {
  const C = f.ch.clone || { max: 3, life: 12, hits: 3 };
  if (!f.clones) f.clones = [];
  while (f.clones.length >= (C.max || 3)) cloneGone(f, f.clones[0], false);
  f.cloneN = (f.cloneN || 0) + 1;
  const hits = C.hits || 3;
  const c = {
    id: f.cloneN,
    x: clamp(x, WALL, STAGE_W - WALL),
    y: f.plat >= 0 ? gndY(f) : 0,
    p: f.plat,
    t: 0,
    hp: hits,
    maxHp: hits,
    sub: false,
    vx: 0, face: f.face || 1, atkCD: 0.35, swingT: 0, swingHit: false, hurtT: 0, dashT: 0, dashTg: -1
  };
  f.clones.push(c);
  if (!RESIM && f.sk) CLONE_SK[f.idx + ':' + c.id] = { sk: JSON.parse(JSON.stringify(f.sk)), dx: 0 };   // 画面用：画雾身时会按它的动作刷新
  if (!RESIM) { smoke(c.x, c.y - 40, 6); ring(c.x, c.y - 10, 46, f.look.slash, 0.3); }
}
const SHADOW_MARK_MAX = 25;
function addShadowMark(att, def, count = 1) {
  if (!att || !def || def.hp <= 0 || def.forestProxy || def.worldProxy || !count) return;
  const C = (att.ch && att.ch.clone) || {};
  const maxMarks = C.shadowMarkMax || SHADOW_MARK_MAX;
  def.shadowMarks = (def.shadowMarks || 0) + count;
  def.shadowMarkT = 12.0;
  if (def.shadowMarks < maxMarks) {
    if (!RESIM && (def.shadowMarks % 5 === 0 || def.shadowMarks >= maxMarks - 3)) {
      addP({ type: 'text', text: `影印 ${def.shadowMarks}/${maxMarks}`, x: def.x, y: def.y - 112, life: 0.65, max: 0.65, rgb: '127,214,224' });
    }
    return;
  }
  // 叠满 25 层影印：立即引爆魂噬重创该对手，并赋予离影向该对手正上方瞬移破势的强力追击时机
  def.shadowMarks = 0;
  def.shadowMarkT = 0;
  const rawBurst = (C.shadowBurstDmg || 85) * (typeof balDmg === 'function' ? balDmg(att, { skill: true }) : 1);
  const burstDmg = Math.max(1, Math.round(rawBurst));
  const ev = { e: 'hit', a: att.idx, d: def.idx, x: def.x, y: def.y - 60, dmg: burstDmg, dd: burstDmg, hs: 0.14, big: true, nc: true };
  if (typeof cujuOn === 'function' && cujuOn()) {
    def.hp = def.lagHp = def.maxHp;
  } else {
    def.hp = Math.max(def.dummy ? 1 : 0, def.hp - burstDmg);
    def.sinceHit = 0;
    def.lagDelay = 0.5;
    def.flash = 0.15;
    if (def.hp <= 0 && M.phase === 'fight') {
      def.vx = (def.x >= att.x ? 1 : -1) * 420;
      def.vy = -520;
      def.state = 'launched';
      def.plat = -1;
      def.y = Math.min(def.y - 1, -1);
      fighterDown(def, att, ev);
    }
  }
  if (def.hp > 0) {
    att.shadowExecTarget = def.idx;
    att.shadowExecT = C.shadowExecWindow || 5.0;
    att.skill2CD = 0;   // 立即可按 R 瞬移至该对手正上方发动影落破势
  }
  if (!RESIM) {
    ring(def.x, def.y - 58, 170, '127,214,224', 0.48);
    ring(def.x, def.y - 58, 95, '210,165,255', 0.36);
    shake = Math.max(shake, 16);
    flashA = Math.max(flashA, 0.28);
    flashRGB = '127,214,224';
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2, v = rand(140, 360);
      addP({ type: 'spark', x: def.x, y: def.y - 58, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rgb: k % 2 ? '127,214,224' : '210,165,255', life: 0.42, max: 0.42, w: 2.2 });
    }
    addP({ type: 'text', text: '✦ 影印满盈 · 魂噬！', x: def.x, y: def.y - 128, life: 1.15, max: 1.15, rgb: '165,245,255' });
    SFX.heavy();
  }
  hitVisual(ev);
  netEmit(ev);
}
function cloneGone(f, c, broken) {
  const i = f.clones ? f.clones.indexOf(c) : -1; if (i < 0) return;
  if (!RESIM) {
    const rec = CLONE_SK[f.idx + ':' + c.id];
    if (rec && rec.sk) {
      CLONE_FADES.push({ sk: rec.sk, x: c.x, y: c.y || 0, owner: f.idx, tint: f.look.slash, at: performance.now(), sub: !!c.sub });
      if (CLONE_FADES.length > 24) CLONE_FADES.splice(0, CLONE_FADES.length - 24);
    }
  }
  f.clones.splice(i, 1);
  delete CLONE_SK[f.idx + ':' + c.id];
  if (broken) {
    // 碎影余波：极低伤害、不削减架势，为附近对手叠加 2 层影印
    const bx = c.x, by = (c.y || 0) - 50;
    const boomR = 140;
    for (const foe of foesOf(f)) {
      if (!foe || foe.hp <= 0 || foe.invul > 0) continue;
      if (Math.abs(foe.x - bx) <= boomR && Math.abs(foe.y - (c.y || 0)) <= 120) {
        if (foe.hp > 1) {
          const dmg = Math.max(2, Math.round(5 * (f.ch.bal ? f.ch.bal.skill || 1 : 1)));
          foe.hp = Math.max(1, foe.hp - dmg);
          foe.sinceHit = 0; foe.lagDelay = 0.3;
        }
        addShadowMark(f, foe, 2);
        if (!RESIM) {
          for (let k = 0; k < 6; k++) addP({ type: 'spark', x: foe.x, y: foe.y - 60 + rand(-20, 20), vx: rand(-160, 160), vy: rand(-100, 60), rgb: '127,214,224', life: 0.28, max: 0.28, w: 1.8 });
        }
      }
    }
    if (!RESIM) {
      ring(bx, by, 90, '127,214,224', 0.35);
      shake = Math.max(shake, 5);
      SFX.poof();
    }
  }
  if (RESIM) return;
  smoke(c.x, (c.y || 0) - 50, broken ? 14 : 7);
  if (broken) { addP({ type: 'text', text: '破影印', x: c.x, y: (c.y || 0) - 120, life: 0.6, max: 0.6, rgb: f.look.slash }); SFX.poof(); }
}
function clearClones(f) { for (const c of (f.clones || []).slice()) cloneGone(f, c, false); }
// 雾身每帧：先走寿命，再走动作。冲刺中（万影归一）的雾身直线扑向目标，扑中或时间到就散；
// 平时的雾身找最近的对手：离得远就走过去（只在自己站的那一层走，不会跳），走到 reach 以内就停下出刀。
function cloneTarget(f, c) {
  let best = null, bd = Infinity;
  for (const e of foesOf(f)) {
    if (!e || e.hidden || e.hp <= 0) continue;
    const d = Math.abs(e.x - c.x) + Math.abs(e.y - (c.y || 0)) * 0.6;
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
function cloneWalkTo(c, nx) {
  const P = c.p >= 0 && (mapPlats() || [])[c.p];
  if (P) {
    c.x = clamp(nx, P.x - P.w / 2 + 8, P.x + P.w / 2 - 8);
    c.y = platformY(P, c.x);
  } else {
    c.x = clamp(nx, WALL, STAGE_W - WALL);
  }
}
const CLONE_SWING = 0.34, CLONE_SWING_HIT = 0.16;   // 一刀 0.34 秒，出刀 0.16 秒时判定
function cloneTick(f) {
  if (f.swapFreezeT > 0) f.swapFreezeT = Math.max(0, f.swapFreezeT - STEP);
  if (!f.clones || !f.clones.length) return;
  const C = f.ch.clone || { life: 12, leash: 0 };
  const fight = M.phase === 'fight';
  for (const c of f.clones.slice()) {
    c.t += STEP;
    c.hurtT = Math.max(0, (c.hurtT || 0) - STEP);
    if (c.dashT > 0) { cloneDash(f, c, C); continue; }
    if (c.t >= C.life || (C.leash > 0 && Math.abs(c.x - f.x) > C.leash) || f.hp <= 0) { cloneGone(f, c, false); continue; }
    if (!fight) { c.vx = 0; c.swingT = 0; continue; }
    c.atkCD = Math.max(0, (c.atkCD || 0) - STEP);
    const tg = cloneTarget(f, c);
    if (c.swingT > 0) {
      c.vx = 0;
      const before = c.swingT;
      c.swingT = Math.max(0, c.swingT - STEP);
      if (!c.swingHit && before > CLONE_SWING - CLONE_SWING_HIT && c.swingT <= CLONE_SWING - CLONE_SWING_HIT) { c.swingHit = true; cloneStrike(f, c, C); }
      continue;
    }
    if (!tg) { c.vx = 0; continue; }
    const dx = tg.x - c.x;
    if (Math.abs(dx) > 4) c.face = dx > 0 ? 1 : -1;
    const reach = C.reach || 92;
    if (Math.abs(dx) > reach * 0.8) {
      c.vx = c.face * (C.walk || 260) * (f.slowT > 0 ? 0.6 : 1);
      cloneWalkTo(c, c.x + c.vx * STEP);
    } else {
      c.vx = 0;
      if (c.atkCD <= 0 && Math.abs(tg.y - (c.y || 0)) < 150) {
        c.swingT = CLONE_SWING; c.swingHit = false; c.atkCD = C.atkCD || 1.1;
        if (!RESIM) SFX.swing();
      }
    }
  }
}
// 雾身的一刀：低伤害、不削架势，命中叠影印。只打一个人
function cloneStrike(f, c, C) {
  const reach = C.reach || 92, cy = c.y || 0;
  const box = c.face > 0 ? [c.x - 10, cy - 115, c.x + reach + 14, cy] : [c.x - reach - 14, cy - 115, c.x + 10, cy];
  if (!RESIM) addP({ type: 'slash', x: c.x + c.face * 42, y: cy - 62, ang: c.face > 0 ? -0.35 : Math.PI + 0.35, len: 130, life: 0.2, max: 0.2, rgb: f.look.slash });
  for (const e of foesOf(f)) {
    if (!e || e.hidden || e.hp <= 0 || invulVs(e, f)) continue;
    const hu = hurtbox(e);
    if (!overlap(box, hu)) continue;
    const dmg = Math.max(2, Math.round((C.atkDmg || 10) * ((f.ch.bal && f.ch.bal.normal) || 1)));
    applyHit(f, e, { dmg, kb: [140, -40], stun: 0.22, hs: 0.04, cloneEcho: true, noGuardDrain: true, guardBreakMul: 0, guardDamage: 0, blockGuardDamage: 0,
      shadowMark: C.atkMark || 2, noScale: true, srcX: c.x, dir: c.face }, [(Math.max(box[0], hu[0]) + Math.min(box[2], hu[2])) / 2, (Math.max(box[1], hu[1]) + Math.min(box[3], hu[3])) / 2]);
    return true;
  }
  return false;
}
// 万影归一：雾身化作一道影子扑向目标，扑中就打一下（叠 dashMark 层影印）并散掉；扑空 dashT 用完也散掉
const CLONE_DASH_SPD = 2300;
function cloneDash(f, c, C) {
  c.dashT = Math.max(0, c.dashT - STEP);
  const tg = fighterByIdx(c.dashTg);
  if (!tg || tg.hidden || tg.hp <= 0) { cloneGone(f, c, false); return; }
  const tx = tg.x, ty = tg.y - 55, cy = (c.y || 0) - 55;
  const dx = tx - c.x, dy = ty - cy, d = Math.hypot(dx, dy) || 1;
  const stepD = Math.min(d, CLONE_DASH_SPD * STEP);
  c.x += dx / d * stepD; c.y = (c.y || 0) + dy / d * stepD; c.p = -1;
  if (Math.abs(dx) > 2) c.face = dx > 0 ? 1 : -1;
  c.vx = c.face * CLONE_DASH_SPD;
  if (!RESIM && Math.floor(c.dashT / 0.03) !== Math.floor((c.dashT + STEP) / 0.03)) addP({ type: 'smoke', x: c.x, y: (c.y || 0) - 50, vx: -c.face * 60, vy: 0, drag: 4, life: 0.3, max: 0.3, r: 12 });
  if (overlap(cloneBox(c), hurtbox(tg))) {
    if (!invulVs(tg, f)) {
      const dmg = Math.max(2, Math.round((C.dashDmg || 8) * ((f.ch.bal && f.ch.bal.ult) || 1)));
      applyHit(f, tg, { dmg, kb: [120, -60], stun: 0.28, hs: 0.05, ult: true, cloneEcho: true, noGuardDrain: true, guardBreakMul: 0, guardDamage: 0, blockGuardDamage: 0,
        shadowMark: C.dashMark || 3, noScale: true, srcX: c.x, dir: c.face }, [tg.x, tg.y - 60]);
    }
    if (!RESIM) ring(tg.x, tg.y - 58, 60, f.look.slash, 0.25);
    cloneGone(f, c, false);
    return;
  }
  if (c.dashT <= 0) cloneGone(f, c, false);
}
// 攻击框碰到对手的雾身：雾身挨一下（0.2 秒内同一个雾身只算一下），挨满 hits 下就碎；攻击本身不受影响
function hitClones(box, attIdx) {
  const att = fighterByIdx(attIdx);
  for (const o of foesOf(att)) {
    if (!o.clones || !o.clones.length) continue;
    for (const c of o.clones.slice()) {
      if (c.dashT > 0 || c.hurtT > 0 || !overlap(box, cloneBox(c))) continue;
      c.hurtT = 0.2;
      c.hp = (c.hp !== undefined ? c.hp : 3) - 1;
      if (!RESIM) {
        ring(c.x, (c.y || 0) - 50, 42, att.look.slash, 0.2);
        if (c.hp > 0) addP({ type: 'text', text: `${c.hp}/${c.maxHp || 3}`, x: c.x, y: (c.y || 0) - 112, life: 0.5, max: 0.5, rgb: '230,245,255' });
      }
      if (c.hp <= 0) {
        cloneGone(o, c, true);
        att.meter = Math.min(100, (att.meter || 0) + ((o.ch.clone || {}).breakMeter || 0));
        if (typeof mapFavOn === 'function' && mapFavOn(o)) {
          if (M.map === 'bamboo') {
            o.meter = Math.min(100, (o.meter || 0) + 12);
          } else if (M.map === 'wine' && att.hp > 0) {
            att.guard = Math.max(0, att.guard - 15);
            att.vx = -att.face * 180;
            if (!RESIM) addP({ type: 'text', text: '雾震', x: c.x, y: (c.y || 0) - 100, life: 0.6, max: 0.6, rgb: o.look.slash });
          }
        }
      }
    }
  }
}
// 按 R 时换到哪个雾身：只能传送至本体留下的真身雾身（!c.sub）
// 支持方向选择；若未指定方向或未匹配到，则随机或按最近距离拣选一个真身雾身
function steerClone(f, foe) {
  const primaryClones = (f.clones || []).filter(c => !c.sub);
  if (!primaryClones.length) return null;
  const h = (f.ctrl && f.ctrl.held) || {};
  if (h.down) return primaryClones[0];
  const dir = (h.right ? 1 : 0) - (h.left ? 1 : 0);
  if (dir) {
    let best = null;
    for (const c of primaryClones) {
      const d = (c.x - f.x) * dir;
      if (d > 1 && (!best || d < (best.x - f.x) * dir)) best = c;
    }
    if (best) return best;
  }
  return null;
}
function cloneMark(f, foe) {
  let best = null;
  // 高亮显示真身雾身中离对手最近的
  const primaryClones = (f.clones || []).filter(c => !c.sub);
  for (const c of primaryClones) if (!best || Math.abs(c.x - foe.x) < Math.abs(best.x - foe.x)) best = c;
  return best;
}
function pickClone(f, foe) {
  const primaryClones = (f.clones || []).filter(c => !c.sub);
  if (!primaryClones.length) return null;
  const steered = steerClone(f, foe);
  if (steered) return steered;
  // 未按方向选择：随机授予一个真身雾身（在真身列表中随机选择）
  const idx = Math.floor(grnd() * primaryClones.length);
  return primaryClones[idx] || primaryClones[0];
}
function smoke(x, y, n) {
  for (let i = 0; i < n; i++) addP({ type: 'smoke', x: x + rand(-18, 18), y: y + rand(-30, 30), vx: rand(-90, 90), vy: rand(-90, 20), drag: 3, life: rand(0.4, 0.7), max: 0.7, r: rand(10, 22) });
}
