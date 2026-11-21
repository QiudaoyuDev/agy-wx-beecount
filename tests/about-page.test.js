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
  require('../miniprogram/pkg-settings/settings/about.js');

  assert.ok(pageData, 'about.js 成功注册页面数据');
  assert.equal(pageData.version, '0.0.1', '版本信息必须为 0.0.1');
  assert.ok(pageData.introText && pageData.introText.includes('蜜记账本'), '包含产品简介内容');
  assert.ok(Array.isArray(pageData.features) && pageData.features.length >= 3, '包含核心功能特性列表');
});

test('关于页面 WXML 模板在产品简介底部展示版本号，且移除独立版本块与反馈功能', () => {
  const wxmlPath = path.join(__dirname, '..', 'miniprogram', 'pkg-settings', 'settings', 'about.wxml');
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
  const jsonPath = path.join(__dirname, '..', 'miniprogram', 'pkg-settings', 'settings', 'about.json');
  const json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  assert.equal(json.navigationBarTitleText, '关于蜜记', '导航栏标题正确');
});

test('关于页面方案 A 升级契约：暖金图标名片、品牌故事入口、顶部单处版本号、特性矢量一致与动态令牌', () => {
  let pageData;
  global.getApp = () => ({ globalData: { safeAreaInsets: { bottom: 20 } } });
  global.Page = (options) => { pageData = options.data; };
  const jsPath = require.resolve('../miniprogram/pkg-settings/settings/about.js');
  delete require.cache[jsPath];
  require(jsPath);

  const wxml = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pkg-settings', 'settings', 'about.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pkg-settings', 'settings', 'about.wxss'), 'utf8');

  // 1. 顶部品牌图标使用轻量透明 logo_216.png 并搭配暖金/主色圆角底板（不再使用 logo2.png）
  assert.match(wxml, /class="brand-logo"[^>]*src="\/images\/logo_216\.png"/);
  assert.doesNotMatch(wxml, /logo2\.png/);
  assert.match(wxss, /\.brand-logo-frame\s*\{[^}]*var\(--bee-primary/s);

  // 2. 品牌故事入口文案为「品牌故事」
  assert.match(wxml, /<text class="story-btn-text">品牌故事<\/text>/);

  // 3. 版本号仅在顶部品牌名片展示 1 次，产品简介卡片底部不再重复展示「当前版本」
  assert.equal((wxml.match(/v\{\{version\}\}/g) || []).length, 1);
  assert.doesNotMatch(wxml, /当前版本/);

  // 4. 特性列表全部采用 /icons/ui/*.svg 线性图标，第 2 项使用 Users.svg
  assert.equal(pageData.features[1].icon, '/icons/ui/Users.svg');
  assert.ok(pageData.features.every((item) => /^\/icons\/ui\/[A-Za-z0-9_-]+\.svg$/.test(item.icon)));

  // 5. 清除硬编码 #8C5300，皮肤模式下隐藏顶部托底，取消 justify 两端对齐
  assert.doesNotMatch(wxss, /#8C5300/i);
  assert.match(wxss, /\.appearance-skinned\s+\.about-container::before\s*\{\s*display:\s*none;\s*\}/);
  assert.doesNotMatch(wxss, /text-align:\s*justify/);
});
