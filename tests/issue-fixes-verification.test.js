const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 1. 年度海报弹窗预览高度修复验证
test('年度海报预览弹窗拥有固定视口高度，避免预览图片高度塌缩', () => {
  const wxssPath = path.join(__dirname, '../miniprogram/pkg-report/report/annual_report.wxss');
  const wxss = fs.readFileSync(wxssPath, 'utf8');

  // .poster-modal-dialog 必须具有 height: 85vh;
  assert.match(wxss, /\.poster-modal-dialog\s*\{[^}]*height:\s*85vh;/);
  // .modal-preview-body 必须是 flex: 1 且 max-height: none
  assert.match(wxss, /\.modal-preview-body\s*\{[^}]*max-height:\s*none;/);
});

// 2. 记账界面金额大字与中间布局优化验证
test('记账页面金额大字加倍醒目，且中间包含扩加的账户/日期/凭证大按钮与精选便签', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxssPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxss');
  const jsPath = path.join(__dirname, '../miniprogram/pages/record/editor.js');

  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(wxssPath, 'utf8');
  const js = fs.readFileSync(jsPath, 'utf8');

  // 金额大字与货币符号字号统一为 88rpx
  assert.match(wxss, /\.amount-number\s*\{[^}]*font-size:\s*88rpx;/);
  assert.match(wxss, /\.currency-symbol\s*\{[^}]*font-size:\s*88rpx;/);
  // 必须提供三等分网格布局的大功能按钮行，不包含冗余快捷分类
  assert.match(wxss, /\.aux-btn-row\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(wxml, /class="[^"]*aux-btn-row[^"]*"/);
  assert.match(wxml, /class="[^"]*aux-btn-card[^"]*"/);
  assert.doesNotMatch(wxml, /class="[^"]*quick-categories-scroll[^"]*"/);
  // 快捷便签数量精简且包含高铁
  assert.match(wxml, /class="[^"]*quick-notes-wrap[^"]*"/);
  assert.match(js, /高铁/);
  assert.match(js, /早餐/);
  assert.match(js, /午餐/);
});

// 3. 日历视图单条账单分类图标与明细界面统一
test('日历视图单条账单使用 SVG 矢量图标，与首页及明细界面规范完全统一', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pkg-record/calendar/calendar.wxml');
  const wxssPath = path.join(__dirname, '../miniprogram/pkg-record/calendar/calendar.wxss');
  const jsPath = path.join(__dirname, '../miniprogram/pkg-record/calendar/calendar.js');

  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(wxssPath, 'utf8');
  const js = fs.readFileSync(jsPath, 'utf8');

  // 不再使用 record-emoji
  assert.doesNotMatch(wxml, /class="record-emoji"/);
  // 使用 record-svg-icon
  assert.match(wxml, /class="record-svg-icon"/);
  // js 注入 iconPath
  assert.match(js, /iconPath:\s*meta\.iconPath/);
  // wxss 中 record-icon-box 与首页一致为 24rpx 圆角浅灰方圆
  assert.match(wxss, /\.record-icon-box\s*\{[^}]*border-radius:\s*24rpx;/);
});

// 4. 记账界面放弃记录统一 UI 与交互设计验证 (Unslop)
test('记账界面具备统一高质感的放弃记录弹窗，TabBar 切换与返回优先调起该弹窗', () => {
  const editorWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxml'), 'utf8');
  const editorWxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxss'), 'utf8');
  const editorJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.js'), 'utf8');
  const tabbarJs = fs.readFileSync(path.join(__dirname, '../miniprogram/custom-tab-bar/index.js'), 'utf8');

  // editor.wxml 必须包含统一模态弹窗及草稿信息卡片
  assert.match(editorWxml, /class="[^"]*bee-modal-overlay[^"]*"/);
  assert.match(editorWxml, /class="[^"]*modal-warn-svg[^"]*"/);
  assert.match(editorWxml, /放弃这笔记录？/);
  assert.match(editorWxml, /class="[^"]*btn-abandon[^"]*"/);
  assert.match(editorWxml, /class="[^"]*btn-continue[^"]*"/);

  // editor.wxss 包含毛玻璃与 Unslop 设计样式
  assert.match(editorWxss, /\.bee-modal-overlay\s*\{[^}]*backdrop-filter:\s*blur\(14px\);/);
  assert.match(editorWxss, /\.btn-continue\s*\{[^}]*background-color:\s*var\(--bee-primary\);/);

  // editor.js 提供统一调起和处理方法
  assert.match(editorJs, /showAbandonConfirm\s*\(/);
  assert.match(editorJs, /onCancelAbandon\s*\(/);
  assert.match(editorJs, /onConfirmAbandon\s*\(/);

  // custom-tab-bar/index.js 优先调用统一弹窗而非强制原生
  assert.match(tabbarJs, /current\.showAbandonConfirm/);
});
