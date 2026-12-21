/** @module src/game/04-modes/07-ai/heroes/cixian/cuju-1v1.js — Cuju 1v1 module. */

registerHeroAI('cixian', 'cuju', '*', {
  useSkills(ctrl, me, b, d, ballFront) {
    const dist = Math.hypot(b.x - me.x, b.y - (me.y - 50));
    if (me.pol < 0 && me.skill2CD <= 0 && dist > 160 && dist < 560 && Math.random() < ctrl.L.skillP * 2) {
      ctrl.press('skill2');
      return true;
    }
    if (me.pol > 0 && me.skill2CD <= 0 && ballFront > 0 && ballFront < 150 && Math.random() < ctrl.L.skillP * 2) {
      ctrl.held.aim = d;
      ctrl.press('skill2');
      return true;
    }
    if (me.pol > 0 && dist > 300 && me.skillCD <= 0 && Math.random() < ctrl.L.skillP) {
      ctrl.press('skill');
      return true;
    }
    return false;
  },
});
