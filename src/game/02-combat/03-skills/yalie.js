Object.assign(SKILLS, {
  // ---- 牙猎 · Q：飞齿（fangvolley） ----
  // 朝前方扇形投出三颗尖牙；每颗打中都把造成的伤害原样回到牙猎身上（leech: 1）
  fangvolley: { name: '飞齿', cd: 7, air: true, desc: '朝对手投出三颗尖牙（每颗 18 伤害）。尖牙命中后，从对手身上扣掉的气血会等量回到牙猎身上。',
    start(f) { f.vx = 0; },
    update(f) {
      if (f.skPh === 0 && f.t >= 0.1) {
        f.skPh = 1; SFX.slice();
        for (const a of [-0.12, 0, 0.12]) {
          spawnProj(f, {
            kind: 'fang', x: f.x + f.face * 30, y: f.y - 68,
            vx: f.face * 1250 * Math.cos(a), vy: 1250 * Math.sin(a),
            autoAim: a === 0, w: 24, h: 16, life: 0.6, dmg: 18, leech: 1,
            kb: [90, 0], stun: 0.2, hs: 0.035, launch: false
          });
        }
        if (!RESIM) ring(f.x + f.face * 30, f.y - 68, 40, f.look.slash, 0.25);
      }
      if (f.skPh === 1 && f.t >= 0.24) toNeutral(f);
    },
    pose: f => f.skPh === 0 ? ['qf_charge', 26] : ['fy_crouch', 50],
    ai: (me, foe, d) => d > 150 && d < 620 },
  // ---- 牙猎 · R（右键）：电锯横扫（sawsweep） ----
  // 锯刃贴身横扫，无视格挡；打中后 3 秒内对手一共掉 25 血，牙猎一共回 25 血（bleedT / bleedDps / bleedBy，见 09-actions-03-fighter/03-tactics-and-physics.js）
  sawsweep: { name: '电锯横扫', cd: 8, nofric: true, desc: '雷齿锯刃贴身横扫（44 伤害），无视格挡。打中后 3 秒内对手持续失去 25 点气血，牙猎持续回复 25 点气血。',
    start(f) { f.vx = 0; },
    update(f, foe) {
      if (f.skPh === 0 && f.t >= 0.12) { f.skPh = 1; f.t = 0; f.hitDone = false; f.vx = 380 * f.face; SFX.heavy(); }
      if (f.skPh === 1) {
        if (strike(f, foe, { box: [-30, -112, 125, -4], dmg: 44, kb: [260, -120], stun: 0.42, hs: 0.1, unblockable: true, skill: true })) {
          for (const e of (isMulti() ? foesOf(f) : [foe])) {
            if (!e || e.hp <= 0 || e.lastHitByIdx !== f.idx || e.lastHitByT !== clock) continue;
            e.bleedT = 3; e.bleedDps = 25 / 3; e.bleedBy = f.idx;
          }
        }
        if (!RESIM && f.t < STEP * 1.5) { ring(f.x + f.face * 50, f.y - 60, 110, f.look.slash, 0.3); for (let k = 0; k < 10; k++) addP({ type: 'spark', x: f.x + f.face * rand(20, 120), y: f.y - rand(30, 100), vx: f.face * rand(120, 380), vy: rand(-160, 60), life: 0.3, max: 0.3, rgb: k % 2 ? '255,240,140' : f.look.slash, w: 2 }); }
        if (f.t >= 0.18) { f.skPh = 2; f.t = 0; f.vx *= 0.25; }
      }
      if (f.skPh === 2 && f.t >= 0.24) toNeutral(f);
    },
    pose: f => f.skPh === 0 ? ['l2s', 30] : f.skPh === 1 ? ['l3a', 60] : ['idle', 14],
    ai: (me, foe, d) => d < 170 },
});
