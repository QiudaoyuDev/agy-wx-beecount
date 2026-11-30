const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadWithMocks(relPath, mocks) {
  const fullPath = require.resolve(path.join(root, relPath));
  const origLoad = Module._load;
  Module._load = function (request) {
    if (mocks[request]) return mocks[request];
    for (const [k, v] of Object.entries(mocks)) {
      if (request.endsWith(k)) return v;
    }
    return origLoad.apply(this, arguments);
  };
  delete require.cache[fullPath];
  try {
    return require(fullPath);
  } finally {
    Module._load = origLoad;
  }
}

test('P0-1: appearance.js 在换肤模式下仍提供不透明 --bee-surface-solid / --bee-canvas-solid 与 onPrimaryLight', () => {
  const target = path.resolve(root, 'miniprogram/utils/appearance.js');
  const cloudTarget = path.resolve(root, 'miniprogram/utils/cloud.js');
  delete require.cache[target];
  delete require.cache[cloudTarget];
  const prevWx = global.wx;
  const store = {
    'yueji.appearance.v1': {
      state: { userChosenPrimary: '#1565C0', skinId: 'aurora', animationEnabled: true, incomeIsRed: true, materialOpacity: 0.4, materialBlur: 8 },
    },
  };
  global.wx = {
    getStorageSync: (k) => store[k] || null,
    setStorageSync: () => {},
    getAppBaseInfo: () => ({ theme: 'light' }),
  };
  try {
    const appMod = require(target);
    const light = appMod.getResolvedAppearance();
    assert.ok(light.style.includes('--bee-surface-solid:#FFFFFF;'));
    assert.ok(light.style.includes('--bee-canvas-solid:#F5F6F7;'));
    assert.equal(light.onPrimaryLight, true);

    global.wx.getAppBaseInfo = () => ({ theme: 'dark' });
    const dark = appMod.getResolvedAppearance();
    assert.ok(dark.style.includes('--bee-surface-solid:#181C23;'));
    assert.ok(dark.style.includes('--bee-canvas-solid:#0E1116;'));
  } finally {
    global.wx = prevWx;
  }
});

test('P0-2 & P0-3: 组件与核心页面语义色、负号顺序及暗色修复契约', () => {
  const sheetWxss = read('miniprogram/components/bee-action-sheet/index.wxss');
  assert.doesNotMatch(sheetWxss, /\n\s*\.sheet-item-icon\s*\{\s*filter:\s*brightness\(0\)\s*invert\(0\.88\);\s*\}\s*\n\s*\.sheet-item-danger/);
  assert.match(sheetWxss, /\.bee-sheet-mask\.theme-dark\s+\.sheet-item\.sheet-item-active/);

  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  assert.doesNotMatch(analyticsJs, /applyAnalysisData/);
  assert.match(analyticsJs, /renderAnalysisData\(this\._currentAnalysisRes\)/);

  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  assert.doesNotMatch(analyticsWxml, /¥\{\{balanceSign/);
  assert.match(analyticsWxml, /\{\{balanceSign\}\}¥/);

  const indexWxss = read('miniprogram/pages/index/index.wxss');
  assert.match(indexWxss, /\.deficit-color\s*\{\s*color:\s*var\(--bee-danger/);
  assert.match(indexWxss, /\.budget-remaining\.budget-overflow\s*\{\s*color:\s*var\(--bee-danger/);
  assert.match(indexWxss, /\.budget-bar-fill\.overflow\s*\{\s*background:\s*var\(--bee-danger/);

  const aboutWxss = read('miniprogram/pkg-settings/settings/about.wxss');
  assert.match(aboutWxss, /\.theme-dark\.about-container::before/);
  assert.doesNotMatch(aboutWxss, /\.theme-dark\s+\.about-container::before/);

  const helpWxss = read('miniprogram/pkg-settings/settings/help_center.wxss');
  assert.match(helpWxss, /\.theme-dark\s+\.search-icon-svg/);
  assert.match(helpWxss, /\.theme-dark\s+\.arrow-icon-svg/);

  const exportWxss = read('miniprogram/pkg-settings/data/export.wxss');
  assert.match(exportWxss, /\.theme-dark\s+\.header-svg-icon/);

  const calWxss = read('miniprogram/pkg-record/calendar/calendar.wxss');
  assert.match(calWxss, /\.theme-dark\s+\.month-arrow-svg/);

  const mineWxss = read('miniprogram/pages/mine/mine.wxss');
  assert.match(mineWxss, /\.theme-dark\s+\.tag-svg-icon/);
});

test('P0-5: 全局金额隐私工具、搜索重置按钮与导出自定义日期修复', () => {
  const { formatDisplayAmount } = require('../miniprogram/utils/format');
  assert.equal(formatDisplayAmount(123.45, { hidden: true }), '¥••••');
  assert.equal(formatDisplayAmount(123.45, { hidden: true, showSymbol: false }), '••••');
  assert.equal(formatDisplayAmount(123.45, { hidden: false }), '¥123.45');

  // search.js checkResetBtnVisible 单条件即显 + hideAmounts 掩码
  const searchWxml = read('miniprogram/pkg-record/record/search.wxml');
  assert.match(searchWxml, /hideAmounts \? '••••' : totalExpenseFormatted/);
  assert.match(searchWxml, /item\.type === 'transfer' \? 'transfer-color'/);

  let searchDef;
  const prevPage = global.Page;
  const prevApp = global.getApp;
  const prevWx = global.wx;
  global.Page = (def) => { searchDef = def; };
  global.getApp = () => ({ globalData: {}, getHideAmounts: () => true, getDashboardCacheRevision: () => 0 });
  global.wx = { showToast() {}, getStorageSync: () => null };
  try {
    loadWithMocks('miniprogram/pkg-record/record/search.js', {
      '../../utils/cloud': { callCloud: async () => ({}) },
    });
    const page = { ...searchDef, data: { ...searchDef.data }, setData(p) { Object.assign(this.data, p); } };
    page.setData({ selectedType: 'expense', selectedAccount: '全部账户', selectedDateRange: '全部时间' });
    // checkResetBtnVisible is tested via onSelectType/module state or direct source assertion
    const searchSrc = read('miniprogram/pkg-record/record/search.js');
    assert.match(searchSrc, /Boolean\(typeChanged \|\| accountChanged \|\| timeChanged\)/);
  } finally {
    global.Page = prevPage;
    global.getApp = prevApp;
    global.wx = prevWx;
  }

  // export.js 自定义日期切换 rangeOption: 'custom'
  let exportDef;
  global.Page = (def) => { exportDef = def; };
  global.getApp = () => ({ globalData: {}, getHideAmounts: () => true });
  global.wx = { showToast() {} };
  try {
    loadWithMocks('miniprogram/pkg-settings/data/export.js', {
      '../../utils/cloud': { callCloud: async () => ({}) },
    });
    const ePage = { ...exportDef, data: { ...exportDef.data, rangeOption: 'all', startDate: '2026-01-01', endDate: '2026-11-30' }, setData(p) { Object.assign(this.data, p); } };
    ePage.onStartDateChange({ detail: { value: '2026-11-01' } });
    assert.equal(ePage.data.rangeOption, 'custom');
    assert.equal(ePage.data.startDate, '2026-11-01');
  } finally {
    global.Page = prevPage;
    global.getApp = prevApp;
    global.wx = prevWx;
  }
});
