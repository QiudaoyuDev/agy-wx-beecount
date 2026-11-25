// Run with: node --test tests/index-startup-loading-ux.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const rootDir = path.join(__dirname, '..');
const authRestoreDir = path.join(rootDir, 'miniprogram/components/auth-restore-state');
const authRestoreJsPath = require.resolve('../miniprogram/components/auth-restore-state/index');
const indexPagePath = require.resolve('../miniprogram/pages/index/index');
const indexWxmlPath = path.join(rootDir, 'miniprogram/pages/index/index.wxml');
const indexWxssPath = path.join(rootDir, 'miniprogram/pages/index/index.wxss');
const indexJsonPath = path.join(rootDir, 'miniprogram/pages/index/index.json');

function shouldShowRecordsLoading(data) {
  return !data.hasRecords && (!!data.loading || !!data.refreshing);
}

function setupIndexPage(options = {}) {
  let definition = null;
  const storage = new Map(Object.entries(options.storage || {}));
  let revision = options.initialRevision ?? 1;
  const cloudCalls = [];

  const app = {
    globalData: {
      openid: 'user_test_1',
      isLoggedIn: true,
      currentLedger: { _id: 'ledger_1', name: '日常账本' },
    },
    getDashboardCacheRevision: () => revision,
    setCurrentLedger(ledger) {
      this.globalData.currentLedger = ledger;
    },
    whenLoginReady() {},
  };

  const prev = {
    Page: global.Page,
    getApp: global.getApp,
    wx: global.wx,
  };

  global.getApp = () => app;
  global.Page = (def) => {
    definition = def;
  };
  global.wx = {
    getStorageSync: (key) => (storage.has(key) ? storage.get(key) : undefined),
    setStorageSync: (key, val) => { storage.set(key, val); },
    removeStorageSync: (key) => { storage.delete(key); },
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    showToast() {},
    stopPullDownRefresh() {},
  };

  const originalLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === indexPagePath && request === '../../utils/cloud') {
      return {
        callCloud: async (route, payload) => {
          cloudCalls.push([route, payload]);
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
      Object.assign(this.data, patch);
    },
  };
  page.setData({
    selectedMonth: '2026-11',
    displayYear: '2026年',
    displayMonth: '11月',
    currentLedger: { _id: 'ledger_1', name: '日常账本' },
  });

  const restore = () => {
    delete require.cache[indexPagePath];
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete global[k];
      else global[k] = v;
    }
  };

  return {
    page,
    storage,
    cloudCalls,
    bumpRevision: () => { revision += 1; },
    restore,
  };
}

test('问题 1：启动恢复态移除“正在同步账号和账本”副文案，保留动画与“正在进入蜜记”及无障碍标签', (t) => {
  const prevComponent = global.Component;
  let compDef = null;
  global.Component = (def) => { compDef = def; };
  delete require.cache[authRestoreJsPath];
  try {
    require(authRestoreJsPath);
  } finally {
    delete require.cache[authRestoreJsPath];
    if (prevComponent === undefined) delete global.Component;
    else global.Component = prevComponent;
  }
  t.after(() => { delete require.cache[authRestoreJsPath]; });

  assert.ok(compDef && compDef.properties);
  assert.equal(compDef.properties.title.value, '正在进入蜜记');
  assert.equal(compDef.properties.subtitle.value, '', '默认不再展示“正在同步账号和账本”文案');
  assert.equal(compDef.properties.animationEnabled.value, true);

  const js = fs.readFileSync(path.join(authRestoreDir, 'index.js'), 'utf8');
  const wxml = fs.readFileSync(path.join(authRestoreDir, 'index.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(authRestoreDir, 'index.wxss'), 'utf8');

  assert.doesNotMatch(js, /正在同步账号和账本/);
  assert.doesNotMatch(wxml, /正在同步账号和账本/);
  assert.match(wxml, /class="auth-restore__orbit auth-restore__orbit--outer"/);
  assert.match(wxml, /class="auth-restore__orbit auth-restore__orbit--inner"/);
  assert.match(wxml, /class="auth-restore__logo"[^>]*src="\/images\/logo_216\.png"/);
  assert.match(wxml, /<text class="auth-restore__title">\{\{title\}\}<\/text>/);
  assert.match(wxml, /<text wx:if="\{\{subtitle\}\}" class="auth-restore__subtitle">\{\{subtitle\}\}<\/text>/);
  assert.match(wxml, /aria-label="\{\{subtitle \? \(title \+ '，' \+ subtitle\) : title\}\}"/);
  assert.match(wxss, /\.auth-restore\s*\{[^}]*min-height:\s*100vh;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;/s);
  assert.match(wxss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('问题 3：首页使用整体同步 Loading 浮层覆盖汇总与明细区，命中快照静默刷新，遵守主题/动效/透明 logo 契约', () => {
  const wxml = fs.readFileSync(indexWxmlPath, 'utf8');
  const wxss = fs.readFileSync(indexWxssPath, 'utf8');
  const json = JSON.parse(fs.readFileSync(indexJsonPath, 'utf8'));

  // 不再在已有快照/明细上方渲染小品牌 inline loading，也不再割裂渲染局部 records-loading-state
  assert.doesNotMatch(wxml, /dashboard-sync-loading/);
  assert.doesNotMatch(wxml, /refreshing && hasDashboardSnapshot/);
  assert.doesNotMatch(wxml, /records-loading-state/);
  assert.equal('dashboard-skeleton' in (json.usingComponents || {}), false);

  // 无快照首屏加载或切换账本时展示整体同步品牌加载浮层（同账本切月降级为列表局部过渡态）
  assert.match(wxml, /class="home-loading-overlay\s+\{\{appearance\.animationEnabled && appearanceVisible \? '' : 'home-loading-overlay--still'\}\}"/);
  assert.match(wxml, /wx:if="\{\{\(!hasDashboardSnapshot && !monthSwitching && \(loading \|\| refreshing\) && !dashboardError\) \|\| switchingLedgerId\}\}"/);
  assert.match(wxml, /class="month-switch-loading-card"/);
  assert.match(wxml, /class="home-loading-logo"[^>]*src="\/images\/logo_216\.png"/);
  assert.match(wxml, /role="status"/);
  assert.match(wxml, /<view wx:if="\{\{dashboardError && hasDashboardSnapshot\}\}" class="dashboard-sync-note dashboard-sync-error">/);
  assert.match(wxml, /<bee-empty class="fade-in" wx:elif="\{\{!hasRecords && hasDashboardSnapshot\}\}"/);
  assert.match(wxml, /<view class="day-group-list" wx:elif="\{\{hasRecords\}\}">/);

  // 视觉尺寸与透明背景契约：放大品牌图标、使用 --bee-* 变量、不加纯色底板、支持皮肤与动效降级
  const visualRule = wxss.match(/\.home-loading-visual\s*\{([^}]+)\}/);
  const logoRule = wxss.match(/\.home-loading-logo\s*\{([^}]+)\}/);
  assert.ok(visualRule, 'missing .home-loading-visual');
  assert.ok(logoRule, 'missing .home-loading-logo');
  const visualWidth = Number(visualRule[1].match(/width:\s*(\d+)rpx/)[1]);
  const logoWidth = Number(logoRule[1].match(/width:\s*(\d+)rpx/)[1]);
  assert.ok(visualWidth >= 160, `home-loading-visual width (${visualWidth}rpx) should be generous (>=160rpx)`);
  assert.ok(logoWidth >= 96, `home-loading-logo width (${logoWidth}rpx) should be prominent (>=96rpx)`);
  assert.doesNotMatch(logoRule[1], /background/, '品牌 logo 保持透明底，不加纯色底板');

  assert.match(wxss, /\.home-loading-ring\s*\{[^}]*var\(--bee-primary-soft-20[^}]*var\(--bee-primary/s);
  assert.match(wxss, /\.appearance-skinned\s+\.home-loading-overlay/);
  assert.match(wxss, /\.home-loading-overlay--still\s+\.home-loading-ring\s*\{\s*animation:\s*none;\s*\}/);
  assert.match(wxss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.home-loading-ring\s*\{\s*animation:\s*none;\s*\}\s*\}/);
});

test('问题 3 行为验证：命中缓存或缓存失效后已有账单明细时不显示 loading，且静默刷新与 revision 竞态契约完好', async (t) => {
  const cacheKey = 'yueji_dashboard_v1:user_test_1:ledger_1';
  let resolveRecords;
  let resolveDashboard;
  let cloudRound = 0;

  const ctx = setupIndexPage({
    storage: {
      [cacheKey]: {
        version: 1,
        month: '2026-11',
        savedAt: Date.now() - 30 * 1000,
        snapshot: {
          loading: false,
          refreshing: false,
          dashboardError: false,
          hasDashboardSnapshot: true,
          monthExpense: '32.00',
          monthExpenseFormatted: '32.00',
          monthIncome: '0.00',
          monthIncomeFormatted: '0.00',
          balance: '-32.00',
          balanceFormattedAbs: '32.00',
          dailyAverage: '1.45',
          dailyAverageFormatted: '1.45',
          budget: '0.00',
          budgetEnabled: false,
          budgetRate: 0,
          budgetDisplayRate: 0,
          budgetStatus: 'normal',
          budgetLeft: '0.00',
          budgetLeftFormatted: '0.00',
          monthTimeProgress: 70,
          recordCount: 1,
          hasRecords: true,
          groupedRecords: [{ date: '2026-11-22', items: [{ id: 'rec_cached' }] }],
        },
      },
    },
    cloudHandler: (route) => {
      if (cloudRound === 1) {
        if (route === 'record/list') return new Promise((r) => { resolveRecords = r; });
        if (route === 'ledger/dashboard/get') return new Promise((r) => { resolveDashboard = r; });
      }
      if (route === 'record/list') {
        return Promise.resolve({
          records: [{ _id: 'rec_fresh', type: 'expense', amount: '58.00', date: '2026-11-22', categoryName: '餐饮' }],
        });
      }
      return Promise.resolve({ budget: 0, budgetEnabled: false });
    },
  });
  t.after(ctx.restore);

  // 1. 命中带明细数据的缓存：立即渲染明细，后台 refreshing=true，但不得显示本月明细 loading
  cloudRound = 1;
  const firstLoad = ctx.page.loadDashboardData(true);
  assert.equal(ctx.page.data.hasDashboardSnapshot, true);
  assert.equal(ctx.page.data.hasRecords, true);
  assert.equal(ctx.page.data.refreshing, true);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), false, '已有账单明细缓存时不得显示 loading');

  // 2. 在途期间缓存失效（revision 变化）：旧响应不得覆盖界面，且已有账单时仍不显示 loading
  ctx.bumpRevision();
  ctx.page.onDashboardCacheInvalidated('ledger_1');
  assert.equal(ctx.page.data.refreshing, true);
  assert.equal(ctx.page.data.hasRecords, true);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), false, '缓存失效后已有账单展示时不得显示 loading');

  resolveDashboard({ budget: 0, budgetEnabled: false });
  resolveRecords({
    records: [{ _id: 'rec_stale', type: 'expense', amount: '999.00', date: '2026-11-22' }],
  });
  await firstLoad;
  assert.equal(ctx.page.data.groupedRecords[0].items[0].id, 'rec_cached', '过期 revision 响应必须被丢弃');

  // 3. 新一轮静默刷新完成：明细静默更新为最新数据且 refreshing 复位
  cloudRound = 2;
  await ctx.page.loadDashboardData(false);
  assert.equal(ctx.page.data.refreshing, false);
  assert.equal(ctx.page.data.loading, false);
  assert.equal(ctx.page.data.hasRecords, true);
  assert.equal(ctx.page.data.groupedRecords[0].items[0].id, 'rec_fresh');
  assert.equal(shouldShowRecordsLoading(ctx.page.data), false);
});

test('问题 3 行为验证：真正无数据首次加载或空月刷新时展示品牌 loading，加载完成后正确切换', async (t) => {
  let resolveRecords;
  let resolveDashboard;

  const ctx = setupIndexPage({
    cloudHandler: (route) => {
      if (route === 'record/list') return new Promise((r) => { resolveRecords = r; });
      if (route === 'ledger/dashboard/get') return new Promise((r) => { resolveDashboard = r; });
      return Promise.resolve({});
    },
  });
  t.after(ctx.restore);

  // 1. 首次无缓存加载：hasRecords=false, loading=true -> 展示品牌 loading
  const pending = ctx.page.loadDashboardData(true);
  assert.equal(ctx.page.data.hasRecords, false);
  assert.equal(ctx.page.data.loading, true);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), true, '首次无数据加载时应展示品牌 loading');

  resolveDashboard({ budget: 0, budgetEnabled: false });
  resolveRecords({ records: [] });
  await pending;

  // 2. 空月加载完毕：hasRecords=false, loading=false, refreshing=false -> 切换为空态 bee-empty
  assert.equal(ctx.page.data.loading, false);
  assert.equal(ctx.page.data.refreshing, false);
  assert.equal(ctx.page.data.hasRecords, false);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), false, '加载完成后切为空态，不再展示 loading');

  // 3. 空月命中缓存再进入刷新：hasRecords=false, refreshing=true -> 展示品牌 loading 而非小图标叠加空态
  const secondPending = ctx.page.loadDashboardData(true);
  assert.equal(ctx.page.data.hasDashboardSnapshot, true);
  assert.equal(ctx.page.data.hasRecords, false);
  assert.equal(ctx.page.data.refreshing, true);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), true, '空月缓存刷新时应展示大品牌 loading');

  resolveDashboard({ budget: 0, budgetEnabled: false });
  resolveRecords({
    records: [{ _id: 'rec_first', type: 'expense', amount: '18.50', date: '2026-11-22', categoryName: '餐饮' }],
  });
  await secondPending;

  assert.equal(ctx.page.data.refreshing, false);
  assert.equal(ctx.page.data.hasRecords, true);
  assert.equal(shouldShowRecordsLoading(ctx.page.data), false);
});
