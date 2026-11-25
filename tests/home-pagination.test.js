// Run with: node --test tests/home-pagination.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const rootDir = path.join(__dirname, '..');
const recordHandlerPath = require.resolve('../cloudfunctions/yueji/handlers/record.handler.js');
const indexPagePath = require.resolve('../miniprogram/pages/index/index');
const indexWxmlPath = path.join(rootDir, 'miniprogram/pages/index/index.wxml');
const indexWxssPath = path.join(rootDir, 'miniprogram/pages/index/index.wxss');

/** 模拟微信小程序支持路径语法的 setData（如 'groupedRecords[1]'） */
function applyWxSetData(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    const match = key.match(/^([a-zA-Z0-9_]+)\[(\d+)\]$/);
    if (match) {
      const [, arrKey, idxStr] = match;
      const idx = Number(idxStr);
      if (!Array.isArray(target[arrKey])) target[arrKey] = [];
      target[arrKey][idx] = value;
    } else {
      target[key] = value;
    }
  }
}

function setupRecordHandler({ rows, rangeSummaryList = [], rangeCount = 0, boundaryAggList = [], syncRevision = 5 }) {
  const originalLoad = Module._load;
  const aggregateMatches = [];
  const ledgerDoc = {
    _id: 'ledger_1',
    name: '日常账本',
    type: 'personal',
    ownerOpenid: 'user_1',
    memberOpenids: [],
    viewerOpenids: [],
    syncRevision,
    budgetEnabled: true,
    monthlyBudget: 2000,
  };

  let aggregateCallIdx = 0;
  const db = {
    collection(name) {
      if (name === 'accounts') {
        return {
          where() {
            return { limit() { return { get: async () => ({ data: [] }) }; } };
          },
        };
      }
      if (name === 'records') {
        return {
          where() {
            return {
              count: async () => ({ total: rangeCount }),
              orderBy() { return this; },
              limit() {
                return {
                  get: async () => ({ data: rows }),
                };
              },
            };
          },
          aggregate() {
            let capturedMatch = null;
            return {
              match(q) { capturedMatch = q; return this; },
              group() { return this; },
              end: async () => {
                aggregateMatches.push(capturedMatch);
                aggregateCallIdx += 1;
                if (aggregateCallIdx === 1) return { list: rangeSummaryList };
                return { list: boundaryAggList };
              },
            };
          },
        };
      }
      return { where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) };
    },
  };

  const helpers = {
    db,
    _: {
      gte: (v) => ({ $gte: v, and: (o) => ({ $gte: v, ...o }) }),
      lt: (v) => ({ $lt: v }),
      in: (v) => ({ $in: v }),
      and: (v) => ({ $and: v }),
      or: (v) => ({ $or: v }),
    },
    $: {
      sum: (v) => ({ $sum: v }),
      floor: (v) => ({ $floor: v }),
      add: (v) => ({ $add: v }),
      multiply: (v) => ({ $multiply: v }),
    },
    ok: (data) => ({ success: true, data }),
    fail: (message, code) => ({ success: false, message, code }),
    now: () => Date.now(),
    getUser: async () => null,
    getLedgerForUser: async () => ledgerDoc,
    getUsersByOpenids: async () => ({}),
    resolveUsersAvatarUrls: async (m) => m,
    getLedgerRole: () => 'owner',
    getRoleText: () => '所有者',
    assertReadable: () => {},
    assertWritable: () => {},
    defaultAvatarUrl: '',
    SCHEMA_VERSION: 2,
    defaultPaymentAccounts: [],
    getRecordById: async (id) => rows.find((r) => r._id === id) || null,
    getCategoryById: async () => null,
  };

  Module._load = function (request, parent) {
    if (parent && parent.filename === recordHandlerPath) {
      if (request === '../shared/helpers') return helpers;
      if (request === 'wx-server-sdk') return {};
    }
    return originalLoad.apply(this, arguments);
  };

  delete require.cache[recordHandlerPath];
  let handler;
  try {
    handler = require(recordHandlerPath);
  } finally {
    Module._load = originalLoad;
  }

  return {
    handler,
    aggregateMatches,
    cleanup() { delete require.cache[recordHandlerPath]; },
  };
}

function setupIndexPage(options = {}) {
  let definition = null;
  const storage = new Map(Object.entries(options.storage || {}));
  let revision = options.initialRevision ?? 1;
  const cloudCalls = [];
  const toasts = [];
  const setDataHistory = [];

  const app = {
    globalData: {
      openid: 'user_pag_1',
      isLoggedIn: true,
      currentLedger: { _id: 'ledger_1', name: '日常账本' },
    },
    getDashboardCacheRevision: () => revision,
    setCurrentLedger(ledger) {
      this.globalData.currentLedger = ledger;
    },
    whenLoginReady() {},
  };

  const prev = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  global.getApp = () => app;
  global.Page = (def) => { definition = def; };
  global.wx = {
    getStorageSync: (key) => (storage.has(key) ? storage.get(key) : undefined),
    setStorageSync: (key, val) => { storage.set(key, structuredClone(val)); },
    removeStorageSync: (key) => { storage.delete(key); },
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    showToast: (opts) => { toasts.push(opts); },
    stopPullDownRefresh() {},
  };

  const originalLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === indexPagePath && request === '../../utils/cloud') {
      return {
        callCloud: async (route, payload) => {
          cloudCalls.push([route, structuredClone(payload)]);
          if (options.cloudHandler) return options.cloudHandler(route, payload);
          return {};
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  delete require.cache[indexPagePath];
  try {
    require(indexPagePath);
  } finally {
    Module._load = originalLoad;
  }

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) {
      setDataHistory.push(patch);
      applyWxSetData(this.data, patch);
    },
  };
  page.setData({
    selectedMonth: '2026-11',
    displayYear: '2026年',
    displayMonth: '11月',
    currentLedger: { _id: 'ledger_1', name: '日常账本' },
  });
  setDataHistory.length = 0;

  return {
    page,
    storage,
    cloudCalls,
    toasts,
    setDataHistory,
    bumpRevision: () => { revision += 1; },
    restore() {
      delete require.cache[indexPagePath];
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete global[k];
        else global[k] = v;
      }
    },
  };
}

test('后端 listRecords：跨页同日时返回 boundaryDaySummary，且过滤转账并保持旧字段兼容', async (t) => {
  const rows = [
    { _id: 'r1', ledgerId: 'ledger_1', type: 'expense', amount: 100, date: '2026-11-16', createdAt: 300, ownerOpenid: 'user_1' },
    { _id: 'r2', ledgerId: 'ledger_1', type: 'expense', amount: 120, date: '2026-11-15', createdAt: 200, ownerOpenid: 'user_1' },
    // peek 第 3 条同属 2026-11-15，说明 2026-11-15 跨页
    { _id: 'r3', ledgerId: 'ledger_1', type: 'expense', amount: 80, date: '2026-11-15', createdAt: 100, ownerOpenid: 'user_1' },
  ];
  const ctx = setupRecordHandler({
    rows,
    rangeCount: 3,
    rangeSummaryList: [
      { _id: 'expense', total: 30000 },
      { _id: 'income', total: 50000 },
      { _id: 'transfer', total: 99900 },
    ],
    boundaryAggList: [
      { _id: 'expense', total: 20000 },
      { _id: 'income', total: 5000 },
      { _id: 'transfer', total: 88800 },
    ],
    syncRevision: 9,
  });
  t.after(ctx.cleanup);

  const res = await ctx.handler.listRecords('user_1', {
    ledgerId: 'ledger_1',
    start: '2026-11-01',
    end: '2026-12-01',
    pageSize: 2,
    metadataMode: 'range',
  });

  assert.equal(res.success, true);
  assert.equal(res.data.records.length, 2);
  assert.equal(res.data.hasMore, true);
  assert.deepEqual(res.data.nextCursor, { date: '2026-11-15', id: 'r2' });
  assert.deepEqual(res.data.rangeSummary, { income: 500, expense: 300 });
  assert.equal(res.data.rangeRecordCount, 3);
  assert.equal(res.data.snapshotRevision, 9);
  assert.deepEqual(res.data.boundaryDaySummary, { date: '2026-11-15', expense: 200, income: 50 });
  assert.equal(ctx.aggregateMatches.length, 2);
  assert.equal(ctx.aggregateMatches[1].date, '2026-11-15');
});

test('后端 listRecords：跨页边界刚好落在不同日期或无更多页时，boundaryDaySummary 为 null 且不额外聚合', async (t) => {
  const rows = [
    { _id: 'r1', ledgerId: 'ledger_1', type: 'expense', amount: 100, date: '2026-11-16', createdAt: 300, ownerOpenid: 'user_1' },
    { _id: 'r2', ledgerId: 'ledger_1', type: 'expense', amount: 120, date: '2026-11-15', createdAt: 200, ownerOpenid: 'user_1' },
    // peek 第 3 条是 2026-11-14，与 last.date 不同
    { _id: 'r3', ledgerId: 'ledger_1', type: 'expense', amount: 80, date: '2026-11-14', createdAt: 100, ownerOpenid: 'user_1' },
  ];
  const ctx = setupRecordHandler({
    rows,
    rangeCount: 3,
    rangeSummaryList: [{ _id: 'expense', total: 30000 }],
    syncRevision: 9,
  });
  t.after(ctx.cleanup);

  const res = await ctx.handler.listRecords('user_1', {
    ledgerId: 'ledger_1',
    start: '2026-11-01',
    end: '2026-12-01',
    pageSize: 2,
    metadataMode: 'range',
  });

  assert.equal(res.success, true);
  assert.equal(res.data.hasMore, true);
  assert.equal(res.data.boundaryDaySummary, null);
  assert.equal(ctx.aggregateMatches.length, 1, '非跨页同日不触发多余边界日聚合');
});

test('首页 WXML/WXSS 分页结构契约：scroll-view 触底绑定、四态 96rpx 尾部、>=88rpx 重试热区及问题 1/3 完整保留', () => {
  const wxml = fs.readFileSync(indexWxmlPath, 'utf8');
  const wxss = fs.readFileSync(indexWxssPath, 'utf8');

  assert.match(wxml, /<scroll-view[^>]*class="main-content"[^>]*lower-threshold="160"[^>]*scroll-top="\{\{scrollTop\}\}"[^>]*bindscrolltolower="onLoadMoreRecords"/);
  assert.match(wxml, /class="list-footer-slot"/);
  assert.match(wxml, /wx:if="\{\{loadingMore\}\}"[^>]*class="list-footer-loading"/);
  assert.match(wxml, /wx:elif="\{\{loadMoreError\}\}"[^>]*class="list-footer-error"/);
  assert.match(wxml, /bindtap="retryLoadMore"[^>]*role="button"[^>]*aria-label="加载更多失败，点击重试"/);
  assert.match(wxml, /wx:elif="\{\{hasMore\}\}"[^>]*class="list-footer-idle"/);
  assert.match(wxml, /已显示本月全部 \{\{recordCount\}\} 笔账单/);
  assert.match(wxml, /class="home-loading-overlay\s+\{\{appearance\.animationEnabled && appearanceVisible \? '' : 'home-loading-overlay--still'\}\}"/);

  assert.match(wxss, /\.list-footer-slot\s*\{[^}]*min-height:\s*96rpx;/s);
  assert.match(wxss, /\.list-footer-retry-btn\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\);/s);
});

test('首页首屏 pageSize=25 + 服务端 rangeSummary/rangeRecordCount 解耦 + 翻页同日合并/去重/小计不跳变/仅缓存第1页', async (t) => {
  const page1Records = Array.from({ length: 25 }, (_, i) => ({
    _id: `rec_${i + 1}`,
    type: 'expense',
    amount: 10,
    date: i < 20 ? '2026-11-20' : '2026-11-15',
    categoryName: '餐饮',
  }));
  const page2Records = [
    // 刻意包含一条与第 1 页重复的边界 _id 验证去重
    { _id: 'rec_25', type: 'expense', amount: 10, date: '2026-11-15', categoryName: '餐饮' },
    { _id: 'rec_26', type: 'expense', amount: 75, date: '2026-11-15', categoryName: '交通' },
    { _id: 'rec_27', type: 'income', amount: 200, date: '2026-11-15', categoryName: '红包' },
    { _id: 'rec_28', type: 'transfer', amount: 500, date: '2026-11-15', categoryName: '转账' },
    { _id: 'rec_29', type: 'expense', amount: 45, date: '2026-11-10', categoryName: '购物' },
  ];

  const ctx = setupIndexPage({
    cloudHandler: async (route, payload) => {
      if (route === 'ledger/dashboard/get') {
        return { budget: 1000, budgetEnabled: true };
      }
      if (route === 'record/list') {
        if (!payload.cursor) {
          return {
            records: page1Records,
            hasMore: true,
            nextCursor: { date: '2026-11-15', id: 'rec_25' },
            snapshotRevision: 12,
            rangeRecordCount: 60,
            rangeSummary: { expense: 1250.5, income: 3000 },
            boundaryDaySummary: { date: '2026-11-15', expense: 125, income: 200 },
          };
        }
        return {
          records: page2Records,
          hasMore: false,
          nextCursor: null,
          snapshotRevision: 12,
          boundaryDaySummary: null,
        };
      }
      return {};
    },
  });
  t.after(ctx.restore);

  // 1. 首屏拉取验证：pageSize=25, metadataMode="range"，汇总与总笔数取服务端全月口径而非 25 条之和
  await ctx.page.loadDashboardData(true);
  const firstListCall = ctx.cloudCalls.find(([r]) => r === 'record/list');
  assert.deepEqual(firstListCall[1], {
    ledgerId: 'ledger_1',
    start: '2026-11-01',
    end: '2026-12-01',
    pageSize: 25,
    metadataMode: 'range',
  });
  assert.equal(ctx.page.data.recordCount, 60, '总笔数应取 rangeRecordCount（60），而非首屏 25');
  assert.equal(ctx.page.data.monthExpense, '1250.50', '当月支出应取服务端 rangeSummary');
  assert.equal(ctx.page.data.monthIncome, '3000.00', '当月收入应取服务端 rangeSummary');
  assert.equal(ctx.page.data.balance, '1749.50');
  assert.equal(ctx.page.data.budgetStatus, 'overflow', '预算超支应按服务端全月支出 1250.50 计算');
  assert.equal(ctx.page.data.hasMore, true);

  // 首屏 2026-11-15 使用 boundaryDaySummary，显示完整当日小计 125.00 / 200.00
  assert.equal(ctx.page.data.groupedRecords.length, 2);
  const day15Before = ctx.page.data.groupedRecords[1];
  assert.equal(day15Before.date, '2026-11-15');
  assert.equal(day15Before.items.length, 5);
  assert.equal(day15Before.dayExpenseFormatted, '125.00');
  assert.equal(day15Before.dayIncomeFormatted, '200.00');

  // 2. 翻页加载第 2 页：增量 path setData、跨页同日合并、去重、小计无跳变、不污染 Storage 缓存
  ctx.setDataHistory.length = 0;
  await ctx.page.onLoadMoreRecords();

  const secondListCall = ctx.cloudCalls.filter(([r]) => r === 'record/list')[1];
  assert.deepEqual(secondListCall[1], {
    ledgerId: 'ledger_1',
    start: '2026-11-01',
    end: '2026-12-01',
    pageSize: 25,
    cursor: { date: '2026-11-15', id: 'rec_25' },
    expectedRevision: 12,
    metadataMode: 'none',
  });

  // 合并后仍是 3 个日期组（11-20, 11-15, 11-10），11-15 不拆分成两张卡
  assert.equal(ctx.page.data.groupedRecords.length, 3);
  const day15After = ctx.page.data.groupedRecords[1];
  assert.equal(day15After.date, '2026-11-15');
  assert.equal(day15After.items.length, 8, '5 条第 1 页 + 3 条去重后第 2 页 = 8 条（含转账）');
  assert.equal(day15After.dayExpenseFormatted, '125.00', '翻页拼入后当日支出小计保持 125.00 零跳变');
  assert.equal(day15After.dayIncomeFormatted, '200.00', '翻页拼入后当日收入小计保持 200.00 零跳变');
  assert.equal(ctx.page.data.groupedRecords[2].date, '2026-11-10');
  assert.equal(ctx.page.data.hasMore, false);
  assert.equal(ctx.page.data.loadingMore, false);

  // 验证增量路径更新而非整组替换
  const mergePatch = ctx.setDataHistory.find((p) => 'groupedRecords[1]' in p);
  assert.ok(mergePatch, '翻页应使用路径更新 groupedRecords[1]');
  assert.equal('groupedRecords' in mergePatch, false, '翻页不应全量覆盖 groupedRecords');

  // Storage 缓存仅存第 1 页快照，绝不包含第 2 页记录
  const cacheEntry = ctx.storage.get('yueji_dashboard_v1:user_pag_1:ledger_1');
  assert.ok(cacheEntry);
  assert.equal(cacheEntry.snapshot.groupedRecords.length, 2, 'Storage 缓存仅保留第 1 页分组');
  assert.equal(cacheEntry.pagination.rawRecords.length, 25, 'Storage 缓存仅保留第 1 页 25 条原始记录');
});

test('首页翻页失败重试、并发互斥锁、RECORD_SNAPSHOT_CHANGED 自动重刷及切月作废在途翻页', async (t) => {
  let page2Mode = 'fail'; // 'fail' | 'snapshot_changed' | 'slow' | 'ok'
  let resolveSlowPage2 = null;
  let page1Version = 1;

  const ctx = setupIndexPage({
    cloudHandler: async (route, payload) => {
      if (route === 'ledger/dashboard/get') return { budget: 0, budgetEnabled: false };
      if (route === 'record/list') {
        if (!payload.cursor) {
          return {
            records: [
              { _id: `p1_v${page1Version}_${payload.start}`, type: 'expense', amount: 20, date: `${payload.start.slice(0, 7)}-18` },
            ],
            hasMore: true,
            nextCursor: { date: `${payload.start.slice(0, 7)}-18`, id: `p1_v${page1Version}_${payload.start}` },
            snapshotRevision: page1Version,
            rangeRecordCount: 2,
            rangeSummary: { expense: 50, income: 0 },
          };
        }
        if (page2Mode === 'fail') {
          throw new Error('network down');
        }
        if (page2Mode === 'snapshot_changed') {
          const err = new Error('RECORD_SNAPSHOT_CHANGED');
          err.code = 'RECORD_SNAPSHOT_CHANGED';
          throw err;
        }
        if (page2Mode === 'slow') {
          return new Promise((resolve) => { resolveSlowPage2 = resolve; });
        }
        return {
          records: [{ _id: 'p2_ok', type: 'expense', amount: 30, date: '2026-11-12' }],
          hasMore: false,
          nextCursor: null,
          snapshotRevision: page1Version,
        };
      }
      return {};
    },
  });
  t.after(ctx.restore);

  // 1. 首屏加载
  await ctx.page.loadDashboardData(true);
  assert.equal(ctx.page.data.groupedRecords.length, 1);
  assert.equal(ctx.page.data.hasMore, true);

  // 2. 翻页网络失败：保留已有列表，进入 loadMoreError=true
  page2Mode = 'fail';
  await ctx.page.onLoadMoreRecords();
  assert.equal(ctx.page.data.loadMoreError, true);
  assert.equal(ctx.page.data.loadingMore, false);
  assert.equal(ctx.page.data.groupedRecords.length, 1, '翻页失败不清空已有记录');

  // 3. 点击重试成功 + 并发互斥验证
  page2Mode = 'slow';
  const retryP1 = ctx.page.retryLoadMore();
  const retryP2 = ctx.page.onLoadMoreRecords(); // 并发重入应直接被互斥锁拦截
  assert.equal(ctx.page.data.loadingMore, true);
  assert.equal(ctx.page.data.loadMoreError, false);
  const listCallsDuringSlow = ctx.cloudCalls.filter(([r, p]) => r === 'record/list' && p.cursor).length;
  assert.equal(listCallsDuringSlow, 2, '第 1 次失败 + 当前 1 次重试，并发重入不得多发请求');
  resolveSlowPage2({
    records: [{ _id: 'p2_retry_ok', type: 'expense', amount: 30, date: '2026-11-12' }],
    hasMore: true,
    nextCursor: { date: '2026-11-12', id: 'p2_retry_ok' },
    snapshotRevision: 1,
  });
  await Promise.all([retryP1, retryP2]);
  assert.equal(ctx.page.data.groupedRecords.length, 2);
  assert.equal(ctx.page.data.loadingMore, false);

  // 4. 在第 2 页停驻时前台 onShow（快照版本未变且未失效）保留已展开列表
  await ctx.page.loadDashboardData(false);
  assert.equal(ctx.page.data.groupedRecords.length, 2, '快照未变且未失效时 onShow 保留已展开第 2 页');

  // 5. 翻页遇 RECORD_SNAPSHOT_CHANGED：不报红错，轻提示并静默刷新第 1 页
  page1Version = 2;
  page2Mode = 'snapshot_changed';
  await ctx.page.onLoadMoreRecords();
  assert.equal(ctx.page.data.loadMoreError, false);
  assert.equal(ctx.page.data.loadingMore, false);
  assert.ok(ctx.toasts.some((item) => /已为你刷新最新明细/.test(item.title)));
  assert.equal(ctx.page.data.groupedRecords.length, 1);
  assert.equal(ctx.page.data.groupedRecords[0].items[0].id, 'p1_v2_2026-11-01');

  // 6. 翻页在途时切换月份：旧月翻页响应被 epoch 彻底作废，不得污染新月列表
  page2Mode = 'slow';
  const stalePage2 = ctx.page.onLoadMoreRecords();
  ctx.page.onMonthChange({ detail: { value: '2026-10' } });
  await ctx.page._dashboardInFlight;
  resolveSlowPage2({
    records: [{ _id: 'p2_stale_nov', type: 'expense', amount: 999, date: '2026-11-02' }],
    hasMore: false,
    nextCursor: null,
  });
  await stalePage2;
  assert.equal(ctx.page.data.selectedMonth, '2026-10');
  assert.equal(ctx.page.data.groupedRecords.length, 1);
  assert.equal(ctx.page.data.groupedRecords[0].date, '2026-10-18', '过期翻页响应不得污染切换后的新月份');
});
