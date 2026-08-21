// store.js — 全局响应式状态（唯一状态持有者）
// 依赖：Vue（reactive）。仅浏览器运行——check.mjs 不得 require 本文件（architecture.md §1：UMD 只限纯函数层）
// 状态形状见 architecture.md §4.2；时间筛选预设随数据模式变化（design.md §2.2）
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  var reactive = Vue.reactive;

  // ---- 视图常量（design.md §2.1：标题即「问题标题」） ----
  var VIEWS = [
    { key: 'cockpit', label: '驾驶舱', question: '我现在的经营健康吗？' },
    { key: 'review', label: '复盘中心', question: '这次大促赚没赚钱？' },
    { key: 'funnel', label: '转化漏斗', question: '流量卡在哪一环？' },
    { key: 'rx', label: '处方笺', question: '接下来该做什么？' },
    { key: 'sandbox', label: '沙盘模拟器', question: '这么做赚多少？' }
  ];

  // ---- 日期工具（YYYY-MM-DD） ----
  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmt(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shift(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return fmt(d); }

  // ---- 演示数据固定区间（design.md §5.2） ----
  var DEMO_RANGE = {
    start: '2026-05-20', end: '2026-07-20',
    promoStart: '2026-06-01', promoEnd: '2026-06-20'
  };
  // 日常 = 全部减去大促期（两段闭区间）
  var DEMO_RANGES = {
    all: [[DEMO_RANGE.start, DEMO_RANGE.end]],
    promo: [[DEMO_RANGE.promoStart, DEMO_RANGE.promoEnd]],
    daily: [[DEMO_RANGE.start, shift(DEMO_RANGE.promoStart, -1)], [shift(DEMO_RANGE.promoEnd, 1), DEMO_RANGE.end]]
  };

  // ---- 时间预设（design.md §2.2：预设随数据模式变化） ----
  function presetsFor(dataMode) {
    if (dataMode === 'demo') {
      return [
        { key: 'all', label: '全部(60天)' },
        { key: 'promo', label: '大促期(06-01~06-20)' },
        { key: 'daily', label: '日常(40天)' },
        { key: 'custom', label: '自定义' }
      ];
    }
    return [
      { key: 'all', label: '全部' },
      { key: 'last7', label: '近7天' },
      { key: 'last30', label: '近30天' },
      { key: 'custom', label: '自定义' }
    ];
  }

  function resolveRange(dataMode, key, rawData, custom) {
    if (dataMode === 'demo') {
      if (key === 'custom') return (custom && custom.start) ? [[custom.start, custom.end]] : DEMO_RANGES.all.map(copy);
      return DEMO_RANGES[key].map(copy);
    }
    // 我的数据：按数据实际起止计算；未导入时退回演示区间（Step 19 导入后生效）
    var span = (rawData && rawData.span) ? rawData.span : { start: DEMO_RANGE.start, end: DEMO_RANGE.end };
    if (key === 'all') return [[span.start, span.end]];
    if (key === 'last7') return [[shift(span.end, -6), span.end]];
    if (key === 'last30') return [[shift(span.end, -29), span.end]];
    return (custom && custom.start) ? [[custom.start, custom.end]] : [[span.start, span.end]];
  }
  function copy(r) { return r.slice(); }

  // ---- 全局状态 ----
  // 数据集（20k 行级）一律 markRaw：只读大数据集不进 Vue 响应式，避免 22 万+ 代理陷阱拖死重算
  var demoData = (typeof Rx !== 'undefined' && Rx.demo) ? Rx.demo.generate() : null;
  if (demoData && typeof Vue !== 'undefined' && Vue.markRaw) demoData = Vue.markRaw(demoData);
  var store = reactive({
    view: 'cockpit',                 // 当前视图（report 为独立报告页）
    lastView: 'cockpit',             // 进入报告页前的视图（返回用）
    dataMode: 'demo',                // demo / mydata
    timeRange: { preset: 'all', ranges: resolveRange('demo', 'all', null, null) },
    reviewTab: 'attribution',        // 复盘中心二级 Tab（Step 13 使用；预警下钻预设）
    rawData: demoData,               // 当前数据（演示/导入）
    demoData: demoData,              // 演示数据（固定一份）
    importedData: null,              // 导入数据（Step 19）
    promoPeriod: null,               // 我的数据模式大促期设置（Step 19，裁定 #7）
    csvReport: null,                 // CSV 导入报告（Step 19）
    importOpen: false,               // 导入面板开关（Step 19）
    sandboxParams: null              // 沙盘四项参数（Step 16）
  });

  Rx.store = store;
  Rx.VIEWS = VIEWS;

  Rx.storeActions = {
    setView: function (key) {
      if (key !== 'report') store.lastView = key;
      store.view = key;
    },
    setDataMode: function (mode) {
      store.dataMode = mode;
      // 数据切换：demo → 固定演示数据；mydata → 已导入数据（未导入则回退演示数据并提示）
      store.rawData = mode === 'demo' ? store.demoData : (store.importedData || store.demoData);
      store.timeRange = { preset: 'all', ranges: resolveRange(mode, 'all', store.rawData, null) };
    },
    setImportedData: function (raw, report) {
      var r = (typeof Vue !== 'undefined' && Vue.markRaw) ? Vue.markRaw(raw) : raw;
      var rep = (typeof Vue !== 'undefined' && Vue.markRaw) ? Vue.markRaw(report) : report;
      store.importedData = r;
      store.rawData = r;
      store.csvReport = rep;
      store.dataMode = 'mydata';
      store.timeRange = { preset: 'all', ranges: resolveRange('mydata', 'all', r, null) };
    },
    setPromoPeriod: function (p) { store.promoPeriod = p; },
    toggleImport: function (v) { store.importOpen = (typeof v === 'boolean') ? v : !store.importOpen; },
    setPreset: function (key) {
      store.timeRange = { preset: key, ranges: resolveRange(store.dataMode, key, store.rawData, null) };
    },
    setCustomRange: function (start, end) {
      if (!start || !end || start > end) return;
      store.timeRange = { preset: 'custom', ranges: [[start, end]] };
    },
    setReviewTab: function (tab) { store.reviewTab = tab; },
    setSandboxParams: function (params) { store.sandboxParams = params; },
    presetsFor: function () { return presetsFor(store.dataMode); }
  };
})();
