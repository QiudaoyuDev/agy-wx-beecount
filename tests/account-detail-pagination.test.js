const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { accountDocId } = require('../cloudfunctions/yueji/shared/asset-accounts');

const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/account.handler');

// --- Backend mock DB supporting _.and / _.or / _.in / _.lt + orderBy + limit ---

function createCommandMock() {
  return {
    inc: (n) => ({ $op: 'inc', value: n }),
    in: (values) => ({ $op: 'in', values }),
    lt: (value) => ({ $op: 'lt', value }),
    lte: (value) => ({ $op: 'lte', value }),
    or: (clauses) => ({ $op: 'or', clauses }),
    and: (clauses) => ({ $op: 'and', clauses }),
  };
}

function toComparable(v) {
  if (v instanceof Date) return v.getTime();
  return v;
}

function matchCondition(doc, cond) {
  if (!cond) return true;
  if (cond.$op === 'and') return cond.clauses.every((c) => matchCondition(doc, c));
  if (cond.$op === 'or') return cond.clauses.some((c) => matchCondition(doc, c));
  return Object.entries(cond).every(([field, expected]) => {
    const actual = doc[field];
    if (expected && typeof expected === 'object' && expected.$op) {
      if (expected.$op === 'in') return expected.values.includes(actual);
      if (expected.$op === 'lt') return toComparable(actual) < toComparable(expected.value);
      if (expected.$op === 'lte') return toComparable(actual) <= toComparable(expected.value);
    }
    return toComparable(actual) === toComparable(expected);
  });
}

function setupBackend({ ledgers = [], recordsList = [], assetRevision = 5, bumpRevisionAfterFirstQuery = false } = {}) {
  const users = new Map([['user-1', { _id: 'user-1', assetRevision }]]);
  const accounts = new Map();
  const records = new Map(recordsList.map((r) => [r._id, structuredClone(r)]));
  const _ = createCommandMock();
  let queryCount = 0;

  accounts.set(accountDocId('owner', 'acc-1'), {
    id: 'acc-1',
    name: '招行储蓄卡',
    ownerOpenid: 'owner',
    type: 'bank_card',
    typeKey: 'debit',
    initialBalance: 1000,
    hidden: false,
    archived: false,
  });

  const collection = (name) => {
    const table = name === 'users' ? users : name === 'records' ? records : accounts;
    return {
      doc(id) {
        return {
          async get() { return { data: table.has(id) ? structuredClone(table.get(id)) : null }; },
        };
      },
      where(query) {
        const sorts = [];
        let skipCount = 0;
        let limitCount = 100;
        const chain = {
          orderBy(field, dir) { sorts.push([field, dir]); return chain; },
          skip(n) { skipCount = n; return chain; },
          limit(n) { limitCount = n; return chain; },
          async get() {
            if (name === 'records') {
              queryCount += 1;
              if (bumpRevisionAfterFirstQuery && queryCount === 1) {
                users.get('user-1').assetRevision += 1;
              }
            }
            let list = [...table.values()].filter((doc) => matchCondition(doc, query));
            if (sorts.length) {
              list.sort((a, b) => {
                for (const [field, dir] of sorts) {
                  const av = toComparable(a[field]);
                  const bv = toComparable(b[field]);
                  if (av === bv) continue;
                  const cmp = av < bv ? -1 : 1;
                  return dir === 'desc' ? -cmp : cmp;
                }
                return 0;
              });
            }
            return { data: list.slice(skipCount, skipCount + limitCount).map((d) => structuredClone(d)) };
          },
        };
        return chain;
      },
    };
  };

  const helpers = {
    db: { collection },
    _,
    $: null, // 触发 cursor scan 整数分聚合路径（纯 Node 验证完全一致）
    ok: (data) => ({ success: true, data }),
    getUser: async (openid) => (openid === 'owner' ? structuredClone(users.get('user-1')) : null),
    listLedgersForUser: async () => ledgers.map((l) => structuredClone(l)),
    getLedgerForUser: async () => ledgers[0] || null,
    getLedgerRole: () => 'owner',
    assertReadable() {},
    assertWritable() {},
    now: () => new Date(),
  };

  const originalLoad = Module._load;
  delete require.cache[handlerPath];
  Module._load = function (request, parent) {
    if (parent && parent.filename === handlerPath && request === '../shared/helpers') return helpers;
    return originalLoad.apply(this, arguments);
  };
  let handler;
  try {
    handler = require(handlerPath);
  } finally {
    Module._load = originalLoad;
  }

  return { handler, users, records };
}

function makeSampleRecords() {
  // 共 32 条与 acc-1 关联的记录，其中 2026-11-10 有 4 条横跨第 1 页(25) 与第 2 页(7)
  // 另有 2 条属于其他账户，不应被计入
  const rows = [];
  let seq = 1;
  // 2026-11-15 .. 2026-11-11: 23 条（第 1..23 条）
  for (let i = 0; i < 23; i++) {
    const day = 15 - Math.floor(i / 5);
    const id = `rec_${String(seq++).padStart(3, '0')}`;
    const isIncome = i % 5 === 0;
    rows.push({
      _id: id,
      ledgerId: i % 2 === 0 ? 'led-1' : 'led-2',
      date: `2026-11-${String(day).padStart(2, '0')}`,
      createdAt: new Date(Date.UTC(2026, 10, day, 12, 30 - (i % 5), 0)),
      type: isIncome ? 'income' : 'expense',
      amount: isIncome ? 100.5 : 10.25,
      accountId: 'acc-1',
      toAccountId: '',
      categoryName: isIncome ? '工资' : '餐饮',
      note: `备注-${id}`,
    });
  }
  // 2026-11-10: 4 条同日期且含同 createdAt（测 _id 稳定排序 + 跨页边界日汇总）
  const sameTs = new Date(Date.UTC(2026, 10, 10, 9, 0, 0));
  rows.push(
    {
      _id: 'rec_b_4', ledgerId: 'led-1', date: '2026-11-10', createdAt: sameTs,
      type: 'expense', amount: 20.10, accountId: 'acc-1', toAccountId: '', categoryName: '交通', note: '边界1',
    },
    {
      _id: 'rec_b_3', ledgerId: 'led-1', date: '2026-11-10', createdAt: sameTs,
      type: 'transfer', amount: 30.20, accountId: 'acc-1', toAccountId: 'acc-2', categoryName: '转账', note: '转出边界2',
    },
    {
      _id: 'rec_b_2', ledgerId: 'led-1', date: '2026-11-10', createdAt: sameTs,
      type: 'transfer', amount: 50.30, accountId: 'acc-2', toAccountId: 'acc-1', categoryName: '转账', note: '转入边界3',
    },
    {
      _id: 'rec_b_1', ledgerId: 'led-2', date: '2026-11-10', createdAt: sameTs,
      type: 'expense', amount: 15.40, accountId: 'acc-1', toAccountId: '', categoryName: '日用', note: '边界4',
    },
  );
  // 2026-11-09 .. 2026-11-05: 5 条（第 28..32 条）
  for (let i = 0; i < 5; i++) {
    const day = 9 - i;
    const id = `rec_tail_${i}`;
    rows.push({
      _id: id,
      ledgerId: 'led-1',
      date: `2026-11-${String(day).padStart(2, '0')}`,
      createdAt: new Date(Date.UTC(2026, 10, day, 8, 0, 0)),
      type: 'expense',
      amount: 12.00,
      accountId: 'acc-1',
      toAccountId: '',
      categoryName: '其他',
      remark: `旧备注-${id}`,
    });
  }
  // 无关账户 & 非名下账本记录（应被过滤）
  rows.push(
    {
      _id: 'rec_other_acc', ledgerId: 'led-1', date: '2026-11-16', createdAt: new Date(Date.UTC(2026, 10, 16, 10, 0, 0)),
      type: 'expense', amount: 999, accountId: 'acc-other', toAccountId: '', categoryName: '购物',
    },
    {
      _id: 'rec_other_ledger', ledgerId: 'led-foreign', date: '2026-11-16', createdAt: new Date(Date.UTC(2026, 10, 16, 11, 0, 0)),
      type: 'expense', amount: 888, accountId: 'acc-1', toAccountId: '', categoryName: '购物',
    },
  );
  return rows;
}

test('后端 listAccountRecords：游标分页、服务端整数分汇总、边界日小计、稳定排序与快照校验', async () => {
  const ledgers = [
    { _id: 'led-1', ownerOpenid: 'owner' },
    { _id: 'led-2', ownerOpenid: 'owner' },
    { _id: 'led-foreign', ownerOpenid: 'someone-else' },
  ];
  const { handler, users } = setupBackend({ ledgers, recordsList: makeSampleRecords(), assetRevision: 7 });

  // 第 1 页：pageSize=25, includeSummary=true
  const p1 = await handler.listAccountRecords('owner', {
    accountId: 'acc-1',
    scope: 'owner',
    pageSize: 25,
    includeSummary: true,
  });
  assert.equal(p1.success, true);
  assert.equal(p1.data.records.length, 25);
  assert.equal(p1.data.hasMore, true);
  assert.equal(p1.data.snapshotRevision, 7);
  assert.deepEqual(p1.data.nextCursor, { date: '2026-11-10', id: 'rec_b_3' });

  // 服务端全量汇总（32 条：收入 5*100.5 + transfer in 50.3 = 552.80；支出 18*10.25 + 20.1 + transfer out 30.2 + 15.4 + 5*12 = 310.20）
  assert.deepEqual(p1.data.summary, {
    recordCount: 32,
    totalExpenseCents: 31020,
    totalIncomeCents: 55280,
  });

  // 2026-11-10 完整当日小计（支出 20.10 + 30.20 + 15.40 = 65.70，收入 50.30）
  assert.deepEqual(p1.data.boundaryDaySummary, {
    date: '2026-11-10',
    expenseCents: 6570,
    incomeCents: 5030,
  });

  // 第 2 页：携带 cursor + expectedRevision, includeSummary=false
  const p2 = await handler.listAccountRecords('owner', {
    accountId: 'acc-1',
    scope: 'owner',
    pageSize: 25,
    cursor: p1.data.nextCursor,
    expectedRevision: p1.data.snapshotRevision,
    includeSummary: false,
  });
  assert.equal(p2.success, true);
  assert.equal(p2.data.records.length, 7);
  assert.equal(p2.data.hasMore, false);
  assert.equal(p2.data.nextCursor, null);
  assert.equal(p2.data.boundaryDaySummary, null);
  assert.equal(p2.data.summary, undefined);

  // 两页拼接共 32 条，零重复零遗漏，且 2026-11-10 四条按 _id DESC 稳定排序
  const allIds = [...p1.data.records, ...p2.data.records].map((r) => r._id);
  assert.equal(allIds.length, 32);
  assert.equal(new Set(allIds).size, 32);
  const nov10Ids = [...p1.data.records, ...p2.data.records].filter((r) => r.date === '2026-11-10').map((r) => r._id);
  assert.deepEqual(nov10Ids, ['rec_b_4', 'rec_b_3', 'rec_b_2', 'rec_b_1']);

  // 快照版本冲突拒绝
  users.get('user-1').assetRevision = 8;
  await assert.rejects(
    handler.listAccountRecords('owner', {
      accountId: 'acc-1',
      scope: 'owner',
      pageSize: 25,
      cursor: p1.data.nextCursor,
      expectedRevision: 7,
    }),
    (err) => err.code === 'ASSET_RECORD_SNAPSHOT_CHANGED'
  );

  // 无效游标拒绝
  await assert.rejects(
    handler.listAccountRecords('owner', {
      accountId: 'acc-1',
      scope: 'owner',
      pageSize: 25,
      cursor: { date: '2026-11-10', id: 'rec_other_acc' },
      expectedRevision: 8,
    }),
    (err) => err.code === 'INVALID_RECORD_CURSOR'
  );
});

test('后端 listAccountRecords：旧版无分页调用向后兼容全量返回，且读取期间版本变化触发快照栅栏', async () => {
  const ledgers = [{ _id: 'led-1', ownerOpenid: 'owner' }, { _id: 'led-2', ownerOpenid: 'owner' }];
  const { handler } = setupBackend({ ledgers, recordsList: makeSampleRecords(), assetRevision: 3 });

  const legacy = await handler.listAccountRecords('owner', { accountId: 'acc-1', scope: 'owner' });
  assert.equal(legacy.success, true);
  assert.equal(legacy.data.records.length, 32);
  assert.equal(legacy.data.hasMore, false);
  assert.equal(legacy.data.nextCursor, null);
  assert.equal(legacy.data.snapshotRevision, 3);
  assert.equal(legacy.data.summary.recordCount, 32);

  // 读取过程中 assetRevision 发生变化 -> post-read 栅栏拒绝
  const racing = setupBackend({
    ledgers,
    recordsList: makeSampleRecords(),
    assetRevision: 3,
    bumpRevisionAfterFirstQuery: true,
  });
  await assert.rejects(
    racing.handler.listAccountRecords('owner', { accountId: 'acc-1', scope: 'owner', pageSize: 25, includeSummary: true }),
    (err) => err.code === 'ASSET_RECORD_SNAPSHOT_CHANGED'
  );
});

// --- Frontend pkg-record/account/detail.js & WXML/WXSS/JSON tests ---

function loadDetailPage(appMock, wxMock) {
  const prevApp = global.getApp;
  const prevWx = global.wx;
  const prevPage = global.Page;
  let def;
  global.getApp = () => appMock;
  global.wx = wxMock;
  global.Page = (val) => { def = val; };
  const resolved = require.resolve('../miniprogram/pkg-record/account/detail.js');
  delete require.cache[resolved];
  require(resolved);
  global.Page = prevPage;
  return {
    def,
    restore() {
      global.getApp = prevApp;
      global.wx = prevWx;
      global.Page = prevPage;
    },
  };
}

function createInstance(def, overrides = {}) {
  return {
    ...def,
    data: structuredClone(def.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    ...overrides,
  };
}

test('前端账户明细：首屏 25 条 + 服务端汇总解耦 + 触底跨页同日无缝合并 + boundaryDaySummary + note/remark 兼容', async () => {
  const storage = new Map([['yueji_hide_amounts', true]]);
  const cloudCalls = [];
  const appMock = {
    globalData: { openid: 'u-1', currentLedger: { _id: 'led-1' }, safeAreaInsets: { bottom: 0 } },
    whenLoginReady: (cb) => { cb({ currentLedger: { _id: 'led-1' } }); return () => {}; },
  };
  const wxMock = {
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    setNavigationBarTitle: () => {},
    showToast: () => {},
    cloud: {
      callFunction(opts) {
        const { route, payload } = opts.data;
        cloudCalls.push({ route, payload });
        if (route === 'asset/accounts/get') {
          opts.success({ result: { success: true, data: { revision: 9, accounts: [{ id: 'acc-1', name: '招行卡', balance: 5000 }] } } });
          return;
        }
        if (route === 'asset/records/list' && !payload.cursor) {
          opts.success({
            result: {
              success: true,
              data: {
                records: [
                  { _id: 'r1', date: '2026-11-11', type: 'expense', amount: 20, categoryName: '餐饮', note: '新备注字段' },
                  { _id: 'r2', date: '2026-11-10', type: 'expense', amount: 30, categoryName: '交通', remark: '旧remark字段' },
                ],
                hasMore: true,
                nextCursor: { date: '2026-11-10', id: 'r2' },
                snapshotRevision: 9,
                summary: { recordCount: 30, totalExpenseCents: 150000, totalIncomeCents: 200000 },
                boundaryDaySummary: { date: '2026-11-10', expenseCents: 8000, incomeCents: 0 },
              },
            },
          });
          return;
        }
        if (route === 'asset/records/list' && payload.cursor) {
          opts.success({
            result: {
              success: true,
              data: {
                records: [
                  { _id: 'r2', date: '2026-11-10', type: 'expense', amount: 30, categoryName: '交通', remark: '重复边界应去重' },
                  { _id: 'r3', date: '2026-11-10', type: 'expense', amount: 50, categoryName: '购物', note: '同日第二页' },
                ],
                hasMore: false,
                nextCursor: null,
                snapshotRevision: 9,
                boundaryDaySummary: null,
              },
            },
          });
        }
      },
    },
  };

  const loader = loadDetailPage(appMock, wxMock);
  try {
    const page = createInstance(loader.def);
    page.onLoad({ id: 'acc-1', name: encodeURIComponent('招行卡') });
    await new Promise(setImmediate);

    // 隐私隐藏读取生效
    assert.equal(page.data.hideAmounts, true);

    // 首屏请求参数
    const firstListCall = cloudCalls.find((c) => c.route === 'asset/records/list');
    assert.equal(firstListCall.payload.pageSize, 25);
    assert.equal(firstListCall.payload.includeSummary, true);

    // 汇总来自服务端 summary（30 笔），不受第 1 页仅 2 条影响
    assert.equal(page.data.recordCount, 30);
    assert.equal(page.data.totalExpense, '1,500.00');
    assert.equal(page.data.totalIncome, '2,000.00');
    assert.equal(page.data.hasMore, true);

    // 边界日 2026-11-10 分组头在第 1 页即使用完整当日小计 ¥80.00（而非局部 ¥30.00）
    const nov10Before = page.data.groupedRecords.find((g) => g.date === '2026-11-10');
    assert.equal(nov10Before.dayExpenseFormatted, '80.00');
    assert.equal(nov10Before.items[0].displayNote, '旧remark字段');
    assert.equal(page.data.groupedRecords[0].items[0].displayNote, '新备注字段');

    // 触底加载第 2 页：同日 2026-11-10 无缝合并为 1 个分组卡片且去重 r2，当日小计保持 ¥80.00 无跳变
    await page.onReachBottom();
    const secondListCall = cloudCalls.filter((c) => c.route === 'asset/records/list')[1];
    assert.equal(secondListCall.payload.includeSummary, false);
    assert.equal(secondListCall.payload.expectedRevision, 9);
    assert.deepEqual(secondListCall.payload.cursor, { date: '2026-11-10', id: 'r2' });

    assert.equal(page.data.hasMore, false);
    assert.equal(page.data.records.length, 3);
    const nov10Groups = page.data.groupedRecords.filter((g) => g.date === '2026-11-10');
    assert.equal(nov10Groups.length, 1, '跨页同日记录必须合并在同一个日期卡片中');
    assert.deepEqual(nov10Groups[0].items.map((i) => i.id), ['r2', 'r3']);
    assert.equal(nov10Groups[0].dayExpenseFormatted, '80.00');

    // onShow 时 assetRevision 未变化（仍为 9）：保留已加载两页数据，不重置分页
    storage.set('yueji_hide_amounts', false);
    const listCountBeforeShow = cloudCalls.filter((c) => c.route === 'asset/records/list').length;
    await page.onShow(); // 跳过首次 onLoad 紧邻的 onShow
    await page.onShow(); // 模拟从账单详情返回
    assert.equal(page.data.hideAmounts, false, 'onShow 应同步最新隐私隐藏设置');
    assert.equal(cloudCalls.filter((c) => c.route === 'asset/records/list').length, listCountBeforeShow, 'assetRevision 未变时不重置分页');
  } finally {
    loader.restore();
  }
});

test('前端账户明细：翻页失败保留列表并可重试、快照冲突静默刷新、onShow 版本变化时自动重刷、并发作废旧响应', async () => {
  const storage = new Map();
  const toasts = [];
  let cloudRevision = 10;
  let page2Behavior = 'network-error'; // 'network-error' | 'snapshot-changed' | 'ok' | 'delayed'
  let resolveDelayed;

  const appMock = {
    globalData: { openid: 'u-2', currentLedger: { _id: 'led-1' }, safeAreaInsets: { bottom: 0 } },
    whenLoginReady: (cb) => { cb({ currentLedger: { _id: 'led-1' } }); return () => {}; },
  };
  const wxMock = {
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: () => {},
    showToast: ({ title }) => toasts.push(title),
    cloud: {
      callFunction(opts) {
        const { route, payload } = opts.data;
        if (route === 'asset/accounts/get') {
          opts.success({ result: { success: true, data: { revision: cloudRevision, accounts: [{ id: 'acc-1', name: '微信', balance: 100 }] } } });
          return;
        }
        if (route === 'asset/records/list' && !payload.cursor) {
          opts.success({
            result: {
              success: true,
              data: {
                records: [{ _id: `p1_rev_${cloudRevision}`, date: '2026-11-12', type: 'expense', amount: 10, categoryName: '餐饮' }],
                hasMore: true,
                nextCursor: { date: '2026-11-12', id: `p1_rev_${cloudRevision}` },
                snapshotRevision: cloudRevision,
                summary: { recordCount: 2, totalExpenseCents: 3000, totalIncomeCents: 0 },
              },
            },
          });
          return;
        }
        if (route === 'asset/records/list' && payload.cursor) {
          if (page2Behavior === 'network-error') {
            opts.fail(new Error('offline'));
          } else if (page2Behavior === 'snapshot-changed') {
            cloudRevision = 11;
            opts.success({ result: { success: false, code: 'ASSET_RECORD_SNAPSHOT_CHANGED', message: '账户流水已更新' } });
          } else if (page2Behavior === 'delayed') {
            resolveDelayed = () => opts.success({
              result: {
                success: true,
                data: {
                  records: [{ _id: 'stale_p2', date: '2026-11-01', type: 'expense', amount: 99, categoryName: '旧响应' }],
                  hasMore: false,
                  nextCursor: null,
                  snapshotRevision: 10,
                },
              },
            });
          } else {
            opts.success({
              result: {
                success: true,
                data: {
                  records: [{ _id: 'p2_ok', date: '2026-11-11', type: 'expense', amount: 20, categoryName: '日用' }],
                  hasMore: false,
                  nextCursor: null,
                  snapshotRevision: cloudRevision,
                },
              },
            });
          }
        }
      },
    },
  };

  const loader = loadDetailPage(appMock, wxMock);
  try {
    const page = createInstance(loader.def);
    page.onLoad({ id: 'acc-1', name: encodeURIComponent('微信') });
    await new Promise(setImmediate);
    page._skipNextOnShow = false;

    // 1. 翻页网络失败：保留已有记录，置 loadMoreError=true
    page2Behavior = 'network-error';
    await page.loadMoreTransactions();
    assert.equal(page.data.loadMoreError, true);
    assert.equal(page.data.loadingMore, false);
    assert.equal(page.data.records.length, 1);

    // 2. 点击重试遇到 ASSET_RECORD_SNAPSHOT_CHANGED：静默重刷第 1 页并轻提示
    page2Behavior = 'snapshot-changed';
    await page.onRetryLoadMore();
    assert.equal(page.data.loadMoreError, false);
    assert.equal(page.data.snapshotRevision, 11);
    assert.equal(page.data.records[0]._id, 'p1_rev_11');
    assert.match(toasts.at(-1), /已为你刷新/);

    // 3. 并发竞态防护：翻页在途时触发强制刷新（新 epoch），旧翻页响应返回不得污染新列表
    page2Behavior = 'delayed';
    const slowPage2 = page.loadMoreTransactions();
    assert.equal(page.data.loadingMore, true);
    // 互斥锁：loadingMore=true 时再触底不会重复触发
    assert.equal(page.loadMoreTransactions(), undefined);

    cloudRevision = 12;
    await page.loadAccountTransactions({ reset: true, showLoading: false });
    resolveDelayed();
    await slowPage2;
    assert.equal(page.data.records.some((r) => r._id === 'stale_p2'), false, '旧 epoch 的翻页响应必须被丢弃');
    assert.equal(page.data.records[0]._id, 'p1_rev_12');

    // 4. onShow 检测到云端 assetRevision 变更（12 -> 13）：自动重置并刷新第 1 页
    cloudRevision = 13;
    await page.onShow();
    assert.equal(page.data.snapshotRevision, 13);
    assert.equal(page.data.records[0]._id, 'p1_rev_13');
  } finally {
    loader.restore();
  }
});

test('静态结构契约：detail.json / detail.wxml / detail.wxss 满足分页、四态尾部、隐私隐藏与触控热区规范', () => {
  const json = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-record/account/detail.json'), 'utf8'));
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-record/account/detail.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-record/account/detail.wxss'), 'utf8');

  assert.equal(json.onReachBottomDistance, 120);

  // 隐私隐藏覆盖余额、统计卡、日小计与单笔金额
  assert.match(wxml, /hideAmounts \? '••••••' : account\.balanceFormatted/);
  assert.match(wxml, /hideAmounts \? '••••' : \('-¥' \+ totalExpense\)/);
  assert.match(wxml, /hideAmounts \? '••••' : \('\+¥' \+ totalIncome\)/);
  assert.match(wxml, /hideAmounts \? '•••' : \('¥' \+ group\.dayExpenseFormatted\)/);
  assert.match(wxml, /hideAmounts \? '•••' : \('¥' \+ group\.dayIncomeFormatted\)/);

  // 总笔数解耦（使用 recordCount 而非 records.length）与 note/remark 兼容
  assert.match(wxml, /共 \{\{recordCount\}\} 笔/);
  assert.doesNotMatch(wxml, /共 \{\{records\.length\}\} 笔/);
  assert.match(wxml, /item\.displayNote \|\| item\.note \|\| item\.remark/);

  // 四态尾部与首屏错误态
  assert.match(wxml, /class="list-footer list-footer--loading"/);
  assert.match(wxml, /class="bee-loading-inline-host" variant="inline"/);
  assert.match(wxml, /class="list-footer list-footer--error"/);
  assert.match(wxml, /bindtap="onRetryLoadMore"/);
  assert.match(wxml, /class="list-footer list-footer--end"/);
  assert.match(wxml, /class="list-footer list-footer--idle"/);
  assert.match(wxml, /bind:retry="onRetryInitialLoad"/);

  // WXSS 防抖动固定高度与 >=88rpx 重试触控热区
  assert.match(wxss, /\.list-footer\s*\{[^}]*min-height:\s*96rpx/);
  assert.match(wxss, /\.list-footer-retry\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\)/);
});
