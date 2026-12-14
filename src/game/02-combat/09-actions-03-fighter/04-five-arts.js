// ======================= 五诀战斗体系（= / + / - / * / /） =======================
// 本文件：五诀通用机制与 20 位侠客秘传绝式（=）及破势连携（*）调度引擎。
//   = (sigArt)     秘传绝式：每位侠客独有的第 4 个标志性武学（冷却 6~9s，0~15 气）
//   + (qiSurge)    燃元增幅：耗 25 气（每套连招限 1 次），2.5s 内强化下一次重击/Q/R/=
//   - (qiYield)    卸力化劲：耗 20 气（冷却 7s），取消收招或格挡硬直向后卸力滑步
//   * (chainBreak) 破势连携：耗 30 气（每套连招限 1 次），命中确认后破招疾进衔接连携技
//   / (riposte)    拆招反制：0 气（冷却 5s），10 帧精准拆招架势；↓+/ 跃步避低
// 所有随机与物理量均走确定性逻辑，保障回滚联机与录像回放 100% 一致。
const FIVE_ARTS = {
  SURGE_COST: 25,
  SURGE_DUR: 2.5,
  YIELD_COST: 20,
  YIELD_CD: 7.0,
  YIELD_INVUL: 0.10,
  YIELD_LOCK: 0.23,
  CHAIN_COST: 30,
  CHAIN_HITSTOP: 0.067,
  RIPOSTE_CD: 5.0,
  RIPOSTE_ACTIVE: 0.17,
  RIPOSTE_TOTAL: 0.30,
  RIPOSTE_STAGGER: 0.37,
  RIPOSTE_METER: 15,
  RIPOSTE_PUNISH_DUR: 1.5,
  GB_MOMENTUM_QI: 10,
  GB_MOMENTUM_YIELD_REFUND: 1.5,
};

// 秘传绝式（=）与破势连携（*）注册表，由 05-five-arts-heroes.js 填充全部 20 位侠客
const FIVE_ARTS_SIG = {};
const FIVE_ARTS_LINKS = {};

function stepFiveArtsTimers(f, foe) {
  f.sigCD = Math.max(0, (f.sigCD || 0) - STEP);
  f.qiSurgeT = Math.max(0, (f.qiSurgeT || 0) - STEP);
  f.qiYieldCD = Math.max(0, (f.qiYieldCD || 0) - STEP);
  f.qiYieldLockT = Math.max(0, (f.qiYieldLockT || 0) - STEP);
  f.riposteT = Math.max(0, (f.riposteT || 0) - STEP);
  f.riposteCD = Math.max(0, (f.riposteCD || 0) - STEP);
  f.ripostePunishT = Math.max(0, (f.ripostePunishT || 0) - STEP);
  f.guardBreakBonusT = Math.max(0, (f.guardBreakBonusT || 0) - STEP);
  if (f.sigRecastT > 0) {
    f.sigRecastT = Math.max(0, f.sigRecastT - STEP);
  }
  if (mayhemOn()) {
    f.sigCD = 0;
    f.qiYieldCD = 0;
    f.riposteCD = 0;
  }
  // 当对手恢复中立（非受击/浮空/倒地/被擒且连击清零）时，重置单套连招的 + / * 使用上限
  if (foe && foe.comboHits === 0 && !['hitstun', 'launched', 'knockdown', 'held'].includes(foe.state)) {
    f.qiSurgeUsed = 0;
    f.chainBreakUsed = 0;
    foe.fiveArtsPostChain = 0;
  }
}

function consumeQiSurge(f) {
  if (!f || !(f.qiSurgeT > 0)) return false;
  f.qiSurgeT = 0;
  return true;
}

function fiveArtsBurstFX(f, rgb, radius, text) {
  if (RESIM) return;
  const r = (typeof SETTINGS !== 'undefined' && SETTINGS.reducedFlash) ? radius * 0.72 : radius;
  ring(f.x, f.y - 58, r, rgb, 0.32);
  if (text) {
    addP({ type: 'text', text, x: f.x, y: f.y - 122, life: 0.72, max: 0.72, rgb });
  }
}

function tryQiSurge(f, c) {
  if ((f.meter || 0) < FIVE_ARTS.SURGE_COST || f.qiSurgeUsed || f.qiSurgeT > 0) return false;
  const okState = ['idle', 'walk', 'air', 'dash', 'block'].includes(f.state)
    || (f.state === 'attack' && f.hitConfirmed);
  if (!okState || !c.consume('qiSurge')) return false;
  f.meter = Math.max(0, f.meter - FIVE_ARTS.SURGE_COST);
  f.qiSurgeT = FIVE_ARTS.SURGE_DUR;
  f.qiSurgeUsed = 1;
  fiveArtsBurstFX(f, '255,195,95', 105, '燃元增幅!');
  if (!RESIM && SFX.chargeFull) SFX.chargeFull();
  return false; // 允许同帧继续出招
}

function tryQiYield(f, foe, c) {
  if ((f.qiYieldCD || 0) > 0 || (f.meter || 0) < FIVE_ARTS.YIELD_COST) return false;
  const inAtkRec = f.state === 'attack' && f.move && f.t >= ((f.move.su || 0.05) + (f.move.ac || 0.08)) * 0.6;
  const okState = ['idle', 'walk', 'air', 'block', 'blockstun'].includes(f.state) || inAtkRec;
  if (!okState || !c.consume('qiYield')) return false;
  f.meter = Math.max(0, f.meter - FIVE_ARTS.YIELD_COST);
  f.qiYieldCD = FIVE_ARTS.YIELD_CD;
  f.qiYieldLockT = FIVE_ARTS.YIELD_LOCK;
  endEscape(f);
  f.move = null;
  f.skill = null;
  f.stun = 0;
  f.rooted = false;
  const backDir = foe && Math.abs(foe.x - f.x) > 8 ? (foe.x >= f.x ? -1 : 1) : -f.face;
  f.face = -backDir;
  f.state = 'dash';
  f.t = 0;
  f.dashDir = backDir;
  f.vx = backDir * 560;
  f.vy = f.onGround() ? 0 : Math.min(f.vy, -110);
  f.invul = Math.max(f.invul || 0, FIVE_ARTS.YIELD_INVUL);
  fiveArtsBurstFX(f, '200,218,240', 88, '卸力化劲');
  if (!RESIM) {
    smoke(f.x, f.y - 46, 5);
    SFX.dash();
  }
  return true;
}

function tryRiposte(f, foe, c) {
  if ((f.riposteCD || 0) > 0 || (f.qiYieldLockT || 0) > 0) return false;
  const okState = ['idle', 'walk', 'block'].includes(f.state) && f.onGround();
  if (!okState || !c.consume('riposte')) return false;
  f.riposteCD = FIVE_ARTS.RIPOSTE_CD;
  // ↓ + / ：跃步避低（跨过下段扫腿与贴地暗器）
  if (c.held && c.held.down) {
    f.face = foe && Math.abs(foe.x - f.x) > 8 ? (foe.x >= f.x ? 1 : -1) : f.face;
    f.state = 'air';
    f.t = 0;
    f.y = Math.min(f.y, -2);
    f.vy = -340;
    f.vx = f.face * 220;
    f.invul = Math.max(f.invul || 0, 0.14);
    fiveArtsBurstFX(f, '150,235,255', 74, '跃步避低');
    if (!RESIM) { dust(f.x, 0, 6); SFX.jump(); }
    return true;
  }
  f.face = blockFace(f, foe);
  f.state = 'stance';
  f.t = 0;
  f.stanceT = FIVE_ARTS.RIPOSTE_TOTAL;
  f.riposteT = FIVE_ARTS.RIPOSTE_ACTIVE;
  f.vx *= 0.15;
  fiveArtsBurstFX(f, '255,230,150', 92, '拆招架势');
  if (!RESIM && SFX.block) SFX.block();
  return true;
}

function grantGuardBreakMomentum(f, foe) {
  if (!f || !foe || !(foe.guardBreakBonusT > 0)) return false;
  foe.guardBreakBonusT = 0;
  f.meter = Math.min(100, (f.meter || 0) + FIVE_ARTS.GB_MOMENTUM_QI);
  f.qiYieldCD = Math.max(0, (f.qiYieldCD || 0) - FIVE_ARTS.GB_MOMENTUM_YIELD_REFUND);
  if (!RESIM) {
    addP({ type: 'text', text: '破势回气', x: f.x, y: f.y - 144, life: 0.72, max: 0.72, rgb: '130,235,255' });
  }
  return true;
}

function executeChainBreak(f, foe) {
  const linkFn = FIVE_ARTS_LINKS[f.ch && f.ch.id];
  const ex = consumeQiSurge(f);
  f.meter = Math.max(0, f.meter - FIVE_ARTS.CHAIN_COST);
  f.chainBreakUsed = 1;
  if (foe) foe.fiveArtsPostChain = 1;
  grantGuardBreakMomentum(f, foe);
  endEscape(f);
  f.move = null;
  f.skill = null;
  f.face = foe && Math.abs(foe.x - f.x) > 8 ? (foe.x >= f.x ? 1 : -1) : f.face;
  hitstop = Math.max(hitstop, FIVE_ARTS.CHAIN_HITSTOP);
  if (!RESIM) {
    ring(f.x, f.y - 56, 118, f.look.slash || '233,196,106', 0.34);
    slashLine(f.x + f.face * 24, f.y - 58, -0.35 * f.face, f.look.slash || '255,220,120');
    addP({ type: 'text', text: ex ? '燃元 · 破势连携!' : '破势连携!', x: f.x, y: f.y - 126, life: 0.78, max: 0.78, rgb: ex ? '255,205,90' : (f.look.slash || '233,196,106') });
    SFX.dash();
  }
  if (typeof linkFn === 'function') {
    linkFn(f, foe, ex);
    // 有的连携只放飞行道具、不接普攻（如玉箫的音波）：此时招式已清空，要回到中立，否则下一帧按「出招中」读空招式会报错
    if ((f.state === 'attack' && !f.move) || (f.state === 'skill' && !f.skill)) toNeutral(f);
  } else {
    f.vx = f.face * 560;
    f.vy = f.onGround() ? 0 : Math.min(f.vy, -140);
    startAttack(f, f.onGround() ? 'l3' : 'a1');
    if (f.move) {
      f.move = { ...f.move, dmg: Math.round((f.move.dmg || 12) * (ex ? 1.25 : 1.1)), kb: [240, -340], launch: true, big: true };
    }
  }
  return true;
}

function tryChainBreak(f, foe, c) {
  if ((f.meter || 0) < FIVE_ARTS.CHAIN_COST || f.chainBreakUsed || (f.qiYieldLockT || 0) > 0) return false;
  const foeHit = foe && ['hitstun', 'launched', 'held'].includes(foe.state);
  const canCancel = (f.state === 'attack' && (f.hitConfirmed || foeHit))
    || (f.state === 'skill' && (f.hitConfirmed || foeHit));
  if (!canCancel || !c.consume('chainBreak')) return false;
  return executeChainBreak(f, foe);
}

function executeHeroSigArt(f, foe) {
  const def = FIVE_ARTS_SIG[f.ch && f.ch.id];
  const isRecast = !!(def && def.recast && f.sigRecastT > 0);
  const isRipostePunish = !isRecast && (f.ripostePunishT || 0) > 0;
  const cost = (isRecast || isRipostePunish) ? 0 : ((def && def.cost) || 0);
  if (!isRecast && ((f.sigCD || 0) > 0 || (f.meter || 0) < cost)) return false;
  if ((f.qiYieldLockT || 0) > 0) return false;
  const ex = !isRecast && consumeQiSurge(f);
  if (isRipostePunish) f.ripostePunishT = 0;
  if (!isRecast) {
    f.meter = Math.max(0, (f.meter || 0) - cost);
    const baseCD = ((def && def.cd) || 7.0) * ((BAL[f.ch && f.ch.id] && BAL[f.ch.id].cd) || 1);
    f.sigCD = isRipostePunish ? baseCD * 0.5 : baseCD;
  }
  grantGuardBreakMomentum(f, foe);
  endEscape(f);
  f.face = foe && Math.abs(foe.x - f.x) > 8 ? (foe.x >= f.x ? 1 : -1) : f.face;
  if (def && typeof def.run === 'function') {
    def.run(f, foe, { ex, recast: isRecast });
    if (!RESIM) {
      const label = isRecast && def.recastName ? def.recastName : (isRipostePunish ? `拆招追击 · ${def.name}` : (ex ? `燃元 · ${def.name}` : def.name));
      addP({ type: 'text', text: label, x: f.x, y: f.y - 124, life: 0.8, max: 0.8, rgb: isRipostePunish ? '255,240,145' : (ex ? '255,205,95' : (f.look.slash || '233,196,106')) });
      ring(f.x, f.y - 58, (ex || isRipostePunish) ? 116 : 92, isRipostePunish ? '255,240,145' : (ex ? '255,205,95' : (f.look.slash || '233,196,106')), 0.34);
    }
    return true;
  }
  // 兜底通用秘传斩（确保在任何侠客配置下均可用）
  f.vx = f.face * 420;
  startAttack(f, f.onGround() ? 'hv' : 'a1');
  if (f.move) {
    f.move = { ...f.move, dmg: Math.round((f.move.dmg || 16) * (ex ? 1.25 : 1.08)), big: true, guardBreakMul: ex ? 1.5 : 1.2 };
  }
  fiveArtsBurstFX(f, isRipostePunish ? '255,240,145' : (ex ? '255,205,95' : (f.look.slash || '233,196,106')), 96, isRipostePunish ? '拆招追击' : (ex ? '燃元 · 秘传绝式' : '秘传绝式'));
  return true;
}

function trySigArt(f, foe, c) {
  const okState = ['idle', 'walk', 'air', 'dash'].includes(f.state)
    || (f.state === 'attack' && f.hitConfirmed && f.move && f.t >= (f.move.su || 0.04) + (f.move.ac || 0.08) * 0.6);
  if (!okState) return false;
  const def = FIVE_ARTS_SIG[f.ch && f.ch.id];
  const isRecast = !!(def && def.recast && f.sigRecastT > 0);
  const isRipostePunish = !isRecast && (f.ripostePunishT || 0) > 0;
  const cost = (isRecast || isRipostePunish) ? 0 : ((def && def.cost) || 0);
  if (!isRecast && ((f.sigCD || 0) > 0 || (f.meter || 0) < cost)) return false;
  if (!c.consume('sigArt')) return false;
  return executeHeroSigArt(f, foe);
}

function tryFiveArts(f, foe) {
  const c = f && f.ctrl;
  if (!c || M.phase !== 'fight' || f.hp <= 0) return false;
  tryQiSurge(f, c);
  if (tryQiYield(f, foe, c)) return true;
  if (tryChainBreak(f, foe, c)) return true;
  if (tryRiposte(f, foe, c)) return true;
  if (trySigArt(f, foe, c)) return true;
  return false;
}
