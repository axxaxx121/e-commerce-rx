// build.mjs — 交付打包（零 npm 依赖，仅 node 内置模块；stack.md §6.1）
// 用法：
//   node build.mjs            在线版：内联本地 CSS/JS，CDN 引用与回退保留
//   node build.mjs --offline  离线版：vendor/ 三个锁版库一并内联，断网可用
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const offline = process.argv.includes('--offline');

let html = readFileSync(join(ROOT, 'index.html'), 'utf8');

// ---- 1. 本地 CSS 内联（按出现顺序替换为 <style>） ----
html = html.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g, function (m, src) {
  const css = readFileSync(join(ROOT, src), 'utf8');
  return '<style>' + css + '</style>';
});

// ---- 2. 本地 JS 清单（从加载器 BUILD 标记区解析，与 index.html 单一来源） ----
const listMatch = html.match(/\/\/ BUILD:LOCAL-LIST-BEGIN([\s\S]*?)\/\/ BUILD:LOCAL-LIST-END/);
if (!listMatch) { console.error('build: 未找到 LOCAL 清单标记'); process.exit(1); }
// 只解析 LOCAL 数组字面量（区域内的其它引号字符串如 'script' 不算文件）
const arrMatch = listMatch[1].match(/var LOCAL = \[([\s\S]*?)\];/);
if (!arrMatch) { console.error('build: LOCAL 数组解析失败'); process.exit(1); }
const files = [...arrMatch[1].matchAll(/'([^']+)'/g)].map(function (m) { return m[1]; });
if (files.length < 10) { console.error('build: LOCAL 清单解析异常'); process.exit(1); }

// ---- 3. 本地 JS 内联：移除清单区与 loadLocal 调用，替换为事件派发 ----
html = html.replace(/\/\/ BUILD:LOCAL-LIST-BEGIN[\s\S]*?\/\/ BUILD:LOCAL-LIST-END\s*/, '');
html = html.replace('// BUILD:LOCAL-CALL\n        loadLocal(0);', 'window.dispatchEvent(new Event(\'rx:libs-ready\'));');

// ---- 4. 本地脚本包：监听 rx:libs-ready 后按序执行 ----
let bundle = '';
files.forEach(function (src) {
  bundle += '\n/* ===== ' + src + ' ===== */\n' + readFileSync(join(ROOT, src), 'utf8') + '\n';
});
const bundleScript = '<script>\nwindow.addEventListener(\'rx:libs-ready\', function () {\n' + bundle + '\n});\n</script>';

// ---- 5. 离线版：CDN 加载器整体替换为 vendor 内联 + 直接派发 ----
if (offline) {
  const loaderStart = html.indexOf('// BUILD:LOADER-BEGIN');
  const loaderEnd = html.indexOf('// BUILD:LOADER-END');
  if (loaderStart < 0 || loaderEnd < 0) { console.error('build: 未找到加载器标记'); process.exit(1); }
  const vendor = {
    'vue.global.prod.js': 'vendor/vue.global.prod.js',
    'echarts.min.js': 'vendor/echarts.min.js',
    'papaparse.min.js': 'vendor/papaparse.min.js'
  };
  const vendorScripts = ['vue.global.prod.js', 'echarts.min.js', 'papaparse.min.js'].map(function (name) {
    const code = readFileSync(join(ROOT, vendor[name]), 'utf8');
    return '<script>' + code + '</script>';
  }).join('\n');
  const replacement = vendorScripts + '\n<script>window.dispatchEvent(new Event(\'rx:libs-ready\'));</script>';
  html = html.slice(0, loaderStart) + replacement + html.slice(loaderEnd);
}

html = html.replace('</body>', bundleScript + '\n</body>');

// ---- 6. 输出 ----
mkdirSync(join(ROOT, 'dist'), { recursive: true });
const out = join(ROOT, 'dist', offline ? '经营处方Rx-离线版.html' : '经营处方Rx-在线版.html');
writeFileSync(out, html);
console.log('build: ' + out + '（' + (html.length / 1024).toFixed(0) + ' KB）');
