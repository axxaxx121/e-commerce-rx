// js/views/sandbox.js — 沙盘模拟器视图（design.md §4.5）
// 四组参数（预算/转化假设/折扣/客单价复购）+ 预测大数字卡 + 执行 vs 不执行双曲线 + 盈亏平衡标注 + 评语
// 颜色一律经 Rx.charts.cssVar；推演一律走 simulator 纯函数；滑杆 100ms 防抖
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};
  var V = Rx.charts.cssVar;

  function fmtMoney(n) { return '¥' + Math.round(n).toLocaleString(); }

  function dualLineOption(baseDaily, projDaily, mode) {
    return {
      tooltip: Rx.charts.tooltip(),
      legend: Rx.charts.legend(),
      grid: { left: 8, right: 72, top: 28, bottom: 8, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(true), {
        type: 'category', boundaryGap: false,
        data: baseDaily.map(function (d) { return d.date.slice(5); })
      }),
      yAxis: Object.assign(Rx.charts.axis(false), {
        type: 'value',
        axisLabel: { formatter: function (v) { return Math.round(v / 10000) + '万'; } }
      }),
      series: [
        Object.assign(Rx.charts.lineStyle(false), {
          name: '执行方案', color: V('--series-1'),
          endLabel: {
            show: true, distance: 16, align: 'left', formatter: '执行',
            color: V('--text-hi'), backgroundColor: V('--tooltip-bg'),
            borderColor: V('--tooltip-border'), borderWidth: 1, borderRadius: 4, padding: [2, 6]
          },
          data: projDaily.map(function (d) { return Math.round(d[mode]); })
        }),
        Object.assign(Rx.charts.lineStyle(false), {
          name: '不执行', color: V('--text-low'),
          lineStyle: { width: 2, type: 'dashed' },
          endLabel: {
            show: true, distance: 16, align: 'left', formatter: '不执行',
            color: V('--text-mid'), backgroundColor: V('--tooltip-bg'),
            borderColor: V('--tooltip-border'), borderWidth: 1, borderRadius: 4, padding: [2, 6]
          },
          data: baseDaily.map(function (d) { return Math.round(d[mode]); })
        })
      ]
    };
  }

  Rx.views.sandbox = {
    template: `
      <div class="sandbox-view">
        <div class="sandbox-grid">
          <section class="card sandbox-panel">
            <div class="card-hd">
              <h3 class="card-title">策略参数</h3>
              <span class="spacer"></span>
              <button class="btn" @click="loadPresets">载入处方参数</button>
              <button class="btn" @click="reset">重置</button>
            </div>

            <div class="param-group">
              <div class="param-title">① 渠道预算（¥/日）<span class="status-tag" :class="'st-' + (overBudget ? 'critical' : 'good')">{{ overBudget ? '🚨 超支' : '✅ 预算内' }}</span></div>
              <div class="param-row" v-for="ch in channels" :key="ch.key">
                <span class="param-label"><span class="slot-dot" :style="{background: slotColor(ch.slot)}"></span>{{ ch.key }}</span>
                <input class="slider" type="range" :min="0" :max="ch.max" :step="10" v-model.number="params.channelBudget[ch.key]">
                <span class="param-value">{{ Math.round(params.channelBudget[ch.key] || 0).toLocaleString() }}</span>
              </div>
              <div class="param-sum">总和 {{ totalBudgetText }} / 总预算 {{ baselineSpendText }}</div>
            </div>

            <div class="param-group">
              <div class="param-title">② 转化率假设</div>
              <div class="param-row">
                <span class="param-label">环节</span>
                <select class="topbar-select" v-model="stage">
                  <option value="cart-order">加购 → 下单</option>
                  <option value="detail-cart">详情 → 加购</option>
                  <option value="order-pay">下单 → 支付</option>
                </select>
                <span class="param-value">{{ convValue }}%</span>
              </div>
              <div class="param-row">
                <span class="param-label">提升幅度</span>
                <input class="slider" type="range" min="0" max="30" step="1" v-model.number="convValue">
                <span class="param-value">{{ convValue }}%</span>
              </div>
            </div>

            <div class="param-group">
              <div class="param-title">③ 折扣力度（负值 = 提价）</div>
              <div class="param-row">
                <span class="param-label">平均折扣</span>
                <input class="slider" type="range" min="-15" max="60" step="1" v-model.number="params.discount">
                <span class="param-value">{{ discountText }}</span>
              </div>
              <div v-if="breakEvenNote" class="param-note status-tag st-critical">⚠️ {{ breakEvenNote }}</div>
            </div>

            <div class="param-group">
              <div class="param-title">④ 客单价 / 复购假设</div>
              <div class="param-row">
                <span class="param-label">客单价</span>
                <input class="slider" type="range" min="-30" max="30" step="1" v-model.number="params.aovDelta">
                <span class="param-value">{{ signed(params.aovDelta) }}%</span>
              </div>
              <div class="param-row">
                <span class="param-label">复购率</span>
                <input class="slider" type="range" min="0" max="30" step="1" v-model.number="params.repurchase">
                <span class="param-value">+{{ params.repurchase }}%</span>
              </div>
              <div v-if="params.refundReduction > 0" class="param-row">
                <span class="param-label">退款改善</span>
                <span class="param-value">-{{ Math.round(params.refundReduction * 100) }}%（处方预设）</span>
              </div>
            </div>
          </section>

          <div class="sandbox-output">
            <div class="big-cards">
              <div class="big-card card">
                <span class="kpi-label">预测 GMV</span>
                <span class="kpi-value">{{ projGmvm }}</span>
                <span class="kpi-delta" :class="deltaCls(projGmvmRaw, baseGmvm)">{{ deltaText(projGmvmRaw, baseGmvm) }}</span>
              </div>
              <div class="big-card card">
                <span class="kpi-label">预测 ROI</span>
                <span class="kpi-value">{{ projRoi }}</span>
                <span class="kpi-delta" :class="deltaCls(projRoiRaw, baseRoi)">{{ deltaText(projRoiRaw, baseRoi) }}</span>
              </div>
              <div class="big-card card">
                <span class="kpi-label">预测利润</span>
                <span class="kpi-value">{{ projProfit }}</span>
                <span class="kpi-delta" :class="deltaCls(projProfitRaw, baseProfit)">{{ deltaText(projProfitRaw, baseProfit) }}</span>
              </div>
            </div>
            <section class="card card-accent">
              <div class="card-hd">
                <h3 class="card-title">执行 vs 不执行（未来 30 天）</h3>
                <span class="spacer"></span>
                <div class="segmented">
                  <button class="seg-item" :class="{active: mode === 'gmvm'}" @click="mode = 'gmvm'">GMV</button>
                  <button class="seg-item" :class="{active: mode === 'profit'}" @click="mode = 'profit'">利润</button>
                </div>
              </div>
              <rx-chart :option="dualChart" height="340px"></rx-chart>
            </section>
            <div class="verdict-bar card">
              <span class="status-tag" :class="'st-' + verdictStatus">{{ verdictIcon }} {{ verdictText }}</span>
              <span class="verdict-delta">Δ 利润 {{ signedMoney(projProfitRaw - baseProfit) }}</span>
            </div>
          </div>
        </div>
      </div>`,
    data: function () {
      var chans = (Rx.store.rawData && Rx.store.rawData.channels || [])
        .filter(function (c) { return c.spendPerDay > 0; })
        .map(function (c) { return { key: c.key, slot: c.slot, historyDaily: c.spendPerDay, max: Math.round(c.spendPerDay * 3) }; });
      var budget = {};
      chans.forEach(function (c) { budget[c.key] = c.historyDaily; });
      return {
        store: Rx.store,
        params: { channelBudget: budget, convBoost: null, discount: 0, aovDelta: 0, repurchase: 0, refundReduction: 0 },
        stage: 'cart-order',
        convValue: 10,
        projection: null,
        mode: 'gmvm',
        channels: chans,
        timer: null
      };
    },
    computed: {
      proj: function () { return this.projection ? this.projection.projected : null; },
      base: function () { return this.projection ? this.projection.baseline : null; },
      projGmvm: function () { return this.proj ? fmtMoney(this.proj.gmvm) : '—'; },
      projRoi: function () { return this.proj && this.proj.roi !== null ? this.proj.roi.toFixed(2) : '—'; },
      projProfit: function () { return this.proj ? fmtMoney(this.proj.profit) : '—'; },
      projGmvmRaw: function () { return this.proj ? this.proj.gmvm : 0; },
      projRoiRaw: function () { return this.proj ? this.proj.roi : 0; },
      projProfitRaw: function () { return this.proj ? this.proj.profit : 0; },
      baseGmvm: function () { return this.base ? this.base.gmvm : 0; },
      baseRoi: function () { return this.base ? this.base.roi : 0; },
      baseProfit: function () { return this.base ? this.base.profit : 0; },
      dualChart: function () {
        if (!this.projection) return {};
        return dualLineOption(this.projection.baseline.daily, this.projection.projected.daily, this.mode);
      },
      totalBudget: function () {
        var self = this;
        return this.channels.reduce(function (s, c) {
          return s + (self.params.channelBudget[c.key] === undefined ? c.historyDaily : self.params.channelBudget[c.key]);
        }, 0);
      },
      totalBudgetText: function () { return Math.round(this.totalBudget).toLocaleString(); },
      baselineSpendText: function () { return this.base ? Math.round(this.base.spend).toLocaleString() : '—'; },
      overBudget: function () { return this.base && this.totalBudget > this.base.spend + 0.5; },
      discountText: function () { return (this.params.discount > 0 ? '−' : '') + Math.abs(this.params.discount) + '%'; },
      breakEvenNote: function () {
        if (this.params.discount < 0 || !this.proj || !this.proj.breakEven) return null;
        return this.proj.breakEven.label;
      },
      verdictText: function () { return this.proj ? this.proj.verdictText : ''; },
      verdictStatus: function () {
        if (!this.proj) return 'warning';
        return this.proj.verdict === 'strong' ? 'good' : this.proj.verdict === 'try' ? 'warning' : 'critical';
      },
      verdictIcon: function () { return { good: '✅', warning: '⚠️', critical: '🚨' }[this.verdictStatus]; }
    },
    watch: {
      params: { deep: true, handler: 'schedule' },
      convValue: function () { this.syncConv(); },
      stage: function () { this.syncConv(); },
      'store.sandboxParams': { immediate: true, handler: 'applyPresets' }
    },
    mounted: function () { this.schedule(); },
    methods: {
      slotColor: function (slot) { return V('--series-' + slot); },
      signed: function (v) { return (v > 0 ? '+' : '') + v; },
      signedMoney: function (v) { return (v >= 0 ? '+' : '−') + fmtMoney(Math.abs(v)); },
      deltaCls: function (a, b) { return b ? (a >= b * 1.001 ? 'up-good' : 'down-bad') : 'flat'; },
      deltaText: function (a, b) { return b ? ((a >= b ? '↑ ' : '↓ ') + (Math.abs(a - b) / b * 100).toFixed(1) + '%') : '—'; },
      syncConv: function () {
        this.params.convBoost = this.convValue > 0 ? { stage: this.stage, value: this.convValue / 100 } : null;
      },
      schedule: function () {
        var self = this;
        clearTimeout(this.timer);
        this.timer = setTimeout(function () {
          if (!Rx.store.rawData) return;
          // 滑杆存百分比、simulator 期望小数：调用前统一换算
          self.projection = Rx.simulator.compute(Rx.store.rawData, {
            channelBudget: self.params.channelBudget,
            convBoost: self.params.convBoost,
            discount: self.params.discount / 100,
            aovDelta: self.params.aovDelta / 100,
            repurchase: self.params.repurchase / 100,
            refundReduction: self.params.refundReduction
          });
        }, 100);
      },
      applyPresets: function (sp) {
        var self = this;
        // 先还原基线
        this.channels.forEach(function (c) { self.params.channelBudget[c.key] = c.historyDaily; });
        this.params.convBoost = null; this.convValue = 0;
        this.params.discount = 0; this.params.aovDelta = 0; this.params.repurchase = 0; this.params.refundReduction = 0;
        if (sp) {
          if (sp.channelBudget) {
            Object.keys(sp.channelBudget).forEach(function (k) {
              if (k in self.params.channelBudget) self.params.channelBudget[k] = sp.channelBudget[k];
            });
          }
          if (sp.convBoost) { this.params.convBoost = sp.convBoost; this.stage = sp.convBoost.stage || 'cart-order'; this.convValue = Math.round(sp.convBoost.value * 100); }
          if (typeof sp.discount === 'number') this.params.discount = Math.round(sp.discount * 100);
          if (typeof sp.aovDelta === 'number') this.params.aovDelta = Math.round(sp.aovDelta * 100);
          if (typeof sp.repurchase === 'number') this.params.repurchase = Math.round(sp.repurchase * 100);
          if (typeof sp.refundReduction === 'number') this.params.refundReduction = sp.refundReduction;
        }
      },
      loadPresets: function () { this.applyPresets(Rx.store.sandboxParams); },
      reset: function () {
        this.applyPresets(null);
        Rx.storeActions.setSandboxParams(null);
      }
    }
  };
})();
