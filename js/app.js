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
            <span v-if="store.dataMode === 'mydata' && !store.importedData" class="tag">未导入</span>
            <button class="btn" @click="actions.toggleImport()">导入数据</button>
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
    template: '<div><top-bar></top-bar><main class="view-area"><transition name="view" mode="out-in"><component :is="current" :key="store.view" :q="question"></component></transition></main><doctor></doctor><import-panel></import-panel></div>',
    data: function () { return { store: Rx.store }; },
    computed: {
      current: function () { return Rx.views[this.store.view] || Placeholder; },
      question: function () { return questionFor(this.store.view); }
    }
  };

  // ================= AI 诊断官「小Rx」（design.md §6.5：规则话术 + 可选真 AI 深度解读） =================
  // 真 AI 模式：浏览器直连 Anthropic Messages API（需用户 API Key，存 localStorage）；
  // 无 Key 或调用失败时回退规则话术。模型默认 claude-opus-5，已启用服务端回退（refusal fallbacks）。
  function aiContext(key) {
    var M = Rx.metricsCurrent.value;
    var A = Rx.alertsCurrent.value;
    var P = Rx.rxCurrent.value;
    var sim = Rx.simulator.compute(Rx.store.rawData, Rx.store.sandboxParams || {});
    var L = [];
    L.push('当前视图：' + key);
    L.push('经营健康分 ' + M.health.score + ' 分（' + M.health.band + '）：' + M.health.comment);
    L.push('KPI：GMV ' + Math.round(M.kpi.gmvm).toLocaleString() + ' 元，转化率 ' + (M.kpi.conversion * 100).toFixed(2) + '%，综合ROI ' + (M.kpi.roi === null ? '—' : M.kpi.roi.toFixed(2)) + '，客单价 ' + Math.round(M.kpi.aov) + ' 元，退款率 ' + (M.kpi.refundRate * 100).toFixed(1) + '%');
    L.push('漏斗：' + M.funnel.map(function (s) { return s.label + ' ' + s.count.toLocaleString(); }).join(' → '));
    L.push('渠道：' + M.attribution.map(function (a) { return a.channel + ' ROI ' + (a.roi === null ? '—' : a.roi.toFixed(2)); }).join('；'));
    L.push('预警：' + (A.length ? A.map(function (a) { return a.title + '（' + a.current + '）'; }).join('；') : '无'));
    L.push('处方：' + (P.length ? P.map(function (p) { return p.prescription; }).join('、') : '无'));
    L.push('沙盘：基线利润 ' + Math.round(sim.baseline.profit).toLocaleString() + ' 元，方案利润 ' + Math.round(sim.projected.profit).toLocaleString() + ' 元，' + sim.projected.verdictText);
    return L.join('\n');
  }

  var Doctor = {
    template: `
      <div class="doctor" v-show="store.view !== 'report'">
        <div class="doctor-panel" v-if="open">
          <div class="doctor-hd">
            <span class="doctor-avatar">
              <svg class="doctor-ico" viewBox="0 0 24 24" fill="none" :stroke="V('--accent')" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 12h4l2-6 4 12 2-6h6"/>
              </svg>
            </span>
            <div><div class="doctor-name">小Rx · 诊断官</div><div class="doctor-title">{{ aiKey ? 'AI 深度解读已启用' : '随视图解说数据' }}</div></div>
            <button class="doctor-gear" @click="showKeyInput = !showKeyInput" title="AI 设置">⚙</button>
          </div>
          <div class="doctor-settings" v-if="showKeyInput">
            <input class="doctor-key" type="password" v-model="keyInput" placeholder="粘贴 Anthropic API Key（存本机）">
            <button class="btn" @click="saveKey">保存</button>
            <button class="btn" @click="clearKey">清除</button>
          </div>
          <div class="doctor-bubbles">
            <div class="doctor-bubble">{{ typed }}<span class="doctor-caret">▍</span></div>
          </div>
          <div class="doctor-ft">
            <button class="btn" @click="next">换一句</button>
            <button v-if="aiKey" class="btn-primary" :disabled="aiLoading" @click="aiAsk">{{ aiLoading ? '思考中…' : 'AI 深度解读' }}</button>
          </div>
        </div>
        <button class="doctor-fab" @click="toggle" title="AI 诊断官 小Rx">
          <svg class="doctor-ico" viewBox="0 0 24 24" fill="none" :stroke="V('--text-hi')" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 12h4l2-6 4 12 2-6h6"/>
          </svg>
        </button>
      </div>`,
    data: function () {
      var saved = '';
      try { saved = localStorage.getItem('rx-ai-key') || ''; } catch (e) {}
      return {
        store: Rx.store, V: Rx.charts.cssVar,
        open: false, idx: 0, typed: '', timer: null,
        aiKey: saved, keyInput: '', showKeyInput: false, aiLoading: false
      };
    },
    computed: {
      phrases: function () {
        var v = Rx.store.view;
        var key = v === 'review' ? Rx.store.reviewTab : v;
        var sim = Rx.simulator.compute(Rx.store.rawData, Rx.store.sandboxParams || {});
        return Rx.rules.phrases(Rx.metricsCurrent.value, Rx.rxCurrent.value, sim, key);
      },
      viewKey: function () {
        var v = Rx.store.view;
        return v === 'review' ? Rx.store.reviewTab : v;
      }
    },
    watch: {
      phrases: { handler: function () { if (!this.aiLoading) { this.idx = 0; this.typePhrase(); } } }
    },
    beforeUnmount: function () { clearInterval(this.timer); },
    methods: {
      all: function () { return [this.phrases.main].concat(this.phrases.backup); },
      typePhrase: function () {
        var self = this;
        var target = this.all()[this.idx] || '';
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) { this.typed = target; return; }
        this.typed = '';
        clearInterval(this.timer);
        var i = 0;
        this.timer = setInterval(function () {
          i++;
          self.typed = target.slice(0, i);
          if (i >= target.length) clearInterval(self.timer);
        }, 30);
      },
      next: function () {
        this.idx = (this.idx + 1) % 3;
        this.typePhrase();
      },
      toggle: function () {
        this.open = !this.open;
        if (this.open && !this.typed) this.typePhrase();
      },
      saveKey: function () {
        var k = this.keyInput.trim();
        if (!k) return;
        try { localStorage.setItem('rx-ai-key', k); } catch (e) {}
        this.aiKey = k;
        this.keyInput = '';
        this.showKeyInput = false;
      },
      clearKey: function () {
        try { localStorage.removeItem('rx-ai-key'); } catch (e) {}
        this.aiKey = '';
        this.keyInput = '';
      },
      // 真 AI 深度解读：流式直连 Anthropic Messages API（CORS 直连 + 服务端回退）
      aiAsk: function () {
        var self = this;
        if (!this.aiKey || this.aiLoading) return;
        this.aiLoading = true;
        this.typed = '';
        var body = {
          model: 'claude-opus-5',
          max_tokens: 4096,
          stream: true,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: '你是电商经营诊断产品「经营处方 Rx」中的 AI 诊断官「小Rx」。基于用户提供的经营数据与当前视图，用通俗易懂的中文给出诊断解读与 1-2 条可执行建议。回答不超过 150 字，直接输出正文，不要寒暄。',
          messages: [{ role: 'user', content: aiContext(this.viewKey) }]
        };
        fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.aiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify(body)
        }).then(function (res) {
          if (!res.ok) {
            return res.text().then(function (t) {
              self.typed = 'AI 调用失败（HTTP ' + res.status + '）：' + t.slice(0, 140) + '。可继续用规则话术。';
              self.aiLoading = false;
            });
          }
          var reader = res.body.getReader();
          var decoder = new TextDecoder();
          var buf = '';
          function pump() {
            return reader.read().then(function (r) {
              if (r.done) { self.aiLoading = false; return; }
              buf += decoder.decode(r.value, { stream: true });
              var parts = buf.split('\n\n');
              buf = parts.pop();
              parts.forEach(function (chunk) {
                chunk.split('\n').forEach(function (line) {
                  if (line.indexOf('data: ') !== 0) return;
                  var data = line.slice(6);
                  if (data === '[DONE]') return;
                  try {
                    var ev = JSON.parse(data);
                    if (ev.type === 'content_block_delta' && ev.delta && ev.delta.text) {
                      self.typed += ev.delta.text;
                    }
                  } catch (e) { /* 忽略不完整帧 */ }
                });
              });
              return pump();
            });
          }
          return pump();
        }).catch(function (e) {
          self.typed = '网络错误：' + e.message + '。可继续用规则话术。';
          self.aiLoading = false;
        });
      }
    }
  };

  // 大促期解析（裁定 #7）：demo 用 span 内置；mydata 用用户设置，未设置时取最近 30 天 vs 前 30 天
  function promoFor() {
    if (Rx.store.dataMode === 'demo') return null;
    if (Rx.store.promoPeriod) return Rx.store.promoPeriod;
    var end = Rx.store.rawData.span.end;
    return { start: shiftDate(end, -29), end: end };
  }
  function shiftDate(s, n) {
    var p = s.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // 直接挂载：开发模式 app.js 为本地脚本末位（CDN 已就绪）；打包模式内联包由 rx:libs-ready 触发
  (function mountApp() {
    // 派生 computed（architecture.md §5 状态流；store 已在 js/store.js 内自装演示数据）
    Rx.metricsCurrent = Vue.computed(function () {
      return Rx.metrics.compute(Rx.store.rawData, { ranges: Rx.store.timeRange.ranges, promo: promoFor() });
    });
    Rx.alertsCurrent = Vue.computed(function () { return Rx.rules.detectAlerts(Rx.metricsCurrent.value); });
    Rx.rxCurrent = Vue.computed(function () { return Rx.rules.detectPrescriptions(Rx.metricsCurrent.value); });

    // 报告页浅色主题切换：进入 report → body 切 light（纸质病历风），离开恢复 dark
    Vue.watch(function () { return Rx.store.view; }, function (v) {
      document.body.dataset.theme = v === 'report' ? 'light' : 'dark';
    });

    var app = Vue.createApp(App);
    app.component('top-bar', TopBar);
    app.component('doctor', Doctor);
    app.component('import-panel', Rx.importPanel);
    app.component('rx-chart', Rx.charts.createChartComponent('rx-chart'));
    app.mount('#app');
  })();
})();
