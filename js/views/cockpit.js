// js/views/cockpit.js — 驾驶舱视图（design.md §4.1）
// 注册 Rx.views.cockpit；颜色一律经 Rx.charts.cssVar；应用 implementation.md §2 预留手法
// （KPI 卡渐变追踪悬停 / hero 健康分数字入场滚动 / 主卡顶部渐变高光）
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};
  var V = Rx.charts.cssVar;

  // ---- 视图局部工具（区间算术与格式化；指标公式一律走 metrics 纯函数） ----
  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmt(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shiftStr(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return fmt(d); }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000) + 1; }
  function prevRanges(ranges) {
    var total = 0;
    ranges.forEach(function (r) { total += daysBetween(r[0], r[1]); });
    return ranges.map(function (r) { return [shiftStr(r[0], -total), shiftStr(r[1], -total)]; });
  }
  function fmtMoney(n) { return '¥' + Math.round(n).toLocaleString(); }
  function fmtPct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function deltaClass(d) { return d >= 0.005 ? 'up-good' : (d <= -0.005 ? 'down-bad' : 'flat'); }
  function deltaText(d) { return (d >= 0 ? '↑ ' : '↓ ') + fmtPct(Math.abs(d)); }

  // 健康分环：状态色进度弧 + 弱化轨道；分数与档位由 HTML 覆盖层展示（数字滚动）
  function gaugeOption(health) {
    var color = health.bandStatus ? V('--status-' + health.bandStatus) : V('--accent');
    return {
      series: [{
        type: 'gauge',
        startAngle: 210, endAngle: -30, radius: '94%', center: ['50%', '55%'],
        min: 0, max: 100,
        axisLine: { lineStyle: { width: 12, color: [[health.score / 100, color], [1, V('--grid')]] } },
        pointer: { show: false },
        axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
        detail: { show: false }, title: { show: false }
      }]
    };
  }

  // KPI 迷你 sparkline：弱化灰细线 + 末端品牌青圆点（§3.5 规格）
  function sparkOption(values) {
    var cleaned = values.filter(function (v) { return v !== null && v !== undefined; });
    return {
      grid: { left: 0, right: 0, top: 2, bottom: 0 },
      xAxis: { type: 'category', show: false, boundaryGap: false, data: cleaned.map(function (v, i) { return i; }) },
      yAxis: { type: 'value', show: false, scale: true },
      series: [Object.assign(Rx.charts.lineStyle(false), {
        symbol: 'none',
        lineStyle: { width: 1.5 },
        color: V('--text-low'),
        data: cleaned,
        markPoint: {
          symbol: 'circle', symbolSize: 5,
          itemStyle: { color: V('--accent'), borderColor: V('--bg-card'), borderWidth: 1.5 },
          data: [{ coord: [cleaned.length - 1, cleaned[cleaned.length - 1]] }]
        }
      })]
    };
  }

  // 趋势面板：单系列面积 + 大促期 band（band 标签只在上方面板显示）
  function trendOption(rows, name, showBand) {
    return {
      tooltip: Rx.charts.tooltip(),
      grid: { left: 8, right: 16, top: 8, bottom: 2, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(true), {
        type: 'category', boundaryGap: false,
        data: rows.map(function (r) { return r.date.slice(5); })
      }),
      yAxis: Object.assign(Rx.charts.axis(false), { type: 'value', scale: true, axisLabel: { show: false } }),
      series: [Object.assign(Rx.charts.lineStyle(true), {
        name: name,
        color: V('--series-1'),
        symbol: 'none',
        data: rows.map(function (r) { return r.value; }),
        markArea: {
          silent: true,
          itemStyle: { color: V('--border') },
          label: { show: showBand, position: 'insideTop', color: V('--text-low'), fontSize: 11 },
          data: showBand ? [[{ name: '大促期', xAxis: '06-01' }, { xAxis: '06-20' }]] : []
        }
      })]
    };
  }

  Rx.views.cockpit = {
    template: `
      <div class="cockpit">
        <div class="cockpit-grid">
          <section class="card card-accent hero-card">
            <div class="card-hd"><h3 class="card-title">经营健康分</h3><span class="card-sub">五项加权</span></div>
            <div class="hero-ring">
              <rx-chart :option="gaugeOption" height="190px"></rx-chart>
              <div class="hero-center">
                <div class="hero-score text-grad">{{ displayScore }}</div>
                <span class="status-tag" :class="'st-' + (health.bandStatus || 'warning')">{{ bandIcon }} {{ health.band }}</span>
              </div>
            </div>
            <p class="hero-comment">{{ health.comment }}</p>
          </section>
          <section class="kpi-wrap">
            <div v-for="k in kpiList" :key="k.key" class="kpi-card card" @mousemove="onKpiMove" @mouseleave="onKpiLeave">
              <span class="kpi-label">{{ k.label }}</span>
              <span class="kpi-value">{{ k.value }}</span>
              <span class="kpi-delta" :class="k.cls">{{ k.deltaText }}</span>
              <rx-chart :option="k.sparkOption" height="32px"></rx-chart>
            </div>
          </section>
          <section class="card card-accent trend-card">
            <div class="card-hd"><h3 class="card-title">销售趋势</h3><span class="card-sub">GMV 与利润 · 大促期高亮</span></div>
            <rx-chart :option="gmvTrend" height="150px"></rx-chart>
            <rx-chart :option="profitTrend" height="130px"></rx-chart>
          </section>
          <section class="card alerts-card">
            <div class="card-hd"><h3 class="card-title">预警列表</h3><span class="card-sub">按严重度排序</span></div>
            <div class="alert-list">
              <div v-for="a in alerts" :key="a.id + (a.channel || '')" class="alert-item" @click="onAlert(a)">
                <span class="status-dot breathe" :class="'st-' + a.level"></span>
                <div class="alert-body">
                  <div class="alert-title">{{ a.title }}{{ a.channel ? ' · ' + a.channel : '' }}</div>
                  <div class="alert-meta">{{ a.current }} / {{ a.threshold }}</div>
                </div>
                <span class="alert-date">{{ a.triggerDate ? a.triggerDate.slice(5) : '' }}</span>
              </div>
              <p v-if="!alerts.length" class="alert-empty">当前区间无预警</p>
            </div>
          </section>
          <section class="card roi-card">
            <div class="card-hd"><h3 class="card-title">渠道 ROI 一览</h3><span class="card-sub">ROI=1 为盈亏基线</span></div>
            <rx-chart :option="roiBar" height="210px"></rx-chart>
          </section>
        </div>
      </div>`,
    data: function () { return { displayScore: 0 }; },
    computed: {
      cur: function () { return Rx.metricsCurrent.value; },
      prev: function () {
        return Rx.metrics.compute(Rx.store.rawData, { ranges: prevRanges(Rx.store.timeRange.ranges) });
      },
      health: function () { return this.cur.health; },
      alerts: function () { return Rx.alertsCurrent.value; },
      trendRows: function () { return this.cur.dailySeries; },
      gaugeOption: function () { return gaugeOption(this.health); },
      gmvTrend: function () {
        return trendOption(this.trendRows.map(function (r) { return { date: r.date, value: r.gmvm }; }), 'GMV', true);
      },
      profitTrend: function () {
        return trendOption(this.trendRows.map(function (r) { return { date: r.date, value: r.profit }; }), '利润', false);
      },
      kpiList: function () {
        var cur = this.cur, prev = this.prev, ds = this.trendRows;
        function delta(a, b) { return b ? (a - b) / b : 0; }
        function item(key, label, value, d, spark) {
          return {
            key: key, label: label, value: value,
            cls: deltaClass(d), deltaText: deltaText(d),
            sparkOption: sparkOption(spark)
          };
        }
        return [
          item('gmvm', 'GMV', fmtMoney(cur.kpi.gmvm), delta(cur.kpi.gmvm, prev.kpi.gmvm), ds.map(function (r) { return r.gmvm; })),
          item('conv', '转化率', fmtPct(cur.kpi.conversion, 2), delta(cur.kpi.conversion, prev.kpi.conversion), ds.map(function (r) { return Math.round(r.conv * 1000) / 10; })),
          item('roi', '综合ROI', cur.kpi.roi === null ? '—' : cur.kpi.roi.toFixed(2), prev.kpi.roi ? delta(cur.kpi.roi, prev.kpi.roi) : 0, ds.map(function (r) { return r.roi === null ? null : Math.round(r.roi * 100) / 100; })),
          item('aov', '客单价', fmtMoney(cur.kpi.aov), delta(cur.kpi.aov, prev.kpi.aov), ds.map(function (r) { return r.aov; }))
        ];
      },
      roiBar: function () {
        var att = this.cur.attribution.filter(function (a) { return a.roi !== null; });
        return {
          tooltip: Rx.charts.tooltip(),
          grid: { left: 8, right: 56, top: 28, bottom: 8, containLabel: true },
          xAxis: Object.assign(Rx.charts.axis(false), { type: 'value', name: 'ROI' }),
          yAxis: Object.assign(Rx.charts.axis(true), { type: 'category', data: att.map(function (a) { return a.channel; }) }),
          series: [Object.assign(Rx.charts.barStyle(true), {
            data: att.map(function (a) {
              return {
                value: Math.round(a.roi * 100) / 100,
                itemStyle: { color: a.roi >= 1 ? V('--diverge-blue') : V('--diverge-red') }
              };
            }),
            label: { show: true, position: 'right', color: V('--text-hi'), fontSize: 12 },
            markLine: {
              silent: true, symbol: 'none',
              lineStyle: { color: V('--text-low'), width: 1 },
              label: {
                position: 'end', distance: 12, formatter: 'ROI=1',
                color: V('--text-hi'), fontSize: 11,
                backgroundColor: V('--tooltip-bg'), borderColor: V('--tooltip-border'), borderWidth: 1,
                borderRadius: 4, padding: [2, 6]
              },
              data: [{ xAxis: 1 }]
            }
          })]
        };
      },
      bandIcon: function () {
        return { good: '✅', warning: '⚠️', critical: '🚨' }[this.health.bandStatus] || 'ℹ️';
      }
    },
    watch: {
      'health.score': {
        immediate: true,
        handler: function (v) { this.animateScore(v); }
      }
    },
    methods: {
      // hero 数字入场滚动（--dur-kpi 600ms；尊重 reduced-motion）
      animateScore: function (target) {
        var self = this;
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) { this.displayScore = target; return; }
        var start = this.displayScore;
        var t0 = null;
        function step(ts) {
          if (t0 === null) t0 = ts;
          var p = Math.min(1, (ts - t0) / 600);
          self.displayScore = Math.round((start + (target - start) * p) * 10) / 10;
          if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      },
      // MagicCard 渐变追踪悬停 + 3D 倾斜：鼠标位置写入 CSS 变量（光斑跟随 / 透视倾角）
      onKpiMove: function (e) {
        var rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', (e.clientX - rect.left) + 'px');
        e.currentTarget.style.setProperty('--my', (e.clientY - rect.top) + 'px');
        var px = (e.clientX - rect.left) / rect.width - 0.5;
        var py = (e.clientY - rect.top) / rect.height - 0.5;
        e.currentTarget.style.setProperty('--rx', (py * -4).toFixed(2) + 'deg');
        e.currentTarget.style.setProperty('--ry', (px * 5).toFixed(2) + 'deg');
      },
      onKpiLeave: function (e) {
        e.currentTarget.style.setProperty('--rx', '0deg');
        e.currentTarget.style.setProperty('--ry', '0deg');
      },
      // 预警点击下钻：跳转对应视图（复盘中心带二级 Tab）
      onAlert: function (a) {
        if (a.targetView === 'review' && a.targetTab) Rx.storeActions.setReviewTab(a.targetTab);
        Rx.storeActions.setView(a.targetView);
      }
    }
  };
})();
