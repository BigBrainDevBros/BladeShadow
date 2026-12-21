/** @module tools/audits/screen-snapshot-audit.mjs — Screen Snapshot Audit module. */

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// --- Constants & State ---
const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = join(HERE, 'screen-snapshots.json');
const args = process.argv.slice(2);
const UPDATE = args.includes('--update');
const dirs = args.filter(a => !a.startsWith('--'));

// --- Module Execution ---
if (!dirs.length) { console.error('usage: screen-snapshot-audit.mjs [--update] <ui-audit output folder>...'); process.exit(2); }

// --- Internal Helpers ---
function loadRun(dir) {
  const file = readdirSync(dir).find(f => /^audit-\d+x\d+\.json$/.test(f));
  if (!file) throw new Error(`${dir}: no audit-<w>x<h>.json (run tools/audits/ui-audit.mjs first)`);
  const vp = file.match(/(\d+x\d+)/)[1];
  const lang = /-en\b/.test(dir) ? 'en' : 'zh';
  const panels = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const out = {};
  for (const p of panels) if (p && p.layout && !p.error) out[p.name || p.panel] = p.layout;
  return { key: `${vp}-${lang}`, vp, panels: out };
}

// --- Constants & State ---
const DATA_PANELS = new Set(['gboss', 'community', 'lb', 'acc', 'tasks', 'welfare', 'armory', 'replays', 'tournament']);
const runs = dirs.map(loadRun);
const base = existsSync(BASE) ? JSON.parse(readFileSync(BASE, 'utf8')) : { note: '', runs: {} };

// --- Module Execution ---
if (UPDATE) {
  base.note = 'Layout baseline for tools/audits/screen-snapshot-audit.mjs. Rewrite with --update when a layout change is intended. [left, top, width, height] in CSS px, rounded to 4.';
  for (const r of runs) base.runs[r.key] = r.panels;
  writeFileSync(BASE, JSON.stringify(base, null, 1) + '\n');
  console.log(`baseline updated: ${runs.map(r => r.key).join(', ')}`);
  process.exit(0);
}

// --- Constants & State ---
let fails = 0, notes = 0;

// --- Module Execution ---
for (const r of runs) {
  const want = base.runs[r.key];
  if (!want) { console.log(`${r.key}: no baseline yet (run with --update to create one)`); fails++; continue; }
  const [vw, vh] = r.vp.split('x').map(Number);
  const tolX = Math.max(24, vw * 0.06), tolY = Math.max(24, vh * 0.06);
  const problems = [], extra = [];
  for (const [panel, boxes] of Object.entries(want)) {
    const now = r.panels[panel];
    if (!now) { problems.push(`${panel}: panel missing from this run`); continue; }
    for (const [k, b] of Object.entries(boxes)) {
      const n = now[k];
      if (!n) { problems.push(`${panel} ${k}: gone (was ${b.join(',')})`); continue; }
      if (k.startsWith('#') || DATA_PANELS.has(panel)) continue;
      const dx = Math.abs(n[0] - b[0]), dy = Math.abs(n[1] - b[1]), dw = Math.abs(n[2] - b[2]), dh = Math.abs(n[3] - b[3]);
      const tall = b[3] > vh || n[3] > vh;
      if (dx > tolX || dw > tolX || dy > tolY || (!tall && dh > tolY)) problems.push(`${panel} ${k}: moved ${b.join(',')} -> ${n.join(',')}`);
    }
    for (const k of Object.keys(now)) if (!(k in boxes) && k.startsWith('@')) extra.push(`${panel} ${k}: new shell part ${now[k].join(',')}`);
  }
  console.log(`\n=== ${r.key}: ${Object.keys(want).length} panels, ${problems.length} problem(s) ===`);
  for (const p of problems) console.log('  FAIL ' + p);
  for (const p of extra) console.log('  note ' + p);
  fails += problems.length; notes += extra.length;
}
console.log(fails ? `\nscreen snapshot audit: ${fails} problem(s). If the change is intended, rerun with --update and commit the baseline.` : `\nscreen snapshot audit passed (${notes} note(s)).`);
process.exit(fails ? 1 : 0);
