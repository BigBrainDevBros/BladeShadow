/** @module src/game/02-combat/03-skills/xuanwu.js — Xuanwu module. */

Object.assign(SKILLS, {
  shellbash: { name: '玄甲冲撞', cd: 6, nofric: true, desc: '身披玄甲霸体持盾向前猛冲，反弹正面飞行道具、撞飞敌军并重创架势。',
    start(f) { f.vx = 0; f.armorT = 0.42; f.armorHits = 2; f.hitTargets = []; },
    update(f, foe) {
      if (f.skPh === 0 && f.t >= 0.1) { f.skPh = 1; f.t = 0; f.vx = 1080 * f.face; f.hitDone = false; f.hitTargets = []; SFX.dash(); }
      if (f.skPh === 1) {
        for (const p of projs) {
          if (p && !p.dead && !p.ult && !p.groundOnly && p.owner !== f.idx && Math.abs(p.x - (f.x + f.face * 48)) < 64 && Math.abs(p.y - (f.y - 58)) < 76) {
            p.owner = f.idx; p.vx = f.face * Math.max(680, Math.abs(p.vx || 680) * 1.1); p.hitAt = {};
            if (!RESIM) { ring(p.x, p.y, 48, '140,212,140', 0.22); SFX.block(); }
          }
        }
        strike(f, foe, { box: [-16, -112, 108, 0], dmg: 54, kb: [380, -240], stun: 0.5, hs: 0.12, knock: true, guardDamage: 34 });
        if (f.t >= 0.24) { f.skPh = 2; f.t = 0; f.vx *= 0.2; }
      }
      if (f.skPh === 2 && f.t >= 0.25) toNeutral(f);
    },
    pose: f => f.skPh === 0 ? ['ts_shoulder', 26] : f.skPh === 1 ? ['bs_l2a', 52] : ['idle', 14],
    ai: (me, foe, d) => d > 95 && d < 310 },
  earthfort: { name: '镇岳壁垒', cd: 7, desc: '重盾顿地唤出玄甲壁垒，获得持久霸体与架势回复，并掀起震波挑空近敌。',
    start(f) { f.vx = 0; f.armorT = 0.82; f.armorHits = 2; f.hitTargets = []; },
    update(f, foe) {
      if (f.skPh === 0 && f.t >= 0.16) {
        f.skPh = 1; f.t = 0; f.hitDone = false; f.hitTargets = []; SFX.thud(); shake = Math.max(shake, 10);
        f.guard = Math.min(f.maxGuard || 100, (f.guard || 0) + 35);
        if (!RESIM) ring(f.x, f.y - 8, 155, '140,212,140', 0.44);
        strike(f, foe, { box: [-140, -118, 140, 12], dmg: 52, kb: [260, -580], stun: 0.52, hs: 0.13, launch: true, guardDamage: 36 });
        spawnProj(f, { kind: 'quake', x: f.x + f.face * 72, y: f.y - 12, groundY: f.y, vx: f.face * 540, w: 68, h: 48, life: 0.45, dmg: 26, kb: [160, -340], stun: 0.36, hs: 0.06, guardDamage: 22, groundOnly: true });
      }
      if (f.skPh === 1 && f.t >= 0.32) toNeutral(f);
    },
    pose: f => f.skPh === 0 ? ['ts_lift', 24] : ['ts_slam', 52],
    ai: (me, foe, d) => d < 190 },
});
