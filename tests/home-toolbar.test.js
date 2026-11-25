// Run with: node --test tests/home-toolbar.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const pagePath = require.resolve('../miniprogram/pages/index/index');
const wxmlPath = path.join(__dirname, '../miniprogram/pages/index/index.wxml');

function setup(cloudHandler) {
  let definition, sheet;
  const navigations = [], cloudCalls = [], switched = [], modals = [], toasts = [];
  const app = { globalData: {}, setCurrentLedger: ledger => switched.push(ledger) };
  global.getApp = () => app;
  global.Page = value => { definition = value; };
  global.wx = {
    navigateTo: ({ url }) => navigations.push(url),
    showActionSheet: options => { sheet = options; },
    showModal: options => modals.push(options),
    showLoading() {}, hideLoading() {}, setStorageSync() {},
    getStorageInfoSync: () => ({ keys: [] }), getStorageSync: () => undefined,
    showToast: options => toasts.push(options),
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/cloud') {
      return { callCloud: async (name, params) => { cloudCalls.push([name, params]); if (cloudHandler) return cloudHandler(name, params); } };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
    async loadDashboardData() {},
  };
  page.setData({ selectedMonth: '2024-03', currentLedger: { _id: 'ledger-1', name: '家庭' }, hideAmounts: false });
  return { page, definition, navigations, cloudCalls, switched, modals, toasts, sheet: () => sheet };
}

function query(url) {
  const [pathname, params = ''] = url.split('?');
  return { pathname, params: Object.fromEntries(new URLSearchParams(params)) };
}

test('首页采用原生居中标题「蜜记账本」，汇总卡右上角提供账本切换胶囊并保留搜索、日历及明细操作', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const indexJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.json'), 'utf8'));
  assert.equal(indexJson.navigationBarTitleText, '蜜记账本');
  assert.notEqual(indexJson.navigationStyle, 'custom');
  assert.doesNotMatch(wxml, /class="custom-header"/);

  const summaryCard = wxml.slice(wxml.indexOf('<!-- 2. BeeSummaryCard -->'), wxml.indexOf('<!-- 3. 日期分组流水'));
  assert.match(summaryCard, /wx:if="\{\{currentLedger\.name\}\}"/);
  assert.match(summaryCard, /class="ledger-pill"/);
  assert.match(summaryCard, /(?:bindtap|catchtap)="onTapLedgerSelector"/);

  // 搜索与日历位于流水明细头部
  assert.match(wxml, /(?:bindtap|catchtap)="goToSearch"/, '提供搜索直接入口');
  assert.match(wxml, /(?:bindtap|catchtap)="goToCalendar"/, '提供日历直接入口');

  for (const handler of ['onMonthChange', 'toggleHideAmounts', 'onRecordTap', 'onDeleteRecord', 'goToAddRecord']) {
    assert.match(wxml, new RegExp(`(?:bindchange|bindtap|catchtap)="${handler}"`), handler);
  }
});

test('日历和搜索直接跳转，日历使用当前选中月份及账本', () => {
  const t = setup();
  for (const hidden of [false, true]) {
    t.page.setData({ hideAmounts: hidden });
    t.page.goToCalendar();
    assert.deepEqual(query(t.navigations.pop()), { pathname: '/pkg-record/calendar/calendar', params: { month: '2024-03', ledgerId: 'ledger-1', hideAmount: String(hidden) } });
  }
  t.page.goToSearch();
  assert.equal(t.navigations[0], '/pkg-record/record/search');
});

test('首页眼睛切换金额时不显示文字提示', () => {
  const t = setup();
  t.page.toggleHideAmounts();
  assert.equal(t.page.data.hideAmounts, true);
  assert.deepEqual(t.toasts, []);
});

test('胶囊测量失败时使用有限的安全布局，正常时使用窗口宽度', () => {
  const t = setup();
  getApp().globalData.systemInfo = { statusBarHeight: 24, windowWidth: 320, screenWidth: 375 };
  wx.getMenuButtonBoundingClientRect = () => ({});
  t.page.initLayoutMetrics();
  assert.equal(t.page.data.capsuleRightOffset, 108);
  assert.equal(t.page.data.navBarContentHeight, 44);
  wx.getMenuButtonBoundingClientRect = () => ({ left: 216, top: 30, height: 32 });
  t.page.initLayoutMetrics();
  assert.equal(t.page.data.capsuleRightOffset, 114);
  assert.equal(t.page.data.navBarContentHeight, 44);
});

test('报表菜单提供海报及年度报告，传递当前月份、账本和金额隐私', () => {
  for (const hidden of [false, true]) {
    const t = setup();
    t.page.setData({ hideAmounts: hidden });
    t.page.openHomeMoreMenu();
    assert.equal(t.page.data.showReportSheet, true, '打开自定义账单工具抽屉');
    t.page.onSelectReportItem({ currentTarget: { dataset: { type: 'monthly' } } });
    t.page.onSelectReportItem({ currentTarget: { dataset: { type: 'annual' } } });
    assert.deepEqual(query(t.navigations[0]), { pathname: '/pkg-report/report/share_card', params: { month: '2024-03', ledgerId: 'ledger-1', hideAmount: String(hidden) } });
    assert.deepEqual(query(t.navigations[1]), { pathname: '/pkg-report/report/annual_report', params: { year: '2024', ledgerId: 'ledger-1' } });
  }
});

test('工具菜单提供账本管理入口', () => {
  const t = setup();
  t.page.openHomeMoreMenu();
  assert.equal(t.page.data.showReportSheet, true);
  t.page.onSelectReportItem({ currentTarget: { dataset: { type: 'ledger' } } });
  assert.equal(t.navigations.pop(), '/pkg-ledger/ledgers/ledgers');
  t.page.openHomeMoreMenu();
  t.page.closeHomeMoreMenu();
  assert.equal(t.page.data.showReportSheet, false);
});

test('报表菜单随系统深浅色变化，并使用我的页面对应图标', () => {
  const t = setup();
  wx.getSystemInfoSync = () => ({ theme: 'dark' });
  let listener;
  wx.onThemeChange = cb => { listener = cb; };
  t.page.applyTheme({ primaryColor: '#F8C91C' });
  assert.equal(t.page.data.reportSheetDark, true);
  t.page.initThemeListener();
  listener({ theme: 'light' });
  assert.equal(t.page.data.reportSheetDark, false);
  listener({ theme: 'dark' });
  assert.equal(t.page.data.reportSheetDark, true);
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  for (const icon of ['Share2.svg', 'ChartNoAxesCombined.svg', 'BookOpen.svg']) assert.ok(wxml.includes(icon));
  assert.match(wxml, /appearance\.animationEnabled/);
});

test('账本胶囊位于汇总卡右上角，搜索与日历位于明细头部并保留无障碍标签', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');

  assert.doesNotMatch(wxml, /header-right-tools/);
  assert.doesNotMatch(wxss, /\.reports-tool\s*\{[^}]*background-color:\s*var\(--bee-text-primary/s);

  // 搜索和日历位于明细列表头部并保留无障碍标签
  const recordsHeading = wxml.slice(wxml.indexOf('<view class="records-heading">'), wxml.indexOf('<view wx:if="{{dashboardError'));
  assert.match(recordsHeading, /aria-label="搜索当前账本"/);
  assert.match(recordsHeading, /aria-label="日历查看"/);

  // 账本切换胶囊位于汇总卡片并保留无障碍标签
  const summaryCard = wxml.slice(wxml.indexOf('<!-- 2. BeeSummaryCard -->'), wxml.indexOf('<!-- 3. 日期分组流水'));
  assert.match(summaryCard, /class="ledger-pill"/);
  assert.match(summaryCard, /aria-label="切换账本/);
});

test('账本抽屉展示完整列表并支持管理入口', () => {
  const t = setup();
  const ledgers = Array.from({ length: 8 }, (_, i) => ({ _id: `ledger-${i}`, name: `账本${i}` }));
  t.page.setData({ ledgers, currentLedger: ledgers[7] });
  t.page.onTapLedgerSelector();
  assert.equal(t.page.data.showLedgerSheet, true);
  assert.equal(t.page.data.ledgers.length, 8);
  t.page.goToLedgerManagement();
  assert.equal(t.page.data.showLedgerSheet, false);
  assert.equal(t.navigations.pop(), '/pkg-ledger/ledgers/ledgers');
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const header = wxml.slice(wxml.indexOf('<!-- 1.'), wxml.indexOf('<!-- 页面主体'));
  assert.doesNotMatch(header, /ChevronDown/);
  assert.match(wxml, /wx:for="{{ledgers}}"/);
});

test('切换账本、点击当前账本及重复点击', async () => {
  const t = setup();
  const ledgers = [{ _id: 'ledger-1', name: '家庭' }, { _id: 'ledger-2', name: '旅行' }];
  t.page.setData({ ledgers, currentLedger: ledgers[0] });
  t.page.onTapLedgerSelector();
  await t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-1' } } });
  assert.equal(t.page.data.showLedgerSheet, false);
  assert.equal(t.cloudCalls.length, 0);
  t.page.onTapLedgerSelector();
  const switching = t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-2' } } });
  await t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-2' } } });
  await switching;
  assert.deepEqual(t.cloudCalls, [['ledger/current/set', { ledgerId: 'ledger-2' }]]);
  assert.equal(t.page.data.currentLedger._id, 'ledger-2');
  assert.equal(t.switched[0]._id, 'ledger-2');
  assert.equal(t.page.data.showLedgerSheet, false);
});

test('账本切换失败保留原账本和抽屉，恢复后可以重试', async () => {
  let fail = true;
  const ledgers = [{ _id: 'ledger-1', name: '家庭' }, { _id: 'ledger-2', name: '旅行' }];
  const t = setup(async name => {
    if (name === 'ledger/list') return { ledgers };
    if (fail) throw new Error('network');
  });
  t.page.setData({ ledgers, currentLedger: ledgers[0] });
  t.page.onTapLedgerSelector();
  await t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-2' } } });
  assert.equal(t.page.data.currentLedger._id, 'ledger-1');
  assert.equal(t.page.data.showLedgerSheet, true);
  assert.equal(t.page.data.switchingLedgerId, '');
  fail = false;
  await t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-2' } } });
  assert.equal(t.page.data.currentLedger._id, 'ledger-2');
});

test('账本抽屉跟随动态主题色和系统深浅色，皮肤材质不会穿透面板', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');
  const sheet = css.slice(css.indexOf('/* 首页账本选择：'));
  assert.match(wxml, /ledger-sheet-mask[^>]*reportSheetDark/);
  assert.match(wxml, /ledger-sheet-mask[^>]*appearance\.animationEnabled/);
  assert.match(sheet, /\.ledger-sheet-panel\s*\{[^}]*background:\s*var\(--ledger-sheet-surface\)/);
  assert.match(sheet, /--ledger-sheet-surface:\s*#fff/i);
  assert.match(sheet, /\.ledger-sheet-dark\s*\{[^}]*--ledger-sheet-surface:\s*#181b20/i);
  assert.match(sheet, /\.ledger-sheet-choice-active\s*\{[^}]*var\(--bee-primary-light/);
  assert.doesNotMatch(sheet, /rgba\(248,\s*201,\s*28/);
  assert.match(sheet, /\.ledger-choice-checked\s*\{[^}]*var\(--bee-on-primary/);
  assert.match(sheet, /\.ledger-sheet-still[^}]*animation:\s*none/);
});

test('账本抽屉显示时隐藏底部导航，关闭、管理或切换后恢复', async () => {
  const t = setup();
  const states = [];
  t.page.getTabBar = () => ({ setData: patch => states.push(patch.modalHidden) });
  t.page.setData({ ledgers: [{ _id: 'ledger-1', name: '家庭' }, { _id: 'ledger-2', name: '旅行' }] });
  t.page.onTapLedgerSelector();
  t.page.closeLedgerSheet();
  t.page.onTapLedgerSelector();
  t.page.goToLedgerManagement();
  t.page.onTapLedgerSelector();
  await t.page.onSelectLedger({ currentTarget: { dataset: { id: 'ledger-2' } } });
  assert.deepEqual(states, [true, false, true, false, true, false]);
});

test('单条记录左滑删除按钮使用危险红色语义，严禁使用支出绿色', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');
  const deleteBtnRule = wxss.slice(wxss.indexOf('.swipe-delete-btn {'), wxss.indexOf('.swipe-del-svg'));
  assert.match(deleteBtnRule, /background-color:\s*var\(--bee-danger,\s*#EF4444\)/);
  assert.doesNotMatch(deleteBtnRule, /--bee-expense/);
});

test('汇总卡片与顶栏在切 Tab 时避免重复 fade-in 动画与无谓 setData 闪烁', async () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  assert.match(wxml, /class="summary-card-wrapper"/);
  assert.match(wxml, /reduced-motion="\{\{!appearance.animationEnabled\}\}" paused="\{\{!appearanceVisible\}\}"/);

  const t = setup();
  const setDataCalls = [];
  const origSetData = t.page.setData;
  t.page.setData = patch => {
    setDataCalls.push(patch);
    origSetData.call(t.page, patch);
  };

  // 1. 初始化指标已一致时，initLayoutMetrics 不会触发冗余 setData
  setDataCalls.length = 0;
  getApp().globalData.systemInfo = { statusBarHeight: 20, windowWidth: 375, screenWidth: 375 };
  wx.getMenuButtonBoundingClientRect = () => ({ left: 289, top: 26, height: 32 });
  t.page.initLayoutMetrics();
  assert.equal(setDataCalls.length, 0, '指标无变化时不重复 setData');

  // 2. 切 Tab 进入时，若 currentLedger 与本地存储 hideAmounts 未变，不触发对应 setData
  getApp().globalData.isLoggedIn = true;
  getApp().globalData.currentLedger = { _id: 'ledger-1', name: '家庭' };
  t.page.loadLedgersList = async () => {};
  t.page.loadDashboardData = async () => {};
  setDataCalls.length = 0;
  t.page.onShow();
  for (const patch of setDataCalls) {
    assert.equal('currentLedger' in patch, false, '当前账本未变时不重复重设 currentLedger');
    assert.equal('hideAmounts' in patch, false, '金额隐私未变时不重复重设 hideAmounts');
  }
});

test('首页使用原生导航栏固化「蜜记账本」并适配主题色，无自定义顶栏闪烁', () => {
  const indexJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.json'), 'utf8'));
  const indexJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.js'), 'utf8');
  assert.equal(indexJson.navigationBarTitleText, '蜜记账本');
  assert.equal(indexJson.navigationBarBackgroundColor, '#F8C91C');
  assert.notEqual(indexJson.navigationStyle, 'custom');
  assert.match(indexJs, /wx\.setNavigationBarColor/);
});

test('工具栏基础选择器在静止状态无 transition，避免切 Tab 闪烁', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');

  // 静止状态基础选择器不声明 transition
  const getRule = selector => {
    const start = wxss.indexOf(`${selector} {`);
    assert.ok(start !== -1, `selector ${selector} should exist in index.wxss`);
    const end = wxss.indexOf('}', start);
    return wxss.slice(start, end + 1);
  };

  assert.doesNotMatch(getRule('.ledger-pill'), /transition:/);
  assert.doesNotMatch(getRule('.month-picker-trigger'), /transition:/);
  assert.doesNotMatch(getRule('.report-entry-btn'), /transition:/);
  assert.doesNotMatch(getRule('.privacy-toggle-btn'), /transition:/);
  assert.doesNotMatch(getRule('.heading-action-btn'), /transition:/);
});

test('applyTheme在主题无变化时不重复触发底层接口，onShow避免与app.js重复调用', () => {
  const t = setup();
  let bgCalls = 0;
  wx.setBackgroundColor = () => { bgCalls++; };
  wx.setBackgroundTextStyle = () => {};

  // 1. 初次应用主题
  t.page.applyTheme({ primaryColor: '#FACB16', onPrimary: '#111827', skinId: 'none' });
  assert.equal(bgCalls, 1);

  // 2. 相同主题与系统模式再次应用，严禁重复触发
  t.page.applyTheme({ primaryColor: '#FACB16', onPrimary: '#111827', skinId: 'none' });
  assert.equal(bgCalls, 1, '主题无变化时不重复调用 setBackgroundColor');

  // 3. onShow 期间检测到 app.js 已包装 (_appearanceUnsubscribe 存在) 时，不重复调用 applyTheme
  t.page._appearanceUnsubscribe = () => {};
  t.page.onShow();
  assert.equal(bgCalls, 1, 'onShow 不与 app.js 重复调用 applyTheme');
});

test('loadDashboardData(false) 静默刷新在数据未变时不触发冗余整对象 setData', async () => {
  const mockSnapshotData = {
    records: [
      { _id: 'rec-1', type: 'expense', amount: '25.00', date: '2024-03-01' }
    ]
  };
  const mockDashboardData = { budget: 1000, budgetEnabled: true };

  const t = setup(async (route) => {
    if (route === 'record/list') return mockSnapshotData;
    if (route === 'ledger/dashboard/get') return mockDashboardData;
    return {};
  });

  getApp().globalData.openid = 'test-openid';
  getApp().getDashboardCacheRevision = () => 1;
  t.page.loadDashboardData = t.definition.loadDashboardData;

  // 首次加载数据
  await t.page.loadDashboardData(true);
  assert.equal(t.page.data.hasDashboardSnapshot, true);
  assert.equal(t.page.data.recordCount, 1);

  // 记录后续 setData 调用
  const setDataCalls = [];
  const origSetData = t.page.setData;
  t.page.setData = patch => {
    setDataCalls.push(patch);
    origSetData.call(t.page, patch);
  };

  // 第二次静默刷新（模拟切 Tab 进入 onShow 执行 loadDashboardData(false)）
  setDataCalls.length = 0;
  await t.page.loadDashboardData(false);

  // 数据未变时，不应有包含 monthExpenseFormatted、balanceFormattedAbs、groupedRecords 等全量快照的 setData
  for (const patch of setDataCalls) {
    assert.equal('monthExpenseFormatted' in patch, false, '未变时不重复设置 monthExpenseFormatted');
    assert.equal('balanceFormattedAbs' in patch, false, '未变时不重复设置 balanceFormattedAbs');
    assert.equal('groupedRecords' in patch, false, '未变时不重新渲染 groupedRecords');
  }
  // 仅备注变化时刷新明细列表，汇总字段留在原位置。
  mockSnapshotData.records[0].note = '补记备注';
  setDataCalls.length = 0;
  await t.page.loadDashboardData(false);
  assert.ok(setDataCalls.some(patch => 'groupedRecords' in patch));
  assert.ok(setDataCalls.every(patch => !('monthExpenseFormatted' in patch)));
});

test('首页方案A升级契约：报告文案正名、预算跳转与超支精度、辅助日均、皮肤退让及删除弹窗隐私脱敏', async () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');

  // 1. 汇总卡顶栏右侧已迁移为账本切换胶囊（方案 A），不再使用易混淆的「月报海报」
  const summaryCard = wxml.slice(wxml.indexOf('<!-- 2. BeeSummaryCard -->'), wxml.indexOf('<!-- 3. 日期分组流水'));
  assert.match(summaryCard, /class="ledger-pill"/);
  assert.doesNotMatch(summaryCard, /月报海报/);

  // 2. 预算进度条可点击跳转预算管理页
  assert.match(summaryCard, /class="budget-section"[^>]*bindtap="goToBudget"/);

  // 3. 支出辅助元信息展示笔数与日均并遵守 hideAmounts 隐私脱敏
  assert.match(summaryCard, /class="expense-aux-meta[^>]*>\{\{recordCount\}\}\s*笔\s*·\s*\{\{hideAmounts\s*\?/);

  // 4. 删除确认弹窗遵守全局金额隐私脱敏（防止隐藏金额时弹窗明文泄露）
  const deleteModal = wxml.slice(wxml.indexOf('<!-- 4. 蜜记专属自定义删除二次确认弹窗'), wxml.indexOf('<!-- 首页账本选择抽屉'));
  assert.match(deleteModal, /class="modal-record-amount[^>]*hideAmounts[\s\S]*?\{\{hideAmounts\s*\?\s*'••••'/);

  // 5. 方案 A 暖金层叠托底在皮肤模式下隐藏，汇总卡无硬编码黄色描边/发光
  assert.match(wxss, /\.summary-card-wrapper::before\s*\{[^}]*background-color:\s*var\(--bee-primary/s);
  assert.match(wxss, /\.appearance-skinned\s+\.summary-card-wrapper::before\s*\{\s*display:\s*none;\s*\}/);
  const cardRule = wxss.slice(wxss.indexOf('.bee-summary-card {'), wxss.indexOf('/* 切换账本期间'));
  assert.doesNotMatch(cardRule, /248,\s*201,\s*28/);

  // 6. 行为验证：goToBudget 跳转预算页 & 预算超支时正确计算超支额与显示比例
  const t = setup(async (route) => {
    if (route === 'record/list') return { records: [{ _id: 'r1', type: 'expense', amount: '1250.50', date: '2024-03-10' }] };
    if (route === 'ledger/dashboard/get') return { budget: 1000, budgetEnabled: true };
    return {};
  });
  t.page.goToBudget();
  assert.equal(t.navigations.pop(), '/pkg-ledger/budget/budget');

  getApp().globalData.openid = 'test-openid';
  getApp().getDashboardCacheRevision = () => 1;
  t.page.loadDashboardData = t.definition.loadDashboardData;
  await t.page.loadDashboardData(true);
  assert.equal(t.page.data.budgetEnabled, true);
  assert.equal(t.page.data.budgetRate, 100);
  assert.equal(t.page.data.budgetDisplayRate, 125);
  assert.equal(t.page.data.budgetStatus, 'overflow');
  assert.equal(t.page.data.budgetLeftFormatted, '250.50');
  assert.equal(t.page.data.recordCount, 1);
  assert.ok(Number(t.page.data.dailyAverage) > 0);
});

test('未登录冷启动存在待处理邀请码时，登录门禁展示暖金提示胶囊并在 onShow 同步', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');

  assert.match(wxml, /class="login-invite-capsule"/);
  assert.match(wxml, /收到好友的账本邀请 · 登录后自动打开/);
  assert.match(wxss, /\.login-invite-capsule\s*\{[^}]*var\(--bee-primary-soft-20/);

  const t = setup();
  getApp().globalData.isLoggedIn = false;
  getApp().globalData.pendingInviteCode = 'BEE8K2M9';
  t.page.onShow();
  assert.equal(t.page.data.pendingInviteCode, 'BEE8K2M9');
});
