# 经营处方 Rx · 代码级架构（architecture.md）

> 版本：v0.2 ｜ 日期：2026-08-20 ｜ 状态：已获用户批准，随实施步骤持续补充
> 依据：design.md v1.0 / stack.md v1.0 ｜ CLAUDE.md 要求：写任何代码前必须完整阅读本文档

---

## 1. 总体原则

1. **单向依赖**：依赖方向严格为 `demo → store → metrics → rules → simulator → charts → views → app`，禁止反向引用与循环依赖。
2. **纯函数层无 DOM**：demo / metrics / rules / simulator 四层不触碰 DOM、不读取全局状态（store 除外——store 是唯一状态持有者，纯函数层接收其值作为参数）。
3. **UMD 双出口**：四个纯函数文件同时挂 `window.Rx.*` 与 `module.exports`（Node 下供 check.mjs require）。
4. **视图零计算**：views 层不做指标运算，只订阅 computed 并渲染；一切数值来自 metrics/rules/simulator。
5. **颜色只来自色板**：任何图表/组件颜色必须引用 tokens.css 变量或 design.md §3.1 表格值，check.mjs 白名单扫描兜底。

## 2. 依赖方向图

```
demo.js ──┐
          ├──▶ store.js ──▶ metrics.js ──▶ rules.js ──▶ charts.js ──▶ views/*.js ──▶ app.js
          │                                        └────▶ simulator.js ──┘
          │
check.mjs（Node 侧，只 require demo/metrics/rules/simulator，绝不 require store/views）
```

- `store.js` 只依赖 demo.js（初始数据装载）与导入模块（CSV 数据装载）
- `metrics.js` 输出被 `rules.js`、`simulator.js`、`views`、报告页共同消费
- `charts.js` 提供 ECharts 主题与配置工厂，被 views 使用
- `app.js` 装配根组件、顶栏、诊断官、路由（view 切换），是唯一入口

## 3. 文件职责

| 文件 | 职责 | 输出 |
|------|------|------|
| index.html | 产品壳：UTF-8、CSS 链接、CDN 锁版加载器与本地脚本串行加载（见 §9）、失败错误卡片 #cdn-error | DOM 入口 |
| js/demo.js | 演示数据生成（mulberry32 固定种子，design.md §5.2 构造值） | rawData 三表 |
| js/store.js | 全局响应式状态：视图、数据模式、时间范围、rawData、大促期设置、CSV 导入结果 | reactive 对象 |
| js/metrics.js | design.md §6.1 全部指标 + 漏斗 + 归因 + 穿透 + 健康分（§6.2） | 指标对象（按时间区间参数化） |
| js/rules.js | 预警（§6.3）、处方（§6.4）、诊断官话术（§6.5）、原因候选（§5.4） | 规则输出对象 |
| js/simulator.js | design.md §7 公式链（含盈亏平衡点利润归零求解） | 预测输出对象 |
| js/charts.js | ECharts 深色主题注册、通用配置工厂、图表组件封装 | 组件/工厂函数 |
| js/views/*.js | 6 个视图组件（cockpit/review/funnel/rx/sandbox/report） | Vue 组件定义 |
| js/app.js | 根组件装配：顶栏、视图路由、诊断官悬浮面板、启动流程 | 挂载入口 |
| css/tokens.css | 设计 tokens 唯一颜色来源：`:root` 跨主题常量 + `[data-theme="dark"]` / `[data-theme="light"]` 主题变量集（design.md §3.1）；组件只许 var() 引用（见 §10） | CSS 变量 |
| css/base.css | 组件库样式（§3.5） | 类 |
| css/views.css | 各视图布局 | 类 |
| css/print.css | 报告页打印规范（A4、break-inside、隐藏导航/诊断官） | 类 |
| check.mjs | 断言注册表（test() 收集、末尾顺序执行、失败计数退出码）+ 色板白名单扫描（递归 walk 跳过 .git/node_modules/vendor/dist；hex 支持 #RGB 简写归一；rgba 去空格归一；扫描 css/js/html 含自身）+ 各步骤逐步追加指标断言 | 退出码 0/1 |
| build.mjs | 交付打包（在线版/离线版单文件） | dist/ 产物 |

## 4. 数据结构约定

### 4.1 rawData 三表（演示数据与导入数据同一形状）

| 表 | 字段 | 说明 |
|----|------|------|
| orders | 订单号、日期、商品SKU、渠道、订单状态（已支付/未支付/已退款）、实付金额、吊牌价、优惠券金额、折扣金额、退款金额、数量 | 一行一单 |
| traffic | 日期、渠道、曝光量、点击量、访客数、详情浏览人数、加购人数、渠道花费 | 日 × 渠道粒度 |
| products | SKU、商品名称、类目、成本价、售价、当前库存 | 一行一 SKU |

- 金额单位：元（保留 2 位）；数量：整数
- 日期统一为 `YYYY-MM-DD` 字符串
- 渠道名是 orders 与 traffic 的关联键；SKU 是 orders 与 products 的关联键

### 4.2 store 状态形状

- `view`：驾驶舱 / 复盘中心 / 转化漏斗 / 处方笺 / 沙盘 / 报告页
- `dataMode`：演示数据 / 我的数据
- `timeRange`：起止日期（预设或自定义）
- `rawData`：三表（随数据模式切换替换）
- `promoPeriod`：大促期起止（我的数据模式用户设置；演示模式固定 06-01~06-20）
- `csvReport`：导入结果（成功/跳过行数与原因）
- `sandboxParams`：沙盘四项参数（处方带入/滑杆修改/重置）

### 4.3 计算链形状

- `metrics(rawData, timeRange)` → 指标对象：kpi、funnel、attribution、waterfall、healthScore、alertsInput
- `rules(metricsOut, promoPeriod)` → 预警列表、处方列表（含沙盘预设）、话术（视图 × 主/备）、卡点原因候选
- `simulator(rawData, metricsOut, sandboxParams)` → 预测 GMV/ROI/利润、双曲线数据、盈亏平衡点、评语

## 5. 状态流（数据变化 → 全站重算）

```
时间筛选 / 数据模式 / CSV 导入 / 大促期设置 变化
  → store 更新 → metrics computed 重算 → rules computed 重算
  → views 自动更新（Vue 响应式） → charts 组件 watch 到数据变化 → setOption(notMerge)
  → 沙盘参数变化 → simulator computed 重算 → 沙盘视图与预测卡更新
```

- 一切指标以 computed 实现，依赖 `store.timeRange` / `store.dataMode` / `store.rawData` / `store.promoPeriod`，禁止在视图层硬编码区间
- 报告页进入时对当前 computed 结果做**快照**（裁定 #9），进入后不随筛选变化

## 6. 错误处理与边界约定

| 场景 | 约定 |
|------|------|
| CDN 加载失败 | onerror 回退备用源；双源均失败显示错误卡片（引导用离线版） |
| CSV 校验错误 | 致命（缺必填列/编码乱码/坏日期/负数）与警告（未知渠道/SKU 引用）分级报告；警告行跳过并在导入报告说明 |
| 渠道 >7 个 | 前 7 个按出现顺序占系列槽位，其余合并「其他」弱化灰（裁定 #10） |
| 图表实例 | 组件 onUnmounted dispose；全站实例集中登记 |
| 数据为空 | 各视图显示空状态占位（不报错、不渲染空图） |
| 滑杆 | 100ms 防抖；渠道预算总和超总预算时 critical 提示 |
| 盈亏平衡点 | 仅正值折扣求解（裁定 #6/#8）；无解时不显示标注 |

## 7. 构建产物流程

```
源文件（index.html + css/ + js/）──build.mjs──▶ dist/经营处方Rx-在线版.html（内联本地资源，CDN+回退保留）
                                         └──▶ dist/经营处方Rx-离线版.html（vendor/ 三库一并内联）
vendor/：Vue 3.5.13 / ECharts 5.6.0 / PapaParse 5.4.1 锁版 min.js（一次性 curl 下载）
```

## 8. 命名空间约定

- `window.Rx = { demo, store, metrics, rules, simulator, charts }`
- views 与 app 只读 `Rx.*`，不得新增全局变量；局部工具函数保持文件内私有
- 字符串常量（视图名、渠道固定名、档位名、评语文本）集中在各自所属文件的顶部常量区

## 9. 运行期加载机制（Step 1 洞察）

- **CDN 顺序加载 + 双源回退**：内联加载器按 LIBS 数组顺序动态注入 script；每个库先试主源（jsdelivr），onerror 依次尝试备用源（unpkg / bootcdn）；某库双源全挂记入 failed 列表；全部库加载完，failed 非空则显示 #cdn-error 错误卡片（含失败库名与重试按钮），不再加载本地脚本
- **本地脚本串行注入**：LOCAL 数组固定 stack.md 加载顺序（demo → store → metrics → rules → simulator → charts → views/* → app），逐次 onload 链式注入；全部就绪后派发 `rx:libs-ready` 事件供 app.js 监听
- **错误卡片自包含**：卡片为纯内联样式的紧急 UI，不依赖任何 CSS 文件与第三方库；其颜色同样限定白名单
- **check.mjs 结构**：test(name, fn) 注册断言 → 末尾顺序执行、逐条打印 PASS/FAIL、统计失败数 → 退出码 = 失败数>0 ? 1 : 0；色板扫描器 = 白名单集合（源自 design.md §3.1，与 tokens.css 同源维护）+ 归一化提取（#RGB 简写展开、rgba 去空格）+ 目录排除（.git/node_modules/vendor/dist）

## 10. 设计 tokens 机制（Step 2 洞察）

- **三块结构**：`:root` 存跨主题常量（品牌色 / 深色 8 槽 / 浅色 8 槽 / 序数青阶 / 发散色对 / 状态色 / 字体字号 / 形状间距 / 动效时长）；`[data-theme="dark"]` 与 `[data-theme="light"]` 各存一套 chrome 变量（页面底 / 卡片面 / 描边 / 文字三级 / 网格线 / tooltip / 强调色 / 卡片阴影）
- **颜色唯一来源**：全站色值只存在于 tokens.css；组件与图表一律 `var()` 引用；index.html 错误卡片为纯内联紧急 UI，颜色仍限白名单；check.mjs 双保险——白名单扫描（表外色 FAIL）+ tokens 覆盖（白名单全部色值必须出现，防漏槽）
- **主题切换**：`<body data-theme="dark|light">` 属性切换即可整体换肤（报告页挂 light）；深色面色值经验证器校验，浅色面沿用同一套已通过验证的槽位
- **状态色强制配对**：状态色一律经 .status-dot / .status-tag 组件使用（自带图标或文字）；呼吸灯动效用 currentColor 阴影（不引入新色值），并尊重 prefers-reduced-motion

## 11. 组件库约定（Step 3 洞察）

- **类名体系**：.card / .kpi / .status-dot / .status-tag / .alert-item / .tag / .tbl / .segmented / .btn(+.btn-primary) / .slider，全部由 base.css 提供；视图层只组合，不另写组件底色
- **状态色唯一出口**：状态色只经 .status-dot（圆点，可加 .breathe 呼吸灯）与 .status-tag（icon+文字）使用；预警条 = .alert-item 内嵌 status-dot
- **Δ 四象限**：.kpi-delta 配 up-good / down-bad / down-good / up-bad / flat 五种修饰，颜色 = 方向 × 涨跌好坏（good→状态绿，bad→状态红）
- **表格**：斑马纹用 --grid 底、hover 用 --border 底；数字列 .num 右对齐 + tabular-nums；可排序表头 .sortable + .sort-mark（accent 色箭头）
- **动效降级**：呼吸灯 keyframes 用 currentColor 阴影（不产生新色值，状态色随类切换）；prefers-reduced-motion 下关闭呼吸灯与过渡
- **无障碍**：.sr-only 供屏幕阅读器；焦点态 outline 用 --accent

## 12. 全局状态与装配（Step 4 洞察）

- **store.js = 唯一状态持有者**：reactive 形状 { view, dataMode, timeRange, rawData, promoPeriod, csvReport, sandboxParams }；时间区间一律用 ranges 数组（日常预设 = 两段闭区间，metrics 按多段过滤）；预设注册表随 dataMode 切换（demo 固定三段 / mydata 近7天近30天按数据起止计算）；对外只暴露 `Rx.store` 与 `Rx.storeActions`（集中式动作 API，视图不得直接改 store）
- **app.js 装配模式**：`Rx.views` 注册表——Step 4 起为占位组件，Step 12-17 由 js/views/*.js 注册真实组件覆盖；根组件 `<transition name="view" mode="out-in" :key="store.view">` 驱动视图切换（CSS 类约定 view-enter/leave）；Tab 图标内联 SVG 一律 stroke/fill=currentColor
- **挂载时机**：监听 `rx:libs-ready`（loader 在全部本地脚本就绪后派发）再 createApp/mount，保证 CDN 与本地脚本顺序可靠；纯函数层不得依赖 store（check.mjs 只 require demo/metrics/rules/simulator）

## 13. 演示数据五层标定管线与指标层（Step 5/6 洞察）

**五层标定管线**（演示数据 = 目标导向构造，保证每条预警/断言在固定种子下稳定命中）：

1. **订单生成**（目标矩阵）：日权重（大促 2.28×/末7天 0.88×）× 渠道成交占比 × SKU 权重（大促 ×promoBias：赔本款 1.4、正常款 0.85~1.30）；金额字段一律为**订单总额（单价×数量）**
2. **标定 0 全局货币缩放**：所有金额字段（实付/退款/折扣/券/吊牌 + **商品成本**）同比例缩放至目标总 GMV——**保比率无损的关键**：只缩实付不缩成本会让成本/GMV 从 24% 飙到 63%
3. **标定 1 渠道残差缩放**：渠道 ROI 精确（花费×ROI）
4. **标定 2 大促/日常缩放**：大促 GMV 占比压到 0.474（⇔ 增速 1.8）
5. **标定 3 赔本款锚定**：赔本款实付 = 成本/(1−目标毛利率)（-9.0% 精确）；必须**先于**直通车日缩放，且日缩放不触碰赔本款
6. **标定 4 直通车日缩放**：仅非赔本款，日成交 = 花费×ROI×f_period → 日 ROI 恒 <1，保证「ROI 连续 7 天」预警稳定触发
7. **流量表反推**：订单数按漏斗层间转化率反推曝光→访客→详情→加购；库存 = 销量×周转天数/天数

**SKU 权重陷阱**：几何衰减序列（0.93^i）归一后赔本款占比意外放大 2.4×——权重归一化后必须复核占比；现用「近似均匀（0.995^i）+ 赔本款微高」保证销量 top2 且 GMV 占比 ≤8%。

**指标层**：metrics.compute(rawData, {ranges, promo, category}) 纯函数；口径关键约定——折扣/券/成本只计支付成功单（与 GMV 口径一致）；战报速览固定对比「大促期 vs 数据内其余天」不受全局筛选影响；channelDaily/dailyConv 序列供预警引擎消费；类目基准经子类目别名表归一（连衣裙→女装）。

**校准旋钮**（改演示数据只动 CONFIG 顶部常量）：健康分←退款率/成本率区间/折扣区间三参数联动；利润率←成本率区间；每改必跑 node check.mjs 全量回归。

## 14. 规则与沙盘层约定（Step 7-9 洞察）

- **预警引擎**（rules.detectAlerts）：输入 metrics 输出，六条规则独立判断后合并排序（critical 优先）；「渠道 ROI 连续 7 天」用 channelDaily 序列扫描连续段；每条预警携带 targetView/targetTab 跳转映射供视图下钻
- **处方引擎**（rules.detectPrescriptions）：六类处方各返回完整 Rx 结构（病名/诊断/步骤/收益/风险/优先级/沙盘预设）或 null；优先级 = 收益分档（≥8万→3/≥3万→2/>0→1）× 可执行性（1.0/0.7-0.9/0.6），剧本按 1.5×0.8 计；沙盘预设字段约定——`channelBudget`（日预算）、`convBoost{stage,value}`（环节提升，stage ∈ cart-order/detail-cart）、`discount`（负值=提价）、`refundReduction`、null（剧本）
- **边际利润率口径**（处方收益与沙盘共用）：(GMV−折扣−券−退款−成本)/GMV；**有效毛利率 m0**（沙盘）= (GMV−折扣−券−退款−成本)/(GMV×(1−退款率))——按此定义校准可使基线参数下沙盘输出与实测利润代数精确一致
- **沙盘模型**（simulator.compute(rawData, params)）：基线 = 近 30 天实测外推（日序列 = 实测日值）；执行 = 渠道访客×转化×客单价×(1+εd)；盈亏平衡点 = 利润归零二次方程正根（仅 d≥0 求解，d*≈53%）；执行曲线 = 基线日序列按总量缩放（可视化简化）
- **话术引擎**（rules.phrases(M, P, S, view)）：7 视图（驾驶舱/归因/商品/穿透/漏斗/处方/沙盘）×3 条模板，1 主 2 备；全部数值动态填充，输出不得残留 { } 占位符（check.mjs 断言兜底）

## 15. 图表层与数据装配（Step 11/12 洞察）

- **charts.js 零裸色值**：一切颜色经 `cssVar()` 读 tokens——**必须从 document.body 读取**（tokens 挂 `body[data-theme]`，CSS 变量只向下继承，documentElement 读空串 → ECharts 回退黑字白底，已踩坑修复）；ECharts canvas 不支持 `color-mix()`，图表颜色必须解析为具体色值
- **markLine 标签防遮挡约定**：竖直线基准标签置 `end + distance`（悬于线顶上方）；水平线基准标签置 `insideStartTop + distance`（悬于线端上方空白区）；标签统一 pill 样式（tooltip 底 + 描边 + 圆角）；端点标签同 distance 右缘对齐
- **数据装配**（app.js 在 rx:libs-ready 时）：`store.rawData = demo.generate()` → 派生 `Rx.metricsCurrent / alertsCurrent / rxCurrent` 三个 Vue computed（metrics 以 store.timeRange.ranges 为依赖）——时间筛选切换全站自动重算；视图通过 Rx.views 注册表接入
- **驾驶舱手法落地**：hero 数字滚动 = watch + rAF 600ms（尊重 reduced-motion）；MagicCard 渐变追踪 = mousemove 写 --mx/--my 到卡片 + `::before` 径向光斑（color-mix 品牌青 14%）；趋势双面板共享时间轴不用双轴；环比 Δ = 同一 metrics.compute 对前移等长区间二次计算
- **视图零公式**：视图只调纯函数 API（metrics.compute/rules/simulator）与展示级格式化，禁止在视图层写指标公式；区间算术等展示辅助允许视图内私有工具

## 16. AI 诊断官（Step 18 洞察）

- **双层架构**：默认规则话术（rules.phrases，零成本零网络）；可选**真 AI 深度解读**——面板 ⚙ 录入 API Key（localStorage 'rx-ai-key'）→ fetch 直连 `https://api.anthropic.com/v1/messages`，流式 SSE（content_block_delta 文本增量）写入气泡；无 Key 或失败回退规则话术
- **AI 请求规范**：模型 claude-opus-5；headers 含 `anthropic-dangerous-direct-browser-access: true`（浏览器直连必需）与 `anthropic-version: 2023-06-01`；请求体 `betas: ['server-side-fallback-2026-07-01']` + `fallbacks: 'default'`（服务端回退）；system = 诊断官角色约束（≤150 字、直接正文）；context = 当前视图 + 健康分/KPI/漏斗/渠道/预警/处方/沙盘摘要（aiContext 组装）
- **图标**：心电监护线（EKG 折线 stroke 图标）——比人脸好画且呼应「脉诊」隐喻；悬浮钮渐变底 + 白线、面板头像描边圆 + 强调色线
- **交互约定**：AI 加载中禁止规则话术自动重打（aiLoading 守卫）；Key 只存本机 localStorage，不进入任何请求日志
