/** @module tools/tests/combat/99-team-ai-coordination.mjs — 99 Team Ai Coordination module. */

// --- Public API & Implementation ---
export default [
  {
    name: 'Team AI: all 20 heroes define 6-role profiles and teamAiTick assigns complementary dynamic roles across 5v5/8v8/2v2/quad/raid',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      const roleIds = ['main', 'lure', 'peel', 'guard', 'support', 'execute'];
      if (CMD_ROLES.length !== 7) return fail('Expected 7 CMD_ROLES (auto + 6 roles), got ' + CMD_ROLES.length);
      for (const id of roleIds) {
        if (!CMD_ROLES.some(r => r.id === id)) return fail('Missing role in CMD_ROLES: ' + id);
      }
      for (const ch of CHARS) {
        const p = HERO_TACTIC_PROFILE[ch.id];
        if (!p || !p.roles) return fail('Missing 6-role profile for hero ' + ch.id);
        for (const r of roleIds) {
          if (typeof p.roles[r] !== 'number' || p.roles[r] <= 0 || p.roles[r] > 1) {
            return fail('Invalid role weight ' + r + ' on hero ' + ch.id);
          }
        }
      }
      // 8v8 团战：动态分配应覆盖多种互补职责，且严格尊重玩家手动指定
      startMelee(8, 0, 'hard', 'normal');
      M.phase = 'fight';
      clock += 0.5;
      teamAiTick();
      const bb0 = teamAiBoard(0);
      if (!bb0) return fail('teamAiBoard(0) missing after teamAiTick');
      const mates0 = sideFighters(0).filter(f => f !== A);
      const assigned = new Set(mates0.map(f => teamRoleOf(f)));
      if (assigned.size < 4) return fail('Expected at least 4 distinct roles in 8v8, got ' + [...assigned].join(','));
      // 手动锁定某位队友为保护（4），tick 后不得被覆盖
      M.cmd.role[mates0[0].idx] = 4;
      clock += 0.5;
      teamAiTick();
      if (teamRoleOf(mates0[0]) !== 'guard') return fail('Manual guard override was overwritten: ' + teamRoleOf(mates0[0]));
      // 残血脆皮角色应从主攻转为牵制/支援
      M.cmd.role[mates0[0].idx] = 0;
      mates0[1].setChar(CHAR_IDX.qingfeng);
      mates0[1].hp = Math.round(mates0[1].maxHp * 0.15);
      clock += 2.0;
      teamAiTick();
      const lowRole = teamRoleOf(mates0[1]);
      if (lowRole === 'main') return fail('Critical-HP skirmisher stayed on main role instead of pivoting');
      // 2v2 / Quad / Raid 均可正常刷新黑板且无报错
      start2v2LocalCoop(0, 1, 2, 3, 'hard', true); M.phase = 'fight'; clock += 0.5; teamAiTick();
      if (!teamAiBoard(0)) return fail('2v2 missing teamAiBoard');
      startQuad(4, 0, 'hard'); M.phase = 'fight'; clock += 0.5; teamAiTick();
      for (let t = 0; t < 4; t++) if (!teamAiBoard(t)) return fail('Quad missing teamAiBoard for team ' + t);
      startRaidMatch([0, 2, 3], 3); M.phase = 'fight'; clock += 0.5; teamAiTick();
      if (!teamAiBoard(0)) return fail('Raid missing teamAiBoard');
      toMenu();
      if (M.aiTeam !== null) return fail('toMenu() did not clear M.aiTeam');
      return { pass: true };
    })()`
  },
  {
    name: 'Team AI: teammate protection detects vulnerable allies, assigns peel/guard onto the attacker, and triggers proactive heal',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      start2v2LocalCoop(0, CHAR_IDX.qingluan, 1, 3, 'god', true);
      M.phase = 'fight';
      const ally = C; // 青鸾 AI 队友
      const bully = B;
      A.x = 700; A.y = 0; A.hp = Math.round(A.maxHp * 0.30); A.state = 'hitstun'; A.stun = 0.5;
      A.lastHitByIdx = bully.idx; A.lastHitByT = clock;
      bully.x = 770; bully.y = 0; bully.state = 'attack';
      ally.x = 840; ally.y = 0; ally.hp = ally.maxHp; ally.skill2CD = 0;
      clock += 0.5;
      teamAiTick();
      const bb = teamAiBoard(0);
      if (!bb || !bb.allyUrgent || bb.allyUrgent.idx !== A.idx) return fail('Blackboard did not flag vulnerable ally A');
      if (bb.allyUrgent.byIdx !== bully.idx) return fail('Blackboard did not identify attacker bully: ' + bb.allyUrgent.byIdx);
      // 青鸾在治疗范围内应主动施放鸾羽救驾
      ally.ctrl.brain.debug = [];
      ally.ctrl.brain.chance = () => true;
      const acted = ally.ctrl.brain.aiTeamTactics(ally, bully, Math.abs(bully.x - ally.x), Math.sign(bully.x - ally.x) || 1);
      const healed = ally.ctrl.brain.debug.some(e => e[2] === 'team_heal_save');
      if (!acted || !healed) return fail('Qingluan support did not proactively heal critical ally');
      // 破连角色应锁定正在连击队友的敌人并触发打断
      startMelee(5, 0, 'god', 'normal');
      M.phase = 'fight';
      const mates = sideFighters(0).filter(f => f !== A);
      const peeler = mates[0];
      peeler.setChar(CHAR_IDX.gouchen);
      peeler.x = 780; peeler.y = 0; peeler.skillCD = 0; peeler.skill2CD = 0;
      const attacker = sideFighters(1)[0];
      attacker.x = 660; attacker.y = 0; attacker.state = 'attack';
      A.x = 610; A.y = 0; A.hp = Math.round(A.maxHp * 0.35); A.state = 'hitstun'; A.cmdHitBy = attacker.idx; A.cmdHitT = clock;
      M.cmd.role[peeler.idx] = 3; // peel
      clock += 0.5;
      teamAiTick();
      const picked = cmdPickTarget(peeler, foesOf(peeler), (u, v) => Math.abs(u.x - v.x));
      if (picked !== attacker) return fail('Peel teammate did not lock onto ally attacker');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Team AI: skill synergy chains cross-hero resonance and ally CC follow-ups cleanly',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      start2v2LocalCoop(CHAR_IDX.chixiao, CHAR_IDX.liuyun, 1, 3, 'god', true);
      M.phase = 'fight';
      const partner = C; // 流云，与赤霄构成「炽风烈卷」跨侠客共鸣
      const target = B;
      target.x = 760; target.y = 0; target.invul = 0;
      target.synTag = { heroId: 'chixiao', team: 0, attIdx: A.idx, t: clock };
      partner.x = 600; partner.y = 0; partner.skillCD = 0; partner.skill2CD = 0;
      clock += 0.3;
      teamAiTick();
      const bb = teamAiBoard(0);
      if (!bb || !bb.setupOpp || bb.setupOpp.kind !== 'cross_synergy' || bb.setupOpp.foeIdx !== target.idx) {
        return fail('Blackboard did not detect cross-hero synergy window');
      }
      partner.ctrl.brain.debug = [];
      partner.ctrl.brain.chance = () => true;
      const fired = partner.ctrl.brain.aiTeamTactics(partner, target, Math.abs(target.x - partner.x), 1);
      const detonated = partner.ctrl.brain.debug.some(e => e[2] === 'synergy_detonate' || e[2] === 'synergy_jab');
      if (!fired || !detonated) return fail('Partner AI did not detonate cross-hero synergy window');
      // 队友挑飞目标时，黑板识别 combo_chain 并驱动主攻/收割跟进技能
      target.synTag = null;
      target.state = 'launched'; target.vy = -120; target.y = -30; target.lastHitByIdx = A.idx;
      partner.skillCD = 0; partner.skill2CD = 0;
      clock += 0.3;
      teamAiTick();
      if (!bb.setupOpp || bb.setupOpp.kind !== 'combo_chain') return fail('Blackboard did not detect ally CC combo_chain');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Team AI: collective intelligence prevents redundant target piling, staggers ults, and adapts posture when trailing',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      startMelee(5, 0, 'god', 'normal');
      M.phase = 'fight';
      // 1. 反奥义重叠：队友已对残血敌人开大时，另一名输出队友应保留大招；治疗大招不受限
      const mates = sideFighters(0).filter(f => f !== A);
      const caster = mates[0], dpsMate = mates[1], healMate = mates[2];
      dpsMate.setChar(CHAR_IDX.qingfeng);
      healMate.setChar(CHAR_IDX.qingluan);
      const foe = sideFighters(1)[0];
      foe.hp = Math.round(foe.maxHp * 0.30);
      caster.state = 'special'; caster.target = foe;
      clock += 0.5;
      teamAiTick();
      if (teamUltAllowed(dpsMate, foe)) return fail('Damage teammate was allowed to stack a redundant ult on a low-HP foe');
      if (!teamUltAllowed(healMate, foe)) return fail('Team-heal ult was wrongly blocked by ult stagger');
      // 2. 抗冗余负载分配：非锋矢姿态下 4 名 AI 队友不应全部扎堆打同一名敌人
      caster.state = 'idle';
      M.cmd.team[0].tactic = 'raid';
      clock += 0.5;
      teamAiTick();
      const bb = teamAiBoard(0);
      const distinct = new Set(mates.map(m => bb.targets[m.idx])).size;
      if (distinct < 2) return fail('AI teammates piled onto a single target instead of distributing load');
      // 3. 策略自适应：模拟连续 3.5s 血量劣势，黑板应切换至 regroup/counter 姿态
      bb.adapt.t = clock - 4.0;
      bb.adapt.prevDiff = 0.15;
      for (const m of sideFighters(0)) m.hp = Math.round(m.maxHp * 0.45);
      for (const e of sideFighters(1)) e.hp = e.maxHp;
      clock += 0.5;
      teamAiTick();
      if (bb.adapt.posture !== 'regroup' && bb.adapt.posture !== 'counter') {
        return fail('Tactical adaptability did not shift posture when trailing: ' + bb.adapt.posture);
      }
      // 4. 回滚快照确定性：capState -> restState 完整保留 M.aiTeam
      const snap = capState();
      const h1 = hashState(snap);
      restState(snap);
      const h2 = hashState(capState());
      if (h1 !== h2) return fail('M.aiTeam broke rollback state hash determinism');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Overhaul Audit: 20/20 hero synergy coverage, O(1) role lookups, Liying clone route, and i18n copy completeness',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      // 1. 20/20 全侠客覆盖 CROSS_HERO_SYNERGIES
      const covered = new Set();
      for (const s of CROSS_HERO_SYNERGIES) {
        for (const id of s.a) covered.add(id);
        for (const id of s.b) covered.add(id);
      }
      for (const ch of CHARS) {
        if (!covered.has(ch.id)) return fail('Hero missing from CROSS_HERO_SYNERGIES: ' + ch.id);
      }
      if (!hasCrossHeroSynergyPair('qingfeng', 'zuixian')) return fail('gale_sword_brew synergy missing');
      if (!hasCrossHeroSynergyPair('xuanji', 'qingfeng')) return fail('astral_vortex synergy missing');
      // 2. O(1) 职责查表完整性
      for (let i = 0; i < CMD_ROLES.length; i++) {
        const r = CMD_ROLES[i];
        if (!CMD_ROLE_BY_ID || CMD_ROLE_BY_ID[r.id] !== r) return fail('CMD_ROLE_BY_ID mismatch for ' + r.id);
        if (!CMD_ROLE_INDEX || CMD_ROLE_INDEX[r.id] !== i) return fail('CMD_ROLE_INDEX mismatch for ' + r.id);
      }
      // 3. 离影主动布阵路线可正常触发留影
      startMatch('cpu', 'god', [CHAR_IDX.liying, CHAR_IDX.qingfeng]);
      M.phase = 'fight';
      A.ctrl = new AICtrl('god');
      A.x = 600; B.x = 840; A.y = 0; B.y = 0; A.skillCD = 0; A.clones = [];
      A.ctrl.brain.seen = true;
      A.ctrl.brain.chance = () => true;
      A.ctrl.brain.debug = [];
      const lyAct = A.ctrl.brain.liyingRoute(A, B, 240, 1);
      if (!lyAct || !A.ctrl.brain.debug.some(e => e[2] === 'liying_clone')) {
        return fail('Liying route did not proactively place clone at mid-range');
      }
      // 4. 英文词条覆盖校验
      const reqKeys = ['保护', '支援', '收割', '动态', '态势自适应', '醉风剑鸣', '星枢剑阵'];
      for (const k of reqKeys) {
        if (typeof UI_COPY_EN === 'object' && !UI_COPY_EN[k]) return fail('Missing UI_COPY_EN translation for ' + k);
      }
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Tactics Side Panel: 智策 auto-assigns roles and displays live status, while disabling 智策 preserves manual role controls',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      startMelee(5, 0, 'hard', 'normal');
      M.phase = 'fight';
      const mates = sideFighters(0).filter(f => f !== A);
      toggleTeamCmdPanel(true);
      if (!teamCmdOpen()) return fail('Tactics side panel did not open');
      // 1. 切换至锋矢（非智策）并手动指定队友职责，应保留手动职责并渲染手动按钮
      teamCmdSetTactic('spear');
      teamCmdSetRole(mates[0].idx, 4); // 手动指定保护
      if (M.cmd.role[mates[0].idx] !== 4 || teamRoleOf(mates[0]) !== 'guard') return fail('Manual guard role was not preserved under spear');
      const manualHtml = $id('tcpBody').innerHTML;
      if (!manualHtml.includes('data-tcp-role="4"') || !manualHtml.includes('tcp-role-pill')) {
        return fail('Manual role buttons or role pill missing when 智策 is disabled');
      }
      // 2. 切换回智策（auto），应自动释放手动锁定并立即动态分配角色，同时侧边栏展示动态职责与状态
      teamCmdSetTactic('auto');
      if (M.cmd.role[mates[0].idx] !== 0) return fail('Switching to 智策 did not release stale manual role lock');
      const autoHtml = $id('tcpBody').innerHTML;
      if (!autoHtml.includes('tcp-auto-pill') || !autoHtml.includes('tcp-mate-status') || !autoHtml.includes('tcp-role-pill')) {
        return fail('智策 side panel missing auto-role pill or live tactical status');
      }
      if (autoHtml.includes('data-tcp-role="1"')) return fail('Manual role buttons should be hidden while 智策 auto-assigns roles');
      // 3. 验证 teamMateStatus 输出准确状态
      const st = teamMateStatus(mates[0], teamAiBoard(0), 0);
      if (!st || !st.roleId || !st.status) return fail('teamMateStatus returned invalid status object');
      toggleTeamCmdPanel(false);
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Qianji Kinetic Ball: speed compounding, proportional damage, corner-charge, redirect preservation, and extreme-velocity CCD',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      startMatch('cpu', 'hard', [CHAR_IDX.qianji, CHAR_IDX.qingfeng]);
      M.phase = 'fight';
      A.x = WALL + 110; A.y = 0; A.face = -1;
      B.x = STAGE_W - WALL - 260; B.y = 0; B.hp = B.maxHp; B.invul = 0;
      A.skillCD = 0; A.skill2CD = 0; A.meter = 100;
      // 1. 放出傀丸：初始动能（120Hz 下 0.12s 需 >= 15 帧）
      startSkill(A, B, 1);
      for (let i = 0; i < 20; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
      const ball = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
      if (!ball) return fail('Qianji throwball did not spawn ironball');
      const baseSpd = ball.kineticSpd;
      // 2. 墙角连弹充能（Corner-Charge）：靠近墙角连续反弹与击打快速叠加动能与角链
      for (let i = 0; i < 72; i++) {
        if (Math.abs(ball.x - A.x) < 95 && A.state === 'idle') { A.face = -1; hitBall(A, 'l1'); }
        updateProjs(); clock += STEP;
      }
      if (ball.kineticSpd <= baseSpd + 900) return fail('Corner-charge did not significantly compound kineticSpd: ' + baseSpd + ' -> ' + ball.kineticSpd);
      if ((ball.bounceCount || 0) < 3) return fail('Expected multiple corner rebounds, got ' + ball.bounceCount);
      // 3. 变向保留动能：普攻击球反向 + R 穿丝急袭均应保留并进一步提升动能
      const preBatSpd = ball.kineticSpd;
      A.face = 1; ball.x = A.x + 50; ball.y = A.y - 58;
      hitBall(A, 'l2');
      if (ball.kineticSpd < preBatSpd || ball.yoyoDir !== 1) return fail('hitBall redirect lost kineticSpd or failed to reverse');
      const preLashSpd = ball.kineticSpd;
      A.state = 'idle'; A.skill2CD = 0; startSkill(A, B, 2);
      if (ball.kineticSpd < preLashSpd || ball.yoyoPhase !== 'lash') return fail('ballspike R lost kineticSpd');
      // 4. 动能与伤害正相关：低速命中 vs 极速命中对比
      B.x = 760; B.y = 0; B.state = 'idle'; B.invul = 0; B.hp = B.maxHp;
      ball.yoyoPhase = 'loop'; ball.yoyoHitAt = {}; ball.dmg = 24;
      ball.kineticSpd = 1500; ball.vx = 1500; ball.vy = 0; ironBallSyncKinetic(ball);
      ball.x = B.x; ball.y = B.y - 58;
      const hpBeforeLow = B.hp;
      resolveYoyoBallHits(ball, A, projBox(ball));
      const dmgLow = hpBeforeLow - B.hp;
      B.hp = B.maxHp; B.state = 'idle'; B.invul = 0; B.guard = B.maxGuard;
      ball.yoyoHitAt = {}; ball.kineticSpd = 6200; ball.vx = 6200; ball.vy = 0; ironBallSyncKinetic(ball);
      ball.x = B.x; ball.y = B.y - 58;
      const hpBeforeHigh = B.hp;
      resolveYoyoBallHits(ball, A, projBox(ball));
      const dmgHigh = hpBeforeHigh - B.hp;
      if (!(dmgHigh > dmgLow * 1.6)) return fail('Proportional kinetic damage too weak: low=' + dmgLow + ', high=' + dmgHigh);
      // 5. 极速连续碰撞检测（CCD @ 6400 px/s）：单帧跨越 106px 仍不得穿透 36px 宽对手，也不得穿透墙壁/地板/天花板
      B.x = 800; B.y = 0; B.state = 'idle'; B.invul = 0; B.hp = B.maxHp;
      ball.yoyoPhase = 'loop'; ball.yoyoLeg = 'out'; ball.yoyoDir = 1; ball.yoyoHitAt = {};
      ball.kineticSpd = 6400; ball.kineticHoldT = 2.5; ball.vx = 6400; ball.vy = 0; ironBallSyncKinetic(ball);
      ball.x = B.x - 62; ball.y = B.y - 58;
      updateProjs(); clock += STEP;
      if (B.hp >= B.maxHp) return fail('Extreme-velocity ball (6400 px/s) tunneled through opponent without hitting');
      // 极速撞墙与撞地测试
      ball.x = STAGE_W - WALL - 24; ball.vx = 6600; ball.y = -24; ball.vy = 2400;
      updateProjs(); clock += STEP;
      if (ball.x > STAGE_W - WALL - 18 || ball.y > -20 || ball.vx >= 0) return fail('Extreme-velocity ball tunneled through wall or floor');
      // 6. 奥义收球（E）保留高动能且单敌上限 <= 120
      const preUltSpd = ball.kineticSpd;
      A.meter = 100; A.state = 'idle';
      startSpecial(A);
      if (ball.kineticSpd < preUltSpd) return fail('recallball E did not preserve accumulated kineticSpd');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Qianji Ultimate: fresh and charged balls rebound off three alternating walls before returning',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      for (const charged of [false, true]) {
        const label = charged ? 'Charged ball' : 'Fresh ball';
        startMatch('train', 'stand', [CHAR_IDX.qianji, CHAR_IDX.qingfeng]);
        showScreen(null); paused = false; M.phase = 'fight'; M.t = 0;
        toNeutral(A); toNeutral(B);
        A.x = STAGE_W / 2 - 60; A.y = 0; A.vx = A.vy = 0; A.face = charged ? -1 : 1;
        B.x = A.x + A.face * 120; B.y = 0; B.vx = B.vy = 0; B.face = -A.face;
        A.skillCD = 0; A.meter = 100; hitstop = superFreeze = 0; projs.length = 0;
        if (charged) {
          startSkill(A, B, 1);
          for (let i = 0; i < 20; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
          const existing = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
          if (!existing) return fail(label + ': Q did not spawn the ball');
          // Seed accumulated speed so wall tracking is exercised at high velocity.
          existing.kineticSpd = 6400; existing.vx = -6400; existing.vy = 0;
          toNeutral(A); A.meter = 100;
        }
        const existing = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
        startSpecial(A);
        for (let i = 0; i < 180 && A.state === 'special' && A.sp === 'charge'; i++) step();
        const ball = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
        if (A.state !== 'special' || !ball || (charged && (ball !== existing || ball.kineticSpd < 6400))) {
          return fail(label + ': the ultimate did not start with the expected ball');
        }
        const impacts = [];
        let sawReturn = false;
        for (let i = 0; i < 720 && A.state === 'special'; i++) {
          const before = ball.yoyoPasses;
          step();
          if (ball.yoyoPasses !== before) {
            if (ball.yoyoPasses !== before + 1) return fail(label + ': counted multiple impacts in one step');
            impacts.push(ball.x < STAGE_W / 2 ? 'left' : 'right');
          }
          if (ball.yoyoPhase === 'ult-return') {
            if (impacts.length !== 3) return fail(label + ': returned before three impacts');
            sawReturn = true;
          }
          B.hp = Math.max(B.hp, 1);
        }
        const expected = charged ? 'left,right,left' : 'right,left,right';
        if (impacts.join(',') !== expected) return fail(label + ': expected ' + expected + ', got ' + impacts.join(','));
        if (!sawReturn || !ball.yoyoArrived || !ball.dead || A.state === 'special' || A.skillCD !== 0) {
          return fail(label + ': the ball did not return, clear the cast, and refresh Q');
        }
      }
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'All 20 Heroes Team Offense: every hero actively executes offensive routes and deals valid damage in team battles',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      // 验证 20/20 侠客在多人团战中均能稳定进入进攻路线并造成有效伤害，无 NaN 或卡死
      for (let idx = 0; idx < CHARS.length; idx += 2) {
        const h1 = idx, h2 = (idx + 1) % CHARS.length;
        start2v2LocalCoop(h1, h2, (idx + 5) % CHARS.length, (idx + 11) % CHARS.length, 'god', true);
        M.phase = 'fight';
        A.ctrl = new AICtrl('god');
        A.x = 1140; C.x = 1040; B.x = 1460; D.x = 1560;
        const fighters = [A, B, C, D];
        const initHp = fighters.reduce((s, f) => s + f.hp, 0);
        for (let step = 0; step < 360; step++) {
          for (const f of fighters) {
            if (!Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.hp)) {
              return fail('NaN detected in team battle for hero ' + CHARS[h1].id + '/' + CHARS[h2].id);
            }
          }
          if (step % 15 === 0) teamAiTick();
          for (const f of fighters) {
            const opp = foeOf(f);
            if (opp) {
              if (f.ctrl && f.ctrl.think) f.ctrl.think(f, opp);
              updateFighter(f, opp);
            }
          }
          if (typeof resolveHits === 'function') resolveHits();
          updateProjs();
          clock += STEP;
        }
        const finalHp = fighters.reduce((s, f) => s + f.hp, 0);
        if (finalHp >= initHp) {
          return fail('No offensive damage dealt in 3s team battle for pair ' + CHARS[h1].id + ' + ' + CHARS[h2].id);
        }
        toMenu();
      }
      return { pass: true };
    })()`
  },
  {
    name: 'Qianji Dynamic 2D Physics: hero-movement steering, multi-layer reach, uncapped kinetic damage, momentum preservation, and 32000 px/s swept CCD',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      // 1. 五层大型战场（8v8 BATTLE_MAP）：验证球可到达每一层高度（含顶层 -528 与高空 -800+）且受英雄移动/方向键二维控制
      startMelee(8, CHAR_IDX.qianji, 'hard', 'normal');
      M.phase = 'fight';
      A.x = 1200; A.y = 0; A.face = 1; A.skillCD = 0; A.skill2CD = 0;
      startSkill(A, foesOf(A)[0], 1);
      for (let i = 0; i < 20; i++) { updateFighter(A, foesOf(A)[0]); updateProjs(); clock += STEP; }
      const ball = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
      if (!ball) return fail('Failed to spawn ironball on 5-layer BATTLE_MAP');
      if (ironBallCeilingY() > -800) return fail('Dynamic ceiling did not expand above 5-layer arena top deck: ' + ironBallCeilingY());
      // 按住上跳键向上击球：应垂直/斜上飞行并穿过单向平台直达最高层（y < -528）
      A.ctrl = new Ctrl();
      A.ctrl.held.jump = true; A.ctrl.held.right = true;
      ball.x = A.x + 40; ball.y = A.y - 58; ball.kineticSpd = 3800; ball.vx = 3800; ball.vy = 0;
      const spdBeforeAim = ball.kineticSpd;
      hitBall(A, [A.x - 10, A.y - 120, A.x + 110, A.y], { dmg: 20 });
      if (ball.vy >= -800) return fail('Holding jump during hitBall did not redirect ball upward: vy=' + ball.vy);
      if (Math.hypot(ball.vx, ball.vy) < spdBeforeAim) return fail('hitBall directional change lost momentum');
      let minY = ball.y;
      for (let i = 0; i < 45; i++) { updateProjs(); clock += STEP; if (ball.y < minY) minY = ball.y; }
      if (minY > -540) return fail('Upward-steered ball failed to reach top 5th arena layer (-528): minY=' + minY);
      // 英雄垂直移动动态牵引：千机起跳上升时，自由飞行中的球应产生向上速度响应且总动能不降
      A.ctrl.held.jump = false; A.ctrl.held.right = false;
      ball.y = -240; ball.vx = 3200; ball.vy = 0; ball.kineticSpd = 3200; ball.yoyoFreeT = 1.0;
      A.vy = -780;
      updateProjs(); clock += STEP;
      if (!(ball.vy < 0)) return fail('Ball did not respond vertically to rising hero movement: vy=' + ball.vy);
      if (Math.hypot(ball.vx, ball.vy) < 3199) return fail('Hero movement steering reduced ball momentum');
      toMenu();

      // 2. 移除伤害上限 + 反弹 100% 动能保留 + 32000 px/s 极速扫掠 CCD 稳定性验证
      startMatch('cpu', 'hard', [CHAR_IDX.qianji, CHAR_IDX.qingfeng]);
      M.phase = 'fight';
      A.x = 300; A.y = 0; A.face = 1; A.skillCD = 0;
      startSkill(A, B, 1);
      for (let i = 0; i < 20; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
      const b2 = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
      if (!b2) return fail('Failed to spawn ironball in 1v1');
      // 伤害无上限：6200 px/s vs 18000 px/s（远高于旧 3.25x 上限）
      B.x = 800; B.y = 0; B.state = 'idle'; B.invul = 0; B.hp = B.maxHp = 5000;
      b2.yoyoPhase = 'loop'; b2.yoyoHitAt = {}; b2.dmg = 24;
      b2.kineticSpd = 6200; b2.vx = 6200; b2.vy = 0; ironBallSyncKinetic(b2, 6200);
      b2.x = B.x; b2.y = B.y - 58;
      const hp6 = B.hp; resolveYoyoBallHits(b2, A, projBox(b2)); const dmg6k = hp6 - B.hp;
      B.hp = 5000; B.state = 'idle'; B.invul = 0; B.guard = B.maxGuard;
      b2.yoyoHitAt = {}; b2.kineticSpd = 18000; b2.vx = 18000; b2.vy = 0; ironBallSyncKinetic(b2, 18000);
      b2.x = B.x; b2.y = B.y - 58;
      const hp18 = B.hp; resolveYoyoBallHits(b2, A, projBox(b2)); const dmg18k = hp18 - B.hp;
      if (!(dmg18k > dmg6k * 1.15 && dmg18k < 130)) return fail('Balanced diminishing-returns kinetic scaling out of bounds: dmg@6200=' + dmg6k + ', dmg@18000=' + dmg18k);
      // 连续触地/撞墙反弹：速度严格递增，不流失动能
      b2.x = STAGE_W - WALL - 30; b2.y = -25; b2.kineticSpd = 12000; b2.kineticHoldT = 2.5; b2.yoyoFreeT = 1.0;
      ironBallSetVel(b2, 1, 0.5, 12000);
      const spdPreBounce = Math.hypot(b2.vx, b2.vy);
      updateProjs(); clock += STEP;
      const spdPostBounce = Math.hypot(b2.vx, b2.vy);
      if (spdPostBounce <= spdPreBounce) return fail('Rebound lost momentum: ' + spdPreBounce + ' -> ' + spdPostBounce);
      // 32000 px/s 极速扫掠 CCD：单帧飞越 266px 仍精准命中 36px 宽对手，无穿透、无 NaN
      B.x = 760; B.y = 0; B.state = 'idle'; B.invul = 0; B.hp = 5000;
      b2.yoyoPhase = 'loop'; b2.yoyoLeg = 'out'; b2.yoyoDir = 1; b2.yoyoHitAt = {};
      b2.yoyoFreeT = 1.0; b2.kineticHoldT = 2.5; b2.kineticSpd = 32000;
      ironBallSetVel(b2, 1, 0, 32000);
      b2.x = B.x - 140; b2.y = B.y - 58;
      updateProjs(); clock += STEP;
      if (B.hp >= 5000) return fail('32000 px/s extreme-velocity ball tunneled through opponent');
      if (!Number.isFinite(b2.x) || !Number.isFinite(b2.y) || !Number.isFinite(b2.vx) || !Number.isFinite(b2.vy)) {
        return fail('Numerical instability (NaN/Infinity) at extreme velocity');
      }
      if (b2.x < WALL + 18 || b2.x > STAGE_W - WALL - 18 || b2.y < ironBallCeilingY() || b2.y > -20) {
        return fail('Ball clipped outside arena bounds at extreme velocity');
      }
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Ball Physics Polish: Qianji Magnus spin/torque & Cuju sub-stepped CCD, spin-friction bounce, drag, and zero resting jitter',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      // 1. 千机傀丸：自旋马格努斯弧线 + 撞地切向摩擦扭矩耦合且 100% 保留动能
      startMatch('cpu', 'hard', [CHAR_IDX.qianji, CHAR_IDX.qingfeng]);
      M.phase = 'fight';
      A.x = 500; A.y = 0; A.face = 1; A.skillCD = 0;
      startSkill(A, B, 1);
      for (let i = 0; i < 20; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
      const qBall = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
      if (!qBall) return fail('Qianji ironball failed to spawn');
      qBall.x = 600; qBall.y = -260; qBall.yoyoFreeT = 1.2; qBall.kineticHoldT = 2.5;
      qBall.kineticSpd = 3200; qBall.spin = 32; qBall.ang = 0;
      ironBallSetVel(qBall, 1, 0, 3200);
      for (let i = 0; i < 10; i++) { updateProjs(); clock += STEP; }
      if (!(qBall.vy > 15)) return fail('Qianji ironball Magnus curve did not bend trajectory: vy=' + qBall.vy);
      if (Math.hypot(qBall.vx, qBall.vy) < 3198) return fail('Magnus curve lost kinetic speed');
      if (!Number.isFinite(qBall.ang) || Math.abs(qBall.ang) < 0.1) return fail('Qianji ironball angular rotation did not integrate');
      toMenu();

      // 2. 墨球争锋（Cuju）：高速横梁子步 CCD、上旋/下旋触地摩擦差异、静止零抖动休眠与回滚确定性
      M.mode = 'cuju';
      cujuRoundInit();
      M.phase = 'fight';
      M.cuju.chaos = 'fire';
      const b = M.cuju.ball;
      const R = cujuBallR();
      // 2a. 高速（2700 px/s）直射 14px 门框横梁中心：不得穿透横梁
      const barY = -CUJU.GH - CUJU.BAR * 0.5;
      b.x = STAGE_W - WALL - CUJU.GD - R - 4;
      b.y = barY;
      b.vx = 2700; b.vy = 0; b.spinV = 0; b.resting = false;
      cujuBallStep(b);
      if (b.vx >= 0) return fail('Cuju 2700 px/s shot tunneled through 14px crossbar: vx=' + b.vx + ', x=' + b.x);
      // 2b. 上旋 vs 下旋触地摩擦耦合：相同水平速度下，上旋落地前冲速度大于下旋
      b.x = STAGE_W / 2; b.y = -R - 2; b.vx = 600; b.vy = 420; b.spinV = 18; b.resting = false; b.iced = 0;
      cujuBallStep(b);
      const vxTopspin = b.vx;
      b.x = STAGE_W / 2; b.y = -R - 2; b.vx = 600; b.vy = 420; b.spinV = -18; b.resting = false; b.iced = 0;
      cujuBallStep(b);
      const vxBackspin = b.vx;
      if (!(vxTopspin > vxBackspin + 20)) return fail('Cuju spin-friction bounce coupling too weak: top=' + vxTopspin + ', back=' + vxBackspin);
      // 2c. 低速贴地静止零微抖（Resting Sleep Snap）
      b.x = STAGE_W / 2; b.y = -R - 1; b.vx = 8; b.vy = 30; b.spinV = 0.1; b.resting = false;
      for (let i = 0; i < 20; i++) cujuBallStep(b);
      if (!b.resting || b.vx !== 0 || b.vy !== 0 || b.spinV !== 0 || b.y !== -R) {
        return fail('Cuju ball did not settle cleanly without jitter: ' + JSON.stringify({ resting: b.resting, vx: b.vx, vy: b.vy, spinV: b.spinV, y: b.y }));
      }
      // 2d. 静止球受击立即唤醒并继承侠客速度
      A.x = b.x - 36; A.y = 0; A.face = 1; A.vx = 320; A.vy = 0; b.cd[A.idx] = 0;
      const struck = cujuHit(A, [b.x - 40, b.y - 40, b.x + 40, b.y + 40], { dmg: 20, kb: [240, -160], dir: 1 });
      if (!struck || b.resting || b.vx <= 600) return fail('Cuju hit did not wake resting ball with striker momentum');
      // 2e. 回滚快照确定性
      const snap = capState();
      const h1 = hashState(snap);
      restState(snap);
      const h2 = hashState(capState());
      if (h1 !== h2) return fail('Cuju upgraded ball state broke rollback determinism');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Xuan Wu & Qian Ji Audit: shield fixes, ball rebalance, 1v1/2v2 battles, Riposte Follow-Up, and Guard-Break Momentum',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      // 1. 玄武武器、招式与技能互动：盾牌渲染路由、空中姿态、Q 霸体反弹飞行道具、2v2 多目标命中、R 震波削架势
      if (typeof SKIN_WEAP !== 'object' || typeof SKIN_WEAP.bastionshell !== 'function') {
        return fail('SKIN_WEAP.bastionshell renderer missing');
      }
      const xwMoves = CHAR_MOVES[CHAR_IDX.xuanwu];
      if (!xwMoves || !xwMoves.a1 || !Array.isArray(xwMoves.a1.p) || !String(xwMoves.a1.p[0]).startsWith('aj_greatsword')) {
        return fail('Xuan Wu aerial pose still using hammer instead of greatsword/shield');
      }
      start2v2LocalCoop(CHAR_IDX.xuanwu, CHAR_IDX.qingfeng, CHAR_IDX.liuyun, CHAR_IDX.chixiao, 'hard', true);
      M.phase = 'fight';
      A.x = 900; A.y = 0; A.face = 1; A.skillCD = 0; A.skill2CD = 0;
      B.x = 965; B.y = 0; B.hp = B.maxHp; B.invul = 0;
      D.x = 985; D.y = 0; D.hp = D.maxHp; D.invul = 0;
      // 敌方正面飞行道具应被玄甲盾冲（Q）反弹
      projs.length = 0;
      projs.push({ owner: B.idx, team: 1, kind: 'wind', x: A.x + 56, y: -55, vx: -420, vy: 0, dmg: 12, life: 1.5, max: 1.5, r: 16 });
      startSkill(A, B, 1);
      for (let i = 0; i < 38; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
      const reflected = projs.some(p => p.owner === A.idx && p.vx > 0);
      if (!reflected) return fail('Xuan Wu Q shellbash did not reflect incoming frontal projectile');
      if (B.hp >= B.maxHp || D.hp >= D.maxHp) return fail('Xuan Wu Q shellbash failed multi-target hit in 2v2');
      // R 玄甲壁垒：震波应携带 guardDamage 且可命中周围多敌
      A.state = 'idle'; A.skill2CD = 0; A.x = 960; A.y = 0;
      B.x = 1040; B.y = 0; B.state = 'idle'; B.hp = B.maxHp; B.invul = 0; B.hitGuard = {};
      D.x = 890; D.y = 0; D.state = 'idle'; D.hp = D.maxHp; D.invul = 0; D.hitGuard = {};
      projs.length = 0;
      startSkill(A, B, 2);
      let quakeP = null;
      for (let i = 0; i < 36; i++) {
        updateFighter(A, B);
        if (!quakeP) quakeP = projs.find(p => p.kind === 'quake' && p.owner === A.idx);
        updateProjs();
        clock += STEP;
      }
      if (!quakeP || !(quakeP.guardDamage >= 20)) return fail('Xuan Wu R quake missing guardDamage >= 20');
      if (B.hp >= B.maxHp || D.hp >= D.maxHp) return fail('Xuan Wu R earthfort failed multi-target ring hit in 2v2');
      toMenu();

      // 2. 千机傀丸重平衡：自动球回气降低（0.55x）、高阶动能边际递减不秒杀、1v1 与 2v2 AI 实战稳定平衡
      startMatch('cpu', 'hard', [CHAR_IDX.qianji, CHAR_IDX.xuanwu]);
      M.phase = 'fight';
      A.x = 500; B.x = 760; A.y = 0; B.y = 0; A.skillCD = 0; A.meter = 0; B.hp = B.maxHp; B.invul = 0;
      startSkill(A, B, 1);
      for (let i = 0; i < 20; i++) { updateFighter(A, B); updateProjs(); clock += STEP; }
      const qBall = projs.find(p => p.kind === 'ironball' && p.owner === A.idx && !p.dead);
      if (!qBall) return fail('Qian Ji ironball did not spawn');
      qBall.yoyoPhase = 'loop'; qBall.yoyoHitAt = {}; qBall.dmg = 24;
      qBall.kineticSpd = 6200; qBall.vx = 6200; qBall.vy = 0; ironBallSyncKinetic(qBall, 6200);
      qBall.x = B.x; qBall.y = B.y - 58;
      const mBefore = A.meter;
      resolveYoyoBallHits(qBall, A, projBox(qBall));
      const ballQiGain = A.meter - mBefore;
      if (!(ballQiGain > 0 && ballQiGain < 9)) return fail('Qian Ji autonomous ironball Qi gain out of balanced range: ' + ballQiGain);
      // 1v1 实战模拟（玄武 vs 千机，3 秒高强度 AI 对局）：双方均造成伤害、无 NaN、无瞬间秒杀
      A.ctrl = new AICtrl('god'); B.ctrl = new AICtrl('god');
      A.hp = A.maxHp; B.hp = B.maxHp; A.x = 560; B.x = 940;
      for (let i = 0; i < 360; i++) {
        A.ctrl.think(A, B); B.ctrl.think(B, A);
        updateFighter(A, B); updateFighter(B, A);
        if (typeof resolveHits === 'function') resolveHits();
        updateProjs(); clock += STEP;
        if (!Number.isFinite(A.hp) || !Number.isFinite(B.hp)) return fail('NaN HP in Xuan Wu vs Qian Ji 1v1');
      }
      if (A.hp >= A.maxHp && B.hp >= B.maxHp) return fail('No combat damage in 1v1 Xuan Wu vs Qian Ji');
      toMenu();

      // 2v2 团战模拟（玄武 + 千机 vs 青锋 + 雷鸣）：3 秒内稳定交火无异常
      start2v2LocalCoop(CHAR_IDX.xuanwu, CHAR_IDX.qianji, CHAR_IDX.qingfeng, CHAR_IDX.leiming, 'god', true);
      M.phase = 'fight';
      A.ctrl = new AICtrl('god');
      const teamF = [A, B, C, D];
      const initSum = teamF.reduce((s, f) => s + f.hp, 0);
      for (let i = 0; i < 360; i++) {
        if (i % 15 === 0) teamAiTick();
        for (const f of teamF) {
          const opp = foeOf(f);
          if (opp) { if (f.ctrl && f.ctrl.think) f.ctrl.think(f, opp); updateFighter(f, opp); }
        }
        if (typeof resolveHits === 'function') resolveHits();
        updateProjs(); clock += STEP;
      }
      if (teamF.reduce((s, f) => s + f.hp, 0) >= initSum) return fail('No combat damage in 2v2 Xuan Wu + Qian Ji battle');
      toMenu();

      // 3. 新增五诀战术联动：拆招追击（/ -> = 免气半冷却）与破势回气（破防后 =/* 回气 +10 并减 - 冷却 1.5s）+ 回滚确定性
      startMatch('cpu', 'hard', [CHAR_IDX.xuanwu, CHAR_IDX.qingfeng]);
      M.phase = 'fight';
      A.x = 600; B.x = 670; A.y = 0; B.y = 0; A.meter = 0; A.sigCD = 0; A.riposteT = 0.15;
      applyHit(B, A, { dmg: 16, kb: [120, 0], stun: 0.2, hs: 0.05 }, [620, -50]);
      if (!(A.ripostePunishT > 1.0)) return fail('Successful riposte did not grant ripostePunishT window');
      A.meter = 0; A.sigCD = 0;
      const sigOk = executeHeroSigArt(A, B);
      const baseSigCD = FIVE_ARTS_SIG.xuanwu.cd * ((BAL.xuanwu && BAL.xuanwu.cd) || 1);
      if (!sigOk || A.ripostePunishT !== 0 || Math.abs(A.sigCD - baseSigCD * 0.5) > 0.15) {
        return fail('Riposte Follow-Up did not grant free cast and 50% sigCD refund: sigCD=' + A.sigCD);
      }
      // 破势回气：对手破防后，使用 = 或 * 回复 +10 气并减少卸力化劲冷却 1.5s
      A.state = 'idle'; A.sigCD = 0; A.meter = 20; A.qiYieldCD = 5.0; B.guardBreakBonusT = 1.2;
      executeHeroSigArt(A, B);
      if (B.guardBreakBonusT !== 0 || A.meter < 20 || A.qiYieldCD > 3.6) {
        return fail('Guard-Break Momentum failed: meter=' + A.meter + ', qiYieldCD=' + A.qiYieldCD);
      }
      const snap = capState();
      const h1 = hashState(snap);
      restState(snap);
      if (h1 !== hashState(capState())) return fail('ripostePunishT / guardBreakBonusT broke rollback determinism');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'AI Tactical Reasoning: 20/20 effective ranges, multi-factor situational postures, skill effectiveness, and low-latency 8v8 performance',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      for (const ch of CHARS) {
        const er = AI_HERO_EFFECTIVE_RANGE[ch.id];
        if (!er || !(er.kiteFloor < er.idealMin && er.idealMin < er.sweetspot && er.sweetspot < er.idealMax && er.idealMax < er.engageMax)) {
          return fail('Invalid AI_HERO_EFFECTIVE_RANGE for hero ' + ch.id);
        }
      }
      startMatch('cpu', 'god', [CHAR_IDX.lingshuang, CHAR_IDX.tieshan]);
      M.phase = 'fight';
      A.ctrl = new AICtrl('god');
      const brain = A.ctrl.brain;
      A.x = WALL + 110; B.x = WALL + 250; A.hp = Math.round(A.maxHp * 0.24); A.guard = 15; A.skillCD = 4; A.skill2CD = 4; B.meter = 100; B.hp = B.maxHp;
      brain.sit = null;
      const sRet = brain.evaluateSituation(A, B, Math.abs(B.x - A.x), 1);
      if (sRet.posture !== 'retreat' || sRet.threat < 0.6) return fail('Expected retreat posture under critical threat, got ' + sRet.posture);
      A.hp = A.maxHp; A.guard = A.maxGuard; A.skillCD = 0; A.skill2CD = 0; B.meter = 40; B.armorT = 0.5;
      A.x = 700; B.x = 850;
      brain.sit = null;
      const sDef = brain.evaluateSituation(A, B, 150, 1);
      if (sDef.posture !== 'defend') return fail('Expected defend posture vs close armored foe, got ' + sDef.posture);
      const wL1Armor = brain.evalSkillEffectiveness(A, B, 'l1', 150, sDef);
      const wCs2Armor = brain.evalSkillEffectiveness(A, B, 'cs2', 150, sDef);
      if (!(wCs2Armor > wL1Armor * 1.5)) return fail('Skill effectiveness did not prefer cs2 over l1 vs armor: l1=' + wL1Armor + ', cs2=' + wCs2Armor);
      B.armorT = 0; B.guard = 30;
      brain.sit = null;
      const sPress = brain.evaluateSituation(A, B, 168, 1);
      if (sPress.posture !== 'press') return fail('Expected press posture vs low-guard foe, got ' + sPress.posture);
      const wTip = brain.evalSkillEffectiveness(A, B, 'l1', 168, sPress);
      const wClose = brain.evalSkillEffectiveness(A, B, 'l1', 60, sPress);
      if (!(wTip > wClose * 1.8)) return fail('Ling Shuang tip sweetspot effectiveness failed: tip=' + wTip + ', close=' + wClose);
      A.setChar(CHAR_IDX.moyu); A.hp = A.maxHp; B.hp = B.maxHp; B.guard = B.maxGuard; B.breakCD = 0; A.x = 600; B.x = 900;
      brain.sit = null;
      const sKite = brain.evaluateSituation(A, B, 300, 1);
      if (sKite.posture !== 'kite') return fail('Expected kite posture for zoner Mo Yu, got ' + sKite.posture);
      toMenu();

      start2v2LocalCoop(CHAR_IDX.qingfeng, CHAR_IDX.qingluan, CHAR_IDX.tieshan, CHAR_IDX.chixiao, 'god', true);
      M.phase = 'fight';
      A.x = 700; A.hp = Math.round(A.maxHp * 0.25); A.state = 'hitstun'; A.lastHitByIdx = B.idx;
      C.x = 920; C.hp = C.maxHp; B.x = 760;
      C.ctrl.brain.sit = null;
      const sSup = C.ctrl.brain.evaluateSituation(C, B, Math.abs(B.x - C.x), -1);
      if (sSup.posture !== 'support') return fail('Expected support posture when ally is critical, got ' + sSup.posture);
      toMenu();

      startMelee(8, 0, 'god', 'normal');
      M.phase = 'fight';
      const t0 = Date.now();
      const all = allFighters();
      for (let step = 0; step < 240; step++) {
        if (step % 15 === 0) teamAiTick();
        for (let i = 0; i < all.length; i++) {
          const f = all[i];
          if (f.ctrl && f.ctrl.think) {
            const opp = foeOf(f);
            if (opp) f.ctrl.think(f, opp);
          }
        }
        clock += STEP;
      }
      const elapsed = Date.now() - t0;
      if (elapsed > 450) return fail('AI 8v8 performance regression: 240 ticks took ' + elapsed + 'ms');
      toMenu();
      return { pass: true };
    })()`
  },
  {
    name: 'Gameplay Depth Features: High-Ground Strike (+12% dmg, +6 guard drain), Last-Breath Martial Resolve (once/round), and rollback determinism',
    fn: `(() => {
      const fail = error => ({ pass: false, error });
      startMatch('cpu', 'hard', [CHAR_IDX.qingfeng, CHAR_IDX.xuanwu]);
      M.phase = 'fight';
      // 1. 居高临下（High-Ground Strike）：高位近战命中比同高度多 12% 伤害与 6 点架势削减
      A.x = 600; B.x = 660; A.y = 0; B.y = 0; B.hp = B.maxHp; B.guard = B.maxGuard; B.invul = 0; B.comboHits = 0;
      applyHit(A, B, { dmg: 40, kb: [100, 0], stun: 0.2, hs: 0.05 }, [640, -50]);
      const dmgFlat = B.maxHp - B.hp;
      const gFlat = B.maxGuard - B.guard;
      A.y = -80; B.y = 0; B.hp = B.maxHp; B.guard = B.maxGuard; B.invul = 0; B.hitGuard = {}; B.comboHits = 0; B.state = 'idle';
      applyHit(A, B, { dmg: 40, kb: [100, 0], stun: 0.2, hs: 0.05 }, [640, -50]);
      const dmgHigh = B.maxHp - B.hp;
      const gHigh = B.maxGuard - B.guard;
      if (!(dmgHigh > dmgFlat * 1.09 && gHigh >= gFlat + 5)) {
        return fail('High-Ground Strike bonus not applied: flat=' + dmgFlat + '/g' + gFlat + ', high=' + dmgHigh + '/g' + gHigh);
      }
      // 2. 绝境回光（Last-Breath Martial Resolve）：首次跌破 25% 血线触发一次，回架势 35%、减脱困冷却 1.5s、回气 +12
      A.y = 0; B.y = 0; B.resolveUsed = 0; B.guard = 10; B.breakCD = 4.0; B.qiYieldCD = 4.0; B.meter = 10;
      B.hp = Math.round(B.maxHp * 0.27); B.state = 'idle'; B.invul = 0; B.hitGuard = {}; B.comboHits = 0;
      applyHit(A, B, { dmg: 35, kb: [80, 0], stun: 0.2, hs: 0.05 }, [640, -50]);
      if (B.resolveUsed !== 1 || B.guard < 40 || B.breakCD > 2.6 || B.qiYieldCD > 2.6 || B.meter < 22) {
        return fail('Martial Resolve did not trigger properly: ' + JSON.stringify({ used: B.resolveUsed, g: B.guard, bcd: B.breakCD, ycd: B.qiYieldCD, m: B.meter }));
      }
      // 二次受击不得重复触发
      const bcdAfter = B.breakCD;
      B.state = 'idle'; B.invul = 0; B.hitGuard = {};
      applyHit(A, B, { dmg: 10, kb: [40, 0], stun: 0.1, hs: 0.04 }, [640, -50]);
      if (B.breakCD < bcdAfter - 0.1) return fail('Martial Resolve triggered more than once in the same round');
      // 3. 回滚快照确定性校验
      const snap = capState();
      const h1 = hashState(snap);
      restState(snap);
      if (h1 !== hashState(capState())) return fail('resolveUsed broke rollback determinism');
      toMenu();
      return { pass: true };
    })()`
  },
];
