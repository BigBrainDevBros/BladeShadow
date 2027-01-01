/** @module src/game/05-ui/19-progress-02-profile.js — 19 Progress 02 Profile module. */

// --- Constants & State ---
const PROF = {
  loaded: false,
  guest: true,
  ink: 500,
  owned: ['qingfeng'],
  frags: {},
  pity: 0,
  welfare: 1,
  tutorial: 0,
  rank: null,
  rotation: getWeeklyRotation(),
  daily: [],
  weekly: [],
  skins: [],
  equip: {},
  spity: 0,
  netWins: 0,
  netLosses: 0,
  online10Unlocked: false
};
const MSTAT = { maxcombo: 0, ults: 0 };

// --- Internal Helpers ---
function toast(t, sec) { const el = $id('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.tm); toast.tm = setTimeout(() => el.classList.remove('on'), (sec || 2.6) * 1000); }
function ownsHero(id) { return CHARS.some(c => c.id === id); }
function heroesFree() { return true; }
function availList() {
  if (OFFLINE_BUILD || heroesFree()) return CHARS.map((c, i) => i);
  const ok = new Set([...(PROF.owned || ['qingfeng']), ...(PROF.rotation || [])]);
  return CHARS.map((c, i) => i).filter(i => ok.has(CHARS[i].id));
}
function skinLook(ci, skin) {
  const sk = SKINS[skin];
  const ok = sk && sk.char === CHARS[ci].id;
  const it = ok && window.ArmoryCore && ArmoryCore.ITEM[skin];
  const baseDeco = (typeof HERO_BASE_DECO !== 'undefined' && HERO_BASE_DECO[CHARS[ci].id]) || null;
  const deco = (baseDeco || (ok && sk.deco)) ? { ...(baseDeco || {}), ...(ok && sk.deco ? sk.deco : {}) } : null;
  return { ...CHARS[ci].look, ...(ok ? sk.look : {}), name: CHARS[ci].name, legend: !!(ok && sk.rarity === 'legend'), deco, fx: ok ? sk.fx || null : null, tier: it ? it.tier : '' };
}
function skinSkillName(fOrKey, slot) {
  const skKey = typeof fOrKey === 'string' ? fOrKey : (fOrKey && fOrKey.skinKey);
  const sk = skKey && SKINS[skKey];
  if (!sk || !sk.skillNames) return '';
  return slot === 2 ? (sk.skillNames.ranged || '') : (sk.skillNames.skill || '');
}
function skinUltName(fOrKey) {
  const skKey = typeof fOrKey === 'string' ? fOrKey : (fOrKey && fOrKey.skinKey);
  const sk = skKey && SKINS[skKey];
  return (sk && sk.skillNames && sk.skillNames.ult) || '';
}
function bbDevUnlockAll() {
  try {
    const d = typeof window !== 'undefined' && window.BB && window.BB.dev;
    if (!d) return false;
    return typeof d.isUnlockAllActive === 'function' ? !!d.isUnlockAllActive() : !!(typeof d.isAuthorized === 'function' && d.isAuthorized());
  } catch (e) { return false; }
}
function freeSkinEvent(now = Date.now()) { return now >= FREE_SKIN_EVENT.start && now < FREE_SKIN_EVENT.end; }
function freeSkinDaysLeft() { return Math.max(0, Math.ceil((FREE_SKIN_EVENT.end - Date.now()) / 86400e3)); }
function skinOwned(k) { return !k || (PROF.skins || []).includes(k) || OFFLINE_BUILD || bbDevUnlockAll() || (freeSkinEvent() && !(SKINS[k] && SKINS[k].cs)); }
function bestSkin(id) {
  let best = '', bw = 0;
  for (const [k, v] of Object.entries(SKINS)) {
    if (v.char !== id || !skinOwned(k)) continue;
    const w = skinWeight(k);
    if (w > bw) {
      bw = w;
      best = k;
    }
  }
  return best;
}
function mySkin(id) {
  let eq = PROF.equip;
  if (!eq || typeof eq !== 'object') {
    try { eq = PROF.equip = JSON.parse(localStorage.getItem('renying-equip') || '{}'); } catch (e) { eq = {}; }
  }
  const k = eq[id];
  if (k && (skinOwned(k) || (SKINS && SKINS[k]))) return k;
  return SETTINGS.autoSkin !== false && !(id in eq && k === '') ? bestSkin(id) : '';
}
function mySkinMap() { const m = {}; for (const c of CHARS) { const k = mySkin(c.id); if (k) m[c.id] = k; } return m; }

// --- Module Execution ---
if (typeof window !== 'undefined') { window.skinLook = skinLook; window.mySkin = mySkin; window.skinSkillName = skinSkillName; window.skinUltName = skinUltName; }

// --- Internal Helpers ---
function applySkins() {
  for (const f of allFighters()) {
    let k = '';
    if (M.mode === 'net') {
      k = f.idx === localIdx() ? mySkin(f.ch.id) : ((NET.peerSkins || {})[f.ch.id] || '');
    } else if (M.mode === 'replay') {
      k = (REPLAY.m && REPLAY.m.skins && REPLAY.m.skins[f.idx]) || mySkin(f.ch.id);
    } else if (M.mode === 'watch2v2') {
      k = mySkin(f.ch.id);
      if (!k) {
        const charSkins = Object.keys(SKINS).filter(sk => SKINS[sk].char === f.ch.id);
        if (charSkins.length) k = charSkins[(f.idx + f.chIdx) % charSkins.length];
      }
    } else {
      k = mySkin(f.ch.id);
    }
    if (!f.dummy) f.look = skinLook(f.chIdx, k);
    f.skinKey = f.dummy ? '' : k;
    const skMeta = f.skinKey && typeof SKINS !== 'undefined' && SKINS[f.skinKey];
    f.relicStanceUnlocked = !!(skMeta && skMeta.heirloom) || !!(f.look && f.look.deco && f.look.deco.transform === 'heirloom');
    if (!f.relicStanceUnlocked) {
      f.relicStance = 0; f.relicStanceT = 0; f.relicStanceCd = 0; f.relicCounterT = 0;
    } else if (f.relicStance !== 1 && f.relicStance !== 2) {
      f.relicStance = 1;
    }
  }
  pickScene();
}

// --- Module Execution ---
if (typeof window !== 'undefined') window.applySkins = applySkins;

// --- Internal Helpers ---
function flagsKey() { return 'renying-flags-' + (curName() || 'guest'); }
function loadFlags() { try { return JSON.parse(localStorage.getItem(flagsKey()) || '{}') || {}; } catch (e) { return {}; } }
function saveFlag(k, v) { const fl = loadFlags(); fl[k] = v; try { localStorage.setItem(flagsKey(), JSON.stringify(fl)); } catch (e) {} }
function applyProfile(p, opts) {
  if (!p) return;
  if (p.guest) {
    PROF.guest = true;
    if (p.rotation) PROF.rotation = p.rotation;
    if (p.rates) PROF.rates = p.rates;
    if (opts && opts.reset) {
      Object.assign(PROF, {
        ink: p.ink !== undefined ? p.ink : 500,
        owned: Array.isArray(p.owned) && p.owned.length ? p.owned : ['qingfeng'],
        frags: p.frags || {},
        pity: p.pity || 0,
        spity: p.spity || 0,
        skins: Array.isArray(p.skins) ? p.skins : [],
        equip: p.equip || {},
        netWins: p.netWins || 0,
        netLosses: p.netLosses || 0,
        welfare: 1,
        rank: null,
        daily: [],
        weekly: []
      });
    }
  } else {
    const saga0 = PROF.saga;
    Object.assign(PROF, p);
    PROF.guest = OFFLINE_BUILD ? false : !(window.CloudSave && CloudSave.getUser && CloudSave.getUser());
    if (saga0) PROF.saga = sagaMerge(saga0, p.saga);
  }
  PROF.loaded = true;
  if (!PROF.guest && p.stageStars && typeof p.stageStars === 'object') {   // 关卡星跟着账号走：取云存档和本机（退出时已清空）两边较高的
    for (const [k, v] of Object.entries(p.stageStars)) STAGE_STARS[k] = Math.max(STAGE_STARS[k] || 0, Math.floor(+v || 0));
    PROF.stageStars = STAGE_STARS;
    try { localStorage.setItem('renying-stage', JSON.stringify(STAGE_STARS)); } catch (e) {}
  }
  { const fl = loadFlags();
    if (fl.codes) PROF.redeemedCodes = Array.from(new Set([...(PROF.redeemedCodes || []), ...fl.codes]));
    if (fl.tutorial && !PROF.guest) PROF.tutorial = 1;
  }
  if (PROF.guest && (PROF.redeemedCodes || []).includes('ZODIAC2026STAR')) {   // 作废的星座码：游客以前领到的装束只记在本机皮肤里，收回
    const zod = new Set(getZodiacSkinKeys());
    PROF.skins = (PROF.skins || []).filter(k => !zod.has(k));
  }
  if (!OFFLINE_BUILD && !bbDevUnlockAll() && !freeSkinEvent() && PROF.equip) {
    const ownedSkins = new Set(PROF.skins || []);
    for (const [cid, sk] of Object.entries(PROF.equip)) {
      if (sk && !ownedSkins.has(sk)) delete PROF.equip[cid];
    }
  }
  renderAcc(); updateTutBtn();
  if (!PROF.guest && typeof qfxBest === 'function') { const qb = qfxBest(); if (qb > (PROF.qfx || 0)) PROF.qfx = qb; }
  const eq = JSON.stringify(PROF.equip || {});
  if (eq !== applyProfile.eq) {
    applyProfile.eq = eq;
    if (PORTRAITS.length) { PORTRAITS.length = 0; ensurePortraits(); }
    applySkins();
    if (typeof renderTower === 'function') renderTower();
    if (typeof renderChaos === 'function') renderChaos();
    if (typeof renderTag3 === 'function') renderTag3();
  }
  for (const el of document.querySelectorAll('.gInk')) el.textContent = PROF.ink;
  if ($id('tasks').classList.contains('on')) renderTasks();
  if ($id('netp').classList.contains('on')) renderRankLine();
  if ($id('menu').classList.contains('on') && typeof setMenuHero === 'function') setMenuHero(menuHeroPick());
  if ($id('menu').classList.contains('on')) compMaybe();
}
