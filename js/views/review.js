// js/views/review.js — 复盘中心视图（design.md §4.2）
// 战报速览条（固定大促 vs 日常，不受全局时间筛选影响）+ 二级 Tab：渠道归因 / 商品爆发力 / 利润穿透
// 颜色一律经 Rx.charts.cssVar；指标公式一律走 metrics 纯函数
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};
  var V = Rx.charts.cssVar;

  function fmtMoney(n) { return '¥' + Math.round(n).toLocaleString(); }
  function fmtPct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function rounded(x) { return Math.round(x * 100) / 100; }

  // ---- Tab A 渠道归因：花费-ROI 散点（单色 + 渠道名直接标签 + 象限弱化底带 + 双参考线） ----
  function attrScatterOption(att) {
    var pts = att.filter(function (a) { return a.roi !== null; });
    var maxSpend = Math.max.apply(null, pts.map(function (p) { return p.spend; }));
    var xMax = maxSpend * 1.12;
    var maxRoi = Math.max.apply(null, pts.map(function (p) { return p.roi; }));
    var yMax = Math.max(3.2, maxRoi * 1.15);
    var spends = pts.map(function (p) { return p.spend; }).sort(function (a, b) { return a - b; });
    var med = spends[Math.floor(spends.length / 2)];
    return {
      tooltip: Object.assign(Rx.charts.tooltip(), { trigger: 'item' }),
      grid: { left: 8, right: 24, top: 26, bottom: 8, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(false), { type: 'value', name: '花费', max: xMax }),
      yAxis: Object.assign(Rx.charts.axis(false), { type: 'value', name: 'ROI', min: 0, max: yMax }),
      series: [{
        type: 'scatter',
        symbolSize: 12,
        itemStyle: { color: V('--accent'), borderColor: V('--bg-card'), borderWidth: 2 },
        emphasis: { scale: 1.6 },
        data: pts.map(function (p) {
          return { name: p.channel, value: [rounded(p.spend), rounded(p.roi)] };
        }),
        label: {
          show: true, position: 'right', distance: 6,
          formatter: function (p) {
            return p.value[1] < 1 ? '{n|' + p.name + '} {w|⚠}' : '{n|' + p.name + '}';
          },
          rich: {
            n: { color: V('--text-hi'), fontSize: 12 },
            w: { color: V('--status-critical'), fontSize: 12 }
          }
        },
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: V('--text-low'), width: 1 },
          label: { show: false },
          data: [{ yAxis: 1 }, { xAxis: med }]
        },
        markArea: {
          silent: true,
          itemStyle: { color: V('--border') },
          label: { color: V('--text-low'), fontSize: 11, position: 'insideTopLeft' },
          data: [
            [{ name: '潜力渠道', xAxis: 0, yAxis: 1 }, { xAxis: med, yAxis: yMax }],
            [{ name: '明星渠道', xAxis: med, yAxis: 1 }, { xAxis: xMax, yAxis: yMax }],
            [{ name: '鸡肋渠道', xAxis: 0, yAxis: 0 }, { xAxis: med, yAxis: 1 }],
            [{ name: '赔钱渠道', xAxis: med, yAxis: 0 }, { xAxis: xMax, yAxis: 1 }]
          ]
        }
      }]
    };
  }

  // ---- Tab B 商品爆发力：四象限气泡（发散色=毛利率、大小=销量、极端点标签） ----
  function productBubbleOption(skus) {
    var maxSales = Math.max.apply(null, skus.map(function (s) { return s.sales; }));
    var withGrowth = skus.filter(function (s) { return s.growth !== null; });
    var growthMax = Math.max.apply(null, withGrowth.map(function (s) { return s.growth; }));
    var topProfitSku = skus.slice().filter(function (s) { return s.margin > 0; })
      .sort(function (a, b) { return b.margin - a.margin; })[0] || null;
    var lossNames = {};
    skus.forEach(function (s) { if (s.margin < 0) lossNames[s.sku] = true; });
    return {
      tooltip: Object.assign(Rx.charts.tooltip(), {
        trigger: 'item',
        formatter: function (p) {
          var s = skus.find(function (x) { return x.name === p.name; });
          if (!s) return p.name;
          return p.name + '<br>销量 ' + s.sales + '｜毛利率 ' + fmtPct(s.margin) + '｜增速 ' + (s.growth === null ? '—' : fmtPct(s.growth, 0));
        }
      }),
      grid: { left: 8, right: 24, top: 16, bottom: 8, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(false), { type: 'value', name: '大促销量增速', min: 0, max: growthMax * 1.15 }),
      yAxis: Object.assign(Rx.charts.axis(false), { type: 'value', name: '毛利率', axisLabel: { formatter: function (v) { return Math.round(v * 100) + '%'; } } }),
      series: [{
        type: 'scatter',
        symbolSize: function (val) { return 6 + Math.round(val[2] / maxSales * 36); },
        itemStyle: { borderColor: V('--bg-card'), borderWidth: 2 },
        emphasis: { scale: 1.4 },
        data: skus.map(function (s) {
          var color = s.margin < 0 ? V('--diverge-red') : (s.margin < 0.05 ? V('--diverge-mid') : V('--diverge-blue'));
          return {
            name: s.name,
            value: [s.growth === null ? 0 : rounded(s.growth), rounded(s.margin), s.sales],
            itemStyle: { color: color }
          };
        }),
        label: {
          show: true, position: 'right', distance: 6, fontSize: 11,
          color: V('--text-mid'),
          formatter: function (p) {
            var name = p.name.split(' ')[0];
            if (lossNames[name] || (topProfitSku && topProfitSku.name === p.name)) {
              return p.name;
            }
            return '';
          }
        },
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: V('--text-low'), width: 1 },
          label: { color: V('--text-low'), fontSize: 11 },
          data: [{ yAxis: 0, name: '毛利率 0%' }]
        }
      }]
    };
  }

  // ---- Tab C 利润穿透：瀑布图（GMV 强调 / 扣除项弱化灰 / 真实利润按正负着色）+ 指数 meter ----
  function waterfallOption(w) {
    var items = [
      { name: 'GMV', value: w.gmvm, kind: 'head' },
      { name: '折扣', value: -w.discount },
      { name: '券', value: -w.coupon },
      { name: '退款', value: -w.refund },
      { name: '渠道费', value: -w.spend },
      { name: '成本', value: -w.cost },
      { name: '真实利润', value: w.profit, kind: 'tail' }
    ];
    var maxDed = items.slice(1, 6).slice().sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); })[0];
    var cum = 0;
    var base = [], main = [];
    items.forEach(function (it) {
      var v = it.value;
      // 官方瀑布模式：透明底座存累计起点（负数段从下降后的位置起），主系列存纯增量
      // 收尾柱（真实利润）为最终结果柱：从 0 基线起，不从上一段顶端叠
      base.push(it.kind === 'tail' ? 0 : cum + (v < 0 ? v : 0));
      var color = it.kind === 'head' ? V('--accent')
        : it.kind === 'tail' ? (v >= 0 ? V('--accent') : V('--status-critical'))
        : V('--text-low');
      var showLabel = it.kind === 'head' || it.kind === 'tail' || it === maxDed;
      main.push({
        name: it.name, value: v,
        itemStyle: { color: color, borderRadius: [4, 4, 0, 0] },
        label: showLabel ? {
          show: true, position: 'top',
          color: V('--text-hi'), fontSize: 12,
          formatter: function (p) { return it.name + ' ' + fmtMoney(Math.abs(it.value)); }
        } : { show: false }
      });
      cum += v;
    });
    return {
      tooltip: Object.assign(Rx.charts.tooltip(), { trigger: 'item' }),
      grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      xAxis: Object.assign(Rx.charts.axis(true), { type: 'category', data: items.map(function (it) { return it.name; }) }),
      yAxis: Object.assign(Rx.charts.axis(false), { type: 'value', axisLabel: { formatter: function (v) { return Math.round(v / 10000) + '万'; } } }),
      series: [
        { type: 'bar', stack: 'wf', itemStyle: { color: 'transparent' }, data: base, tooltip: { show: false }, silent: true },
        { type: 'bar', stack: 'wf', barMaxWidth: 40, data: main }
      ]
    };
  }

  Rx.views.review = {
    template: `
      <div class="review">
        <div v-if="store.dataMode === 'mydata' && !store.promoPeriod" class="review-hint">
          <span class="status-tag st-warning">⚠️ 未设置大促期：战报速览当前按「最近 30 天 vs 前 30 天」对比，可在「导入数据」面板设置</span>
        </div>
        <div class="report-strip">
          <div class="strip-item" v-for="s in strip" :key="s.label">
            <div class="strip-label">{{ s.label }}</div>
            <div class="strip-pair">
              <div><span class="strip-tag tag">大促期</span><span class="strip-value">{{ s.promo }}</span></div>
              <div><span class="strip-tag tag">日常(日均×{{ s.dailyDays }})</span><span class="strip-value">{{ s.daily }}</span></div>
            </div>
            <span class="strip-badge" :class="s.badgeCls">{{ s.badge }}</span>
          </div>
        </div>

        <div class="review-head">
          <div class="segmented">
            <button class="seg-item" :class="{active: store.reviewTab === 'attribution'}" @click="storeActions.setReviewTab('attribution')">渠道归因 ⭐</button>
            <button class="seg-item" :class="{active: store.reviewTab === 'products'}" @click="storeActions.setReviewTab('products')">商品爆发力 ⭐</button>
            <button class="seg-item" :class="{active: store.reviewTab === 'waterfall'}" @click="storeActions.setReviewTab('waterfall')">利润穿透 ⭐</button>
          </div>
        </div>

        <div v-if="store.reviewTab === 'attribution'" class="attr-grid">
          <section class="card card-accent">
            <div class="card-hd"><h3 class="card-title">花费 - ROI 四象限</h3><span class="card-sub">点大小=成交额，⚠=ROI&lt;1</span></div>
            <rx-chart ref="scatterRef" :option="attrScatter" height="360px"></rx-chart>
          </section>
          <section class="card">
            <div class="card-hd"><h3 class="card-title">渠道归因表</h3><span class="card-sub">行 hover 联动散点</span></div>
            <table class="tbl">
              <thead><tr><th>渠道</th><th>花费</th><th>点击</th><th class="num">成交额</th><th class="num">ROI</th><th class="num">利润率</th></tr></thead>
              <tbody>
                <tr v-for="r in attrRows" :key="r.channel" @mouseenter="onAttrHover(r)" @mouseleave="onAttrLeave">
                  <td>{{ r.channel }}<span v-if="r.roi !== null && r.roi < 1" class="status-tag st-critical"> ⚠</span></td>
                  <td class="num">{{ r.spendText }}</td>
                  <td class="num">{{ r.clicks.toLocaleString() }}</td>
                  <td class="num">{{ r.gmvmText }}</td>
                  <td class="num">{{ r.roiText }}</td>
                  <td class="num">{{ r.profitRateText }}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>

        <div v-else-if="store.reviewTab === 'products'" class="product-grid">
          <section class="card card-accent">
            <div class="card-hd">
              <h3 class="card-title">商品四象限</h3>
              <span class="card-sub">气泡大小=销量</span>
              <span class="spacer"></span>
              <span class="legend-dots">
                <span class="ld-item"><span class="ld-dot" :style="{background: V('--diverge-blue')}"></span>正毛利</span>
                <span class="ld-item"><span class="ld-dot" :style="{background: V('--diverge-mid')}"></span>近零</span>
                <span class="ld-item"><span class="ld-dot" :style="{background: V('--diverge-red')}"></span>负毛利</span>
              </span>
            </div>
            <rx-chart :option="productBubble" height="380px"></rx-chart>
          </section>
          <section class="card">
            <div class="card-hd">
              <h3 class="card-title">商品排行</h3>
              <span class="spacer"></span>
              <div class="segmented">
                <button class="seg-item" :class="{active: rankMode === 'sales'}" @click="rankMode = 'sales'">销量TOP</button>
                <button class="seg-item" :class="{active: rankMode === 'profit'}" @click="rankMode = 'profit'">利润贡献TOP</button>
                <button class="seg-item" :class="{active: rankMode === 'loss'}" @click="rankMode = 'loss'">赔本TOP</button>
              </div>
            </div>
            <table class="tbl">
              <thead><tr><th>商品</th><th class="num">销量</th><th class="num">毛利率</th><th class="num">大促增速</th><th class="num">利润贡献</th></tr></thead>
              <tbody>
                <tr v-for="r in rankRows" :key="r.sku">
                  <td>{{ r.name }}</td>
                  <td class="num">{{ r.sales.toLocaleString() }}</td>
                  <td class="num"><span class="status-tag" :class="'st-' + (r.margin < 0 ? 'critical' : 'good')">{{ r.marginText }}</span></td>
                  <td class="num">{{ r.growthText }}</td>
                  <td class="num">{{ r.profitText }}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>

        <div v-else class="waterfall-grid">
          <section class="card card-accent">
            <div class="card-hd"><h3 class="card-title">利润瀑布</h3><span class="card-sub">GMV 逐级扣除 → 真实利润</span></div>
            <rx-chart :option="waterfall" height="360px"></rx-chart>
          </section>
          <section class="card">
            <div class="card-hd"><h3 class="card-title">虚假繁荣指数</h3></div>
            <div class="meter">
              <div class="meter-track"><div class="meter-fill" :style="{width: meterWidth, background: meterColor}"></div></div>
              <div class="meter-row">
                <span class="meter-value text-grad">{{ prosperity.index.toFixed(2) }}</span>
                <span class="status-tag" :class="'st-' + meterStatus">{{ meterIcon }} {{ prosperity.comment }}</span>
              </div>
              <p class="meter-note">真实利润 ÷ GMV，越低越「虚胖」</p>
            </div>
            <p class="waterfall-note">利润穿透跟随全局时间筛选；切换「大促期」查看大促口径（演示数据约 0.11，利润偏薄）。</p>
          </section>
        </div>
      </div>`,
    data: function () {
      return { store: Rx.store, storeActions: Rx.storeActions, V: V, rankMode: 'sales' };
    },
    computed: {
      cur: function () { return Rx.metricsCurrent.value; },
      attrScatter: function () { return attrScatterOption(this.cur.attribution); },
      attrRows: function () {
        return this.cur.attribution.map(function (a) {
          return {
            channel: a.channel,
            spendText: a.spend > 0 ? fmtMoney(a.spend) : '—',
            clicks: a.clicks,
            gmvmText: fmtMoney(a.gmvm),
            roiText: a.roi === null ? '—' : a.roi.toFixed(2),
            profitRateText: fmtPct(a.profitRate)
          };
        });
      },
      productBubble: function () { return productBubbleOption(this.cur.skus); },
      rankRows: function () {
        var skus = this.cur.skus.slice();
        var self = this;
        function row(s) {
          var profit = s.gmvm * s.margin;
          return {
            sku: s.sku,
            name: s.name,
            sales: s.sales,
            margin: s.margin,
            marginText: fmtPct(s.margin),
            growthText: s.growth === null ? '—' : fmtPct(s.growth, 0),
            profitText: fmtMoney(profit)
          };
        }
        if (this.rankMode === 'sales') skus.sort(function (a, b) { return b.sales - a.sales; });
        else if (this.rankMode === 'profit') skus.sort(function (a, b) { return b.gmvm * b.margin - a.gmvm * a.margin; });
        else skus.sort(function (a, b) { return (b.margin < 0 ? 1 : 0) - (a.margin < 0 ? 1 : 0) || b.sales - a.sales; });
        return skus.map(row);
      },
      waterfall: function () { return waterfallOption(this.cur.waterfall); },
      prosperity: function () { return this.cur.prosperity; },
      meterStatus: function () {
        var i = this.prosperity.index;
        return i > 0.3 ? 'good' : i >= 0.1 ? 'warning' : i >= 0 ? 'serious' : 'critical';
      },
      meterColor: function () { return V('--status-' + this.meterStatus); },
      meterWidth: function () {
        var i = Math.abs(this.prosperity.index);
        return Math.max(2, Math.min(100, Math.round(i / 0.5 * 100))) + '%';
      },
      meterIcon: function () {
        return { good: '✅', warning: '⚠️', serious: '🟠', critical: '🚨' }[this.meterStatus];
      },
      strip: function () {
        var o = this.cur.promoOverview;
        function dailyScaled(v) { return v * 20 / Math.max(o.dailyDays, 1); }
        function badge(p, d) { return d > 0 ? (p / d - 1) : 0; }
        function item(label, promo, daily, diff, good) {
          var cls = Math.abs(diff) < 0.01 ? 'flat' : (diff >= 0 ? (good ? 'up-good' : 'up-bad') : (good ? 'down-bad' : 'down-good'));
          var text = diff === 0 ? '—' : (diff >= 0 ? '↑ ' : '↓ ') + fmtPct(Math.abs(diff));
          return { label: label, promo: promo, daily: daily, dailyDays: Math.min(o.dailyDays, 20), badge: text, badgeCls: cls };
        }
        return [
          item('GMV', fmtMoney(o.promoGmvm), fmtMoney(dailyScaled(o.dailyGmvm)), badge(o.promoGmvm, dailyScaled(o.dailyGmvm)), true),
          item('订单量', o.promoOrders.toLocaleString(), Math.round(dailyScaled(o.dailyOrders)).toLocaleString(), badge(o.promoOrders, dailyScaled(o.dailyOrders)), true),
          item('综合ROI', o.promoRoi === null ? '—' : o.promoRoi.toFixed(2), o.dailyRoi === null ? '—' : o.dailyRoi.toFixed(2), o.dailyRoi ? badge(o.promoRoi, o.dailyRoi) : 0, true),
          item('真实利润', fmtMoney(o.promoProfit), fmtMoney(dailyScaled(o.dailyProfit)), badge(o.promoProfit, dailyScaled(o.dailyProfit)), true)
        ];
      }
    },
    methods: {
      onAttrHover: function (row) {
        var chart = this.$refs.scatterRef && this.$refs.scatterRef.chart;
        if (!chart) return;
        chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
        chart.dispatchAction({ type: 'highlight', seriesIndex: 0, name: row.channel });
      },
      onAttrLeave: function () {
        var chart = this.$refs.scatterRef && this.$refs.scatterRef.chart;
        if (chart) chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
      }
    }
  };

  // 图表构造器导出：报告页复用（浅色主题下 V() 自动解析为浅色 tokens）
  Rx.reviewCharts = { attrScatter: attrScatterOption, productBubble: productBubbleOption, waterfall: waterfallOption };
})();
