// check.mjs — 核心指标与规则断言（零 npm 依赖，Node 直接运行）
// 用法：node check.mjs；全部断言通过 → 退出码 0，否则退出码 1
// 维护：每完成一个实施步骤，在本文件追加对应断言（见 memory/implementation.md 各步骤验证 A）
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const ROOT = dirname(fileURLToPath(import.meta.url));
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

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
