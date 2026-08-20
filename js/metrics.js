// metrics.js — 指标计算层（UMD 纯函数，design.md §6.1 口径 / §6.2 健康分 / §5.3 类目阈值表）
// 铁律：只接收 rawData 与区间参数，不得读取全局状态（architecture.md §1）
(function (global, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { global.Rx = global.Rx || {}; global.Rx.metrics = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- 类目阈值表（design.md §5.3：退款率阈值/转化率基准/详情→加购基准/综合ROI基准） ----
  var BENCHMARKS = {
    '女装': { refundRate: 0.25, conversion: 0.025, detailToCart: 0.50, roi: 8.0 },
    '3C数码': { refundRate: 0.15, conversion: 0.035, detailToCart: 0.55, roi: 6.0 },
    '美妆': { refundRate: 0.20, conversion: 0.030, detailToCart: 0.52, roi: 7.0 },
    '食品': { refundRate: 0.05, conversion: 0.040, detailToCart: 0.60, roi: 12.0 },
    '默认': { refundRate: 0.20, conversion: 0.030, detailToCart: 0.52, roi: 8.0 }
  };
  // 子类目 → 大类归一（演示数据子类目归入女装；导入数据按大类名直接匹配）
  var CATEGORY_ALIAS = {
    '连衣裙': '女装', 'T恤': '女装', '半身裙': '女装', '衬衫': '女装', '针织衫': '女装',
    '风衣': '女装', '牛仔裤': '女装', '卫衣': '女装', '西装外套': '女装', '阔腿裤': '女装'
  };

  var PAID_OK = { '已支付': true, '已退款': true };

  // ---- 工具 ----
  function inRanges(date, ranges) {
    for (var i = 0; i < ranges.length; i++) {
      if (date >= ranges[i][0] && date <= ranges[i][1]) return true;
    }
    return false;
  }
  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / 86400000) + 1; }
  function countDays(ranges) {
    var n = 0;
    ranges.forEach(function (r) { n += daysBetween(r[0], r[1]); });
    return n;
  }
  function round2(x) { return Math.round(x * 100) / 100; }
  // 分段线性映射（pts 为 [x,y] 升序数组，两侧钳位）
  function pline(x, pts) {
    if (x <= pts[0][0]) return pts[0][1];
    for (var i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) {
        var a = pts[i - 1], b = pts[i];
        return a[1] + (x - a[0]) / (b[0] - a[0]) * (b[1] - a[1]);
      }
    }
    return pts[pts.length - 1][1];
  }

  function detectCategory(products) {
    var count = {};
    products.forEach(function (p) {
      var c = CATEGORY_ALIAS[p.category] || p.category || '默认';
      count[c] = (count[c] || 0) + 1;
    });
    var best = '默认', bestN = -1;
    for (var k in count) { if (count[k] > bestN) { best = k; bestN = count[k]; } }
    return best;
  }

  // ================= 主入口 =================
  // compute(rawData, {ranges, promo, category})
  //   ranges: [[起,止],...] 时间区间（含端点）；promo: {start,end} 大促期（战报速览与 SKU 增速用，默认取 span）
  function compute(rawData, opts) {
    opts = opts || {};
    var ranges = opts.ranges || [[rawData.span.start, rawData.span.end]];
    var promo = opts.promo || { start: rawData.span.promoStart, end: rawData.span.promoEnd };
    var category = opts.category || detectCategory(rawData.products);
    var bench = BENCHMARKS[category] || BENCHMARKS['默认'];

    var orders = rawData.orders, traffic = rawData.traffic, products = rawData.products;
    var span = rawData.span;

    // ---- 过滤 ----
    var ordersIn = orders.filter(function (o) { return inRanges(o.date, ranges); });
    var trafficIn = traffic.filter(function (t) { return inRanges(t.date, ranges); });
    var paidOrders = ordersIn.filter(function (o) { return PAID_OK[o.status]; });

    var costMap = {};
    products.forEach(function (p) { costMap[p.sku] = p.cost; });

    // ---- 金额汇总（折扣/券/成本只计支付成功单，与 GMV 口径一致） ----
    var gmvm = 0, discount = 0, coupon = 0, refund = 0, cost = 0, qtySold = 0;
    paidOrders.forEach(function (o) {
      gmvm += o.paid;
      discount += o.discount;
      coupon += o.coupon;
      refund += o.refund;
      cost += costMap[o.sku] * o.qty;
      qtySold += o.qty;
    });
    var spend = 0, exposure = 0, visitors = 0, detail = 0, cart = 0, clicks = 0;
    trafficIn.forEach(function (t) {
      spend += t.spend; exposure += t.exposure; visitors += t.visitors;
      detail += t.detailViews; cart += t.cartAdds; clicks += t.clicks;
    });

    var placedCount = ordersIn.length;
    var paidOkCount = paidOrders.length;
    var refundCount = ordersIn.filter(function (o) { return o.status === '已退款'; }).length;

    // ---- KPI ----
    var kpi = {
      gmvm: round2(gmvm),
      orders: placedCount,
      paidOrders: paidOkCount,
      conversion: visitors > 0 ? paidOkCount / visitors : 0,
      roi: spend > 0 ? gmvm / spend : null,
      aov: paidOkCount > 0 ? gmvm / paidOkCount : 0,
      refundRate: paidOkCount > 0 ? refundCount / paidOkCount : 0,
      grossMargin: gmvm > 0 ? (gmvm - cost) / gmvm : 0
    };

    // ---- 漏斗六层（design.md §4.3：每层人数 + 层间转化率 + 流失占比） ----
    function stage(label, count, prev) {
      return {
        label: label,
        count: Math.round(count),
        conv: prev > 0 ? count / prev : 0,
        lossPct: prev > 0 ? Math.max(0, (prev - count) / prev) : 0
      };
    }
    var funnel = [
      stage('曝光', exposure, null),
      stage('访客', visitors, exposure),
      stage('商品详情', detail, visitors),
      stage('加购', cart, detail),
      stage('下单', placedCount, cart),
      stage('支付成功', paidOkCount, placedCount)
    ];

    // ---- 渠道归因（§6.1：花费→点击→成交→ROI→利润率） ----
    var chKeys = {};
    ordersIn.forEach(function (o) { chKeys[o.channel] = true; });
    trafficIn.forEach(function (t) { chKeys[t.channel] = true; });
    var attribution = Object.keys(chKeys).map(function (key) {
      var spendC = 0, clicksC = 0, visitorsC = 0;
      trafficIn.forEach(function (t) { if (t.channel === key) { spendC += t.spend; clicksC += t.clicks; visitorsC += t.visitors; } });
      var gmvmC = 0, costC = 0, refundC = 0, discC = 0, coupC = 0, paidC = 0;
      paidOrders.forEach(function (o) {
        if (o.channel === key) {
          gmvmC += o.paid; costC += costMap[o.sku] * o.qty; refundC += o.refund;
          discC += o.discount; coupC += o.coupon; paidC += 1;
        }
      });
      return {
        channel: key,
        spend: round2(spendC),
        clicks: clicksC,
        visitors: visitorsC,
        paidOrders: paidC,
        conv: visitorsC > 0 ? paidC / visitorsC : 0,
        gmvm: round2(gmvmC),
        roi: spendC > 0 ? gmvmC / spendC : null,
        profitRate: gmvmC > 0 ? (gmvmC - discC - coupC - refundC - spendC - costC) / gmvmC : 0
      };
    });
    attribution.sort(function (a, b) { return b.gmvm - a.gmvm; });

    // ---- 利润穿透 + 虚假繁荣指数（§6.1） ----
    var profit = gmvm - discount - coupon - refund - spend - cost;
    var waterfall = {
      gmvm: round2(gmvm), discount: round2(discount), coupon: round2(coupon),
      refund: round2(refund), spend: round2(spend), cost: round2(cost), profit: round2(profit)
    };
    var index = gmvm > 0 ? profit / gmvm : 0;
    var prosperity = {
      index: index,
      comment: index > 0.3 ? '大促真赚钱' : (index >= 0.1 ? '利润偏薄' : (index >= 0 ? '赔本赚吆喝' : '亏损大促'))
    };

    // ---- SKU 维度（四象限：销量/毛利率/大促增速） ----
    var promoDays = daysBetween(promo.start, promo.end);
    var dailyDays = Math.max(daysBetween(span.start, span.end) - promoDays, 1);
    var skuAgg = {};
    ordersIn.forEach(function (o) { skuAgg[o.sku] = skuAgg[o.sku] || { sales: 0, gmvm: 0, cost: 0, promo: 0, daily: 0 }; });
    ordersIn.forEach(function (o) {
      var v = skuAgg[o.sku];
      v.sales += 1;
      if (o.date >= promo.start && o.date <= promo.end) v.promo += 1; else v.daily += 1;
      if (PAID_OK[o.status]) { v.gmvm += o.paid; v.cost += costMap[o.sku] * o.qty; }
    });
    var skus = Object.keys(skuAgg).map(function (sku) {
      var v = skuAgg[sku];
      var p = products.find(function (x) { return x.sku === sku; }) || {};
      var promoAvg = v.promo / promoDays;
      var dailyAvg = v.daily / dailyDays;
      return {
        sku: sku,
        name: p.name || sku,
        price: p.price || 0,
        costRate: (p.price > 0) ? (p.cost / p.price) : 0,
        sales: v.sales,
        gmvm: round2(v.gmvm),
        margin: v.gmvm > 0 ? (v.gmvm - v.cost) / v.gmvm : 0,
        growth: dailyAvg > 0 ? promoAvg / dailyAvg - 1 : null
      };
    });
    skus.sort(function (a, b) { return b.sales - a.sales; });

    // ---- 战报速览（固定对比：大促期 vs 数据内其余天，独立于全局时间筛选） ----
    var promoOverview = (function () {
      var pg = 0, dg = 0, po = 0, dc = 0;
      var pd = 0, pc = 0, pr = 0, pcost = 0, dd = 0, dcoup = 0, dr = 0, dcost = 0;
      orders.forEach(function (o) {
        if (!PAID_OK[o.status]) return;
        if (o.date >= promo.start && o.date <= promo.end) {
          pg += o.paid; po += 1; pd += o.discount; pc += o.coupon; pr += o.refund; pcost += costMap[o.sku] * o.qty;
        } else if (o.date >= span.start && o.date <= span.end) {
          dg += o.paid; dc += 1; dd += o.discount; dcoup += o.coupon; dr += o.refund; dcost += costMap[o.sku] * o.qty;
        }
      });
      var pspend = 0, dspend = 0;
      traffic.forEach(function (t) {
        if (t.date >= promo.start && t.date <= promo.end) pspend += t.spend;
        else if (t.date >= span.start && t.date <= span.end) dspend += t.spend;
      });
      return {
        promoGmvm: round2(pg), dailyGmvm: round2(dg),
        promoOrders: po, dailyOrders: dc,
        promoDays: promoDays, dailyDays: dailyDays,
        growth: dg > 0 ? (pg / promoDays) / (dg / dailyDays) : null,
        promoProfit: round2(pg - pd - pc - pr - pcost - pspend),
        dailyProfit: round2(dg - dd - dcoup - dr - dcost - dspend),
        promoRoi: pspend > 0 ? pg / pspend : null,
        dailyRoi: dspend > 0 ? dg / dspend : null
      };
    })();

    // ---- 渠道×日序列（Step 7 预警「ROI 连续 7 天」用） ----
    var dailySpend = {}, dailyGmvm = {};
    trafficIn.forEach(function (t) { var k = t.channel + '|' + t.date; dailySpend[k] = (dailySpend[k] || 0) + t.spend; });
    paidOrders.forEach(function (o) { var k = o.channel + '|' + o.date; dailyGmvm[k] = (dailyGmvm[k] || 0) + o.paid; });
    var dailyKeys = {};
    Object.keys(dailySpend).forEach(function (k) { dailyKeys[k] = true; });
    Object.keys(dailyGmvm).forEach(function (k) { dailyKeys[k] = true; });
    var channelDaily = Object.keys(dailyKeys).sort().map(function (k) {
      var parts = k.split('|');
      var s = dailySpend[k] || 0, g = dailyGmvm[k] || 0;
      return { channel: parts[0], date: parts[1], gmvm: round2(g), spend: round2(s), roi: s > 0 ? g / s : null };
    });

    // ---- 日转化率序列（Step 7 预警「转化率骤降」用） ----
    var visByDate = {}, paidByDate = {};
    trafficIn.forEach(function (t) { visByDate[t.date] = (visByDate[t.date] || 0) + t.visitors; });
    paidOrders.forEach(function (o) { paidByDate[o.date] = (paidByDate[o.date] || 0) + 1; });
    var dateSet = {};
    Object.keys(visByDate).forEach(function (d) { dateSet[d] = true; });
    Object.keys(paidByDate).forEach(function (d) { dateSet[d] = true; });
    var dailyConv = Object.keys(dateSet).sort().map(function (date) {
      var vis = visByDate[date] || 0, p = paidByDate[date] || 0;
      return { date: date, paid: p, visitors: vis, conv: vis > 0 ? p / vis : 0 };
    });

    // ---- 日序列（KPI sparkline / 趋势图 / 环比基线用） ----
    var dGmvm = {}, dDisc = {}, dCoup = {}, dRefund = {}, dCost = {}, dSpend = {}, dPaid = {};
    paidOrders.forEach(function (o) {
      var d = o.date;
      dGmvm[d] = (dGmvm[d] || 0) + o.paid;
      dDisc[d] = (dDisc[d] || 0) + o.discount;
      dCoup[d] = (dCoup[d] || 0) + o.coupon;
      dRefund[d] = (dRefund[d] || 0) + o.refund;
      dCost[d] = (dCost[d] || 0) + costMap[o.sku] * o.qty;
      dPaid[d] = (dPaid[d] || 0) + 1;
    });
    trafficIn.forEach(function (t) { dSpend[t.date] = (dSpend[t.date] || 0) + t.spend; });
    var dailySeries = Object.keys(dateSet).sort().map(function (date) {
      var g = dGmvm[date] || 0, sp = dSpend[date] || 0, p = dPaid[date] || 0;
      return {
        date: date,
        gmvm: round2(g),
        profit: round2(g - (dDisc[date] || 0) - (dCoup[date] || 0) - (dRefund[date] || 0) - (dCost[date] || 0) - sp),
        spend: round2(sp),
        paid: p,
        aov: p > 0 ? round2(g / p) : 0,
        roi: sp > 0 ? g / sp : null,
        conv: visByDate[date] > 0 ? p / visByDate[date] : 0
      };
    });

    // ---- 库存周转（§6.1：Σ库存 ÷ 日均销量件数） ----
    var totalStock = 0;
    products.forEach(function (p) { totalStock += p.stock; });
    var spanDays = countDays(ranges);
    var turnover = qtySold > 0 ? totalStock / (qtySold / spanDays) : null;

    // ---- 健康分（§6.2 + 裁定 #11：ROI 相对类目基准） ----
    var roiScore = pline(kpi.roi / bench.roi, [[0, 0], [0.25, 0], [0.5, 30], [1, 60], [1.5, 100]]);
    var convScore = pline(kpi.conversion / bench.conversion, [[0, 0], [0.3, 0], [0.5, 30], [1, 70], [1.5, 100]]);
    var profitRate = gmvm > 0 ? profit / gmvm : 0;
    var profitScore = pline(profitRate, [[-1, 0], [0, 40], [0.15, 70], [0.30, 100]]);
    var refundScore = pline(kpi.refundRate / bench.refundRate, [[0, 100], [1, 100], [1.5, 50], [2, 0]]);
    var stockScore = pline(turnover, [[0, 100], [30, 100], [60, 50], [120, 0]]);
    var score = Math.round((0.30 * roiScore + 0.20 * convScore + 0.20 * profitScore + 0.15 * refundScore + 0.05 * stockScore) * 10) / 10;
    var band = score >= 85 ? '优秀' : (score >= 70 ? '良好' : (score >= 60 ? '亚健康' : '危险'));
    var bandStatus = score >= 85 ? 'good' : (score >= 60 ? 'warning' : 'critical');
    var bandComment = {
      '优秀': '各项指标健康，保持当前节奏',
      '良好': '整体健康，个别指标有优化空间',
      '亚健康': '多项指标偏离健康区间，建议查看预警与处方',
      '危险': '经营风险较高，请立即处理预警项'
    }[band];
    var health = {
      score: score,
      band: band,
      bandStatus: bandStatus,
      comment: bandComment,
      parts: [
        { name: '综合ROI', score: round2(roiScore), weight: 0.30 },
        { name: '转化率', score: round2(convScore), weight: 0.20 },
        { name: '真实利润率', score: round2(profitScore), weight: 0.20 },
        { name: '退款健康度', score: round2(refundScore), weight: 0.15 },
        { name: '库存周转', score: round2(stockScore), weight: 0.05 }
      ]
    };

    return {
      category: category,
      bench: bench,
      promoActive: ranges.some(function (r) { return r[0] <= promo.end && r[1] >= promo.start; }),
      kpi: kpi,
      funnel: funnel,
      attribution: attribution,
      waterfall: waterfall,
      prosperity: prosperity,
      health: health,
      skus: skus,
      promoOverview: promoOverview,
      channelDaily: channelDaily,
      dailyConv: dailyConv,
      dailySeries: dailySeries,
      turnover: turnover
    };
  }

  return { compute: compute, BENCHMARKS: BENCHMARKS, CATEGORY_ALIAS: CATEGORY_ALIAS, detectCategory: detectCategory };
});
