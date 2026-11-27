const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('洞察页：仅结余视角显示 summary-card-title，总支出与总收入不显示标题', () => {
  const wxml = read('miniprogram/pages/analytics/analytics.wxml');
  const titleLine = wxml
    .split(/\r?\n/)
    .find((line) => line.includes('class="summary-card-title"'));

  assert.ok(titleLine, 'analytics.wxml 应包含 summary-card-title');
  assert.match(titleLine, /wx:if="\{\{type === 'balance'\}\}"/);
  assert.doesNotMatch(titleLine, /'总支出'\s*:\s*\(type/);
  assert.match(wxml, /summary-big-amount--lead/);
});

test('标签管理：新建按钮使用自适应 currentColor 加号并在深色模式采用着色胶囊', () => {
  const wxml = read('miniprogram/pkg-settings/tag-management/tag-management.wxml');
  const wxss = read('miniprogram/pkg-settings/tag-management/tag-management.wxss');

  const btnMatch = wxml.match(/<view class="primary-compact-btn"[\s\S]*?<\/view>/);
  assert.ok(btnMatch, 'tag-management.wxml 应包含 primary-compact-btn');
  assert.doesNotMatch(btnMatch[0], /Plus\.svg/);
  assert.match(btnMatch[0], /btn-plus-glyph/);

  assert.match(wxss, /\.theme-dark\s+\.primary-compact-btn\s*\{[^}]*--bee-primary-soft-16/);
});

test('首页：自定义导航栏启用且搜索按钮位于右上角胶囊左侧，移除列表标题行 search-link', () => {
  const indexJson = JSON.parse(read('miniprogram/pages/index/index.json'));
  const indexWxml = read('miniprogram/pages/index/index.wxml');

  assert.equal(indexJson.navigationStyle, 'custom');
  assert.match(indexWxml, /class="home-nav-search"[^>]*bindtap="goToSearch"/);
  assert.doesNotMatch(indexWxml, /search-link/);
});

test('记账页：移除 140rpx 底部灰带 padding，改用末尾 scroll-bottom-spacer 区分栈页与 Tab 页', () => {
  const editorWxss = read('miniprogram/pages/record/editor.wxss');
  const editorWxml = read('miniprogram/pages/record/editor.wxml');

  assert.doesNotMatch(editorWxss, /\.category-step\s+\.editor-content-scroll\s*\{[^}]*140rpx/);
  assert.match(editorWxss, /\.category-step\s+\.scroll-bottom-spacer\s*\{/);
  assert.match(editorWxss, /\.category-step\s+\.scroll-bottom-spacer--tabbar\s*\{/);
  assert.match(editorWxml, /class="scroll-bottom-spacer\s+\{\{isTabPage && !isEdit && !categoryReturnToForm \? 'scroll-bottom-spacer--tabbar' : ''\}\}"/);
});
