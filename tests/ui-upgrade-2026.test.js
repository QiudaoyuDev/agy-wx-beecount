const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('share cover images exist and legacy baseline is preserved', () => {
  assert.equal(exists('miniprogram/images/share-cover-app.png'), true);
  assert.equal(exists('miniprogram/images/share-cover-invite.png'), true);
  assert.equal(exists('miniprogram/images/launcher_legacy.png'), true);
});

test('module 1: index page moves search into custom nav bar and removes duplicate entry', () => {
  const indexJson = JSON.parse(read('miniprogram/pages/index/index.json'));
  assert.equal(indexJson.navigationStyle, 'custom');

  const indexWxml = read('miniprogram/pages/index/index.wxml');
  assert.match(indexWxml, /class="custom-nav-bar[\s"]/);
  assert.match(indexWxml, /class="nav-search-btn[\s"]/);
  assert.doesNotMatch(indexWxml, /class="search-link"/);

  const indexJs = read('miniprogram/pages/index/index.js');
  assert.match(indexJs, /capsuleTop/);
  assert.match(indexJs, /capsuleHeight/);
  assert.match(indexJs, /onShareAppMessage\s*\(/);
  assert.match(indexJs, /\/images\/share-cover-app\.png/);
});

test('module 2: analytics hides ledger name and total expense/income title above amount', () => {
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  assert.doesNotMatch(analyticsWxml, /currentLedger\s*&&\s*currentLedger\.name/);
  assert.doesNotMatch(analyticsWxml, /summary-card-title/);
  assert.doesNotMatch(analyticsWxml, /总支出|总收入/);

  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  assert.match(analyticsJs, /onShareAppMessage\s*\(/);
  assert.match(analyticsJs, /\/images\/share-cover-app\.png/);
});

test('module 3: account page upgrades segmented pills and collapsible search toolbar', () => {
  const accountWxml = read('miniprogram/pages/account/account.wxml');
  assert.match(accountWxml, /class="accounts-header-row"/);
  assert.match(accountWxml, /account-search-trigger/);
  assert.match(accountWxml, /account-search-box/);
  assert.match(accountWxml, /add-account-pill/);

  const accountJs = read('miniprogram/pages/account/account.js');
  assert.match(accountJs, /accountSearchOpen/);
  assert.match(accountJs, /visibleAccountCount/);
  assert.match(accountJs, /onToggleAccountSearch/);
  assert.match(accountJs, /onShareAppMessage\s*\(/);
});

test('module 4: mine, ledgers, budget, category, migration, tags, and members unify UI & sheets', () => {
  const mineJs = read('miniprogram/pages/mine/mine.js');
  assert.match(mineJs, /onShareAppMessage\s*\(/);
  assert.match(mineJs, /\/images\/share-cover-app\.png/);

  const ledgersWxml = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');
  assert.match(ledgersWxml, /\/icons\/ui\/Ellipsis\.svg/);
  assert.doesNotMatch(ledgersWxml, /current-indicator/);
  assert.match(ledgersWxml, /showCancel="\{\{true\}\}"/);

  const budgetWxml = read('miniprogram/pkg-ledger/budget/budget.wxml');
  assert.match(budgetWxml, /more-circle-btn/);
  assert.match(budgetWxml, /<bee-sheet[\s\S]*showBudgetActionSheet/);
  const budgetJs = read('miniprogram/pkg-ledger/budget/budget.js');
  assert.match(budgetJs, /onOpenTotalBudgetActions/);
  assert.match(budgetJs, /onOpenCategoryBudgetActions/);

  const dataMgmtWxml = read('miniprogram/pkg-settings/data-management/data-management.wxml');
  assert.match(dataMgmtWxml, /分类管理/);
  assert.match(dataMgmtWxml, /分类迁移/);
  assert.match(dataMgmtWxml, /标签管理/);

  const catWxml = read('miniprogram/pkg-settings/category/category.wxml');
  assert.match(catWxml, /onJumpToMigration/);
  const catJs = read('miniprogram/pkg-settings/category/category.js');
  assert.match(catJs, /onJumpToMigration\s*\(/);

  const migWxml = read('miniprogram/pkg-settings/category-migration/category-migration.wxml');
  assert.match(migWxml, /onSwapCategories/);
  assert.match(migWxml, /migration-impact-box/);
  const migJs = read('miniprogram/pkg-settings/category-migration/category-migration.js');
  assert.match(migJs, /onSwapCategories\s*\(/);

  const tagWxml = read('miniprogram/pkg-settings/tag-management/tag-management.wxml');
  assert.match(tagWxml, /batch-more-btn/);
  assert.match(tagWxml, /<bee-sheet/);
  const tagJs = read('miniprogram/pkg-settings/tag-management/tag-management.js');
  assert.match(tagJs, /openBatchActionSheet\s*\(/);
  assert.match(tagJs, /openTagActionSheet\s*\(/);

  const membersWxml = read('miniprogram/pkg-ledger/members/members.wxml');
  assert.match(membersWxml, /hero-avatar-stack/);
  assert.match(membersWxml, /invite-btn-copy/);
  assert.match(membersWxml, /invite-more-btn/);
  assert.match(membersWxml, /<bee-sheet/);
  assert.doesNotMatch(membersWxml, /class="sheet-mask/);
  const membersJs = read('miniprogram/pkg-ledger/members/members.js');
  assert.match(membersJs, /memberAvatarChips/);
  assert.match(membersJs, /onSelectMemberAction/);
  assert.match(membersJs, /onOpenInviteActions/);
  assert.match(membersJs, /\/images\/share-cover-invite\.png/);
});

test('module 5: share invite flow avoids premature bounce and auto-previews initialCode', () => {
  const appJs = read('miniprogram/app.js');
  assert.match(appJs, /pages\/share\/invite/);
  assert.match(appJs, /restoring[\s\S]*authorizing/);

  const inviteJs = read('miniprogram/pages/share/invite.js');
  assert.match(inviteJs, /app\._loginPromise/);
  assert.match(inviteJs, /\/images\/share-cover-invite\.png/);

  const firstLedgerJs = read('miniprogram/components/first-ledger/index.js');
  assert.match(firstLedgerJs, /attached\s*\(/);
  assert.match(firstLedgerJs, /previewInvite\s*\(/);
});
