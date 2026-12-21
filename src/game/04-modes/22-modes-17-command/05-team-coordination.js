/** @module src/game/04-modes/22-modes-17-command/05-team-coordination.js — 05 Team Coordination module. */

// --- Constants & State ---
const TEAM_AI_INTERVAL = 0.25;
const TEAM_ADAPT_WINDOW = 3.5;
const TEAM_HURT_STATES = ['hitstun', 'launched', 'knockdown', 'held'];

// --- Internal Helpers ---
function teamAiCreateSlot() {
  return {
    roles: {},        // fighterIdx -> roleId ('main'|'lure'|'peel'|'guard'|'support'|'execute')
    roleAt: {},       // fighterIdx -> last role switch clock
    targets: {},      // fighterIdx -> enemyIdx
    load: {},         // enemyIdx -> number of AI teammates assigned
    ultReserved: {},  // enemyIdx -> allyIdx currently casting ult on this foe
    allyUrgent: null, // { idx, byIdx, reason, hpPct, score }
    setupOpp: null,   // { foeIdx, byIdx, heroId, kind, score }
    execTarget: -1,   // enemyIdx best for 'execute' (收割)
    focusTarget: -1,  // enemyIdx primary focus for 'main' (主攻)
    adapt: {
      t: 0,
      prevDiff: 0,
      delta: 0,
      stalled: 0,
      posture: 'balanced', // 'press' | 'balanced' | 'regroup' | 'counter'
      reason: '均衡协同',
    },
  };
}

function teamAiEnsure() {
  if (!M.aiTeam || !Array.isArray(M.aiTeam.teams)) {
    M.aiTeam = { t: -9, teams: [teamAiCreateSlot(), teamAiCreateSlot(), teamAiCreateSlot(), teamAiCreateSlot()] };
  }
  return M.aiTeam;
}

function teamAiBoard(t) {
  if (!M || !M.aiTeam || !Array.isArray(M.aiTeam.teams)) return null;
  return M.aiTeam.teams[t] || null;
}

function teamManualRoleIdx(f) {
  if (!f) return 0;
  if (M.cmd && M.cmd.role && M.cmd.role[f.idx]) return M.cmd.role[f.idx];
  if (M.teamRoles && M.teamRoles[f.idx]) return M.teamRoles[f.idx];
  return 0;
}

function teamRoleOf(f) {
  if (!f) return 'main';
  const manual = teamManualRoleIdx(f);
  if (manual && CMD_ROLES[manual]) return CMD_ROLES[manual].id;
  const t = typeof fighterTeam === 'function' ? fighterTeam(f) : (f.idx % 2);
  const bb = teamAiBoard(t);
  if (bb && bb.roles && bb.roles[f.idx]) return bb.roles[f.idx];
  return heroTacticProfile(f).prefRole || 'main';
}

function teamActiveTactic(t) {
  if (M.cmd && typeof cmdTacticOf === 'function') return cmdTacticOf(t) || 'spear';
  if (typeof isRaid === 'function' && isRaid()) return 'spear';
  const ord = (M.squadOrders && M.squadOrders[t]) || 'auto';
  if (ord === 'focus') return 'spear';
  if (ord === 'protect') return 'wall';
  if (ord === 'spread') return 'raid';
  return (M.squadAuto && M.squadAuto[t] && M.squadAuto[t].sub) || 'spear';
}

function teamAdaptBias(t) {
  const bb = teamAiBoard(t);
  if (!bb || !bb.adapt) return null;
  return bb.adapt;
}

function teamDist(a, b, layered) {
  return layered ? Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 2 : Math.abs(a.x - b.x);
}

function teamScoreRoles(f, prof, bb, tac, demand, mates, foes, layered) {
  const base = prof.roles || _DEFAULT_TACTIC_PROFILE.roles;
  const tags = prof.tags || {};
  const hpPct = f.hp / Math.max(1, f.maxHp);
  const guardPct = (f.guard || 0) / Math.max(1, f.maxGuard || 100);
  const qReady = (f.skillCD || 0) <= 0.35;
  const rReady = (f.skill2CD || 0) <= 0.35;
  const ultReady = (f.meter || 0) >= 85;
  const qKit = (typeof AI_KIT !== 'undefined' && f.ch && AI_KIT[f.ch.skill]) || {};
  const rKit = (typeof AI_KIT !== 'undefined' && f.ch && AI_KIT[f.ch.skill2]) || {};

  const hasReadyPeel = (qReady && (qKit.role === 'counter' || qKit.role === 'zone' || qKit.pull || qKit.anti || tags.cc))
    || (rReady && (rKit.role === 'counter' || rKit.role === 'zone' || rKit.pull || rKit.anti || tags.cc));
  const hasReadyHeal = (tags.heal && (rReady || ultReady));
  const hasReadySetup = (qReady && (qKit.jail || qKit.pull || qKit.role === 'trap' || tags.cc))
    || (rReady && (rKit.jail || rKit.pull || rKit.role === 'zone' || tags.cc));
  const hasReadyBurst = (qReady && (qKit.role === 'rush' || qKit.role === 'proj'))
    || (rReady && (rKit.role === 'rush' || rKit.role === 'proj')) || ultReady;
  const hasSynergyMate = typeof hasCrossHeroSynergyPair === 'function'
    && mates.some(m => m !== f && m.ch && f.ch && hasCrossHeroSynergyPair(f.ch.id, m.ch.id));

  const scores = {
    main:    (base.main || 0.7) * (demand.main || 1),
    lure:    (base.lure || 0.6) * (demand.lure || 1),
    peel:    (base.peel || 0.6) * (demand.peel || 1),
    guard:   (base.guard || 0.55) * (demand.guard || 1),
    support: (base.support || 0.55) * (demand.support || 1),
    execute: (base.execute || 0.65) * (demand.execute || 1),
  };

  if (hpPct < prof.retreatHp + 0.10) {
    scores.main -= 0.34;
    scores.guard -= (prof.arch === 'vanguard' ? 0.08 : 0.30);
    scores.lure += 0.24;
    if (tags.heal || prof.arch === 'support') scores.support += 0.20;
  } else if (hpPct > 0.70 && guardPct > 0.55) {
    scores.main += 0.08;
    if (prof.arch === 'vanguard') scores.guard += 0.14;
  }

  if (hasReadyPeel) scores.peel += 0.18;
  if (hasReadyHeal) scores.support += 0.32;
  if (hasReadySetup) scores.support += 0.14;
  if (hasSynergyMate) scores.support += 0.12;
  if (hasReadyBurst && bb.execTarget >= 0) scores.execute += 0.20;
  if (ultReady) { scores.main += 0.10; scores.execute += 0.12; }
  if (tags.armor && (qReady || rReady)) scores.guard += 0.16;

  if (bb.allyUrgent && bb.allyUrgent.idx !== f.idx) {
    const ally = fighterByIdx(bb.allyUrgent.idx);
    if (ally && ally.hp > 0) {
      const da = teamDist(f, ally, layered);
      if (da < 360) {
        scores.peel += 0.24;
        scores.guard += 0.20;
        if (tags.heal) scores.support += 0.22;
      }
    }
  }
  if (bb.execTarget >= 0) {
    const ex = fighterByIdx(bb.execTarget);
    if (ex && ex.hp > 0 && teamDist(f, ex, layered) < 480) {
      scores.execute += 0.26;
    }
  }
  if (bb.setupOpp && bb.setupOpp.kind === 'cross_synergy' && typeof hasCrossHeroSynergyPair === 'function'
    && f.ch && hasCrossHeroSynergyPair(f.ch.id, bb.setupOpp.heroId)) {
    scores.support += 0.22;
    scores.main += 0.18;
  }

  const prevRole = bb.roles[f.idx];
  const emergency = (bb.allyUrgent && bb.allyUrgent.score >= 65) || (bb.execTarget >= 0 && hpPct > 0.45);
  if (prevRole && scores[prevRole] !== undefined && !emergency && (clock - (bb.roleAt[f.idx] || -9) < 1.6)) {
    scores[prevRole] += 0.16;
  }

  return scores;
}

function teamAssignRoles(t, mates, foes, bb, layered) {
  const tac = teamActiveTactic(t);
  const posture = bb.adapt.posture;
  const foeS = typeof cmdCompStats === 'function' ? cmdCompStats(foes) : { assassin: 0, zoner: 0, support: 0, vanguard: 0, n: foes.length };

  const demand = { main: 1.0, lure: 0.92, peel: 0.95, guard: 0.90, support: 0.92, execute: 0.85 };
  if (tac === 'spear') { demand.main += 0.28; demand.execute += 0.20; demand.guard -= 0.10; }
  else if (tac === 'wall') { demand.guard += 0.30; demand.peel += 0.26; demand.support += 0.18; demand.lure -= 0.08; }
  else if (tac === 'raid') { demand.lure += 0.30; demand.execute += 0.22; demand.guard -= 0.12; }

  if (posture === 'regroup') { demand.guard += 0.24; demand.peel += 0.24; demand.support += 0.20; demand.main -= 0.12; }
  else if (posture === 'counter') { demand.lure += 0.20; demand.peel += 0.18; demand.support += 0.16; }
  else if (posture === 'press') { demand.main += 0.20; demand.execute += 0.26; }

  if (bb.allyUrgent) {
    const urg = bb.allyUrgent.score >= 60 ? 0.34 : 0.20;
    demand.peel += urg;
    demand.guard += urg * 0.85;
    if (bb.allyUrgent.hpPct < 0.55) demand.support += 0.24;
  }
  if (bb.execTarget >= 0) demand.execute += 0.36;
  if (bb.setupOpp) { demand.support += 0.18; demand.main += 0.14; }
  if (foeS.assassin >= 2) { demand.guard += 0.18; demand.peel += 0.18; }
  if (foeS.zoner + foeS.support >= 2) { demand.lure += 0.18; demand.execute += 0.14; }

  const assignedCount = { main: 0, lure: 0, peel: 0, guard: 0, support: 0, execute: 0 };
  const aiMates = [];
  for (let i = 0; i < mates.length; i++) {
    const f = mates[i];
    const manual = teamManualRoleIdx(f);
    if (manual && CMD_ROLES[manual]) {
      const rid = CMD_ROLES[manual].id;
      bb.roles[f.idx] = rid;
      if (assignedCount[rid] !== undefined) assignedCount[rid]++;
      continue;
    }
    if (typeof cpuTeamwork === 'function' && cpuTeamwork(f)) aiMates.push(f);
  }
  if (!aiMates.length) return;

  const diversityPenalty = aiMates.length <= 3 ? 0.28 : aiMates.length <= 6 ? 0.22 : 0.15;
  for (let i = 0; i < aiMates.length; i++) {
    const f = aiMates[i];
    const prof = heroTacticProfile(f);
    const sc = teamScoreRoles(f, prof, bb, tac, demand, mates, foes, layered);
    let bestRole = 'main', bestVal = -1e9;
    for (let r = 0; r < CMD_ROLE_IDS.length; r++) {
      const rid = CMD_ROLE_IDS[r];
      const v = sc[rid] - assignedCount[rid] * diversityPenalty;
      if (v > bestVal) { bestVal = v; bestRole = rid; }
    }
    if (bb.roles[f.idx] !== bestRole) bb.roleAt[f.idx] = clock;
    bb.roles[f.idx] = bestRole;
    assignedCount[bestRole]++;
  }
}

function teamAssignTargets(t, mates, foes, bb, layered) {
  bb.targets = {};
  bb.load = {};
  if (!foes.length) return;
  if (foes.length === 1) {
    const only = foes[0].idx;
    for (let i = 0; i < mates.length; i++) {
      bb.targets[mates[i].idx] = only;
      bb.load[only] = (bb.load[only] || 0) + 1;
    }
    bb.focusTarget = only;
    return;
  }

  const tac = teamActiveTactic(t);
  const cmdr = (M.cmd && typeof cmdFighter === 'function') ? cmdFighter(t) : null;
  const leader = (cmdr && cmdr.hp > 0) ? cmdr : (mates.find(m => typeof cpuTeamwork === 'function' && !cpuTeamwork(m)) || mates[0]);
  const explicitIdx = (M.teamFocus && M.teamFocus[t] >= 0) ? M.teamFocus[t] : -1;
  const explicitFoe = explicitIdx >= 0 ? foes.find(e => e.idx === explicitIdx) : null;
  const ctfActive = typeof ctfOn === 'function' && ctfOn() && M.ctf && M.ctf.flags;
  const myFlag = ctfActive ? M.ctf.flags[t] : null;

  let focus = explicitFoe || null;
  if (!focus && leader && typeof cmdIsPlayerCtrl === 'function' && cmdIsPlayerCtrl(leader.ctrl)) {
    const lk = leader.lockIdx >= 0 ? fighterByIdx(leader.lockIdx) : leader.target;
    if (lk && foes.includes(lk)) focus = lk;
  }
  if (!focus) {
    let bestF = foes[0], bestS = Infinity;
    for (let i = 0; i < foes.length; i++) {
      const e = foes[i];
      const ep = heroTacticProfile(e);
      const hpPct = e.hp / Math.max(1, e.maxHp);
      const isCC = TEAM_HURT_STATES.includes(e.state) || (e.jailT || 0) > 0 || (e.rooted ? 1 : 0);
      let s = teamDist(e, leader, layered)
        - (1 - hpPct) * 380
        - (isCC ? 190 : 0)
        - ((e.guard || 100) < 28 ? 130 : 0)
        - (myFlag && myFlag.carrier === e.idx ? 540 : 0)
        - (M.cmd && typeof cmdIs === 'function' && cmdIs(e) ? 150 : 0);
      if (bb.adapt.posture === 'counter' && (ep.arch === 'support' || ep.arch === 'zoner')) s -= 240;
      else if (ep.arch === 'support') s -= 110;
      if (s < bestS) { bestS = s; bestF = e; }
    }
    focus = bestF;
  }
  bb.focusTarget = focus ? focus.idx : foes[0].idx;

  const aiMates = mates.filter(m => typeof cpuTeamwork === 'function' && cpuTeamwork(m));
  const softCap = tac === 'spear'
    ? Math.max(2, Math.ceil(aiMates.length * 0.6))
    : Math.max(1, Math.ceil(aiMates.length / Math.max(1, foes.length)));

  const scoreForRole = (f, role, e) => {
    const ep = heroTacticProfile(e);
    const hpPct = e.hp / Math.max(1, e.maxHp);
    const isCC = TEAM_HURT_STATES.includes(e.state) || (e.jailT || 0) > 0 || !!e.rooted;
    const load = bb.load[e.idx] || 0;
    let s = teamDist(f, e, layered);

    if (load >= softCap && !(role === 'main' && tac === 'spear')) s += (load - softCap + 1) * 210;
    if (hpPct < 0.16 && load >= 2) s += 260;
    if (myFlag && myFlag.carrier === e.idx) s -= 440;

    if (role === 'main') {
      if (focus && e.idx === focus.idx) s -= 420;
      if (isCC) s -= 160;
      if ((e.guard || 100) < 28) s -= 110;
      if (bb.setupOpp && bb.setupOpp.foeIdx === e.idx) s -= 200;
    } else if (role === 'execute') {
      if (e.idx === bb.execTarget) s -= 480;
      s -= (1 - hpPct) * 440;
      if (hpPct < 0.30) s -= 240;
      if (isCC || (e.guard || 100) < 28) s -= 140;
      if (ep.arch === 'zoner' || ep.arch === 'support') s -= 100;
    } else if (role === 'peel') {
      if (bb.allyUrgent && bb.allyUrgent.byIdx === e.idx) s -= 560;
      for (let j = 0; j < mates.length; j++) {
        const a = mates[j];
        if (a === f) continue;
        const hitRecent = (clock - (a.cmdHitT || -99) < 1.35 && a.cmdHitBy === e.idx)
          || (clock - (a.lastHitByT || -99) < 1.35 && a.lastHitByIdx === e.idx);
        if (hitRecent) {
          s -= 340 + (a === leader ? 160 : 0) + (a.hp < a.maxHp * 0.45 ? 140 : 0);
          break;
        }
      }
    } else if (role === 'guard') {
      const protectee = (bb.allyUrgent && bb.allyUrgent.idx !== f.idx) ? fighterByIdx(bb.allyUrgent.idx) : leader;
      if (protectee && protectee.hp > 0) {
        const de = teamDist(e, protectee, layered);
        s = de * 1.15 + teamDist(f, e, layered) * 0.35;
        if (de < 340) s -= 320;
        if (bb.allyUrgent && bb.allyUrgent.byIdx === e.idx) s -= 280;
      }
    } else if (role === 'support') {
      if (e.synTag && e.synTag.team === t && (clock - e.synTag.t) < 2.2
        && typeof hasCrossHeroSynergyPair === 'function' && f.ch && hasCrossHeroSynergyPair(f.ch.id, e.synTag.heroId)) {
        s -= 460;
      }
      if (bb.setupOpp && bb.setupOpp.foeIdx === e.idx) s -= 220;
      if (focus && e.idx === focus.idx) s -= 180;
      if (bb.allyUrgent && bb.allyUrgent.byIdx === e.idx) s -= 220;
    } else if (role === 'lure') {
      if (focus && e.idx === focus.idx && foes.length > 1) s += 260;
      if (ep.arch === 'zoner' || ep.arch === 'support') s -= 230;
      let iso = 600;
      for (let k = 0; k < foes.length; k++) {
        if (foes[k] !== e) iso = Math.min(iso, Math.abs(foes[k].x - e.x));
      }
      s -= iso * 0.35;
      s += load * 150;
    }
    return s;
  };

  for (let i = 0; i < aiMates.length; i++) {
    const f = aiMates[i];
    const role = bb.roles[f.idx] || 'main';
    let bestE = foes[0], bestS = Infinity;
    for (let j = 0; j < foes.length; j++) {
      const e = foes[j];
      const sc = scoreForRole(f, role, e);
      if (sc < bestS) { bestS = sc; bestE = e; }
    }
    bb.targets[f.idx] = bestE.idx;
    bb.load[bestE.idx] = (bb.load[bestE.idx] || 0) + 1;
  }
}

function teamAiTick(force = false) {
  if (typeof isMulti !== 'function' || !isMulti() || (M.phase !== 'fight' && !force)) return;
  const st = teamAiEnsure();
  if (!force && clock - st.t < TEAM_AI_INTERVAL && clock >= st.t) return;
  st.t = clock;
  const tc = typeof teamCount === 'function' ? teamCount() : 2;
  const layered = typeof battleMapOn === 'function' && battleMapOn();

  for (let t = 0; t < tc; t++) {
    const bb = st.teams[t] || (st.teams[t] = teamAiCreateSlot());
    const mates = sideFighters(t).filter(f => !f.hidden && f.hp > 0);
    if (!mates.length) continue;
    const foes = foesOf(mates[0]).filter(e => !e.hidden && e.hp > 0);
    if (!foes.length) continue;

    let myHpSum = 0, foeHpSum = 0;
    for (let i = 0; i < mates.length; i++) myHpSum += mates[i].hp / Math.max(1, mates[i].maxHp);
    for (let i = 0; i < foes.length; i++) foeHpSum += foes[i].hp / Math.max(1, foes[i].maxHp);
    const myHpAvg = myHpSum / mates.length;
    const foeHpAvg = foeHpSum / foes.length;
    const hpDiff = myHpAvg - foeHpAvg;
    if (clock - bb.adapt.t >= TEAM_ADAPT_WINDOW || clock < bb.adapt.t) {
      const delta = bb.adapt.t > 0 ? (hpDiff - bb.adapt.prevDiff) : 0;
      bb.adapt.t = clock;
      bb.adapt.prevDiff = hpDiff;
      bb.adapt.delta = delta;
      if (delta < -0.055 || (delta < -0.02 && hpDiff < -0.10)) {
        bb.adapt.stalled++;
        bb.adapt.posture = (myHpAvg < 0.52 || bb.adapt.stalled >= 2) ? 'regroup' : 'counter';
        bb.adapt.reason = bb.adapt.posture === 'regroup' ? '局势不利·收拢重整' : '战术受阻·转切破局';
      } else if (delta > 0.045 && hpDiff > 0.05) {
        bb.adapt.stalled = 0;
        bb.adapt.posture = 'press';
        bb.adapt.reason = '攻势占优·乘胜收割';
      } else {
        bb.adapt.stalled = Math.max(0, bb.adapt.stalled - 1);
        bb.adapt.posture = 'balanced';
        bb.adapt.reason = '均衡协同';
      }
    }

    bb.ultReserved = {};
    for (let i = 0; i < mates.length; i++) {
      const m = mates[i];
      if (m.state === 'special' && m.target && m.target.hp > 0) {
        bb.ultReserved[m.target.idx] = m.idx;
      }
    }

    const cmdr = (M.cmd && typeof cmdFighter === 'function') ? cmdFighter(t) : null;
    let urgent = null;
    for (let i = 0; i < mates.length; i++) {
      const m = mates[i];
      const hpPct = m.hp / Math.max(1, m.maxHp);
      const guardPct = (m.guard || 0) / Math.max(1, m.maxGuard || 100);
      const isHurt = TEAM_HURT_STATES.includes(m.state) || (m.jailT || 0) > 0;
      const recentHit = (clock - (m.cmdHitT || -99) < 1.1) || (clock - (m.lastHitByT || -99) < 1.1);
      let foesNear = 0, nearFoe = null, nearD = 320;
      for (let j = 0; j < foes.length; j++) {
        const e = foes[j];
        const d = teamDist(e, m, layered);
        if (d < 300) foesNear++;
        if (d < nearD) { nearD = d; nearFoe = e; }
      }
      if (!isHurt && !recentHit && hpPct > 0.48 && guardPct > 0.30 && foesNear < 2) continue;
      let sc = (isHurt ? 40 : 0) + (recentHit ? 22 : 0) + (hpPct < 0.36 ? 38 : hpPct < 0.52 ? 18 : 0)
        + (guardPct < 0.28 ? 22 : 0) + (foesNear >= 2 ? 22 : 0)
        + (m === cmdr ? 32 : 0) + (heroTacticProfile(m).arch === 'support' ? 18 : 0);
      let byIdx = -1;
      if (clock - (m.cmdHitT || -99) < 1.35 && m.cmdHitBy >= 0) byIdx = m.cmdHitBy;
      else if (clock - (m.lastHitByT || -99) < 1.35 && m.lastHitByIdx >= 0) byIdx = m.lastHitByIdx;
      else if (nearFoe) byIdx = nearFoe.idx;
      const byF = byIdx >= 0 ? fighterByIdx(byIdx) : null;
      if (!byF || byF.hidden || byF.hp <= 0 || !foes.includes(byF)) byIdx = nearFoe ? nearFoe.idx : -1;
      if (!urgent || sc > urgent.score) {
        urgent = { idx: m.idx, byIdx, hpPct, reason: isHurt ? 'combo' : hpPct < 0.36 ? 'lowhp' : 'pressure', score: sc };
      }
    }
    bb.allyUrgent = urgent;

    let bestSetup = null, bestExec = -1, bestExecScore = 0;
    for (let j = 0; j < foes.length; j++) {
      const e = foes[j];
      const hpPct = e.hp / Math.max(1, e.maxHp);
      const isCC = TEAM_HURT_STATES.includes(e.state) || (e.jailT || 0) > 0 || !!e.rooted || (e.hookedT || 0) > 0;
      const lowGuard = (e.guard || 100) < 28;
      if (e.synTag && e.synTag.team === t && (clock - e.synTag.t) < 2.1 && typeof hasCrossHeroSynergyPair === 'function') {
        const hasPartner = mates.some(m => m.idx !== e.synTag.attIdx && m.ch && hasCrossHeroSynergyPair(m.ch.id, e.synTag.heroId));
        if (hasPartner) {
          const sc = 95 + (1 - hpPct) * 30;
          if (!bestSetup || sc > bestSetup.score) bestSetup = { foeIdx: e.idx, byIdx: e.synTag.attIdx, heroId: e.synTag.heroId, kind: 'cross_synergy', score: sc };
        }
      }
      if (isCC || lowGuard) {
        const sc = (isCC ? 72 : 54) + (1 - hpPct) * 25;
        if (!bestSetup || sc > bestSetup.score) {
          bestSetup = { foeIdx: e.idx, byIdx: e.lastHitByIdx >= 0 ? e.lastHitByIdx : -1, heroId: '', kind: isCC ? 'combo_chain' : 'guard_break', score: sc };
        }
      }
      if (hpPct < 0.38 || (hpPct < 0.50 && (isCC || lowGuard))) {
        const es = (1 - hpPct) * 100 + (isCC ? 24 : 0) + (lowGuard ? 16 : 0);
        if (es > bestExecScore) { bestExecScore = es; bestExec = e.idx; }
      }
    }
    bb.setupOpp = bestSetup;
    bb.execTarget = bestExec;

    teamAssignRoles(t, mates, foes, bb, layered);
    teamAssignTargets(t, mates, foes, bb, layered);
  }
}

function teamUltAllowed(me, foe) {
  if (!me || !foe || typeof isMulti !== 'function' || !isMulti()) return true;
  const U = (typeof AI_ULT !== 'undefined' && me.ch && AI_ULT[me.ch.ult]) || {};
  if (U.heal) return true;
  const t = typeof fighterTeam === 'function' ? fighterTeam(me) : (me.idx % 2);
  const bb = teamAiBoard(t);
  if (!bb || !bb.ultReserved) return true;
  const holder = bb.ultReserved[foe.idx];
  if (holder !== undefined && holder !== me.idx && foe.hp < foe.maxHp * 0.48) return false;
  return true;
}

function teamPickTarget(f, list) {
  if (!f || !list || !list.length) return null;
  const t = typeof fighterTeam === 'function' ? fighterTeam(f) : (f.idx % 2);
  const bb = teamAiBoard(t);
  if (!bb || !bb.targets) return null;
  const idx = bb.targets[f.idx];
  if (idx === undefined || idx < 0) return null;
  const tgt = fighterByIdx(idx);
  if (tgt && !tgt.hidden && tgt.hp > 0 && list.includes(tgt)) return tgt;
  return null;
}

function teamMateStatus(f, bb, t) {
  if (!f) return { roleId: 'main', status: '协同作战', targetName: '' };
  if (f.hp <= 0) return { roleId: teamRoleOf(f), status: '重伤阵亡', targetName: '' };
  const roleId = teamRoleOf(f);
  const board = bb || teamAiBoard(t !== undefined ? t : fighterTeam(f));
  const tgtIdx = (board && board.targets && board.targets[f.idx] >= 0) ? board.targets[f.idx] : (f.target ? f.target.idx : -1);
  const tgt = tgtIdx >= 0 ? fighterByIdx(tgtIdx) : null;
  const targetName = (tgt && !tgt.hidden && tgt.hp > 0 && tgt.look) ? tgt.look.name : '';
  const hpPct = f.hp / Math.max(1, f.maxHp);
  const prof = heroTacticProfile(f);

  let status = '协同作战';
  if (hpPct < prof.retreatHp + 0.08 && prof.arch !== 'vanguard') {
    status = '残血拉扯';
  } else if (board && board.allyUrgent && board.allyUrgent.idx !== f.idx && (roleId === 'peel' || roleId === 'guard' || (prof.tags && prof.tags.heal))) {
    if (prof.tags && prof.tags.heal && board.allyUrgent.hpPct < 0.62) status = '治疗救驾';
    else if (roleId === 'peel') status = '破连打断';
    else status = '护阵救驾';
  } else if (board && board.setupOpp && board.setupOpp.kind === 'cross_synergy' && typeof hasCrossHeroSynergyPair === 'function' && f.ch && hasCrossHeroSynergyPair(f.ch.id, board.setupOpp.heroId)) {
    status = '共鸣连携';
  } else if (board && board.setupOpp && board.setupOpp.foeIdx === tgtIdx && board.setupOpp.byIdx !== f.idx) {
    status = '控场追击';
  } else if (roleId === 'main') {
    status = '集火强攻';
  } else if (roleId === 'lure') {
    status = '侧翼牵制';
  } else if (roleId === 'peel') {
    status = '伺机破连';
  } else if (roleId === 'guard') {
    status = '贴身护卫';
  } else if (roleId === 'support') {
    status = (prof.tags && prof.tags.heal) ? '续航支援' : '控场支援';
  } else if (roleId === 'execute') {
    status = (board && board.execTarget >= 0 && board.execTarget === tgtIdx) ? '残血收割' : '游走寻斩';
  }
  return { roleId, status, targetName };
}
