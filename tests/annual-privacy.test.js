// Run with: node --test tests/annual-privacy.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const pagePath = require.resolve('../miniprogram/pages/report/annual_report');

function setup(callCloud = async () => ({ records: [], snapshotRevision: 1, hasMore: false, nextCursor: null })) {
  let definition;
  global.getApp = () => ({});
  global.Page = page => { definition = page; };
  global.wx = { vibrateShort() {} };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath) {
      if (request === '../../utils/cloud') return { callCloud };
      if (request === '../../utils/appearance') return { getResolvedAppearance: () => ({ primaryColor: '#111', incomeColor: '#222', expenseColor: '#333' }) };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  return { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); } };
}

function render(page) {
  const text = [];
  const ctx = new Proxy({ fillText(value) { text.push(String(value)); } }, { get(target, key) { return key in target ? target[key] : () => {}; }, set(target, key, value) { target[key] = value; return true; } });
  page.drawPosterOnCanvas(ctx, null, 750, 1720, () => {});
  return text;
}

test('年度海报隐私覆盖所有金额，公开模式保留金额及负结余符号', () => {
  const p = setup();
  p.setData({ annualExpenseFormatted: '111.11', annualIncomeFormatted: '222.22', annualBalanceFormatted: '333.33', annualBalanceNum: -1, monthlyAverageExpenseFormatted: '444.44', annualCategories: [{ name: '餐饮', amountFormatted: '555.55', percent: 20 }], largestExpenseRecord: { categoryName: '餐饮', amountFormatted: '666.66' }, largestIncomeRecord: { categoryName: '工资', amountFormatted: '777.77' }, firstRecord: { categoryName: '餐饮', amountFormatted: '888.88' } });
  const values = ['111.11', '222.22', '333.33', '444.44', '555.55', '666.66', '777.77', '888.88'];
  const visible = render(p).join('|');
  for (const value of values) assert.ok(visible.includes(value), value);
  assert.ok(visible.includes('-¥ 333.33'));
  p.setData({ hidePosterAmount: true });
  const hidden = render(p).join('|');
  for (const value of values) assert.ok(!hidden.includes(value), value);
  assert.equal((hidden.match(/\*\*\*\*/g) || []).length, 8);
  assert.ok(hidden.includes('20%'));
});

test('旧年份请求不能提前结束新请求加载，也不能覆盖新结果', async () => {
  for (const oldFirst of [true, false]) {
    const pending = [];
    const p = setup((route, payload) => new Promise((resolve, reject) => pending.push({ payload, resolve, reject })));
    p.setData({ ledgerId: 'ledger', selectedYear: '2025' });
    const first = p.loadAnnualData();
    p.setData({ selectedYear: '2026' });
    const second = p.loadAnnualData();
    const oldResult = { records: [{ date: '2025-01-01', type: 'expense', amount: 100 }], snapshotRevision: 1, hasMore: false, nextCursor: null };
    const newResult = { records: [{ date: '2026-01-01', type: 'expense', amount: 200 }], snapshotRevision: 1, hasMore: false, nextCursor: null };
    if (oldFirst) {
      pending[0].resolve(oldResult);
      await first;
      assert.equal(p.data.loading, true);
      pending[1].resolve(newResult);
      await second;
    } else {
      pending[1].resolve(newResult);
      await second;
      pending[0].resolve(oldResult);
      await first;
    }
    assert.equal(p.data.annualExpense, 200);
    assert.equal(p.data.loading, false);
  }
});

test('超过500条时读取所有页并固定快照版本', async () => {
  let calls = 0;
  const p = setup(async (route, payload) => {
    calls++;
    assert.equal(payload.expectedRevision, calls === 1 ? undefined : 7);
    return { records: Array.from({ length: calls <= 10 ? 50 : 1 }, () => ({ date: '2026-01-01', type: 'expense', amount: 1 })), snapshotRevision: 7, hasMore: calls <= 10, nextCursor: calls <= 10 ? { date: '2026-01-01', id: String(calls) } : null };
  });
  p.setData({ ledgerId: 'ledger', selectedYear: '2026' });
  await p.loadAnnualData();
  assert.equal(calls, 11);
  assert.equal(p.data.annualExpense, 501);
  assert.equal(p.data.annualLoadError, '');
});

test('坏游标或快照变更时报告错误，不展示部分统计', async () => {
  for (const mode of ['missing', 'contradiction', 'invalid', 'backwards', 'repeated', 'revision', 'reject']) {
    let calls = 0;
    const p = setup(async () => {
      calls++;
      if (mode === 'missing') return { records: [], snapshotRevision: 1, hasMore: true };
      if (mode === 'contradiction') return { records: [], snapshotRevision: 1, hasMore: false, nextCursor: { date: '2026-01-01', id: 'a' } };
      if (mode === 'invalid') return { records: [], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 1 } };
      if (calls === 1) return { records: [{ date: '2026-01-01', type: 'expense', amount: 10 }], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 'a' } };
      if (mode === 'reject') throw new Error('RECORD_SNAPSHOT_CHANGED');
      if (mode === 'backwards') return { records: [], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-02-01', id: 'b' } };
      return { records: [], snapshotRevision: mode === 'revision' ? 2 : 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 'a' } };
    });
    p.setData({ ledgerId: 'ledger', selectedYear: '2026', annualExpense: 999 });
    await p.loadAnnualData();
    assert.ok(p.data.annualLoadError, mode);
    assert.equal(p.data.annualExpense, 999, mode);
  }
});

test('页面负结余显示负号，预览使用导出的 Canvas 图片', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pages/report/annual_report.wxml'), 'utf8');
  assert.match(wxml, /annualBalanceNum >= 0 \? '\+' : '-'/);
  assert.match(wxml, /src="{{posterPreviewUrl}}"/);
});
