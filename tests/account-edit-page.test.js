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
require('../miniprogram/pages/account/edit.js');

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
  const edit = fs.readFileSync(require.resolve('../miniprogram/pages/account/edit.wxml'), 'utf8');
  const account = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const detail = fs.readFileSync(require.resolve('../miniprogram/pages/account/detail.js'), 'utf8');
  assert.ok(app.pages.includes('pages/account/edit'));
  assert.match(edit, /正在加载账户信息/);
  assert.match(account, /bindtap="onOpenAddAccountPage"/);
  assert.match(account, /bindtap="onEditAccountPage"/);
  assert.match(detail, /wx\.navigateTo/);
  assert.match(detail, /pages\/account\/edit/);
});
