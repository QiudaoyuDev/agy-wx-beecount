// Run with: node --test tests/home-toolbar.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const pagePath = require.resolve('../miniprogram/pages/index/index');
const wxmlPath = path.join(__dirname, '../miniprogram/pages/index/index.wxml');

function setup() {
  let definition, sheet;
  const navigations = [], cloudCalls = [], switched = [], modals = [];
  const app = { globalData: {}, setCurrentLedger: ledger => switched.push(ledger) };
  global.getApp = () => app;
  global.Page = value => { definition = value; };
  global.wx = {
    navigateTo: ({ url }) => navigations.push(url),
    showActionSheet: options => { sheet = options; },
    showModal: options => modals.push(options),
    showLoading() {}, hideLoading() {}, showToast() {}, setStorageSync() {},
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/cloud') {
      return { callCloud: async (name, params) => { cloudCalls.push([name, params]); } };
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
  return { page, navigations, cloudCalls, switched, modals, sheet: () => sheet };
}

function query(url) {
  const [pathname, params = ''] = url.split('?');
  return { pathname, params: Object.fromEntries(new URLSearchParams(params)) };
}

test('首页提供标题、账本、搜索、日历及报表入口，并保留原有明细操作', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const header = wxml.slice(wxml.indexOf('<!-- 1.'), wxml.indexOf('<!-- 页面主体'));
  assert.match(header, /logo_216\.png/);
  assert.match(header, />悦记<\/text>/);
  for (const handler of ['onTapLedgerSelector', 'goToSearch', 'openHomeMoreMenu']) {
    assert.match(header, new RegExp(`(?:bindtap|catchtap)="${handler}"`), handler);
  }
  assert.match(wxml, /(?:bindtap|catchtap)="goToCalendar"/, '提供日历直接入口');
  assert.ok(header.indexOf('>悦记</text>') < header.indexOf('onTapLedgerSelector'), '标题先于业务入口');
  for (const handler of ['onMonthChange', 'toggleHideAmounts', 'onRecordTap', 'onDeleteRecord', 'goToAddRecord']) {
    assert.match(wxml, new RegExp(`(?:bindchange|bindtap|catchtap)="${handler}"`), handler);
  }
});

test('日历和搜索直接跳转，日历使用当前选中月份及账本', () => {
  const t = setup();
  for (const hidden of [false, true]) {
    t.page.setData({ hideAmounts: hidden });
    t.page.goToCalendar();
    assert.deepEqual(query(t.navigations.pop()), { pathname: '/pages/calendar/calendar', params: { month: '2024-03', ledgerId: 'ledger-1', hideAmount: String(hidden) } });
  }
  t.page.goToSearch();
  assert.equal(t.navigations[0], '/pages/record/search');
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
    const sheet = t.sheet();
    assert.ok(sheet, '打开账单工具菜单');
    assert.deepEqual(sheet.itemList, ['月度账单海报', '年度账单报告', '账本管理', hidden ? '显示金额' : '隐藏金额']);
    const poster = sheet.itemList.findIndex(item => /海报/.test(item));
    const annual = sheet.itemList.findIndex(item => /年度/.test(item));
    assert.ok(poster >= 0 && annual >= 0, '菜单包含海报和年度报告');
    sheet.success({ tapIndex: poster });
    sheet.success({ tapIndex: annual });
    if (hidden) {
      assert.equal(t.modals.length, 1, '隐藏金额时先明确告知年度报告将显示金额');
      t.modals[0].success({ confirm: false });
      assert.equal(t.navigations.length, 1, '取消不进入年度报告');
      t.modals[0].success({ confirm: true });
    }
    assert.deepEqual(query(t.navigations[0]), { pathname: '/pages/report/share_card', params: { month: '2024-03', ledgerId: 'ledger-1', hideAmount: String(hidden) } });
    assert.deepEqual(query(t.navigations[1]), { pathname: '/pages/report/annual_report', params: { year: '2024', ledgerId: 'ledger-1' } });
  }
});

test('工具菜单恢复账本管理和金额切换，并动态更新菜单文案', () => {
  const t = setup();
  t.page.openHomeMoreMenu();
  t.sheet().success({ tapIndex: 2 });
  assert.equal(t.navigations.pop(), '/pages/ledgers/ledgers');
  t.sheet().success({ tapIndex: 3 });
  assert.equal(t.page.data.hideAmounts, true);
  t.page.openHomeMoreMenu();
  assert.equal(t.sheet().itemList[3], '显示金额');
  t.sheet().success({ tapIndex: 3 });
  assert.equal(t.page.data.hideAmounts, false);
});

test('顶部搜索和工具仅显示图标并保留无障碍名称与独立热区', () => {
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxss'), 'utf8');
  const tools = wxml.slice(wxml.indexOf('<view class="header-right-tools">'), wxml.indexOf('<!-- 页面主体'));
  assert.match(tools, /aria-label="搜索当前账本"/);
  assert.match(tools, /aria-label="账单工具"/);
  assert.doesNotMatch(tools, /<text>/);
  assert.doesNotMatch(tools, /Ellipsis/);
  assert.match(wxss, /\.tool-btn\s*\{[^}]*width:\s*48px;[^}]*height:\s*48px;/s);
});

test('大量账本的原生菜单保留当前账本和完整管理入口', async () => {
  const t = setup();
  const ledgers = Array.from({ length: 8 }, (_, i) => ({ _id: `ledger-${i}`, name: `账本${i}` }));
  t.page.setData({ ledgers, currentLedger: ledgers[7] });
  t.page.onTapLedgerSelector();
  const sheet = t.sheet();
  assert.equal(sheet.itemList.length, 6);
  assert.match(sheet.itemList[0], /账本7.*当前/);
  assert.match(sheet.itemList[5], /全部/);
  await sheet.success({ tapIndex: 5 });
  assert.equal(t.navigations.pop(), '/pages/ledgers/ledgers');
});

test('单账本和多账本均通过菜单选择，支持管理和切换账本', async () => {
  for (const ledgers of [
    [{ _id: 'ledger-1', name: '家庭' }],
    [{ _id: 'ledger-1', name: '家庭' }, { _id: 'ledger-2', name: '旅行' }],
  ]) {
    const t = setup();
    t.page.setData({ ledgers, currentLedger: ledgers[0] });
    t.page.onTapLedgerSelector();
    const sheet = t.sheet();
    assert.ok(sheet, '无论账本数量均打开选择菜单');
    assert.ok(sheet.itemList.some(item => item.includes('家庭')));
    const manage = sheet.itemList.findIndex(item => /管理|新建/.test(item));
    assert.ok(manage >= 0, '提供管理或新建账本入口');
    await sheet.success({ tapIndex: manage });
    assert.equal(t.navigations.pop(), '/pages/ledgers/ledgers');
    if (ledgers.length > 1) {
      const other = sheet.itemList.findIndex(item => item.includes('旅行'));
      assert.ok(other >= 0);
      await sheet.success({ tapIndex: other });
      assert.deepEqual(t.cloudCalls, [['ledger/current/set', { ledgerId: 'ledger-2' }]]);
      assert.equal(t.page.data.currentLedger._id, 'ledger-2');
      assert.equal(t.switched[0]._id, 'ledger-2');
    }
  }
});
