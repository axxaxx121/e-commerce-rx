// js/views/report.js — 诊断报告页（design.md §4.6，浅色「纸质病历风」）
// 进入报告页时对当前 computed 结果做快照（裁定 #9），进入后不随筛选变化；
// 图表为重新渲染的静态浅色实例（animation 关闭；复用 review/funnel 构造器，浅色主题下 V() 自动解析浅色 tokens）
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};

  function fmtMoney(n) { return '¥' + Math.round(n).toLocaleString(); }
  function fmtPct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }

  function rangesText(ranges) {
    return ranges.map(function (r) { return r[0] + ' ~ ' + r[1]; }).join('；');
  }

  function staticize(opt) {
    return Object.assign({ animation: false }, opt);
  }

  Rx.views.report = {
    template: `
      <div class="view-area report-area">
        <div class="report-page">
          <div class="report-head">
            <div>
              <div class="report-title">Rx 经营处方 · 诊断报告</div>
              <div class="report-sub">E-COMMERCE RX</div>
            </div>
            <div class="report-meta">
              <div>编号 Rx-2026-0820-01</div>
              <div>日期 2026-08-20</div>
              <div>店铺：Rx 服饰旗舰店</div>
              <div>数据范围：{{ rangeText }}</div>
            </div>
          </div>

          <section class="report-section">
            <h3>一、体检摘要</h3>
            <div class="report-health">
              <div class="report-score"><span class="report-score-num">{{ health.score }}</span><span class="report-band">{{ health.band }}</span></div>
              <p class="report-comment">{{ health.comment }}</p>
            </div>
            <div class="report-kpis">
              <div class="report-kpi"><span>GMV</span><b>{{ kpiGmvm }}</b></div>
              <div class="report-kpi"><span>转化率</span><b>{{ kpiConv }}</b></div>
              <div class="report-kpi"><span>综合ROI</span><b>{{ kpiRoi }}</b></div>
              <div class="report-kpi"><span>客单价</span><b>{{ kpiAov }}</b></div>
            </div>
          </section>

          <section class="report-section">
            <h3>二、诊断结论</h3>
            <div v-for="a in alerts" :key="a.id + (a.channel || '')" class="report-alert">
              <span class="report-alert-mark">{{ a.level === 'critical' ? '🔴' : '🟠' }}</span>
              <span><b>{{ a.title }}{{ a.channel ? ' · ' + a.channel : '' }}</b>：{{ a.current }}（阈值：{{ a.threshold }}）</span>
            </div>
            <p v-if="!alerts.length" class="report-none">当前区间无预警。</p>
          </section>

          <section class="report-section">
            <h3>三、检查报告（图表快照）</h3>
            <div class="report-chart">
              <div class="report-fig">附图 1：渠道花费 - ROI 四象限</div>
              <rx-chart :option="figAttr" height="300px"></rx-chart>
            </div>
            <div class="report-chart">
              <div class="report-fig">附图 2：全链路转化漏斗</div>
              <rx-chart :option="figFunnel" height="320px"></rx-chart>
            </div>
            <div class="report-chart">
              <div class="report-fig">附图 3：利润穿透瀑布</div>
              <rx-chart :option="figWaterfall" height="300px"></rx-chart>
            </div>
          </section>

          <section class="report-section">
            <h3>四、处方单</h3>
            <div v-for="p in prescriptions" :key="p.id" class="report-rx-card">
              <div class="report-rx-head"><b>{{ p.prescription }}</b><span class="report-rx-benefit">{{ p.benefitText }}</span></div>
              <div class="report-rx-steps">{{ p.steps.join('；') }}</div>
            </div>
          </section>

          <section class="report-section">
            <h3>五、沙盘推演结果</h3>
            <div class="report-sim">
              <div class="report-kpi"><span>基线利润</span><b>{{ simBaseProfit }}</b></div>
              <div class="report-kpi"><span>方案利润</span><b>{{ simProjProfit }}</b></div>
              <div class="report-kpi"><span>Δ 利润</span><b>{{ simDelta }}</b></div>
              <div class="report-kpi"><span>盈亏平衡点</span><b>{{ simBreakEven }}</b></div>
            </div>
            <p class="report-comment">{{ simVerdict }}</p>
          </section>

          <div class="report-footer">本报告由经营处方 Rx 生成，仅作经营决策参考。</div>
        </div>
      </div>`,
    data: function () {
      return { store: Rx.store, snapshot: null };
    },
    computed: {
      health: function () { return this.snapshot ? this.snapshot.metrics.health : { score: 0, band: '', comment: '' }; },
      alerts: function () { return this.snapshot ? this.snapshot.alerts : []; },
      prescriptions: function () { return this.snapshot ? this.snapshot.rx : []; },
      rangeText: function () { return this.snapshot ? this.snapshot.rangeText : ''; },
      kpiGmvm: function () { return this.snapshot ? fmtMoney(this.snapshot.metrics.kpi.gmvm) : '—'; },
      kpiConv: function () { return this.snapshot ? fmtPct(this.snapshot.metrics.kpi.conversion, 2) : '—'; },
      kpiRoi: function () { return this.snapshot && this.snapshot.metrics.kpi.roi !== null ? this.snapshot.metrics.kpi.roi.toFixed(2) : '—'; },
      kpiAov: function () { return this.snapshot ? fmtMoney(this.snapshot.metrics.kpi.aov) : '—'; },
      figAttr: function () {
        return this.snapshot ? staticize(Rx.reviewCharts.attrScatter(this.snapshot.metrics.attribution)) : {};
      },
      figFunnel: function () {
        return this.snapshot ? staticize(Rx.funnelCharts.funnel(this.snapshot.metrics)) : {};
      },
      figWaterfall: function () {
        return this.snapshot ? staticize(Rx.reviewCharts.waterfall(this.snapshot.metrics.waterfall)) : {};
      },
      simBaseProfit: function () { return this.snapshot ? fmtMoney(this.snapshot.sim.baseline.profit) : '—'; },
      simProjProfit: function () { return this.snapshot ? fmtMoney(this.snapshot.sim.projected.profit) : '—'; },
      simDelta: function () { return this.snapshot ? fmtMoney(this.snapshot.sim.projected.deltaProfit) : '—'; },
      simBreakEven: function () {
        if (!this.snapshot || !this.snapshot.sim.projected.breakEven) return '—';
        return fmtPct(this.snapshot.sim.projected.breakEven.dStar * 100, 0);
      },
      simVerdict: function () { return this.snapshot ? this.snapshot.sim.projected.verdictText : ''; }
    },
    watch: {
      'store.view': {
        immediate: true,
        handler: function (v) {
          if (v !== 'report') return;
          // 快照：当前筛选区间的 metrics/预警/处方 + 沙盘推演（裁定 #9）
          var raw = Rx.store.rawData;
          this.snapshot = {
            metrics: Rx.metricsCurrent.value,
            alerts: Rx.alertsCurrent.value,
            rx: Rx.rxCurrent.value,
            sim: Rx.simulator.compute(raw, Rx.store.sandboxParams || {}),
            rangeText: rangesText(Rx.store.timeRange.ranges)
          };
        }
      }
    }
  };
})();
