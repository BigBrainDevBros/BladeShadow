/** @module src/game/05-ui/20-touch.js — 20 Touch module (reactive hybrid modality + Pointer Events). */

// --- Constants & State ---
const TUI = { stick: null, stickUp: false, stickDown: false, jumpHeld: false, wired: false };

function isTouchActive() {
  if (typeof window !== 'undefined' && window.BB && window.BB.env && typeof window.BB.env.isTouch === 'function') {
    return window.BB.env.isTouch();
  }
  return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
}
let TOUCH = isTouchActive();

// --- Internal Helpers ---
function touchHeldJump() { human[0].held.jump = TUI.stickUp || TUI.jumpHeld; }
function touchUIUpdate() {
  const on = isTouchActive();
  TOUCH = on;
  if (on && !TUI.wired) enableTouchControls();
  document.body.classList.toggle('touchdev', on);
  if (!on) {
    document.documentElement.classList.remove('touch-game-active');
    document.body.classList.remove('touch-game-active');
    $id('touchUI').classList.add('hidden');
    return;
  }
  const inFight = ['cpu', 'pvp', 'net', 'train', 'tag3', '2v2', 'watch2v2', 'tower', 'chaos', 'mayhem', 'maps', 'cuju', 'saga', 'raid'].includes(M.mode) && !paused && !document.querySelector('.scr.on');
  document.documentElement.classList.toggle('touch-game-active', inFight);
  document.body.classList.toggle('touch-game-active', inFight);
  $id('touchUI').classList.toggle('hidden', !inFight);
  if (!inFight) return;
  const me = [A, B][localIdx()];
  document.querySelector('.tult').classList.toggle('ready', !!me && me.meter >= 100);
  $id('tPause').classList.toggle('hidden', M.mode === 'net');
  $id('tDummy').classList.toggle('hidden', !(M.mode === 'train' && !FOREST.on && !TUT));
}

function enableTouchControls() {
  if (TUI.wired) return;
  TUI.wired = true;
  document.body.classList.add('touchdev');
  const preventGameplayZoom = e => {
    if (document.body.classList.contains('touch-game-active')) e.preventDefault();
  };
  document.addEventListener('touchmove', e => {
    if (e.touches.length > 1) preventGameplayZoom(e);
  }, { capture: true, passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend'])
    window.addEventListener(type, preventGameplayZoom, { passive: false });
  for (const b of document.querySelectorAll('#touchUI [data-a]')) {
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); initAudio(); haptic(12); try { b.setPointerCapture(e.pointerId); } catch (err) {} b.classList.add('on');
      const c = human[0], a = b.dataset.a;
      if (typeof secretNoteHumanInput === 'function') secretNoteHumanInput(a, true);
      if (a === 'atk') { c.held.atk = true; c.atkT = clock; c.press('light'); }
      else if (a === 'jump') { TUI.jumpHeld = true; touchHeldJump(); c.press('jump'); }
      else if (a === 'skill2') { if (c.held.atk) { c.atkT = clock + 1e6; delete c.buf.light; } c.press('skill2'); }
      else c.press(a);
    });
    const up = () => {
      b.classList.remove('on'); const c = human[0], a = b.dataset.a;
      if (typeof secretNoteHumanInput === 'function') secretNoteHumanInput(a, false);
      if (a === 'atk') c.held.atk = false;
      if (a === 'jump') { TUI.jumpHeld = false; touchHeldJump(); }
    };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }
  const st = $id('tStick'), kn = $id('tKnob');
  const move = e => {
    const r = st.getBoundingClientRect(), R0 = r.width / 2;
    let dx = e.clientX - (r.left + R0), dy = e.clientY - (r.top + R0); const l = Math.hypot(dx, dy);
    if (l > R0) { dx *= R0 / l; dy *= R0 / l; }
    kn.style.transform = `translate(${dx}px, ${dy}px)`;
    const nx = dx / R0, ny = dy / R0, h = human[0].held;
    h.left = nx < -0.35; h.right = nx > 0.35; if (h.left) h.aim = -1; if (h.right) h.aim = 1;
    const downNow = ny > 0.55 && Math.abs(nx) < 0.8;
    if (downNow && !TUI.stickDown) human[0].tapDown();
    h.down = downNow; TUI.stickDown = downNow;
    const upNow = ny < -0.6 && Math.abs(nx) < 0.8;
    if (upNow && !TUI.stickUp) human[0].press('jump');
    TUI.stickUp = upNow; touchHeldJump();
    if (typeof secretNoteHumanInput === 'function') {
      secretNoteHumanInput('left', h.left);
      secretNoteHumanInput('right', h.right);
      secretNoteHumanInput('down', h.down);
      secretNoteHumanInput('jump', h.jump);
    }
  };
  st.addEventListener('pointerdown', e => { e.preventDefault(); initAudio(); TUI.stick = e.pointerId; try { st.setPointerCapture(e.pointerId); } catch (err) {} move(e); });
  st.addEventListener('pointermove', e => { if (e.pointerId === TUI.stick) move(e); });
  const end = e => {
    if (e.pointerId !== TUI.stick) return;
    TUI.stick = null; kn.style.transform = '';
    const h = human[0].held; h.left = h.right = h.down = false; TUI.stickUp = false; TUI.stickDown = false; touchHeldJump();
    if (typeof secretNoteHumanInput === 'function') {
      secretNoteHumanInput('left', false); secretNoteHumanInput('right', false); secretNoteHumanInput('down', false); secretNoteHumanInput('jump', false);
    }
  };
  st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  $id('tPause').addEventListener('click', () => { if (M.mode !== 'net' && M.phase !== 'end') { paused = true; showScreen('pause'); } });
  $id('tDummy').addEventListener('click', () => dummyBarShow(true));
  document.addEventListener('touchstart', () => initAudio(), { passive: true });

  // Flick up from attack/skill button when Ultimate meter is full to cast Ultimate
  for (const sel of ['#touchUI [data-a="atk"]', '#touchUI [data-a="skill1"]', '#touchUI [data-a="skill2"]']) {
    const btn = document.querySelector(sel);
    if (!btn) continue;
    let y0 = null;
    btn.addEventListener('pointerdown', e => { y0 = e.clientY; }, { passive: true });
    btn.addEventListener('pointermove', e => {
      if (y0 === null) return;
      if (y0 - e.clientY > 42) {
        y0 = null;
        const me = [A, B][localIdx()];
        if (me && me.meter >= 100) { haptic(18); human[0].press('ult'); }
      }
    }, { passive: true });
    const clr = () => { y0 = null; };
    btn.addEventListener('pointerup', clr, { passive: true });
    btn.addEventListener('pointercancel', clr, { passive: true });
  }

  // Right-half horizontal flick on canvas triggers directional dodge during active fights (Pointer Events)
  const cv = $id('c');
  if (cv) {
    let flick = null;
    cv.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || !document.body.classList.contains('touch-game-active') || e.isPrimary === false) return;
      if (e.clientX > window.innerWidth * 0.45) flick = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
    }, { passive: true });
    const endFlick = e => {
      if (!flick || e.pointerId !== flick.id) return;
      const dx = e.clientX - flick.x, dy = e.clientY - flick.y, dt = Date.now() - flick.t;
      flick = null;
      if (dt < 240 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        human[0].held.aim = dx > 0 ? 1 : -1;
        haptic(10);
        human[0].press('dodge');
      }
    };
    cv.addEventListener('pointerup', endFlick, { passive: true });
    cv.addEventListener('pointercancel', () => { flick = null; }, { passive: true });
  }
}

// --- Module Execution ---
if (isTouchActive()) enableTouchControls();
if (typeof window !== 'undefined' && window.BB && window.BB.env && typeof window.BB.env.onChange === 'function') {
  window.BB.env.onChange(touchUIUpdate);
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('bb:core-ready', () => {
    if (window.BB && window.BB.env && typeof window.BB.env.onChange === 'function') {
      window.BB.env.onChange(touchUIUpdate);
    }
    touchUIUpdate();
  });
}
