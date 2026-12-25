/** @module src/data/heroes/13-liying.js — 13 Liying module. */

defHero({
  id: 'liying', skin: 'li', en: 'Li Ying',
  bal: { normal: 1.0, skill: 1.0, ult: 1.0, cd: 1.0, hp: 1.0 },
  char: { name: '离影', role: '离魂刀客', diff: 3, escCD: 8.5, skill: 'mistmark', skill2: 'mistswap', ult: 'mistarray', passive: 'mist',
    passiveName: '离魂', passiveDesc: '能把一缕魂留在原地化作雾身（最多 3 个，存在 12 秒，挨 3 下就碎）。雾身会自己走向对手出刀，伤害很低且不削减对手架势，但每刀都会为该对手独立叠加 2 层「影印」；叠满 25 层时立即引爆魂噬重创该对手，并使离影获得「影落破势」瞬移时机——按 R 可直瞬至该对手正上方发动强力下劈，瞬间清零其全部架势并触发破防。渡影（R）平时可获 0.25 秒霸体、回少量血，并在 0.5 秒时空凝滞中瞬移至雾身。',
    stat: { hp: 815, walk: 1.0, speed: 0.92, dmg: 1.0, reach: 1.0, swing: 0.9, jump: 1.0, weight: 0.95, defRating: 1.0, guardMax: 95, guardStab: 1.0, guardChip: 0.10, guardRegen: 28, poise: 1.0, size: 0.95 }, hitFeel: 0.85,
    jumps: 1,
    // 雾身（2026-12 同学投稿改版）：不再放剑气，自己走向最近的对手出刀；挨 hits 下就碎；渡影回 swapHeal 点血（再乘气血倍率）。
    // walk 走路速度（像素/秒），reach 出刀距离，atkCD 两刀间隔，atkDmg / atkMark 每刀伤害和影印层数；dashDmg / dashMark 是万影归一冲刺那一下。
    clone: { max: 3, life: 12, leash: 0, hits: 3, walk: 260, reach: 92, atkCD: 1.4, atkDmg: 7, atkMark: 1, swapHeal: 20, dashDmg: 8, dashMark: 3, swapSeal: 0.1, swapLand: 0.08, swapInvul: 0.12, swapArmor: 0.25, swapFreeze: 0.5, swapPathDmg: 65, swapPathPad: 30, breakMeter: 5, shadowMarkMax: 25, shadowBurstDmg: 85, shadowExecDmg: 75, shadowExecWindow: 5.0 },
    look: { body: '#1c2a30', shade: '#0e171b', outline: '#7fd6e0', outlineA: .85, scarf: '#5cc8d6', slash: '120,215,225', blade: '#e6fbff', hair: '#122026', head: 'mist-veil', weapon: 'willowsaber' },
    profile: { weapon: '雁翎弯刀', bio: '千雾泽孤行刀客，以弧刃雁翎弯刀裁雾留魂，借雾身虚实易位破阵。' },
    ai: { range: [80, 200] }, beats: ['tieshan', 'gouchen'], weakTo: ['lingque', 'yanling'] },
  forest: {
    title: '离影传 · 雾泽寻踪', place: '千雾泽',
    synopsis: '千雾泽的雾一夜之间变成了妖雾，雾里走出来的全是妖物。离影提刀入雾，要找回被雾吞掉的师门。',
    stageNames: ['雾锁渡口', '影落芦荡', '一身两处', '魂归雾心', '散雾见月'],
    waveDialogues: [
      '离影：「雾是我的地方。你们借雾藏身，就别怪我借雾杀人。」',
      '离影：「打碎的那个不是我。下一刀从哪边来，你猜？」',
      '离影：「留影在左，换影在右，你们的爪子永远慢一步。」',
      '离影：「同袍在前，雾身在后，今夜这片泽子不留一只妖！」'
    ],
    bossIntro: '离影：「三侠六技的融魂魔首？我这一缕魂，够你追到天亮。」'
  },
  saga: {
    title: '离影传 · 雾中人', motive: '离影的师父在千雾泽里消失了，只在渡口留下一具不会散的雾身，一直指着泽子深处。',
    nodes: [
      { place: '千雾泽', name: '渡口', fight: { foe: 'feiying', lv: 'normal', goal: 'ko' },
        pre: [['', '渡口的雾身已经站了三个月，师父的刀尖一直指着泽子深处。'], ['绯影', '影楼也在找这具雾身的主人。他欠楼主一条命。'], ['离影', '他欠的债，我来问清楚再说。'], ['绯影', '那就先过我这一关。']],
        post: [['绯影', '你换位的时候，我看见雾里有第三个人。'], ['离影', '那是我师父留下的。']] },
      { place: '古寺', name: '问心', fight: { foe: 'leiming', lv: 'normal', goal: 'fast', time: 60 },
        pre: [['', '古寺的钟每天响三次，第三次的时候，雾会退开一条路。'], ['雷鸣', '你师父来过这里，问我一个人能不能活成两个人。'], ['离影', '你怎么答的？'], ['雷鸣', '我说先打一场，打完你就知道了。']],
        post: [['雷鸣', '你出刀的时候，人在这里；收刀的时候，魂已经在别处。'], ['雷鸣', '你师父也是这样。他最后一次来，留下的只有魂。']] },
      { place: '月镜湖', name: '真身', fight: { foe: 'yuehua', lv: 'hard', goal: 'ko', foeSc: ['bx_regen'] },
        pre: [['', '月镜湖照得出人的真身。离影站在湖边，湖里却有两个她。'], ['月华', '湖里那个才是你。站在岸上的，是你留下的雾。'], ['离影', '胡说。'], ['月华', '那就用刀告诉我，哪一个会流血。']],
        post: [['月华', '两个都会流血。你师父当年也一样。'], ['月华', '他是自己走进雾里的。他不想被找到。']],
        choice: { q: '师父是自己走进雾里的。', opts: [
          { t: '还是要找到他', f: 'seek', say: [['离影', '他不想被找到，是他的事。我想找，是我的事。'], ['月华', '那就往雾心去。路上别回头。']] },
          { t: '收起雾身，回师门', f: 'stay', say: [['离影', '他留的那具雾身，我替他守着。'], ['月华', '守着也好。只是有人不会让你守。']] }] } },
      { place: '竹海', name: '迷途', fight: { foe: 'qingfeng', lv: 'hard', goal: 'survive', time: 50, hp: 0.7, foeSc: ['bx_haste'] },
        pre: [['', '竹海里的雾最浓，青锋的剑光在雾里一闪一闪。'], ['青锋', '雾里的妖物越来越多，都是从雾心里爬出来的。'], ['离影', '雾心里有我要找的人。'], ['青锋', '那就撑过这一阵，我替你开路。']],
        post: [['青锋', '你的雾身替我挡了三刀。'], ['青锋', '雾心就在前面。听说那里的人，影子比身子还实。']] },
      { place: '雾心', name: '归一',
        pre: { seek: [['', '雾心里站着一个人，脸和离影一模一样，手里握着师父的刀。'], ['离影', '你是谁？'], ['', '那人不说话，只是举起了刀。']],
          stay: [['', '离影回到渡口，师父的雾身前站着一个拖着铁链的人。'], ['勾陈', '有人出钱买这具雾身。说是能卖个好价钱。'], ['离影', '它不卖。']] },
        fight: { seek: { foe: 'liying', lv: 'impossible', goal: 'ko', foeSc: ['bx_enrage', 'bx_haste'] },
          stay: { foe: 'gouchen', lv: 'impossible', goal: 'ko', foeSc: ['bx_armor', 'bx_venom'] } },
        end: { seek: { title: '影归', text: [['', '那人倒下的时候化成了雾，雾里只剩下师父的刀。'], ['', '离影这才明白，师父早就把自己的魂全留在了雾里，雾心里的那个人，是他留给徒弟的最后一课。'], ['', '后来千雾泽的雾散了。渡口上常常站着两个离影，一个在等人，一个在看路。']] },
          stay: { title: '守雾', text: [['勾陈', '……一具雾身，值得你拼成这样？'], ['离影', '值得。它在等一个人回来。'], ['', '那年冬天，渡口的雾身第一次动了。它转过身，把刀尖指向了离影身后，那里站着一个满头白发的老人。']] } } },
    ] },
});
