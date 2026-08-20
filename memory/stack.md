# 经营处方 Rx · 技术栈方案（stack.md）

> 版本：v1.0 ｜ 日期：2026-08-20 ｜ 上游文档：[PRD.md](PRD.md) v1.0 ／ [design.md](design.md) v1.0
> 选型原则：**简单但健壮** —— 无构建链、双击即开、依赖最少，同时结构分层、可测试、可离线。

---

## 1. 选型结论（一览）

| 层 | 选型 | 理由 |
|----|------|------|
| 运行时框架 | **Vue 3（CDN global build，无构建）** | 响应式系统天然匹配「数据变化 → 全站重算」；声明式渲染减少手写 DOM |
| 图表 | **ECharts 5.6（CDN，完整版）** | 14 张图表全覆盖（漏斗/瀑布/散点/热力图）；不搞按需注册（保持简单） |
| CSV 解析 | **PapaParse 5.4（CDN）** | BOM/流式/worker 支持，校验层在其上自研 |
| 样式 | **原生 CSS + 设计 tokens（深浅两套）** | design.md §3 已定 tokens；不引 CSS 框架（Tailwind 需构建，违背约束） |
| 图标 | **手写内联 SVG（约 12 个）** | 零图标库依赖；医疗图标（红十字/处方/预警铃）总量小 |
| 字体 | 系统字体栈 | design.md §3.2 已定；不引外部字体 |
| 构建 | **零依赖 Node 脚本 `build.mjs`** | 仅用 node 内置 fs/path：开发期多文件 → 交付期单文件内联 |
| 校验 | **零依赖 Node 脚本 `check.mjs`** | node:assert 断言核心指标；不引测试框架 |

**交付产物**：单文件 `经营处方Rx.html`（在线版 + 可选离线版），双击即开，与 PRD 形态一致。

---

## 2. 选型约束（来自 design.md 的硬性前提）

1. **双击即开**：用户双击 index.html 直接运行，不得要求安装 Node/npm/启动服务器
2. **file:// 协议**：浏览器在 file:// 下 **阻止 ES Modules**（CORS origin:null）——这直接决定了模块方案（见 §5.1）
3. **无构建链**：不使用 Vite/Webpack，开发环境 = 编辑器 + 浏览器
4. **联网依赖现状**：CDN 引用已存在（ECharts/PapaParse），Vue 同走 CDN 不新增架构负担；但必须做回退与离线方案

---

## 3. 运行时依赖明细

### 3.1 CDN（版本锁定，禁止 @latest）

| 库 | 版本 | 主 CDN | 备用 CDN |
|----|------|--------|----------|
| Vue 3 global build（含模板编译） | 3.5.13 | `https://cdn.jsdelivr.net/npm/vue@3.5.13/dist/vue.global.prod.js` | `https://unpkg.com/vue@3.5.13/dist/vue.global.prod.js` |
| ECharts（完整版 min） | 5.6.0 | `https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js` | `https://cdn.bootcdn.net/ajax/libs/echarts/5.6.0/echarts.min.js` |
| PapaParse | 5.4.1 | `https://cdn.jsdelivr.net/npm/papaparse@5.4.1/papaparse.min.js` | `https://unpkg.com/papaparse@5.4.1/papaparse.min.js` |

**双 CDN 回退机制**（健壮性关键）：`<script src="主CDN" onerror="loadFallback('vue','备用CDN')">`，加载失败自动降级到备用源；仍失败则在页面内显示明确错误卡片（「网络不可用，请使用离线版」）。

**国内可用性**：jsdelivr 为国际主源；如主备均不稳定，可替换为国内镜像（staticfile.org / bootcdn.net，路径规则同上表，上线前实测一次）。

### 3.2 为什么是 Vue 3 而不是其他

| 候选 | 结论 | 理由 |
|------|------|------|
| **Vue 3 CDN** ⭐ | 采用 | reactive store + computed 分层，正是 design.md §7 架构（DataStore/Metrics/Rules/Views）的天然实现 |
| Vanilla JS | 不采用 | 5 视图 + 时间筛选/数据模式/处方勾选三类全局联动，手写 DOM 同步极易出 bug，预计 4000+ 行难以维护 |
| petite-vue | 不采用 | 6KB 但只有渐进增强指令集，跨视图 computed 链写起来满屏 v-effect，可读性差 |
| Alpine.js | 不采用 | 同 petite-vue 局限；复杂状态联动不如 Vue computed 体系成熟 |
| Vue 3 + Vite 构建 | 不采用 | 违背「双击即开、无构建」约束；SPA 构建产物需服务器或 file 兼容性处理 |
| React + Vite | 不采用 | 同上 + 模板生态冗余 |

**不用 Pinia**：单一 reactive 对象 + computed 已满足全部状态需求，省一个依赖。

---

## 4. 架构与分层（对应 design.md §7）

### 4.1 数据流

```
CSV 文件 ──PapaParse──▶ rawData ─┐
                                 ├─▶ DataStore (reactive) ─▶ Metrics (computed 纯函数)
演示数据生成器 (mulberry32 固定种子)─┘        │
                                        ├─ KPI / 漏斗 / 归因 / 穿透 / 健康分
                                        ▼
                              Rules (computed)
                                        │
                              ├─ 预警列表 / 处方列表 / 诊断官话术
                                        ▼
                    Views（Vue 组件，订阅 computed，声明式渲染）
                    ├─ 驾驶舱 / 复盘中心 / 漏斗 / 处方笺 / 沙盘 / 报告页
                    │        └─ 沙盘参数 (reactive) ─▶ Simulator (computed) ─▶ 预测输出
                    ▼
              ECharts 封装组件（watch 数据变化 → setOption notMerge）
```

### 4.2 文件结构（开发期多文件，交付期单文件）

```
电商数据分析产品/
├── index.html              # 壳：CDN 标签 + 按依赖顺序加载本地 js
├── css/
│   ├── tokens.css          # 深浅两套设计 tokens（design.md §3）
│   ├── base.css            # 基础样式 + 组件库（Card/KPI/预警条/Tag/滑杆/表格）
│   ├── views.css           # 各视图布局
│   └── print.css           # @media print + 报告页 A4 规范
├── js/
│   ├── demo.js             # 演示数据生成器（UMD，mulberry32 种子固定）
│   ├── store.js            # DataStore：reactive 全局状态 {view, dataMode, timeRange, rawData}
│   ├── metrics.js          # 指标计算层（UMD 纯函数：KPI/漏斗/归因/穿透/健康分）
│   ├── rules.js            # 规则引擎（UMD：预警/处方/话术，输出计算可断言）
│   ├── simulator.js        # 沙盘模型（UMD 纯函数：design.md §7 公式链）
│   ├── charts.js           # ECharts 封装：深色主题注册 + 通用配置工厂
│   ├── views/
│   │   ├── cockpit.js      # 驾驶舱
│   │   ├── review.js       # 复盘中心（3 个二级 Tab）
│   │   ├── funnel.js       # 转化漏斗
│   │   ├── rx.js           # 处方笺
│   │   ├── sandbox.js      # 沙盘模拟器
│   │   └── report.js       # 报告页（浅色病历风）
│   └── app.js              # 启动装配：根组件挂载 + 诊断官 + 顶栏
├── vendor/                 # 离线版缓存（一次性 curl 下载三个 min.js）
├── build.mjs               # 交付打包（零依赖）
└── check.mjs               # 核心指标断言（零依赖）
```

**加载顺序**（普通 `<script>` 标签，无 module）：`demo → store → metrics → rules → simulator → charts → views/* → app`。全局命名空间约定：`window.Rx = { demo, store, metrics, rules, simulator, charts }`，视图组件只通过 `Rx.*` 访问，杜绝全局污染。

---

## 5. 关键工程决策

### 5.1 为什么不用 ES Modules（file:// 的坑）

`<script type="module" src="./js/app.js">` 在 **file:// 协议下被浏览器 CORS 拦截**（origin 为 null），双击即开的开发体验直接报废。因此：

- 开发期：经典 `<script>` 标签 + `window.Rx` 命名空间（经典 script 在 file:// 下完全可用）
- 可测试性补偿：`metrics.js` / `rules.js` / `simulator.js` / `demo.js` 写成 **UMD 风格**（`window` 与 `module.exports` 双出口），Node 下可直接 `require` 进 `check.mjs` 断言
- 交付期：`build.mjs` 把本地文件按序内联进单文件 HTML，天然合并

### 5.2 为什么 ECharts 用完整版而非按需注册

- 按需注册省 ~60% 体积，但需要维护一份组件/图表类型的注册清单，且 CDN 下按需包名容易踩坑
- 完整版 min.js gzip 后约 350KB，本地打开场景无网络成本；复杂度换体积不划算（简单优先）
- ECharts 实例管理：组件 `onUnmounted` 时 `chart.dispose()`，防止视图切换泄漏

### 5.3 离线版构建（健壮性兜底）

`node build.mjs --offline` 产出**完全离线单文件**：
1. 一次性执行 `vendor/` 下载脚本（curl 三个锁版 min.js 到本地，提交随仓库走）
2. 打包时把 vendor 文件与本地 css/js 全部内联
3. 产物约 1.5MB，本地打开无网络要求——演示/交付最稳形态

### 5.4 性能与健壮性策略

| 场景 | 策略 |
|------|------|
| 滑杆实时联动 | 100ms 防抖（design.md 已定）+ computed 惰性求值 |
| 大 CSV（>5 万行） | PapaParse `worker: true`；导入完成后一次性重算，不在解析中渲染 |
| 图表重算 | `setOption(option, {notMerge:true})`；数据模式切换时全量重建 |
| 时间筛选联动 | 所有 computed 以 `store.timeRange` 为依赖源，切区间自动重算 |
| 打印 | 报告视图图表 `animation:false` 静态渲染；打印时隐藏导航/诊断官 |

---

## 6. 构建与校验脚本

### 6.1 build.mjs（零 npm 依赖，仅 node 内置模块）

```
node build.mjs            → dist/经营处方Rx-在线版.html（内联本地资源，CDN 引用+回退保留）
node build.mjs --offline  → dist/经营处方Rx-离线版.html（vendor 一并内联）
```

行为：读取 index.html → `<link rel="stylesheet" href="css/*.css">` 替换为 `<style>` → 本地 `<script src="js/*.js">` 替换为内联 `<script>`（保持原顺序）→ 输出。**不引入任何 npm 包。**

### 6.2 check.mjs（核心指标断言，node:assert）

| 断言（演示数据下） | 期望 |
|--------------------|------|
| 健康分 | 68 ± 2 |
| 直通车 ROI | 0.8 ± 0.1 |
| 加购→下单流失率 | 45% ± 2 |
| 预警条数 | 与 design.md §6.3 设计条数一致 |
| 漏斗层级 | 逐层递减且单调 |
| 沙盘基线 | 参数全零时输出 = 不执行外推 |
| 处方规则 | 每条触发条件注入构造数据后必产出对应处方 |

开发流程：改 `metrics/rules/simulator` 后跑 `node check.mjs`，秒级回归。

### 6.3 调色板回归

design.md §3.1 的验证记录（深色 8 槽 / 浅色 8 槽 / ordinal 青阶）已通过 dataviz 验证器；改动任何系列色须重跑 `validate_palette.js` 并更新记录。

---

## 7. 开发环境

| 项 | 要求 |
|----|------|
| 浏览器 | Chrome / Edge 最新版（design.md 验收标准） |
| 编辑器 | 任意；建议装 Volar（Vue 模板高亮，可选） |
| Node | 仅用于跑 build.mjs / check.mjs（开发运行不需要） |
| 调试 | 浏览器 DevTools + Vue DevTools（CDN 版需 `__VUE_DEVTOOLS_GLOBAL_HOOK__` 可用，可选） |

---

## 8. 风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| CDN 不可用/被墙 | 页面白屏 | 双 CDN onerror 回退 + 错误卡片引导 + 离线版产物 |
| file:// 模块限制 | 开发体验 | 经典 script + Rx 命名空间（§5.1） |
| 单文件体积膨胀 | 交付臃肿 | 在线版自有代码 <100KB；离线版明确标注 ~1.5MB |
| 图表实例泄漏 | 长时间使用卡顿 | onUnmounted dispose；全站图表实例集中登记 |
| 导入超大数据 CSV | 卡死 | worker 解析 + 行数上限提示（>10 万行建议聚合后导入） |
| 浏览器版本差异 | 渲染异常 | 锁定 Chrome/Edge 最新版为验收基线；ECharts/Vue 均为成熟兼容库 |

---

## 9. 决策记录（为什么不选其他方案）

1. **不用 Vite/Vue SFC**：违背「双击即开、无构建」硬约束；SFC 模板带来的 DX 提升换不来交付形态的破坏
2. **不用 Pinia/Vue Router**：单页 5 视图 + 报告视图，`store.view` 字符串切换足够；路由不带来任何收益
3. **不用 Tailwind**：需要构建步骤（或运行时 CDN 版性能差）；design.md 的 tokens + 组件类已足够覆盖
4. **不用 TypeScript**：无构建链下 TS 需要编译步骤；UMD 纯函数层 + check.mjs 断言已提供健壮性保障；如需类型安全，可后续加 JSDoc 注释
5. **不用测试框架**：check.mjs 用 node:assert 覆盖核心指标与规则，零依赖回归；UI 层靠人工验收清单
