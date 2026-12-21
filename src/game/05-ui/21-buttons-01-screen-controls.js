/** @module src/game/05-ui/21-buttons-01-screen-controls.js — 21 Buttons 01 Screen Controls module. */

// --- Constants & State ---
let pickMode = 'net', pickLevel = 'normal';
const SCREEN_IDS = [
  'menu', 'pause', 'end', 'replays', 'bp', 'mapBriefing', 'buffDraft',
  'acc', 'lb', 'single', 'netp', 'help', 'codex', 'settings', 'community',
  'welfare', 'armory', 'tasks', 'tutask', 'tutdone', 'forestEnd',
  'towerModal', 'tournament', 'langPrompt', 'gboss', 'sagaTalk'
];

// --- Internal Helpers ---
function clearAllHumanInputs() {
  if (typeof human !== 'undefined' && Array.isArray(human)) {
    for (const h of human) {
      if (h && typeof h.clear === 'function') h.clear();
    }
  }
  if (typeof TAB_SCOREBOARD !== 'undefined') TAB_SCOREBOARD = false;
}

function isInMatchOverlayScreen(id) {
  if (!id || M.mode === 'demo') return false;
  if ((id === 'settings' || id === 'help') && typeof settingsBack !== 'undefined' && settingsBack === 'pause') return true;
  if (id === 'replays' && typeof replaysFrom !== 'undefined' && replaysFrom === 'end') return true;
  return false;
}

function cleanupTransientOverlays(targetId) {
  if (typeof closeAllUiModals === 'function') {
    closeAllUiModals();
  } else {
    for (const mid of ['modal2v2', 'modalRouge', 'modalWorld', 'rkInfo', 'rkReveal']) {
      const el = $id(mid);
      if (el && !el.classList.contains('hidden')) el.classList.add('hidden');
    }
  }
  const hudModal = $id('hudCustomModal');
  if (hudModal && hudModal.style) hudModal.style.display = 'none';
  const tpModal = $id('worldTeleport');
  if (tpModal && !tpModal.classList.contains('hidden')) {
    if (typeof closeTeleportModal === 'function') closeTeleportModal();
    else tpModal.classList.add('hidden');
  }
  const kbHelpEl = $id('kbHelp');
  if (kbHelpEl && !kbHelpEl.hidden) kbHelpEl.hidden = true;
  if (targetId !== 'menu' && typeof heroPickShow === 'function') {
    try { heroPickShow(false); } catch (e) {}
  }
  if (targetId !== 'single') {
    const infoCard = $id('xiwuInfoCard');
    if (infoCard) infoCard.hidden = true;
  }
  if (targetId !== 'bp') {
    try { if (typeof showPop === 'function') showPop(null); } catch (e) {}
  }
  if (targetId !== 'armory') {
    const arM = $id('arModal'), arI = $id('arIns');
    if (arM && !arM.hidden && !(typeof REEL !== 'undefined' && REEL && REEL.on)) arM.hidden = true;
    if (arI && !arI.hidden) arI.hidden = true;
  }
  if (targetId !== 'replays') {
    const rpCodeBox = $id('rpCodeBox');
    if (rpCodeBox) rpCodeBox.classList.add('hidden');
  }
  if (targetId !== 'tournament') {
    const tourImportBox = $id('tourImportBox');
    if (tourImportBox) tourImportBox.classList.add('hidden');
  }
  if (targetId) {
    if (typeof teamCmdClose === 'function' && typeof teamCmdOpen === 'function' && teamCmdOpen()) teamCmdClose();
    if (typeof dummyBarShow === 'function' && typeof dummyBarOn === 'function' && dummyBarOn()) dummyBarShow(false);
    for (const hid of ['dummyBarBtn', 'trainLab', 'trainInspect', 'trialHud', 'specHud']) {
      const el = $id(hid);
      if (el) el.classList.add('hidden');
    }
    const keepMatchOverlay = targetId === 'pause' || isInMatchOverlayScreen(targetId);
    if (!keepMatchOverlay) {
      for (const hid of ['sfxCaption', 'tutBox', 'rpBar']) {
        const el = $id(hid);
        if (el) el.classList.add('hidden');
      }
    }
  }
}

// --- Constants & State ---
const SCREEN_LIFECYCLE = {
  menu: {
    onEnter(prev) {
      menuLock = false;
      const el = $id('menu');
      if (el) {
        delete el.dataset.phase;
        el.classList.remove('hl-single', 'hl-netp');
      }
      document.body.classList.remove('menu-handoff');
      for (const b of document.querySelectorAll('#menu .mcard.pressed')) b.classList.remove('pressed');
      menuCam.tx = 0; menuCam.tz = 1;
      if (typeof renderHome === 'function') renderHome();
      if (typeof setMenuHero === 'function' && typeof menuHeroPick === 'function') setMenuHero(menuHeroPick());
      const play = !menuEntered || prev === null;
      if (el) {
        if (play && typeof prefersReduced === 'function' && !prefersReduced()) {
          delete el.dataset.enter;
          if (!menuEntered) el.dataset.enter = 'run';
          else requestAnimationFrame(() => requestAnimationFrame(() => { if (el.classList.contains('on')) el.dataset.enter = 'run'; }));
        } else delete el.dataset.enter;
      }
      menuEntered = true;
    },
    onLeave() {
      if (typeof heroPickShow === 'function') heroPickShow(false);
    }
  },
  single: {
    onEnter() {
      if ($id('modal2v2') && $id('modal2v2').classList.contains('hidden')) levelBarTo(null);
      if (typeof singleSec === 'function') singleSec(currentSingleTab || 'cpu');
    },
    onLeave() {
      const infoCard = $id('xiwuInfoCard');
      if (infoCard) infoCard.hidden = true;
    }
  },
  netp: {
    onEnter() { if (typeof renderLobby === 'function') renderLobby(); }
  },
  codex: {
    onEnter() {
      if ($id('cxTabs') && !$id('cxTabs').children.length && typeof openCodex === 'function') openCodex();
    }
  },
  settings: {
    onEnter() {
      const setRp = $id('setReplays');
      if (setRp) setRp.hidden = settingsBack !== 'menu';
    },
    onLeave() {
      if (typeof cancelKeyRebind === 'function') cancelKeyRebind();
    }
  },
  acc: {
    onEnter() { if (typeof renderAccPage === 'function') renderAccPage(); }
  },
  bp: {
    onLeave() {
      if (typeof bpFinishTimer !== 'undefined' && bpFinishTimer) { clearTimeout(bpFinishTimer); bpFinishTimer = null; }
      BP = null; watch2v2Bp = null;
    }
  },
  replays: {
    onLeave() {
      const rpCodeBox = $id('rpCodeBox');
      if (rpCodeBox) rpCodeBox.classList.add('hidden');
    }
  },
  tournament: {
    onLeave(next) {
      const tourImportBox = $id('tourImportBox');
      if (tourImportBox) tourImportBox.classList.add('hidden');
      if (next !== null && typeof tourCancelAuto === 'function') tourCancelAuto();
    }
  },
  pause: {
    onEnter() {
      clearAllHumanInputs();
    },
    onLeave(next) {
      if (next === null && M.mode === 'train') {
        if (typeof trainUiSync === 'function') try { trainUiSync(); } catch (e) {}
        else {
          for (const hid of ['dummyBarBtn', 'trainLab', 'trainInspect']) {
            const el = $id(hid);
            if (el) el.classList.remove('hidden');
          }
        }
      }
    }
  }
};

// --- Internal Helpers ---
function showScreen(id) {
  if (!menuTransitionCompleting && currentScreen === 'menu' && id !== 'menu' && document.body.classList.contains('menu-handoff')) {
    const mEl = $id('menu');
    if (mEl) delete mEl.dataset.phase;
    document.body.classList.remove('menu-handoff');
    menuLock = false;
  }
  menuTransition++;
  const prev = currentScreen;
  if (prev && prev !== id && SCREEN_LIFECYCLE[prev] && SCREEN_LIFECYCLE[prev].onLeave) {
    try { SCREEN_LIFECYCLE[prev].onLeave(id); } catch (e) {}
  }
  currentScreen = id;
  for (const s of SCREEN_IDS) {
    const el = document.getElementById(s);
    if (el) el.classList.toggle('on', s === id);
  }
  if (id && $id(id)) $id(id).classList.add('scr-seen');
  if (id !== 'settings' && typeof cancelKeyRebind === 'function') cancelKeyRebind();
  cleanupTransientOverlays(id);

  const inMatchOverlay = isInMatchOverlayScreen(id);
  const nav = !!(id && typeof NAV_SCREENS !== 'undefined' && NAV_SCREENS.includes(id) && !inMatchOverlay);
  const topNavEl = $id('topNav');
  if (topNavEl) topNavEl.classList.toggle('hidden', !nav);
  document.body.classList.toggle('has-nav', nav);
  if (document.documentElement) document.documentElement.classList.toggle('boot-en', false);
  const accBarEl = $id('accBar');
  if (accBarEl) accBarEl.classList.toggle('hidden', nav || !MENU_SCREENS.includes(id) || inMatchOverlay);
  if (nav) {
    for (const b of document.querySelectorAll('#topNav .tn-tabs [data-nav]')) b.classList.toggle('sel', b.dataset.nav === id);
    for (const g of document.querySelectorAll('#topNav .tn-group')) { const gb = g.querySelector('.tn-gbtn'); if (gb) gb.classList.toggle('tn-has-sel', !!g.querySelector(`[data-nav="${id}"]`)); }
    if (typeof renderTopNav === 'function') renderTopNav();
  }

  if (id && SCREEN_LIFECYCLE[id] && SCREEN_LIFECYCLE[id].onEnter) {
    try { SCREEN_LIFECYCLE[id].onEnter(prev); } catch (e) {}
  }
  if (typeof bastionSyncHUD === 'function') {
    try { bastionSyncHUD(); } catch (e) {}
  }
  if (!id) {
    if (typeof refocusGame === 'function') refocusGame();
  } else {
    const ae = document.activeElement;
    if (ae && typeof ae.closest === 'function' && !ae.closest('#' + id)) {
      try { ae.blur(); } catch (e) {}
    }
  }
}
function selectMode(mode) {
  pickMode = mode;
  if (mode === 'net') { menuCam.tx = MENU_SPOT.netp; menuCam.tz = 1.9; showScreen('netp'); }
}

// --- Constants & State ---
const AI_LEVEL_KEY = 'renying-ai-level', AI_LEVEL_IDS = ['easy', 'normal', 'hard', 'impossible', 'god'];
const AI_LEVEL_MODES = ['cpu', 'tag3', 'chaos', 'mayhem', 'maps', '2v2', 'bastion'];

// --- Internal Helpers ---
function setPickLevel(lv, save = true) {
  if (!AI_LEVEL_IDS.includes(lv)) return;
  pickLevel = lv;
  if (save) try { localStorage.setItem(AI_LEVEL_KEY, lv); } catch (e) {}
  for (const x of document.querySelectorAll('#levels button[data-lv]')) { const on = x.dataset.lv === lv; x.classList.toggle('sel', on); x.setAttribute('aria-pressed', on); }
  updateAIBrief();
  if (typeof updateXiwuSummary === 'function') updateXiwuSummary();
}
function loadPickLevel() {
  let lv = null;
  try { lv = localStorage.getItem(AI_LEVEL_KEY); } catch (e) {}
  if (AI_LEVEL_IDS.includes(lv)) return setPickLevel(lv, false);
  let t = -1; lv = null;
  for (const r of rpList()) {
    const m = r && (r.meta || r);
    if (m && AI_LEVEL_MODES.includes(m.mode) && AI_LEVEL_IDS.includes(m.level) && (+m.t || 0) > t) { t = +m.t || 0; lv = m.level; }
  }
  setPickLevel(lv || 'normal', !!lv);
}

// --- Module Execution ---
for (const k of ['tag3Level', 'chaosLevel', 'mayhemLevel', 'mapsLevel', 'm2Level']) Object.defineProperty(globalThis, k, { get: () => pickLevel, set: v => setPickLevel(v), configurable: true });

// --- Internal Helpers ---
function levelBarTo(host) {
  const bar = $id('levels'), home = $id('aiLvBar'); if (!bar || !home) return;
  const to = host || home;
  if (bar.parentNode !== to) to.appendChild(bar);
}

// --- Constants & State ---
const levelsEl = document.getElementById('levels');

// --- Module Execution ---
if (levelsEl) {
  levelsEl.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !b.dataset.lv) return;
    setPickLevel(b.dataset.lv);
    SFX.slice();
  });
}
loadPickLevel();

// --- Constants & State ---
const xiwuCatTabsEl = document.getElementById('xiwuCatTabs');

// --- Module Execution ---
if (xiwuCatTabsEl) {
  xiwuCatTabsEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-cat]');
    if (!b) return;
    SFX.slice();
    const cat = b.dataset.cat;
    if (cat === 'combat') {
      const isCombat = ['cpu', 'tag3', 'watch2v2', 'cuju', 'koth', 'party', 'tournament', 'chaos', 'mayhem'].includes(currentSingleTab);
      singleSec(isCombat ? currentSingleTab : 'cpu');
    } else if (cat === 'large') {
      singleSec(XIWU_LARGE_MODES.includes(currentSingleTab) ? currentSingleTab : 'melee');
    } else if (cat === 'training') {
      singleSec('train');
    } else if (cat === 'story') {
      const isStory = ['stage', 'saga', 'tower'].includes(currentSingleTab);
      singleSec(isStory ? currentSingleTab : 'stage');
    }
  });
}

// --- Constants & State ---
const xiwuMutatorEl = $id('mutatorPills');

// --- Module Execution ---
if (xiwuMutatorEl) xiwuMutatorEl.addEventListener('click', e => {
  const b = e.target.closest('button[data-mut]'); if (!b) return;
  SFX.slice();
  teamMutator = b.dataset.mut === 'mayhem' ? 'mayhem' : 'normal';
  singleSec(currentSingleTab || 'cpu');
});

// --- Constants & State ---
const singleTabsEl = document.getElementById('singleTabs');

// --- Module Execution ---
if (singleTabsEl) {
  singleTabsEl.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    SFX.slice();
    if (b.dataset.act === 'world') { openWorldModal(); return; }
    if (b.dataset.act === 'rouge') { openRougeModal(); return; }
    if (b.dataset.act === 'netp') { navTo('netp'); return; }
    if (!b.dataset.tab) return;
    singleSec(b.dataset.tab);
    if (b.dataset.tab === 'watch2v2') render2v2Inline();
    const pane = document.querySelector(`#single [data-sec~="${b.dataset.tab}"]`);
    if (pane && pane.scrollIntoView) try { pane.scrollIntoView({ block: 'nearest', behavior: prefersReduced() ? 'auto' : 'smooth' }); } catch (err) {}
  });
}

// --- Constants & State ---
const taskTabsEl = document.getElementById('taskTabs');

// --- Module Execution ---
if (taskTabsEl) {
  taskTabsEl.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.ttab) return;
    const ttab = b.dataset.ttab;
    for (const btn of document.querySelectorAll('#taskTabs button')) btn.classList.toggle('sel', btn === b);
    if ($id('taskTabQuests')) $id('taskTabQuests').style.display = ttab === 'quests' ? '' : 'none';
    if ($id('taskTabRedeem')) $id('taskTabRedeem').style.display = ttab === 'redeem' ? '' : 'none';
    if ($id('taskTabGuide')) $id('taskTabGuide').style.display = ttab === 'guide' ? '' : 'none';
    const scr = $id('tasks');
    if (scr) scr.scrollTop = 0;
    SFX.slice();
  });
}

