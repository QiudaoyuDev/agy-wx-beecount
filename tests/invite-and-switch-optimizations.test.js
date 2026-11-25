const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let definition;
global.getApp = () => ({
  globalData: { safeAreaInsets: {} },
  whenLoginReady() {},
  setCurrentLedger() {},
  invalidateDomain() {},
  invalidateDashboardCache() {},
});
global.Page = (pageDef) => { definition = pageDef; };
require('../miniprogram/pages/share/invite.js');

function createPage() {
  return {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) {
      Object.assign(this.data, patch);
    },
  };
}

// 1. 验证需求 1：切换账本成功后不再提示「已切换至xx」
test('需求1：ledgers.js 切换当前活跃账本成功后移除「已切换至」Toast 提示', () => {
  const code = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/ledgers/ledgers.js'), 'utf8');
  assert.doesNotMatch(code, /已切换至/);
});

// 2. 验证需求 2：协同邀请复制邀请码后不再提示「邀请码已复制」Toast
test('需求2：invite.js 复制邀请码成功后移除「邀请码已复制」Toast 提示且仅更新 codeCopied 状态', () => {
  const code = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.js'), 'utf8');
  // 静态源码检查：不再调用 safeToast('邀请码已复制')
  assert.doesNotMatch(code, /safeToast\(\s*["']邀请码已复制["']\s*\)/);

  // 运行态检查：onCopyCode 成功后不调用 showToast
  const toasts = [];
  global.wx = {
    setClipboardData({ success }) {
      if (typeof success === 'function') success();
    },
    showToast(opts) {
      toasts.push(opts);
    },
  };
  const instance = createPage();
  instance.data.generatedToken = 'BEE8K2M9';
  instance.onCopyCode();
  assert.equal(instance.data.codeCopied, true);
  assert.equal(toasts.length, 0, '不应弹出任何 Toast');
});

// 3. 验证需求 3：账本协同邀请界面的重新生成按钮 UI 优化
test('需求3：invite.wxml 与 invite.wxss 对重新生成按钮提供专属 reset-invite-btn 优化样式', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxss'), 'utf8');

  // WXML 中重新生成按钮绑定专属 reset-invite-btn
  assert.match(wxml, /class="[^"]*reset-invite-btn[^"]*"[\s\S]*?>重新生成<\/text>/);

  // WXSS 中包含白底微阴影、毛玻璃与暗黑模式适配
  assert.match(wxss, /\.reset-invite-btn\s*\{[^}]*background:\s*var\(--bee-surface,\s*#FFFFFF\)/);
  assert.match(wxss, /\.reset-invite-btn\s*\{[^}]*box-shadow:/);
  assert.match(wxss, /\.appearance-skinned\s+\.reset-invite-btn/);
  assert.match(wxss, /\.theme-dark\s+\.reset-invite-btn/);
});

// 4. 验证需求 4：已是所有者或成员在邀请码下方提示，不切换完整大界面；无效邀请码防刷流量
test('需求4：若是所有者或成员展示内联已加入提示横幅，不切完整大界面', async () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/share/invite.wxss'), 'utf8');

  // WXML 包含内联已加入提示条（参考异常提示样式）
  assert.match(wxml, /class="inline-error-box inline-joined-banner"/);
  assert.match(wxml, /你已加入该账本，无需重复加入/);
  assert.match(wxml, /bindtap="onEnterJoinedLedgerFromNotice"/);

  // WXML 中仅在 previewErrorCanRetry 为 true 时才渲染重试按钮，无效邀请码不展示重试按钮
  assert.match(wxml, /wx:if="\{\{previewErrorCanRetry\}\}"\s+class="inline-error-retry/);

  // WXSS 包含已加入提示条样式
  assert.match(wxss, /\.inline-joined-banner\s*\{/);
  assert.match(wxss, /\.inline-joined-title\s*\{/);

  // 运行态测试：当核验返回 already === true 时，previewData 保持 null，不渲染路径 B 大界面
  let request;
  global.wx = {
    cloud: {
      callFunction(options) {
        request = options;
      },
    },
    showToast() {},
    hideKeyboard() {},
  };
  const instance = createPage();
  instance.data.inputCode = 'BEE8K2M9';
  const previewPromise = instance.onPreviewInvite();
  assert.equal(request.data.payload.inviteCode, 'BEE8K2M9');

  request.success({
    result: {
      success: true,
      data: {
        ledgerName: '蜜糖共享账本',
        ownerName: '小蜜蜂',
        currentRole: 'owner',
        mode: 'member',
        already: true,
      },
    },
  });
  await previewPromise;

  assert.equal(instance.data.previewData, null, '已加入时不应赋值 previewData，避免切到完整大界面');
  assert.ok(instance.data.alreadyJoinedNotice, '应设置 alreadyJoinedNotice');
  assert.equal(instance.data.alreadyJoinedNotice.title, '你已加入该账本，无需重复加入');
  assert.equal(instance.data.alreadyJoinedNotice.currentRole, 'owner');
  assert.equal(instance.data.alreadyJoinedNotice.ledgerName, '蜜糖共享账本');
});

test('需求4防刷：邀请码无效时锁定重选验证，不发起重复云函数请求，修改输入框后解锁', async () => {
  let callCount = 0;
  global.wx = {
    cloud: {
      callFunction(options) {
        callCount += 1;
        options.fail(new Error('邀请码格式无效'));
      },
    },
    showToast() {},
    hideKeyboard() {},
  };

  const instance = createPage();
  instance.data.inputCode = 'BEE8K2M9';

  // 第一次核验：失败并报错
  await instance.onPreviewInvite();
  assert.equal(callCount, 1);
  assert.equal(instance.data.previewErrorTitle, '邀请码无效');
  assert.equal(instance.data.previewErrorCanRetry, false, '业务错误不可重试');
  assert.equal(instance.data.isInvalidCodeLocked, true, '邀请码无效时应锁定防刷');

  // 第二次尝试（模拟连续重选验证）：被 isInvalidCodeLocked 拦截，不发起云函数请求
  await instance.onPreviewInvite();
  assert.equal(callCount, 1, '云函数调用次数仍应为 1，杜绝狂点刷流量');

  // 用户修改了输入框：锁定状态被清空，允许重新核验
  instance.onCodeInput({ detail: { value: 'BEE8K2M8' } });
  assert.equal(instance.data.isInvalidCodeLocked, false, '修改输入后应解除锁定');
  assert.equal(instance.data.alreadyJoinedNotice, null);

  // 再次点击：可以正常发起新的核验
  await instance.onPreviewInvite();
  assert.equal(callCount, 2, '解锁后新码可以发起一次核验');
});
