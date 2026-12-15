// ======================= 五诀战斗体系 AI 决策模块 =======================
// 让电脑侠客通过与人类完全一致的 Ctrl 输入管线（sigArt / qiSurge / qiYield / chainBreak / riposte）
// 合理运用 = / + / - / * / / 五诀，并按难度档位（L.skill / L.read / L.breaker）平滑分级。
// 所有随机判断均通过 brain.chance()（联机回滚时自动走 grnd()），确保 100% 确定性。
const AI_SIG_PROFILE = {
  qingfeng:   { min: 65,  max: 210, role: 'gapClose', use: (m) => m.sigRecastT > 0 || true },
  feiying:    { min: 90,  max: 340, role: 'poke',     use: (m, o, d) => m.sigRecastT > 0 ? d < 390 : d > 95 },
  tieshan:    { min: 40,  max: 165, role: 'burst' },
  lingshuang: { min: 110, max: 205, role: 'poke' },
  liuyun:     { min: 110, max: 320, role: 'poke' },
  leiming:    { min: 30,  max: 125, role: 'burst' },
  moyu:       { min: 60,  max: 195, role: 'burst' },
  yuehua:     { min: 95,  max: 300, role: 'poke' },
  yanling:    { min: 45,  max: 210, role: 'antiAir',  use: (m) => !m.onGround() || m.y < -20 },
  yuxiao:     { min: 120, max: 350, role: 'poke',     use: (m, o, d) => (m.notes || 0) >= 1 || d > 180 },
  zuixian:    { min: 45,  max: 160, role: 'burst' },
  gouchen:    { min: 80,  max: 235, role: 'gapClose' },
  lingque:    { min: 100, max: 320, role: 'antiAir' },
  liying:     { min: 45,  max: 175, role: 'burst',    use: (m, o, d) => (o.shadowMarks || 0) >= 5 || d < 155 },
  cixian:     { min: 70,  max: 270, role: 'poke' },
  qianji:     { min: 95,  max: 360, role: 'poke',     use: (m) => projs.some(p => p.kind === 'ironball' && p.owner === m.idx && !p.dead) || true },
  chixiao:    { min: 55,  max: 185, role: 'burst',    use: (m, o, d) => (o.burnT || 0) > 0 || d < 165 },
  xuanji:     { min: 95,  max: 280, role: 'gapClose' },
  qingluan:   { min: 40,  max: 190, role: 'support',  use: (m, o, d) => m.hp < m.maxHp * 0.8 || d < 145 },
  xuanwu:     { min: 40,  max: 180, role: 'burst' },
  yalie:      { min: 40,  max: 165, role: 'burst',    use: (m, o, d) => m.hp < m.maxHp * 0.85 || d < 140 },
};

if (typeof AIBrain !== 'undefined') {
  AIBrain.prototype.aiFiveArts = function aiFiveArts(me, foe, d, to) {
    if (!me || !foe || me.hp <= 0 || foe.hp <= 0 || M.phase !== 'fight') return false;
    const L = this.L || {};
    const sk = L.skill || 0.3;
    const rd = L.read || 0;
    const meter = me.meter || 0;
    // 凌雀的绝顶 / 天道靠「引爆 → 大招续印记」打连段，要攒满气给大招：五诀里花气的招（卸力、连携、拆招、秘传）都不用
    if (me.ch && me.ch.id === 'lingque' && (L.ult || 0) >= 0.9) return false;
    const sit = typeof this.evaluateSituation === 'function' ? this.evaluateSituation(me, foe, d, to) : null;

    // 1. 卸力化劲（- / qiYield）：在格挡硬直、撤退姿态或墙角高威胁时主动脱困（寻常及以上）
    if (sk >= 0.35 && (me.qiYieldCD || 0) <= 0 && meter >= 30) {
      const cornered = me.x < WALL + 150 || me.x > STAGE_W - WALL - 150;
      const lowGuard = (me.guard || 100) < (me.maxGuard || 100) * 0.38;
      const inBlock = me.state === 'blockstun';
      const highThreatRetreat = sit && sit.posture === 'retreat' && sit.threat >= 0.65 && d < 170 && AI_FREE.includes(me.state);
      if ((inBlock && (cornered || lowGuard) && meter >= 40) || highThreatRetreat) {
        if (this.chance(highThreatRetreat ? (0.10 + rd * 0.16) : (0.08 + rd * 0.14))) {
          this.stopAll();
          this.press('qiYield', 'fivearts_yield');
          return true;
        }
      }
    }

    // 2. 破势连携（* / chainBreak）：命中确认或破防回气窗口内衔接连携追击（劲敌及以上）
    if (sk >= 0.65 && !me.chainBreakUsed && meter >= 50 && (me.qiYieldLockT || 0) <= 0) {
      const canChain = (me.state === 'attack' || me.state === 'skill') && me.hitConfirmed && AI_HURT.includes(foe.state);
      const gbWindow = (foe.guardBreakBonusT || 0) > 0.05;
      const killZone = foe.hp < foe.maxHp * 0.38 || meter >= 75 || gbWindow || (sit && sit.posture === 'press');
      if (canChain && d < 225 && this.chance(gbWindow ? (0.35 + rd * 0.30) : (killZone ? 0.22 + rd * 0.25 : 0.08 + rd * 0.12))) {
        this.press('chainBreak', 'fivearts_chain');
        return true;
      }
    }

    // 3. 拆招反制（/ / riposte）：面对近战可预判攻击精准拆招（防守姿态提升倾向）
    if (sk >= 0.65 && (me.riposteCD || 0) <= 0 && me.onGround() && AI_FREE.includes(me.state) && foe.state === 'attack' && foe.move && !foe.move.unblockable) {
      const tHit = (foe.move.su || 0.05) - foe.t;
      const defBonus = sit && sit.posture === 'defend' ? 0.07 : 0;
      if (d < 175 && tHit >= 0.03 && tHit <= 0.14 && this.seen && this.chance(0.05 + rd * 0.18 + defBonus)) {
        this.stopAll();
        this.press('riposte', 'fivearts_riposte');
        return true;
      }
    }

    // 4. 秘传绝式（= / sigArt）与 燃元增幅（+ / qiSurge）
    const prof = AI_SIG_PROFILE[me.ch && me.ch.id];
    const sigDef = typeof FIVE_ARTS_SIG !== 'undefined' && FIVE_ARTS_SIG[me.ch && me.ch.id];
    if (!prof || !sigDef) return false;
    const isRecast = !!(sigDef.recast && me.sigRecastT > 0);
    const isRipostePunish = !isRecast && (me.ripostePunishT || 0) > 0.05;
    const isGbWindow = !isRecast && (foe.guardBreakBonusT || 0) > 0.05;
    const effCost = (isRecast || isRipostePunish) ? 0 : (sigDef.cost || 0);
    const sigReady = isRecast || ((me.sigCD || 0) <= 0 && meter >= effCost);
    const canSig = sigReady && (me.qiYieldLockT || 0) <= 0 && (AI_FREE.includes(me.state) || (!me.onGround() && me.state === 'air') || (me.state === 'attack' && me.hitConfirmed));
    if (!canSig) return false;
    // 对手被挑飞时把追击留给各侠客自己的连段路线（凌雀引爆后续大招、换影追击等），秘传绝式不抢这一拍
    if (!isRecast && foe.state === 'launched') return false;
    if (!isRecast && (d < prof.min || d > prof.max)) return false;
    if (!isRipostePunish && prof.use && !prof.use(me, foe, d)) return false;

    const sigProb = isRipostePunish ? (0.45 + sk * 0.35)
      : isGbWindow ? (0.30 + sk * 0.25)
      : isRecast ? (0.18 + sk * 0.25)
      : (sk < 0.35 ? 0.015 : 0.03 + sk * 0.08);
    if (aiInv(foe, me) <= 0 && this.chance(sigProb)) {
      // 绝顶/天道在斩杀线或高气量时先燃元增幅（+）强化秘传绝式
      if (!isRecast && sk >= 0.85 && !me.qiSurgeUsed && !(me.qiSurgeT > 0) && meter >= 65 && (foe.hp < foe.maxHp * 0.42 || meter >= 80) && this.chance(0.45)) {
        this.press('qiSurge', 'fivearts_surge');
      }
      this.press('sigArt', 'fivearts_sig');
      return true;
    }
    return false;
  };
}
