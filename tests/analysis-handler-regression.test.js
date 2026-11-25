const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const originalLoad = Module._load;
const rows = [
  { _id: '1', ledgerId: 'ledger', date: '2025-02-05', type: 'income', amount: 30 },
  { _id: '2', ledgerId: 'ledger', date: '2025-02-20', type: 'income', amount: 20 },
  { _id: '3', ledgerId: 'ledger', date: '2025-02-20', type: 'expense', amount: 10 },
  { _id: '4', ledgerId: 'ledger', date: '2025-02-20', type: 'transfer', amount: 99 },
];
const command = {
  gte: start => ({ and: end => ({ start, end: end.end }) }),
  lt: end => ({ end }),
  in: values => ({ values }),
};
const db = { collection(name) { return { where(query) {
  const builder = { field() { return this; }, orderBy() { return this; }, skip() { return this; }, limit() { return this; }, async get() {
    if (name !== 'records') return { data: [] };
    return { data: rows.filter(r => r.ledgerId === query.ledgerId && (!query.date || (r.date >= query.date.start && r.date < query.date.end))) };
  } };
  return builder;
} }; } };
const ledger = { _id: 'ledger', name: '合成账本', type: 'personal', syncRevision: 1 };
const makeDateText = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addMonth = (year, month, delta) => { const date = new Date(Date.UTC(year, month - 1 + delta, 1)); return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 }; };
const fake = { db, _: command, ok: data => ({ data }), getLedgerForUser: async () => ledger, getLedgerRole: () => 'owner', assertReadable() {}, getUsersByOpenids: async () => ({}), getCurrentMonthRange: () => ({ year: 2025, month: 2, day: 10, start: '2025-02-01', end: '2025-03-01' }), makeDateText, addMonth };
Module._load = function(request, parent, isMain) {
  if (request === '../shared/helpers' && parent && parent.filename && /[/\\]analysis\.handler\.js$/.test(parent.filename)) return fake;
  return originalLoad.apply(this, arguments);
};
let handler;
try { handler = require('../cloudfunctions/yueji/handlers/analysis.handler'); } finally { Module._load = originalLoad; }

test('当月和全年总额包含未来日期记录，与全部及明细月份口径一致，转账不算收支', async () => {
  const results = await Promise.all(['month', 'year', 'all'].map(mode => handler.getAnalysis('user', { ledgerId: 'ledger', mode, anchor: mode === 'year' ? '2025' : '2025-02', analysisView: true })));
  for (const { data } of results) {
    assert.equal(data.overview.income, 50); assert.equal(data.overview.expense, 10); assert.equal(data.overview.incomeCount, 2);
    assert.equal(data.incomeCount, 2); assert.equal(data.accounts.reduce((sum, x) => sum + x.amount, 0), 10);
  }
  const monthly = results[0].data;
  assert.deepEqual(monthly.comparisonRange, { start: '2025-01-01', end: '2025-02-01' });
  assert.deepEqual(results[1].data.comparisonRange, { start: '2024-01-01', end: '2025-01-01' });
  assert.equal(monthly.range.end, '2025-03-01');
  assert.equal(monthly.recentMonths.at(-1).expense, 10);
  assert.equal(monthly.trend.reduce((sum, item) => sum + item.income, 0), 30);
  assert.equal(monthly.incomeCategories[0].count, 2);
  assert.equal(monthly.incomeCategories[0].recordCount, 2);
  assert.equal(monthly.categories[0].count, 1);
  assert.equal(monthly.categories[0].recordCount, 1);
});

test('groupCategories 与 collapseRanking 正确统计分类笔数 count 与 recordCount', () => {
  const { groupCategories, collapseRanking } = require('../cloudfunctions/yueji/analysis.helpers');
  const sampleRecords = [
    { type: 'expense', categoryName: '餐饮', amount: 20 },
    { type: 'expense', categoryName: '餐饮', amount: 35 },
    { type: 'expense', categoryName: '交通', amount: 10 },
    { type: 'expense', categoryName: '购物', amount: 50 },
    { type: 'expense', categoryName: '娱乐', amount: 15 },
    { type: 'expense', categoryName: '医疗', amount: 80 },
    { type: 'expense', categoryName: '教育', amount: 100 },
    { type: 'expense', categoryName: '通讯', amount: 8 },
  ];
  const grouped = groupCategories(sampleRecords, 'expense');
  const food = grouped.find(c => c.name === '餐饮');
  assert.ok(food);
  assert.equal(food.count, 2);
  assert.equal(food.recordCount, 2);
  assert.equal(food.amount, 55);

  const collapsed = collapseRanking(grouped, 5);
  const other = collapsed.find(c => c.name === '其余分类');
  assert.ok(other);
  assert.equal(other.count, 2);
  assert.equal(other.recordCount, 2);
});

test('洞察页分类排行榜点击穿透导航至搜索页并携带正确参数', () => {
  let analyticsDefinition;
  const originalGetApp = global.getApp;
  const originalPage = global.Page;
  const originalWx = global.wx;

  let navigatedUrl = '';
  global.wx = {
    navigateTo({ url }) { navigatedUrl = url; },
    cloud: { callFunction() {} },
  };
  global.getApp = () => ({
    globalData: { openid: 'test_openid', currentLedger: { _id: 'ledger_999' }, isLoggedIn: true },
    whenLoginReady(fn) { fn({}); return () => {}; },
    getDashboardCacheRevision() { return 0; },
  });
  global.Page = val => { analyticsDefinition = val; };

  delete require.cache[require.resolve('../miniprogram/pages/analytics/analytics.js')];
  require('../miniprogram/pages/analytics/analytics.js');

  const page = {
    ...analyticsDefinition,
    data: structuredClone(analyticsDefinition.data),
    setData(patch, done) { Object.assign(this.data, patch); if (done) done(); },
  };
  page.data.currentLedger = { _id: 'ledger_999' };
  page.data.mode = 'month';
  page.data.currentYear = 2026;
  page.data.currentMonth = 11;
  page.data.type = 'expense';
  page._currentRange = { start: '2026-11-01', end: '2026-12-01' };

  page.onCategoryClick({ currentTarget: { dataset: { category: '餐饮' } } });
  assert.ok(navigatedUrl.includes('/pkg-record/record/search'));
  assert.ok(navigatedUrl.includes('ledgerId=ledger_999'));
  assert.ok(navigatedUrl.includes(`categoryName=${encodeURIComponent('餐饮')}`));
  assert.ok(navigatedUrl.includes('type=expense'));
  assert.ok(navigatedUrl.includes('start=2026-11-01'));
  assert.ok(navigatedUrl.includes('end=2026-12-01'));
  assert.ok(navigatedUrl.includes('autoFocus=0'));

  // 点击“其余分类”时不发生跳转
  navigatedUrl = '';
  page.onCategoryClick({ currentTarget: { dataset: { category: '其余分类' } } });
  assert.equal(navigatedUrl, '');

  global.getApp = originalGetApp;
  global.Page = originalPage;
  global.wx = originalWx;
});

test('搜索页 onLoad 正确解析 categoryName, type, start, end 并自动过滤', async () => {
  let searchDefinition;
  const originalGetApp = global.getApp;
  const originalPage = global.Page;
  const originalWx = global.wx;

  const mockRecords = [
    { _id: 'r1', type: 'expense', categoryName: '餐饮', amount: 25, date: '2026-11-05' },
    { _id: 'r2', type: 'expense', categoryName: '交通', amount: 5, date: '2026-11-10' },
    { _id: 'r3', type: 'income', categoryName: '餐饮', amount: 100, date: '2026-11-15' },
  ];

  let queryPayloadPassed = null;
  global.wx = {
    cloud: {
      callFunction(options) {
        const { name, data, success } = options;
        if (data && data.route === 'record/list') {
          queryPayloadPassed = data.payload;
          if (success) success({ result: { success: true, data: { records: mockRecords } } });
        } else if (data && data.route === 'asset/accounts/get') {
          if (success) success({ result: { success: true, data: { accounts: [] } } });
        } else {
          if (success) success({ result: { success: true, data: {} } });
        }
      },
    },
  };

  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger_abc' } },
    whenLoginReady(fn) { return fn({ currentLedger: { _id: 'ledger_abc' } }); },
  });
  global.Page = val => { searchDefinition = val; };

  delete require.cache[require.resolve('../miniprogram/pkg-record/record/search.js')];
  require('../miniprogram/pkg-record/record/search.js');

  const page = {
    ...searchDefinition,
    data: structuredClone(searchDefinition.data),
    setData(patch, done) { Object.assign(this.data, patch); if (done) done(); },
  };

  page.onLoad({
    ledgerId: 'ledger_abc',
    categoryName: encodeURIComponent('餐饮'),
    type: 'expense',
    start: '2026-11-01',
    end: '2026-12-01',
  });

  await new Promise(resolve => setTimeout(resolve, 20));

  assert.equal(page.data.categoryName, '餐饮');
  assert.equal(page.data.keyword, '餐饮');
  assert.equal(page.data.inputFocus, false);
  assert.equal(page.data.selectedType, 'expense');
  assert.equal(page.data.customStart, '2026-11-01');
  assert.equal(page.data.customEnd, '2026-12-01');
  assert.equal(page.data.selectedDateRange, '2026-11');
  assert.equal(queryPayloadPassed.start, '2026-11-01');
  assert.equal(queryPayloadPassed.end, '2026-12-01');

  // 验证经过前端分类与类型复合过滤后仅包含一条匹配记录
  assert.equal(page.data.records.length, 1);
  assert.equal(page.data.records[0].id, 'r1');
  assert.equal(page.data.totalExpense, 25);

  global.getApp = originalGetApp;
  global.Page = originalPage;
  global.wx = originalWx;
});
