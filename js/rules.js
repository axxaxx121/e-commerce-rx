// rules.js — 规则引擎（UMD 纯函数）
// Step 7：预警规则（design.md §6.3，六条 + 跳转映射）；Step 8 追加处方（§6.4）；Step 10 追加诊断官话术（§6.5）
// 铁律：只接收 metrics 输出与数据参数，不得读取全局状态（architecture.md §1）
(function (global, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { global.Rx = global.Rx || {}; global.Rx.rules = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LEVEL_ORDER = { critical: 0, warning: 1 };

  // ---- 1. 渠道 ROI 过低：渠道 ROI < 1 连续 7 天（channelDaily 序列按日期扫描连续段） ----
  function channelRoiAlerts(M) {
    var out = [];
    var byChannel = {};
    M.channelDaily.forEach(function (d) {
      (byChannel[d.channel] = byChannel[d.channel] || []).push(d);
    });
    Object.keys(byChannel).forEach(function (ch) {
      var days = byChannel[ch].slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var streak = 0, last = null;
      days.forEach(function (d) {
        if (d.roi !== null && d.roi < 1) { streak++; last = d.date; }
        else streak = 0;
      });
      if (streak >= 7) {
        var att = M.attribution.find(function (a) { return a.channel === ch; }) || { roi: null };
        out.push({
          id: 'channel-roi-low', title: '渠道 ROI 过低', level: 'critical',
          channel: ch,
          current: att.roi !== null ? (ch + ' ROI ' + att.roi.toFixed(2)) : ch,
          threshold: 'ROI ≥ 1.0（连续 7 天）',
          triggerDate: last,
          targetView: 'review', targetTab: 'attribution'
        });
      }
    });
    return out;
  }

  // ---- 2. 赔本爆款：销量前 20% 且毛利率 < 0（销量 = 当前区间订单数，skus 已按销量降序） ----
  function lossBusterAlerts(M) {
    var topN = Math.max(1, Math.round(M.skus.length * 0.2));
    var losers = M.skus.slice(0, topN).filter(function (s) { return s.margin < 0; });
    if (!losers.length) return [];
    return [{
      id: 'loss-buster', title: '赔本爆款', level: 'critical',
      current: losers.map(function (s) {
        return s.name + ' 毛利率 ' + (s.margin * 100).toFixed(1) + '%';
      }).join('；'),
      threshold: '销量前 20% 商品毛利率 ≥ 0',
      triggerDate: null,
      targetView: 'review', targetTab: 'products'
    }];
  }

  // ---- 3. 转化率骤降：近 7 天支付转化率较前 7 天环比下降 > 10% ----
  function convDropAlerts(M) {
    var arr = M.dailyConv.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (arr.length < 14) return [];
    function avg(xs) { var s = 0; xs.forEach(function (x) { s += x.conv; }); return s / xs.length; }
    var last7 = avg(arr.slice(-7)), prev7 = avg(arr.slice(-14, -7));
    var drop = prev7 > 0 ? (last7 - prev7) / prev7 : 0;
    if (drop <= -0.10) {
      return [{
        id: 'conv-drop', title: '转化率骤降', level: 'warning',
        current: '近7天转化率周环比 ' + (drop * 100).toFixed(1) + '%',
        threshold: '周环比下降 ≤ 10%',
        triggerDate: arr[arr.length - 1].date,
        targetView: 'funnel', targetTab: null
      }];
    }
    return [];
  }

  // ---- 4. 加购流失过高：加购→下单流失率 > 40% ----
  function cartLossAlerts(M) {
    var cart = M.funnel.find(function (x) { return x.label === '加购'; });
    var order = M.funnel.find(function (x) { return x.label === '下单'; });
    if (!cart || !order) return [];
    var loss = cart.count > 0 ? (cart.count - order.count) / cart.count : 0;
    if (loss > 0.40) {
      return [{
        id: 'cart-loss', title: '加购流失过高', level: 'warning',
        current: '加购→下单流失 ' + (loss * 100).toFixed(1) + '%',
        threshold: '流失率 ≤ 40%',
        triggerDate: null,
        targetView: 'funnel', targetTab: null
      }];
    }
    return [];
  }

  // ---- 5. 退款率过高：退款率 > 类目阈值（§5.3） ----
  function refundAlerts(M) {
    if (M.kpi.refundRate > M.bench.refundRate) {
      return [{
        id: 'refund-high', title: '退款率过高', level: 'warning',
        current: '退款率 ' + (M.kpi.refundRate * 100).toFixed(1) + '%',
        threshold: '类目阈值 ' + (M.bench.refundRate * 100).toFixed(0) + '%（' + M.category + '）',
        triggerDate: null,
        targetView: 'review', targetTab: 'waterfall'
      }];
    }
    return [];
  }

  // ---- 6. 库存周转过慢：周转天数 > 60 天 ----
  function stockAlerts(M) {
    if (M.turnover !== null && M.turnover > 60) {
      return [{
        id: 'stock-slow', title: '库存周转过慢', level: 'warning',
        current: '库存周转 ' + Math.round(M.turnover) + ' 天',
        threshold: '周转 ≤ 60 天',
        triggerDate: null,
        targetView: 'cockpit', targetTab: null
      }];
    }
    return [];
  }

  // ---- 汇总：严重度排序（critical 在前，同级按触发日期倒序） ----
  function detectAlerts(M) {
    var alerts = []
      .concat(channelRoiAlerts(M))
      .concat(lossBusterAlerts(M))
      .concat(convDropAlerts(M))
      .concat(cartLossAlerts(M))
      .concat(refundAlerts(M))
      .concat(stockAlerts(M));
    alerts.sort(function (a, b) {
      if (LEVEL_ORDER[a.level] !== LEVEL_ORDER[b.level]) return LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level];
      return (b.triggerDate || '') < (a.triggerDate || '') ? -1 : 1;
    });
    return alerts;
  }

  return { detectAlerts: detectAlerts };
});
