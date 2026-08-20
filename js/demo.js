// demo.js — 演示数据生成器（UMD 纯函数，mulberry32 固定种子，同种子多次运行输出完全一致）
// 构造目标：design.md §5.2 + implementation.md 裁定 #1/#2/#11；数据结构见 architecture.md §4.1
// 生成管线：订单生成 → 标定0 全局货币缩放(金额比率无损) → 标定1 渠道成交缩放(ROI 精确) → 标定2 大促/日常缩放(增速精确) → 标定3 赔本款毛利率锚定(-9.0%) → 标定4 直通车日成交缩放(日 ROI<1，不触碰赔本款)
(function (global, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { global.Rx = global.Rx || {}; global.Rx.demo = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ================= 构造参数（集中配置；Step 6 校准健康分时可微调） =================
  var CONFIG = {
    seed: 20260520,
    start: '2026-05-20',
    end: '2026-07-20',
    promoStart: '2026-06-01',
    promoEnd: '2026-06-20',
    last7Start: '2026-07-14',   // 末 7 天转化率回落起点
    totalPaidOrders: 14500,     // 支付成功订单目标（已支付+已退款）
    promoDayWeight: 2.28,       // 大促期单量权重（日常 1.0）
    conv: 0.026,                // 整体支付转化率（支付成功/访客）
    last7ConvDrop: 0.12,        // 末 7 天转化率回落
    refundPromo: 0.36,          // 大促期退款率（订单数口径）
    refundDaily: 0.21,          // 日常退款率 → 全局 ≈29%
    discountPromo: [0.10, 0.17],// 正常款大促折扣率区间
    discountDaily: [0.04, 0.10],// 正常款日常折扣率区间
    couponProb: 0.25,           // 券发放概率
    couponRate: [0.03, 0.06],   // 券额/吊牌价
    costRateRange: [0.135, 0.255],// 正常款成本/售价（按 SKU 差异化，制造毛利率分布）
    lossCostRate: 1.02,         // 赔本款成本/售价
    lossPromoBias: 1.4,         // 赔本款大促加成（高增速但控制占比）
    normalPromoBiasRange: [0.85, 1.30], // 正常款大促增速系数（制造四象限分布）
    lossDiscount: 0.10,         // 赔本款固定折扣率
    lossMargin: -0.09,          // 赔本款目标毛利率（实付口径锚定）
    stockTurnoverDays: 55,      // 库存周转目标天数
    funnel: {
      expVisit: 0.10, visitDetail: 0.15, detailCart: 0.45,
      cartOrder: 0.55, cartOrderLast7: 0.484, orderPay: 0.70
    },
    // 渠道：slot=系列色槽位（design.md §3.1 固定映射）；gmvmShare=成交额占比目标（裁定 #11）
    channels: [
      { key: '自然搜索', slot: 1, spendPerDay: 0,    roi: null, gmvmShare: 0.865,  ctr: 0.55 },
      { key: '直通车',   slot: 2, spendPerDay: 1500, roi: 0.8,  gmvmShare: 0.0494, ctr: 0.70 },
      { key: '引力魔方', slot: 3, spendPerDay: 400,  roi: 2.8,  gmvmShare: 0.0461, ctr: 0.60 },
      { key: '淘宝客',   slot: 4, spendPerDay: 400,  roi: 1.3,  gmvmShare: 0.0164, ctr: 0.50 },
      { key: '直播',     slot: 5, spendPerDay: 300,  roi: 1.2,  gmvmShare: 0.0148, ctr: 0.75 },
      { key: '社交媒体', slot: 6, spendPerDay: 200,  roi: 1.3,  gmvmShare: 0.0082, ctr: 0.45 }
    ]
  };

  // ================= 工具 =================
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmt(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function shift(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return fmt(d); }
  function between(day, a, b) { return a <= day && day <= b; }
  function round2(x) { return Math.round(x * 100) / 100; }
  function roundInt(x) { return Math.round(x); }
  function sum(arr, key) { var s = 0; for (var i = 0; i < arr.length; i++) s += (key ? arr[i][key] : arr[i]); return s; }

  // 按权重采样（权重和 = 1）
  function pickWeighted(weights, r) {
    var acc = 0;
    for (var i = 0; i < weights.length; i++) {
      acc += weights[i];
      if (r < acc) return i;
    }
    return weights.length - 1;
  }
  function normalize(w) {
    var s = sum(w);
    for (var i = 0; i < w.length; i++) w[i] /= s;
    return w;
  }

  // ================= SKU 表 =================
  var CATEGORIES = ['连衣裙', 'T恤', '半身裙', '衬衫', '针织衫', '风衣', '牛仔裤', '卫衣', '西装外套', '阔腿裤'];
  function buildSkus(rand) {
    var skus = [];
    // 2 个赔本爆款：低价引流款（89/99 元）、销量 top2、毛利率 -9% 锚定；大促加成 ×lossPromoBias 保持高增速
    skus.push({ sku: 'W-0001', name: 'W-0001 爆款碎花连衣裙', category: '连衣裙', price: 89, cost: 0, stock: 0, isLoss: true, weight: 0.0365, promoBias: 1.4 });
    skus.push({ sku: 'W-0002', name: 'W-0002 网红针织开衫', category: '针织衫', price: 99, cost: 0, stock: 0, isLoss: true, weight: 0.035, promoBias: 1.4 });
    // 28 个正常款：价格 89~299 升序，权重近似均匀（赔本款占比 ≤8%，保证大促利润率）；成本率与增速系数按 SKU 差异化（四象限分布）
    for (var i = 0; i < 28; i++) {
      var price = Math.round((89 + (i / 27) * 210) / 5) * 5;
      skus.push({
        sku: 'W-' + String(i + 3).padStart(4, '0'),
        name: 'W-' + String(i + 3).padStart(4, '0') + ' ' + CATEGORIES[i % CATEGORIES.length] + '款',
        category: CATEGORIES[i % CATEGORIES.length],
        price: price,
        cost: 0, stock: 0, isLoss: false,
        weight: 0.033 * Math.pow(0.995, i),
        promoBias: CONFIG.normalPromoBiasRange[0] + rand() * (CONFIG.normalPromoBiasRange[1] - CONFIG.normalPromoBiasRange[0])
      });
    }
    normalize(skus.map(function (s) { return s.weight; })).forEach(function (w, i) { skus[i].weight = w; });
    // 成本（赔本款 1.02×售价；正常款按 SKU 成本率区间）
    skus.forEach(function (s) {
      var costRate = s.isLoss
        ? CONFIG.lossCostRate
        : CONFIG.costRateRange[0] + rand() * (CONFIG.costRateRange[1] - CONFIG.costRateRange[0]);
      s.cost = round2(s.price * costRate);
    });
    return skus;
  }

  // ================= 主生成 =================
  function generate() {
    var rand = mulberry32(CONFIG.seed);
    var skus = buildSkus(rand);
    var days = [];
    for (var d = CONFIG.start; d <= CONFIG.end; d = shift(d, 1)) days.push(d);

    var isPromoDay = function (day) { return between(day, CONFIG.promoStart, CONFIG.promoEnd); };
    var isLast7 = function (day) { return day >= CONFIG.last7Start; };

    // ---- 日权重与支付单目标 ----
    var dayWeights = days.map(function (day) {
      var w = isPromoDay(day) ? CONFIG.promoDayWeight : 1;
      if (isLast7(day)) w *= (1 - CONFIG.last7ConvDrop);
      return w;
    });
    var totalW = sum(dayWeights);
    var paidPerDay = dayWeights.map(function (w) { return CONFIG.totalPaidOrders * w / totalW; });

    // 大促/日常 SKU 权重（大促 = 基础权重 × SKU 增速系数；赔本款 ×1.4 保持高增速且不失控）
    var weightsDaily = skus.map(function (s) { return s.weight; });
    var weightsPromo = skus.map(function (s) { return s.weight * s.promoBias; });
    normalize(weightsPromo);

    // ---- 订单生成 ----
    var orders = [];
    var orderSeq = 0;
    var chIdx = {};
    CONFIG.channels.forEach(function (c, i) { chIdx[c.key] = i; });

    days.forEach(function (day, di) {
      var promo = isPromoDay(day);
      var weights = promo ? weightsPromo : weightsDaily;
      var refundProb = promo ? CONFIG.refundPromo : CONFIG.refundDaily;
      var discRange = promo ? CONFIG.discountPromo : CONFIG.discountDaily;

      CONFIG.channels.forEach(function (ch) {
        var target = paidPerDay[di] * ch.gmvmShare;
        var nPaid = Math.floor(target) + (rand() < (target - Math.floor(target)) ? 1 : 0);
        var nUnpaid = Math.floor(nPaid * 3 / 7) + (rand() < (nPaid * 3 / 7 - Math.floor(nPaid * 3 / 7)) ? 1 : 0);

        for (var k = 0; k < nPaid + nUnpaid; k++) {
          var isUnpaid = k >= nPaid;
          var si = pickWeighted(weights, rand());
          var sku = skus[si];
          var status = isUnpaid ? '未支付' : (rand() < refundProb ? '已退款' : '已支付');
          var qty = rand() < 0.75 ? 1 : (rand() < 0.8 ? 2 : 3);

          var listPrice = round2(sku.price * (1 + rand() * 0.08));
          var discount, coupon;
          if (sku.isLoss) {
            discount = round2(listPrice * CONFIG.lossDiscount);
            coupon = 0;
          } else {
            discount = round2(listPrice * (discRange[0] + rand() * (discRange[1] - discRange[0])));
            coupon = (rand() < CONFIG.couponProb) ? round2(listPrice * (CONFIG.couponRate[0] + rand() * (CONFIG.couponRate[1] - CONFIG.couponRate[0]))) : 0;
          }
          var paid = round2(Math.max(listPrice - discount - coupon, listPrice * 0.5));
          // 金额字段一律为订单总额（×数量）
          listPrice = round2(listPrice * qty);
          discount = round2(discount * qty);
          coupon = round2(coupon * qty);
          paid = round2(paid * qty);

          orderSeq++;
          orders.push({
            orderId: 'RX' + day.replace(/-/g, '') + '-' + String(orderSeq).padStart(6, '0'),
            date: day, sku: sku.sku, channel: ch.key, status: status,
            paid: paid, listPrice: listPrice, coupon: coupon, discount: discount,
            refund: (status === '已退款') ? paid : 0, qty: qty
          });
        }
      });
    });

    // ---- 渠道成交目标（标定 0/1 共用；自然按占比反推） ----
    var totalGmvmTarget = 0;
    CONFIG.channels.forEach(function (c) {
      c.gmvmTarget = (c.roi === null) ? 0 : round2(c.spendPerDay * 60 * c.roi);
      totalGmvmTarget += c.gmvmTarget;
    });
    totalGmvmTarget = totalGmvmTarget / (1 - CONFIG.channels[0].gmvmShare);
    CONFIG.channels[0].gmvmTarget = round2(totalGmvmTarget * CONFIG.channels[0].gmvmShare);

    // ---- 标定 0：全局货币缩放（所有金额字段同比例，保比率无损；后续缩放系数≈1 不再压缩金额结构） ----
    var measuredTotal0 = 0;
    orders.forEach(function (o) { if (o.status !== '未支付') measuredTotal0 += o.paid; });
    var g0 = totalGmvmTarget / measuredTotal0;
    orders.forEach(function (o) {
      o.paid = round2(o.paid * g0);
      o.refund = round2(o.refund * g0);
      o.discount = round2(o.discount * g0);
      o.coupon = round2(o.coupon * g0);
      o.listPrice = round2(o.listPrice * g0);
    });
    skus.forEach(function (s) { s.cost = round2(s.cost * g0); });

    // ---- 标定 1：渠道成交残差缩放（ROI 精确） ----
    var gmvmByChannel = function (chKey) {
      var s = 0;
      orders.forEach(function (o) {
        if (o.channel === chKey && o.status !== '未支付') s += o.paid;
      });
      return s;
    };
    var chFactors = {};
    CONFIG.channels.forEach(function (c) {
      var measured = gmvmByChannel(c.key) || 1;
      chFactors[c.key] = c.gmvmTarget / measured;
    });
    orders.forEach(function (o) {
      var f = chFactors[o.channel];
      o.paid = round2(o.paid * f);
      if (o.status === '已退款') o.refund = o.paid;
    });

    // ---- 标定 2：大促/日常缩放（增速 1.8 精确 → 大促 GMV 占比 0.474） ----
    var promoGmvmShareTarget = 0.474; // 增速 1.8 ⇔ 占比 0.474
    var gmvPromo = 0, gmvDaily = 0;
    orders.forEach(function (o) {
      if (o.status === '未支付') return;
      if (isPromoDay(o.date)) gmvPromo += o.paid; else gmvDaily += o.paid;
    });
    var fPromo = (totalGmvmTarget * promoGmvmShareTarget) / gmvPromo;
    var fDaily = (totalGmvmTarget * (1 - promoGmvmShareTarget)) / gmvDaily;
    orders.forEach(function (o) {
      if (o.status === '未支付') return;
      var f = isPromoDay(o.date) ? fPromo : fDaily;
      o.paid = round2(o.paid * f);
      if (o.status === '已退款') o.refund = o.paid;
    });

    // ---- 标定 3：赔本款毛利率锚定（实付口径 -9.0% 精确；先于直通车日缩放，日缩放不再触碰赔本款） ----
    var lossSku = {};
    skus.forEach(function (s) { lossSku[s.sku] = s; });
    orders.forEach(function (o) {
      var s = lossSku[o.sku];
      if (!s || !s.isLoss || o.status === '未支付') return;
      var costTotal = round2(s.cost * o.qty);
      o.paid = round2(costTotal / (1 - CONFIG.lossMargin)); // 毛利率 = (paid-cost)/paid = lossMargin
      o.listPrice = round2(o.paid / (1 - CONFIG.lossDiscount));
      o.discount = round2(o.listPrice - o.paid);
      o.coupon = 0;
      if (o.status === '已退款') o.refund = o.paid;
    });

    // ---- 标定 4：直通车日成交缩放（仅非赔本款；日 ROI 恒 0.8×f_period < 1 → 预警「连续7天」稳定触发） ----
    var ztc = CONFIG.channels[1];
    days.forEach(function (day) {
      var target = ztc.spendPerDay * ztc.roi * (isPromoDay(day) ? fPromo : fDaily);
      var lossSum = 0, normalSum = 0;
      orders.forEach(function (o) {
        if (o.channel !== ztc.key || o.date !== day || o.status === '未支付') return;
        if (lossSku[o.sku] && lossSku[o.sku].isLoss) lossSum += o.paid; else normalSum += o.paid;
      });
      var f = normalSum > 0 ? ((target - lossSum) / normalSum) : 1;
      orders.forEach(function (o) {
        if (o.channel !== ztc.key || o.date !== day || o.status === '未支付') return;
        if (lossSku[o.sku] && lossSku[o.sku].isLoss) return;
        o.paid = round2(o.paid * f);
        if (o.status === '已退款') o.refund = o.paid;
      });
    });

    // ---- 流量表（由订单反推，漏斗层间精确；裁定 #2） ----
    var traffic = [];
    days.forEach(function (day) {
      var last7 = isLast7(day);
      var cartOrder = last7 ? CONFIG.funnel.cartOrderLast7 : CONFIG.funnel.cartOrder;
      CONFIG.channels.forEach(function (ch) {
        var paid = 0, unpaid = 0;
        orders.forEach(function (o) {
          if (o.date === day && o.channel === ch.key) { if (o.status === '未支付') unpaid++; else paid++; }
        });
        var placed = paid + unpaid;
        var cart = placed / cartOrder;
        var detail = cart / CONFIG.funnel.detailCart;
        var visitors = detail / CONFIG.funnel.visitDetail;
        var exposure = visitors / CONFIG.funnel.expVisit;
        traffic.push({
          date: day, channel: ch.key,
          exposure: roundInt(exposure),
          clicks: roundInt(exposure * ch.ctr),
          visitors: roundInt(visitors),
          detailViews: roundInt(detail),
          cartAdds: roundInt(cart),
          spend: ch.spendPerDay
        });
      });
    });

    // ---- 库存（周转 55 天） ----
    var qtyBySku = {};
    orders.forEach(function (o) {
      if (o.status === '未支付') return;
      qtyBySku[o.sku] = (qtyBySku[o.sku] || 0) + o.qty;
    });
    skus.forEach(function (s) {
      var sold = qtyBySku[s.sku] || 0;
      s.stock = Math.round(sold * CONFIG.stockTurnoverDays / 60 * (0.95 + rand() * 0.1));
    });

    return {
      span: { start: CONFIG.start, end: CONFIG.end, promoStart: CONFIG.promoStart, promoEnd: CONFIG.promoEnd },
      channels: CONFIG.channels.map(function (c) { return { key: c.key, slot: c.slot, spendPerDay: c.spendPerDay, roi: c.roi }; }),
      products: skus.map(function (s) { return { sku: s.sku, name: s.name, category: s.category, cost: s.cost, price: s.price, stock: s.stock }; }),
      orders: orders,
      traffic: traffic
    };
  }

  return { generate: generate, CONFIG: CONFIG };
});
