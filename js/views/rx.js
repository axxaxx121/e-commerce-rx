// js/views/rx.js — 处方笺视图（design.md §4.4）
// Rx 处方卡（℞ 水印/编号/级别徽章/诊断/用法用量/预期疗效/注意事项/勾选）+ 底部操作栏（已选计数 + 带入沙盘推演）
// 勾选处方的沙盘预设合并后写入 store.sandboxParams（Step 16 沙盘视图消费）
(function () {
  'use strict';
  var Rx = window.Rx = window.Rx || {};
  Rx.views = Rx.views || {};

  // 合并多张处方预设：预算逐渠道覆盖，转化假设/折扣/退款假设后者覆盖
  function mergePresets(list) {
    var params = { channelBudget: {}, convBoost: null, discount: 0, refundReduction: 0 };
    list.forEach(function (sp) {
      if (!sp) return;
      if (sp.channelBudget) Object.assign(params.channelBudget, sp.channelBudget);
      if (sp.convBoost) params.convBoost = sp.convBoost;
      if (typeof sp.discount === 'number') params.discount = sp.discount;
      if (typeof sp.refundReduction === 'number') params.refundReduction = sp.refundReduction;
    });
    return params;
  }

  Rx.views.rx = {
    template: `
      <div class="rx-view">
        <div class="rx-grid">
          <div v-for="(p, i) in prescriptions" :key="p.id" class="rx-card card" :class="{ 'rx-top': i === 0 }" @click="toggle(p.id)">
            <span class="rx-mark">℞</span>
            <div class="rx-head">
              <span class="rx-no">编号 {{ noOf(i) }}</span>
              <span class="rx-date">{{ today }}</span>
              <span v-if="p.level" class="status-tag" :class="'st-' + p.level">{{ p.level === 'critical' ? '🚨 严重' : '⚠️ 注意' }}</span>
              <label class="rx-check" @click.stop>
                <input type="checkbox" :checked="selected[p.id]" @change="toggle(p.id)"><span>已选</span>
              </label>
            </div>
            <div class="rx-disease">诊断：{{ p.disease }}</div>
            <div class="rx-diag">{{ p.diagnosis }}</div>
            <div class="rx-pres">处方：{{ p.prescription }}</div>
            <ol class="rx-steps"><li v-for="(s, j) in p.steps" :key="j">{{ s }}</li></ol>
            <div class="rx-foot">
              <span class="rx-benefit">预期疗效：{{ p.benefitText }}</span>
              <span class="rx-risk">注意：{{ p.risk }}</span>
            </div>
          </div>
        </div>
        <div class="rx-bar">
          <span class="rx-count">已选 {{ selectedCount }} / {{ prescriptions.length }} 张</span>
          <button class="btn-primary" :disabled="!selectedCount" @click="toSandbox">带入沙盘推演 →</button>
        </div>
      </div>`,
    data: function () {
      return {
        store: Rx.store,
        storeActions: Rx.storeActions,
        today: '2026-08-20',
        selected: {}
      };
    },
    computed: {
      prescriptions: function () { return Rx.rxCurrent.value; },
      selectedCount: function () {
        var self = this;
        return this.prescriptions.filter(function (p) { return self.selected[p.id]; }).length;
      }
    },
    watch: {
      prescriptions: {
        immediate: true,
        handler: function (list) {
          var self = this;
          list.forEach(function (p) {
            if (!(p.id in self.selected)) self.selected[p.id] = true; // 默认全选
          });
        }
      }
    },
    methods: {
      noOf: function (i) {
        return 'Rx-2026-0820-' + String(i + 1).padStart(2, '0');
      },
      toggle: function (id) {
        this.selected[id] = !this.selected[id];
      },
      toSandbox: function () {
        var self = this;
        var presets = this.prescriptions
          .filter(function (p) { return self.selected[p.id]; })
          .map(function (p) { return p.sandboxPreset; });
        Rx.storeActions.setSandboxParams(mergePresets(presets));
        Rx.storeActions.setView('sandbox');
      }
    }
  };
})();
