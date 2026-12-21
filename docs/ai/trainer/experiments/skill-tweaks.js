/** @module docs/ai/trainer/experiments/skill-tweaks.js — Skill Tweaks module. */

(() => {
  const on = k => !window.__TWEAKS || window.__TWEAKS.includes(k);
  if (on('ink')) { const sp = spawnProj; spawnProj = function (f, o) {
    if (o.kind === 'inkblob') { const T = 0.42, G = o.g, tx = f.x + f.face * 220, ty = -60; o = { ...o, vx: (tx - o.x) / T, vy: (ty - o.y - 0.5 * G * T * T) / T }; }
    return sp.call(this, f, o); }; }
  if (on('wind')) SKILLS.windblade.cd = 4.0;
  if (on('moon')) SKILLS.moonring.cd = 4.5;
  if (on('gale')) SKILLS.gale.cd = 6.0;
  if (on('spindle')) SKILLS.spindle.cd = 5.0;
  if (on('hook')) SKILLS.hook.cd = 4.0;
  if (on('whirl')) SKILLS.whirl.cd = 5.0;
})();
