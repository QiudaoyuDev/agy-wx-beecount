// Run with: node --test tests/index-theme-scrollbar.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = relative => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');

test('index.wxml main-content scroll-view configures enhanced and show-scrollbar', () => {
  const wxml = read('miniprogram/pages/index/index.wxml');
  const scrollViewMatch = wxml.match(/<scroll-view\s+([^>]+)>/i);
  assert.ok(scrollViewMatch, 'scroll-view tag exists in index.wxml');
  const attrs = scrollViewMatch[1];
  assert.match(attrs, /class="[^"]*main-content[^"]*"/, 'contains class main-content');
  assert.match(attrs, /enhanced="\{\{true\}\}"/, 'enhanced="{{true}}" configured');
  assert.match(attrs, /show-scrollbar="\{\{false\}\}"/, 'show-scrollbar="{{false}}" configured');
  assert.match(attrs, /scroll-y/, 'retains scroll-y');
});

test('index.wxss and app.wxss hide scrollbars across webview and native styles', () => {
  const indexWxss = read('miniprogram/pages/index/index.wxss');
  const appWxss = read('miniprogram/app.wxss');

  // Local index.wxss rules
  assert.match(indexWxss, /::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;[^}]*color:\s*transparent;/s);
  assert.match(indexWxss, /\.main-content::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s);
  assert.match(indexWxss, /\.main-content\s*\{[^}]*scrollbar-width:\s*none;/s);

  // Global app.wxss rules
  assert.match(appWxss, /::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;[^}]*color:\s*transparent;/s);
  assert.match(appWxss, /scroll-view::-webkit-scrollbar\s*\{[^}]*display:\s*none;/s);
  assert.match(appWxss, /scroll-view\s*\{[^}]*scrollbar-width:\s*none;/s);
});

test('index.json uses theme fallback for the native window', () => {
  const jsonContent = read('miniprogram/pages/index/index.json');
  const config = JSON.parse(jsonContent);
  assert.equal(config.backgroundColor, '#F8C91C', 'index.json uses the default primary color');
  assert.equal(config.enablePullDownRefresh, true, 'retains pull down refresh');
});

test('appearance.js getThemeBackgrounds and applyThemeBackgrounds compute and apply correct colors', () => {
  const appearance = require('../miniprogram/utils/appearance');
  const prevWx = global.wx;

  const bgCalls = [];
  const textStyleCalls = [];
  global.wx = {
    setBackgroundColor: opts => bgCalls.push(opts),
    setBackgroundTextStyle: opts => textStyleCalls.push(opts),
    getSystemInfoSync: () => ({ theme: 'light' })
  };

  try {
    // 1. Light theme with custom blue color
    const blueTheme = { primaryColor: '#2196F3', onPrimary: '#FFFFFF' };
    const blueBg = appearance.getThemeBackgrounds(blueTheme, false, true);
    assert.equal(blueBg.backgroundColorTop, '#2196F3');
    assert.equal(blueBg.backgroundColorBottom, '#F5F6F7');
    assert.equal(blueBg.backgroundColor, '#F7F8FA');
    assert.equal(blueBg.textStyle, 'light');

    // 2. Light theme with yellow color (dark text on header)
    const yellowTheme = { primaryColor: '#F8C91C', onPrimary: '#111827' };
    const yellowBg = appearance.getThemeBackgrounds(yellowTheme, false, true);
    assert.equal(yellowBg.backgroundColorTop, '#F8C91C');
    assert.equal(yellowBg.backgroundColorBottom, '#F5F6F7');
    assert.equal(yellowBg.textStyle, 'dark');

    // 3. Dark mode theme
    const darkBg = appearance.getThemeBackgrounds(blueTheme, true, true);
    assert.equal(darkBg.backgroundColorTop, '#2196F3');
    assert.equal(darkBg.backgroundColorBottom, '#1D1D1D');
    assert.equal(darkBg.backgroundColor, '#1D1D1D');

    // 4. Test applyThemeBackgrounds invokes wx APIs
    appearance.applyThemeBackgrounds(blueTheme, false, true);
    assert.equal(bgCalls.length, 1);
    assert.deepEqual(bgCalls[0], {
      backgroundColor: '#F7F8FA',
      backgroundColorTop: '#2196F3',
      backgroundColorBottom: '#F5F6F7',
      fail: bgCalls[0].fail
    });
    assert.equal(textStyleCalls.length, 1);
    assert.deepEqual(textStyleCalls[0], {
      textStyle: 'light',
      fail: textStyleCalls[0].fail
    });
  } finally {
    global.wx = prevWx;
  }
});

test('index.js applyTheme dynamically sets background colors matching current theme without yellow residue', () => {
  const prevWx = global.wx;
  const prevPage = global.Page;
  const prevApp = global.App;

  const bgCalls = [];
  const textStyleCalls = [];
  let registeredPageOptions = null;
  let themeChangeCb = null;

  global.Page = options => {
    registeredPageOptions = options;
    return options;
  };
  global.getApp = () => ({
    globalData: { isLoggedIn: false, systemInfo: null },
    whenLoginReady: () => {}
  });
  global.wx = {
    getWindowInfo: () => ({ statusBarHeight: 20, screenHeight: 800, screenWidth: 400 }),
    getSystemInfoSync: () => ({ theme: 'light', statusBarHeight: 20 }),
    setBackgroundColor: opts => bgCalls.push(opts),
    setBackgroundTextStyle: opts => textStyleCalls.push(opts),
    onThemeChange: cb => { themeChangeCb = cb; },
    offThemeChange: () => { themeChangeCb = null; },
    getStorageSync: () => null,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] })
  };

  const indexPath = require.resolve('../miniprogram/pages/index/index');
  delete require.cache[indexPath];
  require(indexPath);

  try {
    assert.ok(registeredPageOptions, 'index page registered');
    assert.equal(typeof registeredPageOptions.applyTheme, 'function', 'applyTheme method exists');

    const pageInstance = {
      ...registeredPageOptions,
      data: { ...registeredPageOptions.data },
      setData(patch) { Object.assign(this.data, patch); }
    };

    // Test applyTheme with blue theme
    pageInstance.applyTheme({ primaryColor: '#2196F3', onPrimary: '#FFFFFF' });
    assert.equal(bgCalls.length, 1);
    assert.equal(bgCalls[0].backgroundColorTop, '#2196F3');
    assert.equal(bgCalls[0].backgroundColorBottom, '#F5F6F7');
    assert.equal(bgCalls[0].backgroundColor, '#2196F3');
    assert.notEqual(bgCalls[0].backgroundColorTop, '#F8C91C');
    assert.notEqual(bgCalls[0].backgroundColorBottom, '#F8C91C');

    // Test applyTheme with green theme
    pageInstance.applyTheme({ primaryColor: '#26A69A', onPrimary: '#FFFFFF' });
    assert.equal(bgCalls.length, 2);
    assert.equal(bgCalls[1].backgroundColorTop, '#26A69A');
    assert.equal(bgCalls[1].backgroundColorBottom, '#F5F6F7');

    // Test onLoad and onShow execute applyTheme
    pageInstance.onLoad();
    assert.ok(bgCalls.length >= 3);
    assert.ok(themeChangeCb, 'theme change listener registered');

    pageInstance.onShow();
    assert.equal(bgCalls.length, 3, '主题不变时重新显示无需设置原生窗口背景');
    themeChangeCb({ theme: 'dark' });
    assert.equal(bgCalls.length, 4);
    assert.equal(bgCalls.at(-1).backgroundColor, bgCalls.at(-1).backgroundColorTop);

    // Test onUnload unregisters theme change listener
    pageInstance.onUnload();
    assert.equal(pageInstance._themeChangeListener, null);
  } finally {
    global.wx = prevWx;
    global.Page = prevPage;
    global.App = prevApp;
    delete require.cache[indexPath];
  }
});

test('明细页面底色随主题色变化，覆盖渲染前的原生窗口和页面背景', () => {
  const config = JSON.parse(read('miniprogram/pages/index/index.json'));
  const wxml = read('miniprogram/pages/index/index.wxml');
  const wxss = read('miniprogram/pages/index/index.wxss');
  const appearance = require('../miniprogram/utils/appearance');
  assert.equal(config.backgroundColor, '#F8C91C');
  assert.match(wxss, /page\s*\{[^}]*background-color:\s*#F8C91C/s);
  assert.match(wxml, /<page-meta\s+page-style="background-color:\s*\{\{appearance\.primaryColor\}\};?"/);
  for (const color of ['#F8C91C', '#2196F3']) {
    const bg = appearance.getThemeBackgrounds({ primaryColor: color, onPrimary: '#111827' }, false, true, true);
    assert.equal(bg.backgroundColor, color);
    assert.equal(bg.backgroundColorTop, color);
  }
});
