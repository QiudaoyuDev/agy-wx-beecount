const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('P1-1: 层级阶梯与 custom-tab-bar z-index 统一收口', () => {
  const tabWxss = read('miniprogram/custom-tab-bar/index.wxss');
  assert.match(tabWxss, /z-index:\s*var\(--bee-z-tabbar,\s*500\);/);
  assert.doesNotMatch(tabWxss, /z-index:\s*9999;/);

  const spec = read('spec/ui-design-spec.md');
  assert.match(spec, /--bee-z-tabbar:\s*500/);
  assert.match(spec, /--bee-z-sheet:\s*1200/);
  assert.match(spec, /--bee-z-action-overlay:\s*9000/);

  const indexJs = read('miniprogram/pages/index/index.js');
  assert.match(indexJs, /closeDeleteModal\(\)[\s\S]*setLedgerSheetTabBarHidden\(false\)/);
  const accountJs = read('miniprogram/pages/account/account.js');
  assert.match(accountJs, /this\.data\.showAssetScopeHelp/);
  assert.doesNotMatch(accountJs, /onCloseModal\(/);
});

test('P1-2: L1 局部加载、bee-error 兜底、mine 骨架防闪与死组件清理', () => {
  const loadingWxml = read('miniprogram/components/bee-loading/index.wxml');
  assert.match(loadingWxml, /bee-loading__inline-text/);

  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  assert.match(analyticsJs, /periodSwitching:\s*true/);
  assert.match(analyticsJs, /renderAnalysisData\([\s\S]*?periodSwitching:\s*false/);
  assert.match(analyticsJs, /clearPeriodSwitchLoading\(\)/);

  const budgetJs = read('miniprogram/pkg-ledger/budget/budget.js');
  const budgetWxml = read('miniprogram/pkg-ledger/budget/budget.wxml');
  assert.match(budgetJs, /periodSwitching:\s*true/);
  assert.match(budgetJs, /cached\.hit && cached\.data[\s\S]*?periodSwitching:\s*false/);
  assert.match(budgetWxml, /<bee-error[\s\S]*loadError/);

  const mineJs = read('miniprogram/pages/mine/mine.js');
  const mineWxml = read('miniprogram/pages/mine/mine.wxml');
  assert.match(mineJs, /cachedAvatarUrl/);
  assert.doesNotMatch(mineJs, /user:\s*\{\s*\.\.\.currentUser,\s*avatarUrl:\s*cachedAvatar\s*\}/);
  assert.match(mineWxml, /<bee-error[\s\S]*loadError/);

  assert.equal(fs.existsSync(path.join(root, 'miniprogram/components/dashboard-skeleton')), false);

  const membersWxml = read('miniprogram/pkg-ledger/members/members.wxml');
  assert.match(membersWxml, /<bee-loading variant="overlay"/);
});

test('P1-3 & P1-4: 安全区、胶囊兜底、滚动账户抽屉、键盘抬升、热区与权限门禁', () => {
  const appJs = read('miniprogram/app.js');
  assert.match(appJs, /Math\.max\(0,\s*screenHeight - safeArea\.bottom\)/);
  assert.match(appJs, /wx\.onThemeChange\(\(res\)\s*=>/);
  assert.match(appJs, /notifyThemeChange\(res && res\.theme\)/);

  const editorWxml = read('miniprogram/pages/record/editor.wxml');
  assert.match(editorWxml, /<scroll-view scroll-y class="modal-account-list">/);

  const accountWxml = read('miniprogram/pages/account/account.wxml');
  assert.match(accountWxml, /<view class="trend-col-mini" bindtap="onTrendPointTap"/);
  assert.doesNotMatch(accountWxml, /safe-bottom-holder/);

  const inviteWxml = read('miniprogram/pages/share/invite.wxml');
  assert.match(inviteWxml, /codeFocused && !isPreviewing/);
  assert.doesNotMatch(inviteWxml, /inline-joined-action/);

  const membersWxml = read('miniprogram/pkg-ledger/members/members.wxml');
  assert.match(membersWxml, /'访客'/);
});
