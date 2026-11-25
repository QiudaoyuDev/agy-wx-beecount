const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const {
  STALE_TIMES,
  isHistoryMonth,
  isHistoryYear,
  getPeriodStaleTimeMs,
  createDataCache,
  createDeferredLoading,
  dataCache,
} = require('../miniprogram/utils/data-cache');

function loadPageModule(relPath, { app, wxMock, cloudHandler }) {
  const fullPath = path.resolve(__dirname, relPath);
  const prevApp = global.getApp;
  const prevPage = global.Page;
  const prevWx = global.wx;
  const origLoad = Module._load;

  let capturedDef = null;
  global.getApp = () => app;
  global.Page = (def) => {
    capturedDef = def;
  };
  global.wx = wxMock;

  const requests = [];
  Module._load = function (request, parent, isMain) {
    if (request.endsWith('/utils/cloud') || request === '../../utils/cloud' || request === '../utils/cloud') {
      return {
        callCloud: (route, payload = {}, options = {}) => {
          requests.push({ route, payload, options });
          return cloudHandler(route, payload, options);
        },
        DEFAULT_READ_TIMEOUT_MS: 8000,
      };
    }
    return origLoad.apply(this, arguments);
  };

  delete require.cache[fullPath];
  try {
    require(fullPath);
  } finally {
    Module._load = origLoad;
  }

  const restore = () => {
    global.getApp = prevApp;
    global.Page = prevPage;
    global.wx = prevWx;
  };

  const page = {
    ...capturedDef,
    data: structuredClone(capturedDef.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
  };
  return { page, requests, restore };
}

test('data-cache：账号隔离、个人/共享一致新鲜期（2分钟当月 / 10分钟历史月）、版本失效、LRU 淘汰与并发去重', async () => {
  const cache = createDataCache({ calendarMonth: 2 });
  const now = Date.UTC(2026, 10, 24, 10, 0, 0);

  // 新鲜期规则：当月 2 分钟，历史月 10 分钟
  assert.equal(STALE_TIMES.CURRENT_MONTH_MS, 2 * 60 * 1000);
  assert.equal(STALE_TIMES.HISTORY_PERIOD_MS, 10 * 60 * 1000);
  assert.equal(isHistoryMonth('2026-10', now), true);
  assert.equal(isHistoryMonth('2026-11', now), false);
  assert.equal(isHistoryYear(2025, now), true);
  assert.equal(isHistoryYear(2026, now), false);
  assert.equal(getPeriodStaleTimeMs({ mode: 'month', month: '2026-11', now }), 2 * 60 * 1000);
  assert.equal(getPeriodStaleTimeMs({ mode: 'month', month: '2026-10', now }), 10 * 60 * 1000);

  // 账号隔离
  cache.set('calendarMonth', 'l1:2026-11', ['u1-rec'], { openid: 'u1', ledgerId: 'l1', domainRevision: 1, now });
  const u1Hit = cache.get('calendarMonth', 'l1:2026-11', { openid: 'u1', domainRevision: 1, staleTimeMs: STALE_TIMES.CURRENT_MONTH_MS, now: now + 60 * 1000 });
  const u2Hit = cache.get('calendarMonth', 'l1:2026-11', { openid: 'u2', domainRevision: 1, staleTimeMs: STALE_TIMES.CURRENT_MONTH_MS, now: now + 60 * 1000 });
  assert.equal(u1Hit.hit, true);
  assert.equal(u1Hit.fresh, true);
  assert.equal(u2Hit.hit, false, '不同 openid 不得共享缓存');

  // 超出 staleTime 变为 stale（仍可用作 SWR 旧快照）
  const staleRes = cache.get('calendarMonth', 'l1:2026-11', { openid: 'u1', domainRevision: 1, staleTimeMs: STALE_TIMES.CURRENT_MONTH_MS, now: now + 3 * 60 * 1000 });
  assert.equal(staleRes.hit, true);
  assert.equal(staleRes.fresh, false);
  assert.equal(staleRes.stale, true);

  // domainRevision 变化立即失效
  const revMismatch = cache.get('calendarMonth', 'l1:2026-11', { openid: 'u1', domainRevision: 2, staleTimeMs: STALE_TIMES.CURRENT_MONTH_MS, now: now + 1000 });
  assert.equal(revMismatch.hit, false);

  // LRU 容量淘汰（上限 2）
  cache.set('calendarMonth', 'l1:2026-09', ['sep'], { openid: 'u1', ledgerId: 'l1', domainRevision: 2, now });
  cache.set('calendarMonth', 'l1:2026-10', ['oct'], { openid: 'u1', ledgerId: 'l1', domainRevision: 2, now });
  cache.set('calendarMonth', 'l1:2026-11', ['nov'], { openid: 'u1', ledgerId: 'l1', domainRevision: 2, now });
  assert.equal(cache.size('calendarMonth'), 2);
  assert.equal(cache.get('calendarMonth', 'l1:2026-09', { openid: 'u1', domainRevision: 2, now }).hit, false, '最久未访问项应被淘汰');
  assert.equal(cache.get('calendarMonth', 'l1:2026-11', { openid: 'u1', domainRevision: 2, now }).hit, true);

  // 并发去重（且同步发起 fetcher）
  let fetcherCalls = 0;
  let resolveFetch;
  const p1 = cache.dedupe('k1', () => {
    fetcherCalls += 1;
    return new Promise((resolve) => { resolveFetch = resolve; });
  });
  assert.equal(fetcherCalls, 1, 'dedupe 应同步触发首次 fetcher');
  const p2 = cache.dedupe('k1', () => {
    fetcherCalls += 1;
    return Promise.resolve('should-not-run');
  });
  assert.equal(fetcherCalls, 1, '在途期间应复用同一 Promise');
  resolveFetch('ok-value');
  assert.deepEqual(await Promise.all([p1, p2]), ['ok-value', 'ok-value']);
});

test('createDeferredLoading：150ms 内结束零闪烁，超过阈值后展示 loading', async () => {
  let shownCount = 0;
  const fast = createDeferredLoading(() => { shownCount += 1; }, 40);
  fast.start();
  await new Promise((r) => setTimeout(r, 10));
  fast.cancel();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(shownCount, 0, '快请求在延迟阈值内结束不得触发展示');

  const slow = createDeferredLoading(() => { shownCount += 1; }, 20);
  slow.start();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(shownCount, 1, '慢请求超过阈值应展示');
  slow.cancel();
});

test('日历页：首帧 0ms 生成日历格子、切月命中缓存零请求、写操作失效后重新拉取、下拉刷新穿透缓存', async (t) => {
  dataCache.clearAll();
  let rev = 1;
  const app = {
    globalData: { openid: 'cal-user-1', currentLedger: { _id: 'cal-ledger-1' }, isLoggedIn: true },
    whenLoginReady(cb) { cb({ currentLedger: app.globalData.currentLedger }); return () => {}; },
    getDomainRevision() { return rev; },
    getDashboardCacheRevision() { return rev; },
  };
  const wxMock = {
    stopPullDownRefresh() {},
    getStorageSync() { return null; },
    setStorageSync() {},
  };

  const { page, requests, restore } = loadPageModule('../miniprogram/pkg-record/calendar/calendar.js', {
    app,
    wxMock,
    cloudHandler: async (_route, payload) => {
      const month = payload.start.slice(0, 7);
      return {
        records: [{ _id: `r_${month}_${rev}`, date: `${month}-10`, amount: 50 * rev, type: 'expense', categoryName: '餐饮' }],
      };
    },
  });
  t.after(restore);

  // 1. 首进 onLoad：立即可见日历格子，不阻塞全屏 loading
  page.onLoad({ month: '2026-11', ledgerId: 'cal-ledger-1' });
  assert.equal(page.data.loading, false, '首进不应用全屏 loading 隐藏日历框架');
  assert.ok(page.data.calendarDays.length >= 28, '首帧应同步生成日历网格');
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(page.data.monthExpense, 50);

  // 首进紧接着的 onShow 不重复请求
  page.onShow();
  await new Promise(setImmediate);
  assert.equal(requests.length, 1, '首进 onShow 不应重复请求');

  // 2. 切到上月（未命中缓存，发起第 2 次请求）
  page.prevMonth();
  assert.equal(page.data.selectedMonth, '2026-10');
  assert.ok(page.data.calendarDays.some((d) => !d.isOutside && d.dateStr === '2026-10-01'), '切月瞬间同步渲染目标月格子');
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);

  // 3. 切回 2026-11：命中新鲜缓存，零云函数请求，0ms 恢复数据
  page.nextMonth();
  assert.equal(page.data.selectedMonth, '2026-11');
  assert.equal(page.data.monthExpense, 50);
  assert.equal(requests.length, 2, '切回已缓存月份不应再发起云函数请求');

  // 4. 账本发生写操作（revision 递增）后 onShow 自动拉取最新数据
  rev = 2;
  page.onShow();
  await new Promise(setImmediate);
  assert.equal(requests.length, 3, 'revision 变化后 onShow 应重新拉取');
  assert.equal(page.data.monthExpense, 100);

  // 5. 下拉刷新强制穿透缓存
  page.onPullDownRefresh();
  await new Promise(setImmediate);
  assert.equal(requests.length, 4, '下拉刷新应穿透缓存');

  page.onUnload();
});

test('首页：多月内存 LRU 缓存避免切回本月重复请求，切月置 monthSwitching 避免全屏遮罩，账本列表缓存生效', async (t) => {
  dataCache.clearAll();
  let ledgerRev = 1;
  let ledgersRev = 1;
  const storage = new Map();
  const app = {
    globalData: {
      openid: 'home-cache-u1',
      isLoggedIn: true,
      currentLedger: { _id: 'hl-1', name: '日常账本' },
      systemInfo: { statusBarHeight: 20, windowWidth: 375 },
    },
    whenLoginReady(cb) { cb({ currentLedger: app.globalData.currentLedger }); return () => {}; },
    getDashboardCacheRevision() { return ledgerRev; },
    getDomainRevision(domain) { return domain === 'ledgers' ? ledgersRev : ledgerRev; },
    setCurrentLedger(l) { app.globalData.currentLedger = l; },
  };
  const wxMock = {
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: (k) => storage.delete(k),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    stopPullDownRefresh: () => {},
  };

  const { page, requests, restore } = loadPageModule('../miniprogram/pages/index/index.js', {
    app,
    wxMock,
    cloudHandler: async (route, payload) => {
      if (route === 'ledger/list') {
        return { ledgers: [{ _id: 'hl-1', name: '日常账本' }] };
      }
      if (route === 'ledger/dashboard/get') {
        return { budget: 0, budgetEnabled: false };
      }
      if (route === 'record/list') {
        const month = payload.start.slice(0, 7);
        return {
          records: [{ _id: `r_${month}`, type: 'expense', amount: month === '2026-11' ? 88 : 42, date: `${month}-05`, categoryName: '餐饮' }],
          rangeRecordCount: 1,
          rangeSummary: { expense: month === '2026-11' ? 88 : 42, income: 0 },
        };
      }
      return {};
    },
  });
  t.after(restore);

  page.setData({ currentLedger: app.globalData.currentLedger, selectedMonth: '2026-11', displayYear: '2026年', displayMonth: '11月' });

  // 1. 首次加载 2026-11 与账本列表
  await page.loadLedgersList();
  await page.loadDashboardData(true);
  assert.equal(page.data.monthExpense, '88.00');
  const countAfterInit = requests.length; // 1 ledger/list + 1 dashboard + 1 record/list = 3
  assert.equal(countAfterInit, 3);

  // 2. 无变化 onShow 切回首页：账本列表与本月数据均命中新鲜缓存，零新增请求
  page.onShow();
  await new Promise(setImmediate);
  assert.equal(requests.length, countAfterInit, '无变化切回首页 Tab 不应重复发请求');

  // 3. 切到上月 2026-10（冷未命中）：置 monthSwitching=true，完成后复位
  page.onMonthChange({ detail: { value: '2026-10' } });
  assert.equal(page.data.monthSwitching, true, '切月未命中缓存时应标记 monthSwitching 降级为局部加载态');
  await new Promise(setImmediate);
  assert.equal(page.data.monthSwitching, false);
  assert.equal(page.data.monthExpense, '42.00');
  const countAfterOct = requests.length;

  // 4. 切回 2026-11：即使单月 Storage 已被 2026-10 覆盖，内存多月 LRU 缓存依然 0ms 命中且零请求
  page.onMonthChange({ detail: { value: '2026-11' } });
  assert.equal(page.data.monthExpense, '88.00');
  assert.equal(page.data.monthSwitching, false);
  assert.equal(requests.length, countAfterOct, '切回本月应命中多月内存 LRU 缓存，不发云请求');

  // 5. 账本写入失效后 onShow 重新拉取
  ledgerRev = 2;
  page.onDashboardCacheInvalidated('hl-1');
  page.onShow();
  await new Promise(setImmediate);
  assert.ok(requests.length > countAfterOct, '账本失效后切回首页应重新拉取最新数据');
});

test('静态回归契约：标签页写后静默刷新、月报/年报防首进双发、写操作失效补齐', () => {
  const tagJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pkg-settings/tag-management/tag-management.js'), 'utf8');
  assert.match(tagJs, /async load\(ledgerId = this\.data\.ledgerId, options = \{\}\)/);
  assert.match(tagJs, /this\.load\(this\.data\.ledgerId, \{ silent: true \}\)/);

  const searchJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pkg-record/record/search.js'), 'utf8');
  assert.match(searchJs, /app\.invalidateDashboardCache\(/);

  const categoryJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pkg-settings/category/category.js'), 'utf8');
  assert.match(categoryJs, /this\._skipNextOnShow = true/);
  assert.match(categoryJs, /app\.invalidateDashboardCache\(ledgerId\)/);

  const shareCardJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pkg-report/report/share_card.js'), 'utf8');
  assert.match(shareCardJs, /this\._skipNextOnShow = true/);
  assert.match(shareCardJs, /this\._loadedRevision === currentRev/);

  const annualJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/pkg-report/report/annual_report.js'), 'utf8');
  assert.match(annualJs, /this\._skipNextOnShow = true/);
  assert.match(annualJs, /this\._loadedAnnualRevision === currentRev/);

  const editorCoreJs = fs.readFileSync(path.resolve(__dirname, '../miniprogram/utils/record-editor-core.js'), 'utf8');
  assert.doesNotMatch(editorCoreJs, /this\.initCategories\(type\);\s*if \(this\.data\.ledgerId\) \{\s*this\.fetchCustomCategories/);
});

test('Phase 2：账本页与首页共享 meta/ledgers 缓存实现 0ms 秒开，分类页复用 meta/categories 缓存', async (t) => {
  dataCache.clearAll();
  let ledgersRev = 1;
  let ledgerRev = 1;
  const openid = 'p2-user-1';

  // 预先模拟首页已拉取过账本列表写入共享缓存
  dataCache.set('meta', 'ledgers', [{ _id: 'l-shared-1', name: '共享账本', type: 'shared', ownerOpenid: openid }], {
    openid,
    domainRevision: ledgersRev,
    tag: 'ledgers',
  });

  const app = {
    globalData: { openid, isLoggedIn: true, currentLedger: { _id: 'l-shared-1', name: '共享账本', type: 'shared' } },
    whenLoginReady(cb) { cb({ currentLedger: app.globalData.currentLedger }); return () => {}; },
    getDomainRevision(domain) { return domain === 'ledgers' ? ledgersRev : ledgerRev; },
    getDashboardCacheRevision() { return ledgerRev; },
    setCurrentLedger(l) { app.globalData.currentLedger = l; },
  };
  const wxMock = {
    getStorageSync() { return null; },
    setStorageSync() {},
    removeStorageSync() {},
    getSystemInfoSync() { return { theme: 'light' }; },
    setNavigationBarColor() {},
    stopPullDownRefresh() {},
  };

  // 1. 账本页首次进入直接命中首页缓存，0ms 渲染且零云函数请求
  const ledgersCtx = loadPageModule('../miniprogram/pkg-ledger/ledgers/ledgers.js', {
    app,
    wxMock,
    cloudHandler: async () => ({ ledgers: [{ _id: 'l-shared-1', name: '最新名称', type: 'shared', ownerOpenid: openid }] }),
  });
  t.after(ledgersCtx.restore);

  await ledgersCtx.page.loadLedgers(true, { allowCache: true });
  assert.equal(ledgersCtx.requests.length, 0, '命中首页共享账本缓存时不应发云请求');
  assert.equal(ledgersCtx.page.data.ledgers[0].name, '共享账本');
  assert.equal(ledgersCtx.page.data.loading, false);

  // 版本递增后失效并重新拉取
  ledgersRev = 2;
  await ledgersCtx.page.loadLedgers(false, { allowCache: true });
  assert.equal(ledgersCtx.requests.length, 1, 'ledgers revision 变化后应重新拉取');
  assert.equal(ledgersCtx.page.data.ledgers[0].name, '最新名称');

  // 2. 分类页首次拉取后，二次进入命中缓存零请求
  const catCtx = loadPageModule('../miniprogram/pkg-settings/category/category.js', {
    app,
    wxMock,
    cloudHandler: async () => ({
      categories: [{ _id: 'c1', name: '早餐', type: 'expense', icon: 'Utensils', sort: 1 }],
    }),
  });
  t.after(catCtx.restore);

  catCtx.page.setData({ ledgerId: 'l-shared-1' });
  await catCtx.page.loadCategories(true, { allowCache: true });
  assert.equal(catCtx.requests.length, 1);
  assert.equal(catCtx.page.data.expenseCategories[0].name, '早餐');

  await catCtx.page.loadCategories(true, { allowCache: true });
  assert.equal(catCtx.requests.length, 1, '分类页二次进入命中缓存不应重复发请求');
});

test('Phase 2：日历页停留 400ms 空闲自动预取上一个月，点击上一月 0ms 命中零新增请求', async (t) => {
  dataCache.clearAll();
  const app = {
    globalData: { openid: 'cal-prefetch-u1', currentLedger: { _id: 'cal-pf-l1' }, isLoggedIn: true },
    whenLoginReady(cb) { cb({ currentLedger: app.globalData.currentLedger }); return () => {}; },
    getDomainRevision() { return 1; },
    getDashboardCacheRevision() { return 1; },
  };
  const wxMock = {
    stopPullDownRefresh() {},
    getStorageSync() { return null; },
    setStorageSync() {},
  };

  const { page, requests, restore } = loadPageModule('../miniprogram/pkg-record/calendar/calendar.js', {
    app,
    wxMock,
    cloudHandler: async (_route, payload) => {
      const month = payload.start.slice(0, 7);
      return {
        records: [{ _id: `pf_${month}`, date: `${month}-12`, amount: month === '2026-10' ? 99 : 33, type: 'expense', categoryName: '餐饮' }],
      };
    },
  });
  t.after(() => {
    page.onUnload();
    restore();
  });

  page.onLoad({ month: '2026-11', ledgerId: 'cal-pf-l1' });
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(page.data.monthExpense, 33);

  // 等待 450ms 触发空闲邻月预取 2026-10
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(requests.length, 2, '停留 400ms 后应后台静默预取上一个月');
  assert.equal(requests[1].payload.start, '2026-10-01');

  // 此时用户点击上一月：0ms 命中预取缓存，直接渲染 99 元，且不发起第 3 次请求
  page.prevMonth();
  assert.equal(page.data.selectedMonth, '2026-10');
  assert.equal(page.data.monthExpense, 99);
  assert.equal(requests.length, 2, '命中预取缓存后切上月不应再发新请求');
});

test('Phase 2：月报页切月回看命中 report 缓存零分页请求，且仍作废旧海报预览', async (t) => {
  dataCache.clearAll();
  const app = {
    globalData: { openid: 'report-u1', isLoggedIn: true, currentLedger: { _id: 'rep-l1', name: '日常账本' }, user: {} },
    whenLoginReady(cb) { cb({ currentLedger: app.globalData.currentLedger }); return () => {}; },
    getDashboardCacheRevision() { return 1; },
  };
  const wxMock = {
    getStorageSync() { return null; },
    getStorageInfoSync() { return { keys: [] }; },
    setStorageSync() {},
    showToast() {},
  };

  const { page, requests, restore } = loadPageModule('../miniprogram/pkg-report/report/share_card.js', {
    app,
    wxMock,
    cloudHandler: async (_route, payload) => {
      const month = payload.start.slice(0, 7);
      return {
        records: [{ _id: `rep_${month}`, type: 'expense', amount: month === '2026-11' ? 120 : 60, date: `${month}-08`, categoryName: '餐饮' }],
        hasMore: false,
        snapshotRevision: 1,
      };
    },
  });
  t.after(restore);
  page.prepareShareCard = () => {};

  page.onLoad({ month: '2026-11', ledgerId: 'rep-l1' });
  await new Promise(setImmediate);
  assert.equal(requests.length, 1);
  assert.equal(page.data.monthExpense, 120);

  // 切到 2026-10（未缓存，发第 2 次请求）
  page.onMonthChange({ detail: { value: '2026-10' } });
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  assert.equal(page.data.monthExpense, 60);

  // 模拟已有旧海报预览，再切回 2026-11：命中缓存零请求且立即清空旧海报预览
  page.setData({ posterPreviewUrl: 'temp://old-poster.png' });
  page._shareCardImage = 'temp://old-card.png';
  page.onMonthChange({ detail: { value: '2026-11' } });
  assert.equal(requests.length, 2, '切回已缓存月份不应再发分页请求');
  assert.equal(page.data.monthExpense, 120);
  assert.equal(page.data.posterPreviewUrl, '', '切月命中缓存也必须作废旧海报预览');
  assert.equal(page._shareCardImage, '', '切月命中缓存也必须作废旧分享卡片图');
});
