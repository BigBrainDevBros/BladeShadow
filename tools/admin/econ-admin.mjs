#!/usr/bin/env node
/** @module tools/admin/econ-admin.mjs — Econ Admin module. */

import process from 'node:process';
import { randomBytes } from 'node:crypto';

// --- Constants & State ---
const API = (process.env.RENYING_CLOUD_API || 'https://renying.evengao6688.workers.dev').replace(/\/+$/, '');
const [cmd, ...rest] = process.argv.slice(2);

// --- Internal Helpers ---
function die(msg) { console.error(msg); process.exit(1); }
function need(name) { const v = process.env[name]; if (!v) die(`先设好环境变量 ${name}（和 Cloudflare Worker 上设的一样）`); return v; }
function secret() { const v = need('ADMIN_SECRET').trim(); if (v.length < 16) die('ADMIN_SECRET 至少要 16 位，短的服务器不认（用 openssl rand -hex 24 生成一个）'); return v; }

async function admin(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret() },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(e => die(`连不上 ${API}：${e.message}`));
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.ok) die(`服务器返回 ${res.status}：${j.error || j.err || '未知错误'}${res.status === 404 && !j.error ? '（Worker 是不是还没更新到带管理后台的版本？）' : ''}`);
  return j;
}

function parse(list) {
  const pos = [], o = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i], m = /^--(why|note|days|uses|kind|format|tag|title)(?:=(.*))?$/s.exec(a);
    if (a === '--new') o.new = true;
    else if (a === '--create') o.create = true;
    else if (a === '--unlock-all') o.unlockAll = true;
    else if (a === '--reset') o.reset = true;
    else if (m) o[m[1]] = m[2] !== undefined ? m[2] : list[++i];
    else pos.push(a);
  }
  return { pos, o };
}

// --- Constants & State ---
const { pos, o } = parse(rest);

// --- Internal Helpers ---
const why = () => { const w = String(o.why || '').trim(); if (w.length < 2) die('要用 --why 写上原因（至少 2 个字），会记进流水'); return w; };
const int = (v, what) => { const n = Number(String(v).replace(/^\+/, '')); if (!Number.isInteger(n)) die(`${what} 要写整数：${v}`); return n; };
const time = t => t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '-';
const ago = t => { if (!t) return '-'; const s = (Date.now() - t) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' 分钟前' : s < 86400 ? Math.round(s / 3600) + ' 小时前' : Math.round(s / 86400) + ' 天前'; };
const stuff = d => [d.ink ? `墨锭 ${d.ink > 0 ? '+' : ''}${d.ink}` : '', ...Object.entries(d.cases || {}).map(([c, n]) => `${c} ${n > 0 ? '+' : ''}${n}`),
  d.term ? `货郎 ${d.term > 0 ? '+' : ''}${d.term}` : '', d.tags ? `改名标签 ${d.tags > 0 ? '+' : ''}${d.tags}` : '',
  d.sigils ? `徽记碎片 ${d.sigils > 0 ? '+' : ''}${d.sigils}` : '', d.unlockAll ? '一键全满配' : '',
  ...(d.skins || []).map(s => `${s.k}${s.st >= 0 ? `@${s.st}` : ''}`)].filter(Boolean).join('，');
function amounts(list, withItems) {
  const b = { ink: 0, cases: {}, term: 0, tags: 0, give: [], take: [] };
  for (const a of list) {
    const m = /^([a-z0-9_]+)=(.+)$/.exec(a);
    if (!m) die(`看不懂「${a}」：要写成 ink=500、c1=2 这样`);
    const [, k, v] = m;
    if (k === 'ink' || k === 'term' || k === 'tags') b[k] += int(v, k);
    else if (/^c[0-9]+$/.test(k)) b.cases[k] = (b.cases[k] || 0) + int(v, k);
    else if (withItems && k === 'sigils') b.sigils = (b.sigils || 0) + int(v, '徽记碎片');
    else if (withItems && k === 'badge') { const [id, tier] = v.split(':'); (b.badges ||= {})[id] = tier === 'none' ? '' : (tier || 'silver'); }
    else if (withItems && k === 'pet') { const [id, tier] = v.split(':'); (b.pets ||= {})[id] = tier === 'none' ? '' : (tier || 'basic'); }
    else if (withItems && k === 'badgeeq') { const [h, id] = v.split(':'); (b.badgeEquip ||= {})[h] = id === 'none' ? '' : (id || ''); }
    else if (withItems && k === 'peteq') { const [h, id] = v.split(':'); (b.petEquip ||= {})[h] = id === 'none' ? '' : (id || ''); }
    else if (withItems && k === 'stance') { const [h, st] = v.split(':'); (b.stances ||= {})[h] = int(st, '架势'); }
    else if (withItems && k === 'skill') { const [h, sl, vr] = v.split(':'); ((b.skills ||= {})[h] ||= {})[sl] = vr || 'std'; }
    else if (withItems && k === 'give') { const [key, st] = v.split('@'); b.give.push({ k: key, st: st === undefined ? -1 : int(st, '斩数') }); }
    else if (withItems && k === 'take') b.take.push(int(v.replace(/^#/, ''), '饰品编号'));
    else die(`不认识「${k}」：能写 ink、c1～c11、term、tags${withItems ? '、sigils、badge、pet、badgeeq、peteq、stance、skill、give、take' : ''}`);
  }
  return b;
}

// --- Module Execution ---
if (cmd === 'whoami') {
  const j = await admin('GET', '/api/admin/whoami');
  console.log(`口令对了。流水里记成：${j.who}（服务器时间 ${time(j.now)}）`);
} else if (cmd === 'stats') {
  const j = await admin('GET', '/api/admin/stats');
  console.log(`注册账号 ${j.users}（今天新注册 ${j.newToday}）· 有武库存档的 ${j.accounts} · 全服墨锭 ${j.inkTotal}`);
  console.log(`玩家市场在卖 ${j.open} 单 · 24 小时成交 ${j.deals24} 单、${j.dealInk24} 墨锭 · 封禁中 ${j.banned} 个号 · 经济数值 ${j.cfgId ? `第 ${j.cfgId} 版` : '默认'}`);
} else if (cmd === 'find') {
  const j = await admin('GET', '/api/admin/find?q=' + encodeURIComponent(pos[0] || ''));
  if (!j.users.length) console.log('没找到');
  for (const u of j.users) console.log(`  ${u.username}  ${u.id}  墨锭 ${u.ink === null || u.ink === undefined ? '-' : u.ink}  上次动武库 ${ago(u.updated_at)}  注册 ${time(u.created_at)}`);
} else if (cmd === 'log' || cmd === 'sanction') {
  if (!pos[0]) die('用法：node tools/admin/econ-admin.mjs log <昵称或 uid>');
  const j = await admin('GET', '/api/admin/econ?uid=' + encodeURIComponent(pos[0]));
  console.log(`账号：${j.username}（${j.uid}）· 注册 ${time(j.createdAt)}`);
  if (j.econ) {
    const s = j.econ.state || {};
    const cases = Object.entries(s.cases || {}).filter(([, n]) => n > 0).map(([c, n]) => `${c}×${n}`).join(' ') || '没有';
    console.log(`墨锭 ${j.econ.ink} · 武器箱 ${cases}（今天开了 ${(s.od && s.od.n) || 0} 个，本周开了 ${(s.pw && s.pw.n) || 0} 个神兵、${(s.zw && s.zw.n) || 0} 个星座武器箱）· 货郎 ${(s.term || 0) + (s.tm ? 1 : 0)} 台 · 改名标签 ${s.tags || 0} · 挂单 ${(s.lst || []).length} 个 · 存档版本 ${j.econ.ver} · 最后改动 ${time(j.econ.at)}`);
    const inv = s.inv || [];
    console.log(`饰品 ${inv.length} 件${inv.length ? '：' + inv.map(x => `#${x.i} ${x.k}${x.st >= 0 ? `（斩数 ${x.st}）` : ''}`).join('，') : ''}`);
  } else console.log('还没有武库存档（没打开过武库，也没同步过存档）');
  const sc = j.sanction;
  if (sc && (sc.strikes || sc.perm || sc.banUntil)) {
    console.log(`处罚：第 ${sc.strikes} 次${sc.perm ? ' · 永久封号' : sc.banUntil > Date.now() ? ` · 封到 ${time(sc.banUntil)}` : ''}`);
    for (const x of sc.log || []) console.log(`  ${time(x.at)}  ${x.r || ''}${x.src ? `（${x.src}）` : ''}`);
  } else console.log('处罚：没有');
  if (Array.isArray(j.mkt) && j.mkt.length) {
    console.log(`\n玩家市场最近 ${j.mkt.length} 单（新的在上）：`);
    const st = ['在卖', '卖掉了', '撤下了'];
    for (const m of j.mkt) console.log(`  ${time(m.at)}  ${m.seller === j.uid ? '卖' : '买'}  ${m.k}${m.st >= 0 ? `（斩数 ${m.st}）` : ''}  ${m.price} 墨锭  ${st[m.state] || m.state}${m.state === 1 ? `${m.paid ? '' : '，卖家还没结账'} · ${time(m.done_at)}` : ''}`);
  }
  console.log(`\n最近 ${j.log.length} 条流水（新的在上）：`);
  for (const r of j.log) {
    const ink = r.ink0 === null || r.ink0 === undefined ? '' : ` 墨锭 ${r.ink0}→${r.ink1}`;
    console.log(`  ${time(r.at)}  ${r.ok ? '  ' : '✗ '}${r.act}${ink}${r.detail ? '  ' + r.detail : ''}`);
  }
} else if (cmd === 'adjust') {
  if (!pos[0] || pos.length < 2) die('用法：node tools/admin/econ-admin.mjs adjust <号> ink=+500 c1=+2 give=qf_p1 take=12 --why <原因>');
  const b = amounts(pos.slice(1), true), w = why();
  const j = await admin('POST', '/api/admin/adjust', { uid: pos[0], ...b, why: w });
  console.log(`改好了 ${j.uid}：墨锭 ${j.ink} · 货郎 ${j.term} · 改名标签 ${j.tags} · 武器箱 ${Object.entries(j.cases).filter(([, n]) => n > 0).map(([c, n]) => `${c}×${n}`).join(' ') || '没有'}`);
  for (const x of j.given || []) console.log(`  发了 #${x.i} ${x.k}${x.st >= 0 ? `（斩数 ${x.st}）` : ''}`);
  for (const x of j.taken || []) console.log(`  收了 #${x.i} ${x.k}`);
} else if (cmd === 'ban') {
  if (!pos[0] || !pos[1]) die('用法：node tools/admin/econ-admin.mjs ban <号> <天数|perm> --why <原因>');
  const perm = pos[1] === 'perm', w = why();
  const j = await admin('POST', '/api/admin/ban', perm ? { uid: pos[0], perm: true, why: w } : { uid: pos[0], days: int(pos[1], '天数'), why: w });
  console.log(j.perm ? `已永久封号 ${j.uid}` : `已封号 ${j.uid}，到 ${time(j.banUntil)}`);
} else if (cmd === 'password') {
  if (!pos[0]) die('用法：node tools/admin/econ-admin.mjs password <号> [--create] --why <原因>');
  const pw = randomBytes(15).toString('base64url');
  const j = await admin('POST', '/api/admin/password', { uid: pos[0], password: pw, create: !!o.create, why: why() });
  console.log(`${j.created ? '建好了账号' : '重设好了'} ${j.username}（${j.uid}）。新密码：${pw}`);
  console.log('只显示这一次，先记下来。这个号在别处的登录都退出了。');
} else if (cmd === 'unban') {
  if (!pos[0]) die('用法：node tools/admin/econ-admin.mjs unban <号> --why <原因>');
  const j = await admin('POST', '/api/admin/pardon', { uid: pos[0], why: String(o.why || pos.slice(1).join(' ')).trim() });
  console.log(`已解封 ${j.uid}，玩家刷新网页后生效。`);
} else if (cmd === 'gift') {
  if (!pos[0] || pos.length < 2 || !o.note) die('用法：node tools/admin/econ-admin.mjs gift <all|号> ink=500 c1=2 --note <给玩家看的说明> [--days 14] [--new] [--why <原因>]');
  const b = amounts(pos.slice(1), true);
  const j = await admin('POST', '/api/admin/gift', { to: pos[0], ink: b.ink, cases: b.cases, term: b.term, tags: b.tags, skins: b.give, days: o.days === undefined ? 14 : int(o.days, '天数'), newToo: !!o.new, note: o.note, why: o.why || '' });
  console.log(`补偿发出去了（编号 ${j.id}），${time(j.until)} 之前登录或者打开武库就能领。`);
} else if (cmd === 'gifts') {
  const j = await admin('GET', '/api/admin/gifts');
  if (!j.gifts.length) console.log('还没发过补偿');
  for (const g of j.gifts) {
    const state = g.off ? '停发了' : g.until <= j.now ? '过期了' : '发放中';
    console.log(`  ${g.id}  ${state}  「${g.note}」  发给 ${g.uid === '*' ? '所有人' : g.username || g.uid}  ${stuff({ ink: g.ink, ...g.items }) || '-'}  领了 ${g.got}  ${g.by} 发于 ${time(g.at)}，截止 ${time(g.until)}`);
  }
} else if (cmd === 'gift-off') {
  if (!pos[0]) die('用法：node tools/admin/econ-admin.mjs gift-off <补偿编号> --why <原因>');
  await admin('POST', '/api/admin/gift/off', { id: pos[0], why: why() });
  console.log('停发了。已经领了的不收回。');
} else if (cmd === 'code') {
  const named = pos[0] && !pos[0].includes('=') ? pos[0] : '', list = named ? pos.slice(1) : pos;
  if (!list.length || !o.note) die('用法：node tools/admin/econ-admin.mjs code [兑换码] ink=500 c1=1 --note <给玩家看的说明> [--uses 100] [--days 14] [--why <原因>]（不写兑换码就随机生成）');
  const b = amounts(list, true);
  const j = await admin('POST', '/api/admin/code', { code: named, ink: b.ink, cases: b.cases, term: b.term, tags: b.tags, skins: b.give, uses: o.uses === undefined ? 100 : int(o.uses, '人数'), days: o.days === undefined ? 14 : int(o.days, '天数'), note: o.note, why: o.why || '' });
  console.log(`兑换码建好了：${j.code}。${time(j.until)} 之前，玩家在游戏「任务 → 礼包兑换」里输入就能领，每个号一次。`);
} else if (cmd === 'codes') {
  const j = await admin('GET', '/api/admin/codes');
  if (!j.codes.length) console.log('还没建过兑换码');
  for (const c of j.codes) {
    const state = c.off ? '停用了' : c.until <= j.now ? '过期了' : c.got >= c.uses ? '领完了' : '能领';
    console.log(`  ${c.code}  ${state}  「${c.note}」  ${stuff({ ink: c.ink, ...c.items }) || '-'}  领了 ${c.got}/${c.uses}  ${c.by} 建于 ${time(c.at)}，截止 ${time(c.until)}`);
  }
} else if (cmd === 'code-off') {
  if (!pos[0]) die('用法：node tools/admin/econ-admin.mjs code-off <兑换码> --why <原因>');
  await admin('POST', '/api/admin/code/off', { code: pos[0], why: why() });
  console.log('停用了。已经领了的不收回。');
} else if (cmd === 'cfg') {
  const j = await admin('GET', '/api/admin/cfg');
  console.log(j.id ? `现在用的是第 ${j.id} 版` : '现在用的都是默认值');
  let g = '';
  for (const [k, def, lo, hi, isInt, group, desc] of j.info) {
    if (group !== g) console.log(`\n${g = group}`);
    const cur = Object.prototype.hasOwnProperty.call(j.cfg, k) ? j.cfg[k] : def;
    console.log(`  ${k.padEnd(11)} ${String(cur).padEnd(8)}${cur !== def ? `（默认 ${def}）` : ''}  ${desc}，范围 ${lo}～${hi}${isInt ? '，整数' : ''}`);
  }
  if (j.hist.length) {
    console.log('\n最近改过的版本：');
    for (const h of j.hist) console.log(`  第 ${h.id} 版  ${h.by}  ${time(h.at)}  ${h.note}  ${Object.entries(h.cfg).map(([k, v]) => `${k}=${v}`).join(' ') || '全是默认值'}`);
  }
} else if (cmd === 'cfg-set') {
  if (!pos.length) die('用法：node tools/admin/econ-admin.mjs cfg-set price.c1=300 fee=0.1 --why <原因>（值写 default 就回到默认）');
  const set = {};
  for (const a of pos) {
    const m = /^([a-zA-Z0-9.]+)=(.+)$/.exec(a);
    if (!m) die(`看不懂「${a}」：要写成 price.c1=300 这样`);
    set[m[1]] = m[2] === 'default' ? null : Number(m[2]);
    if (set[m[1]] !== null && !Number.isFinite(set[m[1]])) die(`${m[1]} 要写数字：${m[2]}`);
  }
  const j = await admin('POST', '/api/admin/cfg', { set, why: why() });
  console.log(`保存好了，现在是第 ${j.id} 版（半分钟内全服生效）：${Object.entries(j.cfg).map(([k, v]) => `${k}=${v}`).join(' ') || '全是默认值'}`);
} else if (cmd === 'cfg-undo') {
  if (pos[0] === undefined) die('用法：node tools/admin/econ-admin.mjs cfg-undo <版本号|0> --why <原因>');
  const j = await admin('POST', '/api/admin/cfg/undo', { to: int(pos[0], '版本号'), why: why() });
  console.log(`退回好了，存成第 ${j.id} 版：${Object.entries(j.cfg).map(([k, v]) => `${k}=${v}`).join(' ') || '全是默认值'}`);
} else if (cmd === 'audit') {
  const j = await admin('GET', '/api/admin/audit');
  if (!j.rows.length) console.log('还没有管理员操作');
  for (const r of j.rows) {
    let d = {};
    try { d = JSON.parse(r.detail) || {}; } catch (e) {}
    const what = r.act === 'admin' ? [stuff(d), ...(d.give || []).map(x => '发 ' + x), ...(d.take || []).map(x => '收 ' + x)].filter(Boolean).join('，')
      : r.act === 'admin_ban' ? (d.days === 'perm' ? '永久封号' : `封 ${d.days} 天`) : r.act === 'admin_pw' ? (d.created ? '建号' : '重设密码') : r.act === 'gift_new' ? stuff(d) : r.act === 'code_new' ? `${d.code} ${stuff(d)}，最多 ${d.uses} 个号` : r.act === 'code_off' ? `停用 ${d.code}` : r.act === 'cfg' ? (d.set ? Object.entries(d.set).map(([k, v]) => `${k}=${v === null ? 'default' : v}`).join(' ') : d.undo ? `退回到第 ${d.undo} 版` : '全部回到默认值') : '';
    console.log(`  ${time(r.at)}  ${d.by || '-'}  ${r.act}  ${r.uid === '*' ? '全服' : r.username || r.uid}${what ? '  ' + what : ''}  原因：${d.why || '-'}`);
  }
} else if (cmd === 'errors') {
  const kind = o.kind || '', days = o.days || 7;
  const j = await admin('GET', '/api/admin/errors?days=' + encodeURIComponent(days) + (kind ? '&kind=' + encodeURIComponent(kind) : ''));
  console.log(`最近 ${j.days} 天错误记录（共 ${j.rows.length} 种）：`);
  for (const e of j.rows) console.log(`  [${e.kind}] ${e.msg} (${e.n} 次，最近 ${time(e.last_at)})`);
} else if (cmd === 'errors-export') {
  const kind = o.kind || '', days = o.days || 30, fmt = o.format || 'json';
  const res = await fetch(API + '/api/admin/errors/export?days=' + encodeURIComponent(days) + '&format=' + encodeURIComponent(fmt) + (kind ? '&kind=' + encodeURIComponent(kind) : ''), {
    headers: { Authorization: 'Bearer ' + secret() },
  });
  if (!res.ok) die(`导出失败（HTTP ${res.status}）`);
  const text = await res.text();
  const file = pos[0] || (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || `renying-errors-debug.${fmt}`;
  await import('node:fs/promises').then(fs => fs.writeFile(file, text, 'utf-8'));
  console.log(`已成功导出至文件：${file}`);
} else if (cmd === 'banner') {
  const j = await admin('GET', '/api/admin/banner');
  if (!j.banner) console.log('当前使用客户端内置默认更新横幅');
  else {
    console.log(`[${j.banner.tag || '最新大更新'}] ${j.banner.title}（${j.by} 改于 ${time(j.at)}）`);
    for (const it of j.banner.items || []) console.log(`  · ${it.k}：${it.v}`);
  }
} else if (cmd === 'banner-set') {
  if (!o.reset && !o.title) die('用法：node tools/admin/econ-admin.mjs banner-set --title <主标题> [--tag <角标>] [类别=内容…] --why <原因>（或加 --reset 恢复默认）');
  const items = o.reset ? [] : pos.map(a => { const i = a.indexOf('='); return i > 0 ? { k: a.slice(0, i), v: a.slice(i + 1) } : { k: '更新', v: a }; });
  const j = await admin('POST', '/api/admin/banner', { tag: o.reset ? '' : (o.tag || '最新大更新'), title: o.reset ? '' : o.title, items, why: why() });
  console.log(j.banner ? `更新横幅已发布：[${j.banner.tag}] ${j.banner.title}` : '已恢复客户端内置默认更新横幅');
} else {
  console.log(`用法（<号> 写昵称或者账号编号；修改都要 --why 写原因）：
  node tools/admin/econ-admin.mjs whoami | stats | audit
  node tools/admin/econ-admin.mjs find [昵称开头]
  node tools/admin/econ-admin.mjs log <号>
  node tools/admin/econ-admin.mjs adjust <号> ink=+500 c9=+2 sigils=+10 badge=combo:purpgold pet=fox:immortal stance=chixiao:1 skill=chixiao:q:swift [--unlock-all] --why <原因>
  node tools/admin/econ-admin.mjs ban <号> <天数|perm> --why <原因>
  node tools/admin/econ-admin.mjs unban <号> --why <原因>
  node tools/admin/econ-admin.mjs password <号> [--create] --why <原因>
  node tools/admin/econ-admin.mjs gift <all|号> ink=500 c1=2 --note <给玩家看的说明> [--days 14] [--new] [--why <原因>]
  node tools/admin/econ-admin.mjs gifts
  node tools/admin/econ-admin.mjs gift-off <补偿编号> --why <原因>
  node tools/admin/econ-admin.mjs code [兑换码] ink=500 c1=1 --note <给玩家看的说明> [--uses 100] [--days 14] [--why <原因>]
  node tools/admin/econ-admin.mjs codes
  node tools/admin/econ-admin.mjs code-off <兑换码> --why <原因>
  node tools/admin/econ-admin.mjs cfg
  node tools/admin/econ-admin.mjs cfg-set price.c1=300 fee=0.1 --why <原因>
  node tools/admin/econ-admin.mjs cfg-undo <版本号|0> --why <原因>
  node tools/admin/econ-admin.mjs banner
  node tools/admin/econ-admin.mjs banner-set --title <主标题> [--tag <角标>] [新模式=群雄大乱斗] [--reset] --why <原因>
  node tools/admin/econ-admin.mjs errors [--days 7] [--kind client|server|slow]
  node tools/admin/econ-admin.mjs errors-export [文件] [--days 30] [--kind client|server|slow] [--format json|md]
网页版：${API}/admin`);
  if (cmd) process.exit(1);
}
