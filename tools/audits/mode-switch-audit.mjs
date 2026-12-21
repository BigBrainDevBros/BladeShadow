/** @module tools/audits/mode-switch-audit.mjs — Mode Switch Audit module. */

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, openSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const OUT = process.argv[2] || join(tmpdir(), 'renying-mode-switch');
const VW = +(process.argv[3] || 1440), VH = +(process.argv[4] || 900);
const PORT = +(process.env.RENYING_CDP_PORT || 9397);
const GAME = process.env.RENYING_URL || 'http://127.0.0.1:8791/';

// --- Internal Helpers ---
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --- Module Execution ---
mkdirSync(OUT, { recursive: true });

// --- Constants & State ---
const LOG = `${OUT}/chrome.log`;

// --- Internal Helpers ---
class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pend = new Map(); this.subs = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data);
      if (m.id && this.pend.has(m.id)) { const { res, rej } = this.pend.get(m.id); this.pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
      else if (m.method) for (const cb of (this.subs.get(m.method) || [])) cb(m.params, m.sessionId); }; }
  send(method, params = {}, sid) { const id = ++this.id;
    return new Promise((res, rej) => { this.pend.set(id, { res, rej }); this.ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params })); }); }
  on(k, cb) { if (!this.subs.has(k)) this.subs.set(k, []); this.subs.get(k).push(cb); }
  once(k) { return new Promise(r => { const f = p => { r(p); this.subs.set(k, this.subs.get(k).filter(x => x !== f)); }; this.on(k, f); }); }
}

// --- Constants & State ---
const logFd = openSync(LOG, 'w');
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-setuid-sandbox',
  '--disable-dev-shm-usage', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--disable-background-timer-throttling', `--remote-debugging-port=${PORT}`, '--remote-allow-origins=*',
  `--user-data-dir=${OUT}/chrome`, `--window-size=${VW},${VH}`, 'about:blank'], { stdio: ['ignore', logFd, logFd] });

// --- Module Execution ---
process.on('exit', () => { try { chrome.kill(); } catch (e) {} });

// --- Constants & State ---
let wsUrl = null;

// --- Module Execution ---
for (let i = 0; i < 80 && !wsUrl; i++) { await sleep(250);
  try { const m = readFileSync(LOG, 'utf8').match(/DevTools listening on (ws:\/\/\S+)/); if (m) wsUrl = m[1]; } catch (e) {} }
if (!wsUrl) { console.error('no DevTools endpoint'); process.exit(1); }

// --- Constants & State ---
const ws = new WebSocket(wsUrl);

// --- Module Execution ---
await new Promise((res, rej) => { ws.onopen = res; setTimeout(() => rej(new Error('ws timeout')), 10000); });

// --- Constants & State ---
const cdp = new CDP(ws);
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

// --- Module Execution ---
await cdp.send('Page.enable', {}, S);
await cdp.send('Runtime.enable', {}, S);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false }, S);

// --- Internal Helpers ---
const ev = async expr => {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true }, S);
  if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const load = async () => { const l = cdp.once('Page.loadEventFired'); await cdp.send('Page.navigate', { url: GAME }, S);
  await Promise.race([l, sleep(9000)]); await sleep(1800); };

// --- Module Execution ---
await load();
await ev(`localStorage.setItem('renying-tut-seen','1'); localStorage.setItem('renying-tut-done','1');
  localStorage.setItem('renying-settings', JSON.stringify({bloom:1,fps:0,shake:1,quality:'auto',blur:true,vig:1,music:0,sfx:0,aim:true}));`);
await load();

// --- Constants & State ---
const MATCH_STATE_KEYS = [
  'mode', 'map', 'subMode', 'cuju', 'cujuFour', 'cujuPvp', 'cujuTarget', 'cujuChaos',
  'koth', 'kothFour', 'kothPvp', 'party', 'partyPvp', 'bastion', 'bastionPvp',
  'melee', 'ctf', 'quad', 'gauntlet', 'chaos',
  'raidSquadSize', 'raidWave', 'raidBoss', 'raidInkEarned', 'raidLastReward', 'raidConsoled', 'raidPaid',
  'teams', 'teamSize', 'teamMutator', 'duo', 'quick', 'watchAi', 'carry', 'ot',
  'worldKey', 'hasBuffs', 'competitiveScrolls', 'stage',
  'towerFloor', 'towerDone', 'towerPerks', 'foeScrolls', 'scRun',
  'tag3Assist', 'tag3BenchHp', 'inkZones', 'synergyCount', 'tournament', 'cmd', 'aiTeam', 'mapEnv'
];
const snapMatchState = `(() => {
  const out = {};
  for (const k of ${JSON.stringify(MATCH_STATE_KEYS)}) {
    const v = M[k];
    out[k] = v === undefined ? null : v;
  }
  return out;
})()`;
const FRESH_M = await ev(snapMatchState);

const offline = await ev(`OFFLINE_BUILD`);
const stageTab = offline ? 'stage' : 'saga';
const CASES = [
  ['cpu', `startMatch('cpu', 'normal', [0, 2])`, 'menu'],
  ['train-fr', `xiwuTrainingTab('free'); startTraining('dummy')`, 'single', 'train-free'],
  ['train-tr', `xiwuTrainingTab('trials'); startTraining('dummy')`, 'single', 'train-trials'],
  ['tag3', `startTag3Match([0, 1, 2], [3, 4, 5], 'normal')`, 'single', 'tag3'],
  ['chaos', `startChaos(0, 2, 'normal')`, 'single', 'chaos'],
  ['mayhem', `startMayhem(0, 2, 'normal')`, 'single', 'mayhem'],
  ['maps', `startMapsMode(0, 2, 'normal', false, Object.keys(MAPS)[1])`, 'menu'],
  ['local2v2', `start2v2LocalCoop(0, 2, 1, 3, 'normal')`, offline ? 'single' : 'netp'],
  ['raid', `startRaidMatch([0, 2, 3], 3)`, 'single', stageTab],
  ['cuju', `startCuju(0, 2, 'normal', {})`, 'single', 'cuju'],
  ['koth', `startKoth(0, 2, 'normal', { four: true })`, 'single', 'koth'],
  ['party', `startParty(0, 2, 'normal', {})`, 'single', 'party'],
  ['bastion', `startBastion(0, 2, 'normal', {})`, 'single', 'bastion'],
  ['melee', `startMelee(5, 0, 'normal')`, 'single', 'melee'],
  ['ctf', `startCtf(4, 0, 'normal')`, 'single', 'ctf'],
  ['gauntlet', `startGauntlet(0, 'normal')`, 'single', 'gauntlet'],
  ['quad', `startQuad(4, 0, 'normal')`, 'single', 'quad'],
  ['tower', `startTower(0)`, 'single'],
  ['stageBoss', `startStage(0, 4)`, 'single', stageTab],
  ['stage', `startStage(0, 0)`, 'single', stageTab],
];
const MATCH_OVERLAYS = ['dummyBarBtn', 'dummyBar', 'trainLab', 'trainInspect', 'trialHud', 'specHud', 'tutBox', 'teamCmdPanel', 'rpBar', 'sfxCaption'];
const visibleOverlays = `(() => {
  const vis = el => { if (!el) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('.hidden,[hidden]'); };
  return ${JSON.stringify(MATCH_OVERLAYS)}.filter(id => vis(document.getElementById(id)));
})()`;
const readOptions = `[M.subMode ?? null, !!M.cujuFour, !!M.kothFour, M.party ?? null,
  M.raidSquadSize || 0, M.tournament ?? null]`;
const initialOptions = await ev(readOptions);
const fails = [];

// --- Internal Helpers ---
const check = (name, ok, msg) => { if (!ok) fails.push(`${name}: ${msg}`); };

// --- Module Execution ---
for (const [name, start, wantScr, wantTab] of CASES) {
  await ev(`toMenu(true)`); await sleep(400);
  await ev(`showScreen(null); ${start}`);
  await sleep(1200);
  await ev(`M.towerPerks = (M.towerPerks && M.towerPerks.length) ? M.towerPerks : [Object.keys(SC_BY)[0]]; M.tournament = { round: 1, match: 2 };`);
  await ev(`clearAllHumanInputs(); paused = true; showScreen('pause')`); await sleep(200);
  await ev(`document.getElementById('quitBtn').click()`); await sleep(700);
  const s = await ev(`({ scr: currentScreen, tab: currentSingleTab, state: ${snapMatchState}, leaks: ${visibleOverlays} })`);
  check(name, s.scr === wantScr, `quit went to #${s.scr}, expected #${wantScr}`);
  const raidDialogOpen = await ev(`!!document.querySelector('#modalRouge:not(.hidden)')`);
  check(name, raidDialogOpen === (name === 'raid'), `unexpected raid setup visibility: ${raidDialogOpen}`);
  if (wantTab) check(name, s.tab === wantTab, `quit opened the ${s.tab} tab, expected ${wantTab}`);
  check(name, JSON.stringify(await ev(readOptions)) === JSON.stringify(initialOptions), 'mode options differ from a fresh page');
  const diffs = [];
  for (const k of MATCH_STATE_KEYS) {
    if (JSON.stringify(s.state[k]) !== JSON.stringify(FRESH_M[k])) {
      diffs.push(`${k}=${JSON.stringify(s.state[k])} (fresh=${JSON.stringify(FRESH_M[k])})`);
    }
  }
  check(name, !diffs.length, `match state differed from fresh page: ${diffs.join(', ')}`);
  check(name, !s.leaks.length, `overlays still visible: ${s.leaks.join(', ')}`);
  console.log(`  ${fails.some(f => f.startsWith(name + ':')) ? 'FAIL' : 'ok  '} ${name.padEnd(9)} -> #${s.scr}${s.scr === 'single' ? ' / ' + s.tab : ''}`);
}

await ev(`toMenu(true)`);

// --- Constants & State ---
const chapter = await ev(`(() => {
  const hero = Object.keys(SAGA).find(sagaCanPlay);
  const node = 1;
  PROF.saga = { ...PROF.saga, [hero]: { s: node } };
  sagaPlay(hero, node);
  sagaNext(true);
  M.koWinner = 1;
  endRound();
  return { hero, node, foe: B.chIdx, progress: sagaRec(hero).s };
})()`);
const retry = await ev(`(() => {
  const button = document.querySelector('#stOpts button[data-o="0"]');
  if (currentScreen !== 'sagaTalk' || !button?.getClientRects().length) return null;
  button.click();
  if (currentScreen !== 'sagaTalk') return null;
  sagaNext(true);
  return { hero: SG.hero, node: SG.node, foe: B.chIdx, mode: M.mode,
    fighting: !currentScreen && !paused, progress: sagaRec(SG.hero).s };
})()`);

// --- Module Execution ---
check('chronicles-retry', retry?.mode === 'saga' && retry.fighting &&
  retry.hero === chapter.hero && retry.node === chapter.node &&
  retry.foe === chapter.foe && retry.progress === chapter.node,
  `retry failed for ${chapter.hero} chapter ${chapter.node + 1}: ${JSON.stringify(retry)}`);

await ev(`toMenu(true)`); await sleep(400);
await ev(`showScreen(null); startTutorial()`); await sleep(1200);

// --- Constants & State ---
const tut = await ev(visibleOverlays);
const tutLeaks = tut.filter(id => id !== 'tutBox');

// --- Module Execution ---
check('tutorial', !tutLeaks.length, `training tools visible over the tutorial: ${tutLeaks.join(', ')}`);
await ev(`clearAllHumanInputs(); paused = true; showScreen('pause')`); await sleep(200);
await ev(`document.getElementById('quitBtn').click()`); await sleep(600);

// --- Constants & State ---
const tutExit = await ev(`({ scr: currentScreen, leaks: ${visibleOverlays} })`);

// --- Module Execution ---
check('tutorial-exit', tutExit.scr === 'menu', `tutorial quit went to #${tutExit.scr}, expected #menu`);
check('tutorial-exit', !tutExit.leaks.length, `tutorial overlays leaked after quit: ${tutExit.leaks.join(', ')}`);
console.log(`  ${tutLeaks.length || tutExit.scr !== 'menu' ? 'FAIL' : 'ok  '} tutorial  -> overlays [${tut.join(', ')}], quit -> #${tutExit.scr}`);

await ev(`toMenu(true)`); await sleep(300);
await ev(`showScreen(null); startMapsMode(0, 2, 'normal', false, 'ice')`); await sleep(600);
await ev(`toMenu(true)`); await sleep(300);
await ev(`showScreen(null); start2v2LocalCoop(0, 2, 1, 3, 'normal')`); await sleep(400);

// --- Constants & State ---
const draws = await ev(`(() => { const s = new Set(); for (let i = 0; i < 40; i++) { toMenu(true); showScreen(null); start2v2LocalCoop(0, 2, 1, 3, 'normal'); s.add(M.map); } return [...s]; })()`);

// --- Module Execution ---
check('map-carry', draws.length > 1, `2v2 always used ${draws.join(', ')} after a terrain match`);
console.log(`  ${draws.length > 1 ? 'ok  ' : 'FAIL'} map-carry -> 2v2 maps seen [${draws.join(', ')}]`);
await ev(`toMenu(true)`);

console.log(`\n===== Mode switch audit (${VW}x${VH}) =====`);
if (fails.length) { for (const f of fails) console.log('  FAIL ' + f); console.log(`\nFAIL: ${fails.length} problem(s)`); process.exit(1); }
console.log(`PASS: ${CASES.length} modes quit cleanly, tutorial and next-match state are isolated`);
process.exit(0);
