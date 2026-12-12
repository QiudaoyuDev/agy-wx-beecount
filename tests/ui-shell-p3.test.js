const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MINIPROGRAM_DIR = path.join(ROOT, 'miniprogram');

function walkFiles(dir, ext) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(fullPath);
    }
  }
  return results;
}

test('P3-1: 四大主 Tab 页统一 navigationStyle: custom，analytics/account/mine 接入 <bee-nav-bar> 且 analytics 开启下拉刷新', () => {
  const tabPages = ['index', 'analytics', 'account', 'mine'];
  for (const page of tabPages) {
    const json = JSON.parse(
      fs.readFileSync(path.join(MINIPROGRAM_DIR, 'pages', page, `${page}.json`), 'utf8')
    );
    assert.equal(json.navigationStyle, 'custom', `${page}.json 应为 navigationStyle: "custom"`);
  }

  const analyticsWxml = fs.readFileSync(path.join(MINIPROGRAM_DIR, 'pages/analytics/analytics.wxml'), 'utf8');
  assert.match(analyticsWxml, /refresher-enabled/, 'analytics.wxml 应通过 scroll-view refresher-enabled 支持下拉刷新');

  for (const page of ['analytics', 'account', 'mine']) {
    const wxml = fs.readFileSync(path.join(MINIPROGRAM_DIR, 'pages', page, `${page}.wxml`), 'utf8');
    assert.ok(wxml.includes('<bee-nav-bar'), `${page}.wxml 应接入 <bee-nav-bar>`);
  }

  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM_DIR, 'app.json'), 'utf8'));
  assert.equal(appJson.usingComponents['bee-nav-bar'], '/components/bee-nav-bar/index');
});

test('P3-2: 四大主 Tab 页与日历页均已接入 <bee-skeleton>，且全站 wx.showLoading <= 2', () => {
  const skeletonTargets = [
    'pages/index/index.wxml',
    'pages/analytics/analytics.wxml',
    'pages/account/account.wxml',
    'pages/mine/mine.wxml',
    'pkg-record/calendar/calendar.wxml',
  ];

  for (const rel of skeletonTargets) {
    const wxml = fs.readFileSync(path.join(MINIPROGRAM_DIR, rel), 'utf8');
    assert.ok(wxml.includes('<bee-skeleton'), `${rel} 尚未接入 <bee-skeleton>`);
  }

  let totalShowLoading = 0;
  for (const filePath of walkFiles(MINIPROGRAM_DIR, '.js')) {
    const stripped = fs
      .readFileSync(filePath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    const matches = stripped.match(/\bwx\.showLoading\s*\(/g) || [];
    totalShowLoading += matches.length;
  }

  assert.ok(totalShowLoading <= 2, `全站业务 JS wx.showLoading 调用数 (${totalShowLoading}) 超过 2`);
});

test('P3-3: custom-tab-bar 引用的 icons/tabbar/*.svg 均存在且 viewBox="0 0 24 24"，app.json tabBar 占位 PNG 合法存在', () => {
  const tabBarJs = fs.readFileSync(path.join(MINIPROGRAM_DIR, 'custom-tab-bar/index.js'), 'utf8');
  const svgMatches = tabBarJs.match(/\/icons\/tabbar\/[a-zA-Z0-9_-]+\.svg/g) || [];
  assert.ok(svgMatches.length >= 8, 'custom-tab-bar 应引用 icons/tabbar/*.svg');

  for (const relSvg of new Set(svgMatches)) {
    const fullPath = path.join(MINIPROGRAM_DIR, relSvg.replace(/^\//, ''));
    assert.ok(fs.existsSync(fullPath), `缺少 TabBar SVG: ${relSvg}`);
    const content = fs.readFileSync(fullPath, 'utf8');
    assert.match(content, /viewBox="0 0 24 24"/, `${relSvg} 应使用 viewBox="0 0 24 24"`);
  }

  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM_DIR, 'app.json'), 'utf8'));
  for (const item of appJson.tabBar.list) {
    assert.ok(fs.existsSync(path.join(MINIPROGRAM_DIR, item.iconPath)), `缺少占位 iconPath: ${item.iconPath}`);
    assert.ok(fs.existsSync(path.join(MINIPROGRAM_DIR, item.selectedIconPath)), `缺少占位 selectedIconPath: ${item.selectedIconPath}`);
  }
});
