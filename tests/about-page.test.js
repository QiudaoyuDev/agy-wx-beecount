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

test('关于页面 WXML 模板在产品简介底部展示版本号，且移除独立版本块与反馈功能', () => {
  const wxmlPath = path.join(__dirname, '..', 'miniprogram', 'pages', 'settings', 'about.wxml');
  const wxml = fs.readFileSync(wxmlPath, 'utf8');

  assert.match(wxml, /class="brand-logo"/, '包含品牌 logo');
  assert.match(wxml, /class="brand-name">蜜记<\/text>/, '包含蜜记品牌名');
  assert.doesNotMatch(wxml, /BeeCount/, '已移除蜜记旁边的 BeeCount 英文副标');

  assert.match(wxml, /产品简介/, '包含产品简介标题');
  assert.match(wxml, /\{\{introText\}\}/, '渲染产品简介文本');
  assert.match(wxml, /v\{\{version\}\}/, '在产品简介底部展示版本号');

  // 验证移除了独立的版本卡片模块
  assert.doesNotMatch(wxml, /class="version-card/, '不应有独立的版本信息块卡片');

  // 验证移除了反馈表单与反馈弹窗
  assert.doesNotMatch(wxml, /class="feedback-card/, '不应有反馈表单卡片');
  assert.doesNotMatch(wxml, /showFeedbackSuccessModal/, '不应有反馈成功弹窗');

  // 验证底部不再显示 copyright，并在口号前展示品牌 logo
  assert.doesNotMatch(wxml, /Copyright/i, '底部不应显示 copyright 这一行');
  assert.match(wxml, /class="footer-bee-logo"[^>]*src="\/images\/logo_216\.png"/, '底部口号前展示品牌 logo');
  assert.match(wxml, /勤劳酿蜜，见账心悦/, '展示勤劳酿蜜口号');
});

test('关于页面 JSON 配置导航栏标题为关于蜜记', () => {
  const jsonPath = path.join(__dirname, '..', 'miniprogram', 'pages', 'settings', 'about.json');
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  assert.equal(json.navigationBarTitleText, '关于蜜记', '导航栏标题正确');
});
