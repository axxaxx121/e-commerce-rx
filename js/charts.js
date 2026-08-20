// charts.js — 图表封装层（ECharts；仅浏览器运行，check.mjs 不 require 本文件）
// 铁律：本文件不含任何裸色值——一切颜色经 cssVar() 读 tokens.css（design.md §3.1 唯一颜色来源，白名单扫描兜底）
// 标记规格遵循 design.md §3.4 与 §8 合规表：柱 ≤24px 数据端 4px 圆角 / 线 2px / 点 ≥8px 面色描环 / 面积 10% / hairline 网格 / ≥2 系列必有图例
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};

  // 注意：tokens 定义在 body[data-theme] 上（CSS 变量只向下继承），必须从 body 读取；
  // 从 document.documentElement 读取会返回空串 → ECharts 回退默认黑字/白底（已踩坑）
  function cssVar(name) {
    return getComputedStyle(document.body).getPropertyValue(name).trim();
  }
  function seriesColor(i) { return cssVar('--series-' + (i + 1)); }
  function ordinalColor(i) { return cssVar('--ordinal-' + (i + 1)); }

  var THEME = 'rx-dark';
  function registerTheme() {
    var colors = [];
    for (var i = 0; i < 8; i++) colors.push(seriesColor(i));
    echarts.registerTheme(THEME, {
      backgroundColor: 'transparent',
      color: colors,
      textStyle: { color: cssVar('--text-mid'), fontSize: 12, fontFamily: cssVar('--font-stack') }
    });
  }

  // 通用 tooltip（§3.4：深底、1px 描边、12px 圆角、12px 字）
  function tooltip() {
    return {
      trigger: 'axis',
      backgroundColor: cssVar('--tooltip-bg'),
      borderColor: cssVar('--tooltip-border'),
      borderWidth: 1,
      borderRadius: 12,
      padding: [8, 12],
      textStyle: { color: cssVar('--text-hi'), fontSize: 12 }
    };
  }

  // 通用轴（hairline 1px 实线；类目轴不画纵向网格）
  function axis(isCategory) {
    return {
      axisLine: { lineStyle: { color: cssVar('--text-low'), width: 1 } },
      axisTick: { show: false },
      axisLabel: { color: cssVar('--text-low'), fontSize: 11 },
      splitLine: { show: !isCategory, lineStyle: { color: cssVar('--grid'), width: 1 } },
      splitArea: { show: false }
    };
  }

  // 线系列：2px 圆头 + ≥8px 圆点 + 2px 面色描环；可选 10% 面积 wash
  function lineStyle(withArea) {
    var s = {
      type: 'line',
      smooth: false,
      symbol: 'circle',
      symbolSize: 8,
      showSymbol: false,
      lineStyle: { width: 2 },
      itemStyle: { borderColor: cssVar('--bg-card'), borderWidth: 2 },
      emphasis: { focus: 'series' }
    };
    if (withArea) s.areaStyle = { opacity: 0.1 };
    return s;
  }

  // 柱系列：≤24px 粗、数据端 4px 圆角、基线端直角（horizontal=true 时数据端在右）
  function barStyle(horizontal) {
    return {
      type: 'bar',
      barMaxWidth: 24,
      barGap: '20%',
      itemStyle: { borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] }
    };
  }

  // 图例（≥2 系列时由调用方加入；单系列不得加图例框）
  function legend() {
    return {
      top: 0, right: 0,
      icon: 'circle', itemWidth: 8, itemHeight: 8,
      textStyle: { color: cssVar('--text-mid'), fontSize: 12 }
    };
  }

  // 通用图表组件：option 变化 → setOption(notMerge)；卸载销毁实例（防泄漏）
  function createChartComponent(name) {
    return {
      name: name || 'rx-chart',
      template: '<div class="rx-chart" :style="{height:height}"></div>',
      props: {
        option: { type: Object, required: true },
        height: { type: String, default: '320px' }
      },
      data: function () { return { chart: null }; },
      mounted: function () {
        if (typeof echarts === 'undefined') return;
        registerTheme();
        this.chart = echarts.init(this.$el, THEME);
        this.chart.setOption(this.option, { notMerge: true });
        window.addEventListener('resize', this.onResize);
      },
      watch: {
        option: {
          deep: true,
          handler: function (v) {
            if (this.chart && v) this.chart.setOption(v, { notMerge: true });
          }
        }
      },
      methods: {
        onResize: function () { if (this.chart) this.chart.resize(); }
      },
      beforeUnmount: function () {
        window.removeEventListener('resize', this.onResize);
        if (this.chart) { this.chart.dispose(); this.chart = null; }
      }
    };
  }

  Rx.charts = {
    cssVar: cssVar,
    seriesColor: seriesColor,
    ordinalColor: ordinalColor,
    THEME: THEME,
    registerTheme: registerTheme,
    tooltip: tooltip,
    axis: axis,
    lineStyle: lineStyle,
    barStyle: barStyle,
    legend: legend,
    createChartComponent: createChartComponent
  };
})();
