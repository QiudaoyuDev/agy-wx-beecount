const test = require('node:test');
const assert = require('node:assert/strict');
const helpers = require('../cloudfunctions/yueji/analysis.helpers');
let definition;
const app = { globalData: { isLoggedIn: true, currentLedger: { _id: 'ledger-a' }, openid: 'user-a' } };
global.getApp = () => app;
global.Page = value => { definition = value; };
require('../miniprogram/pages/analytics/analytics');
function makePage() {
  const p = { ...definition, data: structuredClone(definition.data) };
  Object.assign(p.data, { currentLedger: { _id: 'ledger-a' }, currentYear: 2025, currentMonth: 2 });
  p.setData = (data, done) => { Object.assign(p.data, data); if (done) done(); };
  return p;
}
function setup() {
  const pending = [];
  global.wx = { cloud: { callFunction: o => pending.push(o) } };
  return pending;
}
function success(o, income, expense = 0) {
  o.success({ result: { success: true, data: { overview: { income, expense, incomeCount: 1, expenseCount: 0, recordCount: 1 }, categories: [], incomeCategories: [] } } });
}
test('年月切换传入后端识别的账期', async () => {
  const pending = setup(); const p = makePage();
  const month = p.loadAnalysisData(); assert.equal(pending[0].data.payload.anchor, '2025-02'); success(pending[0], 0); await month;
  p.data.mode = 'year'; const year = p.loadAnalysisData(); assert.equal(pending[1].data.payload.anchor, '2025'); success(pending[1], 0); await year;
});
test('旧筛选请求的成功或失败不能覆盖新筛选，也不能结束加载', async () => {
  const pending = setup(); const p = makePage();
  p.data.type = 'income'; const old = p.loadAnalysisData();
  p.data.mode = 'all'; const fresh = p.loadAnalysisData();
  success(pending[0], 200); await old; assert.equal(p.data.loading, true);
  success(pending[1], 100); await fresh; assert.equal(p.data.totalAmount, '100.00');
  p.data.mode = 'month'; const older = p.loadAnalysisData(); p.data.mode = 'all'; const newer = p.loadAnalysisData();
  pending[2].fail(new Error('old failure')); await older; assert.equal(p.data.loading, true);
  success(pending[3], 75); await newer; assert.equal(p.data.totalAmount, '75.00');
});
test('统计和趋势排除转账但保留记录总笔数', () => {
  const rows = [{ date: '2025-02-01', type: 'income', amount: 30 }, { date: '2025-02-01', type: 'expense', amount: 10 }, { date: '2025-02-01', type: 'transfer', amount: 99 }];
  const s = helpers.summarizeRecords(rows); assert.equal(s.recordCount, 3); assert.equal(s.incomeCount, 1); assert.equal(s.expenseCount, 1);
  assert.equal(helpers.makeTrendBuckets('month', { start: '2025-02-01', end: '2025-02-02' }, rows)[0].expense, 10);
  assert.equal(helpers.makeAllTimeTrend(rows).buckets[0].expense, 10);
  assert.equal(helpers.makeRecentYearTrend(2025, rows)[4].expense, 10);
});

test('筛选状态和账本改变时丢弃旧结果，当前错误可重试', async () => {
  const pending = setup(); const p = makePage(); p.data.type = 'income';
  const first = p.loadAnalysisData(); p.data.mode = 'all'; success(pending[0], 30); await first;
  assert.equal(p.data.totalAmount, '0.00');
  const second = p.loadAnalysisData(); app.globalData.currentLedger = { _id: 'ledger-b' }; success(pending[1], 40); await second;
  assert.equal(p.data.totalAmount, '0.00');
  p.data.currentLedger = { _id: 'ledger-b' }; const third = p.loadAnalysisData(); pending[2].fail(new Error('offline')); await third;
  assert.equal(p.data.loadError, true); assert.equal(p.data.loading, false);
  p.retryAnalysis(); assert.equal(p.data.loading, true); assert.equal(p.data.loadError, false);
  success(pending[3], 55); await new Promise(setImmediate); assert.equal(p.data.totalAmount, '55.00');
  app.globalData.currentLedger = { _id: 'ledger-a' };
});
