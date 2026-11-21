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

test('成员管理不显示加入其他账本，账本页仍保留加入入口', () => {
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  const ledgerTemplate = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/ledgers/ledgers.wxml'), 'utf8');
  assert.doesNotMatch(template, /onJoinLedger|加入其他账本/);
  assert.match(ledgerTemplate, /bindtap="onJoinLedger"/);
});

test('有效邀请使用更多操作触发器弹出 bee-action-sheet，支持复制、查看分享与撤销', () => {
  const template = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.wxml'), 'utf8');
  const pageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/members/members.json'), 'utf8'));
  assert.equal(pageJson.usingComponents['bee-action-sheet'], '/components/bee-action-sheet/index');
  assert.match(template, /class="btn-more-trigger btn-invite-more"[^>]*bindtap="onOpenInviteActions"/);
  assert.match(template, /<bee-action-sheet[\s\S]*bind:select="onSelectInviteAction"/);
  assert.doesNotMatch(template, /btn-revoke-pill/);

  let copied = '';
  let navigatedUrl = '';
  mockCloud(() => {});
  global.wx.setClipboardData = ({ data, success: onSuccess }) => {
    copied = data;
    if (onSuccess) onSuccess();
  };
  global.wx.navigateTo = ({ url }) => { navigatedUrl = url; };

  const p = page();
  p.data.loading = false;
  p.data.ledgerId = 'ledger-1';
  p.data.canManage = true;
  const invite = { id: 'inv-1', token: 'BEE8K2M9', displayToken: 'BEE8 K2M9', mode: 'member', expiresText: '2026-11-22 10:00' };

  p.onOpenInviteActions({ currentTarget: { dataset: { invite } } });
  assert.equal(p.data.inviteActionSheetVisible, true);
  assert.deepEqual(p.data.inviteActionItems.map((item) => item.id), ['copy', 'view', 'revoke']);

  p.onSelectInviteAction({ detail: { id: 'copy' } });
  assert.equal(copied, 'BEE8K2M9');
  assert.equal(p.data.inviteActionSheetVisible, false);

  p.onOpenInviteActions({ currentTarget: { dataset: { invite } } });
  p.onSelectInviteAction({ detail: { id: 'view' } });
  assert.equal(navigatedUrl, '/pages/share/invite?ledgerId=ledger-1');

  p.onOpenInviteActions({ currentTarget: { dataset: { invite } } });
  p.onSelectInviteAction({ detail: { id: 'revoke' } });
  assert.equal(p.data.confirmModal.visible, true);
  assert.match(p.data.confirmModal.content, /BEE8 K2M9/);
});
