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
