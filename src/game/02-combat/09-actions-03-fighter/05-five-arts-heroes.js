// ======================= 二十侠客秘传绝式（=）与破势连携（*） =======================
// 为全部 20 位侠客注册独一无二的秘传绝式（FIVE_ARTS_SIG）与破势连携技（FIVE_ARTS_LINKS），
// 并响应燃元增幅（+ / ex）强化效果。所有判定与物理量均保持完全确定性（回滚安全）。
(function registerHeroFiveArts() {
  if (typeof FIVE_ARTS_SIG === 'undefined' || typeof FIVE_ARTS_LINKS === 'undefined') return;

  function sigAttack(f, baseMove, patch) {
    startAttack(f, baseMove);
    if (f.move && patch) f.move = { ...f.move, ...patch };
  }

  function sigProj(f, spec) {
    if (typeof spawnProj === 'function') spawnProj(f, spec);
  }

  function sigHitDirect(f, foe, m, pt) {
    if (!foe || foe.hidden || foe.hp <= 0 || invulVs(foe, f)) return false;
    applyHit(f, foe, m, pt || [foe.x, foe.y - 56]);
    return true;
  }

  Object.assign(FIVE_ARTS_SIG, {
    // 00 青锋：回风落雁（二段留影剑气）
    qingfeng: {
      name: '回风落雁', recastName: '雁回剑气', cd: 7.0, cost: 10, recast: true,
      desc: '斜上疾斩并留悬剑气残影，1.2秒内再按 = 远程引爆剑气；燃元双发剑气。',
      run(f, foe, { ex, recast }) {
        if (recast) {
          f.sigRecastT = 0;
          const dir = foe ? (foe.x >= f.sigRecastX ? 1 : -1) : f.face;
          sigProj(f, { kind: 'swordqi', x: f.sigRecastX, y: f.sigRecastY, vx: dir * 1020, vy: 0, w: 54, h: 42, life: 0.9, dmg: 18, kb: [240, -180], stun: 0.36, hs: 0.06, skill: true });
          if (!RESIM) { ring(f.sigRecastX, f.sigRecastY, 74, f.look.slash, 0.28); SFX.slice(); }
          return;
        }
        f.vx = f.face * 440;
        f.vy = f.onGround() ? -220 : Math.min(f.vy, -180);
        f.sigRecastT = 1.2;
        f.sigRecastX = f.x + f.face * 42;
        f.sigRecastY = f.y - 68;
        sigAttack(f, 'hv', { dmg: ex ? 21 : 17, su: 0.06, ac: 0.1, rc: 0.16, kb: [220, -400], launch: true, skill: true, big: ex, armorPierce: ex });
        if (ex) {
          sigProj(f, { kind: 'swordqi', x: f.x + f.face * 36, y: f.y - 62, vx: f.face * 980, vy: -80, w: 50, h: 38, life: 0.85, dmg: 14, kb: [180, -160], stun: 0.3, hs: 0.05, skill: true });
        }
      }
    },

    // 01 绯影：残影回刃（系丝双匕 + 二段穿背）
    feiying: {
      name: '残影回刃', recastName: '瞬影穿背', cd: 6.5, cost: 10, recast: true,
      desc: '掷出牵丝飞刃，1.4秒内再按 = 瞬移穿背斩击；燃元附加影印。',
      run(f, foe, { ex, recast }) {
        if (recast && foe && foe.hp > 0 && Math.abs(foe.x - f.x) < 420) {
          f.sigRecastT = 0;
          f.x = clamp(foe.x + foe.face * 48, WALL, STAGE_W - WALL);
          f.face = foe.x >= f.x ? 1 : -1;
          f.vx = f.face * 320;
          sigAttack(f, 'l3', { dmg: 19, su: 0.04, ac: 0.08, rc: 0.14, kb: [260, -240], backAttack: true, skill: true, big: true });
          if (!RESIM) { smoke(f.x, f.y - 48, 6); SFX.dash(); }
          return;
        }
        f.sigRecastT = 1.4;
        f.sigRecastX = f.x + f.face * 180;
        f.sigRecastY = f.y - 58;
        sigProj(f, { kind: 'kunai', x: f.x + f.face * 32, y: f.y - 60, vx: f.face * 1160, vy: 0, w: 36, h: 24, life: 0.7, dmg: ex ? 18 : 14, kb: [160, -120], stun: 0.34, hs: 0.05, skill: true, shadowMark: ex ? 4 : 0 });
        f.vx = -f.face * 140;
        if (!RESIM) SFX.slice();
      }
    },

    // 02 铁山：裂岳崩肩（霸体肩撞弹墙）
    tieshan: {
      name: '裂岳崩肩', cd: 7.5, cost: 10,
      desc: '霸体短距肩撞，近身命中引发重撞弹墙；燃元转为破防崩势。',
      run(f, foe, { ex }) {
        f.armorT = Math.max(f.armorT || 0, 0.34);
        f.armorHits = Math.max(f.armorHits || 0, ex ? 2 : 1);
        f.vx = f.face * (ex ? 620 : 540);
        sigAttack(f, 'hv', { dmg: ex ? 26 : 21, su: 0.08, ac: 0.12, rc: 0.22, kb: [560, -220], stun: 0.48, guardBreakMul: ex ? 2.2 : 1.5, unblockable: ex, launch: true, skill: true, big: true });
        if (!RESIM) SFX.heavy();
      }
    },

    // 03 凌霜：点霜破甲（枪尖甜点减速破架）
    lingshuang: {
      name: '点霜破甲', cd: 7.0, cost: 10,
      desc: '长距寒枪点刺，枪尖命中触发寒霜减速并削减 30% 架势；燃元延展枪势。',
      run(f, foe, { ex }) {
        f.vx = f.face * 480;
        const reach = ex ? 195 : 170;
        sigAttack(f, 'cs1', { dmg: ex ? 22 : 18, su: 0.07, ac: 0.09, rc: 0.18, box: [20, -94, reach, -26], kb: [320, -180], blockGuardDamage: 30, guardDamage: 24, skill: true, big: true, armorPierce: ex });
        if (foe && Math.abs(foe.x - f.x) >= 110 && Math.abs(foe.x - f.x) <= reach + 35 && Math.abs(foe.y - f.y) < 90) {
          foe.slowT = Math.max(foe.slowT || 0, ex ? 2.6 : 2.0);
          foe.frostSlow = Math.max(foe.frostSlow || 0, ex ? 2.4 : 1.8);
        }
        if (!RESIM && SFX.frostHit) SFX.frostHit(1.0);
      }
    },

    // 04 流云：折扇回旋（回旋铁扇 + 御风滞空）
    liuyun: {
      name: '折扇回旋', cd: 6.5, cost: 10,
      desc: '掷出回旋铁扇并借风滞空，回旋途中二度压制；燃元双扇齐发。',
      run(f, foe, { ex }) {
        if (!f.onGround()) f.vy = Math.min(f.vy, -240);
        else f.vy = -190;
        f.vx = -f.face * 150;
        const count = ex ? 2 : 1;
        for (let k = 0; k < count; k++) {
          sigProj(f, { kind: 'wind', x: f.x + f.face * 36, y: f.y - 62 - k * 18, vx: f.face * (820 - k * 90), vy: k ? -90 : 0, w: 54, h: 46, life: 1.05, dmg: ex ? 17 : 15, kb: [240, -210], stun: 0.36, hs: 0.06, skill: true });
        }
        f.sigCD = Math.max(2.5, f.sigCD * 0.72);
        if (!RESIM) SFX.dash();
      }
    },

    // 05 雷鸣：奔雷寸劲（5帧贴身雷掌重置连环拳）
    leiming: {
      name: '奔雷寸劲', cd: 6.0, cost: 10,
      desc: '5帧极速贴身雷掌，命中重置连环拳节奏；燃元附加震雷硬直。',
      run(f, foe, { ex }) {
        f.vx = f.face * 340;
        sigAttack(f, 'l6', { dmg: ex ? 19 : 15, su: 0.04, ac: 0.07, rc: 0.12, kb: [160, -140], stun: ex ? 0.5 : 0.38, guardBreakMul: ex ? 1.6 : 1.2, skill: true, big: ex, next: { light: 'l7', heavy: 'hv' } });
        if (!RESIM && SFX.thunderHit) SFX.thunderHit(0.95);
      }
    },

    // 06 墨羽：点睛挥毫（引爆墨陷与活墨地刺）
    moyu: {
      name: '点睛挥毫', cd: 7.0, cost: 10,
      desc: '挥毫扫出墨浪并引爆身前活墨形成墨刺挑空；燃元额外泼洒活墨区。',
      run(f, foe, { ex }) {
        f.ink = Math.min(INK_MAX, (f.ink || 0) + 20);
        sigAttack(f, 'hv', { dmg: ex ? 21 : 17, su: 0.07, ac: 0.1, rc: 0.18, box: [10, -110, 145, 0], kb: [160, -440], launch: true, root: ex, stun: 0.45, skill: true, big: true });
        if (typeof inkZoneSpawn === 'function') {
          inkZoneSpawn(f.x + f.face * 105, 0, ex ? 84 : 62, f.look.slash || '28,32,48', ex ? 'heavy' : 'normal');
        }
        if (!RESIM && SFX.inkHit) SFX.inkHit(1.0);
      }
    },

    // 07 月华：镜花折影（月芒折返夹击）
    yuehua: {
      name: '镜花折影', cd: 7.0, cost: 10,
      desc: '斩出折返月弧绕背夹击破防；燃元双月交错并触发月华回春。',
      run(f, foe, { ex }) {
        const backX = foe ? clamp(foe.x + foe.face * 125, WALL, STAGE_W - WALL) : clamp(f.x + f.face * 220, WALL, STAGE_W - WALL);
        const dirToFoe = foe ? (foe.x >= backX ? 1 : -1) : -f.face;
        sigProj(f, { kind: 'moonring', x: backX, y: (foe ? foe.y : f.y) - 60, vx: dirToFoe * 780, vy: 0, w: 48, h: 48, life: 0.75, dmg: ex ? 19 : 15, kb: [200, -180], stun: 0.36, hs: 0.06, backAttack: true, skill: true });
        if (ex) {
          sigProj(f, { kind: 'moonring', x: f.x + f.face * 36, y: f.y - 60, vx: f.face * 860, vy: 0, w: 48, h: 48, life: 0.75, dmg: 14, kb: [180, -160], stun: 0.32, hs: 0.05, skill: true });
          f.hp = Math.min(f.maxHp, f.hp + Math.round(f.maxHp * 0.03));
        }
        if (!RESIM) SFX.slice();
      }
    },

    // 08 燕翎：振羽折返（空中空翻重置跳跃并撒羽刃）
    yanling: {
      name: '振羽折返', cd: 6.5, cost: 10,
      desc: '空中空翻折返并重置一次御空跳跃，向下撒落三道羽刃；燃元五羽齐落。',
      run(f, foe, { ex }) {
        f.jumps = Math.max(0, (f.jumps || 1) - 1);
        f.flyT = Math.min(f.ch.fly || 2.2, (f.flyT || 0) + 0.65);
        f.y = Math.min(f.y, -18);
        f.vy = -420;
        f.vx = -f.face * 180;
        const n = ex ? 5 : 3;
        for (let k = 0; k < n; k++) {
          const spread = (k - (n - 1) / 2) * 140;
          sigProj(f, { kind: 'feather', x: f.x + spread * 0.14, y: f.y - 40, vx: f.face * 180 + spread, vy: 760, w: 28, h: 36, life: 0.65, dmg: 10, kb: [120, 120], stun: 0.28, hs: 0.04, skill: true });
        }
        if (!RESIM) SFX.jump();
      }
    },

    // 09 玉箫：破阵清商（依音律层数增幅音波）
    yuxiao: {
      name: '破阵清商', cd: 6.5, cost: 10,
      desc: '奏响清商音脉冲，按宫商音律层数扩大波幅；燃元返还一枚音律。',
      run(f, foe, { ex }) {
        const notes = f.notes || 0;
        const bonus = 1 + notes * 0.14;
        sigProj(f, { kind: 'soundwave', x: f.x + f.face * 40, y: f.y - 62, vx: f.face * 840, vy: 0, w: Math.round(58 * bonus), h: Math.round(58 * bonus), life: 0.95, dmg: Math.round((ex ? 19 : 15) * bonus), kb: [300, -180], stun: 0.4, hs: 0.06, isWave: true, skill: true });
        if (ex) f.notes = Math.min(3, notes + 1);
        if (!RESIM) SFX.slice();
      }
    },

    // 10 醉翁：醉步倾壶（低身摇摆霸体泼酒增醉意）
    zuixian: {
      name: '醉步倾壶', cd: 7.0, cost: 10,
      desc: '醉步晃身前倾泼洒酒雾，获得短暂霸体并提升醉意；燃元引燃酒火灼烧。',
      run(f, foe, { ex }) {
        f.drunk = Math.min(100, (f.drunk || 0) + (ex ? 26 : 18));
        f.armorT = Math.max(f.armorT || 0, 0.26);
        f.armorHits = Math.max(f.armorHits || 0, 1);
        f.vx = f.face * 420;
        sigAttack(f, 'l4', { dmg: ex ? 20 : 16, su: 0.06, ac: 0.1, rc: 0.18, kb: [260, -240], stun: 0.42, skill: true, big: ex });
        if (ex && foe && Math.abs(foe.x - f.x) < 175 && Math.abs(foe.y - f.y) < 100) {
          foe.burnT = Math.max(foe.burnT || 0, 2.5);
        }
        if (!RESIM) { smoke(f.x + f.face * 34, f.y - 50, 5); SFX.dash(); }
      }
    },

    // 11 勾陈：锁链坠星（砸地拽起中距敌人浮空）
    gouchen: {
      name: '锁链坠星', cd: 7.5, cost: 10,
      desc: '链锤重砸地面震起中距敌手并拉近浮空；燃元扩大牵引范围并附加震魄。',
      run(f, foe, { ex }) {
        const range = ex ? 260 : 210;
        sigAttack(f, 'hv', { dmg: ex ? 22 : 18, su: 0.08, ac: 0.1, rc: 0.2, box: [10, -96, range, 0], kb: [-140, -470], launch: true, skill: true, big: true });
        if (foe && Math.abs(foe.x - f.x) <= range && Math.abs(foe.y - f.y) < 110) {
          foe.hookedT = Math.max(foe.hookedT || 0, ex ? 2.6 : 1.8);
        }
        if (!RESIM) { ring(f.x + f.face * 95, 0, 110, '235,205,130', 0.34); SFX.heavy(); }
      }
    },

    // 12 凌雀：织影飞梭（双梭压制空敌叠加雀芒）
    lingque: {
      name: '织影飞梭', cd: 6.5, cost: 10,
      desc: '齐发交错飞梭压制空中敌手并叠加雀芒印记；燃元三梭封锁。',
      run(f, foe, { ex }) {
        const n = ex ? 3 : 2;
        for (let k = 0; k < n; k++) {
          const vy = -120 + k * 110;
          sigProj(f, { kind: 'spindle', x: f.x + f.face * 34, y: f.y - 62, vx: f.face * 1040, vy, w: 38, h: 28, life: 0.75, dmg: 11, kb: [180, 140], stun: 0.3, hs: 0.04, mark: true, skill: true });
        }
        if (!RESIM) SFX.slice();
      }
    },

    // 13 离影：断雾斩魂（柳叶刀弧引爆身周雾身与影印）
    liying: {
      name: '断雾斩魂', cd: 7.0, cost: 10,
      desc: '弯刀疾斩并引爆附近雾影印记削减架势；燃元扩大斩幅并额外叠印。',
      run(f, foe, { ex }) {
        f.vx = f.face * 420;
        sigAttack(f, 'l4', { dmg: ex ? 21 : 17, su: 0.05, ac: 0.09, rc: 0.16, box: [0, -108, ex ? 165 : 138, 0], kb: [240, -260], blockGuardDamage: 24, shadowMark: ex ? 5 : 3, skill: true, big: true });
        if (foe && (foe.shadowMarks || 0) >= 6 && Math.abs(foe.x - f.x) < 220) {
          sigHitDirect(f, foe, { dmg: ex ? 14 : 10, kb: [120, -220], stun: 0.32, hs: 0.05, noScale: true, skill: true });
        }
        if (!RESIM) SFX.slice();
      }
    },

    // 14 磁仙：两极斥引（翻转磁极并施加磁力拉拽/斥退）
    cixian: {
      name: '两极斥引', cd: 6.5, cost: 10,
      desc: '瞬时翻转正负磁极，对敌施加定向磁力牵引或爆斥；燃元强化磁冲。',
      run(f, foe, { ex }) {
        f.pol = (f.pol || 1) * -1;
        f.polT = 0.6;
        if (foe && Math.abs(foe.x - f.x) < (ex ? 340 : 270) && !invulVs(foe, f)) {
          const pullDir = f.pol > 0 ? Math.sign(f.x - foe.x) : Math.sign(foe.x - f.x);
          foe.vx = (pullDir || f.face) * (ex ? 480 : 360);
          sigHitDirect(f, foe, { dmg: ex ? 18 : 14, kb: [220, -180], stun: 0.36, hs: 0.06, skill: true, big: ex });
        }
        if (!RESIM) { ring(f.x, f.y - 60, 120, f.pol > 0 ? '255,120,100' : '110,180,255', 0.34); SFX.dash(); }
      }
    },

    // 15 千机：机栝连发（折向驱控傀丸提速突刺）
    qianji: {
      name: '机栝连发', cd: 6.5, cost: 10,
      desc: '机丝折向弹射在场傀丸直冲敌手，无傀丸时掷出机栝暗针；燃元附破架。',
      run(f, foe, { ex }) {
        const ball = projs.find(p => p.kind === 'ironball' && p.owner === f.idx && !p.dead);
        if (ball && foe) {
          const dx = foe.x - ball.x, dy = (foe.y - 54) - ball.y, d = Math.max(1, Math.hypot(dx, dy));
          const spd = ex ? 1020 : 860;
          ball.vx = (dx / d) * spd;
          ball.vy = (dy / d) * spd;
          ball.dmg = Math.max(ball.dmg || 16, ex ? 24 : 19);
          ball.life = Math.max(ball.life || 0.8, 1.1);
          if (!RESIM) { ring(ball.x, ball.y, 78, '255,215,115', 0.28); SFX.slice(); }
          return;
        }
        sigProj(f, { kind: 'kunai', x: f.x + f.face * 36, y: f.y - 58, vx: f.face * 1080, vy: 0, w: 42, h: 30, life: 0.85, dmg: ex ? 19 : 15, kb: [240, -160], blockGuardDamage: ex ? 28 : 16, stun: 0.36, hs: 0.06, skill: true });
        if (!RESIM) SFX.slice();
      }
    },

    // 16 炽霄：焚天扫焰（引爆余烬灼烧触发爆燃）
    chixiao: {
      name: '焚天扫焰', cd: 7.5, cost: 10,
      desc: '烈焰扫击，若敌身负余烬灼烧则提前引爆额外爆燃伤；燃元延烧 3 秒。',
      run(f, foe, { ex }) {
        f.vx = f.face * 400;
        sigAttack(f, 'hv', { dmg: ex ? 22 : 18, su: 0.07, ac: 0.1, rc: 0.19, box: [10, -104, 155, 0], kb: [260, -340], launch: true, skill: true, big: true });
        if (foe && Math.abs(foe.x - f.x) < 185 && Math.abs(foe.y - f.y) < 110) {
          if ((foe.burnT || 0) > 0) {
            sigHitDirect(f, foe, { dmg: ex ? 16 : 12, kb: [180, -280], stun: 0.34, hs: 0.06, noScale: true, skill: true, big: true });
            if (!RESIM) ring(foe.x, foe.y - 56, 115, '255,130,55', 0.36);
          }
          foe.burnT = Math.max(foe.burnT || 0, ex ? 3.2 : 2.2);
        }
        if (!RESIM) SFX.heavy();
      }
    },

    // 17 玄机：星轨折跃（引力坍缩聚敌减速）
    xuanji: {
      name: '星轨折跃', cd: 7.5, cost: 10,
      desc: '收束星轨引力将中距敌手拉向身前并施加缓速；燃元削减敌方架势。',
      run(f, foe, { ex }) {
        const pullX = f.x + f.face * 130;
        if (foe && Math.abs(foe.x - pullX) < (ex ? 250 : 195) && !invulVs(foe, f)) {
          foe.vx = Math.sign(pullX - foe.x) * (ex ? 460 : 340);
          foe.slowT = Math.max(foe.slowT || 0, ex ? 2.2 : 1.5);
          sigHitDirect(f, foe, { dmg: ex ? 19 : 15, kb: [80, -240], blockGuardDamage: ex ? 28 : 14, stun: 0.4, hs: 0.06, skill: true, big: ex });
        }
        if (!RESIM) { ring(pullX, f.y - 56, ex ? 135 : 105, '155,175,255', 0.36); SFX.dash(); }
      }
    },

    // 18 青鸾：翠铃镇魂（震退突进敌手并回复自身与队友气血）
    qingluan: {
      name: '翠铃镇魂', cd: 8.5, cost: 10,
      desc: '摇动药灯铃杖震退近身敌手并自愈 5% 气血；燃元提升治疗并回复架势。',
      run(f, foe, { ex }) {
        const heal = Math.round(f.maxHp * (ex ? 0.075 : 0.05));
        for (const mate of sideFighters(fighterTeam(f))) {
          if (!mate.hidden && mate.hp > 0 && Math.abs(mate.x - f.x) < 280) {
            mate.hp = Math.min(mate.maxHp, mate.hp + heal);
            if (ex && mate.guard !== undefined) mate.guard = Math.min(mate.maxGuard || 100, mate.guard + 20);
          }
        }
        if (foe && Math.abs(foe.x - f.x) < (ex ? 200 : 165) && Math.abs(foe.y - f.y) < 110) {
          sigHitDirect(f, foe, { dmg: ex ? 15 : 12, kb: [420, -220], stun: 0.36, hs: 0.05, skill: true });
        }
        if (!RESIM) { ring(f.x, f.y - 56, 150, '115,245,195', 0.4); SFX.chargeFull && SFX.chargeFull(); }
      }
    },

    // 19 玄武：镇岳盾震（顿盾反震弹反飞行道具并续霸体）
    xuanwu: {
      name: '镇岳盾震', cd: 8.0, cost: 10,
      desc: '重盾顿地发震波，反弹近身飞行道具并刷新玄甲霸体；燃元扩大震波破防。',
      run(f, foe, { ex }) {
        f.armorT = Math.max(f.armorT || 0, ex ? 0.6 : 0.42);
        f.armorHits = Math.max(f.armorHits || 0, ex ? 2 : 1);
        for (const p of projs) {
          if (p && !p.dead && p.owner !== f.idx && Math.abs(p.x - f.x) < 165 && Math.abs(p.y - (f.y - 56)) < 120) {
            p.owner = f.idx;
            p.vx = -p.vx * 1.15;
          }
        }
        if (foe && Math.abs(foe.x - f.x) < (ex ? 195 : 155) && Math.abs(foe.y - f.y) < 110) {
          sigHitDirect(f, foe, { dmg: ex ? 21 : 16, kb: [380, -260], blockGuardDamage: ex ? 36 : 22, stun: 0.44, hs: 0.07, skill: true, big: true });
        }
        if (!RESIM) { ring(f.x, f.y - 44, ex ? 155 : 125, '235,205,120', 0.38); SFX.heavy(); }
      }
    },

    // 20 牙猎：血牙回噬（扑咬近敌并按伤害回血）
    yalie: {
      name: '血牙回噬', cd: 8.0, cost: 10,
      desc: '向前扑咬近身敌手，命中后回复造成伤害一半的气血；燃元伤害更高并附带流血。',
      run(f, foe, { ex }) {
        f.vx = f.face * 460;
        if (foe && Math.abs(foe.x - f.x) < (ex ? 190 : 165) && Math.abs(foe.y - f.y) < 110 && !invulVs(foe, f)) {
          const dmg = ex ? 20 : 16;
          const before = foe.hp;
          sigHitDirect(f, foe, { dmg, kb: [300, -240], stun: 0.36, hs: 0.06, skill: true, big: ex });
          const dealt = Math.max(0, before - foe.hp);
          if (dealt > 0) f.hp = Math.min(f.maxHp, f.hp + Math.round(dealt * 0.5));
          if (ex) { foe.bleedT = Math.max(foe.bleedT || 0, 2); foe.bleedDps = Math.max(foe.bleedDps || 0, 5); foe.bleedBy = f.idx; }
        }
        if (!RESIM) { ring(f.x + f.face * 90, f.y - 56, ex ? 120 : 95, '215,60,70', 0.34); SFX.slice(); }
      }
    },
  });

  // 20 位侠客专属破势连携（* / chainBreak）
  function defaultLink(f, foe, ex, opts) {
    const o = opts || {};
    f.vx = f.face * (o.vx || 520);
    f.vy = o.vy !== undefined ? o.vy : (f.onGround() ? 0 : Math.min(f.vy, -160));
    sigAttack(f, o.base || (f.onGround() ? 'l3' : 'a1'), {
      dmg: Math.round((o.dmg || 16) * (ex ? 1.2 : 1)),
      su: 0.04, ac: 0.09, rc: 0.14,
      kb: o.kb || [220, -360],
      launch: o.launch !== undefined ? o.launch : true,
      spike: !!o.spike,
      big: true,
      armorPierce: ex,
      skill: true
    });
    if (o.after) o.after(f, foe, ex);
  }

  Object.assign(FIVE_ARTS_LINKS, {
    qingfeng: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 17, kb: [200, -410], after: () => { f.meter = Math.min(100, f.meter + 12); } }),
    feiying: (f, foe, ex) => {
      if (foe) { f.x = clamp(foe.x + foe.face * 44, WALL, STAGE_W - WALL); f.face = foe.x >= f.x ? 1 : -1; }
      defaultLink(f, foe, ex, { dmg: 18, vx: 300, kb: [220, -300], after: () => { if (!RESIM) smoke(f.x, f.y - 46, 5); } });
    },
    tieshan: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'hv', dmg: 22, vx: 420, kb: [360, -280], after: () => { f.armorT = Math.max(f.armorT || 0, 0.22); } }),
    lingshuang: (f, foe, ex) => {
      if (foe) f.x = clamp(foe.x - f.face * 138, WALL, STAGE_W - WALL);
      defaultLink(f, foe, ex, { dmg: 18, vx: 260, kb: [280, -340] });
    },
    liuyun: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'a2', dmg: 16, vy: -220, kb: [160, 420], spike: true, launch: false }),
    leiming: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'l6', dmg: 18, vy: -320, kb: [140, -450] }),
    moyu: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'hv', dmg: 17, kb: [140, -430], after: () => { f.ink = Math.min(INK_MAX, (f.ink || 0) + 18); } }),
    yuehua: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 17, vx: 480, kb: [210, -320], after: () => { f.hp = Math.min(f.maxHp, f.hp + Math.round(f.maxHp * 0.025)); } }),
    yanling: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'a1', dmg: 16, vy: -360, kb: [160, -420], after: () => { f.jumps = Math.max(0, (f.jumps || 1) - 1); } }),
    yuxiao: (f, foe, ex) => {
      f.vx = -f.face * 260;
      sigProj(f, { kind: 'soundwave', x: f.x + f.face * 36, y: f.y - 60, vx: f.face * 920, vy: 0, w: 62, h: 62, life: 0.75, dmg: ex ? 20 : 16, kb: [280, -260], stun: 0.4, hs: 0.06, isWave: true, skill: true });
    },
    zuixian: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 18 + Math.round((f.drunk || 0) * 0.08), kb: [380, -320] }),
    gouchen: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'hv', dmg: 20, kb: [240, -420], after: () => { if (foe) foe.hookedT = Math.max(foe.hookedT || 0, 1.5); } }),
    lingque: (f, foe, ex) => defaultLink(f, foe, ex, {
      base: 'a1', dmg: 16 + Math.min(12, Math.round((foe && foe.needleMark || 0) * 3)), vy: -240, kb: [220, -360],
      after: () => { if (foe && foe.needleMark > 0) foe.needleMark = 0; }
    }),
    liying: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 18, vx: 480, kb: [260, -280], after: () => { if (foe && typeof addShadowMark === 'function') addShadowMark(f, foe, 3); } }),
    cixian: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 18, kb: [320, -320], after: () => { f.pol = (f.pol || 1) * -1; f.polT = 0.45; } }),
    qianji: (f, foe, ex) => defaultLink(f, foe, ex, {
      dmg: 18, kb: [240, -340],
      after: () => {
        const ball = projs.find(p => p.kind === 'ironball' && p.owner === f.idx && !p.dead);
        if (ball && foe) { ball.vx = Math.sign(foe.x - ball.x || f.face) * 840; ball.vy = -80; }
      }
    }),
    chixiao: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'a2', dmg: 19, vy: -180, kb: [240, -320], after: () => { if (foe) foe.burnT = Math.max(foe.burnT || 0, 2.5); } }),
    xuanji: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'a2', dmg: 18, vy: -160, kb: [160, -380], after: () => { if (foe) foe.slowT = Math.max(foe.slowT || 0, 1.6); } }),
    qingluan: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 15, kb: [260, -320], after: () => { f.hp = Math.min(f.maxHp, f.hp + Math.round(f.maxHp * 0.03)); } }),
    xuanwu: (f, foe, ex) => defaultLink(f, foe, ex, { base: 'hv', dmg: 20, kb: [340, -300], after: () => { f.armorT = Math.max(f.armorT || 0, 0.35); f.armorHits = Math.max(f.armorHits || 0, 1); } }),
    yalie: (f, foe, ex) => defaultLink(f, foe, ex, { dmg: 18, kb: [280, -320], after: () => { f.hp = Math.min(f.maxHp, f.hp + 8); } }),
  });
})();
