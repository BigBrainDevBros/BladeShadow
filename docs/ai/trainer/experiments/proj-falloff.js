/** @module docs/ai/trainer/experiments/proj-falloff.js — Proj Falloff module. */

(() => {
  const sp = spawnProj; spawnProj = function (f, o) { return sp.call(this, f, { x0: o.x, ...o }); };
  const ah = applyHit; applyHit = function (att, def, m, pt) {
    if (m.isProj && !m.ult && m.dmg && m.x0 !== undefined) m = { ...m, dmg: m.dmg * Math.max(0.5, 1 - Math.abs(m.x - m.x0) / 100 * 0.06) };
    return ah.call(this, att, def, m, pt);
  };
})();
