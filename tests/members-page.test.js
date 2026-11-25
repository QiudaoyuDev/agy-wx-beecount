const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('邀请列表条件分支与循环分离', () => {
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  assert.doesNotMatch(template, /<[^>]*\bwx:else\b[^>]*\bwx:for\s*=/);
});
let definition;
const app = { globalData: { currentLedger: { _id: 'current' }, user: { currentLedgerId: 'current' } }, setCurrentLedger(value) { this.globalData.currentLedger = value; }, whenLoginReady(fn) { fn(); } };
global.getApp = () => app;
global.Page = (value) => { definition = value; };
require('../miniprogram/pkg-ledger/members/members');
function page() { return { ...definition, data: { ...definition.data }, setData(value) { Object.assign(this.data, value); } }; }
function mockCloud(handler) { global.wx = { cloud: { callFunction(options) { handler(options); } }, showToast() {}, showModal(options) { options.success({ confirm: true }); }, navigateBack() {} }; }
function success(options, data) { options.success({ result: { ok: true, data } }); }
test('无参加载当前账本，所有者邀请列表失败单独显示', async () => {
  const calls = []; mockCloud((options) => { calls.push(options.data); if (options.data.route === 'ledger/members/get') success(options, { ledger: { id: 'current', type: 'shared' }, canManage: true, members: [{ role: 'owner' }] }); else options.fail(new Error('offline')); });
  const p = page(); await p.loadMembers(); assert.equal(calls[0].payload.ledgerId, 'current'); assert.equal(p.data.members[0].roleText, '所有者'); assert.equal(p.data.invitesError, true); assert.equal(p.data.invitesLoading, false); assert.equal(p.data.error, false);
});
test('非所有者不请求邀请列表，不能发起管理操作', async () => {
  const calls = []; mockCloud((options) => { calls.push(options.data.route); success(options, { ledger: { type: 'shared' }, canManage: false, members: [] }); });
  const p = page(); await p.loadMembers(); p.onRemove({ currentTarget: { dataset: { openid: 'x', role: 'member' } } }); assert.deepEqual(calls, ['ledger/members/get']);
});
test('高危操作仅使用 bee-confirm，取消后不再执行（双确认缺陷回归）', async () => {
  const membersJs = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.js'), 'utf8');
  assert.doesNotMatch(membersJs, /wx\.showModal/, '不得再叠加微信原生确认框');
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  assert.match(wxml, /<bee-confirm[\s\S]*bind:confirm="onConfirmModalAction"/);

  const calls = []; mockCloud((o) => { calls.push(o.data.route); success(o, {}); });
  const p = page(); p.data.loading = false; p.data.ledgerId = 'a'; p.data.canManage = true;
  p.onRevoke({ currentTarget: { dataset: { id: 'invite' } } });
  assert.equal(p.data.confirmModal.visible, true);
  p.onCancelModalAction();
  assert.equal(p.data.confirmModal.visible, false);
  assert.equal(p.data.confirmModal.execute, null, '取消必须清空待执行闭包');
  p.onConfirmModalAction();
  await new Promise(setImmediate);
  assert.equal(calls.some((r) => r === 'invite/revoke'), false, '取消后不能再执行高危操作');
});

test('退出当前账本后切换失败也清除旧当前账本', async () => {
  mockCloud((options) => { if (options.data.route === 'ledger/members/leave') success(options, {}); else options.fail(new Error('offline')); });
  const p = page(); p.data.ledgerId = 'current'; p.data.loading = false; p.onLeave();
  assert.equal(p.data.confirmModal.visible, true, '高危操作先展示 bee-confirm，不直接执行');
  p.onConfirmModalAction();
  await new Promise((resolve) => setImmediate(resolve)); assert.equal(app.globalData.currentLedger, null); assert.equal(app.globalData.user.currentLedgerId, '');
});
test('转移及角色操作遵循共享账本和目标身份', () => {
  const p = page(); p.data.canManage = true; p.data.ledger = { type: 'personal' }; let invoked = 0; p.confirmAction = () => invoked++; p.onRole({ currentTarget: { dataset: { openid: 'x', role: 'visitor' } } }); p.onTransfer({ currentTarget: { dataset: { openid: 'x', role: 'member' } } }); assert.equal(invoked, 0); p.data.ledger.type = 'shared'; p.onTransfer({ currentTarget: { dataset: { openid: 'x', role: 'visitor' } } }); assert.equal(invoked, 0);
});

test('路由优先且页面选择不改变全局账本，返回仍保持选择', async () => {
  app.globalData.currentLedger = { _id: 'current' };
  const calls = []; mockCloud((o) => { calls.push(o.data); if (o.data.route === 'ledger/list') success(o, { ledgers: [{ _id: 'route' }, { _id: 'other' }] }); else if (o.data.route === 'ledger/members/get') success(o, { ledger: { name: o.data.payload.ledgerId }, members: [], canManage: false }); });
  const p = page(); p._requestedId = 'route'; await p.loadLedgers(); await p.loadMembers(); assert.equal(p.data.ledgerId, 'route');
  p.onSelectLedger({ currentTarget: { dataset: { id: 'other' } } }); await new Promise(setImmediate); p._ready = true; p.onHide(); p.onShow(); await new Promise(setImmediate);
  assert.equal(p.data.ledgerId, 'other'); assert.equal(app.globalData.currentLedger._id, 'current'); assert.equal(calls.at(-1).payload.ledgerId, 'other');
});

test('切换账本丢弃旧成员和邀请响应，同账本邀请重试也只接受最新结果', async () => {
  const pending = []; mockCloud((o) => pending.push(o)); const p = page(); p.data.ledgerOptions = [{ _id: 'a' }, { _id: 'b' }]; p._selectedId = 'a'; p.loadMembers();
  p.onSelectLedger({ currentTarget: { dataset: { id: 'b' } } }); success(pending[1], { ledger: { name: 'B' }, canManage: true }); await new Promise(setImmediate);
  success(pending[0], { ledger: { name: 'A' }, canManage: true }); await new Promise(setImmediate); assert.equal(p.data.ledger.name, 'B');
  p.loadInvites(); success(pending[3], { invites: [{ id: 'new' }] }); await new Promise(setImmediate); success(pending[2], { invites: [{ id: 'old' }] }); await new Promise(setImmediate); assert.equal(p.data.invites[0].id, 'new');
});

test('确认弹窗期间切换账本不会执行旧操作，邀请使用所选账本', async () => {
  const calls = []; mockCloud((o) => { calls.push(o.data); if (o.data.route === 'ledger/members/get') success(o, { ledger: {}, canManage: true }); else if (o.data.route === 'invite/list') success(o, { invites: [] }); });
  let url; global.wx.navigateTo = (o) => { url = o.url; };
  const p = page(); p.data.loading = false; p.data.ledgerId = 'a'; p.data.canManage = true; p.data.ledgerOptions = [{ _id: 'b' }];
  p.onRevoke({ currentTarget: { dataset: { id: 'invite' } } });
  p.onSelectLedger({ currentTarget: { dataset: { id: 'b' } } });
  p.onConfirmModalAction(); await new Promise(setImmediate);
  assert.equal(calls.some((c) => c.route === 'invite/revoke'), false); p.onInvite(); assert.equal(url, '/pages/share/invite?ledgerId=b');
});

test('账本列表失败显示错误且非所有者不能邀请', async () => {
  mockCloud((o) => o.fail(new Error('offline'))); const p = page(); await p.loadLedgers(); assert.equal(p.data.ledgerListError, true); let navigated = false; global.wx.navigateTo = () => { navigated = true; }; p.data.loading = false; p.data.ledgerId = 'x'; p.onInvite(); assert.equal(navigated, false);
});

test('成员管理不显示加入其他账本，账本页已移除底部三按钮固定栏', () => {
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  const ledgerTemplate = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/ledgers/ledgers.wxml'), 'utf8');
  assert.doesNotMatch(template, /onJoinLedger|加入其他账本/);
  assert.doesNotMatch(ledgerTemplate, /ledger-entry-bar|bindtap="onJoinLedger"|bindtap="onInviteMembers"/);
});

test('有效邀请去掉更多按钮与 action-sheet，独立呈现撤销/分享并支持长按复制邀请码', () => {
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxss'), 'utf8');
  const pageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.json'), 'utf8'));

  // 去掉有效邀请右侧 ... 按钮及 action sheet 入口
  assert.equal(pageJson.usingComponents['bee-action-sheet'], undefined);
  assert.doesNotMatch(template, /btn-invite-more|onOpenInviteActions|onSelectInviteAction|<bee-action-sheet/);
  assert.doesNotMatch(template, /btn-revoke-pill/);

  // 独立呈现“撤销”与“分享”（open-type="share"）按钮
  assert.match(template, /class="invite-action-btn invite-btn-revoke"[\s\S]*?disabled="\{\{busy\}\}"[\s\S]*?bindtap="onRevoke"/);
  assert.match(template, /class="invite-action-btn invite-btn-share"[\s\S]*?open-type="share"[\s\S]*?disabled="\{\{busy\}\}"/);

  // 长按复制区域（bindlongpress，不绑定冲突的 bindtap）与轻提示文案
  const copyAreaMatch = template.match(/<view\s+class="invite-copy-area"[^>]*>/);
  assert.ok(copyAreaMatch, '应存在长按复制区域 .invite-copy-area');
  assert.match(copyAreaMatch[0], /bindlongpress="onCopyInviteCode"/);
  assert.doesNotMatch(copyAreaMatch[0], /\bbindtap=/);
  assert.match(template, /长按复制/);
  assert.match(wxss, /\.invite-action-btn\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\)/);

  // 运行时行为验证：长按复制、撤销确认、微信分享、权限与 busy 保护
  let copied = '';
  const toasts = [];
  mockCloud(() => {});
  global.wx.showToast = (opts) => { toasts.push(opts); };
  global.wx.vibrateShort = () => {};
  global.wx.setClipboardData = ({ data, success: onSuccess }) => {
    copied = data;
    if (onSuccess) onSuccess();
  };

  const p = page();
  p.data.loading = false;
  p.data.error = false;
  p.data.ledgerId = 'ledger-1';
  p.data.ledger = { name: '小家账本', type: 'shared' };
  p.data.canManage = true;
  const invite = { id: 'inv-1', token: 'BEE8K2M9', displayToken: 'BEE8 K2M9', mode: 'member', expiresText: '2026-11-22 10:00' };

  // 1) 长按复制成功 + 卡片内联状态反馈（不弹出原生 toast）
  p.onCopyInviteCode({ currentTarget: { dataset: { id: invite.id, token: invite.token, code: invite.displayToken } } });
  assert.equal(copied, 'BEE8K2M9');
  assert.equal(p.data.copiedInviteId, 'inv-1');
  assert.equal(toasts.length, 0);

  // 仅传 displayToken（带空格）也能提取干净 8 位邀请码
  copied = '';
  p.onCopyInviteCode({ currentTarget: { dataset: { id: invite.id, code: 'BEE8 K2M9' } } });
  assert.equal(copied, 'BEE8K2M9');

  // 2) busy 或无权限时禁止复制与撤销
  copied = '';
  p.data.busy = true;
  p.onCopyInviteCode({ currentTarget: { dataset: { id: invite.id, token: invite.token } } });
  p.onRevoke({ currentTarget: { dataset: { id: invite.id, code: invite.displayToken } } });
  assert.equal(copied, '');
  assert.equal(p.data.confirmModal.visible, false);

  p.data.busy = false;
  p.data.canManage = false;
  p.onCopyInviteCode({ currentTarget: { dataset: { id: invite.id, token: invite.token } } });
  p.onRevoke({ currentTarget: { dataset: { id: invite.id, code: invite.displayToken } } });
  assert.equal(copied, '');
  assert.equal(p.data.confirmModal.visible, false);

  // 3) 有权限时撤销触发 danger 态 bee-confirm
  p.data.canManage = true;
  p.onRevoke({ currentTarget: { dataset: { id: invite.id, code: invite.displayToken } } });
  assert.equal(p.data.confirmModal.visible, true);
  assert.equal(p.data.confirmModal.variant, 'danger');
  assert.match(p.data.confirmModal.content, /BEE8 K2M9/);

  // 4) 微信分享：按钮分享返回带 inviteCode 的深链；菜单分享或无权限不泄露邀请码
  const shareFromBtn = p.onShareAppMessage({
    from: 'button',
    target: { dataset: { id: invite.id, token: invite.token, mode: invite.mode } },
  });
  assert.equal(shareFromBtn.title, '邀请你加入账本「小家账本」');
  assert.equal(shareFromBtn.path, '/pages/share/invite?inviteCode=BEE8K2M9');
  assert.equal(shareFromBtn.imageUrl, '/images/launcher_legacy.png');

  const shareFromMenu = p.onShareAppMessage({ from: 'menu' });
  assert.equal(shareFromMenu.path, '/pages/index/index');

  p.data.canManage = false;
  const shareNoPerm = p.onShareAppMessage({
    from: 'button',
    target: { dataset: { token: invite.token } },
  });
  assert.equal(shareNoPerm.path, '/pages/index/index');

  // 清理定时器避免悬空句柄
  p.onUnload();
});

test('撤销邀请等确认操作成功后不再弹出原生 success toast，失败仍保留错误提示', async () => {
  const toasts = [];
  const calls = [];
  mockCloud((options) => {
    calls.push(options.data.route);
    if (options.data.route === 'invite/revoke') {
      success(options, {});
    } else if (options.data.route === 'ledger/members/get') {
      success(options, { ledger: { id: 'ledger-1', type: 'shared' }, canManage: true, members: [] });
    } else if (options.data.route === 'invite/list') {
      success(options, { invites: [] });
    } else {
      options.fail(new Error('操作失败'));
    }
  });
  global.wx.showToast = (opts) => { toasts.push(opts); };

  const p = page();
  p.data.loading = false;
  p.data.error = false;
  p.data.ledgerId = 'ledger-1';
  p.data.canManage = true;

  p.onRevoke({ currentTarget: { dataset: { id: 'inv-1', code: 'BEE8 K2M9' } } });
  p.onConfirmModalAction();
  await new Promise(setImmediate);
  await new Promise(setImmediate);

  assert.equal(calls[0], 'invite/revoke');
  assert.equal(toasts.length, 0, '成功操作不再弹出原生 toast');

  p.confirmAction('移除成员', '确认移除？', 'ledger/members/remove', { targetOpenid: 'u2' }, false);
  p.onConfirmModalAction();
  await new Promise(setImmediate);
  assert.equal(toasts.length, 1, '失败操作仍保留错误提示');
  assert.equal(toasts[0].icon, 'none');
});
