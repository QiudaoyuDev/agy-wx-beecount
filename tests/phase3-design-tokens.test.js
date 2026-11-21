const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Phase 3 - 1. Card border radii standardized (legacy pages 44rpx, five optimized screens 32rpx)', () => {
  const profileEditWxss = read('miniprogram/pkg-settings/profile-edit/profile-edit.wxss');
  const accountEditWxss = read('miniprogram/pkg-record/account/edit.wxss');
  const exportWxss = read('miniprogram/pkg-settings/data/export.wxss');
  const shareCardWxss = read('miniprogram/pkg-report/report/share_card.wxss');

  // profile-edit
  assert.match(profileEditWxss, /\.edit-card\s*\{[^}]*border-radius:\s*var\(--bee-radius-card,\s*44rpx\)/);
  assert.doesNotMatch(profileEditWxss, /\.edit-card\s*\{[^}]*border-radius:\s*24rpx/);

  // account/edit：五屏优化后使用统一的紧凑卡片圆角令牌
  assert.match(accountEditWxss, /\.form-card\s*\{[^}]*border-radius:\s*var\(--bee-card-radius-compact,\s*32rpx\)/);
  assert.match(accountEditWxss, /\.danger-zone-card\s*\{[^}]*border-radius:\s*var\(--bee-card-radius-compact,\s*32rpx\)/);
  assert.doesNotMatch(accountEditWxss, /\.form-card\s*\{[^}]*border-radius:\s*32rpx/);

  // data/export
  assert.match(exportWxss, /\.header-card\s*\{[^}]*border-radius:\s*var\(--bee-radius-card,\s*44rpx\)/);
  assert.match(exportWxss, /\.config-card\s*\{[^}]*border-radius:\s*var\(--bee-radius-card,\s*44rpx\)/);
  assert.match(exportWxss, /\.result-card\s*\{[^}]*border-radius:\s*var\(--bee-radius-card,\s*44rpx\)/);

  // share_card dialog
  assert.match(shareCardWxss, /\.poster-modal-dialog\s*\{[^}]*border-radius:\s*var\(--bee-radius-card,\s*44rpx\)/);
});

test('Phase 3 - 2. Page insets standardized to var(--bee-page-inset, 34rpx)', () => {
  const profileEditWxss = read('miniprogram/pkg-settings/profile-edit/profile-edit.wxss');
  const accountEditWxss = read('miniprogram/pkg-record/account/edit.wxss');
  const exportWxss = read('miniprogram/pkg-settings/data/export.wxss');
  const shareCardWxss = read('miniprogram/pkg-report/report/share_card.wxss');

  assert.match(profileEditWxss, /\.profile-edit-page\s*\{[^}]*padding:\s*var\(--bee-page-inset,\s*34rpx\)/);
  assert.match(accountEditWxss, /\.account-edit-page\s*\{[^}]*padding:\s*28rpx\s+var\(--bee-page-inset,\s*34rpx\)\s+0/);
  assert.match(exportWxss, /\.export-container\s*\{[^}]*padding:\s*24rpx\s+var\(--bee-page-inset,\s*34rpx\)/);
  assert.match(exportWxss, /\.config-card\s*\{[^}]*padding:\s*var\(--bee-page-inset,\s*34rpx\)/);
  assert.match(exportWxss, /\.result-card\s*\{[^}]*padding:\s*var\(--bee-page-inset,\s*34rpx\)/);
  assert.match(shareCardWxss, /\.top-controls-bar\s*\{[^}]*padding:\s*16rpx\s+var\(--bee-page-inset,\s*34rpx\)/);
  assert.match(shareCardWxss, /\.bottom-action-bar\s*\{[^}]*padding:\s*18rpx\s+var\(--bee-page-inset,\s*34rpx\)/);
});

test('Phase 3 - 3. Button radii standardized (legacy 30rpx, five optimized screens 24rpx)', () => {
  const profileEditWxss = read('miniprogram/pkg-settings/profile-edit/profile-edit.wxss');
  const accountEditWxss = read('miniprogram/pkg-record/account/edit.wxss');
  const exportWxss = read('miniprogram/pkg-settings/data/export.wxss');
  const shareCardWxss = read('miniprogram/pkg-report/report/share_card.wxss');

  // profile-edit save button
  assert.match(profileEditWxss, /\.save-button\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);

  // account/edit save & danger action buttons：统一按钮圆角令牌
  assert.match(accountEditWxss, /\.save-button\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);
  assert.match(accountEditWxss, /\.danger-action-btn\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);

  // export buttons
  assert.match(exportWxss, /\.export-btn\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);
  assert.match(exportWxss, /\.copy-btn\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);
  assert.match(exportWxss, /\.save-file-btn\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);

  // share_card action & modal buttons
  assert.match(shareCardWxss, /\.action-btn-copy[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);
  assert.match(shareCardWxss, /\.modal-btn\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);
  assert.match(shareCardWxss, /\.generate-btn\s*\{[^}]*border-radius:\s*var\(--bee-radius-button,\s*30rpx\)/);
});

test('Phase 3 - 4. Appearance root & theme penetration for profile-edit, account/edit, and share_card', () => {
  const profileEditWxml = read('miniprogram/pkg-settings/profile-edit/profile-edit.wxml');
  const profileEditWxss = read('miniprogram/pkg-settings/profile-edit/profile-edit.wxss');
  const accountEditWxml = read('miniprogram/pkg-record/account/edit.wxml');
  const accountEditWxss = read('miniprogram/pkg-record/account/edit.wxss');
  const shareCardWxss = read('miniprogram/pkg-report/report/share_card.wxss');
  const appWxss = read('miniprogram/app.wxss');

  // app.wxss establishes unified --bee-border token
  assert.match(appWxss, /--bee-border:\s*var\(--bee-divider\);/);

  // profile-edit wxml appearance-root, appearance.style, and appearance-skinned dynamic class
  assert.match(profileEditWxml, /class="[^"]*profile-edit-page\s+appearance-root\s+\{\{appearance\.skinId\s*&&\s*appearance\.skinId\s*!==\s*'none'\s*\?\s*'appearance-skinned'\s*:\s*''\}\}[^"]*"/);
  assert.match(profileEditWxml, /style="\{\{appearance\.style\}\}"/);

  // profile-edit wxss appearance-skinned
  assert.match(profileEditWxss, /\.appearance-skinned\s+\.edit-card\s*\{/);

  // account/edit wxml appearance-root, appearance.style, and appearance-skinned dynamic class
  assert.match(accountEditWxml, /class="[^"]*account-edit-page\s+appearance-root\s+\{\{appearance\.skinId\s*&&\s*appearance\.skinId\s*!==\s*'none'\s*\?\s*'appearance-skinned'\s*:\s*''\}\}[^"]*"/);
  assert.match(accountEditWxml, /style="\{\{appearance\.style\}\}"/);

  // account/edit wxss appearance-skinned
  assert.match(accountEditWxss, /\.appearance-skinned\s+\.form-card/);

  // share_card wxss appearance-skinned support
  assert.match(shareCardWxss, /\.appearance-skinned\s+\.top-controls-bar/);
  assert.match(shareCardWxss, /\.appearance-skinned\s+\.bottom-action-bar/);
  assert.match(shareCardWxss, /\.appearance-skinned\s+\.poster-modal-dialog/);
  assert.match(shareCardWxss, /\.appearance-skinned\s+\.modal-footer/);

  // share_card wxss theme tokens replacing hardcoded values
  assert.match(shareCardWxss, /\.top-controls-bar\s*\{[^}]*background:\s*var\(--bee-surface,\s*#FFFFFF\)/);
  assert.match(shareCardWxss, /\.top-controls-bar\s*\{[^}]*border-bottom:\s*1rpx solid var\(--bee-border,\s*#EAEAEA\)/);
  assert.match(shareCardWxss, /\.month-pill\s*\{[^}]*background:\s*var\(--bee-soft,\s*#F7F7F2\)/);
  assert.match(shareCardWxss, /\.month-pill\s*\{[^}]*border:\s*1rpx solid var\(--bee-border,\s*#E8E7DD\)/);
  assert.match(shareCardWxss, /\.bottom-action-bar\s*\{[^}]*background:\s*var\(--bee-surface,\s*#FFFFFF\)/);
  assert.match(shareCardWxss, /\.bottom-action-bar\s*\{[^}]*border-top:\s*1rpx solid var\(--bee-border,\s*#EAEAEA\)/);
  assert.match(shareCardWxss, /\.action-btn-copy\s*\{[^}]*background:\s*var\(--bee-soft,\s*#F7F7F2\)/);
  assert.match(shareCardWxss, /\.action-btn-share\s*\{[^}]*background:\s*var\(--bee-soft,\s*#F7F7F2\)/);
  assert.match(shareCardWxss, /\.save-btn\s*\{[^}]*background:\s*var\(--bee-soft,\s*#F7F7F2\)/);
  assert.match(shareCardWxss, /\.modal-title\s*\{[^}]*color:\s*var\(--bee-text-primary,\s*#292D31\)/);
  assert.match(shareCardWxss, /\.modal-close-btn\s*\{[^}]*background:\s*var\(--bee-soft,\s*#F7F7F2\)/);
  assert.match(shareCardWxss, /\.modal-preview-body\s*\{[^}]*background:\s*var\(--bee-soft/);
});

test('Phase 3 - 5. Export icon CSS filter cleanup and clean SVG styling', () => {
  const exportWxss = read('miniprogram/pkg-settings/data/export.wxss');
  const svg = read('miniprogram/icons/ui/FileSpreadsheet.svg');

  // Verify complex CSS filter was removed from .header-svg-icon
  assert.doesNotMatch(exportWxss, /\.header-svg-icon\s*\{[^}]*filter:/);
  assert.doesNotMatch(exportWxss, /invert\(58%\)/);

  // Verify FileSpreadsheet.svg has clean stroke styling and proper newline
  assert.match(svg, /stroke="#D97706"/);
  assert.ok(svg.endsWith('\n'), 'SVG file must end with trailing newline');
});
