Object.assign(ULTS, {
  // ---- 牙猎 · 大招 E：深渊巨口（abyssmaw） ----
  // 牙猎扑到对手身前，脚下张开一张巨口合拢一咬：重创对手（无视格挡），造成多少伤害就回多少气血（leech: 1）。
  abyssmaw: { name: '深渊巨口', desc: '扑向 420 像素内的对手，召出深渊巨口一口咬下（140 伤害，无视格挡），造成多少伤害就回复多少气血。',
    begin(f, foe) {
      f.sp = 'lunge'; f.spN = 0; f.spPose = 'qf_charge'; f.invul = 0.45; f.vx = 0; f.hitDone = false;
      // 对手在 420 像素内才扑过去咬；再远就在身前 180 像素处咬空
      f.mawChase = Math.abs(foe.x - f.x) <= 420 && Math.abs(foe.y - f.y) < 220 ? 1 : 0;
      f.mawX = f.mawChase ? clamp(foe.x, WALL, STAGE_W - WALL) : clamp(f.x + f.face * 180, WALL, STAGE_W - WALL);
      f.mawY = f.mawChase ? (foe.onGround() ? gndY(foe) : foe.y) : f.y;
      if (!RESIM) { ring(f.x, f.y - 50, 120, f.look.slash, 0.35); SFX.superOn(); }
    },
    update(f, foe) {
      if (f.sp === 'lunge') {
        // 0.18 秒内扑到对手身前
        if (f.mawChase) f.mawX = clamp(foe.x, WALL, STAGE_W - WALL);
        const side = f.mawX >= f.x ? 1 : -1;
        const tx = clamp(f.mawX - side * 90, WALL, STAGE_W - WALL);
        f.x = clamp(f.x + (tx - f.x) * 0.25, WALL, STAGE_W - WALL); f.face = side; f.vx = 0;
        if (f.t >= 0.18) { f.sp = 'bite'; f.t = 0; f.spPose = 'l3a'; }
        return;
      }
      if (f.sp === 'bite') {
        if (f.spN === 0 && f.t >= 0.22) {
          f.spN = 1;
          const targets = isMulti() ? findTargetsInRadius(f, f.mawX, f.mawY - 50, 150, 140) : (Math.abs(foe.x - f.mawX) < 150 && Math.abs(foe.y - f.mawY) < 160 ? [foe] : []);
          for (let i = 0; i < targets.length; i++) {
            const tf = targets[i], mul = typeof multiTargetScale === 'function' ? multiTargetScale(i) : 1;
            applyHit(f, tf, { dmg: Math.round(140 * mul), kb: [220, -620], stun: 0.7, hs: 0.18, launch: true, unblockable: true, ult: true, noScale: true, big: true, leech: 1, dir: tf.x >= f.x ? 1 : -1 }, [tf.x, tf.y - 55]);
          }
          if (!RESIM) {
            shake = Math.max(shake, 20); flashA = 0.3; flashRGB = '255,70,90';
            ring(f.mawX, f.mawY - 50, 170, f.look.slash, 0.45); dust(f.mawX, f.mawY, 16);
            SFX.heavy(); SFX.ko();
          }
        }
        if (f.t >= 0.6) endSpecial(f);
      }
    } },
});
