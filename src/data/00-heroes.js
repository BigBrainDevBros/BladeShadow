/** @module src/data/00-heroes.js — 00 Heroes module. */

const HEROES = [];
function defHero(h) {
  h.char = { id: h.id, ...h.char, cancel: { ...CANCEL, ...(h.char && h.char.cancel) } };
  h.forest = { hero: h.id, heroName: h.char.name, ...h.forest };
  HEROES.push(h);
}
