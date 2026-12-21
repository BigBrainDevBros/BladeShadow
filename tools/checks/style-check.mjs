/** @module tools/checks/style-check.mjs — Style Check module. */

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_IMPORTANT = 122;
const NO_IMPORTANT = ['88-screen-shell-and-components.css'];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = [join(ROOT, 'src', 'style.css'), ...readdirSync(join(ROOT, 'src', 'styles')).filter(f => f.endsWith('.css')).sort().map(f => join(ROOT, 'src', 'styles', f))];
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
let total = 0; const errs = []; const rows = [];
for (const f of files) {
  const n = (strip(readFileSync(f, 'utf8')).match(/!\s*important/g) || []).length;
  total += n; if (n) rows.push(`  ${String(n).padStart(4)}  ${f.slice(ROOT.length + 1)}`);
  if (n && NO_IMPORTANT.some(x => f.endsWith(x))) errs.push(`${f.slice(ROOT.length + 1)} must not use !important (found ${n})`);
}
if (process.argv.includes('--count')) { console.log(rows.join('\n')); console.log(`total ${total}`); process.exit(0); }
if (total > MAX_IMPORTANT) errs.push(`!important count ${total} is above the limit ${MAX_IMPORTANT}`);
if (errs.length) { console.log(rows.join('\n')); for (const e of errs) console.error('style-check: ' + e); process.exit(1); }
console.log(`style check passed: ${total} !important (limit ${MAX_IMPORTANT})`);
