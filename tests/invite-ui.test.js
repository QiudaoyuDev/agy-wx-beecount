const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let definition;
global.getApp = () => ({ globalData: { safeAreaInsets: {} }, whenLoginReady() {} });
global.Page = (page) => { definition = page; };
require('../miniprogram/pages/share/invite.js');

function page() {
  return { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
}

test('共享账本选择访客并生成，生成期间锁定选择且结果使用服务端权限', async () => {
  let request;
  global.wx = { cloud: { callFunction(options) { request = options; } }, showToast() {} };
  const instance = page();
  Object.assign(instance.data, { ledgerId: 'ledger', isOwner: true, isShared: true });
  instance.onSelectMode({ currentTarget: { dataset: { mode: 'visitor' } } });
  const pending = instance.onGenerateInvite();
  assert.equal(request.data.payload.mode, 'visitor');
  instance.onSelectMode({ currentTarget: { dataset: { mode: 'member' } } });
  assert.equal(instance.data.selectedMode, 'visitor');
  request.success({ result: { success: true, data: { token: 'ABCD2345', expiresAt: Date.now(), mode: 'member' } } });
  await pending;
  assert.equal(instance.data.generatedMode, 'member');
  instance.onSelectMode({ currentTarget: { dataset: { mode: 'member' } } });
  assert.equal(instance.data.selectedMode, 'visitor');

  // 「生成新的邀请码」不再只清本地状态：必须先确认作废旧码，且旧码在确认前保持有效。
  instance.onResetInvite();
  assert.equal(instance.data.showResetConfirm, true);
  assert.equal(instance.data.generatedToken, 'ABCD2345');
  instance.onCancelResetInvite();
  assert.equal(instance.data.showResetConfirm, false);
  instance.onSelectMode({ currentTarget: { dataset: { mode: 'member' } } });
  assert.equal(instance.data.selectedMode, 'visitor', '结果态仍锁定权限选择');
});

test('默认共享成员、个人访客，非所有者不能生成，失败后可重新选择', async () => {
  const requests = [];
  global.wx = { cloud: { callFunction(options) { requests.push(options); } }, showToast() {} };
  const shared = page();
  Object.assign(shared.data, { ledgerId: 'shared', isOwner: true, isShared: true });
  const first = shared.onGenerateInvite();
  assert.equal(requests[0].data.payload.mode, 'member');
  requests[0].success({ result: { success: false, message: '失败' } });
  await first;
  shared.onSelectMode({ currentTarget: { dataset: { mode: 'visitor' } } });
  assert.equal(shared.data.selectedMode, 'visitor');
  const personal = page();
  Object.assign(personal.data, { ledgerId: 'personal', isOwner: true, isShared: false });
  const second = personal.onGenerateInvite();
  assert.equal(requests[1].data.payload.mode, 'visitor');
  requests[1].success({ result: { success: true, data: { token: 'ABCD2345', expiresAt: Date.now(), mode: 'visitor' } } });
  await second;
  const other = page();
  Object.assign(other.data, { ledgerId: 'shared', isOwner: false, isShared: true });
  other.onSelectMode({ currentTarget: { dataset: { mode: 'visitor' } } });
  await other.onGenerateInvite();
  assert.equal(other.data.selectedMode, 'member');
  assert.equal(requests.length, 2);
});

test('权限选择界面提供共享账本双选项、个人账本只读以及无障碍状态', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onSelectMode"/);
  assert.match(wxml, /data-mode="member"/);
  assert.match(wxml, /data-mode="visitor"/);
  assert.match(wxml, /aria-checked=/);
  assert.match(wxml, /wx:if="{{isShared}}"/);
  assert.match(wxml, /邀请码已生成/);
});

test('粘贴邀请码会规范化并清除过期预览，忙碌时不改变状态', () => {
  let read;
  global.wx = { getClipboardData(options) { read = options.success; }, showToast() {} };
  const instance = page();
  instance.data.previewData = { ledgerName: '旧账本' };
  instance.onPasteCode();
  read({ data: ' abcd-2345 ' });
  assert.equal(instance.data.inputCode, 'ABCD2345');
  assert.equal(instance.data.previewData, null);
  instance.data.isJoining = true;
  read({ data: 'EFGH6789' });
  assert.equal(instance.data.inputCode, 'ABCD2345');
});

test('修改邀请码返回输入状态且保留输入内容', () => {
  const instance = page();
  instance.data.inputCode = 'ABCD2345';
  instance.data.previewData = { ledgerName: '小家' };
  instance.onEditCode();
  assert.equal(instance.data.previewData, null);
  assert.equal(instance.data.inputCode, 'ABCD2345');
});

test('界面保留邀请、分享、预览与加入的条件和事件', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  for (const expected of ['onGenerateInvite', 'onCopyCode', 'open-type="share"', 'onPreviewInvite', 'onConfirmJoin', 'onEditCode', 'previewData.already', 'isOwner', 'generatedToken']) assert.ok(wxml.includes(expected), expected);
  assert.doesNotMatch(wxml, /账本协作<|邀请与加入|分享账本，或使用邀请码加入/);
});
