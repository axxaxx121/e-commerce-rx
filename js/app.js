// app.js — 启动装配（Step 4 版：顶栏 + 视图占位切换；Step 18 扩展 AI 诊断官）
// 依赖：Vue（CDN）、Rx.store（js/store.js）；监听 rx:libs-ready 后挂载（architecture.md §9）
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {}; // 视图注册表：Step 12-17 由 js/views/*.js 注册真实组件

  function questionFor(key) {
    for (var i = 0; i < Rx.VIEWS.length; i++) {
      if (Rx.VIEWS[i].key === key) return Rx.VIEWS[i].question;
    }
    return '';
  }

  // 视图占位组件（后续步骤逐步替换为真实视图）
  var Placeholder = {
    props: ['q'],
    template: '<div class="view-placeholder card-accent"><h2 class="vp-question text-grad">{{q}}</h2><p class="vp-note">视图开发中（Step 4 占位）</p></div>'
  };

  // Tab 图标（16px 内联 SVG，stroke/fill 一律 currentColor，无裸色值）
  var TAB_ICONS = {
    cockpit: '<svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="9" r="4.5"/><path d="M8 9 L10.8 5.2"/><path d="M3.5 13.5 L5.5 11.5"/></svg>',
    review: '<svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2.5 13.5 V8.5 M6.5 13.5 V3.5 M10.5 13.5 V6 M13.5 13.5 V10.5"/></svg>',
    funnel: '<svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 2.5 H14 L10.5 6.5 H5.5 Z"/><path d="M4.5 8.5 H11.5 L9 11.5 H7 Z"/></svg>',
    rx: '<svg class="tab-icon" viewBox="0 0 16 16" stroke="currentColor"><text x="8" y="12.4" text-anchor="middle" font-size="11" fill="currentColor" stroke="none">℞</text></svg>',
    sandbox: '<svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 4.5 H14 M2 8 H14 M2 11.5 H14"/><circle cx="9.5" cy="4.5" r="1.7" fill="currentColor" stroke="none"/><circle cx="6" cy="8" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="11.5" r="1.7" fill="currentColor" stroke="none"/></svg>'
  };

  var TopBar = {
    template: `
      <header class="topbar">
        <div class="brand">
          <div class="brand-logo">Rx</div>
          <div><div class="brand-name">经营处方</div><div class="brand-sub">E-COMMERCE RX</div></div>
        </div>
        <template v-if="store.view !== 'report'">
          <nav class="tabs">
            <button v-for="v in views" :key="v.key" class="tab-item" :class="{active: store.view === v.key}" @click="actions.setView(v.key)">
              <span v-html="icon(v.key)"></span>{{v.label}}
            </button>
          </nav>
          <div class="topbar-right">
            <select class="topbar-select" :value="store.timeRange.preset" @change="onPreset($event.target.value)" title="时间范围">
              <option v-for="p in actions.presetsFor()" :key="p.key" :value="p.key">{{p.label}}</option>
            </select>
            <template v-if="store.timeRange.preset === 'custom'">
              <input class="topbar-date" type="date" :value="customStart" @change="onCustomStart($event.target.value)">
              <input class="topbar-date" type="date" :value="customEnd" @change="onCustomEnd($event.target.value)">
            </template>
            <select class="topbar-select" :value="store.dataMode" @change="actions.setDataMode($event.target.value)" title="数据模式">
              <option value="demo">演示数据</option>
              <option value="mydata">我的数据</option>
            </select>
            <span v-if="store.dataMode === 'mydata' && !store.rawData" class="tag">未导入</span>
            <button class="btn" disabled title="Step 19 启用">导入数据</button>
            <button class="btn-primary" @click="actions.setView('report')">导出报告</button>
          </div>
        </template>
        <template v-else>
          <div class="topbar-right">
            <button class="btn" @click="backFromReport">← 返回</button>
            <button class="btn-primary" @click="printReport">打印 / 存 PDF</button>
          </div>
        </template>
      </header>`,
    data: function () {
      return {
        store: Rx.store,
        actions: Rx.storeActions,
        views: Rx.VIEWS,
        customStart: '',
        customEnd: ''
      };
    },
    methods: {
      icon: function (key) { return TAB_ICONS[key] || ''; },
      backFromReport: function () { Rx.storeActions.setView(Rx.store.lastView || 'cockpit'); },
      printReport: function () { window.print(); },
      onPreset: function (key) {
        if (key === 'custom') {
          var r = (this.store.timeRange.ranges && this.store.timeRange.ranges[0]) || [];
          this.customStart = r[0] || '';
          this.customEnd = r[1] || '';
        }
        this.actions.setPreset(key);
      },
      onCustomStart: function (v) { this.customStart = v; this.actions.setCustomRange(v, this.customEnd); },
      onCustomEnd: function (v) { this.customEnd = v; this.actions.setCustomRange(this.customStart, v); }
    }
  };

  var App = {
    template: '<div><top-bar></top-bar><main class="view-area"><transition name="view" mode="out-in"><component :is="current" :key="store.view" :q="question"></component></transition></main></div>',
    data: function () { return { store: Rx.store }; },
    computed: {
      current: function () { return Rx.views[this.store.view] || Placeholder; },
      question: function () { return questionFor(this.store.view); }
    }
  };

  window.addEventListener('rx:libs-ready', function () {
    // 数据装配：演示数据装入 store，派生 computed（architecture.md §5 状态流）
    Rx.store.rawData = Rx.demo.generate();
    Rx.metricsCurrent = Vue.computed(function () {
      return Rx.metrics.compute(Rx.store.rawData, { ranges: Rx.store.timeRange.ranges });
    });
    Rx.alertsCurrent = Vue.computed(function () { return Rx.rules.detectAlerts(Rx.metricsCurrent.value); });
    Rx.rxCurrent = Vue.computed(function () { return Rx.rules.detectPrescriptions(Rx.metricsCurrent.value); });

    // 报告页浅色主题切换：进入 report → body 切 light（纸质病历风），离开恢复 dark
    Vue.watch(function () { return Rx.store.view; }, function (v) {
      document.body.dataset.theme = v === 'report' ? 'light' : 'dark';
    });

    var app = Vue.createApp(App);
    app.component('top-bar', TopBar);
    app.component('rx-chart', Rx.charts.createChartComponent('rx-chart'));
    app.mount('#app');
  });
})();
