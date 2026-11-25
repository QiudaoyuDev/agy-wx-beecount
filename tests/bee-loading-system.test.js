// Run with: node --test tests/bee-loading-system.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const loadingComponentDir = path.join(__dirname, '../miniprogram/components/bee-loading');
const loadingComponentJsPath = require.resolve('../miniprogram/components/bee-loading/index');
const loadingUtilPath = require.resolve('../miniprogram/utils/loading');
const cloudUtilPath = require.resolve('../miniprogram/utils/cloud');
const appPath = require.resolve('../miniprogram/app');

function loadBeeLoadingComponent(t) {
  const prevComponent = global.Component;
  let definition = null;
  global.Component = def => { definition = def; };
  delete require.cache[loadingComponentJsPath];
  try {
    require(loadingComponentJsPath);
  } finally {
    delete require.cache[loadingComponentJsPath];
    if (prevComponent === undefined) delete global.Component;
    else global.Component = prevComponent;
  }
  if (t) {
    t.after(() => { delete require.cache[loadingComponentJsPath]; });
  }
  return definition;
}

test('bee-loading component defaults: show=true, 4 variants, appearanceStyle, logo_216.png, reduced-motion', t => {
  const def = loadBeeLoadingComponent(t);
  assert.ok(def && def.properties, 'Component definition must exist');
  assert.equal(def.properties.show.value, true, 'show must default to true so wx:if usages render');
  assert.equal(def.properties.variant.value, 'block');
  assert.equal(def.properties.text.value, '');
  assert.equal(def.properties.subText.value, '');
  assert.equal(def.properties.title.value, '');
  assert.equal(def.properties.subtitle.value, '');
  assert.equal(def.properties.logoSrc.value, '/images/logo_216.png');
  assert.equal(def.properties.appearanceStyle.value, '');
  assert.equal(def.properties.animationEnabled.value, true);
  assert.equal(typeof def.methods.noop, 'function');

  const wxml = fs.readFileSync(path.join(loadingComponentDir, 'index.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(loadingComponentDir, 'index.wxss'), 'utf8');

  // WXML checks
  assert.match(wxml, /wx:if="\{\{show\}\}"/);
  assert.match(wxml, /style="\{\{appearanceStyle\}\}"/);
  assert.match(wxml, /variant === 'brand'/);
  assert.match(wxml, /variant === 'overlay'/);
  assert.match(wxml, /variant === 'inline'/);
  assert.match(wxml, /蜜记小蜂正在赶来…/);
  const inlineBlock = wxml.match(/<block wx:elif="\{\{variant === 'inline'\}\}">([\s\S]*?)<\/block>/);
  assert.ok(inlineBlock);
  assert.doesNotMatch(inlineBlock[1], /<text/);
  assert.match(wxml, /catchtouchmove="noop"/);
  assert.match(wxml, /src="\{\{logoSrc\}\}"/);
  assert.match(wxml, /bee-loading__subtext/);
  assert.match(wxml, /bee-loading__progress-fill/);
  assert.match(wxml, /bee-loading--still/);

  // WXSS checks
  for (const variant of ['brand', 'block', 'inline', 'overlay']) {
    assert.match(wxss, new RegExp(`\\.bee-loading--${variant}\\b`), `missing .bee-loading--${variant}`);
  }
  assert.match(wxss, /var\(--bee-primary-soft-20,\s*var\(--bee-soft-20,\s*rgba\(248,\s*201,\s*28,\s*0\.20\)\)\)/);
  assert.match(wxss, /var\(--bee-primary,\s*#F8C91C\)/);
  assert.match(wxss, /backdrop-filter:\s*blur\(4px\)/);
  assert.match(wxss, /var\(--bee-overlay-bg,\s*rgba\(15,\s*23,\s*42,\s*0\.42\)\)/);
  assert.match(wxss, /width:\s*96rpx;\s*height:\s*96rpx;/);
  assert.match(wxss, /width:\s*36rpx;\s*height:\s*36rpx;/);
  assert.match(wxss, /width:\s*22rpx;\s*height:\s*22rpx;/);
  assert.match(wxss, /\.bee-loading--still \.bee-loading__ring[\s\S]*animation:\s*none;/);
  assert.match(wxss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none;/);
});

test('bee-loading overlay lifetime marks and unmarks active page _brandLoadingMounted', t => {
  const def = loadBeeLoadingComponent(t);
  const prevGetCurrentPages = global.getCurrentPages;
  const fakePage = {};
  global.getCurrentPages = () => [fakePage];
  t.after(() => {
    if (prevGetCurrentPages === undefined) delete global.getCurrentPages;
    else global.getCurrentPages = prevGetCurrentPages;
  });

  const blockInst = { data: { variant: 'block' } };
  def.lifetimes.attached.call(blockInst);
  assert.equal(fakePage._brandLoadingMounted, undefined);

  const overlayInst = { data: { variant: 'overlay' } };
  def.lifetimes.attached.call(overlayInst);
  assert.equal(fakePage._brandLoadingMounted, true);
  assert.equal(fakePage._brandLoadingOverlayCount, 1);

  def.lifetimes.detached.call(overlayInst);
  assert.equal(fakePage._brandLoadingMounted, false);
  assert.equal(fakePage._brandLoadingOverlayCount, 0);
});

test('utils/loading.js timing lab: <200ms zero-flicker', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  const token = ctrl.show('保存中…');
  t.mock.timers.tick(150);
  ctrl.hide(token);
  t.mock.timers.tick(500);

  assert.equal(patches.length, 0, 'fast request <200ms must never trigger setData');
  assert.equal(ctrl.getActiveCount(), 0);
});

test('utils/loading.js timing lab: >200ms shows and respects 350ms minDurationMs', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  const token = ctrl.show('正在同步…');
  t.mock.timers.tick(199);
  assert.equal(patches.length, 0);

  t.mock.timers.tick(1); // t = 200ms
  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0].globalLoading, { show: true, text: '正在同步…', subText: '' });

  // Finish at t = 300ms (100ms after shown -> needs 250ms more to satisfy 350ms minDuration)
  t.mock.timers.tick(100);
  ctrl.hide(token);
  assert.equal(patches.length, 1, 'should hold during minDurationMs');

  t.mock.timers.tick(249);
  assert.equal(patches.length, 1);

  t.mock.timers.tick(1); // t = 550ms (350ms after shown)
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].globalLoading, { show: false, text: '', subText: '' });
});

test('utils/loading.js timing lab: delayMs=0 immediate show and immediate hide option', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  const token = ctrl.show({ text: '正在导出…', delayMs: 0 });
  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0].globalLoading, { show: true, text: '正在导出…', subText: '' });

  t.mock.timers.tick(50);
  ctrl.hide(token, { immediate: true });
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].globalLoading, { show: false, text: '', subText: '' });
});

test('utils/loading.js timing lab: >3500ms updates subText to slowText', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  const token = ctrl.show({
    text: '正在生成年报…',
    slowMs: 3500,
    slowText: '数据较多，请耐心稍候…',
  });

  t.mock.timers.tick(200);
  assert.deepEqual(patches.at(-1).globalLoading, { show: true, text: '正在生成年报…', subText: '' });

  t.mock.timers.tick(3299);
  assert.equal(patches.length, 1);

  t.mock.timers.tick(1); // t = 3500ms
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].globalLoading, {
    show: true,
    text: '正在生成年报…',
    subText: '数据较多，请耐心稍候…',
  });

  ctrl.hide(token);
  assert.equal(patches.length, 3);
  assert.deepEqual(patches[2].globalLoading, { show: false, text: '', subText: '' });
});

test('utils/loading.js concurrency: stale tokens ignored and concurrent tokens share overlay safely', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  const t1 = ctrl.show({ text: '请求 A', delayMs: 0 });
  assert.deepEqual(patches.at(-1).globalLoading, { show: true, text: '请求 A', subText: '' });

  t.mock.timers.tick(100);
  const t2 = ctrl.show({ text: '请求 B', delayMs: 0 });
  assert.deepEqual(patches.at(-1).globalLoading, { show: true, text: '请求 B', subText: '' });

  // Releasing t1 must not hide t2
  ctrl.hide(t1);
  assert.equal(ctrl.getActiveCount(), 1);
  assert.equal(patches.at(-1).globalLoading.show, true);
  assert.equal(patches.at(-1).globalLoading.text, '请求 B');

  // Releasing stale t1 again or unknown token is a no-op
  ctrl.hide(t1);
  ctrl.hide('unknown_token');
  assert.equal(ctrl.getActiveCount(), 1);
  assert.equal(patches.at(-1).globalLoading.show, true);

  // Releasing t2 after >= 350ms hides overlay
  t.mock.timers.tick(300);
  ctrl.hide(t2);
  assert.equal(ctrl.getActiveCount(), 0);
  assert.deepEqual(patches.at(-1).globalLoading, { show: false, text: '', subText: '' });
});

test('utils/loading.js destroy() clears all timers and resets visible state on unload', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { createPageLoadingController } = require(loadingUtilPath);
  const patches = [];
  const page = { setData(patch) { patches.push(patch); } };
  const ctrl = createPageLoadingController(page);

  ctrl.show({ text: '正在保存…', delayMs: 0, slowMs: 3500, slowText: '稍等…' });
  assert.equal(patches.length, 1);

  ctrl.destroy();
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].globalLoading, { show: false, text: '', subText: '' });
  assert.equal(ctrl.getActiveCount(), 0);

  // Advancing timers must not fire slowText or re-show
  t.mock.timers.tick(10000);
  assert.equal(patches.length, 2);
});

test('utils/loading.js showPageLoading/hidePageLoading falls back to wx.showLoading when page lacks $showLoading', t => {
  const { showPageLoading, hidePageLoading } = require(loadingUtilPath);
  const prevWx = global.wx;
  const wxCalls = [];
  global.wx = {
    showLoading(opts) { wxCalls.push(['show', opts]); },
    hideLoading() { wxCalls.push(['hide']); },
  };
  t.after(() => {
    if (prevWx === undefined) delete global.wx;
    else global.wx = prevWx;
  });

  const fallbackToken = showPageLoading({}, '处理中…');
  assert.deepEqual(wxCalls[0], ['show', { title: '处理中…', mask: true }]);
  hidePageLoading({}, fallbackToken);
  assert.deepEqual(wxCalls[1], ['hide']);

  const pageCalls = [];
  const enhancedPage = {
    $showLoading(opts) { pageCalls.push(['show', opts]); return 'tok_1'; },
    $hideLoading(tok, opts) { pageCalls.push(['hide', tok, opts]); },
  };
  const tok = showPageLoading(enhancedPage, { text: '加载中…', delayMs: 0 });
  assert.equal(tok, 'tok_1');
  hidePageLoading(enhancedPage, tok, { immediate: true });
  assert.deepEqual(pageCalls, [
    ['show', { text: '加载中…', delayMs: 0 }],
    ['hide', 'tok_1', { immediate: true }],
  ]);
});

test('app.js Page wrapper injects globalLoading, $showLoading, $hideLoading and cleans up on onUnload', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const prev = { Page: global.Page, App: global.App, wx: global.wx, getApp: global.getApp, getCurrentPages: global.getCurrentPages };
  const consoleMethods = { log: console.log, warn: console.warn };
  console.log = console.warn = () => {};

  let appInstance = null;
  let registered = null;
  global.Page = opts => { registered = opts; return opts; };
  global.App = opts => { appInstance = opts; };
  global.getApp = () => appInstance;
  global.getCurrentPages = () => [];
  global.wx = {
    cloud: { init() {} },
    getWindowInfo: () => ({ statusBarHeight: 20, screenHeight: 800, screenWidth: 400 }),
    setNavigationBarColor() {},
    switchTab() {},
    getStorageSync() {},
    setStorageSync() {},
    removeStorageSync() {},
  };

  const originalLoad = Module._load;
  delete require.cache[appPath];
  Module._load = function (request, parent) {
    if (parent && parent.filename === appPath) {
      if (request === './utils/cloud') return { callCloud: async () => ({}) };
      if (request === './utils/appearance') {
        return {
          getResolvedAppearance: () => ({ primaryColor: '#F8C91C' }),
          subscribe: () => () => {},
          refreshAppearance() {},
          bindUser() {},
        };
      }
    }
    return originalLoad.apply(this, arguments);
  };
  try {
    require(appPath);
  } finally {
    Module._load = originalLoad;
  }

  t.after(() => {
    delete require.cache[appPath];
    Object.assign(console, consoleMethods);
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete global[k];
      else global[k] = v;
    }
  });

  let unloadCalled = false;
  const pageDef = global.Page({
    data: { custom: 1 },
    onUnload(arg) { unloadCalled = arg; return 'bye'; },
  });

  assert.equal(pageDef, registered);
  assert.deepEqual(pageDef.data.globalLoading, { show: false, text: '', subText: '' });
  assert.equal(typeof pageDef.$showLoading, 'function');
  assert.equal(typeof pageDef.$hideLoading, 'function');

  const instance = {
    route: 'pages/index/index',
    data: { ...pageDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    $showLoading: pageDef.$showLoading,
    $hideLoading: pageDef.$hideLoading,
  };

  const token = instance.$showLoading({ text: '提交中…', delayMs: 0, slowMs: 3500, slowText: '仍在处理…' });
  assert.ok(token);
  assert.deepEqual(instance.data.globalLoading, { show: true, text: '提交中…', subText: '' });

  // Unload cleans up controller and preserves original onUnload return value
  const result = pageDef.onUnload.call(instance, 'reason');
  assert.equal(result, 'bye');
  assert.equal(unloadCalled, 'reason');
  assert.deepEqual(instance.data.globalLoading, { show: false, text: '', subText: '' });
  assert.equal(instance._loadingController, null);

  t.mock.timers.tick(5000);
  assert.deepEqual(instance.data.globalLoading, { show: false, text: '', subText: '' });
});

test('utils/cloud.js uses wx.showLoading by default and routes to $showLoading when brand overlay is mounted', async t => {
  const prevWx = global.wx;
  const prevGetCurrentPages = global.getCurrentPages;
  const wxCalls = [];
  let activePages = [];

  global.getCurrentPages = () => activePages;
  global.wx = {
    showLoading(opts) { wxCalls.push(['show', opts]); },
    hideLoading() { wxCalls.push(['hide']); },
    showToast() {},
    cloud: {
      callFunction({ success }) {
        success({ result: { success: true, data: { ok: 1 } } });
      },
    },
  };

  t.after(() => {
    delete require.cache[cloudUtilPath];
    if (prevWx === undefined) delete global.wx;
    else global.wx = prevWx;
    if (prevGetCurrentPages === undefined) delete global.getCurrentPages;
    else global.getCurrentPages = prevGetCurrentPages;
  });

  delete require.cache[cloudUtilPath];
  const { callCloud } = require(cloudUtilPath);

  // 1. Default page without brand overlay -> backwards-compatible wx.showLoading
  activePages = [{ data: {} }];
  const res1 = await callCloud('test/native', {}, { loadingText: '加载中…' });
  assert.deepEqual(res1, { ok: 1 });
  assert.deepEqual(wxCalls, [
    ['show', { title: '加载中…', mask: true }],
    ['hide'],
  ]);

  // 2. Page with mounted brand overlay -> routes to $showLoading / $hideLoading
  wxCalls.length = 0;
  const brandCalls = [];
  activePages = [{
    _brandLoadingMounted: true,
    $showLoading(opts) { brandCalls.push(['show', opts]); return 'tok_brand'; },
    $hideLoading(tok) { brandCalls.push(['hide', tok]); },
  }];
  const res2 = await callCloud('test/brand', {}, { loadingText: '正在保存…', slowText: '请稍候…' });
  assert.deepEqual(res2, { ok: 1 });
  assert.equal(wxCalls.length, 0);
  assert.equal(brandCalls.length, 2);
  assert.equal(brandCalls[0][0], 'show');
  assert.equal(brandCalls[0][1].text, '正在保存…');
  assert.equal(brandCalls[0][1].slowText, '请稍候…');
  assert.deepEqual(brandCalls[1], ['hide', 'tok_brand']);
});

test('editor.js edit entry renders full-page editLoading first, loads data in parallel, then reveals complete layout', async t => {
  const editorPath = path.join(__dirname, '../miniprogram/pages/record/editor.js');
  const editorWxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxml = fs.readFileSync(editorWxmlPath, 'utf8');
  assert.match(wxml, /class="edit-loading-stage"\s+wx:if="\{\{editLoading\}\}"/);
  assert.match(wxml, /wx:elif="\{\{editLoadError\}\}"/);

  const prevPage = global.Page;
  const prevGetApp = global.getApp;
  const prevWx = global.wx;
  const originalLoad = Module._load;

  let editorDef = null;
  let resolveRecordGet;
  let resolveAccountsGet;
  const recordGetPromise = new Promise(r => { resolveRecordGet = r; });
  const accountsGetPromise = new Promise(r => { resolveAccountsGet = r; });
  const calledRoutes = [];

  global.Page = def => { editorDef = def; };
  global.getApp = () => ({ globalData: { currentLedger: { _id: 'ledger_1' } } });
  global.wx = {
    getStorageSync: () => undefined,
    setStorageSync() {},
    setNavigationBarTitle() {},
    showToast() {},
    showLoading() { throw new Error('should not call wx.showLoading during edit initial load'); },
    hideLoading() {},
  };

  Module._load = function (request, parent, isMain) {
    if (request === '../../utils/cloud') {
      return {
        callCloud(route) {
          calledRoutes.push(route);
          if (route === 'record/get') return recordGetPromise;
          if (route === 'asset/accounts/get') return accountsGetPromise;
          if (route === 'category/list') return Promise.resolve({ categories: [] });
          if (route === 'tag/list') return Promise.resolve({ tags: [] });
          return Promise.resolve({});
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = originalLoad;
    delete require.cache[editorPath];
    if (prevPage === undefined) delete global.Page; else global.Page = prevPage;
    if (prevGetApp === undefined) delete global.getApp; else global.getApp = prevGetApp;
    if (prevWx === undefined) delete global.wx; else global.wx = prevWx;
  });

  delete require.cache[editorPath];
  require(editorPath);
  assert.ok(editorDef);

  const page = {
    ...editorDef,
    data: { ...editorDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    getTabBar: () => null,
  };

  const entryPromise = page.startRecordContext({ id: 'rec_edit_1', ledgerId: 'ledger_1' });

  // 首帧立即进入 editLoading，且并行发起 record/get 与 asset/accounts/get
  assert.equal(page.data.editLoading, true);
  assert.equal(page.data.editLoadError, '');
  assert.ok(calledRoutes.includes('record/get'));
  assert.ok(calledRoutes.includes('asset/accounts/get'));

  resolveAccountsGet({ accounts: [{ id: 'acc_1', name: '微信零钱', type: 'wechat' }] });
  resolveRecordGet({
    record: {
      _id: 'rec_edit_1',
      ledgerId: 'ledger_1',
      type: 'expense',
      amount: 68.5,
      categoryId: 'cat_food',
      categoryName: '餐饮',
      accountId: 'acc_1',
      account: '微信零钱',
      date: '2026-11-21',
      note: '晚餐',
      syncVersion: 3,
    },
  });

  await entryPromise;

  assert.equal(page.data.editLoading, false);
  assert.equal(page.data.editLoadError, '');
  assert.equal(page.data.isEdit, true);
  assert.equal(page.data.amountStr, '68.5');
  assert.equal(page.data.note, '晚餐');
  assert.equal(page.data.selectedAccount, '微信零钱');
});
