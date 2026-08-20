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

  // ================= 处方引擎（design.md §6.4，含裁定 #3/#12） =================
  // 边际利润率（不含渠道花费）：(GMV − 折扣 − 券 − 退款 − 成本) / GMV
  function marginRate(M) {
    var w = M.waterfall;
    return w.gmvm > 0 ? (w.gmvm - w.discount - w.coupon - w.refund - w.cost) / w.gmvm : 0;
  }
  function round2(x) { return Math.round(x * 100) / 100; }

  // 收益分档（区间收益，元）：≥8万→3；≥3万→2；>0→1
  function benefitTier(b) {
    if (b >= 80000) return 3;
    if (b >= 30000) return 2;
    return 1;
  }
  // 优先级 = 收益分档 × 可执行性（易 1.0 / 中 0.8 / 难 0.6，§6.4）
  function priorityOf(tier, feas) { return round2(tier * feas); }

  // 1. 渠道预算重分配（渠道 ROI < 1 → 缩减 30% 转投最高 ROI 渠道）
  function budgetPrescription(M) {
    var low = M.attribution.filter(function (a) { return a.roi !== null && a.roi < 1; });
    var best = null;
    M.attribution.forEach(function (a) {
      if (a.roi !== null && a.spend > 0 && (!best || a.roi > best.roi)) best = a;
    });
    if (!low.length || !best || best.roi <= low[0].roi) return null;
    var src = low[0]; // ROI 最低的渠道
    var days = 60; // 演示口径 60 天；区间天数用于日预算预设
    var realloc = round2(src.spend * 0.30);
    var benefit = Math.round(realloc * (best.roi - src.roi) * marginRate(M));
    var srcDaily = round2(src.spend * 0.7 / days);
    var bestDaily = round2(best.spend / days + realloc / days);
    var preset = { channelBudget: {} };
    preset.channelBudget[src.channel] = srcDaily;
    preset.channelBudget[best.channel] = bestDaily;
    return {
      id: 'budget-realloc',
      disease: src.channel + ' ROI 低血症',
      diagnosis: src.channel + ' ROI ' + src.roi.toFixed(2) + '，连续 7 天低于 1；最高效渠道 ' + best.channel + ' ROI ' + best.roi.toFixed(2),
      prescription: '渠道预算重分配',
      steps: [
        src.channel + ' 预算缩减 30%（¥' + src.spend.toFixed(0) + ' → ¥' + (src.spend * 0.7).toFixed(0) + '）',
        '等额追加至 ' + best.channel,
        '7 天后复查两端 ROI',
        best.channel + ' ROI 回落至 1.5 以下则停止加码'
      ],
      benefit: benefit,
      benefitText: '+¥' + benefit.toLocaleString() + ' / 当前区间',
      risk: best.channel + ' 预算大幅增加存在边际衰减，注意分步加码',
      priority: priorityOf(benefitTier(benefit), 0.8),
      sandboxPreset: preset,
      level: 'critical'
    };
  }

  // 2. 催付 + 限时券（加购→下单流失 > 40%）
  function cartPrescription(M) {
    var cart = M.funnel.find(function (x) { return x.label === '加购'; });
    var order = M.funnel.find(function (x) { return x.label === '下单'; });
    if (!cart || !order) return null;
    var loss = cart.count > 0 ? (cart.count - order.count) / cart.count : 0;
    if (loss <= 0.40) return null;
    var benefit = Math.round(cart.count * 0.10 * M.kpi.aov * marginRate(M));
    return {
      id: 'cart-recovery',
      disease: '加购→下单流失症',
      diagnosis: '加购→下单流失 ' + (loss * 100).toFixed(1) + '%（阈值 40%）',
      prescription: '催付 + 限时优惠券',
      steps: [
        '下单未付订单 2 小时内短信催付',
        '发放 ¥20 限时券（2 小时有效）',
        '购物车 7 天未动商品再次触达',
        '大促后 3 天内完成首轮催付'
      ],
      benefit: benefit,
      benefitText: '+¥' + benefit.toLocaleString() + ' / 当前区间',
      risk: '券成本计入利润，勿对已退款用户重复发放',
      priority: priorityOf(benefitTier(benefit), 1.0),
      sandboxPreset: { convBoost: { stage: 'cart-order', value: 0.10 } },
      level: 'warning'
    };
  }

  // 3. 提价或捆绑（赔本爆款：销量前 20% 且毛利率 < 0；收益公式见裁定 #12）
  function raisePricePrescription(M) {
    var topN = Math.max(1, Math.round(M.skus.length * 0.2));
    var losers = M.skus.slice(0, topN).filter(function (s) { return s.margin < 0; });
    if (!losers.length) return null;
    var EPS = 1.5, P = 0.10;
    var benefit = 0;
    losers.forEach(function (s) {
      var c = s.costRate !== undefined ? s.costRate : 0;
      var perUnit = P * (1 - EPS * (1 - c) - EPS * P);
      benefit += s.sales * s.price * perUnit;
    });
    benefit = Math.round(benefit);
    return {
      id: 'raise-price',
      disease: '赔本爆款症',
      diagnosis: losers.map(function (s) { return s.name + ' 毛利率 ' + (s.margin * 100).toFixed(1) + '%'; }).join('；'),
      prescription: '提价或捆绑销售',
      steps: [
        '售价上调 10%，或捆绑高毛利商品组合销售',
        '观察 7 天销量与毛利变化',
        '销量下降超过 20% 则回退原价',
        '同步测试新的组合定价'
      ],
      benefit: benefit,
      benefitText: '+¥' + benefit.toLocaleString() + ' / 当前区间',
      risk: '提价伤销量，弹性系数 ε=1.5 为估算值，需小步验证',
      priority: priorityOf(benefitTier(benefit), 0.6),
      sandboxPreset: { discount: -P },
      level: 'critical'
    };
  }

  // 4. 详情页优化（详情→加购低于类目基准，裁定 #3）
  function detailPrescription(M) {
    var detail = M.funnel.find(function (x) { return x.label === '商品详情'; });
    var cart = M.funnel.find(function (x) { return x.label === '加购'; });
    if (!detail || !cart) return null;
    var conv = detail.count > 0 ? cart.count / detail.count : 0;
    if (conv >= M.bench.detailToCart) return null;
    var benefit = Math.round(detail.count * 0.05 * M.kpi.aov * marginRate(M));
    return {
      id: 'detail-optimize',
      disease: '详情转化乏力症',
      diagnosis: '详情→加购 ' + (conv * 100).toFixed(1) + '%（类目基准 ' + (M.bench.detailToCart * 100).toFixed(0) + '%）',
      prescription: '详情页优化',
      steps: [
        '详情页主图与卖点重构',
        '置顶好评与买家秀',
        '客服响应提速至 30 秒内'
      ],
      benefit: benefit,
      benefitText: '+¥' + benefit.toLocaleString() + ' / 当前区间',
      risk: '改版存在波动期，A/B 测试后再全量',
      priority: priorityOf(benefitTier(benefit), 0.7),
      sandboxPreset: { convBoost: { stage: 'detail-cart', value: 0.05 } },
      level: 'warning'
    };
  }

  // 5. 质检与话术（退款率 > 类目阈值）
  function qualityPrescription(M) {
    if (M.kpi.refundRate <= M.bench.refundRate) return null;
    var refundOrders = Math.round(M.kpi.paidOrders * M.kpi.refundRate);
    var unitProfit = M.kpi.aov * marginRate(M);
    var benefit = Math.round(refundOrders * 0.5 * unitProfit);
    return {
      id: 'quality-control',
      disease: '高退款症',
      diagnosis: '退款率 ' + (M.kpi.refundRate * 100).toFixed(1) + '%（类目阈值 ' + (M.bench.refundRate * 100).toFixed(0) + '%）',
      prescription: '质检与售前话术',
      steps: [
        '抽检退款原因 TOP3',
        '修正详情页尺码表与面料描述',
        '售前沟通增加尺码确认话术'
      ],
      benefit: benefit,
      benefitText: '+¥' + benefit.toLocaleString() + ' / 当前区间',
      risk: '退款原因需先归因，避免盲目改描述',
      priority: priorityOf(benefitTier(benefit), 0.9),
      sandboxPreset: { refundReduction: 0.30 },
      level: 'warning'
    };
  }

  // 6. 下次大促剧本（复盘完成即生成：选品/预算节奏/预热节奏）
  function playbookPrescription(M) {
    var best = M.attribution.filter(function (a) { return a.roi !== null && a.spend > 0; })
      .slice().sort(function (a, b) { return b.roi - a.roi; })[0] || null;
    var goods = M.skus.slice(0, 5).map(function (s) { return s.name; }).join('、');
    return {
      id: 'promo-playbook',
      disease: '大促综合复盘',
      diagnosis: '复盘完成：渠道、商品、节奏建议如下',
      prescription: '下次大促剧本',
      steps: [
        '选品以爆款与利润款为主（' + goods + '）',
        best ? ('预算向高 ROI 渠道倾斜（' + best.channel + ' ROI ' + best.roi.toFixed(2) + '）') : '预算向高 ROI 渠道倾斜',
        '提前 7 天预热蓄水，结合黄金投放时段'
      ],
      benefit: null,
      benefitText: '结构性建议（选品 / 预算 / 节奏）',
      risk: '需结合下次大促目标动态调整',
      priority: priorityOf(1.5, 0.8),
      sandboxPreset: null,
      level: null
    };
  }

  function detectPrescriptions(M) {
    var list = [budgetPrescription(M), cartPrescription(M), raisePricePrescription(M),
      detailPrescription(M), qualityPrescription(M), playbookPrescription(M)]
      .filter(function (p) { return p !== null; });
    list.sort(function (a, b) { return b.priority - a.priority; });
    return list;
  }

  // ================= 诊断官话术（design.md §6.5：7 视图 × 3 条模板，1 主 + 2 备，数值动态填充） =================
  function fmtMoney(n) { return '¥' + Math.round(n).toLocaleString(); }
  function fmtPct(x, digits) { return (x * 100).toFixed(digits === undefined ? 1 : digits) + '%'; }

  // phrases(M, P, S, view) → { main, backup[] }
  //   M = metrics 输出；P = detectPrescriptions(M)；S = simulator 输出（沙盘视图用，缺省按基线）
  //   view ∈ cockpit / attribution / products / waterfall / funnel / rx / sandbox
  function phrases(M, P, S, view) {
    var out = { main: '', backup: [] };
    var alerts = detectAlerts(M);
    var topAlert = alerts[0] || null;
    var paid = M.attribution.filter(function (a) { return a.roi !== null && a.spend > 0; });
    var worst = paid.slice().sort(function (a, b) { return a.roi - b.roi; })[0] || null;
    var best = paid.slice().sort(function (a, b) { return b.roi - a.roi; })[0] || null;
    var losers = M.skus.filter(function (s) { return s.margin < 0; });
    var topLoser = losers[0] || null;
    var cart = M.funnel.find(function (x) { return x.label === '加购'; });
    var order = M.funnel.find(function (x) { return x.label === '下单'; });
    var cartLoss = (cart && order && cart.count > 0) ? (cart.count - order.count) / cart.count : 0;
    var w = M.waterfall;
    var eatenPct = w.gmvm > 0 ? (w.discount + w.refund + w.spend) / w.gmvm : 0;
    var biggest = [
      { name: '折扣', v: w.discount }, { name: '退款', v: w.refund },
      { name: '渠道费', v: w.spend }, { name: '商品成本', v: w.cost }
    ].sort(function (a, b) { return b.v - a.v; })[0];
    var totalBenefit = P.reduce(function (s, p) { return s + (p.benefit || 0); }, 0);

    if (view === 'cockpit') {
      out.main = topAlert
        ? ('健康分 ' + M.health.score + ' 分，' + M.health.band + '。主要毛病：' + topAlert.title + '，点它我带你去。')
        : ('健康分 ' + M.health.score + ' 分，' + M.health.band + '。' + M.health.comment);
      out.backup = [
        '整体转化率 ' + fmtPct(M.kpi.conversion, 2) + '，类目基准 ' + fmtPct(M.bench.conversion, 1) + '。',
        '退款率 ' + fmtPct(M.kpi.refundRate) + '，类目阈值 ' + fmtPct(M.bench.refundRate, 0) + '，售后侧要留意。'
      ];
    } else if (view === 'attribution') {
      out.main = worst
        ? (worst.channel + ' 每花 1 块只回来 ' + worst.roi.toFixed(2) + ' 块，典型的赔钱买流量。')
        : '渠道整体健康，没有 ROI 低于 1 的渠道。';
      out.backup = [
        best ? ('最划算的是 ' + best.channel + '，ROI ' + best.roi.toFixed(2) + '，预算可以往这里倾斜。') : '暂无高 ROI 渠道。',
        '综合 ROI ' + M.kpi.roi.toFixed(2) + '，自然流量成交占比 ' + fmtPct(1 - paid.reduce(function (s, a) { return s + a.gmvm; }, 0) / Math.max(w.gmvm, 1)) + '。'
      ];
    } else if (view === 'products') {
      out.main = topLoser
        ? (topLoser.name + ' 卖得最火却亏 ' + fmtPct(topLoser.margin) + '，卖一单亏一单。')
        : '商品毛利结构健康，没有赔本商品。';
      out.backup = [
        losers.length ? ('赔本爆款有 ' + losers.length + ' 个：' + losers.map(function (s) { return s.name; }).join('、') + '，提价或捆绑是解药。') : '继续关注毛利结构。',
        (M.skus.length >= 3)
          ? ('销量前三的商品贡献了 ' + fmtPct((M.skus[0].gmvm + M.skus[1].gmvm + M.skus[2].gmvm) / Math.max(w.gmvm, 1)) + ' 的 GMV。')
          : ''
      ];
    } else if (view === 'waterfall') {
      out.main = '你的 GMV 有 ' + fmtPct(eatenPct) + ' 被折扣、退款和渠道费吃掉了。';
      out.backup = [
        '虚假繁荣指数 ' + M.prosperity.index.toFixed(3) + '（真实利润 ÷ GMV）。',
        biggest ? ('最大侵蚀项是' + biggest.name + '（' + fmtMoney(biggest.v) + '），值得优先处理。') : ''
      ];
    } else if (view === 'funnel') {
      out.main = '有 ' + fmtPct(cartLoss) + ' 的人加了购物车却不付款，催付是最便宜的解药。';
      out.backup = [
        '最大的流失点在「加购→下单」，流失 ' + fmtPct(cartLoss) + '。',
        '整体转化率 ' + fmtPct(M.kpi.conversion, 2) + '，类目基准 ' + fmtPct(M.bench.conversion, 1) + '。'
      ];
    } else if (view === 'rx') {
      out.main = P.length
        ? ('我开了 ' + P.length + ' 张处方，优先级最高的是「' + P[0].prescription + '」。')
        : '暂时没有需要开的处方，保持现状即可。';
      out.backup = [
        totalBenefit > 0 ? ('预期收益合计 ' + fmtMoney(totalBenefit) + '，先从第一张开始执行。') : '处方收益按当前区间估算。',
        '勾选处方可以带入沙盘推演，验证后再执行。'
      ];
    } else if (view === 'sandbox') {
      var Sx = S || { projected: { deltaProfit: 0, gmvm: 0, roi: null, verdictText: '', breakEven: null } };
      var p = Sx.projected;
      out.main = p.breakEven
        ? ('按这个方案，未来 30 天利润变化 ' + fmtMoney(p.deltaProfit) + '，距盈亏平衡点还有 ' + fmtPct(Math.max(0, p.breakEven.dStar - p.breakEven.current)) + ' 安全垫。')
        : ('按这个方案，未来 30 天利润变化 ' + fmtMoney(p.deltaProfit) + '。');
      out.backup = [
        '预测 GMV ' + fmtMoney(p.gmvm) + '，ROI ' + (p.roi === null ? '—' : p.roi.toFixed(2)) + '。' + p.verdictText,
        p.breakEven ? ('盈亏平衡点在折扣 ' + fmtPct(p.breakEven.dStar) + '，再降就开始亏钱。') : '当前折扣区间内未找到盈亏平衡点。'
      ];
    }
    return out;
  }

  // ================= 漏斗卡点原因候选（design.md §5.4 + 裁定 #5：3 条候选，数据佐证优先） =================
  // stageKey: visit-detail / detail-cart / cart-order / order-pay
  function detectStageCauses(M, stageKey) {
    var table = {
      'visit-detail': ['落地页与广告不符', '首屏加载慢', '类目/人群不匹配'],
      'detail-cart': ['详情页卖点不足', '差评在前', '价格高于竞品'],
      'cart-order': ['无价格锚点/限时券缺失', '大促后涨价', '运费/凑单门槛'],
      'order-pay': ['支付方式受限', '无催付机制', '售后/退款顾虑']
    };
    var raw = table[stageKey] || [];
    var refundHigh = M.kpi.refundRate > M.bench.refundRate;
    var list = raw.map(function (text, i) {
      var priority = false;
      if (stageKey === 'detail-cart' && i === 1 && refundHigh) priority = true;
      if (stageKey === 'order-pay' && i === 2 && refundHigh) priority = true;
      if (stageKey === 'cart-order' && i === 1 && M.promoActive) priority = true;
      if (stageKey === 'visit-detail' && i === 0 && M.kpi.conversion < M.bench.conversion) priority = true;
      return { text: text, priority: priority };
    });
    list.sort(function (a, b) { return (b.priority ? 1 : 0) - (a.priority ? 1 : 0); });
    return list;
  }

  return { detectAlerts: detectAlerts, detectPrescriptions: detectPrescriptions, phrases: phrases, detectStageCauses: detectStageCauses };
});
