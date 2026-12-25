Object.assign(ULTS, {
  // ---- 千机 · E：机轮三穿（recallball） ----
  // 傀丸不收回：飞行速度短暂提升到三倍，持续 1 秒（计时和倍率在 ironball 的 ultBoostT / ultBaseSpd 上，见 09-actions-01-projectiles.js）。
  // 三倍速期间打中算大招伤害，每名敌人最多 120 点；1 秒后速度回到发动前。
  recallball: { name: '机轮三穿', desc: '傀丸的飞行速度在 1 秒内提升到三倍，期间命中算作大招伤害，每名敌人最多受到 120 点；1 秒后恢复原速，傀丸继续留在场上。若傀丸不在场，则先召出再加速。',
    begin(f) {
      f.sp = 'cast'; f.spN = 0; f.spPose = 'fy_seal'; f.invul = 0.3; f.vx = 0; f.hitDone = false;
      let ball = projs.find(p => p.kind === 'ironball' && p.owner === f.idx && !p.dead);
      if (!ball) {
        spawnProj(f, {
          kind: 'ironball', yoyo: true, yoyoPhase: 'loop', yoyoLeg: 'out', yoyoDir: f.face,
          yoyoCycle: 0, yoyoHitAt: {}, x: f.x + f.face * 40, y: f.y - 58, vx: f.face * IRONBALL_BASE_SPD, vy: 0,
          kineticSpd: IRONBALL_BASE_SPD, kineticEnergy: 0, kineticHoldT: 0, cornerChain: 0, bounceCount: 0, lastBounceAt: -9,
          spin: f.face * 10, ang: 0,
          g: 0, w: 36, h: 36, life: 999999, dmg: 24, kb: [180, -120], stun: 0.24, hs: 0.06, guardDamage: 34, blockGuardDamage: 12,
          speedTier: 1, resting: false, unbreakable: true, pierce: true, rehit: 0.7
        });
        ball = projs.find(p => p.kind === 'ironball' && p.owner === f.idx && !p.dead);
      }
      if (ball) {
        const cur = Math.max(Number.isFinite(ball.kineticSpd) ? ball.kineticSpd : IRONBALL_BASE_SPD, Math.hypot(ball.vx || 0, ball.vy || 0));
        // 已经在三倍速里又放一次：以原来的速度为基准，不叠成九倍
        ball.ultBaseSpd = ball.ultBoostT > 0 && ball.ultBaseSpd ? ball.ultBaseSpd : clamp(cur, IRONBALL_BASE_SPD, IRONBALL_NUM_LIMIT);
        ball.ultBoostT = 1.0;
        ball.yoyoHitAt = {}; ball.yoyoUltDealt = {};
        ball.g = 0; ball.unbreakable = true;
        if (ball.yoyoPhase !== 'loop' && ball.yoyoPhase !== 'lash') { ball.yoyoPhase = 'loop'; ball.yoyoLeg = 'out'; }
        const spd = Math.min(IRONBALL_NUM_LIMIT, ball.ultBaseSpd * 3);
        ironBallSetVel(ball, ball.vx || (ball.yoyoDir || f.face || 1), ball.vy || 0, spd);
        ironBallSyncKinetic(ball, spd);
        if (!RESIM) {
          ring(ball.x, ball.y, 110, '230,210,255', 0.4); ring(ball.x, ball.y, 70, f.look.slash || '235,165,70', 0.32);
          addP({ type: 'text', text: '机轮三穿 · 三倍疾驰', x: ball.x, y: ball.y - 50, life: 0.9, max: 0.9, rgb: '255,225,120' });
        }
      }
      ring(f.x, f.y - 50, 130, '255,225,120', 0.35); SFX.superOn(); SFX.gear();
    },
    update(f) {
      if (f.t >= 0.35) endSpecial(f);
    } },
});
