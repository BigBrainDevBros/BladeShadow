/** @module src/game/04-modes/07-ai/00-core.js — 00 Core module. */

// --- Constants & State ---
const ADAPT = { s: 1, use: {}, win: {} };

// --- Internal Helpers ---
function adaptKey() { return 'renying-adapt' + (ACC && ACC.name ? '-' + ACC.name : ''); }
function adaptLoad() { try { Object.assign(ADAPT, { s: 1, use: {}, win: {} }, JSON.parse(localStorage.getItem(adaptKey()) || '{}')); } catch (e) {} adaptLevel(); }
function adaptSave() { try { localStorage.setItem(adaptKey(), JSON.stringify(ADAPT)); } catch (e) {} }
function adaptLevel() {
  const k = clamp(ADAPT.s, 0.55, 1.45);
  LEVELS.adaptive = aiBlendLevel(k);
  const el = document.getElementById('adaptLine');
  if (el) { const fav = adaptFav(); el.textContent = `宿敌：如今强度 ${Math.round(k * 100)}%${fav.best >= 0 ? `，必禁你的${CHARS[fav.best].name}` : ''}${fav.most >= 0 ? `，惯用你的${CHARS[fav.most].name}` : ''}`; }
}
function adaptFav() {   // 你最常用的角色、胜率最高的角色（至少打过 3 场）
  let most = -1, best = -1, mu = 0, bw = -1;
  CHARS.forEach((c, i) => {
    const u = ADAPT.use[c.id] || 0, w = ADAPT.win[c.id] || 0;
    if (u > mu) { mu = u; most = i; }
    if (u >= 3 && w / u > bw) { bw = w / u; best = i; }
  });
  return { most, best: best >= 0 ? best : most };
}
function adaptRecord(won) {   // 每场打完：记录你用的角色和输赢；宿敌按输赢调强弱
  const me = [A, B][localIdx()];
  ADAPT.use[me.ch.id] = (ADAPT.use[me.ch.id] || 0) + 1;
  if (won) ADAPT.win[me.ch.id] = (ADAPT.win[me.ch.id] || 0) + 1;
  if (M.level === 'adaptive') ADAPT.s = clamp(ADAPT.s + (won ? 0.07 : -0.07), 0.55, 1.45);
  adaptSave(); adaptLevel();
}

// --- Constants & State ---
const ADV = {
  qingfeng: '疾风斩直击穿身得手后，立时重置剑气冷却，可瞬间接出弧月剑气连招。',
  tieshan: '震地直击得手后，瞬时回涌 30 点架势耐力，并削减铁壁冲 2.5 秒冷却。',
  feiying: '影遁之后 1.5 秒内再按 Q——影归，瞬息退回遁走前的位置。',
  liuyun: '风刃一次扇出两道；开扇冲过去撒下的爆米花半秒后会炸。',
  leiming: '雷闪贴地冲拳命中对手，立时重置金刚雷铠冷却，可瞬间转守为攻。',
  lingshuang: '回马枪得手后，枪旋余下的冷却减半。',
  moyu: '墨阵尚在场时再按 Q——引爆，阵中之敌受 25 伤害，被墨浪掀飞。',
  yuehua: '月镜格开一击后，月轮立时冷却完毕，可顺势再放一轮。',
  yanling: '自空中起手的俯冲一旦命中，此技立时冷却完毕，落地前可再冲一次（每次落地前只刷新一次）。',
  yuxiao: '回音壁可将暗器、剑气、风刃原路弹回，每弹回一次额外积攒一枚音律。',
  zuixian: '酒过半壶可触发两成近战闪避，并可掷坛施展与民同乐回春80血且压制对手。',
  gouchen: '飞锤拽敌至身前附加 1.2 秒 25% 震魄易伤，立时衔接旋锤连砸。',
  lingque: '锦梭穿云标记敌身后，幽影掠步可循印瞬身突袭并刷新连段。',
  liying: '先留影再出手：只按 R 渡到离对手最近的雾身，按住 ← / → 再按 R 去那一边，按住 ↓ 去最早的那个。',
  cixian: 'Q 换极性会清零 R：正极 R 把人弹开，换成负极马上再 R 把人吸回来；负极普攻连到 15 下会消磁，停手 1 秒或换一下极性就好。',
  qianji: '金丝回环持续往返，普攻与蓄力可以改向加速；R 穿丝急袭选择球与对手同线时释放，也可受击解控；E 机轮三穿在对手受击、闪避冷却或残血时发动。',
};

// --- Internal Helpers ---
function trySecondQ(f, foe) {
  if (f.skillCD <= 0 || M.phase !== 'fight' || !['idle', 'walk', 'air'].includes(f.state)) return false;
  const c = f.ctrl;
  if (f.ch.id === 'moyu') {
    const p = projs.find(q => q.kind === 'trap' && q.owner === f.idx && !q.dead);
    if (!p || !c.consume('skill')) return false;
    p.dead = true; ring(p.x, -20, 95, '30,30,40', 0.3); SFX.thud();
    for (let i = 0; i < 14; i++) addP({ type: 'ink', x: p.x + rand(-40, 40), y: -6, vx: rand(-200, 200), vy: rand(-420, -120), g: 1200, life: 0.6, max: 0.6, r: rand(2, 4), rgb: '15,15,22' });
    if (foe.invul <= 0 && foe.hp > 0 && Math.abs(foe.x - p.x) < 95 && foe.y > -130)
      applyHit(f, foe, { dmg: 25, kb: [120, -460], stun: 0.45, hs: 0.08, launch: true, noScale: true, dir: foe.x >= p.x ? 1 : -1 }, [foe.x, foe.y - 40]);
    return false;
  }
  if (f.ch.id === 'feiying' && f.bbT > 0 && c.consume('skill')) {
    smoke(f.x, f.y - 50, 10); f.x = f.bbX; f.bbT = 0; f.trail.length = 0; f.scarf = []; smoke(f.x, f.y - 50, 8); SFX.poof();
  }
  return false;
}

// --- Constants & State ---
let dummyCfg = { act: 'stand', rep: true, gap: 1, fixed: false, escape: false, infGuard: true, autoHeal: true };
const DUMMY_BY = Object.fromEntries(DUMMY_ACTS.map(a => [a.id, a]));
const DUMMY_RANDOM = DUMMY_ACTS.filter(a => a.k === 'do' && a.id !== 'random').map(a => a.id);

// --- Internal Helpers ---
const dummyActName = c => { const a = DUMMY_BY[c.act] || DUMMY_BY.stand; return a.k === 'do' && !c.rep ? `${a.n}（只做一次）` : a.n; };
function dummyNorm(o) {
  const c = { ...dummyCfg, ...(o && typeof o === 'object' ? o : {}) };
  if (typeof o === 'string') { if (o === 'fixed') c.fixed = true; else if (o === 'escape') c.escape = true; c.act = o === 'block' ? 'block' : 'stand'; }
  if (o && typeof o === 'object' && !o.act) c.act = o.counter ? 'counter' : o.block ? 'block' : 'stand';
  if (!DUMMY_BY[c.act]) c.act = 'stand';
  c.rep = c.rep !== false; c.gap = DUMMY_GAPS.includes(+c.gap) ? +c.gap : 1;
  delete c.block; delete c.counter;
  return c;
}

// --- Constants & State ---
const dj = {
  near: r => (c, me, foe, J) => {   // 走到对手身边（钉在原地就原地出手）
    const dx = foe.x - me.x;
    if (c.cfg.fixed || Math.abs(dx) <= r || J.t > 1.6) return true;
    c.held[dx > 0 ? 'right' : 'left'] = true; return false;
  },
  press: (a, prep) => (c, me, foe) => { if (prep) prep(me, foe); c.press(a); return true; },
  wait: d => (c, me, foe, J) => J.t >= d,
  idle: (c, me, foe, J) => J.t > 0.08 && (me.onGround() && ['idle', 'walk', 'block'].includes(me.state)) || J.t > 3,
  shoot: (c, me, foe) => {
    const proj = slot => { const id = slot === 2 ? me.ch.skill2 : me.ch.skill; return typeof AI_KIT !== 'undefined' && AI_KIT[id] && AI_KIT[id].role === 'proj'; };
    const slot = proj(1) ? 1 : proj(2) ? 2 : 0;
    if (slot === 1) { me.skillCD = 0; c.press('skill'); }
    else if (slot === 2) { me.skill2CD = 0; c.press('skill2'); }
    else { const dir = foe.x >= me.x ? 1 : -1; spawnProj(me, { kind: 'wind', x: me.x + dir * 40, y: me.y - 62, vx: dir * 620, w: 56, h: 52, life: 2.4, dmg: 4, kb: [160, 0], stun: 0.3, hs: 0.04 }); }
    return true;
  },
};
const DUMMY_JOBS = {
  light: [dj.near(110), dj.press('light'), dj.idle],
  ranged: [dj.shoot, dj.idle],
  jump: [dj.press('jump'), dj.idle],
  djump: [dj.press('jump'), dj.wait(0.24), dj.press('jump'), dj.idle],
  dash: [dj.press('dash', me => { me.breakCD = 0; }), dj.idle],
  skill: [dj.press('skill', me => { me.skillCD = 0; }), dj.idle],
  skill2: [dj.press('skill2', me => { me.skill2CD = 0; }), dj.idle],
  ult: [dj.press('special', me => { me.meter = 100; }), dj.idle],
  combo: [dj.near(100), dj.press('light'), dj.wait(0.14), dj.press('light'), dj.wait(0.14), dj.press('light'), dj.wait(0.14), dj.press('light'), dj.wait(0.14), dj.press('light'),
    dj.wait(0.2), dj.press('skill', me => { me.skillCD = 0; }), dj.idle],
};

// --- Internal Helpers ---
class DummyCtrl extends Ctrl {
  constructor(modeOrCfg) {
    super();
    this.cfg = dummyNorm(modeOrCfg);
    this.mode = typeof modeOrCfg === 'string' ? modeOrCfg : 'custom';
    this.restart();
  }
  restart() { this.job = null; this.step = 0; this.J = { t: 0 }; this.wait = 0.6; this.done = false; this.prev = ''; this.soon = false; this.walkT = 0; this.walkDir = 1; }
  setCfg(o) { this.cfg = dummyNorm(o); this.restart(); }
  think(me, foe) {
    const c = this.cfg, a = DUMMY_BY[c.act] || DUMMY_BY.stand, h = this.held;
    h.left = h.right = false; h.down = c.act === 'block';
    if (c.escape && me.breakCD <= 0 && (me.state === 'launched' || (me.state === 'hitstun' && me.comboHits >= 4)) && me.t > 0.08) this.press('dash');
    if (c.act === 'walk') {   // 来回走：每 1.2 秒掉头，走到场边也掉头
      this.walkT += STEP;
      if (this.walkT > 1.2 || (this.walkDir < 0 && me.x < WALL + 120) || (this.walkDir > 0 && me.x > STAGE_W - WALL - 120)) { this.walkT = 0; this.walkDir = -this.walkDir; }
      h[this.walkDir > 0 ? 'right' : 'left'] = true;
    }
    if (a.k === 'react') this.react(me, foe, c);
    else if (a.k === 'do') this.doJob(me, foe, c);
    this.prev = me.state;
  }
  react(me, foe, c) {
    if (this.done) return;
    let did = false;
    if (c.act === 'parry') {   // 对手的招快打到了（出招点前 0.06 秒到招式结束）才按住格挡，招一过就松开：每一下都是精准招架
      const m = foe.state === 'attack' && foe.move;
      const soon = m && Math.abs(foe.x - me.x) < 260 && foe.t >= m.su - 0.06 && foe.t < m.su + m.ac;
      this.held.down = !!soon;
      did = this.soon && !soon; this.soon = !!soon;
    } else if (c.act === 'counter') {   // 挨打、被格挡的硬直一结束就还手
      if ((this.prev === 'hitstun' || this.prev === 'blockstun') && me.state !== this.prev && me.hp > 0) { this.press('light'); did = true; }
    } else if (c.act === 'wakeup') {   // 起身那一下出刀（一直按着，起来的第一刻就出）
      if (me.state === 'getup') this.press('light');
      if (this.prev === 'getup' && me.state !== 'getup') did = true;
    }
    if (did && !c.rep) this.done = true;
  }
  doJob(me, foe, c) {
    if (!this.job) {
      if (this.done) return;
      const free = me.onGround() && ['idle', 'walk', 'block'].includes(me.state);
      if (free) this.wait -= STEP;
      if (this.wait > 0 || !free) return;
      const id = c.act === 'random' ? DUMMY_RANDOM[Math.floor(grnd() * DUMMY_RANDOM.length)] : c.act;
      this.job = DUMMY_JOBS[id]; this.jobId = id; this.step = 0; this.J = { t: 0 };
    }
    const J = this.J;
    while (this.job && this.step < this.job.length) {
      if (!this.job[this.step](this, me, foe, J)) { J.t += STEP; return; }
      this.step++; J.t = 0;
    }
    this.job = null; this.wait = c.gap;
    if (!c.rep) this.done = true;
  }
}

// --- Constants & State ---
const TRAIN = { total: 0, hits: [], best: 0, bestDmg: 0, lastHitDmg: 0, maxHitDmg: 0, hitCount: 0, parries: 0, breaks: 0, events: [], lastBadgeT: -99, lastBadgeMsg: '', lastPetT: -99, lastStanceT: -99, labOpen: true, labTab: 'status', inspectHz: 120, inspectAcc: 0, inspectPaused: false };

const HERO_AI_REGISTRY = {};

// --- Internal Helpers ---
function registerHeroAI(heroId, mode = '*', variant = '*', spec = {}) {
  HERO_AI_REGISTRY[`${heroId}:${mode}:${variant}`] = spec;
}
function resolveHeroAI(heroId, mode = '*', variant = '*') {
  return HERO_AI_REGISTRY[`${heroId}:${mode}:${variant}`]
    || HERO_AI_REGISTRY[`${heroId}:${mode}:*`]
    || HERO_AI_REGISTRY[`${heroId}:*:${variant}`]
    || HERO_AI_REGISTRY[`${heroId}:*:*`]
    || null;
}
function aiVariantNow() {
  if (typeof is2v2 === 'function' && is2v2()) return '2v2';
  if ((typeof chaosOn === 'function' && chaosOn()) || (typeof M !== 'undefined' && M.cujuChaos)) return 'chaos';
  if (typeof mayhemOn === 'function' && mayhemOn()) return 'mayhem';
  return '1v1';
}

class AICtrl extends Ctrl {
  constructor(level) { super(); this.level = level; this.brain = new AIBrain(this, level); this.L = this.brain.L; }
  updateTactic() { this.brain.newRound(); }
  think(me, foe) {
    const run = () => {
      const ov = me && me.ch ? resolveHeroAI(me.ch.id, typeof M !== 'undefined' ? M.mode : '*', aiVariantNow()) : null;
      if (ov && typeof ov.onThink === 'function' && ov.onThink(this, me, foe)) return;
      this.brain.think(me, foe);
    };
    if (!netSim()) return run();
    const r0 = Math.random; Math.random = grnd;
    try { run(); } finally { Math.random = r0; }
  }
}

