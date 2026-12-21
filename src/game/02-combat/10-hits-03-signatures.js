/** @module src/game/02-combat/10-hits-03-signatures.js — 10 Hits 03 Signatures module. */

const ARMOR_PERK_DEFAULT = { meter: 2.5, cd: 0.4 };
const ARMOR_PERK = {
  tieshan: { meter: 2.5, cd: 0.7 },             // 铁山：借力打力，技能转得最快
  xuanwu: { meter: 1.0, guard: 16, reflect: 10 }, // 玄武：玄甲反震，补架势并反震近身攻击者
};
function armorPerk(def, att) {
  if (!def || !def.ch || (def.ch.passive !== 'armor' && def.ch.passive !== 'shell')) return;
  const p = ARMOR_PERK[def.ch.id] || ARMOR_PERK_DEFAULT;
  if (p.meter) def.meter = Math.min(100, def.meter + p.meter);
  if (p.cd) { def.skillCD = Math.max(0, def.skillCD - p.cd); def.skill2CD = Math.max(0, def.skill2CD - p.cd); }
  if (p.guard && def.guard !== undefined) def.guard = Math.min(def.maxGuard, def.guard + p.guard);
  if (p.reflect && att && att !== def && att.hp > 1 && Math.abs(att.x - def.x) <= 175) {
    att.hp = Math.max(1, att.hp - p.reflect);
    att.vx = Math.sign(att.x - def.x || -def.face) * 210;
    if (!RESIM) addP({ type: 'text', text: `反震 -${p.reflect}`, x: att.x, y: att.y - 110, life: 0.6, max: 0.6, rgb: '140,212,140' });
  }
  if (!RESIM) ring(def.x, def.y - 60, 90, def.look && def.look.slash ? def.look.slash : '255,200,120', 0.25);
}
