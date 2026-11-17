const test = require('node:test');
const assert = require('node:assert/strict');

const storage = new Map();
global.wx = {
  getStorageSync: (key) => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
};
global.getApp = () => ({ globalData: {} });
let definition;
global.Page = (page) => { definition = page; };
require('../miniprogram/pages/account/account.js');

function page() {
  const instance = { ...definition, data: structuredClone(definition.data) };
  instance.setData = function (changes, done) { Object.assign(this.data, changes); if (done) done(); };
  return instance;
}

const accounts = [
  { id: '1', name: '现金', typeKey: 'cash', balance: '100' },
  { id: '2', name: '备用金', typeKey: 'cash', balance: '20' },
  { id: '3', name: '信用卡', typeKey: 'credit', balance: 40 },
];

test('资产筛选、搜索和小计使用数值计算', () => {
  const p = page();
  p.calculateAndSetAccounts(accounts);
  assert.equal(p.data.accountGroups.find((g) => g.key === 'cash').subtotalNum, 120);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'liabilities' } } });
  assert.equal(p.data.filteredAccountGroups.length, 1);
  assert.equal(p.data.filteredAccountGroups[0].accounts[0].name, '信用卡');
  p.onAccountSearch({ detail: { value: '不存在' } });
  assert.equal(p.data.filteredAccountGroups.length, 0);
});

test('隐私设置使用首页共享的持久化键', () => {
  const p = page();
  p.onTogglePrivacy();
  assert.equal(p.data.privacyHidden, true);
  assert.equal(storage.get('yueji_hide_amounts'), true);
  p.onTogglePrivacy();
  assert.equal(storage.get('yueji_hide_amounts'), false);
});

test('没有历史快照时不伪造净资产走势', () => {
  const p = page();
  p.calculateAndSetAccounts(accounts);
  assert.deepEqual(p.data.trendPoints, []);
});

test('空账户列表不会被默认账户替换', async () => {
  const p = page();
  p.data.ledgerId = 'empty-test';
  storage.set('bee_account_list_empty-test', []);
  await p.loadAccounts();
  assert.equal(p.data.allAccounts.length, 0);
});

test('首次进入不创建模拟资产账户', async () => {
  const p = page();
  p.data.ledgerId = 'new-ledger-no-demo';
  storage.delete('bee_account_list_new-ledger-no-demo');
  await p.loadAccounts();
  assert.deepEqual(p.data.allAccounts, []);
  assert.equal(storage.has('bee_account_list_new-ledger-no-demo'), false);
});

test('重复点击当前分类切换组内余额正序倒序，切换分类保留筛选', () => {
  const p = page();
  p.calculateAndSetAccounts(accounts);
  assert.deepEqual(p.data.filteredAccountGroups[0].accounts.map((a) => a.id), ['1', '2']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'all' } } });
  assert.deepEqual(p.data.filteredAccountGroups[0].accounts.map((a) => a.id), ['2', '1']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'assets' } } });
  assert.equal(p.data.filteredAccountGroups.length, 1);
  assert.deepEqual(p.data.filteredAccountGroups[0].accounts.map((a) => a.id), ['2', '1']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'assets' } } });
  assert.deepEqual(p.data.filteredAccountGroups[0].accounts.map((a) => a.id), ['1', '2']);
});

test('新增与编辑弹窗显示时隐藏导航，关闭后恢复', () => {
  const p = page();
  const bar = { data: {}, setData(changes) { Object.assign(this.data, changes); } };
  p.getTabBar = () => bar;
  p.onOpenAddAccountModal();
  assert.equal(p.data.showModal, true);
  assert.equal(bar.data.modalHidden, true);
  p.onCloseModal();
  assert.equal(bar.data.modalHidden, false);
  p.onEditAccountModal({ currentTarget: { dataset: { account: accounts[0] } } });
  assert.equal(p.data.showModal, true);
  assert.equal(bar.data.modalHidden, true);
  p.onCloseModal();
  assert.equal(bar.data.modalHidden, false);
});
