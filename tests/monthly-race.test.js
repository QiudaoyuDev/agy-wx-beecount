// Run with: node --test tests/monthly-race.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const pagePath = require.resolve('../miniprogram/pages/report/share_card');

function setup(callCloud) {
  let definition;
  global.getApp = () => ({});
  global.Page = value => { definition = value; };
  global.wx = { showToast() {}, vibrateShort() {}, setClipboardData() {} };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/cloud') return { callCloud };
    if (parent && parent.filename === pagePath && request === '../../utils/appearance') return { getResolvedAppearance: () => ({ primaryColor: '#000' }) };
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  const page = { ...definition, data: structuredClone(definition.data), setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); } };
  page.setData({ ledgerId: 'ledger', selectedMonth: '2026-01', displayYearMonth: '2026年01月' });
  return page;
}
const record = { type: 'expense', amount: 1, date: '2026-01-01', categoryName: '其他' };

test('读取超过300条并传递快照版本', async () => {
  const calls = [];
  const p = setup(async (_, params) => {
    calls.push(params);
    const n = calls.length;
    return { records: Array(50).fill(record), hasMore: n < 7, nextCursor: n < 7 ? { date: '2026-01-01', id: String(n) } : null, snapshotRevision: 12 };
  });
  await p.loadMonthReportData();
  assert.equal(p.data.totalRecordsCount, 350);
  assert.equal(p.data.monthExpense, 350);
  assert.equal(p.data.reportError, false);
  assert.ok(calls.slice(1).every(call => call.expectedRevision === 12));
});

test('缺失或重复游标及快照变化不得呈现部分汇总', async () => {
  for (const kind of ['missing', 'repeated', 'revision', 'date', 'inconsistent', 'records']) {
    let n = 0;
    const p = setup(async () => {
      n++;
      return { records: kind === 'records' ? null : [record], hasMore: kind !== 'inconsistent', nextCursor: kind === 'missing' ? null : { date: kind === 'date' && n === 2 ? '2026-01-02' : '2026-01-01', id: kind === 'date' ? String(n) : 'same' }, snapshotRevision: kind === 'revision' && n === 2 ? 13 : 12 };
    });
    await p.loadMonthReportData();
    assert.equal(p.data.reportError, true, kind);
    assert.equal(p.data.totalRecordsCount, 0, kind);
    assert.ok(n <= 2, kind);
  }
});

test('乱序成功和过期失败均不能覆盖新月份', async () => {
  for (const rejectOld of [false, true]) {
    const pending = [];
    const p = setup((_, params) => new Promise((resolve, reject) => pending.push({ params, resolve, reject })));
    const old = p.loadMonthReportData();
    p.onMonthChange({ detail: { value: '2026-02' } });
    pending[1].resolve({ records: [{ ...record, amount: 9 }], snapshotRevision: 2, hasMore: false, nextCursor: null });
    await new Promise(resolve => setImmediate(resolve));
    if (rejectOld) pending[0].reject(new Error('old')); else pending[0].resolve({ records: [record], snapshotRevision: 1, hasMore: false, nextCursor: null });
    await old;
    assert.equal(p.data.selectedMonth, '2026-02');
    assert.equal(p.data.monthExpense, 9);
    assert.equal(p.data.loading, false);
    assert.equal(p.data.reportError, false);
  }
});

test('静默刷新立即失效预览并禁止复制和保存，过期请求不能结束最新刷新', async () => {
  for (const oldFails of [false, true]) {
    const pending = [], saved = [], copied = [];
    const p = setup(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
    global.wx.setClipboardData = value => copied.push(value.data);
    p.saveImageToAlbum = url => saved.push(url);
    p.setData({ loading: false, reportError: false, posterPreviewUrl: 'old.png', showPosterModal: true, monthExpenseFormatted: '42.00' });
    const old = p.loadMonthReportData({ silent: true });
    assert.equal(p.data.loading, true);
    assert.equal(p.data.posterPreviewUrl, '');
    assert.equal(p.data.showPosterModal, false);
    p.copyTextSummary();
    p.savePosterImage();
    assert.deepEqual(copied, []);
    assert.deepEqual(saved, []);
    const latest = p.loadMonthReportData({ silent: true });
    if (oldFails) pending[0].reject(new Error('stale')); else pending[0].resolve({ records: [record], snapshotRevision: 1, hasMore: false, nextCursor: null });
    await old;
    assert.equal(p.data.loading, true);
    assert.equal(p.data.reportError, false);
    pending[1].resolve({ records: [{ ...record, amount: 9 }], snapshotRevision: 2, hasMore: false, nextCursor: null });
    await latest;
    assert.equal(p.data.loading, false);
    assert.equal(p.data.monthExpense, 9);
    p.copyTextSummary();
    assert.equal(copied.length, 1);
  }
});

test('最新静默刷新失败后保持错误状态并禁止旧数据操作', async () => {
  let reject;
  const p = setup(() => new Promise((_, fail) => { reject = fail; }));
  const copied = [], saved = [];
  global.wx.setClipboardData = value => copied.push(value.data);
  p.saveImageToAlbum = url => saved.push(url);
  p.setData({ loading: false, posterPreviewUrl: 'old.png', showPosterModal: true });
  const request = p.loadMonthReportData({ silent: true });
  reject(new Error('network'));
  await request;
  assert.equal(p.data.loading, false);
  assert.equal(p.data.reportError, true);
  p.copyTextSummary(); p.savePosterImage();
  assert.deepEqual(copied, []);
  assert.deepEqual(saved, []);
});
