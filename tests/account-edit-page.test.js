const test = require('node:test');
const assert = require('node:assert/strict');

const storage = new Map();
const requests = [];
const mockApp = {
  globalData: { openid: 'user-1', safeAreaInsets: { bottom: 12 } },
  whenLoginReady(callback) { callback(); },
};

global.wx = {
  getStorageSync: (key) => storage.get(key),
  getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
  setStorageSync: (key, value) => storage.set(key, value),
  setNavigationBarTitle() {},
  showToast() {},
  showModal(options) { options.success({ confirm: false }); },
  navigateBack() { global.wx._navigatedBack = true; },
  cloud: {
    callFunction(options) {
      requests.push(options.data);
      options.success({ result: { success: true, data: { revision: 8, accounts: [
        { id: 'cash-1', name: '现金', typeKey: 'cash', typeName: '现金', category: 'daily', balance: 100, hidden: false },
      ] } } });
    },
  },
};
global.getApp = () => mockApp;
let definition;
global.Page = (page) => { definition = page; };
require('../miniprogram/pkg-record/account/edit.js');

function page() {
  const instance = { ...definition, data: structuredClone(definition.data) };
  instance.setData = function (changes, done) { Object.assign(this.data, changes); if (done) done(); };
  return instance;
}

test('账户编辑页加载时展示页面 loading，并使用最新账户快照', async () => {
  const p = page();
  p.onLoad({ id: 'cash-1' });
  await new Promise(setImmediate);
  assert.equal(p.data.loading, false);
  assert.equal(p.data.account.name, '现金');
  assert.equal(p.data.inputBalance, '100');
  assert.equal(p.data.editingAssetRevision, 8);
});

test('账户编辑保存携带打开时版本并返回上一页', async () => {
  requests.length = 0;
  const p = page();
  p.data = { ...p.data, loading: false, mode: 'edit', accountId: 'cash-1', account: { id: 'cash-1', name: '现金', typeKey: 'cash', balance: 100 }, allAccounts: [{ id: 'cash-1', name: '现金', typeKey: 'cash', balance: 100 }], editingAssetRevision: 8, selectedTypeIndex: 0, inputName: '工资卡', inputBalance: '120' };
  await p.onSave();
  assert.equal(requests[0].payload.expectedRevision, 8);
  assert.equal(requests[0].payload.accounts[0].name, '工资卡');
  assert.equal(global.wx._navigatedBack, true);
});

test('账户编辑页为独立页面并由资产页和明细页注册入口', () => {
  const fs = require('node:fs');
  const app = JSON.parse(fs.readFileSync(require.resolve('../miniprogram/app.json'), 'utf8'));
  const edit = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/edit.wxml'), 'utf8');
  const account = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const detail = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/detail.js'), 'utf8');
  const pkgRecord = (app.subpackages || []).find((p) => p.root === 'pkg-record');
  assert.ok(pkgRecord && pkgRecord.pages.includes('account/edit'));
  assert.match(edit, /<bee-loading[^>]*variant="block"/);
  assert.match(account, /bindtap="onOpenAddAccountPage"/);
  assert.match(account, /bindtap="onEditAccountPage"/);
  assert.match(detail, /wx\.navigateTo/);
  assert.match(detail, /pkg-record\/account\/edit/);
});

test('账户编辑页支持正负数(+/-)切换，负数透支保存为负余额', async () => {
  requests.length = 0;
  const p = page();

  // 1. 默认初始为正数
  assert.equal(p.data.isNegative, false);

  // 2. 切换正负符号
  p.onToggleSign();
  assert.equal(p.data.isNegative, true);
  p.onToggleSign();
  assert.equal(p.data.isNegative, false);

  // 3. 输入负数字符串时自动识别并切换为负数模式
  p.onBalanceInput({ detail: { value: '-250.50' } });
  assert.equal(p.data.isNegative, true);
  assert.equal(p.data.inputBalance, '250.50');

  // 4. 保存为负余额
  p.data = {
    ...p.data,
    loading: false,
    mode: 'edit',
    accountId: 'cash-1',
    account: { id: 'cash-1', name: '现金', typeKey: 'cash', balance: 100 },
    allAccounts: [{ id: 'cash-1', name: '现金', typeKey: 'cash', balance: 100 }],
    editingAssetRevision: 8,
    selectedTypeIndex: 0,
    inputName: '现金透支',
    inputBalance: '250.50',
    isNegative: true,
  };
  await p.onSave();
  assert.equal(requests[0].payload.accounts[0].balance, -250.5);

  // 5. 加载已有负余额账户时自动初始化为负数模式与绝对值输入
  p.applyAccount({ id: 'cash-1', name: '现金', typeKey: 'cash', balance: -88.8 }, 9, true, []);
  assert.equal(p.data.isNegative, true);
  assert.equal(p.data.inputBalance, '88.8');
});

// 五屏优化后主按钮统一移到内容流末尾（危险操作之后），
// 视觉动线改为「填写 → 选择 →（编辑态）危险操作 → 保存」，此处断言随之更新。
test('账户编辑页按钮层次规范：保存主按钮为页面最后一步，危险操作位于其上方', () => {
  const fs = require('node:fs');
  const editWxml = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/edit.wxml'), 'utf8');
  const editWxss = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/edit.wxss'), 'utf8');

  assert.match(editWxml, /class="primary-btn-wrap"/);
  assert.match(editWxml, /class="save-button"[^>]*bindtap="onSave"/);
  assert.match(editWxml, /class="danger-zone-card"/);
  assert.match(editWxml, /class="danger-action-btn secondary-danger"[^>]*bindtap="onHideAccount"/);
  assert.match(editWxml, /class="danger-action-btn danger-button"[^>]*bindtap="onDeleteAccount"/);

  const saveIdx = editWxml.indexOf('class="save-button"');
  const dangerIdx = editWxml.indexOf('class="danger-zone-card"');
  assert.ok(saveIdx > 0 && dangerIdx > 0 && dangerIdx < saveIdx);

  // 新增/编辑共用页面，主按钮文案按模式区分；危险操作改用统一 bee-confirm
  assert.match(editWxml, /mode === 'create' \? '创建账户' : '保存'/);
  const editJs = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/edit.js'), 'utf8');
  assert.match(editWxml, /<bee-confirm[\s\S]*bind:confirm="onConfirmStateConfirm"/);
  assert.doesNotMatch(editJs, /wx\.showModal/);

  assert.match(editWxml, /class="sign-toggle-pill[^"]*"/);
  assert.match(editWxml, /bindtap="onToggleSign"/);

  assert.match(editWxss, /\.save-button\s*\{[^}]*background:\s*var\(--bee-primary/);
  assert.match(editWxss, /\.danger-zone-card\s*\{/);
  assert.match(editWxss, /\.secondary-danger\s*\{/);
  assert.match(editWxss, /\.danger-button\s*\{/);
});

test('已隐藏账户进入编辑页时显示取消隐藏，确认后取消隐藏且常规保存保留隐藏状态', async () => {
  const fs = require('node:fs');
  const editWxml = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/edit.wxml'), 'utf8');
  assert.match(editWxml, /account && account\.hidden \? '\/icons\/ui\/Eye\.svg' : '\/icons\/ui\/EyeOff\.svg'/);
  assert.match(editWxml, /account && account\.hidden \? '取消隐藏' : '隐藏'/);

  requests.length = 0;
  const p = page();
  p.data = {
    ...p.data,
    loading: false,
    mode: 'edit',
    accountId: 'hid-1',
    account: { id: 'hid-1', name: '隐藏账户', typeKey: 'cash', balance: 100, hidden: true },
    allAccounts: [{ id: 'hid-1', name: '隐藏账户', typeKey: 'cash', balance: 100, hidden: true }],
    editingAssetRevision: 8,
    selectedTypeIndex: 0,
    inputName: '隐藏账户改名',
    inputBalance: '100',
  };

  // 1. 常规保存不意外取消隐藏
  await p.onSave();
  assert.equal(requests[0].route, 'asset/accounts/update');
  assert.equal(requests[0].payload.accounts[0].hidden, true);

  // 2. 点击中间按钮弹出“取消隐藏账户”确认并执行取消隐藏
  requests.length = 0;
  p.onHideAccount();
  assert.equal(p.data.showStateConfirm, true);
  assert.equal(p.data.stateConfirmTitle, '取消隐藏账户');
  assert.equal(p.data.stateConfirmConfirmText, '确认取消隐藏');
  assert.equal(p.data.stateConfirmAction, 'unhide');

  await p.onConfirmStateConfirm();
  assert.equal(requests[0].route, 'asset/accounts/update');
  assert.equal(requests[0].payload.accounts[0].hidden, false);
});

test('账户编辑页回填余额时自动消除浮点精度尾数，避免出现无限循环小数', () => {
  const p = page();

  p.applyAccount({ id: 'cash-1', name: '现金', typeKey: 'cash', balance: 0.30000000000000004 }, 10, true, []);
  assert.equal(p.data.isNegative, false);
  assert.equal(p.data.inputBalance, '0.3');

  p.applyAccount({ id: 'cash-1', name: '现金', typeKey: 'cash', balance: 123.45000000000002 }, 11, true, []);
  assert.equal(p.data.isNegative, false);
  assert.equal(p.data.inputBalance, '123.45');

  p.applyAccount({ id: 'cash-1', name: '现金', typeKey: 'cash', balance: -1.4210854715202004e-14 }, 12, true, []);
  assert.equal(p.data.isNegative, false);
  assert.equal(p.data.inputBalance, '0');
});
