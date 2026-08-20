// check.mjs — 核心指标与规则断言（零 npm 依赖，Node 直接运行）
// 用法：node check.mjs；全部断言通过 → 退出码 0，否则退出码 1
// 维护：每完成一个实施步骤，在本文件追加对应断言（见 memory/implementation.md 各步骤验证 A）
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const ROOT = dirname(fileURLToPath(import.meta.url));
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// UMD 纯函数层经 CommonJS 入口加载（demo/metrics/rules/simulator）
const require = createRequire(import.meta.url);
const demo = require('./js/demo.js');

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
