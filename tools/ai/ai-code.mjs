/** @module tools/ai/ai-code.mjs — Ai Code: exports dataFiles, gameFiles, gameJs (+4 more). */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';

import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const numbered = dir => readdirSync(ROOT + dir).filter(n => /^\d\d-[a-z0-9-]+\.js$/.test(n)).sort().map(n => dir + '/' + n);
const isDir = p => statSync(ROOT + p).isDirectory();

export function dataFiles() {
  const subs = readdirSync(ROOT + 'src/data').filter(d => isDir('src/data/' + d)).sort();
  return [...numbered('src/data'), ...subs.flatMap(d => numbered('src/data/' + d))];
}

function walkGameJs(dir, relPrefix = []) {
  const out = [];
  for (const name of readdirSync(ROOT + dir).sort()) {
    const full = dir + '/' + name;
    if (isDir(full)) {
      out.push(...walkGameJs(full, [...relPrefix, name]));
    } else if (/^[a-z0-9-]+\.js$/.test(name)) {
      const parts = [...relPrefix, name];
      const key = parts.length >= 2 && /^(01-engine|02-combat|03-render|04-modes|05-ui)$/.test(parts[0])
        ? parts.slice(1).join('/')
        : parts.join('/');
      out.push({ key, path: full });
    }
  }
  return out;
}

export function gameFiles() {
  const items = walkGameJs('src/game');
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return items.map(x => x.path);
}

export function gameJs() {
  return [...dataFiles(), ...gameFiles()].map(p => readFileSync(ROOT + p, 'utf8')).join('');
}

export function heroData() {
  return Function(dataFiles().map(p => readFileSync(ROOT + p, 'utf8')).join('\n') + '\nreturn HEROES;')();
}

export function levelData() {
  return Function(dataFiles().map(p => readFileSync(ROOT + p, 'utf8')).join('\n') + '\nreturn DIFFICULTIES;')();
}

export function aiSource() {
  const dir = ROOT + 'src/ai/';
  return readdirSync(dir).filter(n => /^\d\d-[a-z0-9-]+\.js$/.test(n)).sort().map(n => readFileSync(dir + n, 'utf8')).join('\n');
}

export function gameSource() {
  const brain = existsSync(ROOT + 'src/models/ai-brain.json') ? readFileSync(ROOT + 'src/models/ai-brain.json', 'utf8') : '{}';
  return `(typeof window !== 'undefined' ? window : globalThis).RENYING_AI_BRAIN = ${brain};\n`
    + aiSource() + '\n' + gameJs();
}
