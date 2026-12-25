Object.assign(ULTS, {
  // ---- 离影 · 大招 E：万影归一（mistarray） ----
  mistarray: { name: '万影归一', desc: '场上每个雾身同时化作影子冲向对手（每个低伤害、不削架势，附加 3 层影印），冲到就散；0.3 秒后本体瞬移到对手身前补一刀（60 伤害，挑空），对手跳到半空或站在高台也追得上。没有雾身时只有本体那一刀。补刀砍中后留影冷却清零。',
    begin(f, foe) {
      f.sp = 'cast'; f.spPose = 'fy_seal'; f.invul = 0; f.spN = 0; f.vx = 0;
      // 雾身全部化作影子扑向对手（cloneDash 负责移动和命中），不再放影刃
      for (const c of (f.clones || [])) {
        c.dashT = 0.45; c.dashTg = foe.idx; c.swingT = 0; c.vx = 0;
        if (!RESIM) { smoke(c.x, (c.y || 0) - 50, 6); ring(c.x, (c.y || 0) - 55, 48, f.look.slash, 0.25); }
      }
      SFX.swing();
    },
    update(f, foe) {
      if (f.spN === 0 && f.t >= 0.3) {
        f.spN = 1;
        const side = foe.x >= f.x ? 1 : -1;
        if (!RESIM) smoke(f.x, f.y - 50, 10);
        f.x = clamp(foe.x - side * 80, WALL, STAGE_W - WALL); f.vy = 0; f.face = side;
        if (foe.onGround()) mapPutOn(f, foe.plat); else { f.y = foe.y; f.plat = -1; }   // 对手站在平台上就落到那个平台；跳起来了就追到半空，砍完自己落下
        f.snap = true; f.trail.length = 0; f.scarf = [];
        f.spPose = 'l2a'; f.hitDone = false;
        if (strike(f, foe, { box: [0, -118, 110, 0], dmg: 60, kb: [240, -720], stun: 0.5, hs: 0.12, launch: true, ult: true, unblockable: true, noScale: true })) f.skillCD = 0;   // 补刀砍中：留影冷却清零，马上能再留雾身
        SFX.slice();
      }
      if (f.t >= 0.8) endSpecial(f);
    } },
  // 磁仙：正极磁石在天上、负极磁石在地上，把对手夹成三明治（对手是中间的肉饼）
});
