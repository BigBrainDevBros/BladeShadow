/** @module src/data/10-modes.js — 10 Modes module. */

const MODES = {
  cpu: { bp: 'duel', local: true, foe: '电脑' },
  cpuWatch: { bp: 'duel', local: true, sides: ['苍龙 (AI)', '赤凤 (AI)'] },
  chaos: { bp: 'open', local: true, foe: '电脑' },
  mayhem: { bp: 'open', local: true, foe: '电脑' },
  maps: { bp: 'open', local: true, foe: '电脑' },   // 山河异境：投票选地图（src/data/12-maps.js）
  cuju: { bp: 'open', local: true, foe: '电脑' },   // 墨球蹴鞠：把墨球打进对方球门（src/game/04-modes/22-modes-09-cuju/）
  cuju2v2: { bp: 'duo', team: true, local: true, us: '我方战队', foe: '敌方战队' },   // 2v2 墨球蹴鞠
  koth: { bp: 'open', local: true, foe: '电脑' },   // 灵坛争锋：占领灵坛 + 无限复活
  koth2v2: { bp: 'duo', team: true, local: true, us: '我方战队', foe: '敌方战队' },   // 2v2 灵坛争锋
  party: { bp: 'open', local: true, foe: '电脑' },   // 江湖百戏：轮换趣味小游戏
  bastion: { bp: 'open', local: true, foe: '电脑' },   // 天枢城·守境：多人守城+肉鸽+灵侍+流派装备
  melee: { bp: 'large5', squadBp: { 3: 'large3', 5: 'large5', 8: 'large8', 10: 'large10', 16: 'large16' }, team: true, local: true, us: '我方大军', foe: '敌方大军' },   // 群雄会战：3v3 ~ 16v16 同屏大混战（含 10v10 全 20 侠客无镜像）
  ctf: { bp: 'large5', squadBp: { 2: 'large2', 3: 'large3', 5: 'large5', 8: 'large8', 10: 'large10' }, team: true, local: true, us: '我方战队', foe: '敌方战队' },   // 夺旗争锋：2v2 ~ 10v10 团队夺旗（完整禁选）
  quad: { bp: 'solo', local: true },   // 四象争锋：2v2v2v2 ~ 8v8v8v8 四方混战（8–32 人同屏，选自己的侠客，其余由电脑补齐）
  gauntlet: { bp: 'solo', local: true },   // 无尽试炼：逐波递增车轮生存战
  tag3: { bp: 'trio', team: true, local: true, foe: '敌方战队' },
  tower: { bp: 'solo', local: true },
  stage: { bp: 'solo', local: true },
  train: { bp: 'solo', local: true },
  world: { bp: 'solo', local: true },
  raid: { bp: 'squad3', squadBp: { 2: 'squad2' }, team: true, local: true, sides: ['同袍义军', '融魂魔首'] },
  '2v2': { bp: 'duo', team: true, local: true, us: '我方战队', foe: '敌方战队' },
};
const MODE_DEFAULT = { bp: 'duel' };

const ROOM_MODES = {
  normal: { bp: 'trioSnake', team: true, slots: [[0], [1]] },
  chaos: { bp: 'open', slots: [[0], [1]], rule: 'chaos' },
  mayhem: { bp: 'open', slots: [[0], [1]], rule: 'mayhem' },
  maps: { bp: 'open', slots: [[0], [1]], rule: 'maps' },   // 山河异境：两边各投一票选地图
  cuju: { bp: 'open', slots: [[0], [1]], rule: 'cuju' },   // 墨球蹴鞠：好友房联机踢球
  cuju2v2: { bp: 'duo', team: true, us: '我方战队', slots: [[0, 2], [1, 3]], four: true, rule: 'cuju' },   // 2v2 墨球蹴鞠好友房
  koth: { bp: 'open', slots: [[0], [1]], rule: 'koth' },   // 灵坛争锋：好友房抢坛
  koth2v2: { bp: 'duo', team: true, us: '我方战队', slots: [[0, 2], [1, 3]], four: true, rule: 'koth' },   // 2v2 灵坛争锋好友房
  party: { bp: 'open', slots: [[0], [1]], rule: 'party' },   // 江湖百戏：好友房趣味百戏
  bastion: { bp: 'open', slots: [[0], [1]], rule: 'bastion' },   // 天枢守境：随时加入传音守城与远征
  melee: { bp: 'open', slots: [[0], [1]], rule: 'melee', teamSize: 8 },   // 群雄会战：联机大型团战（支持至 16v16 = 32 人）
  ctf: { bp: 'open', slots: [[0], [1]], rule: 'ctf', teamSize: 8 },   // 夺旗争锋：联机团队夺旗
  quad: { bp: 'open', slots: [[0], [1]], rule: 'quad', teamSize: 4 },   // 四象争锋：联机四方混战（支持至 8v8v8v8 = 32 人）
  pp_cc: { bp: 'duo', team: true, us: '我方战队', slots: [[0], [2]], four: true },
  pp_pp: { bp: 'duo', team: true, us: '我方战队', slots: [[0, 2], [1, 3]], four: true },
  raid: { bp: 'squadNet', team: true, us: '我方战队', slots: [[0], [2]], raid: true },   // 房主 A、好友 C、电脑同袍 D 一起打魔首 B
  tournament: { bp: 'open', slots: [[0], [1]], rule: 'tournament' },   // 武林大会：联机单败淘汰赛（4/8/16人，含实时观战）
};
