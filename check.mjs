// check.mjs — 核心指标与规则断言（零 npm 依赖，Node 直接运行）
// 用法：node check.mjs；全部断言通过 → 退出码 0，否则退出码 1
// 维护：每完成一个实施步骤，在本文件追加对应断言（见 memory/implementation.md 各步骤验证 A）
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const ROOT = dirname(fileURLToPath(import.meta.url));
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// UMD 纯函数层经 CommonJS 入口加载（demo/metrics/rules/simulator）
const require = createRequire(import.meta.url);
const demo = require('./js/demo.js');

// import.js 为浏览器 IIFE：以 window 垫片在 Node 下加载，供解析/校验/组装逻辑断言
global.window = {};
require('./js/import.js');
const importer = global.window.Rx.importer;

// ---------------- 色板白名单（design.md §3.1/§3.3/§3.4 全部色值，改动色板须同步此清单并重跑验证器） ----------------
const HEX_WHITELIST = [
  // UI chrome 深色驾驶舱
  '#080D1A', '#0F172A', '#1E293B',
  // UI chrome 浅色报告页
  '#F7F5F0', '#FFFFFF', '#1F2937', '#52514E', '#E1E0D9', '#0E7490',
  // 公共弱文字/轴线
  '#898781',
  // 品牌主色
  '#22D3EE', '#6366F1',
  // 系列色·深色 8 槽（design.md §3.1）
  '#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767',
  // 系列色·浅色 8 槽
  '#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#4a3aa7', '#e34948',
  // 序数青阶（漏斗）
  '#155E75', '#0891B2', '#06B6D4', '#67E8F9',
  // 发散色对与中性中点
  '#383835', '#f0efec',
  // 状态色（固定）
  '#0ca30c', '#fab219', '#ec835a', '#d03b3b'
];
const RGBA_WHITELIST = [
  'rgba(148,163,184,0.12)', // 深色描边
  'rgba(31,41,55,0.10)',    // 浅色描边
  'rgba(255,255,255,0.95)', // 深色主文字
  'rgba(255,255,255,0.65)', // 深色次文字
  'rgba(148,163,184,0.08)', // 深色网格线
  'rgba(255,255,255,0.12)', // tooltip 描边
  'rgba(0,0,0,0.40)',       // 卡片阴影
  'rgba(34,211,238,0.35)'   // 主按钮光晕
];

function normalizeHex(v) {
  let h = v.toLowerCase().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return '#' + h;
}
function normalizeColor(v) { return v.toLowerCase().replace(/\s+/g, ''); }

const WHITELIST = new Set([
  ...HEX_WHITELIST.map(normalizeHex),
  ...RGBA_WHITELIST.map(normalizeColor)
]);

function collectColors(text) {
  const out = [];
  // 负向后行断言：排除 HTML 数字实体（如 &#8478;）被误识别为颜色
  const hexRe = /(?<!&)#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
  const fnRe = /rgba?\([^)]*\)/gi;
  let m;
  while ((m = hexRe.exec(text)) !== null) out.push(normalizeHex(m[0]));
  while ((m = fnRe.exec(text)) !== null) out.push(normalizeColor(m[0]));
  return out;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist']);
function* walk(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.isDirectory() && SKIP_DIRS.has(name.name)) continue;
    const p = join(dir, name.name);
    if (name.isDirectory()) yield* walk(p);
    else yield p;
  }
}

// ---------------- 断言区 ----------------

// Step 1：色板白名单扫描
test('Step1 色板白名单：所有 css/js/html 中的颜色必须属于 design.md §3.1 白名单', () => {
  const offenders = [];
  for (const file of walk(ROOT)) {
    if (!/\.(css|js|mjs|html)$/i.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const c of collectColors(text)) {
      if (!WHITELIST.has(c)) offenders.push('  ' + file + ' → ' + c);
    }
  }
  assert.deepEqual(offenders, [], '发现白名单外的颜色：\n' + offenders.join('\n'));
});

// Step 2：tokens 覆盖——tokens.css 必须包含 §3.1 白名单全部色值（tokens 是颜色唯一来源）
test('Step2 tokens 覆盖：tokens.css 包含白名单全部色值', () => {
  const raw = readFileSync(join(ROOT, 'css', 'tokens.css'), 'utf8');
  const text = raw.toLowerCase().replace(/\s+/g, '');
  const missing = [...HEX_WHITELIST.map(normalizeHex), ...RGBA_WHITELIST.map(normalizeColor)]
    .filter((v) => !text.includes(v));
  assert.deepEqual(missing, [], 'tokens.css 缺少白名单色值：\n' + missing.join('\n'));
});

// ---------------- Step 5：演示数据构造值断言（design.md §5.2 + 裁定 #1/#2/#11） ----------------

const D = demo.generate();
const PAID = (o) => o.status !== '未支付'; // 支付成功 = 已支付 + 已退款

function gmvmIn(orders, pred) {
  return orders.filter((o) => PAID(o) && pred(o)).reduce((s, o) => s + o.paid, 0);
}
function spendIn(traffic, pred) {
  return traffic.filter((t) => pred(t)).reduce((s, t) => s + t.spend, 0);
}

test('Step5 确定性：同种子两次生成完全一致', () => {
  assert.deepStrictEqual(demo.generate(), D);
});

test('Step5 订单行数 1.5~2.5 万', () => {
  assert.ok(D.orders.length >= 15000 && D.orders.length <= 25000,
    '订单数 = ' + D.orders.length);
});

test('Step5 大促 GMV 较日常 +80%±10%（增速 1.7~1.9）', () => {
  const promo = gmvmIn(D.orders, (o) => o.date >= '2026-06-01' && o.date <= '2026-06-20');
  const daily = gmvmIn(D.orders, (o) => o.date < '2026-06-01' || o.date > '2026-06-20');
  const growth = (promo / 20) / (daily / 40);
  assert.ok(growth >= 1.7 && growth <= 1.9, '增速 = ' + growth.toFixed(3));
});

test('Step5 直通车 ROI 0.8±0.1', () => {
  const g = gmvmIn(D.orders, (o) => o.channel === '直通车');
  const s = spendIn(D.traffic, (t) => t.channel === '直通车');
  const roi = g / s;
  assert.ok(roi >= 0.7 && roi <= 0.9, 'ROI = ' + roi.toFixed(3));
});

test('Step5 引力魔方 ROI 2.8±0.3', () => {
  const g = gmvmIn(D.orders, (o) => o.channel === '引力魔方');
  const s = spendIn(D.traffic, (t) => t.channel === '引力魔方');
  const roi = g / s;
  assert.ok(roi >= 2.5 && roi <= 3.1, 'ROI = ' + roi.toFixed(3));
});

test('Step5 赔本爆款恰 2 个、销量前五、毛利率 -8%±3', () => {
  const bySku = {};
  D.orders.forEach((o) => { bySku[o.sku] = bySku[o.sku] || { sales: 0, gmvm: 0, cost: 0 }; });
  D.orders.forEach((o) => {
    const p = D.products.find((p) => p.sku === o.sku);
    bySku[o.sku].sales += 1;
    if (PAID(o)) { bySku[o.sku].gmvm += o.paid; bySku[o.sku].cost += p.cost * o.qty; }
  });
  const rows = Object.entries(bySku).map(([sku, v]) => ({
    sku,
    sales: v.sales,
    margin: v.gmvm > 0 ? (v.gmvm - v.cost) / v.gmvm : 0
  }));
  rows.sort((a, b) => b.sales - a.sales);
  const losers = rows.filter((r) => r.margin < 0);
  assert.strictEqual(losers.length, 2, '负毛利 SKU 数 = ' + losers.length);
  const top5 = rows.slice(0, 5).map((r) => r.sku);
  losers.forEach((l) => {
    assert.ok(top5.includes(l.sku), l.sku + ' 不在销量前五');
    assert.ok(l.margin >= -0.11 && l.margin <= -0.05, l.sku + ' 毛利率 = ' + (l.margin * 100).toFixed(1) + '%');
  });
});

test('Step5 退款率 28%±2（订单数口径）', () => {
  const refunded = D.orders.filter((o) => o.status === '已退款').length;
  const paidOk = D.orders.filter((o) => o.status === '已支付' || o.status === '已退款').length;
  const r = refunded / paidOk;
  assert.ok(r >= 0.26 && r <= 0.30, '退款率 = ' + (r * 100).toFixed(1) + '%');
});

test('Step5 漏斗层间转化率与裁定 #2 各项偏差 ≤2 个百分点', () => {
  const s = {};
  D.traffic.forEach((t) => {
    s.exposure = (s.exposure || 0) + t.exposure;
    s.visitors = (s.visitors || 0) + t.visitors;
    s.detail = (s.detail || 0) + t.detailViews;
    s.cart = (s.cart || 0) + t.cartAdds;
  });
  const placed = D.orders.length;
  const paidOk = D.orders.filter((o) => o.status === '已支付' || o.status === '已退款').length;
  const checks = [
    ['曝光→访客', s.visitors / s.exposure, 0.10],
    ['访客→详情', s.detail / s.visitors, 0.15],
    ['详情→加购', s.cart / s.detail, 0.45],
    ['加购→下单', placed / s.cart, 0.55],
    ['下单→支付', paidOk / placed, 0.70]
  ];
  checks.forEach(([name, got, want]) => {
    assert.ok(Math.abs(got - want) <= 0.02, name + ' = ' + (got * 100).toFixed(1) + '%（目标 ' + (want * 100) + '%）');
  });
});

test('Step5 末 7 天支付转化率较前 7 天低 12%±3', () => {
  const convOf = (pred) => {
    const paid = D.orders.filter((o) => PAID(o) && pred(o.date)).length;
    const vis = D.traffic.filter((t) => pred(t.date)).reduce((x, t) => x + t.visitors, 0);
    return paid / vis;
  };
  const last7 = convOf((d) => d >= '2026-07-14');
  const prev7 = convOf((d) => d >= '2026-07-07' && d <= '2026-07-13');
  const ratio = last7 / prev7;
  assert.ok(ratio >= 0.85 && ratio <= 0.91, '末7/前7 = ' + ratio.toFixed(3));
});

test('Step5 整体转化率 2.6%±0.3（支付成功/访客）', () => {
  const paid = D.orders.filter((o) => PAID(o)).length;
  const vis = D.traffic.reduce((x, t) => x + t.visitors, 0);
  const c = paid / vis;
  assert.ok(c >= 0.023 && c <= 0.029, '转化率 = ' + (c * 100).toFixed(2) + '%');
});

// ---------------- Step 6：指标计算层断言（design.md §6.1/§6.2 + 裁定 #11） ----------------

const metrics = require('./js/metrics.js');
const M_ALL = metrics.compute(D, { ranges: [['2026-05-20', '2026-07-20']] });
const M_PROMO = metrics.compute(D, { ranges: [['2026-06-01', '2026-06-20']] });

test('Step6 健康分 68±2 且档位=亚健康', () => {
  const s = M_ALL.health.score;
  assert.ok(s >= 66 && s <= 70, '健康分 = ' + s);
  assert.strictEqual(M_ALL.health.band, '亚健康', '档位 = ' + M_ALL.health.band);
});

test('Step6 真实利润恒等式：利润 = GMV − 折扣 − 券 − 退款 − 花费 − 成本（独立求和，误差 <0.1%）', () => {
  let gmvm = 0, disc = 0, coup = 0, refund = 0, cost = 0;
  const costMap = {};
  D.products.forEach((p) => { costMap[p.sku] = p.cost; });
  D.orders.forEach((o) => {
    if (o.status === '未支付') return;
    gmvm += o.paid; disc += o.discount; coup += o.coupon; refund += o.refund; cost += costMap[o.sku] * o.qty;
  });
  let spend = 0;
  D.traffic.forEach((t) => { spend += t.spend; });
  const expect = gmvm - disc - coup - refund - spend - cost;
  const got = M_ALL.waterfall.profit;
  assert.ok(Math.abs(got - expect) / Math.abs(expect) < 0.001, '利润 = ' + got + ' vs 期望 ' + expect.toFixed(2));
});

test('Step6 大促期虚假繁荣指数 0.12±0.03', () => {
  const idx = M_PROMO.prosperity.index;
  assert.ok(idx >= 0.09 && idx <= 0.15, '指数 = ' + idx.toFixed(3));
  assert.strictEqual(M_PROMO.prosperity.comment, '利润偏薄', '评语 = ' + M_PROMO.prosperity.comment);
});

test('Step6 整体转化率 2.6%±0.3', () => {
  const c = M_ALL.kpi.conversion;
  assert.ok(c >= 0.023 && c <= 0.029, '转化率 = ' + (c * 100).toFixed(2) + '%');
});

test('Step6 漏斗层间转化率与裁定 #2 一致（±2 个百分点）', () => {
  const want = [null, 0.10, 0.15, 0.45, 0.55, 0.70];
  M_ALL.funnel.forEach((s, i) => {
    if (want[i] === null) return;
    assert.ok(Math.abs(s.conv - want[i]) <= 0.02, s.label + ' 层间 = ' + (s.conv * 100).toFixed(1) + '%（目标 ' + (want[i] * 100) + '%）');
  });
});

test('Step6 库存周转 55±10 天', () => {
  const t = M_ALL.turnover;
  assert.ok(t >= 45 && t <= 65, '周转 = ' + t.toFixed(1) + ' 天');
});

test('Step6 健康分各子项得分均在 0~100', () => {
  M_ALL.health.parts.forEach((p) => {
    assert.ok(p.score >= 0 && p.score <= 100, p.name + ' 得分 = ' + p.score);
  });
});

// ---------------- Step 7：预警规则引擎断言（design.md §6.3 + 裁定 #1） ----------------

const rules = require('./js/rules.js');
const ALERTS = rules.detectAlerts(M_ALL);

test('Step7 预警集合恰为裁定 #1 的 5 条且级别正确', () => {
  const ids = ALERTS.map((a) => a.id).sort();
  assert.deepStrictEqual(ids, ['cart-loss', 'channel-roi-low', 'conv-drop', 'loss-buster', 'refund-high'],
    '预警 = ' + JSON.stringify(ids));
  const levelOf = {};
  ALERTS.forEach((a) => { levelOf[a.id] = a.level; });
  assert.strictEqual(levelOf['channel-roi-low'], 'critical');
  assert.strictEqual(levelOf['loss-buster'], 'critical');
  assert.strictEqual(levelOf['conv-drop'], 'warning');
  assert.strictEqual(levelOf['cart-loss'], 'warning');
  assert.strictEqual(levelOf['refund-high'], 'warning');
});

test('Step7 「库存周转过慢」不出现（周转 55 天 < 60 天）', () => {
  assert.ok(!ALERTS.some((a) => a.id === 'stock-slow'));
});

test('Step7 每条预警跳转目标与 §6.3 表一致', () => {
  const expect = {
    'channel-roi-low': ['review', 'attribution'],
    'loss-buster': ['review', 'products'],
    'conv-drop': ['funnel', null],
    'cart-loss': ['funnel', null],
    'refund-high': ['review', 'waterfall']
  };
  ALERTS.forEach((a) => {
    const e = expect[a.id];
    assert.ok(e, a.id + ' 无预期跳转');
    assert.strictEqual(a.targetView, e[0], a.id + ' targetView');
    assert.strictEqual(a.targetTab, e[1], a.id + ' targetTab');
  });
});

test('Step7 critical 排序在前', () => {
  assert.strictEqual(ALERTS[0].level, 'critical');
  assert.strictEqual(ALERTS[1].level, 'critical');
});

test('Step7 退款率调低至阈值以下后该预警消失', () => {
  const clone = JSON.parse(JSON.stringify(M_ALL));
  clone.kpi.refundRate = 0.20; // 低于女装阈值 25%
  const after = rules.detectAlerts(clone);
  assert.ok(!after.some((a) => a.id === 'refund-high'), '退款预警应消失');
  assert.strictEqual(after.length, 4, '其余 4 条应保留');
});

test('Step7 直通车预警触发日期为区间末日（连续 7 天成立）', () => {
  const a = ALERTS.find((x) => x.id === 'channel-roi-low');
  assert.strictEqual(a.channel, '直通车');
  assert.strictEqual(a.triggerDate, '2026-07-20');
});

// ---------------- Step 8：处方规则引擎断言（design.md §6.4 + 裁定 #3/#4/#12） ----------------

const RX = rules.detectPrescriptions(M_ALL);
const RX_IDS = RX.map((p) => p.id).sort();

test('Step8 处方恰为裁定 #4 的 6 张', () => {
  assert.deepStrictEqual(RX_IDS,
    ['budget-realloc', 'cart-recovery', 'detail-optimize', 'promo-playbook', 'quality-control', 'raise-price'],
    '处方 = ' + JSON.stringify(RX_IDS));
});

test('Step8 每张处方字段完整', () => {
  RX.forEach((p) => {
    assert.ok(p.id && p.disease && p.prescription, p.id + ' 缺病名/处方名');
    assert.ok(Array.isArray(p.steps) && p.steps.length >= 3, p.id + ' 步骤数 <3');
    assert.ok(p.benefitText, p.id + ' 缺收益文案');
    if (p.benefit !== null) assert.ok(p.benefit >= 0, p.id + ' 收益为负');
    assert.ok('sandboxPreset' in p, p.id + ' 缺沙盘预设字段');
    assert.ok(p.priority > 0, p.id + ' 优先级非法');
  });
});

test('Step8 预算重分配收益与 §6.4 公式手算偏差 ≤10%', () => {
  const p = RX.find((x) => x.id === 'budget-realloc');
  // 独立手算：重分配额 = 最低 ROI 渠道花费×30%；目标 = 最高 ROI 渠道；边际利润率 = (GMV−折扣−券−退款−成本)/GMV
  const w = M_ALL.waterfall;
  const mRate = (w.gmvm - w.discount - w.coupon - w.refund - w.cost) / w.gmvm;
  const lows = M_ALL.attribution.filter((a) => a.roi !== null && a.roi < 1);
  const best = M_ALL.attribution.filter((a) => a.roi !== null && a.spend > 0)
    .sort((a, b) => b.roi - a.roi)[0];
  const src = lows.sort((a, b) => a.roi - b.roi)[0];
  const expect = Math.round(src.spend * 0.30 * (best.roi - src.roi) * mRate);
  assert.ok(Math.abs(p.benefit - expect) / Math.max(expect, 1) <= 0.10,
    '收益 = ' + p.benefit + ' vs 手算 ' + expect);
});

test('Step8 优先级排序符合 §6.4（收益分档 × 可执行性）', () => {
  const feas = { 'budget-realloc': 0.8, 'cart-recovery': 1.0, 'raise-price': 0.6, 'detail-optimize': 0.7, 'quality-control': 0.9, 'promo-playbook': 0.8 };
  const tierOf = (b) => (b === null) ? 1.5 : (b >= 80000 ? 3 : (b >= 30000 ? 2 : 1));
  const expect = RX.map((p) => Math.round(tierOf(p.benefit) * feas[p.id] * 100) / 100);
  const got = RX.map((p) => p.priority);
  assert.deepStrictEqual(got, expect, '排序/优先级 = ' + JSON.stringify(got));
  for (let i = 1; i < got.length; i++) assert.ok(got[i - 1] >= got[i], '未按优先级降序');
});

test('Step8 人为消除触发条件后仅剩剧本处方', () => {
  const clone = JSON.parse(JSON.stringify(M_ALL));
  clone.attribution.forEach((a) => { if (a.roi !== null && a.roi < 1) a.roi = 1.2; });
  clone.skus.forEach((s) => { if (s.margin < 0) s.margin = 0.01; });
  clone.kpi.refundRate = 0.20;
  const cart = clone.funnel.find((x) => x.label === '加购');
  const order = clone.funnel.find((x) => x.label === '下单');
  const detail = clone.funnel.find((x) => x.label === '商品详情');
  cart.count = 55000; order.count = 38500; detail.count = 100000; // 加购→下单流失 30%、详情→加购 55%
  const after = rules.detectPrescriptions(clone);
  assert.deepStrictEqual(after.map((p) => p.id), ['promo-playbook'], '残留处方 = ' + JSON.stringify(after.map((p) => p.id)));
});

test('Step8 沙盘预设结构正确（滑杆/转化假设/预算/退款）', () => {
  const byId = {};
  RX.forEach((p) => { byId[p.id] = p.sandboxPreset; });
  assert.deepStrictEqual(Object.keys(byId['cart-recovery'].convBoost.stage === 'cart-order' ? byId['cart-recovery'] : {}),
    ['convBoost'], '催付预设');
  assert.strictEqual(byId['raise-price'].discount, -0.1, '提价预设 = 滑杆负值');
  assert.strictEqual(byId['detail-optimize'].convBoost.stage, 'detail-cart');
  assert.strictEqual(byId['quality-control'].refundReduction, 0.30);
  assert.ok(byId['budget-realloc'].channelBudget['直通车'] > 0 && byId['budget-realloc'].channelBudget['引力魔方'] > 0);
  assert.strictEqual(byId['promo-playbook'], null);
});

// ---------------- Step 9：沙盘模型断言（design.md §7 + 裁定 #6/#8） ----------------

const sim = require('./js/simulator.js');
const S0 = sim.compute(D, {});

test('Step9 基线参数输出 = 不执行外推（偏差 <0.1%）', () => {
  assert.ok(Math.abs(S0.projected.gmvm - S0.baseline.gmvm) / S0.baseline.gmvm < 0.001,
    'GMV 偏差 = ' + Math.abs(S0.projected.gmvm - S0.baseline.gmvm));
  assert.ok(Math.abs(S0.projected.profit - S0.baseline.profit) / S0.baseline.profit < 0.001,
    '利润偏差 = ' + Math.abs(S0.projected.profit - S0.baseline.profit));
  assert.ok(Math.abs(S0.projected.deltaProfit) < 0.01, 'Δ利润应为 0，实际 ' + S0.projected.deltaProfit);
});

test('Step9 预算重分配（直通 -30% 转投魔方）利润增量 > 0', () => {
  const r = sim.compute(D, { channelBudget: { '直通车': 1050, '引力魔方': 850 } });
  assert.ok(r.projected.deltaProfit > 0, 'Δ利润 = ' + r.projected.deltaProfit);
});

test('Step9 盈亏平衡点（利润归零）存在且唯一，数值 53%±5，仅正值折扣求解', () => {
  const b = S0.projected.breakEven;
  assert.ok(b, '盈亏平衡点应存在');
  assert.ok(b.dStar >= 0.48 && b.dStar <= 0.58, 'd* = ' + b.dStar);
  assert.ok(b.label.indexOf('再降') === 0, '标签 = ' + b.label);
  const up = sim.compute(D, { discount: -0.10 });
  assert.strictEqual(up.projected.breakEven, null, '负值提价区间不应求解');
});

test('Step9 边际衰减生效（预算超 120% 后每元访客增量打 7 折）', () => {
  // 隔离测试：只看引力魔方预算变化带来的 GMV「增量」——
  // 120% 预算 → 增量 = 0.2×B0×e；240% 预算 → 增量 = (0.2 + 1.2×0.7)×B0×e = 1.04×B0×e
  // 增量比率 = 5.2；若无衰减则为 7.0
  const g0 = S0.projected.gmvm;
  const b12 = sim.compute(D, { channelBudget: { '引力魔方': 480 } });
  const b24 = sim.compute(D, { channelBudget: { '引力魔方': 960 } });
  const gain1 = b12.projected.gmvm - g0;
  const gain2 = b24.projected.gmvm - g0;
  const ratio = gain2 / gain1;
  assert.ok(ratio > 5.0 && ratio < 5.4, '增量比率 = ' + ratio.toFixed(3) + '（无衰减应为 7.0）');
});

test('Step9 评语映射（Δ>0 推荐类 / Δ<0 不建议）', () => {
  assert.strictEqual(S0.projected.verdict, 'try');
  const strong = sim.compute(D, { convBoost: { value: 0.30 } });
  assert.strictEqual(strong.projected.verdict, 'strong');
  assert.ok(strong.projected.deltaProfit > 0);
  const no = sim.compute(D, { discount: 0.20 });
  assert.strictEqual(no.projected.verdict, 'no');
  assert.ok(no.projected.deltaProfit < 0);
});

// ---------------- Step 10：诊断官话术引擎断言（design.md §6.5） ----------------

const S_BASE = sim.compute(D, {});
const VIEWS10 = ['cockpit', 'attribution', 'products', 'waterfall', 'funnel', 'rx', 'sandbox'];

test('Step10 7 视图话术均无未替换占位符', () => {
  VIEWS10.forEach((v) => {
    const ph = rules.phrases(M_ALL, RX, S_BASE, v);
    [ph.main].concat(ph.backup).forEach((t) => {
      assert.ok(t && !t.includes('{') && !t.includes('}'), v + ' 话术残留占位符：' + t);
    });
    assert.strictEqual(ph.backup.length, 2, v + ' 应恰有 2 条备选');
  });
});

test('Step10 驾驶舱主话术包含健康分与档位，数值与 metrics 一致', () => {
  const ph = rules.phrases(M_ALL, RX, S_BASE, 'cockpit');
  assert.ok(ph.main.includes(M_ALL.health.score + ' 分'), ph.main);
  assert.ok(ph.main.includes(M_ALL.health.band), ph.main);
  assert.ok(ph.main.includes('渠道 ROI 过低'), '应包含 top 预警标题：' + ph.main);
});

test('Step10 数据变化后话术数值随之变化', () => {
  const clone = JSON.parse(JSON.stringify(M_ALL));
  clone.health.score = 42;
  clone.health.band = '危险';
  const ph2 = rules.phrases(clone, RX, S_BASE, 'cockpit');
  assert.ok(ph2.main.includes('42 分') && ph2.main.includes('危险'), ph2.main);
  const ph1 = rules.phrases(M_ALL, RX, S_BASE, 'cockpit');
  assert.notStrictEqual(ph1.main, ph2.main);
});

test('Step10 沙盘话术反映推演结果（盈亏平衡点与评语）', () => {
  const S2 = sim.compute(D, { discount: 0.30 });
  const ph = rules.phrases(M_ALL, RX, S2, 'sandbox');
  assert.ok(ph.main.includes('盈亏平衡点'), ph.main);
  assert.ok(ph.backup.some((t) => t.includes('不建议')), ph.backup.join(' | '));
  const ph0 = rules.phrases(M_ALL, RX, S_BASE, 'sandbox');
  assert.ok(ph0.main.includes('53') || ph0.main.includes('53.2'), '基线话术应含安全垫距离：' + ph0.main);
});

// ---------------- Step 16：全站 JS 语法检查（node --check，防止视图文件解析失败未注册） ----------------

test('Step16 全站 JS 语法检查通过（node --check）', () => {
  const fails = [];
  for (const file of walk(ROOT)) {
    if (!/\.js$/.test(file) || file.includes('node_modules')) continue;
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (r.status !== 0) fails.push(file + '\n' + (r.stderr || ''));
  }
  assert.deepStrictEqual(fails, []);
});

// ---------------- Step 19：导入管线断言（parseCsv/表头匹配/行校验/组装，Node 下跑同一套代码） ----------------

function loadCsv(name) {
  return readFileSync(join(ROOT, '测试数据', name), 'utf8').replace(/^﻿/, '');
}

test('Step19 parseCsv 解析订单文件行数正确（表头 + D.orders 行数）', () => {
  const rows = importer.parseCsv(loadCsv('订单数据.csv'));
  assert.strictEqual(rows.length, D.orders.length + 1, '行数 = ' + rows.length + '，期望 ' + (D.orders.length + 1));
});

test('Step19 表头别名匹配全部必填列', () => {
  ['订单数据.csv', '流量数据.csv', '商品数据.csv'].forEach((name) => {
    const rows = importer.parseCsv(loadCsv(name));
    const key = name.indexOf('订单') === 0 ? 'orders' : (name.indexOf('流量') === 0 ? 'traffic' : 'products');
    const m = importer.matchHeaders(rows[0], key);
    assert.deepStrictEqual(m.missing, [], name + ' 缺列 ' + JSON.stringify(m.missing));
  });
});

test('Step19 标准三文件校验零跳过、组装订单数与 span 正确', () => {
  const o = importer.validateRows(importer.parseCsv(loadCsv('订单数据.csv')).slice(1), 'orders', importer.matchHeaders(importer.parseCsv(loadCsv('订单数据.csv'))[0], 'orders').map);
  const t = importer.validateRows(importer.parseCsv(loadCsv('流量数据.csv')).slice(1), 'traffic', importer.matchHeaders(importer.parseCsv(loadCsv('流量数据.csv'))[0], 'traffic').map);
  const p = importer.validateRows(importer.parseCsv(loadCsv('商品数据.csv')).slice(1), 'products', importer.matchHeaders(importer.parseCsv(loadCsv('商品数据.csv'))[0], 'products').map);
  assert.strictEqual(o.ok.length, D.orders.length);
  assert.strictEqual(o.skipped.length, 0);
  const raw = importer.buildRawData(o.ok, t.ok, p.ok, null);
  assert.strictEqual(raw.orders.length, D.orders.length);
  assert.strictEqual(raw.span.start, '2026-05-20');
  assert.strictEqual(raw.span.end, '2026-07-20');
  assert.strictEqual(raw.channels.length, 6, '渠道数 = ' + raw.channels.length);
});

test('Step19 含错误文件跳过 3 行行级错误 + 2 行引用级错误', () => {
  const rows = importer.parseCsv(loadCsv('订单数据-含错误.csv'));
  const m = importer.matchHeaders(rows[0], 'orders');
  const vr = importer.validateRows(rows.slice(1), 'orders', m.map);
  assert.strictEqual(vr.skipped.length, 3, '行级跳过 = ' + JSON.stringify(vr.skipped));
  const reasons = vr.skipped.map((s) => s.reason).join('|');
  assert.ok(reasons.includes('日期不可解析'), reasons);
  assert.ok(reasons.includes('数量非法'), reasons);
  assert.ok(reasons.includes('订单状态非法'), reasons);
  // 未知 SKU / 渠道为引用级跳过（buildRawData 阶段，用真实流量/商品表组装）
  const t = importer.validateRows(importer.parseCsv(loadCsv('流量数据.csv')).slice(1), 'traffic', importer.matchHeaders(importer.parseCsv(loadCsv('流量数据.csv'))[0], 'traffic').map);
  const p = importer.validateRows(importer.parseCsv(loadCsv('商品数据.csv')).slice(1), 'products', importer.matchHeaders(importer.parseCsv(loadCsv('商品数据.csv'))[0], 'products').map);
  const raw = importer.buildRawData(vr.ok, t.ok, p.ok, null);
  assert.strictEqual(raw.orders.length, 95, '引用跳过后订单 = ' + raw.orders.length);
  assert.strictEqual(raw.refSkipped.length, 2, '引用缺失 = ' + JSON.stringify(raw.refSkipped));
});

// ---------------- 运行 ----------------
let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log('  [PASS] ' + t.name);
  } catch (e) {
    failed++;
    console.error('  [FAIL] ' + t.name + '\n' + (e.message || e));
  }
}
console.log('\ncheck.mjs：' + (tests.length - failed) + '/' + tests.length + ' 通过');
process.exit(failed ? 1 : 0);
