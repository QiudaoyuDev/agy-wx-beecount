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

test('账单搜索页：确认触发搜索、聚焦显隐清除按钮、空态插画与底线文案', () => {
  const searchWxml = read('miniprogram/pkg-record/record/search.wxml');
  const searchWxss = read('miniprogram/pkg-record/record/search.wxss');
  const searchJs = read('miniprogram/pkg-record/record/search.js');

  // 1. 底部收口：logo + 我是有底线的~
  assert.match(searchWxml, /class="list-end-line"/);
  assert.match(searchWxml, /class="list-end-logo"[^>]*src="\/images\/logo_216\.png"/);
  assert.match(searchWxml, /我是有底线的~/);
  assert.doesNotMatch(searchWxml, /已显示全部 \{\{records\.length\}\} 笔账单/);

  // 2. 无结果空态：透明底插画 + 柔和文案 + 可移除筛选标签（不展示关键词标签）
  assert.match(searchWxml, /class="search-empty-state/);
  assert.match(searchWxml, /src="\/pkg-record\/assets\/search-empty\.svg"/);
  assert.match(searchWxml, /抱歉，没有找到匹配的账单，换个词试试~/);
  assert.match(searchWxml, /activeFilterTags/);
  assert.match(searchWxml, /bindtap="onRemoveFilterTag"/);
  assert.match(searchWxml, /重置全部筛选/);
  assert.doesNotMatch(searchJs, /关键词:/);

  // 3. 搜索图标调浅 & 叉号仅在聚焦且有值时显示、滚动/失焦隐藏
  assert.match(searchWxss, /\.search-svg\s*\{[^}]*opacity:\s*0\.38/);
  assert.match(searchWxss, /\.theme-dark\s+\.search-svg\s*\{[^}]*opacity:\s*0\.48/);
  assert.match(searchWxml, /wx:if="\{\{keyword && isSearchFocused\}\}"/);
  assert.match(searchWxml, /bindfocus="onKeywordFocus"/);
  assert.match(searchWxml, /bindblur="onKeywordBlur"/);
  assert.match(searchWxml, /bindscroll="onResultsScroll"/);

  // 4. 取消实时搜索，改为搜索按钮/键盘确认触发
  assert.match(searchWxml, /class="search-submit-btn"[^>]*bindtap="onKeywordConfirm"/);
  assert.match(searchJs, /appliedKeyword/);
  assert.match(searchJs, /onKeywordFocus\s*\(/);
  assert.match(searchJs, /onKeywordBlur\s*\(/);
  assert.match(searchJs, /onResultsScroll\s*\(/);
  const inputFnMatch = searchJs.match(/onKeywordInput\s*\([^)]*\)\s*\{[\s\S]*?\n\s*\},/);
  assert.ok(inputFnMatch, 'onKeywordInput method should exist');
  assert.doesNotMatch(inputFnMatch[0], /setTimeout|searchTimer|applyFilterAndSearch|fetchRecords/);
});
