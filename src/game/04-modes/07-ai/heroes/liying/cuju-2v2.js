/** @module src/game/04-modes/07-ai/heroes/liying/cuju-2v2.js — Cuju 2v2 module. */

registerHeroAI('liying', 'cuju', '2v2', {
  useSkills(ctrl, me, b, d, ballFront) {
    if (me.skillCD <= 0 && (!me.clones || me.clones.length < 3) && Math.random() < ctrl.L.skillP * 1.5) {
      ctrl.press('skill');
      return true;
    }
    if (me.skill2CD <= 0 && me.clones && me.clones.length > 0 && ballFront < -80 && Math.random() < ctrl.L.skillP) {
      ctrl.press('skill2');
      return true;
    }
    return false;
  },
});
