/** @module tools/audits/perf-audit.mjs — Perf Audit module. */

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync, readFileSync, openSync, existsSync } from 'node:fs';

// --- Constants & State ---
const CHROME = process.env.RENYING_CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => existsSync(p));

// --- Module Execution ---
if (!CHROME) { console.error('Chrome/Chromium not found - set RENYING_CHROME=/path/to/chrome'); process.exit(1); }

// --- Constants & State ---
const GAME_URL = process.env.RENYING_URL || 'http://127.0.0.1:8791/';
const PORT = +(process.env.CDP_PORT || 9347);
const OUT = process.argv[2] || join(tmpdir(), 'renying-perf-audit');
const VW = 1440, VH = 900;
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BUDGET = JSON.parse(readFileSync(join(ROOT, 'tools', 'audits', 'perf-budget.json'), 'utf8'));
const SCALE = +(process.env.PERF_BUDGET_SCALE || 1) || 1;
const LOADS = 3, SWITCHES = 3, WATCH_MS = 5000;

// --- Module Execution ---
mkdirSync(OUT, { recursive: true });

// --- Constants & State ---
const LOG = `${OUT}/chrome.log`;

// --- Internal Helpers ---
const sleep = ms => new Promise(r => setTimeout(r, ms));
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pend = new Map(); this.events = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data);
      if (m.id && this.pend.has(m.id)) { const { res, rej } = this.pend.get(m.id); this.pend.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
      else if (m.method && this.events.has(m.method)) { this.events.get(m.method)(m.params); } }; }
  send(method, params = {}, sid) { const id = ++this.id;
    return new Promise((res, rej) => { this.pend.set(id, { res, rej });
      this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params })); }); }
  once(method) { return new Promise(r => this.events.set(method, p => { this.events.delete(method); r(p); })); }
}

// --- Constants & State ---
const logFd = openSync(LOG, 'w');
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
  '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*', '--remote-debugging-address=127.0.0.1',
  `--user-data-dir=${OUT}/chrome`, `--window-size=${VW},${VH}`, 'about:blank',
], { stdio: ['ignore', logFd, logFd] });

// --- Module Execution ---
process.on('exit', () => { try { chrome.kill(); } catch (e) {} });

// --- Constants & State ---
let wsUrl = null;

// --- Module Execution ---
for (let i = 0; i < 80 && !wsUrl; i++) { await sleep(250);
  try { const m = readFileSync(LOG, 'utf8').match(/DevTools listening on (ws:\/\/\S+)/); if (m) wsUrl = m[1]; } catch {} }
if (!wsUrl) { console.error('Chrome never reported a DevTools endpoint'); chrome.kill(); process.exit(1); }

// --- Constants & State ---
const ws = new WebSocket(wsUrl);

// --- Module Execution ---
ws.onclose = e => { console.error('CDP socket closed:', e.code, e.reason); process.exit(1); };
await new Promise((res, rej) => { ws.onopen = res; setTimeout(() => rej(new Error('ws open timeout')), 10000); });

// --- Constants & State ---
const cdp = new CDP(ws);

const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

// --- Module Execution ---
await cdp.send('Page.enable', {}, S);
await cdp.send('Runtime.enable', {}, S);
await cdp.send('Network.enable', {}, S);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false }, S);

// --- Internal Helpers ---
const ev = async (expr, awaitPromise = false) => {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }, S);
  if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
async function nav(url) { const l = cdp.once('Page.loadEventFired'); await cdp.send('Page.navigate', { url }, S); await Promise.race([l, sleep(20000)]); }

// --- Module Execution ---
await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const check = () => {
    const m = document.getElementById('menu');
    if (document.readyState !== 'loading' && m && m.classList.contains('on') && !window.__menuAt) requestAnimationFrame(() => { window.__menuAt = window.__menuAt || performance.now(); });
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('DOMContentLoaded', check);
})();` }, S);

await nav(GAME_URL);
await ev(`localStorage.setItem('renying-tut-seen','1'); localStorage.setItem('renying-tut-done','1');
  localStorage.setItem('renying-settings', JSON.stringify({bloom:1,fps:0,shake:1,quality:'auto',blur:true,vig:1,music:0,sfx:0,aim:true}));`);

// --- Constants & State ---
const result = { when: new Date().toISOString(), url: GAME_URL, scale: SCALE, load: {}, panels: {}, match: {} };

// --- Module Execution ---
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, S);

// --- Constants & State ---
const loads = [];

// --- Module Execution ---
for (let i = 0; i < LOADS; i++) {
  await nav(GAME_URL);
  let t = null;
  for (let k = 0; k < 200 && !t; k++) { await sleep(100); t = await ev('window.__menuAt || null'); }
  const nav0 = await ev(`(() => { const n = performance.getEntriesByType('navigation')[0];
    return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), bytes: n.transferSize } : null; })()`);
  loads.push({ menu: t ? Math.round(t) : null, ...nav0 });
}
await cdp.send('Network.setCacheDisabled', { cacheDisabled: false }, S);
result.load = { runs: loads, menuMs: median(loads.map(l => l.menu ?? 1e9)), dclMs: median(loads.map(l => l.dcl)), loadMs: median(loads.map(l => l.load)) };
await sleep(1500);

// --- Constants & State ---
const PANELS = [
  ['single', `openScreen('single')`], ['cpu', `openScreen('cpu')`], ['netp', `openScreen('netp')`],
  ['codex', `openScreen('codex')`], ['settings', `openScreen('settings')`], ['community', `openScreen('community')`],
  ['tasks', `openScreen('tasks')`], ['armory', `openScreen('armory')`], ['help', `openScreen('help')`],
];

// --- Module Execution ---
for (const [name, js] of PANELS) {
  const runs = [];
  for (let i = 0; i < SWITCHES; i++) {
    await ev(`backToMenu()`); await sleep(250);
    runs.push(await ev(`new Promise(res => { const t0 = performance.now(); ${js};
      requestAnimationFrame(() => requestAnimationFrame(() => res(Math.round(performance.now() - t0)))); })`, true));
    await sleep(250);
  }
  result.panels[name] = { runs, ms: median(runs) };
}
await ev(`backToMenu()`); await sleep(500);

// --- Constants & State ---
const FPS_PROBE = `new Promise(res => {
  const gaps = []; let last = performance.now(); const t0 = last;
  const step = now => { gaps.push(now - last); last = now;
    if (now - t0 < ${WATCH_MS}) requestAnimationFrame(step);
    else { gaps.sort((a, b) => a - b);
      res({ frames: gaps.length, fps: Math.round(gaps.length / ((now - t0) / 1000) * 10) / 10,
        p95: Math.round(gaps[Math.floor(gaps.length * 0.95)] * 10) / 10, worst: Math.round(gaps[gaps.length - 1]) }); } };
  requestAnimationFrame(step); })`;
const MATCHES = [
  ['watch1v1', `startMatch('cpu','normal',[0,2],true); showScreen(null); paused=false;`],
  ['watch2v2', `startWatch2v2(); showScreen(null); paused=false;`],
];

// --- Module Execution ---
for (const [name, js] of MATCHES) {
  await ev(`(() => { ${js} })()`);
  await sleep(2500);
  result.match[name] = await ev(FPS_PROBE, true);
  await ev(`try { backToMenu(); } catch (e) {}`); await sleep(800);
}

// --- Constants & State ---
const checks = [];

// --- Internal Helpers ---
const over = (label, value, budget, unit) => checks.push({ label, value, budget: Math.round(budget * 10) / 10, unit, ok: value <= budget });
const under = (label, value, budget, unit) => checks.push({ label, value, budget: Math.round(budget * 10) / 10, unit, ok: value >= budget, min: true });

// --- Module Execution ---
over('首页加载到主菜单', result.load.menuMs, BUDGET.load.menuMs * SCALE, 'ms');

// --- Constants & State ---
const slowest = Object.entries(result.panels).sort((a, b) => b[1].ms - a[1].ms)[0];

// --- Module Execution ---
for (const [name, p] of Object.entries(result.panels)) over(`面板切换 ${name}`, p.ms, (BUDGET.panels[name] ?? BUDGET.panels.default) * SCALE, 'ms');
for (const [name, m] of Object.entries(result.match)) {
  const b = BUDGET.match[name];
  under(`${name} 平均帧率`, m.fps, b.fps / SCALE, 'fps');
  over(`${name} 95% 帧间隔`, m.p95, b.p95Ms * SCALE, 'ms');
}
result.checks = checks;
writeFileSync(`${OUT}/perf-${VW}x${VH}.json`, JSON.stringify(result, null, 1));

console.log(`\n================ 性能预算 ${VW}x${VH}${SCALE !== 1 ? `（预算放宽 ${SCALE} 倍）` : ''} ================`);
console.log(`首页：主菜单 ${result.load.menuMs} ms，DOMContentLoaded ${result.load.dclMs} ms，load ${result.load.loadMs} ms（${LOADS} 次中位数，不带缓存）`);
console.log(`最慢的面板：${slowest[0]} ${slowest[1].ms} ms`);
for (const [name, m] of Object.entries(result.match)) console.log(`${name}：${m.fps} fps，95% 帧间隔 ${m.p95} ms，最长一帧 ${m.worst} ms`);
console.log('');
for (const c of checks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.label.padEnd(20)} ${String(c.value).padStart(7)} ${c.unit}  预算 ${c.min ? '≥' : '≤'} ${c.budget} ${c.unit}`);

// --- Constants & State ---
const bad = checks.filter(c => !c.ok);

// --- Module Execution ---
console.log(`\n${checks.length - bad.length} 项在预算内，${bad.length} 项超出`);
for (const c of bad) console.log(`::error::性能预算超出：${c.label} ${c.value} ${c.unit}（预算 ${c.min ? '≥' : '≤'} ${c.budget} ${c.unit}）`);
chrome.kill();
process.exit(bad.length ? 1 : 0);
