#!/usr/bin/env node
/** @module tools/ai/ai-arena.mjs — Ai Arena: exports makeEnv, ARENA_MODES, Pool (+5 more). */

import { readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { aiSource, gameJs, heroData } from './ai-code.mjs';

// --- Constants & State ---
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// --- Public API & Implementation ---
export async function makeEnv(tuneFile) {
  const vm = await import('node:vm');
  const noop = () => {};
  let rng = Math.random;
  const SMath = Object.create(Math); SMath.random = () => rng();
  const grad = { addColorStop: noop };
  const ctx2d = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 10 }) : (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern') ? () => grad : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : noop, set: () => true });
  const el = () => ({
    getContext: () => ctx2d, getBoundingClientRect: () => ({ width: 1440, height: 900, left: 0, top: 0, right: 1440, bottom: 900 }),
    addEventListener: noop, removeEventListener: noop, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    style: { setProperty: noop }, appendChild: noop, remove: noop, querySelector: () => null, querySelectorAll: () => [],
    setAttribute: noop, getAttribute: () => null, focus: noop, blur: noop, dataset: {}, children: [], innerHTML: '', textContent: '', value: ''
  });
  const sb = {
    window: { innerWidth: 1440, innerHeight: 900, addEventListener: noop, removeEventListener: noop, matchMedia: () => ({ matches: false }) },
    document: { getElementById: el, querySelectorAll: () => [], querySelector: el, createElement: el, addEventListener: noop, removeEventListener: noop, body: el(), documentElement: el() },
    location: { protocol: 'http:', hostname: '127.0.0.1', search: '', hash: '' },
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    performance: { now: () => Date.now() }, navigator: { userAgent: 'node' },
    requestAnimationFrame: noop, console: { log: noop, warn: noop, error: noop },
    setTimeout: noop, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    AudioContext: class { createGain() { return { connect: noop }; } }, Audio: class { play() {} pause() {} },
    matchMedia: () => ({ matches: false }), innerWidth: 1440, innerHeight: 900, Math: SMath, Date
  };
  const w = sb.window; w.window = w; Object.assign(w, sb); w.globalThis = w;
  if (existsSync(ROOT + 'src/models/ai-brain.json')) w.RENYING_AI_BRAIN = JSON.parse(readFileSync(ROOT + 'src/models/ai-brain.json', 'utf8'));
  if (tuneFile && existsSync(tuneFile)) w.RENYING_AI_TUNE = JSON.parse(readFileSync(tuneFile, 'utf8'));
  vm.createContext(w);
  new vm.Script(readFileSync(ROOT + 'src/net-p2p.js', 'utf8')).runInContext(w);
  new vm.Script(aiSource(), { filename: 'ai.js' }).runInContext(w);
  new vm.Script(gameJs(), { filename: 'game.js' }).runInContext(w);
  if (process.env.AI_BAL) new vm.Script(`for (const [id, s] of Object.entries(${readFileSync(process.env.AI_BAL, 'utf8')})) if (BAL[id]) Object.assign(BAL[id], s);`).runInContext(w);
  if (process.env.TWEAKS) w.__TWEAKS = process.env.TWEAKS.split(',');
  if (process.env.AI_EXP) new vm.Script(readFileSync(process.env.AI_EXP, 'utf8'), { filename: 'exp.js' }).runInContext(w);
  if (process.env.AI_SNAP) new vm.Script('window.SnapBrain = (function () {\n' + readFileSync(process.env.AI_SNAP, 'utf8') + '\nreturn AIBrain; })();', { filename: 'snap.js' }).runInContext(w);
  const env = new vm.Script(`({ CHARS, CHAR_MOVES, SKILLS, ULTS, M, AICtrl, LEVELS, Ctrl, projs, decoys, STEP, get clock() { return clock; }, get A() { return A; }, get B() { return B; },
    startMatch, startMelee, startCtf, startRound, allFighters, get SnapBrain() { return window.SnapBrain; }, step: () => step(), setTune: t => { window.RENYING_AI_TUNE = t; if (typeof aiTuneReload === 'function') aiTuneReload(); } })`).runInContext(w);
  for (const k of ['addP', 'ring', 'dust', 'spark', 'say', 'smoke']) if (typeof w[k] === 'function') w[k] = noop;
  env.run = code => new vm.Script(code).runInContext(w);
  env.window = w;
  env.seed = s => {
    if (s === undefined || s === null) { rng = Math.random; return; }
    let a = s >>> 0;
    env.run('GRNG.s = ' + ((s * 7919) | 0) + '; clock = 0;');
    rng = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };
  if (!process.env.AI_FULL) new vm.Script('RESIM = true;').runInContext(w);
  return env;
}

// --- Internal Helpers ---
function makeCtrl(env, lv) {
  if (typeof lv === 'string' && lv.startsWith('snap:')) {
    const c = new env.Ctrl(), b = new env.SnapBrain(c, lv.slice(5));
    c.brain = b; c.think = (me, foe) => b.think(me, foe); c.updateTactic = () => b.newRound && b.newRound();
    return c;
  }
  return new env.AICtrl(lv);
}

// --- Constants & State ---
export const ARENA_MODES = ['duel', 'melee', 'ctf'];

// --- Internal Helpers ---
function playMatch(env, ha, hb, la, lb, seed, mode = 'duel') {
  env.seed(seed);
  const teams = mode !== 'duel';
  if (teams) {
    if (mode === 'melee') env.startMelee(8, ha);
    else env.startCtf(8, ha);
    env.M.watchAi = true;
    for (const f of env.allFighters()) {
      const right = f.idx % 2 === 1;
      f.setChar(((right ? hb : ha) + 3 * Math.floor(f.idx / 2)) % env.CHARS.length);
      const policy = right ? lb : la;
      f.ctrl = makeCtrl(env, f.idx > 1 && typeof policy === 'object' ? policy.base : policy);
    }
    env.startRound();
  } else {
    env.startMatch('cpu', 'normal', [ha, hb], true);
    env.A.ctrl = makeCtrl(env, la); env.B.ctrl = makeCtrl(env, lb);
  }
  let steps = 0;
  const max = 120 * 60 * (teams ? 12 : 6);
  while (env.M.phase !== 'end' && steps < max) { env.step(); steps++; }
  if (teams) {
    if (env.M.phase !== 'end') throw new Error(`${mode} match did not reach a result (seed ${seed}, phase ${env.M.phase}, timer ${env.M.timer.toFixed(1)})`);
    const [a, b] = mode === 'melee' ? env.M.melee.tickets : env.M.ctf.score;
    const scale = mode === 'melee' ? env.M.melee.maxTickets : env.M.ctf.target;
    return { w: env.M.koWinner, steps, margin: (a - b) / scale };
  }
  const [w0, w1] = env.M.wins;
  const margin = (w0 - w1) / 2 + (Math.max(0, env.A.hp) / env.A.maxHp - Math.max(0, env.B.hp) / env.B.maxHp) / 2;
  return { w: w0 > w1 ? 0 : w1 > w0 ? 1 : -1, steps, margin };
}

// --- Module Execution ---
if (!isMainThread) {
  const env = await makeEnv(workerData.tuneFile);
  parentPort.on('message', job => {
    if (job.tune !== undefined) env.setTune(job.tune);
    const res = [];
    for (const g of job.games) {
      const r = playMatch(env, g.a, g.b, g.la, g.lb, g.seed, g.mode);
      res.push({ ...g, w: r.w, steps: r.steps, margin: r.margin });
    }
    parentPort.postMessage({ id: job.id, res });
  });
}

// --- Public API & Implementation ---
export class Pool {
  constructor(n = os.cpus().length, tuneFile) {
    this.workers = []; this.idle = []; this.q = []; this.cb = new Map(); this.seq = 0;
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { tuneFile } });
      w.on('message', m => { const f = this.cb.get(m.id); this.cb.delete(m.id); this.idle.push(w); this.pump(); f(m.res); });
      w.on('error', e => { console.error('worker error', e); process.exit(1); });
      this.workers.push(w); this.idle.push(w);
    }
  }
  pump() { while (this.idle.length && this.q.length) { const w = this.idle.pop(), j = this.q.shift(); w.postMessage(j.msg); } }
  run(games, tune) {   // games 分片并行
    const chunks = [], per = Math.max(1, Math.ceil(games.length / (this.workers.length * 3)));
    for (let i = 0; i < games.length; i += per) chunks.push(games.slice(i, i + per));
    return Promise.all(chunks.map(c => new Promise(res => { const id = ++this.seq; this.cb.set(id, res); this.q.push({ msg: { id, games: c, tune } }); this.pump(); }))).then(r => r.flat());
  }
  close() { for (const w of this.workers) w.terminate(); }
}

// --- Constants & State ---
const roster = heroData();
export const HEROES = roster.map(hero => hero.id);
export const NAMES = roster.map(hero => hero.char.name);

// --- Public API & Implementation ---
export function matchupGames(la, lb, n, heroes = HEROES.map((_, i) => i)) {
  const g = [];
  for (const a of heroes) for (const b of HEROES.map((_, i) => i))
    for (let k = 0; k < n; k++) g.push(k % 2 ? { a: b, b: a, la: lb, lb: la, flip: 1, ha: a, hb: b } : { a, b, la, lb, flip: 0, ha: a, hb: b });
  return g;
}
export function score(res) {   // 返回 la 方的胜率（平局算半）
  let s = 0; for (const r of res) s += r.w === -1 ? 0.5 : (r.w === r.flip ? 1 : 0); return s / res.length;
}
export function byHero(res) {
  const out = HEROES.map(() => ({ w: 0, n: 0 }));
  for (const r of res) { const win = r.w === -1 ? 0.5 : (r.w === r.flip ? 1 : 0); out[r.ha].w += win; out[r.ha].n++; }
  return out.map(o => o.n ? o.w / o.n : NaN);
}

// --- Constants & State ---
const isMain = isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

// --- Module Execution ---
if (isMain) {
  const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
  const mode = arg('mode', 'duel');
  if (!ARENA_MODES.includes(mode)) throw new Error('Invalid arena mode');
  const opponent = arg('opponent');
  const games = (la, lb, n, heroes) => matchupGames(la, lb, n, heroes)
    .filter(g => opponent === undefined || g.hb === +opponent)
    .map((game, i) => ({ ...game, mode, seed: mode === 'duel' ? game.seed : i + 1 }));
  const n = +arg('n', 2), pool = new Pool(+arg('workers', os.cpus().length), arg('tune'));
  const t0 = Date.now();
  if (args.includes('--ladder')) {
    const lv = (arg('levels', 'easy,normal,hard,impossible,god')).split(',');
    for (let i = 0; i < lv.length; i++) for (let j = i + 1; j < lv.length; j++) {
      const res = await pool.run(games(lv[j], lv[i], n));
      console.log(`${lv[j]} vs ${lv[i]}: ${(score(res) * 100).toFixed(1)}%  (${res.length} 场)`);
    }
  } else {
    const la = arg('a', 'god'), lb = arg('b', 'impossible');
    const only = arg('heroes') ? arg('heroes').split(',').map(Number) : undefined;
    const res = await pool.run(games(la, lb, n, only));
    const steps = res.reduce((s, r) => s + r.steps, 0);
    console.log(`${la} vs ${lb}: ${(score(res) * 100).toFixed(1)}%  (${res.length} 场, 平均 ${(steps / res.length / 120).toFixed(0)} 秒/场)`);
    byHero(res).forEach((v, i) => { if (!isNaN(v)) console.log(`  ${NAMES[i]} ${(v * 100).toFixed(0)}%`); });
    if (only) for (const h of only) {   // 指定角色时再按对手拆开
      const row = HEROES.map((_, j) => { const rs = res.filter(r => h === r.ha && r.hb === j); return rs.length ? (score(rs) * 100).toFixed(0) : '-'; });
      console.log(`  ${NAMES[h]} 对各角色: ` + row.map((v, j) => NAMES[j] + v).join(' '));
    }
  }
  console.log(`用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
  pool.close();
}
