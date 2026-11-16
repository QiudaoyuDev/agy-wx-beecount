const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

global.getApp = () => ({ globalData: {} });
let definition;
global.Page = (page) => { definition = page; };
require('../miniprogram/pages/analytics/analytics.js');
function page(type, response) {
  const p = { ...definition, data: structuredClone(definition.data) };
  Object.assign(p.data, { type, mode: 'month', currentYear: 2024, currentMonth: 2, appearance: { primaryColor: '#000' } });
  p.setData = (changes, done) => { Object.assign(p.data, changes); if (done) done(); };
  global.wx = { cloud: { callFunction: ({ success }) => success({ result: { success: true, data: response } }) } };
  return p;
}
const response = { overview: { income: 100, expense: 300, expenseCount: 2, recordCount: 3 }, categories: [], recentMonths: [{ key: '2024-02', label: '2月', income: 100, expense: 300 }] };

test('负结余平均值与趋势保留负号，切换支出不继承负号', async () => {
  const p = page('balance', response);
  await p.loadAnalysisData();
  assert.equal(p.data.averageAmount, '-6.90');
  assert.equal(p.data.trendBars[0].amount, '-200');
  p.data.type = 'expense';
  await p.loadAnalysisData();
  assert.equal(p.data.balanceSign, '');
});

test('结余视角展示收支构成，不展示分类占比和排行榜', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/analytics/analytics.wxml'), 'utf8');
  assert.match(wxml, /wx:if="\{\{type !== 'balance' && hasPieData\}\}"/);
  assert.match(wxml, /class="ranking-section fade-in" wx:if="\{\{type !== 'balance'\}\}"/);
  assert.match(wxml, /结余 = 收入 − 支出/);
});
