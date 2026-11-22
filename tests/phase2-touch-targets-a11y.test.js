const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(repoRoot, file), 'utf8');

test('Phase 2 - 1. about.wxss: .brand-title-wrap touch target is at least 88rpx with role/aria-label for developer story', () => {
  const wxss = read('miniprogram/pkg-settings/settings/about.wxss');
  const wxml = read('miniprogram/pkg-settings/settings/about.wxml');

  assert.match(wxss, /\.brand-title-wrap\s*\{[^}]*min-height:\s*88rpx/);
  assert.match(wxml, /class="brand-title-wrap"[^>]*role="button"[^>]*aria-label="查看蜜记故事"/);
});

test('Phase 2 - 2. annual_report: .modal-close-btn & .year-nav-btn touch targets are 88rpx with a11y', () => {
  const wxss = read('miniprogram/pkg-report/report/annual_report.wxss');
  const wxml = read('miniprogram/pkg-report/report/annual_report.wxml');

  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxss, /\.year-nav-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.year-nav-btn\s*\{[^}]*height:\s*88rpx/);

  assert.match(wxml, /class="modal-close-btn"[^>]*role="button"[^>]*aria-label="关闭海报弹窗"/);
  assert.match(wxml, /class="year-nav-btn"[^>]*role="button"[^>]*aria-label="上一年度"/);
  assert.match(wxml, /class="year-nav-btn"[^>]*role="button"[^>]*aria-label="下一年度"/);
});

test('Phase 2 - 3. share_card: .modal-close-btn touch target is 88rpx with a11y', () => {
  const wxss = read('miniprogram/pkg-report/report/share_card.wxss');
  const wxml = read('miniprogram/pkg-report/report/share_card.wxml');

  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.modal-close-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="modal-close-btn"[^>]*role="button"[^>]*aria-label="关闭海报弹窗"/);
});

test('Phase 2 - 4. members & invite: .btn-more-trigger, .picker-close-circle, and .pass-copy-icon-btn guarantee 88rpx hit area', () => {
  const wxss = read('miniprogram/pkg-ledger/members/members.wxss');
  const wxml = read('miniprogram/pkg-ledger/members/members.wxml');

  // .btn-more-trigger
  assert.match(wxss, /\.btn-more-trigger\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.btn-more-trigger\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.member-action-col\s*\{[^}]*min-width:\s*88rpx/);

  // .picker-close-circle
  assert.match(wxss, /\.picker-close-circle\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.picker-close-circle\s*\{[^}]*height:\s*88rpx/);

  // .invite-action-btn (撤销 / 分享)
  assert.match(wxss, /\.invite-action-btn\s*\{[^}]*height:\s*var\(--bee-touch-target,\s*88rpx\)/);
  assert.match(wxss, /\.invite-action-btn\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\)/);

  // a11y
  assert.match(wxml, /class="btn-more-trigger"[^>]*role="button"[^>]*aria-label="更多成员操作"/);
  assert.match(wxml, /class="invite-copy-area"[\s\S]*?role="button"[\s\S]*?aria-label="[^"]*长按复制邀请码"/);
  assert.match(wxml, /class="invite-action-btn invite-btn-revoke"[\s\S]*?role="button"[\s\S]*?aria-label="撤销邀请/);
  assert.match(wxml, /class="invite-action-btn invite-btn-share"[\s\S]*?open-type="share"[\s\S]*?role="button"[\s\S]*?aria-label="分享邀请/);
  assert.match(wxml, /class="picker-close-circle"[^>]*role="button"[^>]*aria-label="关闭账本选择"/);

  // share/invite copy icon button
  const inviteWxss = read('miniprogram/pages/share/invite.wxss');
  const inviteWxml = read('miniprogram/pages/share/invite.wxml');
  assert.match(inviteWxss, /\.pass-copy-icon-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(inviteWxss, /\.pass-copy-icon-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(inviteWxml, /class="pass-copy-icon-btn"[^>]*role="button"[^>]*aria-label="/);
});

test('Phase 2 - 5. calendar: .month-nav-arrow & .today-btn touch targets are min 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-record/calendar/calendar.wxss');
  const wxml = read('miniprogram/pkg-record/calendar/calendar.wxml');

  assert.match(wxss, /\.month-nav-arrow\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.month-nav-arrow\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.month-nav-arrow\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.month-nav-arrow\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxss, /\.today-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="month-nav-arrow"[^>]*role="button"[^>]*aria-label="上一月份"/);
  assert.match(wxml, /class="month-nav-arrow"[^>]*role="button"[^>]*aria-label="下一月份"/);
  assert.match(wxml, /class="today-btn[^"]*"[^>]*role="button"[^>]*aria-label="回到今天"/);
});

test('Phase 2 - 6. category: .modal-close touch target is 88rpx x 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-settings/category/category.wxss');
  const wxml = read('miniprogram/pkg-settings/category/category.wxml');

  assert.match(wxss, /\.modal-close\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="modal-close"[^>]*role="button"[^>]*aria-label="关闭分类弹窗"/);
});

test('Phase 2 - 7. ledgers: .sheet-close-btn touch target is 88rpx x 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-ledger/ledgers/ledgers.wxss');
  const wxml = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');

  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="sheet-close-btn"[^>]*role="button"[^>]*aria-label="关闭新建账本弹窗"/);
  assert.match(wxml, /class="sheet-close-btn"[^>]*role="button"[^>]*aria-label="关闭编辑账本弹窗"/);
});

test('Phase 2 - 8. tag-management: .delete-btn & .modal-close touch targets are 88rpx x 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-settings/tag-management/tag-management.wxss');
  const wxml = read('miniprogram/pkg-settings/tag-management/tag-management.wxml');

  assert.match(wxss, /\.delete-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.delete-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.delete-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.delete-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxss, /\.modal-close\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*height:\s*88rpx/);

  assert.match(wxml, /class="delete-btn"[^>]*role="button"[^>]*aria-label="删除标签/);
  assert.match(wxml, /class="modal-close"[^>]*role="button"[^>]*aria-label="关闭标签弹窗"/);
});

test('Phase 2 - 9. search: .filter-sheet-close touch target is 88rpx x 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-record/record/search.wxss');
  const wxml = read('miniprogram/pkg-record/record/search.wxml');

  assert.match(wxss, /\.filter-sheet-close\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.filter-sheet-close\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.filter-sheet-close\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.filter-sheet-close\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="filter-sheet-close"[^>]*role="button"[^>]*aria-label="关闭账户选择"/);
  assert.match(wxml, /class="filter-sheet-close"[^>]*role="button"[^>]*aria-label="关闭日期范围筛选"/);
});

test('Phase 2 - 10. analytics: .perspective-tab and ::after expanded header controls meet 88rpx touch targets with a11y', () => {
  const wxss = read('miniprogram/pages/analytics/analytics.wxss');
  const wxml = read('miniprogram/pages/analytics/analytics.wxml');

  assert.match(wxss, /\.perspective-tab\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.perspective-tab\s*\{[^}]*min-height:\s*88rpx/);
  assert.match(wxss, /\.nav-arrow::after\s*\{[^}]*position:\s*absolute/);
  assert.match(wxss, /\.period-picker-trigger::after\s*\{[^}]*position:\s*absolute/);
  assert.match(wxss, /\.segment-item::after\s*\{[^}]*position:\s*absolute/);

  assert.match(wxml, /class="nav-arrow"[^>]*role="button"[^>]*aria-label="上一周期"/);
  assert.match(wxml, /class="nav-arrow[^"]*"[^>]*role="button"[^>]*aria-label="下一周期"/);
  assert.match(wxml, /data-type="expense"[^>]*role="tab"[^>]*aria-label="支出分析"/);
  assert.match(wxml, /data-type="income"[^>]*role="tab"[^>]*aria-label="收入分析"/);
  assert.match(wxml, /data-type="balance"[^>]*role="tab"[^>]*aria-label="结余分析"/);
});

test('Phase 2 - 11. bee-action-sheet: .sheet-close-btn touch target is 88rpx x 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/components/bee-action-sheet/index.wxss');
  const wxml = read('miniprogram/components/bee-action-sheet/index.wxml');

  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.sheet-close-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="sheet-close-btn"[^>]*role="button"[^>]*aria-label="关闭操作面板"/);
});

test('Phase 2 - 12. account: .add-account-btn touch target ensures min-height 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pages/account/account.wxss');
  const wxml = read('miniprogram/pages/account/account.wxml');

  assert.match(wxss, /\.add-account-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.add-account-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="add-account-btn"[^>]*role="button"[^>]*aria-label="新增账户"/);
});

test('Phase 2 - 13. account/edit: .danger-action-btn guarantees 88rpx height with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-record/account/edit.wxss');
  const wxml = read('miniprogram/pkg-record/account/edit.wxml');

  assert.match(wxss, /\.danger-action-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.danger-action-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="danger-action-btn secondary-danger"[^>]*role="button"[^>]*aria-label="隐藏该账户"/);
  assert.match(wxml, /class="danger-action-btn danger-button"[^>]*role="button"[^>]*aria-label="删除该账户"/);
});

test('Phase 2 - 14. record/editor: .modal-close, .receipt-action-btn & .note-clear-box guarantee touch hit area with role/aria-label', () => {
  const wxss = read('miniprogram/pages/record/editor.wxss');
  const wxml = read('miniprogram/pages/record/editor.wxml');

  assert.match(wxss, /\.modal-close\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxss, /\.receipt-action-btn\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.receipt-action-btn\s*\{[^}]*min-height:\s*68rpx/);

  assert.match(wxss, /\.note-clear-box\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.note-clear-box\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.note-clear-box\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.note-clear-box\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="modal-close"[^>]*role="button"[^>]*aria-label="关闭标签选择"/);
  assert.match(wxml, /class="modal-close"[^>]*role="button"[^>]*aria-label="关闭账户选择"/);
  assert.match(wxml, /class="receipt-action-btn receipt-action-replace"[\s\S]*?role="button"[\s\S]*?aria-label="更换凭证"/);
  assert.match(wxml, /class="receipt-action-btn receipt-action-delete"[\s\S]*?role="button"[\s\S]*?aria-label="删除凭证"/);
  assert.match(wxml, /class="note-clear-box"[^>]*role="button"[^>]*aria-label="清空备注"/);
});

test('Phase 2 - 15. account/detail: .account-settings-btn & .hero-action-btn guarantee min 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-record/account/detail.wxss');
  const wxml = read('miniprogram/pkg-record/account/detail.wxml');

  assert.match(wxss, /\.account-settings-btn\s*\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.account-settings-btn\s*\{[^}]*height:\s*88rpx/);
  assert.match(wxss, /\.hero-action-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="account-settings-btn"[^>]*role="button"[^>]*aria-label="账户设置"/);
  assert.match(wxml, /class="hero-action-btn hero-action-transfer"[^>]*role="button"/);
  assert.match(wxml, /class="hero-action-btn hero-action-record"[^>]*role="button"[^>]*aria-label="记一笔"/);
});

test('Phase 2 - 16. first-ledger: .back guarantees 88rpx x 88rpx hit area', () => {
  const wxss = read('miniprogram/components/first-ledger/index.wxss');
  const wxml = read('miniprogram/components/first-ledger/index.wxml');

  assert.match(wxss, /\.back\{[^}]*width:\s*88rpx/);
  assert.match(wxss, /\.back\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.back\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="back"[^>]*role="button"[^>]*aria-label="返回"/);
});

test('Phase 2 - 17. budget: .modal-close and .add-category-budget-btn guarantee 88rpx hit area with aria-label', () => {
  const wxss = read('miniprogram/pkg-ledger/budget/budget.wxss');
  const wxml = read('miniprogram/pkg-ledger/budget/budget.wxml');

  assert.match(wxss, /\.modal-close\s*\{[^}]*min-width:\s*88rpx/);
  assert.match(wxss, /\.modal-close\s*\{[^}]*min-height:\s*88rpx/);
  assert.match(wxss, /\.add-category-budget-btn\s*\{[^}]*min-height:\s*88rpx/);

  assert.match(wxml, /class="modal-close"[^>]*role="button"[^>]*aria-label="关闭预算弹窗"/);
  assert.match(wxml, /class="add-category-budget-btn"[^>]*role="button"[^>]*aria-label="添加分类预算"/);
});

test('Phase 2 - 18. record/detail: .action-btn-danger & .action-btn-primary guarantee 88rpx with role/aria-label', () => {
  const wxss = read('miniprogram/pkg-record/record/detail.wxss');
  const wxml = read('miniprogram/pkg-record/record/detail.wxml');

  // 统一按钮令牌，fallback 仍锁定 88rpx 最小触控高度
  assert.match(wxss, /\.action-btn-danger\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);
  assert.match(wxss, /\.action-btn-primary\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);

  assert.match(wxml, /class="action-btn-danger"[^>]*role="button"[^>]*aria-label="删除账单"/);
  assert.match(wxml, /class="action-btn-primary"[^>]*role="button"[^>]*aria-label="编辑修改"/);
});

test('Phase 2 - 19. annual_report & share_card: .year-display-pill & .month-pill guarantee min 88rpx height', () => {
  const annualWxss = read('miniprogram/pkg-report/report/annual_report.wxss');
  const shareWxss = read('miniprogram/pkg-report/report/share_card.wxss');

  assert.match(annualWxss, /\.year-display-pill\s*\{[^}]*min-height:\s*88rpx/);
  assert.match(shareWxss, /\.month-pill\s*\{[^}]*min-height:\s*88rpx/);
});
