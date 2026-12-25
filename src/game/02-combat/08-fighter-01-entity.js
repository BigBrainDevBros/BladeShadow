/** @module src/game/02-combat/08-fighter-01-entity.js — 08 Fighter 01 Entity module. */

// --- Constants & State ---
const CLONE_SK = {};
const CLONE_FADES = [];

// --- Internal Helpers ---
class Fighter {
  constructor(idx) {
    this.idx = idx; this.setChar(idx);
    this.j = {}; for (const k of JOINTS) this.j[k] = [...POSES.idle[k]]; this.j.sw = POSES.idle.sw;
    this.scarf = []; this.trail = []; this.ghosts = []; this.ghostT = 0;
    this.reset(idx === 0 ? STAGE_W / 2 - 230 : STAGE_W / 2 + 230);
    this.meter = 0;
  }
  setChar(i) {
    if (typeof i === 'string' && CHAR_IDX[i] !== undefined) i = CHAR_IDX[i];
    if (typeof i !== 'number' || isNaN(i) || i < 0 || i >= CHARS.length) i = 0;
    this.chIdx = i; this.ch = CHARS[i]; this.moves = CHAR_MOVES[i];
    let k = '';
    try {
      if (typeof mySkin === 'function') {
        if (typeof M !== 'undefined' && M.mode === 'net') {
          k = this.idx === (typeof localIdx === 'function' ? localIdx() : 0) ? mySkin(this.ch.id) : ((typeof NET !== 'undefined' && NET.peerSkins && NET.peerSkins[this.ch.id]) || '');
        } else {
          k = mySkin(this.ch.id);
        }
      } else if (typeof window !== 'undefined' && window.mySkin) {
        if (typeof M !== 'undefined' && M.mode === 'net') {
          k = this.idx === (typeof localIdx === 'function' ? localIdx() : 0) ? window.mySkin(this.ch.id) : ((typeof NET !== 'undefined' && NET.peerSkins && NET.peerSkins[this.ch.id]) || '');
        } else {
          k = window.mySkin(this.ch.id);
        }
      }
    } catch (e) {}
    this.skinKey = this.dummy ? '' : k;
    let look = null;
    try {
      if (typeof skinLook === 'function' && !this.dummy) {
        look = skinLook(i, k);
      } else if (typeof window !== 'undefined' && window.skinLook && !this.dummy) {
        look = window.skinLook(i, k);
      }
    } catch (e) {}
    this.look = look || { ...this.ch.look, name: this.ch.name };
    this.maxHp = Math.round(this.ch.stat.hp * ((BAL[this.ch.id] || {}).hp || 1) * HERO_HP_SCALE); this.wlen = WEAPON_LEN[this.ch.look.weapon] || 54;
    this.size = this.ch.stat.size || this.ch.size || 1;
    this.maxGuard = this.ch.stat.guardMax || 100;
    this.guard = this.maxGuard;
    this.sinceBlock = 0;
    this.clones = []; this.cloneN = 0; this.swapId = -1;
    for (const k of Object.keys(CLONE_SK)) if (k.startsWith(this.idx + ':')) delete CLONE_SK[k];
    delete this.bossSkills;
    delete this.bossUlts;
    delete this.bossHeroes;
    delete this.bossDmgMul;
  }
  reset(x) {
    this.maxHp = Math.round(this.ch.stat.hp * ((BAL[this.ch.id] || {}).hp || 1) * HERO_HP_SCALE);
    this.maxGuard = (this.ch && this.ch.stat && this.ch.stat.guardMax) || 100;
    this.guard = this.maxGuard;
    this.sinceBlock = 0;
    this.clones = []; this.cloneN = 0; this.swapId = -1;
    for (const k of Object.keys(CLONE_SK)) if (k.startsWith(this.idx + ':')) delete CLONE_SK[k];
    Object.assign(this, { x, y: 0, vx: 0, vy: 0, face: (this.idx % 2 === 0) ? 1 : -1, hp: this.maxHp, lagHp: this.maxHp, lagDelay: 0, huiMaHits: 0,
      skill: null, skPh: 0, skillCD: 0, skill2CD: 0, ink: INK_MAX, escInvul: false, escMode: '', escT: 0, bbX: 0, bbT: 0, twinT: 0, diveAir: false, diveChained: false, skAir: false, flyT: this.ch.fly || 0, flying: false, armorT: 0, armorHits: 0, parryT: 0, thunderGuardT: 0, buffT: 0, sinceHit: 0, regenLeft: Math.round(135 * HERO_HP_SCALE), spN: 0, spPose: null, rooted: false, slowT: 0, defDebuffT: 0, swapFreezeT: 0,
      notes: 0, noteT: 0, drunk: 0, reflectT: 0, hookedT: 0, needleMark: 0, needleMarkT: 0, lqBurstAt: -1, lqBurstTarget: -1, lqNormHits: 0, shadowMarks: 0, shadowMarkT: 0, shadowExecTarget: -1, shadowExecT: 0, burnT: 0, bleedT: 0, bleedDps: 0, bleedBy: -1, mawX: 0, mawY: 0, mawChase: 0, breath: false, drinkT: 0, veilT: 0, jailT: 0, jailX: 0, avaFree: false, avaChain: false, fu: 0, fuT: 0, pol: 0, polT: 0, magN: 0, magTg: -1, mChain: 0, mT: 0, sw: null, squashT: 0,
      guard: this.maxGuard, sinceBlock: 0,
      state: 'idle', t: 0, move: null, invul: 0, hitGuard: {}, otgBy: [], jugBy: [], lastHitByIdx: -1, lastHitByT: -99, lastLandIdx: -1, lastLandT: -99, comboT0: -99, dashCD: 0, jumps: 0, airDash: 1, stun: 0, flash: 0,
      stance: 0, stanceUnlocked: false, stanceT: 0, relicStance: 0, relicStanceUnlocked: false, relicStanceT: 0, relicStanceCd: 0, relicCounterT: 0, badgeId: '', badgeTier: '', badgeDashT: 0,
      badgeLinkT: 0, badgePressureT: 0, badgePressureSkill: 0, badgeRiposteT: 0, badgeBreakT: 0, badgeAirSkillT: 0, badgeExitT: 0, badgeAirUsed: 0, badgeAirSkillUsed: 0,
      ballGuardBreakT: 0,
      juggle: 0, airRecover: false, comboHits: 0, rot: 0, walkPh: 0, spiked: false, bounced: false, sp: null, snap: false, hitDone: false,
      iaidoCD: 0, grappleCD: 0, acupointT: 0,
      sigCD: 0, qiSurgeT: 0, qiSurgeUsed: 0, qiYieldCD: 0, qiYieldLockT: 0, chainBreakUsed: 0, riposteT: 0, riposteCD: 0, ripostePunishT: 0, guardBreakBonusT: 0, resolveUsed: 0, sigRecastT: 0, sigRecastX: 0, sigRecastY: 0, fiveArtsPostChain: 0,
      breakCD: 0, beaconT: 0, quickGetup: false, quickGetupPhase: false, plat: -1, dropT: 0,
      airCharged: false, feintCD: 0, qiParryCD: 0, qiParryT: 0, petCD: 0, rallyCD: 0, lockIdx: -1, koCount: 0 });
    this.scarf = []; this.trail = []; this.ghosts = [];
    if (this.ch.passive === 'magnet') this.pol = 1;
  }
  onGround() { return (this.y >= 0 || this.plat >= 0) && this.vy >= 0; }
}

// --- Constants & State ---
const M = { mode: 'demo', level: 'normal', phase: 'intro', t: 0, round: 1, wins: [0, 0], timer: 60, koWinner: -1, flags: {}, bans: [], teamSize: 0, squadOrders: ['auto', 'auto'] };
const MAX_FIGHTERS = 32;
const FIGHTERS = Array.from({ length: MAX_FIGHTERS }, (_, i) => new Fighter(i));
let A = FIGHTERS[0], B = FIGHTERS[1], C = FIGHTERS[2], D = FIGHTERS[3];

// --- Module Execution ---
for (let i = 2; i < MAX_FIGHTERS; i++) FIGHTERS[i].hidden = true;

// --- Internal Helpers ---
const roomDef = () => ROOM_MODES[netRoomMode] || ROOM_MODES.normal;
const netRoom = () => (M.mode === 'replay' && REPLAY.on && REPLAY.kind === 'net' && REPLAY.m) ? (ROOM_MODES[REPLAY.m.room || REPLAY.m.sub || 'normal'] || null) : M.mode === 'net' ? roomDef() : null;
const netSim = () => (ROLL.on && M.mode === 'net') || (M.mode === 'replay' && REPLAY.on && REPLAY.kind === 'net');
const isLargeTeam = () => meleeOn() || quadOn() || (ctfOn() && M.teamSize > 2);
const teamCount = () => quadOn() ? 4 : 2;
const is2v2 = () => !isLargeTeam() && (M.mode === 'watch2v2' || M.mode === '2v2' || ctfOn() || (M.mode === 'cuju' && !!M.cujuFour) || (M.mode === 'koth' && !!M.kothFour) || (typeof bastionOn === 'function' && bastionOn()) || !!(netRoom() && netRoom().four) || (M.mode === 'replay' && REPLAY.on && REPLAY.kind !== 'net' && !!(REPLAY.m && REPLAY.m.four)));
const isRaid = () => M.mode === 'raid' || (M.mode === 'replay' && REPLAY.on && !!(REPLAY.m && REPLAY.m.raid)) || !!(netRoom() && netRoom().raid);
const isMulti = () => is2v2() || isRaid() || isLargeTeam();
const fighterTeam = f => isRaid() ? (f && f.idx === 1 ? 1 : 0) : (isLargeTeam() ? ((f ? f.idx : 0) % teamCount()) : is2v2() ? ((f ? f.idx : 0) % 2) : (f ? f.idx : 0));

// --- Constants & State ---
let _afMask = -1, _afMode = '', _afCacheVer = 0, _afAll = [A, B], _afS0 = [A], _afS1 = [B], _afSides = [[A], [B]];
const _afFoesAll = [[], [], [], []], _afFoesAlive = [[], [], [], []];
let _afAliveMask = -1, _afAliveVer = -1;

// --- Internal Helpers ---
function invalidateFighterCache() { _afMask = -1; _afAliveMask = -1; if (typeof spatialInvalidate === 'function') spatialInvalidate(); }
function _syncFighterCache() {
  const large = isLargeTeam(), raid = !large && isRaid(), two = !large && !raid && is2v2();
  const tc = large ? teamCount() : 2;
  const modeKey = large ? 'L' + tc : raid ? 'R' : two ? '2' : '1';
  let mask = 0;
  if (large) {
    for (let i = 0; i < MAX_FIGHTERS; i++) if (!FIGHTERS[i].hidden) mask |= (1 << i);
    mask >>>= 0;
  } else if (raid) {
    for (let i = 0; i < 4; i++) if (!FIGHTERS[i].hidden) mask |= (1 << i);
  }
  if (modeKey === _afMode && mask === _afMask) return;
  _afMode = modeKey; _afMask = mask; _afCacheVer++;
  if (large) {
    _afAll = []; _afSides = Array.from({ length: tc }, () => []);
    for (let i = 0; i < MAX_FIGHTERS; i++) {
      const f = FIGHTERS[i];
      if (f.hidden) continue;
      _afAll.push(f);
      _afSides[i % tc].push(f);
    }
    _afS0 = _afSides[0]; _afS1 = _afSides[1];
  } else if (raid) {
    _afAll = []; _afS0 = []; _afS1 = [B];
    for (let i = 0; i < 4; i++) {
      const f = FIGHTERS[i];
      if (!f.hidden) { _afAll.push(f); if (i !== 1) _afS0.push(f); }
    }
    _afSides = [_afS0, _afS1];
  } else if (two) {
    _afAll = [A, B, C, D]; _afS0 = [A, C]; _afS1 = [B, D]; _afSides = [_afS0, _afS1];
  } else {
    _afAll = [A, B]; _afS0 = [A]; _afS1 = [B]; _afSides = [_afS0, _afS1];
  }
  for (let t = 0; t < 4; t++) _afFoesAll[t].length = 0;
  for (let i = 0; i < _afAll.length; i++) {
    const e = _afAll[i];
    const et = raid ? (e.idx === 1 ? 1 : 0) : (large ? (e.idx % tc) : (two ? (e.idx % 2) : e.idx));
    for (let t = 0; t < tc; t++) if (t !== et) _afFoesAll[t].push(e);
  }
  _afAliveVer = -1;
}
function _syncFoesAlive() {
  _syncFighterCache();
  const all = _afAll, n = all.length;
  let mask = 0;
  for (let i = 0; i < n; i++) if (all[i].hp > 0) mask |= (1 << i);
  mask >>>= 0;
  if (mask === _afAliveMask && _afAliveVer === _afCacheVer) return;
  _afAliveMask = mask; _afAliveVer = _afCacheVer;
  const tc = _afSides.length;
  for (let t = 0; t < tc; t++) {
    const src = _afFoesAll[t], dst = _afFoesAlive[t];
    dst.length = 0;
    for (let i = 0; i < src.length; i++) if (src[i].hp > 0) dst.push(src[i]);
    if (!dst.length) for (let i = 0; i < src.length; i++) dst.push(src[i]);
  }
}
const sideFighters = side => { _syncFighterCache(); return _afSides[side] || []; };
const allFighters = () => { _syncFighterCache(); return _afAll; };
const isAiVsAi = () => !!(M.watchAi || (M.mode === 'watch2v2' && M.watchAi) || M.mode === 'demo' || (typeof bpMode !== 'undefined' && bpMode === 'cpuWatch') || (M.mode !== 'net' && !isMulti() && A && A.ctrl && A.ctrl !== human[0] && A.ctrl !== human[1]));
const fighterByIdx = idx => FIGHTERS[idx] || A;
const foesOf = f => {
  if (!isMulti()) return [f === A ? B : A];
  _syncFoesAlive();
  const myT = fighterTeam(f);
  return _afFoesAlive[myT] || _afFoesAll[myT];
};
const cpuTeamwork = f => !!(f.ctrl && !human.includes(f.ctrl) && !f.ctrl.net);

// --- Constants & State ---
const BRAIN = { commit: 0.6, maxCombo: 3.5, revenge: 2.6, range: 560 };
const BRAIN_STUN = ['hitstun', 'launched', 'held', 'blockstun'];

// --- Internal Helpers ---
const brainT = t => t === undefined ? -99 : t;
function brainCommitted(f, cur) {
  if (!cur || cur.hidden || cur.hp <= 0) return false;
  if (clock - brainT(f.comboT0) > BRAIN.maxCombo) return false;
  const swinging = f.state === 'attack' || f.state === 'skill' || f.state === 'special';
  if (swinging && f.lastLandIdx === cur.idx && clock - brainT(f.lastLandT) < BRAIN.commit * 3) return true;
  return f.lastLandIdx === cur.idx && clock - brainT(f.lastLandT) < BRAIN.commit && (BRAIN_STUN.includes(cur.state) || cur.state === 'knockdown');
}
function brainRevenge(f, list, distance) {
  const by = f.lastHitByIdx >= 0 ? fighterByIdx(f.lastHitByIdx) : null;
  if (!by || by.hidden || by.hp <= 0 || !list.includes(by)) return null;
  if (clock - brainT(f.lastHitByT) > BRAIN.revenge || distance(by, f) > BRAIN.range) return null;
  return by;
}
const foeOf = f => {
  if (!isMulti()) return f === A ? B : A;
  if (isRaid() && f !== B) { f.target = B; return B; }
  const list = foesOf(f);
  if (!list.length) return A;
  if (list.length === 1) { f.target = list[0]; return list[0]; }
  if (f.lockIdx >= 0) {
    const locked = fighterByIdx(f.lockIdx);
    if (locked && !locked.hidden && locked.hp > 0 && list.includes(locked)) {
      f.target = locked;
      return locked;
    }
    f.lockIdx = -1;
  }
  const layered = battleMapOn();
  const distance = (a, b) => layered ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 2 : Math.abs(a.x - b.x);
  if (!isRaid() && cpuTeamwork(f) && f.target && list.includes(f.target) && brainCommitted(f, f.target)) return f.target;
  if (cpuTeamwork(f)) {
    if (M.cmd) { const ct = cmdPickTarget(f, list, distance); if (ct) { f.target = ct; return ct; } }
    const myTeam = fighterTeam(f);
    const explicitIdx = M.teamFocus && M.teamFocus[myTeam] >= 0 ? M.teamFocus[myTeam] : -1;
    const explicitTgt = explicitIdx >= 0 ? fighterByIdx(explicitIdx) : null;
    const roleIdx = (M.teamRoles && M.teamRoles[f.idx]) || 0;
    const roleId = typeof CMD_ROLES !== 'undefined' && CMD_ROLES[roleIdx] ? CMD_ROLES[roleIdx].id : 'auto';
    if (roleId === 'peel' && typeof cmdPeelTarget === 'function') {
      const peelT = cmdPeelTarget(f, list, distance);
      if (peelT) { f.target = peelT; return peelT; }
    }
    if (explicitTgt && !explicitTgt.hidden && explicitTgt.hp > 0 && list.includes(explicitTgt)) {
      if (roleId === 'lure' && typeof cmdLureTarget === 'function') {
        const lureT = cmdLureTarget(f, list, explicitTgt, distance);
        if (lureT) { f.target = lureT; return lureT; }
      }
      f.target = explicitTgt; return explicitTgt;
    }
    const order = M.squadOrders?.[myTeam] || 'auto';
    if (order !== 'auto' || roleId !== 'auto') {
      const playerF = sideFighters(myTeam).find(m => m.ctrl && (human.includes(m.ctrl) || m.ctrl.net)) || fighterByIdx(myTeam);
      const leaderTarget = playerF && (playerF.lockIdx >= 0 ? fighterByIdx(playerF.lockIdx) : playerF.target);
      if ((order === 'focus' || roleId === 'main') && leaderTarget && !leaderTarget.hidden && leaderTarget.hp > 0 && list.includes(leaderTarget)) {
        f.target = leaderTarget; return leaderTarget;
      }
      if ((order === 'protect' || roleId === 'guard') && playerF && !playerF.hidden && playerF.hp > 0) {
        let nearP = list[0], minD = distance(nearP, playerF);
        for (let i = 1; i < list.length; i++) { const d = distance(list[i], playerF); if (d < minD) { nearP = list[i]; minD = d; } }
        f.target = nearP; return nearP;
      }
      if (order === 'spread') {
        const pick = list[(Math.floor(f.idx / 2)) % list.length];
        if (pick) { f.target = pick; return pick; }
      }
    }
    if (!isRaid() && typeof teamPickTarget === 'function') {
      const coopTgt = teamPickTarget(f, list);
      if (coopTgt) { f.target = coopTgt; return coopTgt; }
    }
    if (!isRaid()) {
      const mate = is2v2() ? fighterByIdx(f.idx ^ 2) : sideFighters(myTeam).find(m => m !== f && m.hp > 0 && m.hp < m.maxHp * 0.3);
      const low = list.find(e => e.hp < e.maxHp * 0.25 && distance(e, f) < 700);
      if (low) { f.target = low; return low; }
      if (mate && mate !== f && !mate.hidden && mate.hp > 0 && mate.hp < mate.maxHp * 0.3) {
        const bully = list.find(e => distance(e, mate) < 260);
        if (bully) { f.target = bully; return bully; }
      }
    }
  }
  if (!isRaid() && cpuTeamwork(f)) {
    const avenge = brainRevenge(f, list, distance);
    if (avenge) { f.target = avenge; return avenge; }
  }
  let cur = f.target && !f.target.hidden && f.target.hp > 0 && list.includes(f.target) ? f.target : null;
  const smartTarget = cpuTeamwork(f) && (
    (f.ctrl && f.ctrl.brain && f.ctrl.brain.L && f.ctrl.brain.L.read >= 0.3) ||
    (!(f.ctrl && f.ctrl.brain) && typeof LEVELS !== 'undefined' && LEVELS[M.level] && LEVELS[M.level].read >= 0.3)
  );
  if (!isRaid() && smartTarget) {
    const myTeam = fighterTeam(f);
    const allies = sideFighters(myTeam);
    const myRole = typeof aiHeroTactic === 'function' ? (aiHeroTactic(f.ch.id).teamRole || 'skirmisher') : 'skirmisher';
    const focusMode = (M.cmd && cmdTacticOf(myTeam) === 'spear') || (M.squadOrders && M.squadOrders[myTeam] === 'focus');
    const ctfActive = typeof ctfOn === 'function' && ctfOn() && M.ctf && M.ctf.flags;
    const myFlag = ctfActive ? M.ctf.flags[myTeam] : null;
    let best = list[0], bestScore = Infinity;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      let sc = distance(e, f);
      const hpPct = e.hp / Math.max(1, e.maxHp);
      sc -= (1 - hpPct) * 260;
      if (hpPct < 0.25) sc -= 180;
      if (BRAIN_STUN.includes(e.state) || e.state === 'knockdown' || (e.guard || 100) < 30) sc -= 120;
      if (myFlag && myFlag.carrier === e.idx) sc -= 420;
      if (M.cmd && typeof cmdIs === 'function' && cmdIs(e)) sc -= 110;
      if (myRole === 'assassin' && typeof aiHeroTactic === 'function') {
        const er = aiHeroTactic(e.ch.id).teamRole;
        if (er === 'zoner' || er === 'support') sc -= 125;
      } else if (myRole === 'vanguard') {
        for (let j = 0; j < allies.length; j++) {
          const a = allies[j];
          if (a === f || a.hidden || a.hp <= 0) continue;
          const ar = typeof aiHeroTactic === 'function' ? aiHeroTactic(a.ch.id).teamRole : '';
          if ((ar === 'zoner' || ar === 'support') && distance(e, a) < 220) { sc -= 140; break; }
        }
      }
      if (!focusMode) {
        let pile = 0;
        for (let j = 0; j < allies.length; j++) {
          const a = allies[j];
          if (a !== f && !a.hidden && a.hp > 0 && a.target === e) pile++;
        }
        if (pile > 1) sc += (pile - 1) * 140;
      }
      if (e === cur) sc -= 95;
      if (sc < bestScore) { bestScore = sc; best = e; }
    }
    f.target = best;
    return best;
  }
  if (cur) {
    const curDist = distance(cur, f);
    let closest = cur, minDist = curDist;
    for (const e of list) {
      if (e === cur) continue;
      const d = distance(e, f);
      if (d < minDist - 85) { closest = e; minDist = d; }
    }
    f.target = closest;
    return closest;
  }
  let best = list[0], minDist = distance(best, f);
  for (let i = 1; i < list.length; i++) {
    const dist = distance(list[i], f);
    if (dist < minDist) { best = list[i]; minDist = dist; }
  }
  f.target = best;
  return best;
};
const wk = f => WALK * f.ch.stat.walk * (f.relicStance === 1 ? 1.06 : f.relicStance === 2 ? 0.96 : 1) * ((f.slowT || 0) > 0 ? 0.6 : 1) * (scOn() ? scSpd(f) : 1) * (M.cmd ? cmdSpeedMul(f) : 1);
function setChars(a, b) { A.setChar(a); B.setChar(b); }

// --- Constants & State ---
const ARENA2V2 = {
  geysers: [{ x: 460, cd: 0 }, { x: 2140, cd: 0 }],
  altarTimer: 0,
  orb: { active: false, kind: 0, y: -55 },
  hazardTimer: 0,
  scars: []
};
