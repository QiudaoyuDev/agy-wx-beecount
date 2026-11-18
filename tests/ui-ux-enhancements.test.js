const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(repoRoot, file), 'utf8');

test('P0 - 1. Custom Tab Bar uses dynamic bee-surface and blur filter', () => {
  const wxss = read('miniprogram/custom-tab-bar/index.wxss');
  assert.match(wxss, /background:\s*var\(--bee-surface/);
  assert.match(wxss, /backdrop-filter:\s*var\(--bee-card-blur/);
  assert.match(wxss, /-webkit-backdrop-filter:\s*var\(--bee-card-blur/);
});

test('P0 - 2. Home overlays establish localized appearance context', () => {
  const wxml = read('miniprogram/pages/index/index.wxml');
  assert.match(wxml, /class="bee-modal-overlay\s+appearance-root[^"]*"\s+style="\{\{appearance\.style\}\}"/);
  assert.match(wxml, /class="ledger-sheet-mask\s+appearance-root[^"]*"\s+style="\{\{appearance\.style\}\}"/);
  assert.match(wxml, /class="report-sheet-mask\s+appearance-root[^"]*"\s+style="\{\{appearance\.style\}\}"/);
});

test('P1 - 3. Close buttons uniformly use X.svg vector icons without raw × text', () => {
  const actionSheetWxml = read('miniprogram/components/bee-action-sheet/index.wxml');
  const indexWxml = read('miniprogram/pages/index/index.wxml');
  
  assert.match(actionSheetWxml, /class="sheet-close-btn"[^>]*>[\s\S]*?src="\/icons\/ui\/X\.svg"/);
  assert.match(indexWxml, /class="ledger-sheet-close"[^>]*>[\s\S]*?src="\/icons\/ui\/X\.svg"/);
  assert.match(indexWxml, /class="report-sheet-close"[^>]*>[\s\S]*?src="\/icons\/ui\/X\.svg"/);
  
  assert.doesNotMatch(actionSheetWxml, />×</);
  assert.doesNotMatch(indexWxml, /class="ledger-sheet-close"[^>]*>×/);
  assert.doesNotMatch(indexWxml, /class="report-sheet-close"[^>]*>×/);
});

test('P1 - 4. app.wxss establishes standardized bee-segmented control tokens', () => {
  const appWxss = read('miniprogram/app.wxss');
  assert.match(appWxss, /\.bee-segmented\s*\{/);
  assert.match(appWxss, /\.bee-segmented-item\s*\{/);
  assert.match(appWxss, /\.bee-segmented-item\.active\s*\{/);
});

test('P1 - 5. List items and menus use ChevronRight.svg instead of Unicode ›', () => {
  const accountWxml = read('miniprogram/pages/account/account.wxml');
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  const actionSheetWxml = read('miniprogram/components/bee-action-sheet/index.wxml');
  const personalizeWxml = read('miniprogram/pages/settings/personalize.wxml');
  const editorWxml = read('miniprogram/pages/record/editor.wxml');

  assert.match(accountWxml, /class="item-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  assert.match(accountWxml, /class="group-chevron-svg[^"]*"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  assert.match(accountWxml, /class="item-restore-tag">编辑恢复<\/text>/);

  assert.match(analyticsWxml, /class="comp-cell-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  assert.match(actionSheetWxml, /class="sheet-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  assert.match(personalizeWxml, /class="menu-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  assert.match(editorWxml, /class="manage-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
});

test('P1 - 6. Mine greeting uses SVG vector icons and no emojis', () => {
  const mineJs = read('miniprogram/pages/mine/mine.js');
  const mineWxml = read('miniprogram/pages/mine/mine.wxml');

  assert.doesNotMatch(mineJs, /["']🌅["']|["']☀️["']|["']🌙["']/);
  assert.match(mineJs, /\/icons\/ui\/Sun\.svg/);
  assert.match(mineJs, /\/icons\/ui\/Moon\.svg/);
  assert.match(mineWxml, /class="greeting-icon-svg"\s+src="\{\{greeting\.icon/);
});

test('P1 - 7. Budget overflow uses pure semantic token --bee-expense without hue gradients', () => {
  const indexWxss = read('miniprogram/pages/index/index.wxss');
  assert.doesNotMatch(indexWxss, /\.budget-bar-fill\.overflow\s*\{[^}]*linear-gradient/);
  assert.match(indexWxss, /\.budget-bar-fill\.overflow\s*\{[^}]*background:\s*var\(--bee-expense/);
});

test('P2 - 8. Analytics page provides compact 2-row control header', () => {
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  const analyticsWxss = read('miniprogram/pages/analytics/analytics.wxss');

  assert.match(analyticsWxml, /class="control-top-row"/);
  assert.match(analyticsWxss, /\.control-top-row\s*\{[^}]*display:\s*flex/);
  assert.match(analyticsWxml, /class="nav-arrow-svg"\s+src="\/icons\/ui\/ChevronLeft\.svg"/);
  assert.match(analyticsWxml, /class="nav-arrow-svg"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
});

test('P2 - 9. Account page groups net worth and charts into asset-overview-section', () => {
  const accountWxml = read('miniprogram/pages/account/account.wxml');
  const accountWxss = read('miniprogram/pages/account/account.wxss');

  assert.match(accountWxml, /class="asset-overview-section"/);
  assert.match(accountWxss, /\.asset-overview-section\s*\{/);
});

test('P2 - 10. Personalize settings menu uses Lucide SVG icons instead of Unicode glyphs', () => {
  const personalizeWxml = read('miniprogram/pages/settings/personalize.wxml');
  assert.doesNotMatch(personalizeWxml, />◉<\/text>|>▧<\/text>|>▱<\/text>|>✧<\/text>|>◐<\/text>/);
  assert.match(personalizeWxml, /src="\/icons\/ui\/Palette\.svg"/);
  assert.match(personalizeWxml, /src="\/icons\/ui\/Layers\.svg"/);
  assert.match(personalizeWxml, /src="\/icons\/ui\/Sparkles\.svg"/);
  assert.match(personalizeWxml, /src="\/icons\/ui\/Zap\.svg"/);
  assert.match(personalizeWxml, /src="\/icons\/ui\/SlidersHorizontal\.svg"/);
});

test('P2 - 11. Home records footer provides swipe-to-delete discovery hint', () => {
  const indexWxml = read('miniprogram/pages/index/index.wxml');
  assert.match(indexWxml, /class="swipe-hint-text">左滑账单可快捷删除/);
});

test('P2 - 12. Account edit button ensures minimum 88rpx x 88rpx touch target', () => {
  const accountWxss = read('miniprogram/pages/account/account.wxss');
  assert.match(accountWxss, /\.item-edit-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(accountWxss, /\.item-edit-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(accountWxss, /\.item-edit-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(accountWxss, /\.item-edit-btn\s*\{[^}]*min-height:\s*88rpx/);
});
