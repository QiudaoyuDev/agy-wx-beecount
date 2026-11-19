const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('关于页面 JS 数据包含版本信息 0.0.1 与产品简介', () => {
  let pageData;
  global.getApp = () => ({
    globalData: {
      safeAreaInsets: { bottom: 20 },
    },
  });
  global.Page = (options) => {
    pageData = options.data;
  };
  require('../miniprogram/pages/settings/about.js');

  assert.ok(pageData, 'about.js 成功注册页面数据');
  assert.equal(pageData.version, '0.0.1', '版本信息必须为 0.0.1');
  assert.ok(pageData.introText && pageData.introText.includes('蜜记账本'), '包含产品简介内容');
  assert.ok(Array.isArray(pageData.features) && pageData.features.length >= 3, '包含核心功能特性列表');
});

test('关于页面 WXML 模板正确绑定简介与版本号', () => {
  const wxmlPath = path.join(__dirname, '..', 'miniprogram', 'pages', 'settings', 'about.wxml');
  const wxml = fs.readFileSync(wxmlPath, 'utf8');

  assert.match(wxml, /class="brand-logo"/, '包含品牌 logo');
  assert.match(wxml, /Version\s*\{\{version\}\}/, 'Hero 区展示版本号');
  assert.match(wxml, /产品简介/, '包含产品简介卡片标题');
  assert.match(wxml, /\{\{introText\}\}/, '渲染产品简介文本');
  assert.match(wxml, /版本信息/, '包含版本信息卡片');
  assert.match(wxml, /v\{\{version\}\}/, '版本信息卡片中展示当前版本号');
});

test('关于页面 JSON 配置导航栏标题为关于蜜记', () => {
  const jsonPath = path.join(__dirname, '..', 'miniprogram', 'pages', 'settings', 'about.json');
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  assert.equal(json.navigationBarTitleText, '关于蜜记', '导航栏标题正确');
});
