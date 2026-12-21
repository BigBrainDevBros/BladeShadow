#!/usr/bin/env node
/** @module tools/ai/ai-train.mjs — Ai Train module. */

import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import { ARENA_MODES, Pool, HEROES, NAMES, score } from './ai-arena.mjs';
import { aiSource } from './ai-code.mjs';

import { fileURLToPath } from 'node:url';

// --- Constants & State ---
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BRAIN = ROOT + 'src/models/ai-brain.json';
const LOG = ROOT + 'src/models/ai-train-log.txt';

// --- Internal Helpers ---
const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

// --- Constants & State ---
const STAGE = arg('stage', 'global'), SWEEPS = +arg('sweeps', 2), LEVEL = arg('level', 'god');
const REPORT = arg('report', '');
const MODES = arg('modes', 'duel').split(',');
const runStartedAt = Date.now(), acceptedUpdates = [];
const ONLY = arg('heroes') ? arg('heroes').split(',') : HEROES;
const OPPONENTS = (arg('opponents') ? arg('opponents').split(',') : HEROES).map(id => HEROES.indexOf(id));
const REP = +arg('rep', STAGE === 'global' ? 4 : 12), GAIN = +arg('gain', STAGE === 'global' ? 0.02 : 0.03);

const src = aiSource(), i0 = src.indexOf('const AI_GENE_DEF = {');
const DEF = Function('"use strict";return (' + src.slice(i0 + 'const AI_GENE_DEF = '.length, src.indexOf('};', i0) + 1) + ')')();
const KEYS = arg('genes') ? arg('genes').split(',') : Object.keys(DEF);

// --- Module Execution ---
if (!['global', 'hero'].includes(STAGE) || MODES.some(mode => !ARENA_MODES.includes(mode)) || ONLY.some(hero => !HEROES.includes(hero)) || KEYS.some(key => !Object.hasOwn(DEF, key))) {
  throw new Error('Invalid training stage, hero or gene');
}
if (OPPONENTS.includes(-1) || (STAGE === 'global' && arg('opponents'))) {
  throw new Error('Opponent selection requires valid hero IDs and the hero training stage');
}

// --- Constants & State ---
const brain = existsSync(BRAIN) ? JSON.parse(readFileSync(BRAIN, 'utf8')) : {};
const LVKEY = arg('lvkey', '');

// --- Internal Helpers ---
const champ = {}, lvOf = h => (LVKEY && brain.lvGenes && brain.lvGenes[LVKEY] && brain.lvGenes[LVKEY][h]) || {};

// --- Module Execution ---
for (const h of HEROES) { champ[h] = {}; for (const k of Object.keys(DEF)) champ[h][k] = lvOf(h)[k] ?? (brain.genes && brain.genes[h] && brain.genes[h][k] !== undefined ? brain.genes[h][k] : DEF[k][2]); }

// --- Internal Helpers ---
const save = () => {
  if (LVKEY) {   // 只记和共用基因不一样的几项
    const T = (brain.lvGenes = brain.lvGenes || {})[LVKEY] = brain.lvGenes[LVKEY] || {};
    for (const h of HEROES) {
      const base = (brain.genes && brain.genes[h]) || {}, diff = {};
      for (const k of Object.keys(DEF)) if (champ[h][k] !== (base[k] ?? DEF[k][2])) diff[k] = champ[h][k];
      if (Object.keys(diff).length) T[h] = diff; else delete T[h];
    }
  } else { brain.genes = champ; brain.level = LEVEL; }
  brain.trainedAt = new Date().toISOString(); delete brain.sigma; writeFileSync(BRAIN, JSON.stringify(brain));
};
const log = line => { console.log(line); appendFileSync(LOG, line + '\n'); };

// --- Constants & State ---
const pool = new Pool(+arg('workers', os.availableParallelism()));

// --- Internal Helpers ---
const runModes = games => pool.run(MODES.flatMap(mode => games.map(game => ({ ...game, mode }))));
const lv = genes => ({ base: LEVEL, genes });

// --- Constants & State ---
const OPP = arg('opp', '');

// --- Internal Helpers ---
const oppLv = h => {
  const g = {}, L = (brain.lvGenes && brain.lvGenes[OPP] && brain.lvGenes[OPP][h]) || {};
  for (const k of Object.keys(DEF)) g[k] = L[k] ?? (brain.genes && brain.genes[h] && brain.genes[h][k] !== undefined ? brain.genes[h][k] : DEF[k][2]);
  return { base: OPP, genes: g };
};
const foe = o => OPP ? oppLv(HEROES[o]) : lv(champ[HEROES[o]]);
const clampG = (k, v) => Math.round(Math.min(DEF[k][1], Math.max(DEF[k][0], v)) * 1000) / 1000;

// --- Constants & State ---
let seedBase = +arg('seed', 1);

// --- Internal Helpers ---
async function evalGlobal(k, v, rep) {
  const g = [], s0 = (seedBase += 100000);
  for (let a = 0; a < HEROES.length; a++) for (let b = 0; b < HEROES.length; b++) for (let r = 0; r < rep; r++) {
    const ca = lv({ ...champ[HEROES[a]], [k]: v }), cb = lv(champ[HEROES[b]]), s = s0 + a * 1000 + b * 20 + r;
    g.push(r % 2 ? { a: b, b: a, la: cb, lb: ca, flip: 1, seed: s } : { a, b, la: ca, lb: cb, flip: 0, seed: s });
  }
  return score(await runModes(g));
}
function heroGames(hi, genes, rep, s0) {
  const g = [];
  for (const o of OPPONENTS) for (let r = 0; r < rep; r++) {
    const s = s0 + o * 100 + r * 2;
    g.push({ a: hi, b: o, la: lv(genes), lb: foe(o), flip: 0, seed: s });
    g.push({ a: o, b: hi, la: foe(o), lb: lv(genes), flip: 1, seed: s + 1 });
  }
  return g;
}
async function evalHeroPair(hi, cand, rep) {   // 返回 [候选胜率, 冠军胜率]，同一批种子
  const s0 = (seedBase += 100000);
  const [rc, rb] = await Promise.all([runModes(heroGames(hi, cand, rep, s0)), runModes(heroGames(hi, champ[HEROES[hi]], rep, s0))]);
  return [score(rc), score(rb)];
}

// --- Module Execution ---
log(`\n== 训练 ${new Date().toISOString()}  模式 ${MODES.join(',')}  阶段 ${STAGE}${LVKEY ? `（只调 ${LVKEY}）` : ''}  难度 ${LEVEL}${OPP ? `  对手 ${OPP}` : ''}  角色 ${ONLY.join(',')}  轮数 ${SWEEPS}  每次 ${MODES.length * (STAGE === 'global' ? HEROES.length ** 2 * REP : OPPONENTS.length * 2 * REP)} 场  门槛 +${(GAIN * 100).toFixed(1)}% ==`);

// --- Module Execution ---
const step = {}; for (const k of KEYS) step[k] = (DEF[k][1] - DEF[k][0]) * 0.25;
for (let sw = 1; sw <= SWEEPS; sw++) {
  for (const k of KEYS) {
    const t0 = Date.now();
    if (STAGE === 'global') {
      const cur = champ[HEROES[0]][k];
      let took = null;
      for (const dir of [1, -1]) {
        const v = clampG(k, cur + dir * step[k]);
        if (v === cur) continue;
        const w = await evalGlobal(k, v, REP);
        if (w < 0.5 + GAIN) { log(`  ${k} ${cur}→${v}  ${(w * 100).toFixed(1)}%  不要`); continue; }
        const w2 = await evalGlobal(k, v, REP);
        const ok = (w + w2) / 2 >= 0.5 + GAIN * 0.75;
        log(`  ${k} ${cur}→${v}  ${(w * 100).toFixed(1)}% 复核 ${(w2 * 100).toFixed(1)}%  ${ok ? '接受' : '不要'}`);
        if (ok) { took = v; break; }
      }
      if (took !== null) { for (const h of HEROES) champ[h][k] = took; save(); acceptedUpdates.push({ sweep: sw, stage: 'global', gene: k, from: cur, to: took }); } else step[k] /= 2;
      log(`第 ${sw} 轮 ${k}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）= ${champ[HEROES[0]][k]}`);
    } else {
      const lines = [];
      for (const h of ONLY) {
        const hi = HEROES.indexOf(h), cur = champ[h][k];
        let took = null;
        for (const dir of [1, -1]) {
          const v = clampG(k, cur + dir * step[k]);
          if (v === cur) continue;
          const cand = { ...champ[h], [k]: v };
          const [wc, wb] = await evalHeroPair(hi, cand, REP);
          if (wc - wb < GAIN) continue;
          const [wc2, wb2] = await evalHeroPair(hi, cand, REP);
          if ((wc - wb + wc2 - wb2) / 2 >= GAIN * 0.75) { took = { v, d: (wc - wb + wc2 - wb2) / 2 }; break; }
        }
        if (took) { champ[h][k] = took.v; save(); acceptedUpdates.push({ sweep: sw, stage: 'hero', hero: h, gene: k, from: cur, to: took.v, gainPct: +(took.d * 100).toFixed(2) }); lines.push(`${NAMES[hi]} ${cur}→${took.v}(+${(took.d * 100).toFixed(1)}%)`); }
      }
      if (!lines.length) step[k] /= 2;
      log(`第 ${sw} 轮 ${k}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）${lines.length ? lines.join('  ') : '没有角色变'}`);
    }
  }
}
save();
if (REPORT) {
  writeFileSync(REPORT, JSON.stringify({ finishedAt: new Date().toISOString(), durationSec: +((Date.now() - runStartedAt) / 1000).toFixed(2), stage: STAGE, level: LEVEL, lvKey: LVKEY || null, modes: MODES, sweeps: SWEEPS, heroes: ONLY, genes: KEYS, acceptedUpdates }, null, 2));
}
pool.close();
log('训练结束，基因已写入 src/models/ai-brain.json');
