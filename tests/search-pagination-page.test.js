const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require.resolve('../miniprogram/pkg-record/record/search.js');

function setup(callCloud) {
  let definition;
  const originalLoad = Module._load;
  global.getApp = () => ({ globalData: {}, getDashboardCacheRevision: () => 0 });
  global.Page = value => { definition = value; };
  global.wx = { showToast() {} };
  Module._load = function(request, parent, isMain) {
    if (parent && parent.filename === path && request === '../../utils/cloud') return { callCloud };
    return originalLoad.apply(this, arguments);
  };
  delete require.cache[path];
  try { require(path); } finally { Module._load = originalLoad; delete require.cache[path]; }
  const page = { ...definition, data: { ...definition.data, ledgerId: 'l1' } };
  page.setData = patch => Object.assign(page.data, patch);
  return page;
}
const row = id => ({ _id: id, type: 'expense', amount: 5, date: '2026-11-01' });
const first = { records: [row('a')], totalCount: 2, summary: { income: 20, expense: 10 }, hasMore: true, nextCursor: { date: '2026-11-01', id: 'a' }, snapshotRevision: 4 };
const last = { records: [row('b')], hasMore: false, nextCursor: null, snapshotRevision: 4 };

test('首屏只请求一次，触底追加并保留服务端总数和汇总', async () => {
  const calls = [];
  const page = setup(async (route, payload) => { calls.push({route, payload}); return calls.length === 1 ? first : last; });
  await page.fetchRecords();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].route, 'record/search');
  assert.equal(calls[0].payload.pageSize, 50);
  assert.equal(page.data.totalCount, 2);
  assert.equal(page.data.totalExpense, 10);
  await page.loadMoreRecords();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].payload.cursor, first.nextCursor);
  assert.equal(calls[1].payload.expectedRevision, 4);
  assert.deepEqual(page.data.records.map(x => x.id), ['a', 'b']);
  assert.equal(page.data.totalExpense, 10);
  assert.equal(page.data.hasMore, false);
});

test('筛选改变后旧请求不覆盖新结果', async () => {
  const pending = [];
  const page = setup((route, payload) => new Promise(resolve => pending.push({payload, resolve})));
  const old = page.fetchRecords();
  page.setData({ appliedKeyword: '新词' });
  const next = page.fetchRecords();
  assert.equal(pending[1].payload.keyword, '新词');
  pending[1].resolve({ records: [row('new')], totalCount: 1, summary: { income: 0, expense: 5 }, hasMore: false, snapshotRevision: 4 });
  await next;
  pending[0].resolve(first);
  await old;
  assert.deepEqual(page.data.records.map(x => x.id), ['new']);
});

test('续页失败保留现有列表，允许点击重试', async () => {
  let count = 0;
  const page = setup(async () => { count++; if (count === 1) return first; if (count === 2) throw new Error('network'); return last; });
  await page.fetchRecords();
  await page.loadMoreRecords();
  assert.equal(page.data.loadMoreError, true);
  assert.deepEqual(page.data.records.map(x => x.id), ['a']);
  await page.retryLoadMore();
  assert.deepEqual(page.data.records.map(x => x.id), ['a', 'b']);
});

test('类型、账户、分类和日期全部传到服务端，关键词确认后才请求', async () => {
  const calls = [];
  const page = setup(async (route, payload) => { calls.push(payload); return { records: [], totalCount: 0, summary: { income: 0, expense: 0 }, hasMore: false, snapshotRevision: 2 }; });
  page.setData({ selectedType: 'expense', selectedAccount: '微信', categoryName: '餐饮', appliedKeyword: '餐饮', customStart: '2026-11-01', customEnd: '2026-11-30', customEndInclusive: true });
  await page.fetchRecords();
  assert.deepEqual(calls[0], { ledgerId: 'l1', pageSize: 50, type: 'expense', start: '2026-11-01', end: '2026-12-01', categoryName: '餐饮', accountName: '微信' });
  page.onKeywordInput({ detail: { value: '咖啡' } });
  assert.equal(calls.length, 1);
  await page.onKeywordConfirm();
  assert.equal(calls[1].keyword, '咖啡');
  assert.equal(calls[1].categoryName, undefined);
});

test('首屏失败显示错误，续页快照变更后重新读取首页', async () => {
  let count = 0;
  const page = setup(async () => {
    count++;
    if (count === 1) throw new Error('network');
    if (count === 2) return first;
    if (count === 3) { const error = new Error('changed'); error.code = 'RECORD_SNAPSHOT_CHANGED'; throw error; }
    return { records: [row('new')], totalCount: 1, summary: { income: 0, expense: 5 }, hasMore: false, snapshotRevision: 5 };
  });
  await page.fetchRecords();
  assert.equal(page.data.searchError, true);
  assert.equal(page.data.hasSearched, false);
  await page.retrySearch();
  await page.loadMoreRecords();
  assert.equal(count, 4);
  assert.equal(page.data.searchError, false);
  assert.deepEqual(page.data.records.map(x => x.id), ['new']);
});

test('无效续页和重复触底不会重复添加账单', async () => {
  let resolveNext;
  let count = 0;
  const page = setup(async () => {
    count++;
    if (count === 1) return first;
    return new Promise(resolve => { resolveNext = resolve; });
  });
  await page.fetchRecords();
  const pending = page.loadMoreRecords();
  await page.loadMoreRecords();
  assert.equal(count, 2);
  resolveNext({ records: [row('a')], hasMore: false, snapshotRevision: 4 });
  await pending;
  assert.equal(page.data.loadMoreError, true);
  assert.deepEqual(page.data.records.map(x => x.id), ['a']);
});

test('删除等待期间切换筛选，成功后刷新当前条件', async () => {
  let finishDelete;
  const calls = [];
  const page = setup(async (route, payload) => {
    calls.push({ route, payload });
    if (route === 'record/delete') return new Promise(resolve => { finishDelete = resolve; });
    return { records: [row('a')], totalCount: 1, summary: { income: 0, expense: 5 }, hasMore: false, snapshotRevision: 4 };
  });
  await page.fetchRecords();
  page.setData({ pendingDeleteRecord: { id: 'a', syncVersion: 1, ledgerId: 'l1' } });
  const deleting = page.confirmDeleteRecord();
  page.setData({ appliedKeyword: '咖啡' });
  await page.fetchRecords();
  finishDelete({});
  await deleting;
  assert.equal(calls.at(-1).route, 'record/search');
  assert.equal(calls.at(-1).payload.keyword, '咖啡');
  assert.equal(calls.filter(x => x.route === 'record/search').length, 3);
});

test('搜索无结果时保留筛选和重置状态', async () => {
  const page = setup(async () => ({ records: [], totalCount: 0, summary: { income: 0, expense: 0 }, hasMore: false, snapshotRevision: 2 }));
  page.setData({ categoryName: '餐饮', appliedKeyword: '餐饮', selectedType: 'expense' });
  await page.fetchRecords();
  assert.equal(page.data.isFiltered, true);
  page.setData({ categoryName: '', appliedKeyword: '咖啡', selectedType: 'all' });
  await page.fetchRecords();
  assert.equal(page.data.isFiltered, true);
});

test('简报证据筛选在续页保留精确身份与左闭右开区间', () => {
  const page = setup(async () => {});
  page.setData({ selectedType: 'expense', categoryId: 'cat-1',
    accountIdentity: { id: 'same-id', scope: 'ledger', ownerOpenid: '' },
    customStart: '2026-11-01', customEnd: '2026-11-09' });
  const payload = page.buildSearchPayload();
  assert.equal(payload.categoryId, 'cat-1');
  assert.deepEqual(payload.accountIdentity, { id: 'same-id', scope: 'ledger', ownerOpenid: '' });
  assert.equal(payload.start, '2026-11-01');
  assert.equal(payload.end, '2026-11-09');
});
