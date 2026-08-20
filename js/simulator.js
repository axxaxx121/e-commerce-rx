// simulator.js — 沙盘模型（UMD 纯函数，design.md §7 公式链 + 裁定 #6/#8）
// 基线 = 近 30 天外推；执行方案 = 预算重分配/转化假设/折扣(负值=提价)/客单价/复购/退款改善
// 铁律：只接收 rawData 与参数，不得读取全局状态（architecture.md §1）
(function (global, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { global.Rx = global.Rx || {}; global.Rx.simulator = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1.5;             // 价格弹性系数（§7 ⑤，集中配置）
  var DECAY_THRESHOLD = 1.2; // 预算超历史 120% 部分边际衰减（§7 ①）
  var DECAY_FACTOR = 0.7;
  var DISCOUNT_MAX = 0.60;   // 折扣滑杆上限（裁定 #8：-15% ~ +60%）

  var PAID_OK = { '已支付': true, '已退款': true };

  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmt(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shift(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return fmt(d); }
  function round2(x) { return Math.round(x * 100) / 100; }
  function sum(obj) { var s = 0; for (var k in obj) s += obj[k]; return s; }

  // 取近 N 天窗口（基线外推口径：近 30 天）
  function windowData(rawData, days) {
    var end = rawData.span.end;
    var start = shift(end, -(days - 1));
    var orders = rawData.orders.filter(function (o) { return o.date >= start && o.date <= end; });
    var traffic = rawData.traffic.filter(function (t) { return t.date >= start && t.date <= end; });
    return { orders: orders, traffic: traffic, start: start, end: end };
  }

  function compute(rawData, params) {
    params = params || {};
    var W = windowData(rawData, 30);
    var costMap = {};
    rawData.products.forEach(function (p) { costMap[p.sku] = p.cost; });

    // ---- 基线指标（近 30 天实测） ----
    var gmvm0 = 0, disc0 = 0, coup0 = 0, refund0 = 0, cost0 = 0, paidCnt0 = 0;
    W.orders.forEach(function (o) {
      if (!PAID_OK[o.status]) return;
      gmvm0 += o.paid; disc0 += o.discount; coup0 += o.coupon; refund0 += o.refund;
      cost0 += costMap[o.sku] * o.qty; paidCnt0++;
    });
    var visitors0 = 0, spendByCh = {}, visByCh = {};
    W.traffic.forEach(function (t) {
      visitors0 += t.visitors;
      spendByCh[t.channel] = (spendByCh[t.channel] || 0) + t.spend;
      visByCh[t.channel] = (visByCh[t.channel] || 0) + t.visitors;
    });
    var spend0 = sum(spendByCh);
    var conv0 = visitors0 > 0 ? paidCnt0 / visitors0 : 0;
    var aov0 = paidCnt0 > 0 ? gmvm0 / paidCnt0 : 0;
    var refundCnt0 = W.orders.filter(function (o) { return o.status === '已退款'; }).length;
    var r0 = paidCnt0 > 0 ? refundCnt0 / paidCnt0 : 0;
    var profit0 = gmvm0 - disc0 - coup0 - refund0 - cost0 - spend0;
    // 有效毛利率 m0：按 §7 ④ 校准，使基线参数（d=0）下公式输出 = 实测利润（代数精确）
    var m0 = (gmvm0 * (1 - r0)) > 0 ? (gmvm0 - disc0 - coup0 - refund0 - cost0) / (gmvm0 * (1 - r0)) : 0;

    var baseline = {
      gmvm: round2(gmvm0),
      profit: round2(profit0),
      roi: spend0 > 0 ? round2(gmvm0 / spend0 * 100) / 100 : null,
      spend: round2(spend0)
    };

    // ---- 基线 30 天日序列（不执行曲线 = 近 30 天实测日值） ----
    var dateSet = {};
    W.orders.forEach(function (o) { dateSet[o.date] = true; });
    W.traffic.forEach(function (t) { dateSet[t.date] = true; });
    var dates = Object.keys(dateSet).sort();
    var baselineDaily = dates.map(function (date) {
      var g = 0, dc = 0, cp = 0, rf = 0, cs = 0, sp = 0;
      W.orders.forEach(function (o) {
        if (o.date !== date || !PAID_OK[o.status]) return;
        g += o.paid; dc += o.discount; cp += o.coupon; rf += o.refund; cs += costMap[o.sku] * o.qty;
      });
      W.traffic.forEach(function (t) { if (t.date === date) sp += t.spend; });
      return { date: date, gmvm: round2(g), profit: round2(g - dc - cp - rf - cs - sp) };
    });

    // ---- 执行方案（§7 公式链） ----
    var cb = params.channelBudget || {};   // 日预算（元/日），未列出的渠道沿用历史
    var delta = (params.convBoost && params.convBoost.value) ? params.convBoost.value : 0;
    var d = (typeof params.discount === 'number') ? params.discount : 0;
    var aovDelta = params.aovDelta || 0;
    var repurchase = params.repurchase || 0;
    var refundRed = params.refundReduction || 0;

    // ① 渠道访客：F_i = 预算×每元访客；超历史 120% 部分打 7 折；零花费渠道（自然）流量固定
    var F = 0, Btotal = 0;
    Object.keys(spendByCh).forEach(function (ch) {
      var B0 = spendByCh[ch];
      var B = (ch in cb) ? cb[ch] * 30 : B0;
      Btotal += B;
      if (B0 <= 0) { F += (visByCh[ch] || 0); return; }
      var e = (visByCh[ch] || 0) / B0;
      var eff = Math.min(B, B0 * DECAY_THRESHOLD) + Math.max(0, B - B0 * DECAY_THRESHOLD) * DECAY_FACTOR;
      F += eff * e;
    });
    // ②③⑤ GMV = ΣF×C×客单价×(1+δ客单)(1+复购)×(1+εd)
    var C = conv0 * (1 + delta);
    var K = F * C * aov0 * (1 + aovDelta) * (1 + repurchase);
    var gmvm = K * (1 + EPS * d);
    // ④ 利润 = GMV×(1−退款率×(1−δ退款))×(m0−d) − Σ预算
    var rEff = r0 * (1 - refundRed);
    var profit = gmvm * (1 - rEff) * (m0 - d) - Btotal;

    // ⑥ 盈亏平衡点：仅 d≥0 求解 利润(d)=0（裁定 #6 利润归零定义；负值提价不求解）
    var breakEven = null;
    if (d >= 0) {
      var beta = Btotal / (K * (1 - rEff));
      var discr = (EPS * m0 - 1) * (EPS * m0 - 1) + 4 * EPS * (m0 - beta);
      if (discr >= 0) {
        var dStar = ((EPS * m0 - 1) + Math.sqrt(discr)) / (2 * EPS);
        if (dStar > 0 && dStar <= DISCOUNT_MAX) {
          breakEven = {
            dStar: round2(dStar),
            current: d,
            label: d < dStar
              ? ('再降 ' + round2((dStar - d) * 100) + '% 开始亏钱')
              : ('已进入亏损区（当前折扣 ' + round2(d * 100) + '%）')
          };
        }
      }
    }

    var deltaProfit = profit - profit0;
    var verdict = deltaProfit > profit0 * 0.2 ? 'strong' : (deltaProfit >= 0 ? 'try' : 'no');
    var verdictText = {
      strong: '强烈推荐：该方案可使未来 30 天利润明显提升',
      try: '值得一试：方案利润不低于现状，可小步验证',
      no: '不建议：方案安全边际不足，利润低于现状'
    }[verdict];

    // 执行曲线 = 基线日序列按总量缩放（简化可视化模型）
    var ratio = gmvm0 > 0 ? gmvm / gmvm0 : 1;
    var dailySpendDelta = (Btotal - spend0) / 30;
    var daily = baselineDaily.map(function (x) {
      return {
        date: x.date,
        gmvm: round2(x.gmvm * ratio),
        profit: round2(x.profit * ratio - dailySpendDelta)
      };
    });

    return {
      baseline: { gmvm: baseline.gmvm, profit: baseline.profit, roi: baseline.roi, spend: baseline.spend, daily: baselineDaily },
      projected: {
        gmvm: round2(gmvm),
        profit: round2(profit),
        roi: Btotal > 0 ? round2(gmvm / Btotal * 100) / 100 : null,
        spend: round2(Btotal),
        deltaProfit: round2(deltaProfit),
        breakEven: breakEven,
        verdict: verdict,
        verdictText: verdictText,
        daily: daily
      }
    };
  }

  return { compute: compute, EPS: EPS, DECAY_THRESHOLD: DECAY_THRESHOLD, DECAY_FACTOR: DECAY_FACTOR, DISCOUNT_MAX: DISCOUNT_MAX };
});
