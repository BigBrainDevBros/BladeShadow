/** @module src/game/04-modes/22-modes-07-raid.js — 22 Modes 07 Raid module. */

// --- Constants & State ---
let rougeSquadSize = 3;
let rougeStoryChapter = 0;
let rougePhaseMode = 'story';
let pendingRaidBoss = null;

// --- Internal Helpers ---
function rollRaidBoss(wave = 1, fixed = null) {   // fixed：指定三名侠客（全服肉鸽由服务器定，全线同一只）
  const pool = CHARS.map((_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  const heroes = Array.isArray(fixed) && fixed.length >= 3 ? fixed.slice(0, 3) : pool.slice(0, 3);
  const skills = [];
  const ults = [];
  for (const hIdx of heroes) {
    const c = CHARS[hIdx];
    if (c.skill && !skills.includes(c.skill)) skills.push(c.skill);
    if (c.skill2 && !skills.includes(c.skill2)) skills.push(c.skill2);
    if (c.ult && !ults.includes(c.ult)) ults.push(c.ult);
  }
  return {
    wave,
    heroes,
    heroNames: heroes.map(i => CHARS[i].name),
    skills,
    skillNames: skills.map(id => (SKILLS[id] && SKILLS[id].name) || id),
    ults
  };
}
function applyRaidBossToB() {
  if (!M.raidBoss || !Array.isArray(M.raidBoss.heroes) || M.raidBoss.heroes.length < 3) {
    M.raidBoss = rollRaidBoss(M.raidWave || 1);
  }
  const rb = M.raidBoss;
  const h1 = rb.heroes[0], h2 = rb.heroes[1], h3 = rb.heroes[2];
  B.setChar(h1);
  B.ch = {
    ...CHARS[h1],
    skill: rb.skills[0],
    skill2: rb.skills[1],
    ult: rb.ults[0]
  };
  B.bossHeroes = [...rb.heroes];
  B.bossSkills = [...rb.skills];
  B.bossUlts = [...rb.ults];
  B.bossSkillCursor = 0;
  B.bossRotTimer = 2.4;
  const waveMul = 1 + ((M.raidWave || 1) - 1) * 0.15;
  B.maxHp = Math.round(B.maxHp * 3.0 * waveMul);
  B.hp = B.lagHp = B.maxHp;
  B.bossDmgMul = 1.25;
  B.size = 1.18;
  B.maxGuard = 220;
  B.guard = 220;
  B.meter = 45;
  B.ink = INK_MAX;
  B.drunk = 65;
  B.look = {
    ...B.look,
    name: `${CHARS[h1].name}·${CHARS[h2].name}·${CHARS[h3].name} 融魂魔首`
  };
}
function updateRaidBoss(dt) {
  if (!isRaid() || B.hp <= 0 || !B.bossSkills || B.bossSkills.length < 6) return;
  B.ink = INK_MAX;
  B.drunk = Math.max(B.drunk || 0, 60);
  B.bossRotTimer = (B.bossRotTimer || 2.4) - dt;
  if (B.bossRotTimer <= 0 && B.state !== 'skill' && B.state !== 'special') {
    B.bossRotTimer = 2.6;
    B.bossSkillCursor = ((B.bossSkillCursor || 0) + 2) % 6;
  }
  raidBossSkills();
  updateRaidMechanics(dt);
}
function updateRaidMechanics(dt) {
  if (!isRaid() || M.phase !== 'fight') return;
  M.raidRevive = M.raidRevive || [0, 0, 0, 0];
  M.raidStagger = M.raidStagger || 0;
  M.raidStaggerBreak = M.raidStaggerBreak || 0;
  M.raidPillars = M.raidPillars || [];
  M.raidPillarT = M.raidPillarT === undefined ? 9 : M.raidPillarT - dt;
  if (M.raidStaggerBreak > 0) {
    M.raidStaggerBreak = Math.max(0, M.raidStaggerBreak - dt);
    if (B.hp > 0 && B.state !== 'launched' && B.state !== 'knockdown') {
      B.state = 'hitstun';
      B.stunT = Math.max(B.stunT || 0, 0.25);
    }
  }
  const allies = sideFighters(0);
  const alive = allies.filter(f => f.hp > 0 && !f.hidden);
  for (const f of allies) {
    if (f.hp > 0) { M.raidRevive[f.idx] = 0; continue; }
    const helper = alive.find(a => Math.abs(a.x - f.x) < 95 && Math.abs(a.y) < 90);
    if (helper) {
      M.raidRevive[f.idx] += dt;
      if (M.raidRevive[f.idx] >= 1.5) {
        M.raidRevive[f.idx] = 0;
        f.hp = f.lagHp = Math.round(f.maxHp * 0.45);
        f.y = 0; f.vy = 0; f.vx = 0; f.state = 'idle'; f.invul = 1.4;
        if (!RESIM) {
          ring(f.x, -50, 120, '143,240,255', 0.5);
          addP({ type: 'text', text: '救起同袍', x: f.x, y: -110, life: 0.9, max: 0.9, rgb: '143,240,255' });
          SFX.gong();
        }
      }
    } else {
      M.raidRevive[f.idx] = Math.max(0, M.raidRevive[f.idx] - dt * 0.5);
    }
  }
  if (M.raidPillarT <= 0 && alive.length && B.hp > 0) {
    M.raidPillarT = 11;
    for (let i = 0; i < Math.min(2, alive.length); i++) {
      const tg = alive[i];
      M.raidPillars.push({ x: clamp(tg.x, WALL + 80, STAGE_W - WALL - 80), t: 1.15, fired: false });
    }
  }
  for (let i = M.raidPillars.length - 1; i >= 0; i--) {
    const p = M.raidPillars[i];
    p.t -= dt;
    if (p.t <= 0 && !p.fired) {
      p.fired = true;
      if (!RESIM) {
        ring(p.x, -40, 110, '255,90,90', 0.4);
        shake = Math.max(shake, 10);
        SFX.thunder();
      }
      for (const f of alive) {
        if (f.invul <= 0 && Math.abs(f.x - p.x) < 58 && f.y > -220) {
          applyHit(B, f, { dmg: 28, kb: [160, -480], stun: 0.4, hs: 0.06, launch: true, dir: f.x >= p.x ? 1 : -1 }, [f.x, f.y - 50]);
        }
      }
    }
    if (p.t <= -0.35) M.raidPillars.splice(i, 1);
  }
}
function drawRaidMechanics() {
  if (!isRaid()) return;
  ctx.save();
  if (M.raidRevive) {
    for (const f of sideFighters(0)) {
      if (f.hp > 0) continue;
      const prog = clamp((M.raidRevive[f.idx] || 0) / 1.5, 0, 1);
      ctx.strokeStyle = 'rgba(143,240,255,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, -45, 34, 0, Math.PI * 2); ctx.stroke();
      if (prog > 0) {
        ctx.strokeStyle = '#e9c46a';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(f.x, -45, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke();
      }
      ctx.font = `700 12px ${BODY_FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8ff0ff';
      ctx.fillText(cvT('靠近救起'), f.x, -88);
    }
  }
  if (B.hp > 0) {
    const bw = 90, bx = B.x - bw / 2, by = B.y - 148;
    const pct = M.raidStaggerBreak > 0 ? M.raidStaggerBreak / 2.5 : clamp((M.raidStagger || 0) / 100, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(bx, by, bw, 6);
    ctx.fillStyle = M.raidStaggerBreak > 0 ? '#ff6446' : '#e9c46a';
    ctx.fillRect(bx, by, bw * pct, 6);
  }
  for (const p of (M.raidPillars || [])) {
    if (p.t > 0) {
      const a = 0.35 + 0.35 * Math.sin(clock * 24);
      ctx.fillStyle = `rgba(255,70,70,${a})`;
      ctx.fillRect(p.x - 45, -10, 90, 10);
      ctx.strokeStyle = 'rgba(255,110,90,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, -420); ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(30,15,25,0.85)';
      ctx.fillRect(p.x - 45, -520, 90, 520);
      ctx.strokeStyle = 'rgba(255,90,70,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeRect(p.x - 45, -520, 90, 520);
    }
  }
  ctx.restore();
}
function raidBossSkills() {
  if (!B.bossSkills || B.bossSkills.length < 6 || !B.ch) return;
  const c = B.bossSkillCursor || 0;
  B.ch.skill = B.bossSkills[c];
  B.ch.skill2 = B.bossSkills[(c + 1) % 6];
  if (B.bossUlts && B.bossUlts.length) B.ch.ult = B.bossUlts[(c >> 1) % B.bossUlts.length];
}
function startRaidMatch(squadPicks, squadSize = 3, opts = null) {
  if (p2pActive()) netDropWaiting();
  initAudio(); refocusGame(); paused = false; human[0].rec = null; REC.on = false;
  const sq = squadSize === 2 ? 2 : 3;
  const picks = Array.isArray(squadPicks) && squadPicks.length >= sq ? squadPicks.slice(0, sq) : [0, 2, 3].slice(0, sq);
  const chIdx = (opts && opts.chapterIdx !== undefined) ? opts.chapterIdx : (CHAPTERS.findIndex(c => c.hero === CHARS[picks[0]].id));
  const validCh = chIdx >= 0 ? chIdx : (rougeStoryChapter || 0);
  const chObj = CHAPTERS[validCh] || CHAPTERS[0];
  const story = HERO_FOREST_STORIES[chObj.hero] || HERO_FOREST_STORIES[CHARS[picks[0]].id] || HERO_FOREST_STORIES.qingfeng;
  beginLocalMode('raid');
  M.raidSquadSize = sq;
  M.raidWave = 1;
  M.raidInkEarned = 0;
  M.raidLastReward = 600;
  M.raidConsoled = false;
  M.raidStoryHero = story.hero;
  M.raidStoryChapter = validCh;
  M.raidStory = story;
  M.raidBoss = pendingRaidBoss || rollRaidBoss(1);
  pendingRaidBoss = null;
  const initPerks = scDraw(CHARS[picks[0]].id, [], 2).map(s => s.id);
  M.towerPerks = initPerks;
  M.foeScrolls = ['bx_armor', 'bx_haste'];
  M.scRun = {};
  M.watchAi = false;
  M.level = 'god';
  M.bans = [];
  M.wins = [0, 0];
  M.round = 1;
  M.carry = null;
  M.stage = null;
  A.setChar(picks[0]);
  C.setChar(picks[1] !== undefined ? picks[1] : ((picks[0] + 1) % CHARS.length));
  if (sq >= 3) D.setChar(picks[2] !== undefined ? picks[2] : ((picks[0] + 2) % CHARS.length));
  A.ctrl = human[0];
  C.ctrl = new AICtrl('god');
  D.ctrl = new AICtrl('god');
  B.ctrl = new AICtrl('god');
  A.meter = C.meter = D.meter = 45;
  human[0].clear(); human[1].clear(); human[2].clear(); human[3].clear();
  showScreen(null);
  if (opts && opts.storyWaves) {
    const S = STAGE = stageInfo(validCh, 0);
    startRound();
    const initLine = (story.waveDialogues && story.waveDialogues[0]) || story.synopsis;
    Object.assign(FOREST, {
      on: true, mons: [], shots: [], spawnT: 0.9, kills: {}, total: 0, t: 0, hurtT: 9, wave: 0, toSpawn: [], breakT: 1.2,
      over: false, overT: 0, shown: false, prot: S.K.prot, result: null,
      storyTitle: `${story.title} · ${S.stgName}`,
      storyLine: initLine,
      raidStory: true
    });
    B.forestProxy = true; B.hidden = true; B.x = STAGE_W / 2 + 360; B.invul = 99;
    M.phase = 'fight';
    say(`${story.title} · 同袍斩妖开启`, 1.5, 'big', initLine);
    return;
  }
  FOREST.on = false; B.forestProxy = false; B.hidden = false;
  rpRunBegin('raid');
  recBegin('loc');
  startRound();
  const perkNames = initPerks.map(id => SC_BY[id] ? `「${SC_BY[id].n}」` : '').filter(Boolean).join('、');
  say(`${story.title} · 决战【${M.raidBoss.heroNames.join('·')}】`, 1.5, 'big', story.bossIntro || (perkNames ? `全队共享秘卷：${perkNames}` : '全员收益共享'));
}
function netRaidSetup() {
  const rnd = Math.random; Math.random = grnd;
  try { M.raidBoss = rollRaidBoss(1); M.towerPerks = scDraw(A.ch.id, [], 2).map(s => s.id); } finally { Math.random = rnd; }
  Object.assign(M, { raidSquadSize: 3, raidWave: 1, raidInkEarned: 0, raidLastReward: 600, raidConsoled: false, raidPaid: false,
    foeScrolls: ['bx_armor', 'bx_haste'], scRun: {}, level: 'god', bans: [], stage: null });
  FOREST.on = false; B.forestProxy = false; B.hidden = false;
}
function nextRaidWave() {
  paused = false;
  M.phase = 'intro';
  M.raidWave = (M.raidWave || 1) + 1;
  M.raidConsoled = false;
  M.wins = [0, 0];
  M.round = 1;
  M.raidBoss = rollRaidBoss(M.raidWave);
  showScreen(null);
  B.ctrl = new AICtrl('god');
  recBegin('loc');
  startRound();
  const lastPerkId = (M.towerPerks || [])[M.towerPerks.length - 1];
  const pName = lastPerkId && SC_BY[lastPerkId] ? `全员共享「${SC_BY[lastPerkId].n}」` : '全队秘卷共鸣';
  say(`同袍肉鸽 · 第 ${M.raidWave} 劫【${M.raidBoss.heroNames.join('·')}】`, 1.5, 'big', pName);
}
function renderRougeModal() {
  if (!pendingRaidBoss) pendingRaidBoss = rollRaidBoss(1);
  for (const b of document.querySelectorAll('#rougePhaseSeg button')) {
    b.classList.toggle('sel', b.dataset.ph === rougePhaseMode);
  }
  const tabsEl = $id('rougeStoryTabs');
  if (tabsEl && typeof CHAPTERS !== 'undefined') {
    tabsEl.innerHTML = CHAPTERS.map((ch, idx) => {
      const st = HERO_FOREST_STORIES[ch.hero];
      return `<button type="button" data-ch="${idx}" class="${idx === rougeStoryChapter ? 'sel' : ''}">${st ? st.heroName : ch.name}</button>`;
    }).join('');
  }
  const sBox = $id('rougeStoryBox');
  if (sBox && typeof CHAPTERS !== 'undefined') {
    const ch = CHAPTERS[rougeStoryChapter] || CHAPTERS[0];
    const st = HERO_FOREST_STORIES[ch.hero] || HERO_FOREST_STORIES.qingfeng;
    sBox.innerHTML = `
      <b>📖 ${st.title}（${st.place} · 五幕斩妖列传）</b>
      <div>${st.synopsis}</div>
      <div style="margin-top:4px;color:#7fe0b0;font-size:12px">章节流程：${st.stageNames.slice(0, 4).join(' → ')}（同袍斩小怪+每波共享秘卷） → <b>终幕【${st.stageNames[4]}】迎战六技魔首</b></div>
    `;
  }
  const box = $id('rougeBossPreview');
  if (box) {
    const rb = pendingRaidBoss;
    const chips = rb.skills.map((skId, idx) => {
      const sk = SKILLS[skId];
      const hName = rb.heroNames[(idx / 2) | 0] || '';
      return `<div class="mr-skill-chip"><b>${hName}</b>${sk ? sk.name : skId}</div>`;
    }).join('');
    box.innerHTML = `
      <div class="mr-boss-head">
        <span class="mr-boss-title">👹 终幕六技融魂魔首：${rb.heroNames.join(' · ')}</span>
        <div class="mr-boss-tags">
          <span class="mr-boss-tag">300% 气血 (3x HP)</span>
          <span class="mr-boss-tag">125% 伤害</span>
          <span class="mr-boss-tag gold">讨伐大捷全员共享：+600 墨锭</span>
        </div>
      </div>
      <div class="mr-skills-grid">${chips}</div>
    `;
  }
}
function openRougeModal(chIdx) {
  if (typeof chIdx === 'number' && chIdx >= 0 && chIdx < CHAPTERS.length) rougeStoryChapter = chIdx;
  if (!pendingRaidBoss) pendingRaidBoss = rollRaidBoss(1);
  if (typeof openUiModal === 'function') openUiModal('modalRouge');
  else { const m = $id('modalRouge'); if (m) m.classList.remove('hidden'); }
  renderRougeModal();
}
function closeRougeModal() {
  if (typeof closeUiModal === 'function') closeUiModal('modalRouge');
  else { const m = $id('modalRouge'); if (m) m.classList.add('hidden'); }
}

// --- Module Execution ---
if ($id('modalRougeClose')) {
  $id('modalRougeClose').addEventListener('click', closeRougeModal);
}
if ($id('rougeStoryTabs')) {
  $id('rougeStoryTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-ch]'); if (!b) return;
    rougeStoryChapter = +b.dataset.ch || 0;
    SFX.slice(); renderRougeModal();
  });
}
if ($id('rougePhaseSeg')) {
  $id('rougePhaseSeg').addEventListener('click', e => {
    const b = e.target.closest('button[data-ph]'); if (!b) return;
    rougePhaseMode = b.dataset.ph === 'boss' ? 'boss' : 'story';
    SFX.slice(); renderRougeModal();
  });
}
if ($id('btnRougeReroll')) {
  $id('btnRougeReroll').addEventListener('click', () => {
    pendingRaidBoss = rollRaidBoss(1);
    SFX.slice(); renderRougeModal();
  });
}
if ($id('btnRougeGoLocal')) {
  $id('btnRougeGoLocal').addEventListener('click', () => {
    closeRougeModal();
    bpStart('raid', { squadSize: rougeSquadSize, chapterIdx: rougeStoryChapter, storyWaves: rougePhaseMode === 'story' });
  });
}
if ($id('btnRougeGoMatch')) {
  $id('btnRougeGoMatch').addEventListener('click', () => {
    closeRougeModal();
    worldEnter(0);
    toast('已踏入全服肉鸽江湖分线，按 [T] 键可随时瞬移至同道身旁！');
  });
}
if ($id('btnRougeGoOnline')) {
  $id('btnRougeGoOnline').addEventListener('click', () => {
    closeRougeModal();
    if (!$id('netp').classList.contains('on')) openScreen('netp');
    setRoomModeUI('raid');
    const hb = $id('hostBtn');
    if (hb) hb.click();
    toast('已建好同袍肉鸽共斗房间，把房间号发给好友即可并肩讨伐魔首！');
  });
}

// --- Internal Helpers ---
function go() {
  initAudio(); paused = false;
  if (mapVote) bpStart('maps', { level: pickLevel, isWatch: false });
  else bpStart('cpu');
}

// --- Module Execution ---
document.getElementById('goBtn').addEventListener('click', go);
