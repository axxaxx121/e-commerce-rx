// js/views/funnel.js — 转化漏斗视图（design.md §4.3）
// 六层漏斗（ordinal 青阶 + 最差环节 critical 描环）/ 卡点诊断卡（§5.4 原因候选 + 去开处方）/ 渠道质量双面板（严格无双轴）/ 转化率趋势（基准 hairline + 骤降标红）
// 颜色一律经 Rx.charts.cssVar
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};
  var V = Rx.charts.cssVar;

  function fmtPct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }

  // ---- 六层漏斗：ordinal 青阶（浅=高流量层）；最差流失环节 critical 描环 + 🚨 标签 ----
  function funnelOption(M) {
    var stages = M.funnel;
    var worstIdx = -1, worstLoss = -1;
    for (var i = 1; i < stages.length; i++) {
      if (stages[i].lossPct > worstLoss) { worstLoss = stages[i].lossPct; worstIdx = i; }
    }
    return {
      tooltip: Object.assign(Rx.charts.tooltip(), {
        trigger: 'item',
        formatter: function (p) {
          var s = stages[p.dataIndex];
          var conv = p.dataIndex === 0 ? '' : '｜层间转化 ' + fmtPct(s.conv);
          var loss = p.dataIndex === 0 ? '' : '｜流失 ' + fmtPct(s.lossPct);
          return s.label + ' ' + p.value.toLocaleString() + conv + loss;
        }
      }),
      series: [{
        type: 'funnel',
        sort: 'descending', gap: 2,
        top: 8, bottom: 8, left: 24, right: 24,
        minSize: '18%', maxSize: '100%',
        label: {
          show: true, position: 'inside', color: V('--text-hi'), fontSize: 12,
          formatter: function (p) {
            var s = stages[p.dataIndex];
            var conv = p.dataIndex === 0 ? '' : (' | ' + fmtPct(s.conv));
            return (p.dataIndex === worstIdx ? '🚨 ' : '') + s.label + ' ' + s.count.toLocaleString() + conv;
          }
        },
        data: stages.map(function (s, i) {
          return {
            name: s.label,
            value: Math.max(s.count, 1),
            itemStyle: {
              color: V('--ordinal-' + (6 - i)),
              borderColor: i === worstIdx ? V('--status-critical') : 'transparent',
              borderWidth: i === worstIdx ? 3 : 0
            }
          };
        })
      }]
    };
  }

  // ---- 渠道质量单面板（横条，单色，直接标签；行序固定与另一面板一致；X 轴数值标注隐藏） ----
  function qualityPanelOption(rows, valueKey, labelSuffix, flagSet) {
    return {
      tooltip: Object.assign(Rx.charts.tooltip(), { trigger: 'item' }),
      grid: { left: 8, right: 64, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: 'value', show: false },
      yAxis: Object.assign(Rx.charts.axis(true), {
        type: 'category',
        data: rows.map(function (r) { return r.channel; }),
        axisLabel: {
          formatter: function (name) {
            return flagSet[name] ? '{f|🟠 ' + name + '}' : name;
          },
          rich: { f: { color: V('--status-warning') } }
        }
      }),
      series: [Object.assign(Rx.charts.barStyle(true), {
        color: V('--series-1'),
        barMaxWidth: 18,
        data: rows.map(function (r) { return r[valueKey]; }),
        label: {
          show: true, position: 'right', color: V('--text-hi'), fontSize: 11,
          formatter: function (p) { return p.value.toLocaleString() + (labelSuffix || ''); }
        }
      })]
    };
  }

  // ---- 转化率趋势：单线 + 类目基准 hairline + 骤降区间标红（依据预警引擎判定） ----
  function convTrendOption(M) {
    var rows = M.dailyConv.slice();
    var dropAlert = Rx.rules.detectAlerts(M).find(function (a) { return a.id === 'conv-drop'; });
    var last7Start = rows.length >= 7 ? rows[rows.length - 7].date : null;
    return {
      tooltip: Rx.charts.tooltip(),
      grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(true), {
        type: 'category', boundaryGap: false,
        data: rows.map(function (r) { return r.date.slice(5); })
      }),
      yAxis: Object.assign(Rx.charts.axis(false), {
        type: 'value', scale: true,
        axisLabel: { formatter: function (v) { return v.toFixed(1) + '%'; } }
      }),
      series: [Object.assign(Rx.charts.lineStyle(true), {
        name: '转化率',
        color: V('--series-1'),
        symbol: 'none',
        data: rows.map(function (r) { return Math.round(r.conv * 1000) / 10; }),
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: V('--text-low'), width: 1 },
          label: {
            position: 'insideStartTop', distance: 8,
            formatter: '基准 ' + (M.bench.conversion * 100).toFixed(1) + '%',
            color: V('--text-hi'), fontSize: 11,
            backgroundColor: V('--tooltip-bg'), borderColor: V('--tooltip-border'), borderWidth: 1,
            borderRadius: 4, padding: [2, 6]
          },
          data: [{ yAxis: Math.round(M.bench.conversion * 1000) / 10 }]
        },
        markArea: dropAlert && last7Start ? {
          silent: true,
          itemStyle: { color: V('--status-critical'), opacity: 0.12 },
          label: {
            show: true, position: 'insideTop', distance: 4,
            formatter: dropAlert.current,
            color: V('--status-critical'), fontSize: 11
          },
          data: [[{ xAxis: last7Start.slice(5) }, { xAxis: rows[rows.length - 1].date.slice(5) }]]
        } : undefined
      })]
    };
  }

  Rx.views.funnel = {
    template: `
      <div class="funnel-view">
        <div class="funnel-grid">
          <section class="card card-accent">
            <div class="card-hd"><h3 class="card-title">全链路转化漏斗</h3><span class="card-sub">🚨 = 流失最严重环节</span></div>
            <rx-chart :option="funnel" height="420px"></rx-chart>
          </section>
          <section class="card diag-card">
            <div class="card-hd"><h3 class="card-title">卡点诊断</h3></div>
            <div v-if="diag" class="diag">
              <h4 class="diag-title">「{{ diag.from }} → {{ diag.to }}」流失症 <span class="status-tag st-critical">🚨 流失 {{ diag.loss }}</span></h4>
              <p class="diag-note">原因候选（数据佐证优先）：</p>
              <ol class="diag-list">
                <li v-for="(c, i) in causes" :key="i">
                  {{ c.text }}<span v-if="c.priority" class="tag">数据佐证</span>
                </li>
              </ol>
              <button class="btn-primary" @click="goRx">去开处方 →</button>
            </div>
            <p v-else class="alert-empty">漏斗各环节健康，无显著卡点</p>
          </section>
          <section class="card">
            <div class="card-hd"><h3 class="card-title">渠道访客量</h3><span class="card-sub">🟠 = 流量大转化差的错配渠道</span></div>
            <rx-chart :option="visPanel" height="260px"></rx-chart>
          </section>
          <section class="card">
            <div class="card-hd"><h3 class="card-title">渠道转化率</h3><span class="card-sub">与左图同序</span></div>
            <rx-chart :option="convPanel" height="260px"></rx-chart>
          </section>
          <section class="card trend-card">
            <div class="card-hd"><h3 class="card-title">转化率趋势</h3><span class="card-sub">近 14 天 · 骤降区间标红</span></div>
            <rx-chart :option="trend" height="260px"></rx-chart>
          </section>
        </div>
      </div>`,
    data: function () { return { store: Rx.store, storeActions: Rx.storeActions }; },
    computed: {
      cur: function () { return Rx.metricsCurrent.value; },
      funnel: function () { return funnelOption(this.cur); },
      diag: function () {
        var stages = this.cur.funnel;
        var worstIdx = -1, worstLoss = -1;
        for (var i = 1; i < stages.length; i++) {
          if (stages[i].lossPct > worstLoss) { worstLoss = stages[i].lossPct; worstIdx = i; }
        }
        if (worstIdx < 1) return null;
        return {
          from: stages[worstIdx - 1].label,
          to: stages[worstIdx].label,
          loss: fmtPct(stages[worstIdx].lossPct),
          stageKey: ['visit-detail', 'detail-cart', 'cart-order', 'order-pay'][worstIdx - 1]
        };
      },
      causes: function () {
        return this.diag ? Rx.rules.detectStageCauses(this.cur, this.diag.stageKey) : [];
      },
      qualityRows: function () {
        var rows = this.cur.attribution.map(function (a) {
          return { channel: a.channel, visitors: a.visitors, conv: a.conv };
        });
        // 错配 = 同时进入「流量量前 2」与「转化率后 2」的渠道
        var byV = rows.slice().sort(function (a, b) { return b.visitors - a.visitors; });
        var byC = rows.slice().sort(function (a, b) { return a.conv - b.conv; });
        var flagSet = {};
        byV.slice(0, 2).forEach(function (r) {
          if (byC.slice(0, 2).some(function (x) { return x.channel === r.channel; })) flagSet[r.channel] = true;
        });
        return { rows: rows, flagSet: flagSet };
      },
      visPanel: function () {
        return qualityPanelOption(this.qualityRows.rows, 'visitors', '', this.qualityRows.flagSet);
      },
      convPanel: function () {
        return qualityPanelOption(this.qualityRows.rows, 'conv', '%', this.qualityRows.flagSet);
      },
      trend: function () { return convTrendOption(this.cur); }
    },
    methods: {
      goRx: function () { Rx.storeActions.setView('rx'); }
    }
  };

  // 图表构造器导出：报告页复用
  Rx.funnelCharts = { funnel: funnelOption, convTrend: convTrendOption };
})();
