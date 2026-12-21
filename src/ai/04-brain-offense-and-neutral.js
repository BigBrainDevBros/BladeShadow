/** @module src/ai/04-brain-offense-and-neutral.js — 04 Brain Offense And Neutral module. */

// --- Module Execution ---
Object.assign(AIBrain.prototype, {
  tactic(me, foe, d, to) {
    const L = this.L;
    if (me.state === 'attack') return this.inAttack(me, foe, d, to);
    if (me.state === 'charge') return this.inCharge(me, foe, d, to);
    if (me.state === 'skill') { this.dir = (me.skill === 'spin' || me.skill === 'whirl') ? to : 0; return; }
    if (me.state === 'blockstun') { this.holdDown = Math.max(this.holdDown, 0.05); this.afterBlock = true; return; }
    if (me.state === 'dash') return;
    if (this.holdAtk > 0 && AI_FREE.includes(me.state) && clock - (this.chargeT0 || 0) < 0.42) return;
    if (this.afterBlock && AI_FREE.includes(me.state)) { this.afterBlock = false; if (this.punish(me, foe, d, to, true)) return; }

    if (foe.jailT > 0.1 && foe.hp > 0 && AI_FREE.includes(me.state) && me.onGround()) return this.beatJailed(me, foe, d, to);
    if (me.ch.id === 'qingfeng' && this.qingfengRoute(me, foe, d, to)) return;
    if (me.ch.id === 'yuxiao' && this.yuxiaoRoute(me, foe, d, to)) return;
    if (me.ch.id === 'lingque' && me.state === 'skill' && me.skill === 'shadowdash') this.lqDash = clock;
    if (me.ch.id === 'lingque' && this.lingqueRoute(me, foe, d, to)) return;
    if (me.ch.id === 'liying' && this.liyingRoute(me, foe, d, to)) return;
    if (me.ch.id === 'cixian' && this.cixianRoute(me, foe, d, to)) return;
    if (me.ch.id === 'chixiao' && this.chixiaoRoute(me, foe, d, to)) return;
    if (me.ch.id === 'xuanji' && this.xuanjiRoute(me, foe, d, to)) return;
    if (me.ch.id === 'qingluan' && this.qingluanRoute(me, foe, d, to)) return;
    if (me.ch.id === 'xuanwu' && this.xuanwuRoute(me, foe, d, to)) return;
    if (typeof isMulti === 'function' && isMulti() && typeof this.heroTeamOffenseRoute === 'function' && this.heroTeamOffenseRoute(me, foe, d, to)) return;
    this.updateMode(me, foe, d);
    if (this.punish(me, foe, d, to, false)) return;
    if (typeof this.aiTeamUrgent === 'function' && this.aiTeamUrgent(me, foe, d, to)) return;
    if (this.mode === 'oki') return this.oki(me, foe, d, to);
    if (this.mode === 'bait') return this.baitWait(me, foe, d, to);
    if (!me.onGround()) return this.inAir(me, foe, d, to);
    if (clock < this.next || this.queue.length || this.holdDown > 0.05) return;
    const teamCadence = (typeof isMulti === 'function' && isMulti()) ? 0.82 : 1;
    this.next = clock + rand(L.think[0], L.think[1]) * teamCadence;
    if (this.mode === 'keep') return this.keepAway(me, foe, d, to);
    this.neutral(me, foe, d, to);
  },

  updateMode(me, foe, d) {
    const L = this.L, g = this.g;
    const mine = me.hp / me.maxHp, theirs = foe.hp / foe.maxHp, lead = mine - theirs;
    const late = M.ot || M.timer < 22;
    if (this.mode === 'bait') {
      const over = foe.breakCD > 0 && !foe.escInvul && foe.onGround();
      if (!over && clock - this.modeT < 1.2 && !(AI_FREE.includes(foe.state) && clock - this.modeT > 0.45)) return;
    }
    if ((foe.state === 'knockdown' || (foe.state === 'getup' && foe.invul > 0) || (foe.state === 'launched' && foe.vy > 0 && foe.y > -160)) && Math.random() < (this.mode === 'oki' ? 1 : L.oki)) { if (this.mode !== 'oki') { this.mode = 'oki'; this.modeT = clock; this.okiPlan = null; } return; }
    if (this.mode === 'oki' && (foe.state === 'getup' || foe.state === 'knockdown' || foe.state === 'launched')) return;
    if (L.lead > 0 && lead > g.lead && (late || lead > g.lead + 0.25) && Math.random() < L.lead && !(typeof is2v2 === 'function' && is2v2())) { this.mode = 'keep'; return; }
    this.mode = 'neutral';
  },

  inAttack(me, foe, d, to) {
    const L = this.L, g = this.g, m = me.move;
    if (!m) return;
    const t = me.t, act0 = m.su, act1 = m.su + m.ac;
    const confirm = me.hitConfirmed;
    const blockedNow = foe.state === 'blockstun' || (foe.state === 'block' && t >= act1);
    if ((confirm || blockedNow) && Math.abs((clock - t) - (this.judgedT || -9)) > 0.03) {
      this.judgedT = clock - t;
      if (blockedNow) { this.model.ema('blockRate', 1, 0.2); this.attacks++; this.blocked++; }
      else if ((foe.comboHits || 0) <= 1) this.model.ema('blockRate', 0, 0.2);
    }
    if (t >= act1 && !confirm && !m.next.light) { if (Math.random() < L.block * 0.5) this.holdDown = 0.15; return; }
    if (t < act0 + m.ac * 0.6) return;
    const hits = foe.comboHits || 0;
    if (foe.jailT > 0 && foe.hp > 0) { if (m.next.light) this.press('light'); return; }
    if (confirm) {
      if (this.shouldBait(me, foe, hits)) { this.mode = 'bait'; this.modeT = clock; this.holdDown = 0.2; return; }
      if (hits >= Math.floor(g.cancelAt) || !m.next.light) {
        const sk = this.pickComboSkill(me, foe, d);
        if (sk && Math.random() < L.cancel * (0.3 + 0.7 * g.cancel)) { this.press(sk); this.afterSkill(me, sk); return; }
      }
      if (me.meter >= 100 && act1 + m.rc - t < 0.12 && this.ultWouldHit(me, foe, d, true) && Math.random() < L.ult * (1 - g.ultSave * 0.5)) { this.press('special'); return; }
      if (me.ch.passive === 'magnet' && me.pol < 0 && L.combo >= 3) {
        const cap = Math.min(MAG.chainCap - 1, Math.round(L.combo + 8 * L.read));
        if (m.next.light && (me.mChain || 0) < cap && hits < cap + 2) { this.press('light'); return; }
        if (L.read >= 0.7 && me.skillCD <= 0 && Math.random() < L.skill) { this.press('skill', 'cixian'); return; }
      }
      if (m.next.light && hits < L.combo + (this.err() ? -1 : 0)) { this.press('light'); return; }
      if (m.launch && L.combo >= 5 && foe.juggle < 2 && Math.random() < L.punish) { this.jugT = clock + 1.6; return; }
      return;
    }
    if (foe.state === 'blockstun' || foe.state === 'block') {
      const nx = m.next.light && me.moves[m.next.light], willBreak = nx && L.punish >= 0.3 && (foe.guard || 100) <= aiGuardLoss(me, foe, nx.dmg, nx.big ? 1.35 : 1) + 2;
      const guardLow = (foe.guard || 100) < 35 || willBreak;
      if (m.next.light && (guardLow || Math.random() < 0.35 * L.aggr) && hits < 4) this.press('light');
      else if (Math.random() < L.block * 0.7) this.holdDown = 0.2;
    }
  },
  inCharge(me, foe, d, to) {
    this.dir = d > 140 ? to : 0;
    const full = me.t >= CHARGE_FULL, F = aiFrame(me, full ? 'cs2' : 'cs1');
    const threatened = foe.state === 'attack' && d < 160;
    if ((full && (this.chargeTo === 'cs2' || this.chargeTo === undefined)) || (!full && threatened && aiInRange(aiFrame(me, 'cs1'), d, foe))) {
      if (aiInRange(F, d, foe, 10) || me.t > CHARGE_FULL + 0.6 || threatened) this.holdAtk = 0;
    }
    if (this.chargeTo === 'cs1' && me.t >= 0.12 && aiInRange(F, d, foe, 5)) this.holdAtk = 0;
    if (me.t > 2.2) this.holdAtk = 0;
  },
  pickComboSkill(me, foe, d) {
    let best = null, bd = 0;
    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (!K || !K.combo || (slot === 'skill' ? me.skillCD : me.skill2CD) > 0) continue;
      const S = SKILLS[id]; if (S.can && !S.can(me)) continue;
      if (K.use && !K.use(me, foe, d, this)) continue;
      const F = aiFrame(me, slot);
      if (!aiInRange(F, d, foe, 15)) continue;
      if (K.groundOnly && !foe.onGround()) continue;
      if (F.dmg > bd) { bd = F.dmg; best = slot; }
    }
    return best;
  },
  afterSkill(me, slot) {
    const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
    if (!K) return;
    if (id === 'gale') this.plan([['skill2', 0.42, 'hit']]);
    else if (id === 'blink') this.plan([['light', 0.5], ['light', 0.68, 'hit'], ['light', 0.86, 'hit']]);
    else if (id === 'hook') this.plan([['light', 0.44, 'hit'], ['light', 0.6, 'hit'], ['light', 0.76, 'hit']]);
    else if (id === 'thunderfist') this.plan([['light', 0.44, 'hit'], ['light', 0.6, 'hit']]);
    else if (id === 'spindle' && this.L.combo >= 3) this.plan([['skill2', 0.3, 'hit'], ['skill2', 0.45, 'hit']]);
    else if (id === 'flamehalberd' && this.L.combo >= 3) this.plan([['light', 0.36, 'hit'], ['skill2', 0.54, 'hit']]);
    else if (id === 'gravwell' && this.L.combo >= 3) this.plan([['light', 0.34, 'hit'], ['light', 0.52, 'hit']]);
    else if (id === 'shellbash' && this.L.combo >= 3) this.plan([['light', 0.36, 'hit']]);
  },
  shouldBait(me, foe, hits) {
    const L = this.L, g = this.g;
    if (L.bait <= 0 || foe.breakCD > 0 || foe.ch.id === undefined) return false;
    const k = Math.max(1, Math.round(this.model.escN ? this.model.escHits : 3));
    return hits >= k - 1 && hits >= 1 && Math.random() < L.bait * g.bait * (this.model.escN ? 0.9 : 0.35);
  },

  juggle(me, foe, d, to) {
    if (clock > (this.jugT || 0) || foe.state !== 'launched' || aiInv(foe, me) > 0.02 || foe.hp <= 0 || (foe.juggle || 0) >= 2) return false;
    const land = aiLandTime(foe);
    let best = null, bv = 0;
    const tryKey = (key, v) => {
      const F = aiFrame(me, key); if (F.max <= 0) return;
      const T = aiHitTime(F, d), p = aiPredict(foe, T);
      if (T < land - 0.03 && p.y > -100 && aiInRange(F, Math.abs(p.x - me.x), foe, -6) && v > bv) { bv = v; best = key; }
    };
    tryKey('l1', aiFrame(me, 'l1').dmg * 3);
    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (!K || !K.combo || K.groundOnly || K.role === 'proj' || (slot === 'skill' ? me.skillCD : me.skill2CD) > 0) continue;
      if ((SKILLS[id].can && !SKILLS[id].can(me)) || (K.use && !K.use(me, foe, d, this))) continue;
      tryKey(slot, aiFrame(me, slot).dmg);
    }
    this.holdDown = 0;
    if (best) {
      this.stopAll(); this.dir = 0; this.jugT = 0;
      if (best === 'l1') this.press('light', 'juggle'); else { this.press(best, 'juggle'); this.afterSkill(me, best); }
      return true;
    }
    const px = aiPredict(foe, Math.max(0.05, land - aiFrame(me, 'l1').hit)).x, want = Math.max(30, aiFrame(me, 'l1').max - 30);
    const gap = Math.abs(px - me.x);
    this.dir = gap > want + 12 ? Math.sign(px - me.x) : gap < want - 40 ? -Math.sign(px - me.x) : 0;
    return true;
  },

  punish(me, foe, d, to, afterBlock) {
    const L = this.L;
    if (!AI_FREE.includes(me.state) || !me.onGround()) return false;
    if (this.juggle(me, foe, d, to)) return true;
    if (aiInv(foe, me) > 0.02 || foe.hp <= 0) return false;
    let window = -1;
    if (afterBlock && foe.state === 'attack' && foe.move) window = foe.move.su + foe.move.ac + foe.move.rc - foe.t;
    else if (foe.state === 'attack' && foe.move && foe.t > foe.move.su + foe.move.ac && !foe.hitConfirmed) window = foe.move.su + foe.move.ac + foe.move.rc - foe.t;
    else if (foe.state === 'skill' && this.seen) {
      const slot = foe.skill === foe.ch.skill2 ? 'skill2' : 'skill', F = aiFrame(foe, slot), K = AI_KIT[foe.skill] || {};
      const left = F.dur - this.since;
      if (K.role === 'counter') { const active = (foe.parryT || 0) > 0 || (foe.thunderGuardT || 0) > 0 || (foe.reflectT || 0) > 0; if (active) return this.respectCounter(me, foe, d, to); window = left; }
      else if (F.hit < this.since) window = left;
    } else if (foe.state === 'getup' && foe.escInvul === false && foe.t >= 0.15) window = 0.3 - foe.t;
    else if (foe.state === 'hitstun' && !afterBlock) window = foe.stun - foe.t;
    else if (foe.state === 'special' && foe.sp === 'miss') window = 0.42 - foe.t;
    else if (foe.jailT > 0) window = foe.jailT;
    if (window <= 0) return false;
    if (!afterBlock && !this.seen && foe.state !== 'hitstun' && !(foe.jailT > 0)) return false;
    if (Math.random() > L.punish && !(foe.jailT > 0)) return false;
    const opts = this.punishOptions(me, foe, d, window);
    if (!opts) {
      if (window > 0.25 && d > 60) this.dir = to;
      return false;
    }
    this.stopAll();
    this.attacks++;
    if (opts === 'special') this.press('special');
    else if (opts === 'skill' || opts === 'skill2') { this.press(opts); this.afterSkill(me, opts); }
    else if (opts === 'dl') { this.holdDown = 0.05; this.press('light'); }
    else { this.holdDown = 0; this.press('light'); }
    return true;
  },
  punishOptions(me, foe, d, window) {
    let best = null, bv = 0;
    const high = !foe.onGround() && foe.y < -100;
    const consider = (key, F, v) => {
      const T = aiHitTime(F, d);
      if (T >= window + 0.02 || !aiInRange(F, d, foe, 5)) return;
      const p = aiPredict(foe, T);
      if (!aiInRange(F, Math.abs(p.x - me.x), foe, 5)) return;
      if ((key === 'l1' || key === 'dl') && (high || p.y < -100)) return;
      if (v > bv) { bv = v; best = key; }
    };
    if (me.meter >= 100 && this.ultWouldHit(me, foe, d, false)) consider('special', aiFrame(me, 'special'), aiFrame(me, 'special').dmg * 1.2);
    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (!K || (slot === 'skill' ? me.skillCD : me.skill2CD) > 0 || K.role === 'counter' || K.role === 'self') continue;
      const S = SKILLS[id]; if (S.can && !S.can(me)) continue;
      if (K.use && !K.use(me, foe, d, this)) continue;
      if (K.groundOnly && !foe.onGround()) continue;
      consider(slot, aiFrame(me, slot), aiFrame(me, slot).dmg);
    }
    const f1 = aiFrame(me, 'l1');
    consider('l1', f1, f1.dmg * 3.2);
    consider('dl', aiFrame(me, 'dl'), aiFrame(me, 'dl').dmg * 3);
    return best;
  },
  beatJailed(me, foe, d, to) {
    const F = aiFrame(me, 'l1');
    this.queue.length = 0; this.holdDown = 0;
    if (aiInRange(F, d, foe, -6)) { this.dir = 0; this.press('light', 'jail'); }
    else this.dir = to;
  },
  respectCounter(me, foe, d, to) {
    this.stopAll();
    if (foe.skill === 'echowall') { if (d < 140) this.dir = -to; return true; }
    if (d < 200) this.dir = -to; else this.dir = 0;
    return true;
  },

  oki(me, foe, d, to) {
    const L = this.L, g = this.g;
    if (!this.okiPlan) {
      const m = this.model, escReady = foe.breakCD <= 0, top = m.wakeTop();
      let how = 'meaty';
      if (escReady && L.bait > 0.3 && (top === 'escape' || Math.random() < g.bait * 0.4 * L.bait)) how = 'bait';
      else if (foe.meter >= 100 && L.read > 0.6 && Math.random() < 0.5) how = 'bait';
      else if (top === 'block' && L.read > 0.3 && Math.random() < 0.3 + 0.5 * g.okiCharge) how = 'charge';
      else if (Math.random() < g.okiCharge * 0.5 * L.oki) how = 'charge';
      this.okiPlan = { how, t0: clock };
    }
    if (foe.state === 'knockdown' && foe.t > 0.05 && aiInv(foe, me) <= 0) {
      const F0 = aiFrame(me, 'l1');
      this.dir = d > F0.max - 10 ? to : d < F0.min ? -to : 0;
      if (aiInRange(F0, d, foe)) { this.dir = 0; this.press('light'); }
      return;
    }
    const P = this.okiPlan;
    if (foe.escInvul) { this.mode = 'bait'; this.modeT = clock; return; }
    if (!(foe.state === 'knockdown' || foe.state === 'getup' || foe.state === 'launched')) { this.mode = 'neutral'; this.okiPlan = null; return; }
    const vuln = foe.state === 'knockdown' ? Math.max(0, 0.6 - foe.t) + 0.35 : foe.state === 'getup' ? foe.invul : 1.0;
    if (P.how === 'bait') {
      const want = 230;
      this.dir = d < want - 30 ? -to : d > want + 40 ? to : 0;
      if (vuln < 0.15) this.holdDown = 0.3;
      return;
    }
    if (P.how === 'charge') {
      const F = aiFrame(me, 'cs2'), lead = F.hit;
      const want = (F.min + F.max) / 2;
      if (me.state !== 'charge') {
        this.dir = d > F.max - 20 ? to : d < F.min + 10 ? -to : 0;
        if (vuln <= lead + 0.05 && vuln > lead - 0.25 && aiInRange(F, d, foe, -10)) this.startCharge(me, foe, d, 'cs2');
        else if (vuln < lead - 0.25) { P.how = 'meaty'; }
      }
      return;
    }
    const F = aiFrame(me, 'l1');
    const want = Math.max(F.min, F.max - 25);
    this.dir = d > want + 10 ? to : d < want - 30 ? -to : 0;
    if (vuln <= F.hit + 0.01 && aiInRange(F, d, foe)) { this.dir = 0; this.press('light'); this.okiPlan.done = true; }
  },
  baitWait(me, foe, d, to) {
    const L = this.L;
    if (foe.escInvul && !foe.onGround()) {
      const land = foe.x + foe.vx * Math.max(0.1, (-foe.y) / Math.max(200, foe.vy > 0 ? foe.vy : 400));
      const want = clamp(land - to * 70, WALL, STAGE_W - WALL);
      this.dir = Math.abs(me.x - want) > 25 ? Math.sign(want - me.x) : 0;
      this.holdDown = 0;
      return;
    }
    if (foe.state === 'getup' && !foe.invul) { this.mode = 'neutral'; this.punish(me, foe, d, to, false); return; }
    if (clock - this.modeT > 1.0 && !foe.escInvul) { this.mode = 'neutral'; return; }
    this.holdDown = Math.max(this.holdDown, 0.08); this.dir = 0;
  },

  inAir(me, foe, d, to) {
    const L = this.L;
    this.dir = to;
    if (me.state !== 'air') return;
    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (!K || !K.air || (slot === 'skill' ? me.skillCD : me.skill2CD) > 0) continue;
      if (K.role === 'rush' && d < 360 && d > 60 && foe.y > me.y && Math.random() < L.skill * 0.25) { this.press(slot); return; }
      if (K.role === 'proj' && d > 140 && Math.random() < L.skill * 0.06 * (0.5 + this.g.zone)) { this.press(slot); return; }
    }
    const a1 = me.moves.a1, T = a1.su + a1.ac * 0.5, pm = aiPredict(me, T), pf = aiPredict(foe, T);
    const dx = Math.abs(pf.x - pm.x), dy = pf.y - pm.y, reach = a1.box[2] + 18 * (foe.size || 1) - 8;
    const slop = (1 - L.skill) * 70;
    if (dx < reach + slop && dy < 112 + a1.box[3] - 6 + slop && dy > a1.box[1] + 6 - slop && aiInv(foe, me) <= 0.05 && Math.random() < 0.25 + 0.75 * L.aggr) this.press('light');
    if (me.ch.fly && me.vy > -100 && me.y > -120 && d > 220 && Math.random() < 0.05) this.flyUntil = clock + rand(0.3, 0.9);
  },

  actValue(f, opp, key, d) {
    let F = aiFrame(f, key);
    if (key === 'l1' && f.ch.inkShot && (f.ink || 0) < INK_COST) F = { min: 0, max: f.moves.l1.box[2] + 18, hit: f.moves.l1.su, dmg: f.moves.l1.dmg, ht: null };
    if (!aiInRange(F, d, opp)) return 0;
    let rel = AI_ACT_REL[key] || 1;
    if (key === 'skill' || key === 'skill2') {
      const id = key === 'skill' ? f.ch.skill : f.ch.skill2, K = AI_KIT[id] || {}, cd = key === 'skill' ? f.skillCD : f.skill2CD;
      if (K.role === 'counter' || K.role === 'self') return 0;
      rel = cd <= 0 ? 1 : cd < 0.8 ? 0.5 : 0.05;
      if (K.groundOnly && !opp.onGround()) rel *= 0.2;
    } else if (key === 'special') { if (f.meter < 100) return 0; rel = 0.8; }
    return F.dmg * rel / (0.2 + aiHitTime(F, d)) * aiModeActionWeight(f, opp, key, d);
  },
  matchup(me, foe) {
    if (this.mu && this.mu.me === me.ch.id && this.mu.foe === foe.ch.id) return this.mu;
    const kit = f => [AI_KIT[f.ch.skill] || {}, AI_KIT[f.ch.skill2] || {}];
    const [fq, fr] = kit(foe);
    const reach = f => Math.max(aiFrame(f, 'l1').max, aiFrame(f, 'dl').max);
    const slotOf = test => test(fq) ? 'skill' : test(fr) ? 'skill2' : null;
    const mu = {
      me: me.ch.id, foe: foe.ch.id,
      meZone: this.hasZoning(me), foeZone: this.hasZoning(foe),
      counter: slotOf(k => k.role === 'counter'), reflect: slotOf(k => !!k.reflect), anti: slotOf(k => !!k.anti),
      reachEdge: reach(me) - reach(foe), speedEdge: me.ch.stat.walk - foe.ch.stat.walk,
      heavy: (foe.ch.stat.guardStab || 1) >= 1.25, fly: !!foe.ch.fly,
    };
    mu.rush = mu.foeZone && !mu.meZone;
    mu.kite = mu.meZone && !mu.foeZone;
    return this.mu = mu;
  },
  ready(f, slot) { return !!slot && (slot === 'skill' ? f.skillCD : f.skill2CD) <= 0.15; },
  muWeight(me, foe, key, d) {
    if (!this.L.matchup) return 1;
    const mu = this.matchup(me, foe);
    let w = 1;
    const id = key === 'skill' ? me.ch.skill : key === 'skill2' ? me.ch.skill2 : null, K = id ? AI_KIT[id] || {} : {};
    const melee = key === 'l1' || key === 'dl' || key === 'cs1' || (id && K.role === 'rush');
    if (melee && this.ready(foe, mu.counter) && d < 200) w *= 0.35;
    if (id && K.role === 'proj' && this.ready(foe, mu.reflect) && d < 520) w *= 0.3;
    if (key === 'air' && (this.ready(foe, mu.anti) || mu.fly)) w *= 0.3;
    if (key === 'cs2' && mu.heavy) w *= 1.3;
    if (mu.rush && (key === 'air' || (id && K.role === 'rush'))) w *= 1.3;
    if (mu.kite && id && K.role === 'proj') w *= 1.3;
    return Math.max(0.05, 1 + (w - 1) * this.g.adapt);
  },
  matchupMap(me, foe) {
    if (this.map && clock - this.map.t < 0.35 && this.map.foe === foe) return this.map;
    const n = 46, mine = new Float32Array(n), theirs = new Float32Array(n);
    const g = this.g, keys = AI_ACT_KEYS;
    for (let i = 0; i < n; i++) {
      const d = 20 + i * 20;
      let a = 0, b = 0;
      for (const k of keys) {
        const w = k === 'l1' || k === 'dl' ? 0.6 + g.poke : k === 'cs1' || k === 'cs2' ? 0.3 + g.charge : k === 'skill' ? 0.5 + g.qn : k === 'skill2' ? 0.5 + g.rn : k === 'air' ? 0.3 + g.jumpIn : 1;
        a = Math.max(a, this.actValue(me, foe, k, d) * w);
        b = Math.max(b, this.actValue(foe, me, k, d));
      }
      mine[i] = a; theirs[i] = b;
    }
    let best = 0, bv = -1e9;
    const aw = 0.5 + this.g.aggr, cw = this.L.matchup ? 1 - 0.5 * this.g.aggr : 0.3;
    for (let i = 0; i < n; i++) {
      const v = mine[i] * aw - theirs[i] * cw - (i > 22 ? (i - 22) * 2 : 0);
      if (v > bv) { bv = v; best = i; }
    }
    let want = (20 + best * 20) * this.g.range;
    if (this.L.matchup) {
      const mu = this.matchup(me, foe);
      const a = Math.min(1, this.g.adapt);
      if (mu.rush) want *= 1 - 0.2 * a;
      if (mu.kite) want = Math.max(want, want + (340 - want) * a);
      if (this.ready(foe, mu.counter) && want < 220) want += 50 * a;
    }
    want = Math.max(58, want);
    this.map = { t: clock, foe, mine, theirs, want };
    return this.map;
  },

  neutral(me, foe, d, to) {
    const L = this.L, g = this.g;
    this.dir = 0;
    if (this.err()) {
      this.stepDir = Math.random() < 0.5 ? to : -to; this.stepT = clock + rand(0.2, 0.45); this.dir = this.stepDir;
      if (d < aiFrame(me, 'l1').max * 1.7 + 30 && Math.random() < 0.3) this.press('light');
      return;
    }
    if (this.watch2v2(me, foe, d, to)) return;
    if (this.aiTeamTactics(me, foe, d, to)) return;
    if (typeof this.aiRelayAndInk === 'function' && this.aiRelayAndInk(me, foe, d, to)) return;
    const cm = typeof squadAiMod === 'function' ? squadAiMod(me, foe, d) : (M.cmd ? cmdAiMod(me, foe, d) : null);
    if (cm && cm.retreat && !this.holdAtk) {
      this.dir = cm.dir || -to;
      if (d < 170 && (foe.state === 'attack' || foe.state === 'skill')) this.holdDown = Math.max(this.holdDown, 0.18);
      return;
    }
    if (cm && cm.dir && !this.holdDown && !this.holdAtk) { this.dir = cm.dir; return; }
    if (this.feint && clock < this.feint.end) { this.dir = clock < this.feint.turn ? to : -to; return; }
    if (L.bait >= 0.6 && me.onGround() && (!this.feint || clock > this.feint.end + 2.5)
      && d < aiFrame(me, 'l1').max + 110 && d > aiFrame(me, 'l1').max - 10 && Math.random() < 0.05 * L.bait) {
      this.feint = { turn: clock + 0.14, end: clock + 0.34 }; this.dir = to; return;
    }
    const isMayhem = M.mode === 'mayhem' || (typeof mayhemOn === 'function' && mayhemOn());
    const ultWeight = aiModeActionWeight(me, foe, 'special', d) * (isMayhem ? 1.2 : 1) * (cm && cm.ultMul ? cm.ultMul : 1);
    const ultOk = typeof teamUltAllowed !== 'function' || teamUltAllowed(me, foe);
    if (me.meter >= 100 && ultOk && this.ultWouldHit(me, foe, d, false) && Math.random() < Math.min(1, L.ult * (1 - g.ultSave * 0.6) * ultWeight)) { this.press('special'); return; }
    if (Math.random() > L.skill && Math.random() < 0.12) {
      const slot = Math.random() < 0.5 ? 'skill' : 'skill2', F = aiFrame(me, slot);
      const role = (AI_KIT[slot === 'skill' ? me.ch.skill : me.ch.skill2] || {}).role;
      const plausible = F.max > 0 ? d < F.max * 1.5 + 60 : role === 'counter' ? d < 220 && L.skill < 0.7 : true;
      if ((slot === 'skill' ? me.skillCD : me.skill2CD) <= 0 && plausible) { this.press(slot); return; }
    }
    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (K && K.role === 'self' && (slot === 'skill' ? me.skillCD : me.skill2CD) <= 0 && (!SKILLS[id].can || SKILLS[id].can(me)) && K.use && K.use(me, foe, d, this) && Math.random() < L.skill) { this.press(slot); return; }
    }
    if (!foe.onGround() && foe.state !== 'launched' && !foe.escInvul && this.antiAir(me, foe, d, to)) return;
    if (foe.state === 'charge') { const F = aiFrame(foe, 'cs2'); if (d < F.max + 60) { this.dir = -to; return; } }
    const sit = typeof this.evaluateSituation === 'function' ? this.evaluateSituation(me, foe, d, to) : null;
    if (sit && sit.posture === 'retreat' && L.read >= 0.3 && !this.holdAtk) {
      if (sit.selfCornered && d < 220 && me.onGround()) {
        this.dir = to;
        if (this.chance(0.18)) this.plan([['jump', 0], ['jump', 0.22]]);
        return;
      }
      if (d < sit.eff.idealMax + 90) {
        this.dir = -to;
        if (d < 165 && (foe.state === 'attack' || foe.state === 'skill')) this.holdDown = Math.max(this.holdDown, 0.18);
        const ps = this.projSlot(me);
        if (ps && d > 170 && aiInRange(aiFrame(me, ps), d, foe) && this.chance(0.32 * L.skill)) { this.press(ps, 'retreat_poke'); }
        return;
      }
    }
    if (sit && sit.posture === 'support' && sit.allyNeed && sit.allyNeed.ally && L.read >= 0.3) {
      const a = sit.allyNeed.ally;
      if (me.ch.id === 'qingluan' && me.skill2CD <= 0 && Math.abs(a.x - me.x) < 280) { this.press('skill2', 'support_heal'); return; }
      if (Math.abs(a.x - me.x) > 220) { this.dir = Math.sign(a.x - me.x) || to; return; }
    }
    const map = this.matchupMap(me, foe), i = Math.max(0, Math.min(45, Math.round((d - 20) / 20)));
    let bestKey = null, bv = 0;
    const flying = L.read >= 0.3 ? this.incomingProj(me, 0.8) : null;
    for (const k of AI_ACT_KEYS) {
      if (k === 'special') continue;
      let v = this.actValue(me, foe, k, d);
      if (v <= 0) continue;
      if (flying && (k === 'cs1' || k === 'cs2' || aiHitTime(aiFrame(me, k), d) > flying.t - 0.03)) continue;
      if (k === 'skill' || k === 'skill2') {
        const id = k === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id] || {};
        if ((k === 'skill' ? me.skillCD : me.skill2CD) > 0) continue;
        if (SKILLS[id].can && !SKILLS[id].can(me)) continue;
        if (K.use && !K.use(me, foe, d, this)) continue;
        if (K.role === 'proj' && foe.state === 'skill' && AI_KIT[foe.skill] && AI_KIT[foe.skill].reflect) continue;
        if (K.jail) v *= 2;
        if (K.role === 'proj') v *= 0.5 + g.zone;
        v *= (k === 'skill' ? 0.5 + g.qn : 0.5 + g.rn) * (cm && cm.skillMul ? cm.skillMul : 1);
      } else if (k === 'cs1' || k === 'cs2') {
        v *= (0.25 + g.charge) * (k === 'cs2' && this.habit('blockRate', 0.5) > 0.55 ? 1.5 : 1);
        const foeReach = Math.max(aiFrame(foe, 'l1').max, aiFrame(foe, 'dl').max) + 18 * (me.size || 1) - 18;
        if (AI_FREE.includes(foe.state) && d < foeReach + 70) v *= 1 - 0.85 * L.skill;
        const fq = AI_KIT[foe.ch.skill] || {}, fr = AI_KIT[foe.ch.skill2] || {};
        if (AI_FREE.includes(foe.state) && (foe.ch.inkShot || (fq.role === 'proj' && foe.skillCD <= 0.6) || (fr.role === 'proj' && foe.skill2CD <= 0.6))) v *= 1 - 0.8 * L.skill;
        if (this.habit('aggr', 0.5) > 0.65) v *= 0.7;
        if (this.habit('jumpRate', 0.2) > 0.45) v *= 0.7;
      }
      else if (k === 'air') v *= g.jumpIn;
      else v *= 0.6 + g.poke;
      v *= this.muWeight(me, foe, k, d);
      if (sit && typeof this.evalSkillEffectiveness === 'function') v *= this.evalSkillEffectiveness(me, foe, k, d, sit);
      const F = aiFrame(me, k);
      if ((k === 'skill' || k === 'skill2') && F.blockable !== false && typeof F.adv === 'number' && AI_FREE.includes(foe.state)) {
        const pBlock = this.habit('blockRate', 0.5), foeFast = Math.min(aiFrame(foe, 'l1').hit, aiFrame(foe, 'dl').hit || 9);
        if (F.adv < -(foeFast + 0.03)) v *= 1 - 0.7 * pBlock * L.punish;
        else if (F.adv > 0.1) v *= 1 + 0.3 * pBlock * L.punish;
      }
      if (F.blockable !== false && (foe.state === 'block' || foe.state === 'blockstun')) v *= (foe.guard || 100) < 40 ? 0.9 : 0.35;
      if (foe.state === 'skill' && AI_KIT[foe.skill] && AI_KIT[foe.skill].role === 'counter' && k !== 'cs2') v *= 0.05;
      if (v > bv) { bv = v; bestKey = k; }
    }
    const hpRatio = (me.hp / Math.max(1, me.maxHp)) - (foe.hp / Math.max(1, foe.maxHp));
    const rushing = L.lead > 0 && hpRatio < -0.03 && !M.ot && M.timer < 18;
    const riskMod = rushing ? 1.6 : hpRatio < -0.2 ? 1.25 : hpRatio > 0.25 ? 0.85 : 1.0;
    const teamOffenseMul = (typeof isMulti === 'function' && isMulti()) ? 1.18 : 1;
    const postureAggr = sit ? (sit.posture === 'press' ? 1.14 : sit.posture === 'defend' ? 0.72 : sit.posture === 'kite' ? 0.88 : sit.posture === 'retreat' ? 0.55 : 1.0) : 1.0;
    const aggr = Math.min(1, L.aggr * (0.45 + g.aggr) * riskMod * postureAggr * (cm ? cm.aggr : 1) * teamOffenseMul);
    const foeBusy = foe.state === 'walk' || (foe.state === 'attack' && foe.t > foe.move.su) || foe.state === 'air';
    const bvFloor = (typeof isMulti === 'function' && isMulti()) ? 14 : 18;
    const go = bestKey && aiInv(foe, me) <= 0.05 && Math.random() < aggr * (foeBusy ? 1 : 0.74) && bv > bvFloor * (1.2 - aggr);
    if (go) { this.attacks++; return this.doAct(me, foe, d, to, bestKey); }
    const profile = aiHeroTactic(me.ch.id);
    let want = map.want * profile.range * (cm ? cm.range : 1);
    if (sit && L.read >= 0.25) {
      const effTarget = sit.posture === 'press' ? sit.eff.idealMin
        : sit.posture === 'kite' ? sit.eff.idealMax
        : sit.posture === 'defend' ? Math.max(sit.eff.sweetspot, sit.eff.idealMin + 45)
        : sit.posture === 'retreat' ? sit.eff.idealMax + 95
        : sit.eff.sweetspot;
      want = want * 0.45 + effTarget * 0.55;
    }
    if (rushing) want *= 0.8;
    const arena = typeof mapNow === 'function' ? mapNow() : null, env = M.mapEnv;
    if (arena && arena.ice && typeof mapGrip === 'function' && mapGrip(me) < 1) want *= 1.04;
    if (arena && arena.wind && env && env.wOn > 0 && Math.sign(env.wDir) === to) want += Math.min(45, arena.wind.push * 0.08);
    const guardPct = me.guard / Math.max(1, me.maxGuard), hpPct = me.hp / Math.max(1, me.maxHp);
    if (arena && arena.fog && (guardPct < 0.45 || (hpPct < 0.55 && aiScrollIds(me).some(id => id === 'meditation' || id === 'second_wind')))) {
      const fog = arena.fog, u = me.x / STAGE_W;
      if (u < fog.from || u > fog.to) { const center = (fog.from + fog.to) * STAGE_W / 2; this.dir = Math.sign(center - me.x); return; }
    }
    if (d > want + 25) { this.dir = to; this.stepT = 0; }
    else if (d < want - 30) { this.dir = -to; this.stepT = 0; }
    else if (clock < (this.stepT || 0)) this.dir = this.stepDir || 0;
    else {
      if (Math.random() < g.back * 0.4) this.stepDir = -to;
      else if (map.theirs[i] > map.mine[i] && Math.random() < L.block * 0.4 + (cm ? cm.block : 0)) { this.stepDir = 0; this.holdDown = 0.15; }
      else this.stepDir = Math.random() < 0.35 ? to : Math.random() < 0.5 ? -to : 0;
      this.stepT = clock + rand(0.16, 0.45);
      this.dir = this.stepDir;
    }
    if (L.bait > 0.5 && d < aiFrame(me, 'l1').max + 40 && Math.random() < 0.06 * g.bait && this.model.aggr > 0.4) { this.press('light', 'feint'); this.holdDown = 0.08; }
  },
  doAct(me, foe, d, to, key) {
    switch (key) {
      case 'l1': this.holdDown = 0; this.press('light'); return;
      case 'dl': this.holdDown = 0.05; this.press('light'); return;
      case 'cs1': case 'cs2': this.startCharge(me, foe, d, key); return;
      case 'air': this.dir = to; this.plan([['jump', 0], ['light', 0.58]]); return;
      default: this.press(key); this.afterSkill(me, key);
    }
  },
  antiAir(me, foe, d, to) {
    const L = this.L, g = this.g;
    if (d > 340 || Math.random() > L.punish * (0.3 + g.antiAir)) return false;

    for (const slot of ['skill', 'skill2']) {
      const id = slot === 'skill' ? me.ch.skill : me.ch.skill2, K = AI_KIT[id];
      if (K && K.anti && (slot === 'skill' ? me.skillCD : me.skill2CD) <= 0) {
        const F = aiFrame(me, slot);
        const tHit = F.hit || 0.12;
        const predY = foe.y + foe.vy * tHit + 0.5 * GRAV * (foe.state === 'launched' ? 0.6 : 1) * tHit * tHit;
        const predX = foe.x + (foe.vx || 0) * tHit;
        const predD = Math.abs(predX - me.x);
        if (predD <= (F.max || 220) + 25 && predY > -160 && predY < -20) {
          this.press(slot); return true;
        }
      }
    }

    const F = aiFrame(me, 'l1'), t = F.hit || 0.08;
    const gEff = GRAV * (foe.state === 'launched' ? 0.6 : 1);
    const fy = foe.y + foe.vy * t + 0.5 * gEff * t * t;
    const fx = foe.x + (foe.vx || 0) * t;
    const predDist = Math.abs(fx - me.x);

    if ((foe.vy >= -80 || fy > -120) && fy < 10 && predDist <= F.max + 15) {
      if (Math.sign(fx - me.x) !== me.face && (fx - me.x) !== 0) {
        this.dir = Math.sign(fx - me.x);
      }
      this.press('light');
      return true;
    }

    if (me.ch.id === 'lingshuang') {
      const tipMin = F.max * 0.72, tipMax = F.max * 0.98;
      if (predDist < tipMin) { this.dir = -to; }
      else if (predDist > tipMax) { this.dir = to; }
    }

    if (predDist < 220 && foe.vy > 60 && fy > -140) {
      if (L.block > 0.6 && Math.random() < L.block) {
        this.holdDown = 0.22; return true;
      }
    }
    return false;
  },
  startCharge(me, foe, d, kind) {
    this.chargeTo = kind;
    if (this.L.error >= 0.15) { this.dir = 0; this.plan([['chargeStart', 0.16 + this.L.error * 0.5]]); return; }
    this.holdAtk = 9; this.chargeT0 = clock; this.c.atkT = clock - 0.001;
  },
  hasZoning(f) {
    const q = AI_KIT[f.ch.skill], r = AI_KIT[f.ch.skill2];
    return (q && q.role === 'proj') || (r && r.role === 'proj') || !!f.ch.inkShot;
  },
  ultWouldHit(me, foe, d, inCombo) {
    const U = AI_ULT[me.ch.ult] || {}, F = aiFrame(me, 'special');
    if (aiInv(foe, me) > 0.1 || foe.hp <= 0) return false;
    if (U.sure && !U.sure(me, foe, d)) return false;
    if (U.heal) return true;
    const stuck = AI_HURT.includes(foe.state) || foe.state === 'getup' || foe.jailT > 0 || foe.rooted || (foe.state === 'attack' && foe.t > foe.move.su) || foe.state === 'skill';
    if (U.contact) return aiInRange(F, d, foe, -10) && (stuck || this.L.ult < 0.9 || foe.breakCD > 0.5);
    if (!aiInRange(F, d, foe, 0)) return false;
    return stuck || foe.breakCD > 1.5 || this.L.ult < 0.9;
  },

  keepAway(me, foe, d, to) {
    const L = this.L;
    const far = 420;
    if (d < far) this.dir = -to; else this.dir = 0;
    if (d < 200 && foe.state === 'attack') this.holdDown = 0.25;
    if (this.hasZoning(me) && Math.random() < 0.4) { const ps = this.projSlot(me); if (ps && d > 200 && aiInRange(aiFrame(me, ps), d, foe)) { this.press(ps); return; } if (me.ch.inkShot && (me.ink || 0) > 40 && d > 200) { this.press('light'); return; } }
    const cornered = (me.x < WALL + 140 && to > 0) || (me.x > STAGE_W - WALL - 140 && to < 0);
    if (cornered && d < 260 && me.onGround()) { this.dir = to; this.plan([['jump', 0], ['jump', 0.24]]); }
  },

  dodgeAvalanche(me, foe, to, free) {
    if (this.avaKey !== this.ev) { this.avaKey = this.ev; this.avaRoll = Math.random(); }
    if (this.avaRoll > this.L.block) return false;
    let y = foe.y, vy = foe.vy, t = 0;
    const fast = Math.abs(me.x - foe.x) < 90 && foe.t > 0.18;
    while (t < 1.5 && !(t > 0.15 - foe.t && y >= 0)) { if (fast && vy > -300) vy += 1400 * STEP; vy += GRAV * STEP; y += vy * STEP; t += STEP; }
    this.stopAll(); this.holdDown = 0;
    if (!me.onGround()) { this.dir = -to; return true; }
    if (free && t < 0.5 && t > 0.14) { this.press('jump'); this.dir = -to; return true; }
    if (t <= 0.14 && me.breakCD <= 0) { this.press('dash'); return true; }
    this.dir = -to;
    return true;
  },
});
