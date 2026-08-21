# 经营处方 Rx · E-commerce Rx

> 面向电商商家的「大促复盘 + 流量转化」诊断工具——像看病一样看数据：**症状（预警）→ 诊断（归因）→ 处方（策略）→ 复查（沙盘推演）**。

**单文件 HTML · 零依赖安装 · 双击即开**。医疗隐喻贯穿全流程：健康分、处方笺、诊断官「小Rx」。

## ✨ 功能

| 视图 | 回答的问题 |
|------|-----------|
| 驾驶舱 | 我现在的经营健康吗？（健康分 68 亚健康 + 预警下钻） |
| 复盘中心 | 这次大促赚没赚钱？（渠道 ROI 四象限 / 商品爆发力 / 利润穿透瀑布） |
| 转化漏斗 | 流量卡在哪一环？（六层漏斗 + 卡点诊断 + 原因候选） |
| 处方笺 | 接下来该做什么？（6 张 Rx 处方：病名 / 用法用量 / 预期疗效 / 优先级） |
| 沙盘模拟器 | 这么做赚多少？（预算重分配 / 转化假设 / 折扣弹性 / 盈亏平衡点） |
| 报告页 | 浅色「纸质病历风」，A4 打印 / 存 PDF |
| AI 诊断官「小Rx」 | 规则话术 + 可选真 AI 深度解读（claude-opus-5，浏览器直连，API Key 存本机） |

## 🚀 快速开始

```
双击 dist/经营处方Rx-离线版.html   ← 断网可用，开箱即用
或  双击 index.html                ← 开发版（多文件）
或  dist/经营处方Rx-在线版.html    ← 单文件 + CDN 主备自动回退
```

**真 AI 模式**：诊断官面板 ⚙ → 粘贴 Anthropic API Key（只存本机 localStorage）→「AI 深度解读」。

## 🧪 校验

```bash
node check.mjs              # 41 项断言（演示数据构造值/指标/预警/处方/沙盘/色板白名单/JS 语法）
node build.mjs              # 打包 → dist/经营处方Rx-在线版.html
node build.mjs --offline    # 打包 → dist/经营处方Rx-离线版.html（vendor 内联）
```

## 🛠 技术栈

- **零 npm 依赖、零构建链**：Vue 3（CDN）+ ECharts 5 + 原生 CSS tokens，双击 `file://` 即开
- **分层纯函数架构**：`demo（确定性演示数据）→ store → metrics → rules → simulator → charts → views`
- **调色板经 dataviz 验证器六项检查**（CVD 色弱分离 / 亮度带 / 对比度），全站颜色白名单扫描兜底
- 禁用 ES Modules（file:// CORS）、全站禁止双轴图、状态色固定配 icon+文字

## 📁 目录

```
index.html            开发入口（CDN 锁版 + 主备回退加载器）
css/                  tokens（深浅两套设计变量）/ base / views / print
js/                   分层逻辑（demo/store/metrics/rules/simulator/charts）
js/views/             六个视图组件
check.mjs / build.mjs 零依赖校验与打包脚本
vendor/               锁版库缓存（离线版内联用）
dist/                 单文件交付产物
memory/               PRD / design / stack / implementation / architecture / progress 全套文档
```

## 📄 许可

MIT License
