// js/import.js — CSV 导入（design.md §5.1 + 裁定 #7/#10；仅浏览器运行）
// 表头别名模糊匹配 / UTF-8 BOM 兼容 / GBK 乱码检测 / 逐行校验错误分级（致命=中止，行级=跳过+报告）
// 模板下载（带 BOM）/ 导出演示数据 / 大促期设置 / 导入后自动切「我的数据」并全站重算
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};

  // ---- 表头别名（模糊匹配，同义词命中即认为匹配） ----
  var ALIASES = {
    '订单号': ['订单号', 'orderid', 'order_id'],
    '日期': ['日期', 'date', '时间'],
    '商品SKU': ['商品SKU', 'sku', '商品sku', '商品编号'],
    '渠道': ['渠道', '渠道名', 'channel'],
    '订单状态': ['订单状态', '状态', 'status'],
    '实付金额': ['实付金额', '实付', '成交金额', 'amount'],
    '吊牌价': ['吊牌价', '原价', 'listprice'],
    '优惠券金额': ['优惠券金额', '券金额', '优惠券', 'coupon'],
    '折扣金额': ['折扣金额', '折扣', 'discount'],
    '退款金额': ['退款金额', '退款', 'refund'],
    '数量': ['数量', '件数', 'qty', 'quantity'],
    '曝光量': ['曝光量', '曝光', 'exposure'],
    '点击量': ['点击量', '点击', 'clicks'],
    '访客数': ['访客数', '访客', 'uv', 'visitors'],
    '详情浏览人数': ['详情浏览人数', '详情浏览', '详情', 'detailviews'],
    '加购人数': ['加购人数', '加购', 'cartadds'],
    '渠道花费': ['渠道花费', '花费', 'spend', '广告花费'],
    '商品名称': ['商品名称', '名称', 'name'],
    '类目': ['类目', '品类', 'category'],
    '成本价': ['成本价', '成本', 'cost'],
    '售价': ['售价', '销售价', 'price'],
    '当前库存': ['当前库存', '库存', 'stock'],
    'SKU': ['SKU', 'sku', '商品SKU', '商品sku']
  };

  // ---- 模板定义（design.md §5.1；含修正字段） ----
  var TEMPLATES = {
    orders: {
      name: '订单数据.csv',
      headers: ['订单号', '日期', '商品SKU', '渠道', '订单状态', '实付金额', '吊牌价', '优惠券金额', '折扣金额', '退款金额', '数量'],
      required: ['订单号', '日期', '商品SKU', '渠道', '订单状态', '实付金额', '吊牌价', '优惠券金额', '折扣金额', '退款金额', '数量']
    },
    traffic: {
      name: '流量数据.csv',
      headers: ['日期', '渠道', '曝光量', '点击量', '访客数', '详情浏览人数', '加购人数', '渠道花费'],
      required: ['日期', '渠道', '曝光量', '点击量', '访客数', '详情浏览人数', '加购人数', '渠道花费']
    },
    products: {
      name: '商品数据.csv',
      headers: ['SKU', '商品名称', '类目', '成本价', '售价', '当前库存'],
      required: ['SKU', '商品名称', '类目', '成本价', '售价', '当前库存']
    }
  };

  // ---- 工具 ----
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function parseDate(s) {
    var t = String(s).trim();
    var m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
    return m[1] + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
  }
  function parseNum(s) {
    var v = parseFloat(String(s).replace(/,/g, '').trim());
    return isFinite(v) ? v : null;
  }
  function escapeCsv(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function download(name, rows) {
    var csv = '﻿' + rows.map(function (r) { return r.map(escapeCsv).join(','); }).join('\r\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // 自研 CSV 解析器（引号感知，支持 "" 转义与引号内逗号；不依赖 PapaParse）
  function parseCsv(text) {
    var rows = [];
    var row = [], field = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        row.push(field); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length) {
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
    }
    return rows;
  }

  // 原生 file.text() 读取（无 FileReader；乱码字符 U+FFFD 判定 GBK）
  // 文件属性访问全部防护：即使对象异常也走异步错误路径，阶段状态可见
  function readText(file) {
    var label;
    try { label = file.name + '（' + file.size + ' 字节）'; }
    catch (e) { label = '[文件对象异常: ' + String((e && e.message) || e) + ']'; }
    stage('读取文件 ' + label);
    return file.text().then(function (text) {
      var gbk = text.indexOf('�') >= 0;
      stage('读取完成 ' + label + (gbk ? '（疑似 GBK 乱码）' : ''));
      return { gbk: gbk, text: gbk ? null : text };
    }, function (e) {
      stage('读取失败 ' + label + '：' + String((e && e.message) || e));
      return { gbk: false, text: null, error: '文件读取失败：' + ((e && e.message) || e) };
    });
  }

  // ---- 表头匹配：返回 规范名 → 实际列名 的映射；缺失必填列 → null ----
  function matchHeaders(headerRow, templateKey) {
    var def = TEMPLATES[templateKey];
    var map = {};
    headerRow.forEach(function (h, i) {
      var n = norm(h);
      Object.keys(ALIASES).forEach(function (canon) {
        if (map[canon] !== undefined) return;
        if (ALIASES[canon].some(function (a) { return norm(a) === n; })) map[canon] = i;
      });
    });
    var missing = def.required.filter(function (c) { return map[c] === undefined; });
    if (missing.length) return { map: map, missing: missing };
    return { map: map, missing: [] };
  }

  // ---- 逐行校验（返回 {ok:[], skipped:[{row, reason}]}） ----
  function validateRows(rawRows, templateKey, map) {
    var ok = [], skipped = [];
    rawRows.forEach(function (r, idx) {
      var line = idx + 2; // 含表头行号
      function get(c) { return map[c] !== undefined ? r[map[c]] : undefined; }
      function fail(reason) { skipped.push({ line: line, reason: reason }); }

      if (templateKey === 'orders') {
        var date = parseDate(get('日期'));
        var status = String(get('订单状态') == null ? '' : get('订单状态')).trim();
        var paid = parseNum(get('实付金额')), listPrice = parseNum(get('吊牌价'));
        var coupon = parseNum(get('优惠券金额')), discount = parseNum(get('折扣金额'));
        var refund = parseNum(get('退款金额')), qty = parseNum(get('数量'));
        if (!date) return fail('日期不可解析');
        if (['已支付', '未支付', '已退款'].indexOf(status) < 0) return fail('订单状态非法：' + status);
        if (paid === null || paid < 0) return fail('实付金额非法');
        if (listPrice === null || listPrice < 0) return fail('吊牌价非法');
        if (coupon === null || coupon < 0 || discount === null || discount < 0 || refund === null || refund < 0) return fail('金额列存在负数/非法值');
        if (qty === null || qty < 1 || qty % 1 !== 0) return fail('数量非法');
        ok.push({
          orderId: String(get('订单号')), date: date, sku: String(get('商品SKU')).trim(),
          channel: String(get('渠道')).trim(), status: status,
          paid: Math.round(paid * 100) / 100, listPrice: Math.round(listPrice * 100) / 100,
          coupon: Math.round(coupon * 100) / 100, discount: Math.round(discount * 100) / 100,
          refund: Math.round(refund * 100) / 100, qty: qty
        });
      } else if (templateKey === 'traffic') {
        var tdate = parseDate(get('日期'));
        if (!tdate) return fail('日期不可解析');
        var nums = ['曝光量', '点击量', '访客数', '详情浏览人数', '加购人数', '渠道花费'].map(function (c) { return parseNum(get(c)); });
        if (nums.some(function (v) { return v === null || v < 0; })) return fail('数值列存在负数/非法值');
        ok.push({
          date: tdate, channel: String(get('渠道')).trim(),
          exposure: nums[0], clicks: nums[1], visitors: nums[2],
          detailViews: nums[3], cartAdds: nums[4], spend: Math.round(nums[5] * 100) / 100
        });
      } else { // products
        var cost = parseNum(get('成本价')), price = parseNum(get('售价')), stock = parseNum(get('当前库存'));
        if (cost === null || cost < 0 || price === null || price < 0 || stock === null || stock < 0) return fail('成本/售价/库存非法');
        ok.push({
          sku: String(get('SKU')).trim(), name: String(get('商品名称')).trim(),
          category: String(get('类目')).trim(),
          cost: Math.round(cost * 100) / 100, price: Math.round(price * 100) / 100, stock: Math.round(stock)
        });
      }
    });
    return { ok: ok, skipped: skipped };
  }

  // ---- 组装 rawData（裁定 #10：渠道前 7 按出现顺序占槽，其余合并「其他」） ----
  function buildRawData(ordersOk, trafficOk, productOk, promoPeriod) {
    var productSet = {};
    productOk.forEach(function (p) { productSet[p.sku] = p; });
    var channelOrder = [];
    trafficOk.forEach(function (t) { if (channelOrder.indexOf(t.channel) < 0) channelOrder.push(t.channel); });

    // 引用一致性（警告级：跳过并记录）
    var refSkipped = [];
    var orders = [];
    ordersOk.forEach(function (o) {
      if (!productSet[o.sku]) { refSkipped.push({ line: '-', reason: '订单商品 ' + o.sku + ' 不在商品表中' }); return; }
      if (channelOrder.indexOf(o.channel) < 0) { refSkipped.push({ line: '-', reason: '订单渠道 ' + o.channel + ' 不在流量表中' }); return; }
      orders.push(o);
    });

    // 渠道槽位（前 7 + 其他）
    var channels = channelOrder.slice(0, 7).map(function (k, i) { return { key: k, slot: i + 1 }; });
    var rest = channelOrder.slice(7);
    var channelKey = function (k) { return channels.some(function (c) { return c.key === k; }) ? k : '其他'; };
    if (rest.length) channels.push({ key: '其他', slot: 8 });
    var traffic = trafficOk.map(function (t) {
      var k = channelKey(t.channel);
      return { date: t.date, channel: k, exposure: t.exposure, clicks: t.clicks, visitors: t.visitors, detailViews: t.detailViews, cartAdds: t.cartAdds, spend: t.spend };
    });
    var ord = orders.map(function (o) { o.channel = channelKey(o.channel); return o; });

    // 时间跨度
    var dates = [];
    traffic.forEach(function (t) { dates.push(t.date); });
    ord.forEach(function (o) { dates.push(o.date); });
    var span = dates.length ? {
      start: dates.sort()[0],
      end: dates.sort()[dates.length - 1],
      promoStart: promoPeriod ? promoPeriod.start : null,
      promoEnd: promoPeriod ? promoPeriod.end : null
    } : null;

    // 渠道日预算（沙盘滑杆用）
    var chSpend = {}, chDays = {};
    traffic.forEach(function (t) {
      chSpend[t.channel] = (chSpend[t.channel] || 0) + t.spend;
      chDays[t.channel] = (chDays[t.channel] || 0) + 1;
    });
    channels.forEach(function (c) {
      c.spendPerDay = chDays[c.key] ? Math.round(chSpend[c.key] / chDays[c.key] * 100) / 100 : 0;
      c.roi = null;
      c.ctr = 0.6;
    });

    return {
      span: span,
      channels: channels,
      products: productOk,
      orders: ord,
      traffic: traffic,
      refSkipped: refSkipped
    };
  }

  // 阶段进度钩子（面板 UI 显示；控制台同步输出）
  var stageHook = null;
  function stage(msg) {
    console.log('[import]', msg);
    if (stageHook) stageHook(msg);
  }

  // 入参归一化：FileList / 单个 File / 数组 均可（pick 存的是单个 File，曾因 forEach 打在 File 上抛错）
  function asList(x) {
    if (x == null) return [];
    if (Array.isArray(x)) return x;
    if (typeof x.length === 'number' && typeof x.item === 'function') return Array.prototype.slice.call(x);
    return [x];
  }

  // ---- 主导入流程：解析三文件 → 校验 → 组装 → 写入 store ----
  function importFiles(files) {
    var need = { orders: null, traffic: null, products: null };
    asList(files.orders).forEach(function (f) { need.orders = f; });
    asList(files.traffic).forEach(function (f) { need.traffic = f; });
    asList(files.products).forEach(function (f) { need.products = f; });

    var missing = Object.keys(need).filter(function (k) { return !need[k]; });
    if (missing.length) {
      return Promise.resolve({ fatal: '缺少文件：' + missing.map(function (k) { return TEMPLATES[k].name; }).join('、') });
    }

    function parseOne(key, file) {
      return readText(file).then(function (r) {
        if (r.error) return { fatal: file.name + ' 读取失败' };
        if (r.gbk) return { fatal: file.name + ' 疑似 GBK 编码（乱码）。请用 Excel 打开后「另存为 CSV UTF-8」再导入' };
        stage('解析 CSV ' + file.name);
        var data = parseCsv(r.text.replace(/^﻿/, ''));
        stage('解析完成 ' + file.name + '（' + data.length + ' 行）');
        if (!data.length || !data[0].length) return { fatal: file.name + ' 内容为空' };
        var headers = data[0].map(function (h) { return String(h); });
        var matched = matchHeaders(headers, key);
        if (matched.missing.length) return { fatal: file.name + ' 缺少必填列：' + matched.missing.join('、') };
        var rows = data.slice(1).map(function (cells) { return cells; });
        stage('校验 ' + file.name);
        var vr = validateRows(rows, key, matched.map);
        stage('校验完成 ' + file.name + '（成功 ' + vr.ok.length + ' / 跳过 ' + vr.skipped.length + '）');
        return vr;
      });
    }

    return Promise.all([
      parseOne('orders', need.orders),
      parseOne('traffic', need.traffic),
      parseOne('products', need.products)
    ]).then(function (results) {
      stage('三文件解析完毕');
      var fatal = results.find(function (r) { return r.fatal; });
      var report = {
        orders: results[0], traffic: results[1], products: results[2],
        fatal: fatal ? fatal.fatal : null
      };
      if (fatal) { stage('致命错误：' + fatal.fatal); return report; }

      stage('组装数据');
      var raw = buildRawData(results[0].ok, results[1].ok, results[2].ok, Rx.store.promoPeriod);
      stage('组装完成（订单 ' + raw.orders.length + ' / 流量 ' + raw.traffic.length + '）');
      if (!raw.span) return { fatal: '日期字段全部无法解析，未生成数据' };
      report.refSkipped = raw.refSkipped;
      stage('写入数据并重算');
      Rx.storeActions.setImportedData(raw, report);
      stage('导入完成');
      return report;
    });
  }

  // ---- 模板下载 / 导出演示数据 ----
  function downloadTemplates() {
    Object.keys(TEMPLATES).forEach(function (k) {
      download(TEMPLATES[k].name, [TEMPLATES[k].headers]);
    });
  }
  function exportDemo() {
    var raw = Rx.store.demoData;
    var rows = {
      orders: [TEMPLATES.orders.headers].concat(raw.orders.map(function (o) {
        return [o.orderId, o.date, o.sku, o.channel, o.status, o.paid, o.listPrice, o.coupon, o.discount, o.refund, o.qty];
      })),
      traffic: [TEMPLATES.traffic.headers].concat(raw.traffic.map(function (t) {
        return [t.date, t.channel, t.exposure, t.clicks, t.visitors, t.detailViews, t.cartAdds, t.spend];
      })),
      products: [TEMPLATES.products.headers].concat(raw.products.map(function (p) {
        return [p.sku, p.name, p.category, p.cost, p.price, p.stock];
      }))
    };
    download(TEMPLATES.orders.name, rows.orders);
    download(TEMPLATES.traffic.name, rows.traffic);
    download(TEMPLATES.products.name, rows.products);
  }

  // ---- 导入面板组件 ----
  Rx.importPanel = {
    template: `
      <div class="modal-mask" v-if="store.importOpen" @click.self="close">
        <div class="modal">
          <div class="modal-hd">
            <h3 class="card-title">导入数据（CSV）</h3>
            <button class="btn" @click="close">关闭</button>
          </div>
          <div class="modal-body">
            <div class="import-row">
              <span class="import-label">模板</span>
              <button class="btn" @click="downloadTemplates">下载三张模板（UTF-8 BOM，Excel 可用）</button>
              <button class="btn" @click="exportDemo">导出演示数据为 CSV</button>
            </div>
            <div class="import-row">
              <span class="import-label">订单数据</span>
              <input type="file" accept=".csv" @change="pick('orders', $event)">
              <span class="import-file">{{ picked.orders ? picked.orders.name : '未选择' }}</span>
            </div>
            <div class="import-row">
              <span class="import-label">流量数据</span>
              <input type="file" accept=".csv" @change="pick('traffic', $event)">
              <span class="import-file">{{ picked.traffic ? picked.traffic.name : '未选择' }}</span>
            </div>
            <div class="import-row">
              <span class="import-label">商品数据</span>
              <input type="file" accept=".csv" @change="pick('products', $event)">
              <span class="import-file">{{ picked.products ? picked.products.name : '未选择' }}</span>
            </div>
            <div class="import-row">
              <span class="import-label">大促期设置</span>
              <input class="topbar-date" type="date" v-model="promoStart">
              <input class="topbar-date" type="date" v-model="promoEnd">
              <button class="btn" @click="savePromo">保存</button>
              <span class="import-file" v-if="store.promoPeriod">已设：{{ store.promoPeriod.start }} ~ {{ store.promoPeriod.end }}</span>
              <span class="import-file" v-else>未设置（战报速览将对比最近 30 天 vs 前 30 天）</span>
            </div>
            <div class="import-row">
              <button class="btn-primary" :disabled="busy" @click="doImport">{{ busy ? '导入中…' : '开始导入' }}</button>
              <span class="import-file" v-if="busy">状态：{{ status }}</span>
            </div>
            <div class="import-report" v-if="report">
              <template v-if="report.fatal">
                <span class="status-tag st-critical">🚨 {{ report.fatal }}</span>
              </template>
              <template v-else>
                <span class="status-tag st-good">✅ 导入成功，已切换「我的数据」并全站重算</span>
                <div class="import-stats">
                  <div v-for="r in reportRows" :key="r.name">{{ r.name }}：成功 {{ r.ok }} 行 / 跳过 {{ r.skip }} 行</div>
                </div>
                <div v-if="report.refSkipped && report.refSkipped.length" class="import-stats">
                  引用缺失跳过 {{ report.refSkipped.length }} 行（订单渠道/商品不在对应表中）
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>`,
    data: function () {
      // picked 容器整体 markRaw：文件对象绝不进入 Vue 响应式（代理过的 File 访问 .name 会抛 Illegal invocation）
      var picked = (typeof Vue !== 'undefined' && Vue.markRaw) ? Vue.markRaw({}) : {};
      return { store: Rx.store, storeActions: Rx.storeActions, picked: picked, report: null, busy: false, promoStart: '', promoEnd: '', status: '' };
    },
    created: function () {
      var self = this;
      Rx.importer.setStageHook(function (msg) { self.status = msg; });
    },
    computed: {
      reportRows: function () {
        if (!this.report || this.report.fatal) return [];
        return ['orders', 'traffic', 'products'].map(function (k) {
          return { name: TEMPLATES[k].name, ok: (this.report[k] ? this.report[k].ok.length : 0), skip: (this.report[k] ? this.report[k].skipped.length : 0) };
        }, this);
      }
    },
    methods: {
      close: function () { Rx.storeActions.toggleImport(false); },
      pick: function (key, e) {
        if (e.target.files && e.target.files[0]) {
          // Vue reactive 会代理 File 对象导致 FileReader 拒绝读取（经典陷阱）——markRaw 脱离代理
          this.picked[key] = Vue.markRaw(e.target.files[0]);
        }
      },
      downloadTemplates: downloadTemplates,
      exportDemo: exportDemo,
      savePromo: function () {
        if (!this.promoStart || !this.promoEnd || this.promoStart > this.promoEnd) return;
        Rx.storeActions.setPromoPeriod({ start: this.promoStart, end: this.promoEnd });
      },
      doImport: function () {
        var self = this;
        this.busy = true;
        this.status = '准备…';
        // 看门狗：30 秒未完成强制解除 busy，防永久卡死
        clearTimeout(this.watchdog);
        this.watchdog = setTimeout(function () {
          if (self.busy) {
            self.busy = false;
            self.report = { fatal: '导入超时（30 秒）。请查看控制台 [import] 日志最后停在哪一步。' };
          }
        }, 30000);
        var p;
        try {
          p = importFiles(this.picked);
        } catch (e) {
          // 同步段异常：面板显示错误原文 + 堆栈首行；控制台输出完整堆栈
          clearTimeout(this.watchdog);
          var detail = String((e && e.message) || e);
          var where = (e && e.stack) ? String(e.stack).split('\n').slice(0, 2).join(' | ') : '';
          console.error('[import] 同步异常', e);
          this.report = { fatal: '导入异常（同步段）：' + detail + (where ? ' @ ' + where : '') };
          this.busy = false;
          return;
        }
        p.then(function (report) {
          clearTimeout(self.watchdog);
          self.report = report;
          self.busy = false;
        }).catch(function (e) {
          clearTimeout(self.watchdog);
          self.report = { fatal: '导入异常：' + (e && e.message ? e.message : e) };
          self.busy = false;
        });
      }
    }
  };

  Rx.importer = {
    importFiles: importFiles, downloadTemplates: downloadTemplates, exportDemo: exportDemo,
    parseCsv: parseCsv, matchHeaders: matchHeaders, validateRows: validateRows, buildRawData: buildRawData,
    setStageHook: function (fn) { stageHook = fn; },
    TEMPLATES: TEMPLATES
  };
})();
