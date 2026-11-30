const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function walk(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

test('Phase 2 & 3 守卫：全仓 WXSS 无未定义 --bee-* 变量引用', () => {
  const forbiddenTokens = [
    '--bee-card-bg',
    '--bee-bg-muted',
    '--bee-page-bg',
    '--bee-card-divider',
    '--bee-border-subtle',
    '--bee-primary-text',
    '--bee-mask',
    '--bee-text-tertiary',
  ];
  const wxssFiles = walk(path.join(root, 'miniprogram'), '.wxss');
  for (const file of wxssFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file);
    for (const token of forbiddenTokens) {
      assert.equal(content.includes(token), false, `${rel} 仍引用未定义变量 ${token}`);
    }
  }
});

test('Phase 2 & 3 守卫：invite/ledgers/members 已收口导航栏至 app.js，无 #24292E 硬编码与私有 applyTheme', () => {
  const targets = [
    'miniprogram/pages/share/invite.js',
    'miniprogram/pkg-ledger/ledgers/ledgers.js',
    'miniprogram/pkg-ledger/members/members.js',
  ];
  for (const rel of targets) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(src, /#24292E/i, `${rel} 仍硬编码 #24292E`);
    assert.doesNotMatch(src, /\bapplyTheme\s*\(/, `${rel} 仍保留私有 applyTheme`);
  }
});

test('Phase 2 & 3 守卫：8 处典型 P0 场景已完成令牌化/深色适配', () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  assert.match(read('miniprogram/pages/account/account.wxss'), /\.filter-segment\.selected\s*\{[^}]*var\(--bee-chip-active-bg/);
  assert.match(read('miniprogram/pkg-ledger/budget/budget.wxss'), /\.budget-card\s*\{[^}]*var\(--bee-surface/);
  assert.match(read('miniprogram/pkg-record/record/search.wxss'), /\.type-chip-active\s*\{[^}]*var\(--bee-chip-active-bg/);
  assert.doesNotMatch(read('miniprogram/pkg-record/account/detail.wxss'), /background:\s*#F3F4F6;/);
  assert.match(read('miniprogram/pkg-record/account/edit.wxss'), /\.scope-mini-opt\.active\s*\{[^}]*var\(--bee-chip-active-bg/);
  assert.doesNotMatch(read('miniprogram/pkg-report/report/annual_report.wxss'), /color:\s*#292D31;/);
  assert.doesNotMatch(read('miniprogram/pkg-settings/settings/personalize.wxss'), /color:\s*#343434;/);
  assert.match(read('miniprogram/pkg-settings/settings/personalize.wxml'), /rgba\(\{\{dark \? '24,28,35' : '255,255,255'\}\}/);
});

test('Phase 2 守卫：analytics.js Canvas 与环形图缺口已响应 darkMode', () => {
  const analyticsJs = fs.readFileSync(path.join(root, 'miniprogram/pages/analytics/analytics.js'), 'utf8');
  assert.match(analyticsJs, /this\.data\.darkMode\s*\?\s*"#222732"\s*:\s*"#F3F4F5"/);
  assert.match(analyticsJs, /this\.data\.darkMode\s*\?\s*"#181C23"\s*:\s*"#FFFFFF"/);
  assert.match(analyticsJs, /_unsubscribeChartAppearance/);
});

test('Phase 3.5 真机回归守卫：首页顶弧、搜索选中胶囊与 7 处真实 SVG 图标类名反色', () => {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  assert.match(read('miniprogram/pages/index/index.wxss'), /\.theme-dark\s+\.summary-card-wrapper::before/);
  assert.match(read('miniprogram/pkg-record/record/search.wxss'), /\.theme-dark\s+\.time-pill-chip\.pill-chip-selected/);
  assert.match(read('miniprogram/components/bee-action-sheet/index.wxss'), /\.bee-sheet-mask\.theme-dark\s+\.sheet-item-icon/);
  assert.match(read('miniprogram/pkg-record/record/detail.wxss'), /\.theme-dark\s+\.row-svg-icon/);
  assert.match(read('miniprogram/pkg-record/record/detail.wxss'), /\.theme-dark\s+\.action-btn-delete\s+\.action-btn-svg/);
  assert.match(read('miniprogram/pages/account/account.wxss'), /\.theme-dark\s+\.add-icon-svg/);
  assert.match(read('miniprogram/pkg-record/account/detail.wxss'), /\.theme-dark\s+\.account-settings-btn image/);
  assert.match(read('miniprogram/pkg-record/account/detail.wxss'), /\.theme-dark\s+\.quick-plus-svg/);
  assert.match(read('miniprogram/pkg-record/account/edit.wxss'), /\.theme-dark\s+\.help-icon-svg/);
  assert.match(read('miniprogram/pkg-record/account/edit.wxss'), /\.theme-dark\s+\.secondary-danger\s+\.action-btn-icon/);
  assert.match(read('miniprogram/pkg-report/report/share_card.wxss'), /\.theme-dark\s+\.month-pill-arrow-svg/);
  assert.match(read('miniprogram/pkg-report/report/share_card.wxss'), /\.theme-dark\s+\.save-btn\s+\.btn-icon-svg/);
  assert.match(read('miniprogram/pkg-report/report/annual_report.wxss'), /\.theme-dark\s+\.save-btn\s+\.btn-icon-svg/);
});

test('收尾修复守卫：ledger.handler.js 不在事务内并发写 41 个分类，且 share_card.wxss 卡片已令牌化', () => {
  const ledgerSrc = fs.readFileSync(path.join(root, 'cloudfunctions/yueji/handlers/ledger.handler.js'), 'utf8');
  assert.doesNotMatch(ledgerSrc, /createDefaultCategories\([^)]*transaction\)/);

  const shareCardWxss = fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/share_card.wxss'), 'utf8');
  assert.doesNotMatch(shareCardWxss, /background:\s*#FFFEFA;/);
  assert.doesNotMatch(shareCardWxss, /color:\s*#292D31;/);
});
