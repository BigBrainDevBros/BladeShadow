/** @module src/game/04-modes/07-ai/01-cuju-heroes.js — 01 Cuju Heroes module. */

// --- Module Execution ---
(function () {
  if (typeof registerHeroAI !== 'function') return;
  const distTo = (me, b) => Math.hypot(b.x - me.x, b.y - (me.y - 50));
  const ownGoal = d => d > 0 ? WALL + CUJU.GD : STAGE_W - WALL - CUJU.GD;
  const incoming = (me, b, d, spd = 280) => (b.x - me.x) * d > 0 && b.vx * d < -spd;

  registerHeroAI('liying', 'cuju', '1v1', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && (!me.clones || me.clones.length < 2) && Math.random() < ctrl.L.skillP * 1.4) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && me.clones && me.clones.length > 0 && ballFront < -60 && Math.random() < ctrl.L.skillP * 1.2) {
        ctrl.press('skill2'); return true;
      }
      return false;
    },
  });
  registerHeroAI('qianji', 'cuju', '1v1', {
    useSkills(ctrl, me, b, d, ballFront) {
      const dist = distTo(me, b);
      if (me.skillCD <= 0 && dist > 170 && dist < 540 && Math.random() < ctrl.L.skillP * 1.7) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && ballFront > 0 && ballFront < 240 && Math.random() < ctrl.L.skillP * 1.5) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('qingfeng', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skill2CD <= 0 && ballFront > 140 && ballFront < 620 && Math.random() < ctrl.L.skillP * 1.7) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && ballFront > 90 && ballFront < 340 && Math.random() < ctrl.L.skillP * 1.6) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('feiying', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      const dist = distTo(me, b);
      if (me.skill2CD <= 0 && ballFront > 130 && ballFront < 540 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && (ballFront < -60 || dist > 260) && dist < 520 && Math.random() < ctrl.L.skillP * 1.4) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('tieshan', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront, hgt) {
      if (me.skill2CD <= 0 && ballFront > 60 && ballFront < 290 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && Math.abs(b.x - me.x) < 170 && hgt < 95 && Math.random() < ctrl.L.skillP * 1.5) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('lingshuang', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skill2CD <= 0 && incoming(me, b, d, 260) && Math.abs(b.x - me.x) < 190 && Math.random() < ctrl.L.skillP * 2.2) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && ballFront > 85 && ballFront < 270 && Math.random() < ctrl.L.skillP * 1.7) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('liuyun', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && ballFront > 140 && ballFront < 640 && Math.random() < ctrl.L.skillP * 1.9) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && Math.abs(b.x - me.x) < 180 && Math.random() < ctrl.L.skillP * 1.5) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('leiming', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && ballFront > 80 && ballFront < 320 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && incoming(me, b, d, 300) && Math.abs(b.x - me.x) < 175 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('moyu', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skill2CD <= 0 && ballFront > 130 && ballFront < 560 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && Math.abs(me.x - ownGoal(d)) < 560 && Math.abs(b.x - me.x) < 220 && Math.random() < ctrl.L.skillP * 1.4) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('yuehua', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && incoming(me, b, d, 320) && Math.abs(b.x - me.x) < 190 && Math.random() < ctrl.L.skillP * 2.1) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && ballFront > 140 && ballFront < 600 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('yanling', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && !me.onGround() && ballFront > 0 && ballFront < 240 && Math.random() < ctrl.L.skillP * 2.0) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && ballFront > 140 && ballFront < 620 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('yuxiao', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skill2CD <= 0 && incoming(me, b, d, 260) && Math.abs(b.x - me.x) < 210 && Math.random() < ctrl.L.skillP * 2.2) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && ballFront > 140 && ballFront < 580 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('zuixian', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skill2CD <= 0 && (me.drunk || 0) >= 50 && ballFront > 140 && ballFront < 520 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      if (me.skillCD <= 0 && ballFront > 160 && ballFront < 600 && Math.random() < ctrl.L.skillP * 1.5) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      return false;
    },
  });

  registerHeroAI('lingque', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      const dist = distTo(me, b);
      if (me.skillCD <= 0 && ballFront > 150 && ballFront < 620 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && dist > 190 && dist < 520 && Math.random() < ctrl.L.skillP * 1.6) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('chixiao', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && ballFront > 80 && ballFront < 310 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && Math.abs(b.x - me.x) < 185 && Math.random() < ctrl.L.skillP * 1.6) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('xuanji', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && ballFront > 150 && ballFront < 620 && Math.random() < ctrl.L.skillP * 1.9) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && ballFront > 100 && ballFront < 420 && Math.random() < ctrl.L.skillP * 1.5) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('qingluan', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront) {
      if (me.skillCD <= 0 && ballFront > 140 && ballFront < 580 && Math.random() < ctrl.L.skillP * 1.9) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && distTo(me, b) > 240 && Math.random() < ctrl.L.skillP * 1.2) {
        ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  registerHeroAI('xuanwu', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront, hgt) {
      if (me.skillCD <= 0 && ballFront > 70 && ballFront < 290 && Math.random() < ctrl.L.skillP * 1.8) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && Math.abs(b.x - me.x) < 180 && hgt < 105 && Math.random() < ctrl.L.skillP * 1.6) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });

  // 牙猎：飞齿中距点射、电锯横扫贴身抢球
  registerHeroAI('yalie', 'cuju', '*', {
    useSkills(ctrl, me, b, d, ballFront, hgt) {
      if (me.skillCD <= 0 && ballFront > 150 && ballFront < 560 && Math.random() < ctrl.L.skillP * 1.7) {
        ctrl.held.aim = d; ctrl.press('skill'); return true;
      }
      if (me.skill2CD <= 0 && Math.abs(b.x - me.x) < 150 && hgt < 110 && Math.random() < ctrl.L.skillP * 1.6) {
        ctrl.held.aim = d; ctrl.press('skill2'); return true;
      }
      return false;
    },
  });
})();
