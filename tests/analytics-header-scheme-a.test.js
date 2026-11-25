const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function loadAnalyticsWithFixedNow(nowDate, t) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(nowDate.getTime());
      else super(...args);
    }
    static now() { return nowDate.getTime(); }
  }
  const previous = { Date: global.Date, Page: global.Page, getApp: global.getApp, wx: global.wx };
  global.Date = FixedDate;

  let definition;
  const app = {
    globalData: { isLoggedIn: true, openid: 'user-test', currentLedger: { _id: 'ledger-1' } },
    whenLoginReady(cb) {
      if (cb) cb({ currentLedger: this.globalData.currentLedger });
      return () => {};
    },
    getDashboardCacheRevision() { return 1; },
  };
  const requests = [];
  global.getApp = () => app;
  global.Page = (def) => { definition = def; };
  global.wx = {
    cloud: {
      callFunction: (opts) => {
        requests.push(opts);
        if (opts.success) {
          opts.success({
            result: {
              success: true,
              data: {
                overview: { income: 1000, expense: 400, incomeCount: 1, expenseCount: 2, recordCount: 3 },
                categories: [],
                incomeCategories: [],
                recentMonths: [],
                recordRange: { start: '2024-03-05', end: '2026-11-21' },
              },
            },
          });
        }
      },
    },
  };

  const file = require.resolve('../miniprogram/pages/analytics/analytics.js');
  delete require.cache[file];
  require(file);

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, done) {
      Object.assign(this.data, patch);
      if (done) done();
    },
  };

  t.after(() => {
    global.Date = previous.Date;
    global.Page = previous.Page;
    global.getApp = previous.getApp;
    global.wx = previous.wx;
    delete require.cache[file];
  });

  return { page, requests };
}

test('洞察页顶部三段 Tab 与内嵌视角切换、个性化收支语义变量绑定与波形趋势图契约', () => {
  const wxml = read('miniprogram/pages/analytics/analytics.wxml');
  const wxss = read('miniprogram/pages/analytics/analytics.wxss');

  // WXML 结构与无障碍契约
  assert.match(wxml, /class="mode-tab-bar"[^>]*role="tablist"/);
  assert.match(wxml, /class="mode-tab-underline[^"]*"[^>]*style="transform: translateX\(\{\{modeIndex \* 100\}\}%\);"/);
  assert.match(wxml, /class="perspective-segment"[^>]*role="tablist"/);
  assert.match(wxml, /active-expense/);
  assert.match(wxml, /active-income/);
  assert.match(wxml, /active-balance/);
  assert.match(wxml, /<picker[^>]*mode="date"[^>]*end="\{\{maxPickerDate\}\}"[^>]*bindchange="onPickerChange"/);
  assert.match(wxml, /bindtap="onBackToCurrentPeriod"/);
  assert.match(wxml, /<canvas[\s\S]*?id="trendWaveCanvas"/);

  // WXSS 收支色必须绑定 --bee-expense / --bee-income，fallback 与 app.wxss 默认方向一致
  assert.match(wxss, /\.perspective-seg-item\.active-expense\s*\{[^}]*color:\s*var\(--bee-expense,\s*#22C55E\)/);
  assert.match(wxss, /\.perspective-seg-item\.active-income\s*\{[^}]*color:\s*var\(--bee-income,\s*#EF4444\)/);
  assert.match(wxss, /\.text-income\s*\{[^}]*color:\s*var\(--bee-income,\s*#EF4444\)/);
  assert.match(wxss, /\.text-expense\s*\{[^}]*color:\s*var\(--bee-expense,\s*#22C55E\)/);
  assert.match(wxss, /\.amount-number\.text-negative\s*\{[^}]*color:\s*var\(--bee-expense,\s*#22C55E\)/);

  // 已移除旧分离彩丸与硬编码琥珀色胶囊
  assert.doesNotMatch(wxss, /\.type-toggle-wrapper/);
  assert.doesNotMatch(wxss, /\.type-pill\.active-balance/);
  assert.doesNotMatch(wxss, /rgba\(250,\s*203,\s*22,\s*0\.2\)/);
});

test('个性化设置切换 incomeIsRed 时，appearance.style 实时翻转并同步至洞察页实例', async (t) => {
  const storage = new Map();
  const previous = {
    wx: global.wx,
    Page: global.Page,
    App: global.App,
    getApp: global.getApp,
  };

  let appInstance = null;
  let analyticsDef = null;
  global.wx = {
    getStorageSync: (k) => (storage.has(k) ? storage.get(k) : ''),
    setStorageSync: (k, v) => { storage.set(k, v); },
    removeStorageSync: (k) => { storage.delete(k); },
    cloud: { callFunction() {} },
    setNavigationBarColor() {},
    setBackgroundColor() {},
    setBackgroundTextStyle() {},
  };
  global.App = (def) => {
    appInstance = { ...def, globalData: structuredClone(def.globalData) };
  };
  global.getApp = () => appInstance;
  global.Page = (def) => {
    analyticsDef = def;
  };

  const originalLoad = Module._load;
  Module._load = function (request) {
    if (request === './utils/cloud' || request === '../../utils/cloud') {
      return {
        callCloud: async () => ({
          overview: { income: 100, expense: 50, incomeCount: 1, expenseCount: 1, recordCount: 2 },
          categories: [],
          incomeCategories: [],
        }),
      };
    }
    return originalLoad.apply(this, arguments);
  };

  const appearancePath = require.resolve('../miniprogram/utils/appearance.js');
  const appPath = require.resolve('../miniprogram/app.js');
  const analyticsPath = require.resolve('../miniprogram/pages/analytics/analytics.js');
  delete require.cache[appearancePath];
  delete require.cache[appPath];
  delete require.cache[analyticsPath];

  t.after(() => {
    Module._load = originalLoad;
    global.wx = previous.wx;
    global.Page = previous.Page;
    global.App = previous.App;
    global.getApp = previous.getApp;
    delete require.cache[appearancePath];
    delete require.cache[appPath];
    delete require.cache[analyticsPath];
  });

  const appearance = require(appearancePath);
  require(appPath);
  require(analyticsPath);

  appInstance.globalData.isLoggedIn = true;
  const page = {
    ...analyticsDef,
    route: 'pages/analytics/analytics',
    data: structuredClone(analyticsDef.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  analyticsDef.onShow.call(page);
  assert.equal(page.data.appearance.incomeIsRed, true);
  assert.match(page.data.appearance.style, /--bee-income:#EF4444/);
  assert.match(page.data.appearance.style, /--bee-expense:#22C55E/);

  // 模拟个性化设置切换为「收入绿 · 支出红」
  appearance.updateAppearance({ incomeIsRed: false });
  assert.equal(page.data.appearance.incomeIsRed, false);
  assert.equal(page.data.appearance.incomeColor, '#22C55E');
  assert.equal(page.data.appearance.expenseColor, '#EF4444');
  assert.match(page.data.appearance.style, /--bee-income:#22C55E/);
  assert.match(page.data.appearance.style, /--bee-expense:#EF4444/);

  // 模拟后台切换后重新回到洞察页（先隐藏再切回前台更新）
  analyticsDef.onHide.call(page);
  appearance.updateAppearance({ incomeIsRed: true });
  analyticsDef.onShow.call(page);
  assert.equal(page.data.appearance.incomeIsRed, true);
  assert.match(page.data.appearance.style, /--bee-income:#EF4444/);
  assert.match(page.data.appearance.style, /--bee-expense:#22C55E/);
  await new Promise(setImmediate);
});

test('周期边界：当期禁用右箭头、禁止翻入未来月份与年份、支持回本月/今年', async (t) => {
  const { page, requests } = loadAnalyticsWithFixedNow(new Date(2026, 10, 21, 10, 0, 0), t);
  page.onLoad();

  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 11);
  assert.equal(page.data.isCurrentPeriod, true);
  assert.equal(page.data.canGoNext, false);
  assert.equal(page.data.showBackToCurrent, false);
  assert.equal(page.data.maxPickerDate, '2026-11-21');

  const countBefore = requests.length;
  page.onNextPeriod();
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 11);
  assert.equal(requests.length, countBefore, '当期点右箭头不触发翻页与网络请求');

  page.onPrevPeriod();
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 10);
  assert.equal(page.data.canGoNext, true);
  assert.equal(page.data.showBackToCurrent, true);
  assert.equal(page.data.backToCurrentLabel, '本月');

  page.onBackToCurrentPeriod();
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 11);
  assert.equal(page.data.canGoNext, false);
  assert.equal(page.data.showBackToCurrent, false);

  // 年维度同样禁止翻向未来年份
  page.onModeChange({ currentTarget: { dataset: { mode: 'year' } } });
  assert.equal(page.data.mode, 'year');
  assert.equal(page.data.modeIndex, 1);
  assert.equal(page.data.canGoNext, false);
  page.onNextPeriod();
  assert.equal(page.data.currentYear, 2026);

  page.onPrevPeriod();
  assert.equal(page.data.currentYear, 2025);
  assert.equal(page.data.canGoNext, true);
  assert.equal(page.data.showBackToCurrent, true);
  assert.equal(page.data.backToCurrentLabel, '今年');

  page.onBackToCurrentPeriod();
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.canGoNext, false);
  await new Promise(setImmediate);
});

test('原生 picker 直选与跨粒度记忆钳位（防止年切回月落入未来空月）', async (t) => {
  const { page } = loadAnalyticsWithFixedNow(new Date(2026, 10, 21, 10, 0, 0), t);
  page.onLoad();

  // 选择去年 12 月
  page.onPickerChange({ detail: { value: '2025-12' } });
  assert.equal(page.data.currentYear, 2025);
  assert.equal(page.data.currentMonth, 12);
  assert.equal(page.data.displayPeriod, '2025年12月');

  // 若 picker 意外传入未来月，自动钳位到当月
  page.onPickerChange({ detail: { value: '2026-12' } });
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 11);

  // 验证跨粒度记忆与钳位：2025年12月 -> 年 -> 前进到 2026年 -> 切回月应钳位为 2026年11月
  page.onPickerChange({ detail: { value: '2025-12' } });
  page.onModeChange({ currentTarget: { dataset: { mode: 'year' } } });
  assert.equal(page.data.currentYear, 2025);
  page.onNextPeriod();
  assert.equal(page.data.currentYear, 2026);
  page.onModeChange({ currentTarget: { dataset: { mode: 'month' } } });
  assert.equal(page.data.currentYear, 2026);
  assert.equal(page.data.currentMonth, 11);

  // 月 -> 全 -> 月 恢复先前记忆的 2025年08月
  page.onPickerChange({ detail: { value: '2025-08' } });
  page.onModeChange({ currentTarget: { dataset: { mode: 'all' } } });
  assert.equal(page.data.mode, 'all');
  assert.equal(page.data.modeIndex, 2);
  await new Promise(setImmediate);
  assert.equal(page.data.allRangeLabel, '全部 · 2024.03–2026.11');
  page.onModeChange({ currentTarget: { dataset: { mode: 'month' } } });
  assert.equal(page.data.currentYear, 2025);
  assert.equal(page.data.currentMonth, 8);
  await new Promise(setImmediate);
});

test('formatAllRangeLabel 正确处理后端开区间 end 日期及空状态兜底', (t) => {
  const { page } = loadAnalyticsWithFixedNow(new Date(2026, 10, 21, 10, 0, 0), t);

  assert.equal(page.formatAllRangeLabel(null), '全部历史');
  assert.equal(page.formatAllRangeLabel({}), '全部历史');
  // 2026-12-01 为开区间末笔 2026-11-30 + 1 天，应展示 2026.11
  assert.equal(page.formatAllRangeLabel({ start: '2024-03-05', end: '2026-12-01' }), '全部 · 2024.03–2026.11');
  // 同一月份内多笔账单只展示单月
  assert.equal(page.formatAllRangeLabel({ start: '2026-11-01', end: '2026-11-22' }), '全部 · 2026.11');
});
