// ======================= AI 态势感知与多维战术推演引擎 =======================
// 在不提高反应速度或盲目堆高进攻频率的前提下，让电脑侠客以低开销缓存（每 0.12s 刷新一次，
// 零随机数、100% 回滚确定性）综合评估自身战力、敌方战力、有效射程、技能收益、冷却、站位与威胁，
// 自主决策五种战术姿态：press（压制）/ kite（拉扯）/ defend（防守）/ retreat（撤退）/ support（援护）。
const AI_HERO_EFFECTIVE_RANGE = {
  qingfeng:   { idealMin: 76,  idealMax: 175, sweetspot: 122, kiteFloor: 62,  engageMax: 250 },
  feiying:    { idealMin: 56,  idealMax: 140, sweetspot: 96,  kiteFloor: 48,  engageMax: 270 },
  tieshan:    { idealMin: 58,  idealMax: 138, sweetspot: 94,  kiteFloor: 50,  engageMax: 210 },
  lingshuang: { idealMin: 142, idealMax: 198, sweetspot: 168, kiteFloor: 126, engageMax: 260 },
  liuyun:     { idealMin: 170, idealMax: 320, sweetspot: 245, kiteFloor: 135, engageMax: 380 },
  leiming:    { idealMin: 64,  idealMax: 148, sweetspot: 104, kiteFloor: 52,  engageMax: 240 },
  moyu:       { idealMin: 245, idealMax: 420, sweetspot: 325, kiteFloor: 185, engageMax: 480 },
  yuehua:     { idealMin: 125, idealMax: 275, sweetspot: 195, kiteFloor: 100, engageMax: 330 },
  yanling:    { idealMin: 120, idealMax: 260, sweetspot: 185, kiteFloor: 95,  engageMax: 340 },
  yuxiao:     { idealMin: 190, idealMax: 350, sweetspot: 265, kiteFloor: 145, engageMax: 410 },
  zuixian:    { idealMin: 68,  idealMax: 158, sweetspot: 110, kiteFloor: 54,  engageMax: 230 },
  gouchen:    { idealMin: 82,  idealMax: 220, sweetspot: 148, kiteFloor: 65,  engageMax: 290 },
  lingque:    { idealMin: 110, idealMax: 280, sweetspot: 190, kiteFloor: 90,  engageMax: 360 },
  liying:     { idealMin: 85,  idealMax: 210, sweetspot: 145, kiteFloor: 70,  engageMax: 300 },
  cixian:     { idealMin: 115, idealMax: 265, sweetspot: 185, kiteFloor: 92,  engageMax: 330 },
  qianji:     { idealMin: 180, idealMax: 360, sweetspot: 265, kiteFloor: 135, engageMax: 430 },
  yalie:      { idealMin: 66,  idealMax: 160, sweetspot: 110, kiteFloor: 54,  engageMax: 270 },
  chixiao:    { idealMin: 84,  idealMax: 190, sweetspot: 132, kiteFloor: 66,  engageMax: 290 },
  xuanji:     { idealMin: 210, idealMax: 380, sweetspot: 290, kiteFloor: 160, engageMax: 440 },
  qingluan:   { idealMin: 200, idealMax: 345, sweetspot: 270, kiteFloor: 155, engageMax: 400 },
  xuanwu:     { idealMin: 66,  idealMax: 152, sweetspot: 108, kiteFloor: 54,  engageMax: 245 },
};

function aiHeroEffectiveRange(id) {
  return AI_HERO_EFFECTIVE_RANGE[id] || { idealMin: 85, idealMax: 190, sweetspot: 135, kiteFloor: 68, engageMax: 260 };
}

function aiFighterPowerScore(f) {
  if (!f || f.hp <= 0) return 0;
  const hpPct = clamp(f.hp / Math.max(1, f.maxHp), 0, 1);
  const gPct = clamp((f.guard !== undefined ? f.guard : (f.maxGuard || 100)) / Math.max(1, f.maxGuard || 100), 0, 1);
  const mPct = clamp((f.meter || 0) / 100, 0, 1);
  let cdReady = 0;
  if ((f.skillCD || 0) <= 0.15) cdReady += 0.34;
  if ((f.skill2CD || 0) <= 0.15) cdReady += 0.34;
  if ((f.sigCD || 0) <= 0.15) cdReady += 0.18;
  if ((f.breakCD || 0) <= 0.15) cdReady += 0.14;
  let buffs = 0;
  if ((f.armorT || 0) > 0.05) buffs += 0.14;
  if ((f.buffT || 0) > 0.05) buffs += 0.12;
  if ((f.qiSurgeT || 0) > 0.05) buffs += 0.12;
  if ((f.ripostePunishT || 0) > 0.05) buffs += 0.14;
  if (f.ch) {
    if (f.ch.id === 'yuxiao' && (f.notes || 0) >= 2) buffs += 0.07;
    else if (f.ch.id === 'zuixian' && (f.drunk || 0) >= 50) buffs += 0.08;
    else if (f.ch.id === 'moyu' && (f.fu || 0) >= 2) buffs += 0.07;
    else if (f.ch.id === 'liying' && (f.clones || []).length >= 2) buffs += 0.08;
    else if (f.ch.id === 'qianji' && typeof projs !== 'undefined' && projs.some(p => p.kind === 'ironball' && p.owner === f.idx && !p.dead)) buffs += 0.10;
  }
  return hpPct * 0.42 + gPct * 0.18 + mPct * 0.18 + cdReady * 0.22 + buffs;
}

if (typeof AIBrain !== 'undefined') {
  AIBrain.prototype.evaluateSituation = function evaluateSituation(me, foe, d, to) {
    const prev = this.sit;
    if (prev && prev.foeIdx === foe.idx && prev.heroId === (me.ch && me.ch.id) && clock >= prev.t && clock - prev.t < 0.12) {
      prev.d = d;
      return prev;
    }
    const id = (me.ch && me.ch.id) || '';
    const eff = aiHeroEffectiveRange(id);
    const prof = typeof aiHeroTactic === 'function' ? aiHeroTactic(id) : { style: 'balanced', teamRole: 'skirmisher' };
    const myPower = aiFighterPowerScore(me);
    const foePower = aiFighterPowerScore(foe);
    const powerDelta = myPower - foePower;

    const myHpPct = clamp(me.hp / Math.max(1, me.maxHp), 0, 1);
    const foeHpPct = clamp(foe.hp / Math.max(1, foe.maxHp), 0, 1);
    const myGuardPct = clamp((me.guard !== undefined ? me.guard : (me.maxGuard || 100)) / Math.max(1, me.maxGuard || 100), 0, 1);
    const foeGuardPct = clamp((foe.guard !== undefined ? foe.guard : (foe.maxGuard || 100)) / Math.max(1, foe.maxGuard || 100), 0, 1);

    const selfCornered = (me.x < WALL + 155 && to > 0) || (me.x > STAGE_W - WALL - 155 && to < 0);
    const foeCornered = (foe.x < WALL + 165 && to < 0) || (foe.x > STAGE_W - WALL - 165 && to > 0);
    const highGround = me.y <= foe.y - 48;
    const lowGround = foe.y <= me.y - 48;
    const inInk = typeof inkZoneAt === 'function' && !!inkZoneAt(me.x, me.y);

    let positionalEdge = 0;
    if (foeCornered) positionalEdge += 0.45;
    if (selfCornered) positionalEdge -= 0.45;
    if (highGround) positionalEdge += 0.22;
    else if (lowGround) positionalEdge -= 0.18;
    if (inInk) positionalEdge += 0.10;
    positionalEdge = clamp(positionalEdge, -1, 1);

    // 威胁度评估：对手满气、自身残势、背靠墙角、对手霸体/增幅、多人围攻、飞行道具来袭
    let threat = 0;
    if ((foe.meter || 0) >= 100) threat += d < 380 ? 0.34 : 0.20;
    if (myGuardPct < 0.35) threat += 0.26;
    if (selfCornered && d < 240) threat += 0.22;
    if ((foe.armorT || 0) > 0.05 && d < 220) threat += 0.18;
    if ((foe.qiSurgeT || 0) > 0.05 || (foe.buffT || 0) > 0.05) threat += 0.16;
    if (myHpPct < 0.32) threat += 0.18;
    let nearbyFoes = 1;
    let allyNeed = null;
    if (typeof isMulti === 'function' && isMulti() && typeof foesOf === 'function') {
      const foes = foesOf(me);
      for (let i = 0; i < foes.length; i++) {
        const e = foes[i];
        if (e === foe || e.hidden || e.hp <= 0) continue;
        if (Math.abs(e.x - me.x) < 280 && Math.abs(e.y - me.y) < 160) nearbyFoes++;
      }
      if (nearbyFoes > 1) threat += Math.min(0.4, (nearbyFoes - 1) * 0.22);
      if (typeof sideFighters === 'function' && typeof fighterTeam === 'function') {
        const allies = sideFighters(fighterTeam(me));
        for (let i = 0; i < allies.length; i++) {
          const a = allies[i];
          if (a === me || a.hidden || a.hp <= 0) continue;
          const aHp = a.hp / Math.max(1, a.maxHp);
          const distA = Math.abs(a.x - me.x);
          const hurting = AI_HURT.includes(a.state) || aHp < 0.42;
          if (hurting && distA < 440) {
            const attacker = a.lastHitByIdx >= 0 && typeof fighterByIdx === 'function' ? fighterByIdx(a.lastHitByIdx) : null;
            if (!allyNeed || aHp < allyNeed.hpPct) {
              allyNeed = { urgent: aHp < 0.36 || AI_HURT.includes(a.state), ally: a, attacker, dist: distA, hpPct: aHp };
            }
          }
        }
      }
    }
    threat = clamp(threat, 0, 1);

    let rangeBand = 'mid';
    if (d < eff.kiteFloor) rangeBand = 'pointblank';
    else if (d < eff.idealMin) rangeBand = 'close';
    else if (d <= eff.idealMax) rangeBand = 'sweetspot';
    else if (d > eff.engageMax) rangeBand = 'far';

    const cdsDown = (me.skillCD || 0) > 1.2 && (me.skill2CD || 0) > 1.2;
    const zonerStyle = prof.style === 'zoner' || prof.style === 'setplay' || prof.style === 'footsies' || prof.teamRole === 'zoner' || prof.teamRole === 'support';
    const hasSupportTool = prof.teamRole === 'support' || prof.teamRole === 'vanguard' || prof.teamRole === 'controller' || id === 'qingluan' || id === 'xuanwu' || id === 'yuehua';

    // 五种战术姿态判定（带迟滞保持，避免 AI 左右抽搐）
    let posture = 'press';
    const canReason = (this.L && (this.L.read >= 0.25 || this.L.skill >= 0.55));
    if (!canReason) {
      posture = zonerStyle && d < eff.idealMin ? 'kite' : 'press';
    } else if (allyNeed && allyNeed.urgent && myHpPct > 0.35 && (hasSupportTool || allyNeed.dist < 280)) {
      posture = 'support';
    } else if ((threat >= 0.66 && powerDelta < -0.05) || (myGuardPct < 0.26 && d < 210) || (myHpPct < 0.30 && cdsDown && foeHpPct > 0.40 && nearbyFoes >= 1)) {
      posture = 'retreat';
    } else if ((foe.armorT > 0.05 && d < 190) || (foe.meter >= 100 && d < 240 && (me.breakCD || 0) > 0.4) || (threat >= 0.48 && powerDelta < 0.05)) {
      posture = 'defend';
    } else if (
      (me.ripostePunishT || 0) > 0.05 ||
      (foe.guardBreakBonusT || 0) > 0.05 ||
      foeGuardPct < 0.36 ||
      foeCornered ||
      foeHpPct < 0.28 ||
      powerDelta > 0.14 ||
      (foe.breakCD || 0) > 1.0
    ) {
      posture = 'press';
    } else if (zonerStyle || (cdsDown && d >= eff.kiteFloor)) {
      posture = 'kite';
    } else {
      posture = powerDelta >= -0.06 ? 'press' : 'defend';
    }

    // 姿态平滑迟滞（0.32s），紧急援护与危急撤退可立即切入
    if (prev && prev.posture && prev.posture !== posture && posture !== 'retreat' && posture !== 'support') {
      if (clock < (prev.holdUntil || 0)) posture = prev.posture;
    }

    const sit = {
      t: clock,
      heroId: id,
      foeIdx: foe.idx,
      d,
      myPower,
      foePower,
      powerDelta,
      threat,
      positionalEdge,
      selfCornered,
      foeCornered,
      highGround,
      rangeBand,
      eff,
      nearbyFoes,
      allyNeed,
      cdsDown,
      posture,
      holdUntil: (prev && prev.posture === posture) ? (prev.holdUntil || clock) : (clock + 0.32),
    };
    this.sit = sit;
    return sit;
  };

  // 按当前态势与对手状态评估具体招式/技能的战术有效性（减少无效空挥与硬撞霸体）
  AIBrain.prototype.evalSkillEffectiveness = function evalSkillEffectiveness(me, foe, key, d, sit) {
    if (!sit) return 1;
    let w = 1;
    const isSkill = key === 'skill' || key === 'skill2';
    const id = key === 'skill' ? me.ch.skill : key === 'skill2' ? me.ch.skill2 : null;
    const K = id ? (AI_KIT[id] || {}) : {};
    const foeGuardPct = (foe.guard !== undefined ? foe.guard : (foe.maxGuard || 100)) / Math.max(1, foe.maxGuard || 100);

    // 对手正处于霸体中：减少普通近战硬换，优先重破/不可挡/拉扯
    if ((foe.armorT || 0) > 0.05) {
      if (key === 'l1' || key === 'dl') w *= 0.45;
      else if (key === 'cs2') w *= 1.35;
      else if (K.role === 'proj' || K.pull) w *= 1.15;
    }
    // 对手架势偏低（<42%）：大幅提升破防技与重蓄力权重
    if (foeGuardPct < 0.42) {
      if (key === 'cs2' || key === 'dl') w *= 1.28;
      if (isSkill && (K.role === 'rush' || K.role === 'zone')) w *= 1.18;
    }
    // 居高临下优势：高台压制提升近战下劈/突进收益
    if (sit.highGround && (key === 'dl' || key === 'air' || K.role === 'rush')) w *= 1.20;

    // 英雄特化射程匹配：例如凌霜枪尖（142–198px）优先甜区普攻/点刺，贴身过近时避开弱化普攻
    if (me.ch && me.ch.id === 'lingshuang') {
      if (key === 'l1' || key === 'dl') {
        if (d >= 142 && d <= 200) w *= 1.32;
        else if (d < 78) w *= 0.55;
      }
    } else if (me.ch && me.ch.id === 'xuanwu') {
      if (id === 'shellbash' && d >= 90 && d <= 310) w *= 1.22;
      if (id === 'earthfort' && ((me.guard || 100) < (me.maxGuard || 100) * 0.55 || sit.nearbyFoes >= 2)) w *= 1.35;
    } else if (me.ch && me.ch.id === 'qianji') {
      if (id === 'throwball' && d >= 160) w *= 1.25;
      if (id === 'ballspike' && sit.posture === 'press') w *= 1.22;
    }

    // 依据当前姿态微调行动倾向
    if (sit.posture === 'press') {
      if (d > sit.eff.idealMax && (K.role === 'rush' || K.pull)) w *= 1.24;
      if (sit.foeCornered && (key === 'cs2' || K.role === 'zone')) w *= 1.20;
    } else if (sit.posture === 'kite') {
      if (K.role === 'proj' || K.role === 'trap') w *= 1.28;
      if (K.role === 'rush' && d < sit.eff.idealMax) w *= 0.62;
      if (key === 'air') w *= 0.65;
    } else if (sit.posture === 'defend') {
      if ((key === 'cs2' && !((foe.armorT || 0) > 0.05)) || key === 'air') w *= 0.55;
      if (K.role === 'proj' && d > sit.eff.idealMin) w *= 1.12;
    } else if (sit.posture === 'retreat') {
      if (K.role === 'rush' || key === 'cs2' || key === 'air') w *= 0.35;
      if (K.role === 'proj' || K.role === 'trap') w *= 1.15;
    } else if (sit.posture === 'support') {
      if (K.role === 'zone' || K.pull || K.role === 'proj') w *= 1.22;
    }
    return clamp(w, 0.15, 1.55);
  };
}
