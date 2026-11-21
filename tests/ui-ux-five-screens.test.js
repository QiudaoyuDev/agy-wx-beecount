// 五屏 UI/UX 优化落地回归：覆盖 P0 功能修复与 P1 契约统一。
// 运行：node --test tests/ui-ux-five-screens.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

/** 用 Module._load 注入 callCloud，加载页面定义后恢复全局与缓存。 */
function loadPageWithCloud(relative, cloudImpl, globals = {}) {
  const file = require.resolve(path.join(root, relative));
  const previous = { Page: global.Page, getApp: global.getApp, wx: global.wx, Component: global.Component };
  let definition;
  global.Page = (value) => { definition = value; };
  global.getApp = () => globals.app || { globalData: {}, whenLoginReady() {} };
  global.wx = globals.wx || { showToast() {}, switchTab() {}, setNavigationBarTitle() {} };
  const original = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === file && request === '../../utils/cloud') return { callCloud: cloudImpl };
    return original.apply(this, arguments);
  };
  delete require.cache[file];
  try { require(file); } finally { Module._load = original; }
  const instance = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
    t: { after() {} },
  };
  return { instance, restore: () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete global[key]; else global[key] = value;
    }
    delete require.cache[file];
  } };
}

// ---------------------------------------------------------------------------
// 1. 加入账本：join-token 成功后设置当前账本；切换失败时不盲重试、按钮改文案
// ---------------------------------------------------------------------------
test('邀请页：加入成功后调用 ledger/current/set 并切换本地当前账本', async (t) => {
  const routes = [];
  const app = {
    globalData: { safeAreaInsets: {}, currentLedger: { _id: 'L1', name: '账本A' } },
    whenLoginReady() {},
    setCurrentLedger(ledger) { this.globalData.currentLedger = ledger; },
    invalidateDashboardCache(id) { this.invalidated = id; },
  };
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pages/share/invite.js', async (route) => {
    routes.push(route);
    if (route === 'invite/join-token') return { ledgerId: 'L2', ledger: { _id: 'L2', name: '账本B' }, already: false };
    return {};
  }, { app });
  t.after(restore);
  p.data.inputCode = 'ABCD2345';
  p.data.previewData = { ledgerName: '账本B', already: false };
  await p.onConfirmJoin();
  assert.deepEqual(routes, ['invite/join-token', 'ledger/current/set']);
  assert.equal(app.globalData.currentLedger._id, 'L2');
  assert.equal(app.invalidated, 'L2');
  assert.equal(p.data.joinConfirmText, '进入账本');
  assert.match(p.data.joinSuccessContent, /已切换/);
  assert.equal(p.data.isJoining, false);
});

test('邀请页：设置当前账本失败时不盲重试，明确提示手动切换', async (t) => {
  const routes = [];
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pages/share/invite.js', async (route) => {
    routes.push(route);
    if (route === 'invite/join-token') return { ledgerId: 'L2', already: false };
    if (route === 'ledger/current/set') throw new Error('云服务连接失败');
    return {};
  });
  t.after(restore);
  p.data.inputCode = 'ABCD2345';
  p.data.previewData = { ledgerName: '账本B', already: false };
  await p.onConfirmJoin();
  assert.equal(routes.filter((r) => r === 'ledger/current/set').length, 1);
  assert.equal(p.data.joinConfirmText, '返回首页');
  assert.match(p.data.joinSuccessContent, /我的账本/);
});

// ---------------------------------------------------------------------------
// 2. 邀请码重新生成：先作废旧码再生成；老版云函数用 invite/list 反查 inviteId
// ---------------------------------------------------------------------------
test('邀请页：作废旧码并重新生成，撤销失败不会生成第二枚邀请', async (t) => {
  const routes = [];
  let revokeShouldFail = true;
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pages/share/invite.js', async (route) => {
    routes.push(route);
    if (route === 'invite/revoke') {
      if (revokeShouldFail) throw new Error('撤销失败');
      return {};
    }
    const tNew = 'EFGH6789';
    if (route === 'invite/create') return { token: tNew, mode: 'visitor', expiresAt: Date.now(), inviteId: 'inv-2' };
    return {};
  });
  t.after(restore);
  Object.assign(p.data, {
    ledgerId: 'L1', isOwner: true, isShared: false,
    generatedToken: 'ABCD2345', generatedInviteId: 'inv-1',
    formattedCode: 'ABCD 2345', generatedMode: 'visitor',
  });

  p.onResetInvite();
  assert.equal(p.data.showResetConfirm, true);
  await p.onConfirmResetInvite();
  assert.deepEqual(routes, ['invite/revoke']);
  assert.equal(p.data.generatedToken, 'ABCD2345', '撤销失败时旧码仍然有效且不可生成第二枚');
  assert.equal(p.data.resetBusy, false);

  revokeShouldFail = false;
  routes.length = 0;
  p.onResetInvite();
  await p.onConfirmResetInvite();
  assert.deepEqual(routes, ['invite/revoke', 'invite/create']);
  assert.equal(p.data.generatedToken, 'EFGH6789');
  assert.equal(p.data.generatedInviteId, 'inv-2');
  assert.equal(p.data.formattedCode, 'EFGH 6789');
  assert.equal(p.data.showResetConfirm, false);
});

test('邀请页：老版云函数未返回 inviteId 时用 invite/list 反查', async (t) => {
  const routes = [];
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pages/share/invite.js', async (route) => {
    routes.push(route);
    const tOld = 'ABCD2345';
    const tOther = 'ZZZZ9999';
    if (route === 'invite/list') return { invites: [{ id: 'inv-old', token: tOld }, { id: 'other', token: tOther }] };
    return {};
  });
  t.after(restore);
  Object.assign(p.data, { ledgerId: 'L1', generatedToken: 'ABCD2345', generatedInviteId: '' });
  assert.equal(await p.resolveInviteId(), 'inv-old');
  assert.deepEqual(routes, ['invite/list']);
});

test('邀请页：验证失败按错误类型给出差异化内联文案与重试入口', async (t) => {
  const cases = [
    ['邀请码已过期，请重新获取', '邀请码已过期', '重新生成'],
    ['邀请码已被使用，请重新获取', '邀请码已被使用', '重新获取'],
    ['邀请码已撤销，请重新获取', '邀请码已撤销或失效', '重新获取'],
    ['邀请码尝试次数过多，请稍后再试', '尝试次数过多', '稍等'],
  ];
  for (const [message, title, hint] of cases) {
    const { instance: p, restore } = loadPageWithCloud('miniprogram/pages/share/invite.js', async () => {
      const err = new Error(message);
      throw err;
    });
    p.data.inputCode = 'ABCD2345';
    await p.onPreviewInvite();
    assert.equal(p.data.previewErrorTitle, title, message);
    assert.match(p.data.previewErrorHint, new RegExp(hint), message);
    assert.equal(p.data.codeInputError, title);
    restore();
  }
  const wxml = read('miniprogram/pages/share/invite.wxml');
  assert.match(wxml, /bindtap="onRetryPreview"/);
  assert.match(wxml, /code-entry-error/);
});

// ---------------------------------------------------------------------------
// 3. 账单详情：静默刷新失败保留记录、权限字段、真实账本归属、时间两行
// ---------------------------------------------------------------------------
test('账单详情：静默刷新失败保留原记录，首屏失败才进入错误态', async (t) => {
  let fail = false;
  let response;
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-record/record/detail.js', async () => {
    if (fail) throw new Error('云服务连接失败');
    return response;
  }, { wx: { setNavigationBarTitle() {}, showToast() {}, previewImage() {}, switchTab() {} } });
  t.after(restore);
  response = {
    record: { _id: 'r1', categoryName: '餐饮', amount: 12.5, type: 'expense', date: '2026-11-20', time: '12:30:00' },
    ledger: { name: '账本B' },
    canEdit: true,
    canDelete: false,
  };
  await p.fetchRecordDetail('r1');
  assert.equal(p.data.ledgerName, '账本B', '必须使用记录真实所属账本名');
  assert.equal(p.data.record.canEdit, true);
  assert.equal(p.data.record.canDelete, false);
  assert.equal(p.data.record.datePrimary, '2026-11-20 12:30:00');
  assert.doesNotMatch(p.data.record.datePrimary, /\(|\)/, '主行不再拼接括号相对日期');

  fail = true;
  await p.fetchRecordDetail('r1', { silent: true });
  assert.ok(p.data.record, '一次网络抖动不能把账单渲染成已删除');
  assert.equal(p.data.refreshFailed, true);
  assert.equal(p.data.record.id, 'r1');

  await p.fetchRecordDetail('r1');
  assert.equal(p.data.record, null);
  assert.match(p.data.loadError, /云服务连接失败/);
});

test('账单详情：老版云函数缺 canDelete 时用 canEdit 兜底，字段缺失一律按无权限', async (t) => {
  let response;
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-record/record/detail.js', async () => response,
    { wx: { setNavigationBarTitle() {}, showToast() {} } });
  t.after(restore);
  const base = { record: { _id: 'r1', amount: 1, date: '2026-11-20' }, ledger: { name: '账本B' } };
  response = { ...base, canEdit: true };
  await p.fetchRecordDetail('r1');
  assert.equal(p.data.record.canDelete, true);
  response = { ...base };
  await p.fetchRecordDetail('r1');
  assert.equal(p.data.record.canEdit, false);
  assert.equal(p.data.record.canDelete, false);
});

// ---------------------------------------------------------------------------
// 4. 账户编辑：脏表单保护、隐私遮罩、分类切换显式提示
// ---------------------------------------------------------------------------
test('账户编辑：静默重载不覆盖未保存输入，且刷新列表版本', async (t) => {
  const remote = [{ id: 'cash-1', name: '远端改名', typeKey: 'cash', balance: 200, hidden: false }];
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-record/account/edit.js', async () => ({ accounts: remote, revision: 9 }),
    { wx: { getStorageInfoSync: () => ({ keys: [] }), getStorageSync: () => undefined, setStorageSync() {}, setNavigationBarTitle() {}, showToast() {} } });
  t.after(restore);
  Object.assign(p.data, {
    loading: false, mode: 'edit', accountId: 'cash-1',
    account: { id: 'cash-1', name: '现金', balance: 100 },
    allAccounts: [{ id: 'cash-1', name: '现金', balance: 100 }],
    assetRevision: 8, editingAssetRevision: 8,
  });
  p.onNameInput({ detail: { value: '我正在写但未保存' } });
  await p.loadAccountData(true);
  assert.equal(p.data.inputName, '我正在写但未保存');
  assert.equal(p.data.assetRevision, 9);
  assert.equal(p.data.editingAssetRevision, 8, '表单仍基于打开时的版本，冲突由用户确认');
  assert.match(p.data.remoteUpdateHint, /其他设备更新/);

  // 无脏数据时静默重载才会应用远端值
  p._dirty = false;
  await p.loadAccountData(true);
  assert.equal(p.data.inputName, '远端改名');
});

test('账户编辑：切换账户分类明确提示类型变更，而非静默重置', async (t) => {
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-record/account/edit.js', async () => ({}),
    { wx: { getStorageInfoSync: () => ({ keys: [] }), getStorageSync: () => undefined, setNavigationBarTitle() {}, showToast() {} } });
  t.after(restore);
  p.onModalCategoryChange({ currentTarget: { dataset: { category: 'valuation' } } });
  assert.equal(p.data.modalCategory, 'valuation');
  assert.match(p.data.typeChangeNotice, /已切换为估值账户/);
  assert.match(p.data.typeChangeNotice, /余额含义/);
});

// ---------------------------------------------------------------------------
// 5. 账本弹窗：码点字数边界、草稿保护、动态副标题
// ---------------------------------------------------------------------------
test('账本弹窗：名称按码点限制 8、备注 80，emoji 不误判', async (t) => {
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-ledger/ledgers/ledgers.js', async () => ({}));
  t.after(restore);
  p.onNameInput({ detail: { value: '一二三四五六七八九' } });
  assert.equal(Array.from(p.data.newLedgerName).length, 8);
  assert.equal(p.data.nameLength, 8);
  assert.match(p.data.nameError, /自动截断/);
  assert.equal(p.data.createDialogDirty, true);

  p.onNameInput({ detail: { value: '😀'.repeat(9) } });
  assert.equal(Array.from(p.data.newLedgerName).length, 8, 'emoji 按码点计数');

  p.onRemarkInput({ detail: { value: 'x'.repeat(85) } });
  assert.equal(Array.from(p.data.newLedgerRemark).length, 80);
  assert.equal(p.data.remarkLength, 80);
});

test('账本弹窗：点遮罩/取消不直接丢弃草稿，确认后才关闭', async (t) => {
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-ledger/ledgers/ledgers.js', async () => ({}));
  t.after(restore);
  p.data.showCreateDialog = true;
  p.onNameInput({ detail: { value: '未保存账本' } });
  p.closeCreateDialog();
  assert.equal(p.data.showCreateDialog, true, '草稿仍在，弹窗未关闭');
  assert.equal(p.data.showConfirmModal, true);
  assert.equal(p.data.confirmModalAction, 'discard-create');
  await p.onConfirmModal();
  assert.equal(p.data.showCreateDialog, false);
  assert.equal(p.data.createDialogDirty, false);

  // 编辑弹窗同样走确认
  p.openEditDialog({ _id: 'L1', name: '账本A', remark: '' });
  p.onEditNameInput({ detail: { value: '改过的名字' } });
  p.closeEditDialog();
  assert.equal(p.data.showEditDialog, true);
  assert.equal(p.data.confirmModalAction, 'discard-edit');
  await p.onConfirmModal();
  assert.equal(p.data.showEditDialog, false);
});

test('账本操作面板：副标题按实际可选项动态生成', async (t) => {
  const { instance: p, restore } = loadPageWithCloud('miniprogram/pkg-ledger/ledgers/ledgers.js', async () => ({}));
  t.after(restore);
  p.onLedgerActionMenu({ currentTarget: { dataset: { ledger: { _id: 'L1', name: '账本A', role: 'owner', isActive: true } } } });
  assert.doesNotMatch(p.data.actionSheetSubtitle, /切换/);
  p.onLedgerActionMenu({ currentTarget: { dataset: { ledger: { _id: 'L2', name: '账本B', role: 'owner', isActive: false } } } });
  assert.match(p.data.actionSheetSubtitle, /切换/);
});

// ---------------------------------------------------------------------------
// 6. 云函数：invite/create 返回 inviteId 并作废旧码；record/get 返回 canDelete
// ---------------------------------------------------------------------------
test('云函数 invite/create：生成新码时作废旧邀请并返回 inviteId', async () => {
  const handlerFile = require.resolve(path.join(root, 'cloudfunctions/yueji/handlers/ledger.handler.js'));
  const added = [];
  const updates = [];
  const tA = 'AAAA1111';
  const tB = 'BBBB2222';
  const tC = 'CCCC3333';
  const stale = [
    { _id: 'inv-old-1', token: tA, claimedOpenid: '', expiresAt: Date.now() + 1000 },
    { _id: 'inv-old-2', token: tB, claimedOpenid: '', expiresAt: Date.now() + 1000 },
    { _id: 'inv-claimed', token: tC, claimedOpenid: 'someone', expiresAt: Date.now() + 1000 },
  ];
  const transaction = {
    collection(name) {
      return {
        doc(id) {
          return {
            get: async () => ({ data: name === 'ledgers' ? { _id: 'L1', ownerOpenid: 'owner', type: 'shared' } : {} }),
            update: async ({ data }) => updates.push({ id, data }),
          };
        },
        add: async ({ data }) => { added.push(data); return { _id: 'inv-new' }; },
      };
    },
  };
  const db = {
    collection() {
      return {
        where() { return this; },
        orderBy() { return this; },
        limit() { return this; },
        get: async () => ({ data: stale }),
      };
    },
    runTransaction: async (fn) => fn(transaction),
  };
  const helpers = {
    db,
    _: { gt: (v) => ({ $gt: v }), inc: (v) => ({ $inc: v }) },
    ok: (data) => ({ success: true, data }),
    fail: (message, code) => ({ success: false, message, code }),
    now: () => new Date('2026-11-20T00:00:00Z'),
    getLedgerForUser: async () => ({ _id: 'L1', ownerOpenid: 'owner', type: 'shared' }),
    getLedgerRole: () => 'owner',
    getLedgerById: async () => ({ _id: 'L1' }),
    assertReadable() {}, assertLedgerId() {},
  };
  const original = Module._load;
  Module._load = function (request, parent) {
    // wx-server-sdk 未在本地测试环境安装；提供最小惰性桩，避免真实 helpers 初始化失败。
    if (request === 'wx-server-sdk') return {
      init() {}, DYNAMIC_CURRENT_ENV: 'test',
      database: () => ({ command: { aggregate: {} }, collection: () => ({}) }),
    };
    if (parent && parent.filename === handlerFile && request === '../shared/helpers') return helpers;
    if (parent && parent.filename === handlerFile && request === '../shared/ledger-state') return { assertLedgerActive() {} };
    return original.apply(this, arguments);
  };
  delete require.cache[handlerFile];
  let handler;
  try { handler = require(handlerFile); } finally { Module._load = original; }
  try {
    const result = await handler.createLedgerInviteToken('owner', { ledgerId: 'L1', mode: 'member' });
    assert.equal(result.success, true);
    assert.equal(result.data.inviteId, 'inv-new');
    assert.equal(result.data.revokedCount, 2, '只作废未领取、未撤销的历史邀请');
    assert.equal(added.length, 1);
    assert.equal(added[0].mode, 'member');
    const inviteUpdates = updates.filter((row) => String(row.id).startsWith('inv-old'));
    assert.equal(inviteUpdates.length, 2);
    assert.ok(inviteUpdates.every((row) => row.data.revokedAt), '旧邀请写入 revokedAt');
    assert.ok(!updates.some((row) => row.id === 'inv-claimed'));
  } finally {
    delete require.cache[handlerFile];
  }
});

// ---------------------------------------------------------------------------
// 7. 静态契约：五屏模板与设计令牌
// ---------------------------------------------------------------------------
test('静态契约：权限按钮、隐私遮罩、单行时间、邀请结果与语义令牌', () => {
  const detail = read('miniprogram/pkg-record/record/detail.wxml');
  assert.match(detail, /wx:if="\{\{record\.canDelete\}\}"/);
  assert.match(detail, /wx:if="\{\{record\.canEdit\}\}"/);
  assert.match(detail, /record\.datePrimary/);
  assert.doesNotMatch(detail, /record\.dateSecondary/);
  assert.match(detail, /amountMasked \? '••••'/);
  assert.match(detail, /refresh-hint/);
  assert.match(detail, /<bee-confirm[\s\S]*variant="danger"/);

  const editWxml = read('miniprogram/pkg-record/account/edit.wxml');
  assert.match(editWxml, /privacyHidden/);
  assert.match(editWxml, /amount-mask/);
  assert.match(editWxml, /remoteUpdateHint/);
  assert.match(editWxml, /conflictHint/);

  const invite = read('miniprogram/pages/share/invite.wxml');
  assert.doesNotMatch(invite, /bindtap="onRevokeInvite"/);
  assert.doesNotMatch(invite, /bindtap="onViewInvites"/);
  assert.match(invite, /bindtap="onFinishInvite"/);
  assert.match(invite, /sharePreviewTitle/);
  assert.match(invite, /owner-guide-card/);
  assert.match(invite, /maxlength="32"/);
  // 复制入口全页唯一绑定
  assert.equal((invite.match(/bindtap="onCopyCode"/g) || []).length, 1);

  const ledgers = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');
  assert.match(ledgers, /maxlength="16"/);
  assert.match(ledgers, /maxlength="160"/);
  assert.match(ledgers, /\{\{nameLength\}\}\/8/);
  assert.match(ledgers, /subtitle="\{\{actionSheetSubtitle\}\}"/);

  const members = read('miniprogram/pkg-ledger/members/members.wxml');
  assert.match(members, /item\.displayToken \|\| item\.token/);

  const tokens = read('miniprogram/app.wxss');
  for (const token of ['--bee-liability', '--bee-danger', '--bee-button-height', '--bee-button-radius', '--bee-card-radius-compact', '--bee-overlay-blur']) {
    assert.match(tokens, new RegExp(token.replace(/[-]/g, '\\-') + ':'));
  }
});
