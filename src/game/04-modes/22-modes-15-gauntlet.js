/** @module src/game/04-modes/22-modes-15-gauntlet.js — 22 Modes 15 Gauntlet module. */

// --- Internal Helpers ---
const gauntletOn = () => M.mode === 'gauntlet';

// --- Constants & State ---
const GAUNTLET_BEST_KEY = 'renying-gauntlet-best';
const GAUNTLET_BLESSINGS = [
  { id: 'vital', name: '回春内息' },
  { id: 'qi', name: '凝气聚锋' },
  { id: 'iron', name: '金刚护体' },
  { id: 'fury', name: '破军战意' }
];

// --- Internal Helpers ---
function gauntletBest() { try { return +localStorage.getItem(GAUNTLET_BEST_KEY) || 0; } catch (e) { return 0; } }

function gauntletRoundInit() {
  M.gauntlet = {
    wave: 1,
    kills: 0,
    score: 0,
    nextT: 0,
    perfectWaves: 0,
    waveStartHp: A ? A.maxHp : 1000,
    hpBonusPct: 0,
    scoreBonusPct: 0,
    lastBlessing: ''
  };
  M.timer = 999;
}

function gauntletNextWave() {
  const G = M.gauntlet;
  if (!G) return;
  const blessing = GAUNTLET_BLESSINGS[(G.wave - 1) % GAUNTLET_BLESSINGS.length];
  G.lastBlessing = blessing.id;
  G.wave++;
  const isBossWave = G.wave % 3 === 0;
  const nextHero = Math.floor(grnd() * CHARS.length);
  B.setChar(nextHero);
  const scale = (1 + (G.wave - 1) * 0.12) * (isBossWave ? 1.15 : 1);
  B.reset(clamp(A.x + (A.x > STAGE_W / 2 ? -420 : 420), WALL + 80, STAGE_W - WALL - 80));
  B.maxHp = Math.round(B.maxHp * scale);
  B.hp = B.lagHp = B.maxHp;
  B.ctrl = new AICtrl(G.wave >= 6 ? 'god' : (isBossWave || G.wave >= 4) ? 'hard' : 'normal');

  if (blessing.id === 'iron' && G.hpBonusPct < 40) {
    G.hpBonusPct = Math.min(40, G.hpBonusPct + 8);
    const inc = Math.round(A.maxHp * 0.08);
    A.maxHp += inc;
    A.hp = Math.min(A.maxHp, A.hp + inc);
  }
  if (blessing.id === 'fury') G.scoreBonusPct = Math.min(50, G.scoreBonusPct + 10);
  const healRatio = blessing.id === 'vital' ? 0.45 : 0.35;
  const meterGain = blessing.id === 'qi' ? 50 : 30;
  A.hp = Math.min(A.maxHp, A.hp + Math.round(A.maxHp * healRatio));
  A.meter = Math.min(100, (A.meter || 0) + meterGain);
  G.waveStartHp = A.hp;

  if (!RESIM) {
    const title = isBossWave ? `宗师强敌 · 第 ${G.wave} 波` : `无尽试炼 · 第 ${G.wave} 波`;
    say(title, 1.25, 'big', `${B.look.name} · ${cvT(blessing.name)}`);
    SFX.gong();
  }
}

function gauntletMatch() {
  const G = M.gauntlet;
  if (!G) return;
  if (A.hp <= 0) {
    if (!RESIM && !M.watchAi) recordModeBest('gauntlet', A.ch.id, G.wave);
    if (G.wave > gauntletBest()) try { localStorage.setItem(GAUNTLET_BEST_KEY, String(G.wave)); } catch (e) {}
    M.phase = 'ko'; M.t = 0; M.koWinner = 1;
    sayNet(`止步第 ${G.wave} 波 · 击破 ${G.kills} 敌`, 1.6, 'big', 'gong');
    return;
  }
  if (B.hp <= 0) {
    if (G.nextT <= 0) {
      G.kills++;
      const isBossWave = G.wave % 3 === 0;
      const isPerfect = A.hp >= (G.waveStartHp || A.maxHp);
      const basePts = (isBossWave ? 200 : 100) * G.wave;
      const bonusPts = isPerfect ? 150 * G.wave : 0;
      const gained = Math.round((basePts + bonusPts) * (1 + (G.scoreBonusPct || 0) / 100));
      G.score += gained;
      if (isPerfect) {
        G.perfectWaves++;
        A.meter = Math.min(100, (A.meter || 0) + 15);
      }
      G.nextT = 1.4;
      if (!RESIM) {
        addP({ type: 'text', text: isPerfect ? `无伤破波 +${gained}` : `破敌！+${gained}`, x: B.x, y: B.y - 110, life: 0.95, max: 0.95, rgb: isPerfect ? '255,235,140' : '255,220,115' });
      }
    } else {
      G.nextT -= STEP;
      if (G.nextT <= 0) gauntletNextWave();
    }
  }
}

function startGauntlet(heroIdx = 0, level = 'normal', mutator = 'normal') {
  debugHitbox = false;
  refocusGame();
  netDropWaiting();
  beginLocalMode('gauntlet');
  M.teamSize = 0;
  M.level = level || 'normal';
  M.teamMutator = mutator === 'mayhem' ? 'mayhem' : 'normal';
  M.wins = [0, 0]; M.round = 1; M.watchAi = false;
  A.setChar(heroIdx | 0);
  B.setChar((heroIdx + 1) % CHARS.length);
  A.ctrl = human[0];
  B.ctrl = new AICtrl(M.level);
  human[0].clear();
  paused = false;
  showScreen(null);
  startRound();
  say('无尽试炼 · 第 1 波', 1.3);
}
