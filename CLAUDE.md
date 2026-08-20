# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概览

**经营处方 Rx**：面向电商商家的「大促复盘 + 流量转化」诊断工具，医疗隐喻贯穿（症状=预警 / 诊断=归因 / 处方=策略 / 复查=沙盘模拟）。交付形态为**单文件 HTML**（双击即开，无后端、无构建链）。

需求与设计全部由文档驱动，实现前必须先读：

| 文档 | 作用 | 关键内容 |
|------|------|----------|
| [PRD.md](memory/PRD.md) | 要什么 | 功能范围、验收标准、待确认事项 |
| [design.md](memory/design.md) | 怎么做 | 视图线框、指标口径、规则引擎、沙盘公式链、P0/P1 任务拆解（§10）、**已验证调色板（§3.1）** |
| [stack.md](memory/stack.md) | 用什么做 | 技术选型、文件结构、加载顺序、构建/校验脚本约定 |
| [implementation.md](memory/implementation.md) | 怎么执行 | 分步实施计划、每步验证、设计缺口裁定 |

## 硬性约束（违反即返工）

1. **禁用 ES Modules**：产品必须支持 `file://` 双击打开，浏览器会 CORS 拦截 module 脚本。开发期用经典 `<script>` 标签 + `window.Rx` 命名空间（`demo → store → metrics → rules → simulator → charts → views/* → app` 按序加载）。
2. **零 npm 依赖**：不引入任何 npm 包。Node 仅用于运行 `build.mjs`（打包单文件）与 `check.mjs`（指标断言），两者只用 node 内置模块。
3. **纯函数层必须 UMD 双出口**：`metrics.js / rules.js / simulator.js / demo.js` 同时挂 `window.Rx.*` 与 `module.exports`，供 check.mjs 在 Node 下直接 require。
4. **系列色只取 memory/design.md §3.1 表格**（经验证器六项检查通过）：禁止随手取色；改动任何系列色必须重跑 dataviz 验证器（先调用 dataviz skill）并更新 memory/design.md 验证记录。
5. **全站禁止双轴图**；状态色（good/warning/serious/critical）固定且必须配 icon+文字。
6. CDN 版本锁定：Vue 3.5.13 / ECharts 5.6.0 / PapaParse 5.4.1，主备 CDN 回退机制（见 memory/stack.md §3.1）。
7. 演示数据必须命中 memory/design.md §5.2 构造值（健康分 ≈68、直通车 ROI ≈0.8、加购→下单流失 ≈45%、退款率 28% 等），故事线与预警自洽。

## 常用命令（P0 阶段创建后可用）

```bash
node check.mjs              # 核心指标断言回归（演示数据健康分/ROI/漏斗/预警/处方规则）
node build.mjs              # 打包 → dist/经营处方Rx-在线版.html
node build.mjs --offline    # 打包 → dist/经营处方Rx-离线版.html（vendor 一并内联）
```

运行产品：直接双击 `index.html`（开发期多文件）或 `dist/` 下产物。

## 开发约定

- 环境：Windows + Git Bash；已 git init，每完成一个实施步骤 git 提交（提交信息含步骤号）；进度记录在 memory/progress.md。
- 图表开发前先调用 **dataviz skill**；新增图表需登记进 memory/design.md §8 合规表。
- 视图 = Vue 3 CDN 组件（global build，模板选项式）；图表用 `onUnmounted` dispose，`setOption(option, {notMerge:true})`。
- 按 memory/design.md §10 的 P0 → P1 顺序推进，分批验收（验收清单见 memory/design.md §10.2 + memory/PRD.md §9.1）。
- 时间筛选/数据模式/处方勾选三类全局联动，一切指标 computed 以 `store.timeRange`、`store.dataMode` 为依赖源，禁止在视图层硬编码区间。

## 重要提示

写任何代码前，必须完整阅读 `memory/architecture.md`，必须完整阅读 `memory/design.md`。
