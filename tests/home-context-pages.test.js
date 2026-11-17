const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');

function setup(target) {
  const file = require.resolve(target);
  let definition;
  const requests = [];
  const app = { globalData: { currentLedger: { _id: 'current', name: '当前账本' }, user: {} }, whenLoginReady(fn) { fn(); } };
  global.getApp = () => app;
  global.Page = value => { definition = value; };
  global.wx = { vibrateShort() {}, switchTab() {}, showToast() {}, setClipboardData(o) { global.clipboard = o.data; } };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === file && request === '../../utils/cloud') return { callCloud: (action, params) => new Promise(resolve => requests.push({ params, resolve })) };
    return original.apply(this, arguments);
  };
  delete require.cache[file];
  try { require(file); } finally { Module._load = original; }
  const page = { ...definition, data: structuredClone(definition.data), setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); } };
  return { page, requests, app };
}

test('calendar inherits month and ledger, validates date, and supports legacy date', () => {
  let t = setup('../miniprogram/pages/calendar/calendar');
  t.page.onLoad({ month: '2024-02', date: '2024-02-31', ledgerId: 'other', hideAmount: 'true' });
  assert.equal(t.page.data.selectedDate, '2024-02-01');
  assert.equal(t.page.data.hideAmount, true);
  assert.deepEqual([t.requests[0].params.ledgerId, t.requests[0].params.start, t.requests[0].params.end], ['other', '2024-02-01', '2024-03-01']);
  t = setup('../miniprogram/pages/calendar/calendar');
  t.page.onLoad({ date: '2024-02-29', month: 'invalid', hideAmount: 'false' });
  assert.equal(t.page.data.selectedDate, '2024-02-29');
  assert.equal(t.page.data.selectedMonth, '2024-02');
  assert.equal(t.page.data.hideAmount, false);
  t.page.onMonthChange({ detail: { value: '2024-13' } });
  assert.equal(t.page.data.selectedMonth, '2024-02');
});

test('calendar ignores stale cross-month responses and propagates privacy on editor return', async () => {
  const t = setup('../miniprogram/pages/calendar/calendar');
  t.page.onLoad({ month: '2024-12', ledgerId: 'other', hideAmount: 'true' });
  t.page.nextMonth();
  assert.equal(t.requests[1].params.start, '2025-01-01');
  t.requests[1].resolve({ records: [] }); await new Promise(setImmediate);
  t.requests[0].resolve({ records: [{ date: '2024-12-01', amount: 123, type: 'expense' }] }); await new Promise(setImmediate);
  assert.equal(t.page.data.selectedDate, '2025-01-01');
  assert.equal(t.page.data.monthExpense, 0);
  t.page.addRecordForSelectedDate();
  assert.match(t.app.globalData.pendingRecordContext.returnUrl, /hideAmount=true/);
});

test('calendar template masks every rendered amount', () => {
  const wxml = fs.readFileSync('miniprogram/pages/calendar/calendar.wxml', 'utf8');
  for (const field of ['monthExpenseFormatted', 'monthIncomeFormatted', 'item.expenseShort', 'item.incomeShort', 'selectedDayExpenseFormatted', 'selectedDayIncomeFormatted', 'item.amountFormatted']) {
    assert.match(wxml, new RegExp('hideAmount[^\\n]*' + field.replace('.', '\\.')));
  }
});

test('poster inherits privacy and validates month without mislabeling a different ledger', () => {
  const t = setup('../miniprogram/pages/report/share_card');
  t.page.onLoad({ month: '2024-12', ledgerId: 'other', hideAmount: 'true' });
  assert.equal(t.page.data.hideAmount, true);
  assert.equal(t.page.data.ledgerName, '日常账本');
  assert.deepEqual([t.requests[0].params.start, t.requests[0].params.end, t.requests[0].params.ledgerId], ['2024-12-01', '2025-01-01', 'other']);
  t.page.onMonthChange({ detail: { value: '2024-00' } });
  assert.equal(t.page.data.selectedMonth, '2024-12');
  t.page.setData({ loading: false, monthExpenseFormatted: '9876.54', monthIncomeFormatted: '1234.56', dailyAverageFormatted: '999.99', topCategories: [{ name: '餐饮', amountFormatted: '9876.54', percent: 100 }] });
  t.page.copyTextSummary();
  assert.doesNotMatch(global.clipboard, /9876\.54|1234\.56|999\.99/);
  const wxml = fs.readFileSync('miniprogram/pages/report/share_card.wxml', 'utf8');
  for (const field of ['monthExpenseFormatted', 'monthIncomeFormatted', 'balanceFormatted', 'dailyAverageFormatted', 'item.amountFormatted', 'largestExpense.amountFormatted']) assert.match(wxml, new RegExp('hideAmount[^\\n]*' + field.replace('.', '\\.')));
});
