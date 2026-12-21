/** @module src/game/02-combat/08-fighter-03-lifecycle.js — 08 Fighter 03 Lifecycle module. */

// --- Internal Helpers ---
function say(text, dur = 1.1, style = 'big', sub = '') {
  if (RESIM) return;
  const item = { text, t: 0, dur, style, sub, seed: Math.random() * 100 };
  if (!announce) {
    announce = item;
  } else {
    if (announce.text !== text && !announceQueue.some(q => q.text === text)) {
      announceQueue.push(item);
    }
  }
}
function randomPair() { const a = Math.random() * CHARS.length | 0; let b = Math.random() * (CHARS.length - 1) | 0; if (b >= a) b++; return [a, b]; }
function netDropWaiting() { if (!NET.open && p2pActive()) { netLeave(); $id('roomCode').textContent = ''; netStatus(''); } }
function resetModeOptions(keep = {}) {
  M.subMode = null;
  M.cuju = null; M.cujuFour = false; M.cujuPvp = false; M.cujuTarget = 3; M.cujuChaos = false;
  M.koth = null; M.kothFour = false; M.kothPvp = false;
  M.party = null; M.partyPvp = false;
  M.bastion = null; M.bastionPvp = false;
  M.melee = null; M.ctf = null; M.quad = null; M.gauntlet = null;
  M.chaos = null;
  M.raidSquadSize = 0; M.raidWave = 0; M.raidBoss = null; M.raidInkEarned = 0; M.raidLastReward = 0;
  M.raidConsoled = false; M.raidPaid = false; M.raidStoryHero = null; M.raidStoryChapter = 0; M.raidStory = null;
  M.raidRevive = null; M.raidStagger = 0; M.raidStaggerBreak = 0; M.raidPillars = null; M.raidPillarT = undefined;
  M.teams = null; M.teamIdx = [0, 0]; M.teamSize = 0; M.teamMutator = 'normal';
  M.duo = null; M.quick = false; M.watchAi = false; M.carry = null; M.pre = null; M.ot = false;
  if (!keep.tournament) M.tournament = null;
}
function beginLocalMode(mode) {
  resetModeOptions();
  M.mode = mode;
}
function resetMatchState(keep = {}) {
  resetModeOptions(keep);
  M.worldKey = null;
  M.stage = null;
  M.towerFloor = 0; M.towerHero = 0; M.towerDone = false; M.towerNext = null; M.towerStage = null;
  M.tag3Assist = null; M.tag3BenchHp = null;
  M.inkZones = []; M.synergyCount = 0;
  M.cmd = null; M.aiTeam = null; M.mapEnv = null; M.reviewReady = false;
  if (!keep.buffs) { M.hasBuffs = false; M.competitiveScrolls = null; }
  if (!keep.tournament) M.tournament = null;
  if (!keep.map) M.map = null;
  if (!keep.scrolls) { M.towerPerks = []; M.foeScrolls = []; M.scRun = {}; }
}
function startMatch(mode, level, chars, isWatch = false) {
  debugHitbox = mode === 'train';
  TRAIN.inspectHz = 120; TRAIN.inspectAcc = 0; TRAIN.inspectPaused = false;
  if (mode !== 'demo') refocusGame();
  if (mode !== 'net' && mode !== 'demo' && mode !== 'replay') netDropWaiting();
  human[0].rec = null;
  chars = chars || randomPair();
  const duo = Array.isArray(chars[0]) ? chars : null;
  if (duo) chars = [duo[0][0], duo[1][0]];
  setChars(chars[0], chars[1]);
  if (mode === 'net') { setupNetMatch(); send({ mstart: 1 }); startRound(); return; }
  const keepMap = mode !== 'demo' ? M.map : null;
  resetMatchState({
    map: mode !== 'demo',
    scrolls: mode === 'tower' || mode === 'raid' || mode === 'saga',
    buffs: mode !== 'demo' && !!M.hasBuffs,
    tournament: mode !== 'demo' && !!M.tournament
  });
  M.mode = mode; M.level = level; M.wins = [0, 0]; M.round = 1; M.carry = null; M.stage = null; M.duo = duo; M.quick = false; M.map = keepMap || null; M.teamSize = 0;
  M.teamMutator = (['cpu', 'pvp', 'maps'].includes(mode) && typeof teamMutator !== 'undefined' && teamMutator === 'mayhem') ? 'mayhem' : 'normal';
  M.watchAi = !!isWatch;
  A.meter = B.meter = 0;
  A.ctrl = (mode === 'demo' || isWatch) ? new AICtrl(level || 'god') : human[0];
  B.ctrl = mode === 'pvp' ? human[1] : mode === 'train' ? new DummyCtrl(level) : new AICtrl(mode === 'demo' ? 'normal' : level);
  human[0].clear(); human[1].clear();
  M.reviewReady = false;
  REC.on = false; if (mode !== 'demo' && mode !== 'train' && mode !== 'replay' && !TUT && !isWatch) recBegin(mode === 'net' ? 'net' : 'loc');
  startRound();
  if (isWatch && mode !== 'demo') say('AI 对决 · 演武观战', 1.4);
  else if (mode === 'cpu') say('人机切磋 · 实战对练', 1.4);
}
function magRoll() { for (const f of allFighters()) if (f.ch.passive === 'magnet') f.pol = grnd() < 0.5 ? 1 : -1; }
function applyMayhemStats(f) {
  f.maxHp = Math.round(f.maxHp * 10); f.hp = f.lagHp = f.maxHp;
  f.guard = f.maxGuard = 500; f.meter = 100;
}
function startRound() {
  M.cmd = null;
  const defTac = typeof matchDefaultTactic === 'function' ? matchDefaultTactic() : 'auto';
  const defOrd = ({ spear: 'focus', wall: 'protect', raid: 'spread', auto: 'auto' })[defTac] || 'auto';
  M.squadOrders = [defOrd, 'auto', 'auto', 'auto'];
  M.squadAuto = [{}, {}, {}, {}];
  M.squadAutoT = -9;
  M.aiTeam = null;
  M.teamFormation = ['auto', 'auto', 'auto', 'auto'];
  M.teamFocus = [-1, -1, -1, -1];
  M.teamRoles = new Array(MAX_FIGHTERS).fill(0);
  if (typeof teamCmdClose === 'function') teamCmdClose();
  M.reviewReady = false;
  CLONE_FADES.length = 0;
  if (typeof statMatch === 'function') statMatch();
  announce = null;
  announceQueue.length = 0;
  secretRound();
  const largeN = isLargeTeam() ? clamp(M.teamSize || (quadOn() ? 4 : 5), quadOn() ? 2 : 3, quadOn() ? 8 : 16) : 0;
  const bmInit = battleMapDef();
  STAGE_W = M.mode === 'world' ? WORLD_W : largeN ? (bmInit ? bmInit.w : largeN >= 6 ? 3400 : 2600) : cujuOn() ? CUJU.W : (typeof kothOn === 'function' && kothOn()) ? KOTH.W : (typeof bastionOn === 'function' && bastionOn()) ? 2200 : (isMulti() ? 2600 : 1800);
  if (M.round === 1 && typeof resetCamZoom === 'function') resetCamZoom(true);
  const mp = mapNow(); if (mp && mp.w && !isMulti()) STAGE_W = mp.w;
  M.mapEnv = mp ? { wT: mp.wind ? mp.wind.every : 0, wOn: 0, wDir: 1, wN: 0, tT: mp.thunder ? mp.thunder.every : 0, tWarn: 0 } : null;
  if (typeof applySkins === 'function') applySkins();
  for (let i = 4; i < MAX_FIGHTERS; i++) FIGHTERS[i].hidden = true;
  if (largeN) {
    const total = largeN * teamCount();
    const span = Math.min(STAGE_W * 0.36, largeN * 140);
    if (quadOn()) quadPlaceSpots();
    for (let i = 0; i < MAX_FIGHTERS; i++) {
      const f = FIGHTERS[i];
      if (i < total && quadOn()) {
        f.hidden = false;
        quadSpawn(f);
        if (i === localIdx() && !M.watchAi) f.beaconT = 1.4;
      } else if (i < total) {
        f.hidden = false;
        const side = i % 2, slot = Math.floor(i / 2);
        const multiTier = bmInit && largeN >= 10;
        const row = multiTier ? (slot % 2) : 0;
        const col = multiTier ? Math.floor(slot / 2) : slot;
        const cols = multiTier ? Math.ceil(largeN / 2) : largeN;
        const stepX = cols > 1 ? span / (cols - 1) : 0;
        const x = side === 0
          ? clamp(STAGE_W / 2 - 220 - col * stepX, WALL + 80, STAGE_W / 2 - 140)
          : clamp(STAGE_W / 2 + 220 + col * stepX, STAGE_W / 2 + 140, STAGE_W - WALL - 80);
        f.reset(x);
        if (multiTier && row === 1 && bmInit.decks.length) {
          mapPutOn(f, bmInit.decks.length - 1);
        }
        f.face = side === 0 ? 1 : -1;
        if (i === localIdx() && !M.watchAi) f.beaconT = 1.4;
      } else {
        f.hidden = true;
      }
    }
    initArena2v2();
    for (const f of allFighters()) {
      if (f.ctrl && typeof f.ctrl.updateTactic === 'function') f.ctrl.updateTactic(f, foeOf(f));
    }
  } else if (isRaid()) {
    const sq = M.raidSquadSize || 3;
    C.hidden = false;
    D.hidden = sq < 3;
    A.reset(STAGE_W / 2 - 440); A.face = 1;
    C.reset(STAGE_W / 2 - 260); C.face = 1;
    if (!D.hidden) { D.reset(STAGE_W / 2 - 110); D.face = 1; }
    B.reset(STAGE_W / 2 + 300); B.face = -1;
    if (typeof applyRaidBossToB === 'function') applyRaidBossToB();
    initArena2v2();
    for (const f of allFighters()) {
      if (f.ctrl && typeof f.ctrl.updateTactic === 'function') f.ctrl.updateTactic(f, foeOf(f));
    }
  } else if (is2v2()) {
    C.hidden = false; D.hidden = false;
    A.reset(STAGE_W / 2 - 420); C.reset(STAGE_W / 2 - 210);
    B.reset(STAGE_W / 2 + 210); D.reset(STAGE_W / 2 + 420);
    initArena2v2();
    for (const f of [A, B, C, D]) {
      if (f.ctrl && typeof f.ctrl.updateTactic === 'function') f.ctrl.updateTactic(f, foeOf(f));
    }
  } else {
    C.hidden = true; D.hidden = true;
    A.reset(STAGE_W / 2 - 230); B.reset(STAGE_W / 2 + 230);
    if (A.ctrl && typeof A.ctrl.updateTactic === 'function') A.ctrl.updateTactic(A, B);
    if (B.ctrl && typeof B.ctrl.updateTactic === 'function') B.ctrl.updateTactic(B, A);
  }
  if (typeof invalidateFighterCache === 'function') invalidateFighterCache();
  magRoll();
  if (typeof applyCombatLoadouts === 'function') applyCombatLoadouts();
  if (REC.on && REC.meta) REC.meta.loadouts = allFighters().map(f => ({ unlocked: !!f.stanceUnlocked, stance: f.stance || 0, badge: f.badgeId || '', tier: f.badgeTier || '' }));
  if (M.round === 1) M.combatStats = Array.from({ length: Math.max(4, allFighters().length) }, () => ({ damage: 0, combo: 0, breaks: 0, falls: 0 }));
  if (mayhemOn()) {
    for (const f of allFighters()) if (!f.hidden) applyMayhemStats(f);
  }
  if (typeof cmdRoundInit === 'function') cmdRoundInit();
  if (chaosOn() && M.round === 1) M.chaos = { i: -1, t: 0 };
  const foeHp = (LEVEL_BY_ID[M.level] || {}).foeHp || 1;
  const rpOrigMode = (M.mode === 'replay' && REPLAY.m) ? REPLAY.m.mode : M.mode;
  if ((rpOrigMode === 'cpu' || rpOrigMode === 'tag3') && !(M.mode === 'replay' && REPLAY.kind === 'net') && foeHp !== 1) { B.maxHp = Math.round(B.maxHp * foeHp); B.hp = B.lagHp = B.maxHp; }
  if (M.carry && M.round > 1) { [A, B].forEach((f, i) => { if (M.carry[i] !== null && M.carry[i] !== undefined) f.hp = f.lagHp = Math.round(f.maxHp * M.carry[i] * 10) / 10; }); }
  M.carry = null; M.pre = null; M.ot = false; M.rseq = (M.rseq || 0) + 1; M.introFX = M.round === 1 && M.mode !== 'demo';
  M.phase = 'intro'; M.t = 0; M.timer = isLargeTeam() ? 150 : isRaid() ? 120 : (is2v2() ? ROUND_TIME_2V2 : ROUND_TIME); M.koWinner = -1; M.flags = {};
  if (cujuOn()) cujuRoundInit();
  if (typeof kothOn === 'function' && kothOn()) kothRoundInit();
  if (typeof partyOn === 'function' && partyOn()) partyRoundInit();
  if (typeof bastionOn === 'function' && bastionOn()) bastionRoundInit();
  if (typeof meleeOn === 'function' && meleeOn()) meleeRoundInit();
  if (typeof quadOn === 'function' && quadOn()) quadRoundInit();
  if (typeof ctfOn === 'function' && ctfOn()) ctfRoundInit();
  if (typeof gauntletOn === 'function' && gauntletOn()) gauntletRoundInit();
  battlePerksInit();
  if (typeof tag3AssistInit === 'function') tag3AssistInit();
  if (typeof inkZoneInit === 'function') inkZoneInit();
  M.synergyCount = 0;
  hitstop = slowmo = superFreeze = 0; particles.length = 0; decoys.length = 0; projs.length = 0;
  for (const cu of comboUI) cu.t = 0;
  if (M.mode !== 'demo' && M.mode !== 'train') {
    if (M.round === 1) {
      creditT = CREDIT; creditPending = true; metal(880, 1.8, 0.05);
    } else {
      const txt = M.mode === 'tag3' ? `第${CN[M.round] || M.round}局` : `第${CN[M.round] || M.round}回合`;
      say(txt, 1.1); SFX.gong();
    }
  }
  scRoundStart();
  netEmit({ e: 'round', r: M.round, w: [...M.wins], ch: [A.chIdx, B.chIdx] });
}
function timeDeath(winner, text) {
  M.phase = 'ko'; M.t = 0; M.koWinner = winner;
  M.pre = [A.hp / A.maxHp, B.hp / B.maxHp];
  if (winner >= 0) {
    const losers = sideFighters(1 - winner);
    const winRef = [A, B][winner];
    for (const l of losers) {
      l.hp = 0; l.state = 'launched'; l.t = 0; l.vy = -380; l.vx = (l.x >= winRef.x ? 1 : -1) * 260; l.y = Math.min(l.y, -1); l.invul = 99; l.move = null; l.skill = null;
    }
  }
  sayNet(text, 1.4, 'big', 'gong');
}
function updateMatch() {
  M.t += STEP;
  if (M.phase === 'intro') {
    if (M.introFX && M.t > 0.2) { M.introFX = false; for (const f of allFighters()) if (!f.hidden && !f.dummy) skinIntroFX(f); }
    const go = M.mode === 'demo' || M.mode === 'train' ? 0.3 : 1.25 + (M.round === 1 ? CREDIT : 0);
    if (M.t > go && !M.flags.go) { M.flags.go = true; if (M.mode !== 'demo' && M.mode !== 'train') sayNet('开战', 0.7, 'go', 'heavy'); }
    if (M.t > go + 0.35) { M.phase = 'fight'; M.t = 0; }
  } else if (M.phase === 'fight') {
    if (battleMapOn()) battlePerksTick();
    if (FOREST.on) return;
    if (cujuOn()) { cujuMatch(); return; }
    if (typeof kothOn === 'function' && kothOn()) { kothMatch(); return; }
    if (typeof bastionOn === 'function' && bastionOn()) { bastionMatch(); return; }
    if (typeof meleeOn === 'function' && meleeOn()) { meleeMatch(); return; }
    if (typeof quadOn === 'function' && quadOn()) { quadMatch(); return; }
    if (typeof ctfOn === 'function' && ctfOn()) { ctfMatch(); return; }
    if (typeof gauntletOn === 'function' && gauntletOn()) { gauntletMatch(); return; }
    if (M.mode === 'boss') gbossStep();
    if (isRaid() && typeof updateRaidBoss === 'function') updateRaidBoss(STEP);
    const team0Out = isLargeTeam() ? sideFighters(0).every(f => f.hp <= 0) : isRaid() ? sideFighters(0).every(f => f.hp <= 0) : (is2v2() ? (A.hp <= 0 && C.hp <= 0) : (A.hp <= 0));
    const team1Out = isLargeTeam() ? sideFighters(1).every(f => f.hp <= 0) : isRaid() ? (B.hp <= 0) : (is2v2() ? (B.hp <= 0 && D.hp <= 0) : (B.hp <= 0));
    if (M.mode !== 'train' && (team0Out || team1Out)) {
      const sumHp = sd => sideFighters(sd).reduce((s, f) => s + Math.max(0, f.hp), 0);
      const winner = (team0Out && team1Out)
        ? (sumHp(0) >= sumHp(1) ? 0 : 1)
        : (team0Out ? 1 : 0);
      const losers = sideFighters(1 - winner);
      for (const loser of losers) {
        loser.hp = 0;
        if (loser.state !== 'launched' && loser.state !== 'knockdown') {
          loser.state = 'launched';
          loser.t = 0;
          loser.vy = Math.min(loser.vy, -520);
          loser.y = Math.min(loser.y, -1);
        }
      }
      M.phase = 'ko';
      M.t = 0;
      M.koWinner = winner;
    } else if (M.mode !== 'demo' && M.mode !== 'train') {
      if (chaosOn()) updateChaos(STEP);
      M.timer = Math.max(0, M.timer - STEP);
      if (M.timer <= 0) {
        const s0 = sideFighters(0), s1 = sideFighters(1);
        const ra = s0.reduce((s, f) => s + Math.max(0, f.hp), 0) / Math.max(1, s0.reduce((s, f) => s + f.maxHp, 0));
        const rb = s1.reduce((s, f) => s + Math.max(0, f.hp), 0) / Math.max(1, s1.reduce((s, f) => s + f.maxHp, 0));
        if (M.mode === 'boss') timeDeath(-1, '时辰已到');
        else if (M.mode === 'saga') sagaTimeUp(ra, rb);
        else if (!M.ot) { M.ot = true; M.timer = OT_TIME; sayNet('加时 · 伤害翻倍', 1.4, 'big', 'gong'); }
        else timeDeath(ra > rb ? 0 : rb > ra ? 1 : -1, '时间到');
      }
    }
  } else if (M.phase === 'ko') {
    const winners = M.koWinner >= 0 ? sideFighters(M.koWinner) : [];
    for (const w of winners) {
      if (w && M.t > 1.2 && w.hp > 0 && w.onGround() && (w.state === 'idle' || w.state === 'walk')) { w.state = 'victory'; w.t = 0; skinVictoryFX(w); }
    }
    if (M.t > 2.8) {
      try { endRound(); } catch (err) { console.error('endRound error:', err); showEnd(M.koWinner >= 0 ? M.koWinner : 0); }
    }
  }
}
function saveProfile() {
  if (window.CloudSave) CloudSave.saveProfile(PROF);
  applyProfile(PROF);
}
function sayNet(text, dur, style, snd) { say(text, dur, style); if (snd) SFX[snd](); netEmit({ e: 'say', text, dur, style, snd }); }
function inkTitle(name, lost) {
  const t = $id('endTitle');
  t.style.color = '';
  t.className = 'ink-title' + (lost ? ' lost' : '');
  t.innerHTML = `<span class="it-name">${escapeHTML(name)}</span><span class="it-comma">，</span><span class="it-seal">胜</span>`;
}
