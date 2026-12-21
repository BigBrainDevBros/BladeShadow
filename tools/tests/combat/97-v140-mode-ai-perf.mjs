/** @module tools/tests/combat/97-v140-mode-ai-perf.mjs — 97 V140 Mode Ai Perf module. */

// --- Public API & Implementation ---
export default [
  {
    name: 'v1.4.0: resetMatchState clears match-scoped flags and saga/train handlers exist',
    fn: `(() => {
      M.tournament = { round: 1, match: 2 };
      M.subMode = 'pp_cc';
      M.cujuFour = true; M.kothFour = true;
      M.party = { kind: 'sumo' };
      M.raidSquadSize = 3;
      M.tournament = { round: 1, match: 0 };
      M.inkZones = [{ x: 400, y: 0, r: 90, t: 10, max: 12, rgb: '10,10,10' }];
      resetMatchState();
      const cleared = !M.tournament && !M.subMode && !M.cujuFour && !M.kothFour && !M.party && !M.raidSquadSize && M.inkZones.length === 0;
      // Direct mode-to-mode transitions without toMenu() must also clear prior mode flags
      startKoth(0, 2, 'normal', { four: true });
      startCuju(0, 2, 'normal', { four: false });
      const kothCleared = !M.kothFour && !M.koth && M.mode === 'cuju';
      startRaidMatch([0, 2, 3], 3);
      startTag3Match([0, 1, 2], [3, 4, 5], 'normal');
      const raidCleared = !M.raidSquadSize && !M.raidBoss && !M.cuju && M.mode === 'tag3';
      const hasSagaRematch = !!(MODE_HANDLERS.saga && typeof MODE_HANDLERS.saga.rematch === 'function');
      const hasTrainMenu = !!(MODE_HANDLERS.train && typeof MODE_HANDLERS.train.toMenuScreen === 'function');
      M.tournament = { round: 0, match: 0, online: true };
      setupNetMatch();
      if (!M.tournament?.online) return { pass: false, error: 'A synchronized tournament lost its active bout' };
      startGauntlet();
      if (M.tournament) return { pass: false, error: 'A direct local match inherited the tournament' };
      const hasRaidMenu = !!(MODE_HANDLERS.raid && typeof MODE_HANDLERS.raid.toMenuScreen === 'function');
      const hasStageMenu = !!(MODE_HANDLERS.stage && typeof MODE_HANDLERS.stage.toMenuScreen === 'function');
      if (!cleared) return { pass: false, error: 'resetMatchState did not clear all match-scoped flags' };
      if (!kothCleared || !raidCleared) return { pass: false, error: 'direct mode-to-mode transition leaked prior flags' };
      if (!hasSagaRematch) return { pass: false, error: 'MODE_HANDLERS.saga.rematch missing' };
      if (!hasTrainMenu || !hasRaidMenu || !hasStageMenu) return { pass: false, error: 'train/raid/stage toMenuScreen handler missing' };
      return { pass: true };
    })()`
  },
  {
    name: 'v1.4.0: ROOM_MODES exposes 2v2 cuju2v2/koth2v2 and mayhemOn supports quad/gauntlet',
    fn: `(() => {
      const c2 = ROOM_MODES.cuju2v2;
      const k2 = ROOM_MODES.koth2v2;
      if (!(c2 && c2.four && c2.rule === 'cuju')) return { pass: false, error: 'ROOM_MODES.cuju2v2 invalid' };
      if (!(k2 && k2.four && k2.rule === 'koth')) return { pass: false, error: 'ROOM_MODES.koth2v2 invalid' };
      launchBpMatch('quad', { teamSize: 4, mut: 'mayhem' }, [0], [], null, null);
      const quadMayhem = mayhemOn();
      launchBpMatch('gauntlet', { mut: 'mayhem' }, [0], [], null, null);
      const gauntMayhem = mayhemOn();
      startGauntlet();
      const gauntNormal = mayhemOn();
      if (!quadMayhem || !gauntMayhem || gauntNormal) return { pass: false, error: 'mayhemOn quad/gauntlet gating failed' };
      return { pass: true };
    })()`
  },
  {
    name: 'v1.4.0: AI aiRelayAndInk triggers 3v3 Bench Assist, Hot-Tag escape, and Living Ink clash',
    fn: `(() => {
      startTag3Match([0, 1, 2], [3, 4, 5], 'god');
      M.phase = 'fight';
      A.ctrl = new AICtrl('god');
      B.ctrl = new AICtrl('god');
      const brain = A.ctrl.brain;
      A.hp = A.maxHp * 0.2;
      A.meter = 50;
      A.x = 700; B.x = 900; A.y = 0; B.y = 0;
      A.state = 'idle'; B.state = 'idle';
      brain.relayInkNext = -9;
      brain.chance = () => true;
      const hotAct = brain.aiRelayAndInk(A, B, 200, 1);
      const hotDown = brain.holdDown > 0;
      if (!hotAct || !hotDown) return { pass: false, error: 'AI Hot-Tag failed at low HP' };
      A.hp = A.maxHp;
      A.meter = 40;
      brain.relayInkNext = -9;
      const astAct = brain.aiRelayAndInk(A, B, 200, 1);
      const astNotDown = brain.holdDown === 0;
      if (!astAct || !astNotDown) return { pass: false, error: 'AI Bench Assist failed' };
      M.mode = 'cpu';
      inkZoneInit();
      inkZoneSpawn(700, 0, 100, '20,20,30');
      B.state = 'attack';
      brain.relayInkNext = -9;
      const inkAct = brain.aiRelayAndInk(A, B, 120, 1);
      if (!inkAct) return { pass: false, error: 'AI Living Ink clash awareness failed' };
      return { pass: true };
    })()`
  }
];
