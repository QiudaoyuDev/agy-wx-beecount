const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let definition;
global.getApp = () => ({ globalData: { safeAreaInsets: {} }, whenLoginReady() {} });
global.Page = (page) => { definition = page; };
require('../miniprogram/pages/share/invite.js');

function page() {
  return { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); } };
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
  const t1 = 'ABCD2345';
  request.success({ result: { success: true, data: { token: t1, expiresAt: Date.now(), mode: 'member' } } });
  await pending;
  assert.equal(instance.data.generatedMode, 'member');
  assert.equal(instance.data.inviteDisplayCode, 'ABCD 2345');
  instance.onSelectMode({ currentTarget: { dataset: { mode: 'member' } } });
  assert.equal(instance.data.selectedMode, 'visitor');

  // 「重新生成」不再只清本地状态：必须先确认作废旧码，且旧码在确认前保持有效。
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
  const t2 = 'ABCD2345';
  requests[1].success({ result: { success: true, data: { token: t2, expiresAt: Date.now(), mode: 'visitor' } } });
  await second;
  const other = page();
  Object.assign(other.data, { ledgerId: 'shared', isOwner: false, isShared: true });
  other.onSelectMode({ currentTarget: { dataset: { mode: 'visitor' } } });
  await other.onGenerateInvite();
  assert.equal(other.data.selectedMode, 'member');
  assert.equal(requests.length, 2);
});

test('权限选择界面提供共享账本双选项、个人账本只读锁定条以及单层通行证品牌结构', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  assert.match(wxml, /bindtap="onSelectMode"/);
  assert.match(wxml, /data-mode="member"/);
  assert.match(wxml, /data-mode="visitor"/);
  assert.match(wxml, /aria-checked=/);
  assert.match(wxml, /wx:if="{{isShared}}"/);
  assert.match(wxml, /邀请码已生成/);
  assert.match(wxml, /蜜记账本 · 邀请函/);
  assert.match(wxml, /点滴采蜜，见账心悦/);
  assert.match(wxml, /仅限只读访客 · 不可编辑账目/);
  assert.match(wxml, /user-select="\{\{true\}\}"/);
  assert.match(wxml, /src="\/images\/logo_216\.png"/);
});

test('4+4 码槽与长串智能粘贴提取、0/1/I/O 自动过滤及一键清空', () => {
  let read;
  global.wx = { getClipboardData(options) { read = options.success; }, showToast() {} };
  const instance = page();
  instance.data.previewData = { ledgerName: '旧账本' };
  instance.onPasteCode();
  read({ data: ' 邀请码：BEE8-K2M9（24小时有效） ' });
  assert.equal(instance.data.inputCode, 'BEE8K2M9');
  assert.equal(instance.data.inputCodeDisplay, 'BEE8 K2M9');
  assert.deepEqual(instance.data.codeSlots, ['B', 'E', 'E', '8', 'K', '2', 'M', '9']);
  assert.equal(instance.data.previewData, null);

  // 忙碌时不改变状态
  instance.data.isJoining = true;
  read({ data: 'EFGH6789' });
  assert.equal(instance.data.inputCode, 'BEE8K2M9');
  instance.data.isJoining = false;

  // 输入框直接粘贴带前缀长串以及含 0/1/I/O 过滤微提示
  instance.onCodeInput({ detail: { value: '邀请码：K7M9-P2R4' } });
  assert.equal(instance.data.inputCode, 'K7M9P2R4');
  assert.deepEqual(instance.data.codeSlots, ['K', '7', 'M', '9', 'P', '2', 'R', '4']);

  instance.onCodeInput({ detail: { value: 'BEE801IO' } });
  assert.equal(instance.data.inputCode, 'BEE8');
  assert.match(instance.data.codeFilterHint, /0、1、I、O/);

  // 一键清空
  instance.onClearCode();
  assert.equal(instance.data.inputCode, '');
  assert.deepEqual(instance.data.codeSlots, ['', '', '', '', '', '', '', '']);
  assert.equal(instance.data.codeFilterHint, '');
});

test('修改邀请码返回输入状态且保留输入内容', () => {
  const instance = page();
  instance.data.inputCode = 'ABCD2345';
  instance.data.previewData = { ledgerName: '小家' };
  instance.onEditCode();
  assert.equal(instance.data.previewData, null);
  assert.equal(instance.data.inputCode, 'ABCD2345');
});

test('已是成员态提供「进入该账本」主按钮出口，切换当前账本并返回首页', async () => {
  const routes = [];
  let switchedUrl = '';
  const instance = page();
  global.wx = {
    cloud: {
      callFunction(options) {
        routes.push(options.data.route);
        if (options.data.route === 'invite/join-token') {
          options.success({ result: { success: true, data: { ledgerId: 'L-joined', ledger: { _id: 'L-joined', name: '小家账本' }, already: true } } });
        } else {
          options.success({ result: { success: true, data: {} } });
        }
      },
    },
    switchTab({ url }) { switchedUrl = url; },
    showToast() {},
  };
  instance.data.inputCode = 'BEE8K2M9';
  instance.data.previewData = { ledgerName: '小家账本', ownerName: '小明', mode: 'member', already: true };
  await instance.onEnterJoinedLedger();
  assert.deepEqual(routes, ['invite/join-token', 'ledger/current/set']);
  assert.equal(switchedUrl, '/pages/index/index');
});

test('界面保留邀请、分享、预览与加入的条件和事件，加入成功弹窗绑定 CircleCheck 与 primary 语义色', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  for (const expected of [
    'onGenerateInvite', 'onCopyCode', 'open-type="share"', 'onPreviewInvite',
    'onConfirmJoin', 'onEnterJoinedLedger', 'onEditCode', 'previewData.already',
    'isOwner', 'generatedToken', '进入该账本', '蜜记账本 · 收到邀请函',
    'icon="/icons/ui/CircleCheck.svg"', 'iconTone="primary"', 'maxlength="32"',
  ]) {
    assert.ok(wxml.includes(expected), expected);
  }
  assert.doesNotMatch(wxml, /账本协作<|邀请与加入|分享账本，或使用邀请码加入/);
});

test('主题色与皮肤适配：invite.wxss 无硬编码棕色/深底，深色有皮肤时画布透明不遮挡皮肤层', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxss'), 'utf8');
  assert.doesNotMatch(wxss, /#926500|#18191B|#242217/i);
  assert.match(wxss, /var\(--bee-primary\)/);
  assert.match(wxss, /var\(--bee-on-primary\)/);
  assert.match(wxss, /var\(--bee-primary-light\)/);
  assert.match(wxss, /var\(--bee-surface\)/);
  assert.match(wxss, /var\(--bee-card-blur\)/);
  assert.match(wxss, /\.theme-dark\.appearance-skinned\.invite-page\s*\{[^}]*background:\s*transparent/);
  assert.match(wxss, /\.bee-logo-transparent\s*\{[^}]*background:\s*transparent\s*!important/);
});

test('生成/展示态精简：移除账本名与底部三按钮、右上角复制图标、限1人使用唯一展示', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  assert.doesNotMatch(wxml, /pass-ledger-row|pass-ledger-name/);
  assert.doesNotMatch(wxml, /invite-quiet-links|>撤销邀请<|>管理有效邀请<|onRevokeInvite|onViewInvites/);
  assert.match(wxml, /class="pass-copy-icon-btn"[\s\S]*\/icons\/ui\/Copy\.svg/);
  assert.equal((wxml.match(/限 1 人使用/g) || []).length, 1);
});

test('加入账本态：移除粘贴按钮，空输入或仅空白时查看邀请按钮禁用且点击拦截', async () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  assert.doesNotMatch(wxml, /bindtap="onPasteCode"|paste-action-btn[\s\S]*粘贴/);
  assert.match(wxml, /lookup-button \{\{!hasInputCode \? 'is-disabled' : ''\}\}"[\s\S]*disabled="\{\{isPreviewing \|\| !hasInputCode\}\}"/);

  let called = false;
  global.wx = { cloud: { callFunction() { called = true; } }, showToast() {} };
  const instance = page();
  assert.equal(instance.data.hasInputCode, false);

  await instance.onPreviewInvite();
  assert.equal(called, false);
  assert.equal(instance.data.codeInputError, '');

  instance.data.inputCode = '   ';
  await instance.onPreviewInvite();
  assert.equal(called, false);
  assert.equal(instance.data.codeInputError, '');

  instance.onCodeInput({ detail: { value: 'BEE8K2M9' } });
  assert.equal(instance.data.hasInputCode, true);
  instance.onClearCode();
  assert.equal(instance.data.hasInputCode, false);
});

test('邀请生成后按钮并排布局且名称简化为「发给好友」，加入清空按钮稳定占位且轻量展示', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxss'), 'utf8');

  assert.doesNotMatch(wxml, /微信发给好友/);
  assert.match(wxml, /<view wx:else class="invite-generated-actions">[\s\S]*?>重新生成<\/text>[\s\S]*?open-type="share"[\s\S]*?>发给好友<\/text>/);
  assert.match(wxss, /\.invite-generated-actions\s*\{[^}]*grid-template-columns:\s*0\.94fr 1\.26fr/);

  assert.match(wxml, /class="clear-code-action"[\s\S]*?bindtap="onClearCode"/);
  assert.match(wxss, /\.join-card-top-row\s*\{[^}]*min-height:\s*56rpx/);
  assert.match(wxss, /\.clear-code-action\s*\{[^}]*height:\s*52rpx[^}]*border-radius:\s*999rpx/);
});

test('加入账本核验失败或格式无效仅展示内联错误，不弹出原生 toast', async () => {
  const toasts = [];
  global.wx = {
    cloud: {
      callFunction(options) {
        options.fail(new Error('邀请码已撤销，请重新获取'));
      },
    },
    showToast(opts) { toasts.push(opts); },
  };
  const instance = page();

  instance.onCodeInput({ detail: { value: 'BEE8' } });
  await instance.onPreviewInvite();
  assert.equal(instance.data.codeInputError, '请输入 8 位有效邀请码（不含易混淆字符）');
  assert.equal(toasts.length, 0);

  instance.onCodeInput({ detail: { value: 'BEE8K2M9' } });
  await instance.onPreviewInvite();
  assert.equal(instance.data.previewErrorTitle, '邀请码已撤销或失效');
  assert.equal(toasts.length, 0);
});
