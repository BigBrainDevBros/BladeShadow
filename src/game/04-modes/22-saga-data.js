/** @module src/game/04-modes/22-saga-data.js — 22 Saga Data module. */

const SAGA = Object.fromEntries(HEROES.map(x => [x.id, x.saga]));
