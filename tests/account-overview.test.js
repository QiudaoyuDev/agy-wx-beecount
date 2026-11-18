const test = require('node:test');
const assert = require('node:assert/strict');

const storage = new Map();
const mockApp = { globalData: {} };
global.wx = {
  getStorageSync: (key) => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  switchTab: (options) => { global.wx._lastSwitchTab = options; },
  navigateTo: (options) => { global.wx._lastNavigateTo = options; },
  showToast: () => {},
  showLoading: () => {},
  hideLoading: () => {},
};
global.getApp = () => mockApp;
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

test('账户筛选和搜索按具体子类过滤，构成汇总仍使用账户余额', () => {
  const p = page();
  p.calculateAndSetAccounts(accounts);
  assert.equal(p.data.accountGroups.find((g) => g.key === 'cash').subtotalNum, 120);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'liabilities' } } });
  assert.deepEqual(p.data.filteredClassifications.map(section => section.key), ['credit']);
  assert.equal(p.data.filteredClassifications[0].accounts[0].name, '信用卡');
  p.onAccountSearch({ detail: { value: '不存在' } });
  assert.equal(p.data.filteredClassifications.length, 0);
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
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['1', '2']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'all' } } });
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'assets' } } });
  assert.equal(p.data.filteredClassifications.length, 1);
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'assets' } } });
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['1', '2']);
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

test('账户类型网格切换分类时保留选中项，点击类型后更新选择', () => {
  const p = page();
  p.onOpenAddAccountModal();
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'cash');
  p.onModalCategoryChange({ currentTarget: { dataset: { category: 'valuation' } } });
  assert.equal(p.data.modalCategory, 'valuation');
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'cash');
  const houseIndex = p.data.accountTypeOptions.findIndex(item => item.key === 'real_estate');
  p.onSelectAccountType({ currentTarget: { dataset: { index: houseIndex } } });
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'real_estate');
  p.onModalCategoryChange({ currentTarget: { dataset: { category: 'daily' } } });
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'real_estate');
});

test('A.3 账户卡片/明细新增转账快捷操作并预填对应账户及设置全链路返回 URL', () => {
  const p = page();
  p.data.ledgerId = 'test-ledger-id';
  mockApp.globalData.previousTabPath = '';

  // 1. 常规日常账户转账：预填为转出账户 sourceAccountId，且明确设置 previousTabPath 与 returnUrl
  const cashAccount = { id: 'acc_cash_01', name: '我的现金', typeKey: 'cash' };
  p.onAccountTransfer({ currentTarget: { dataset: { account: cashAccount } } });
  assert.equal(mockApp.globalData.previousTabPath, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.type, 'transfer');
  assert.equal(mockApp.globalData.pendingRecordContext.sourceAccountId, 'acc_cash_01');
  assert.equal(mockApp.globalData.pendingRecordContext.toAccountId, '');
  assert.equal(global.wx._lastSwitchTab.url, '/pages/record/editor');

  // 2. 信用卡负债账户转账：预填为还款转入账户 toAccountId
  global.wx._lastSwitchTab.complete();
  const creditAccount = { id: 'acc_credit_01', name: '招行信用卡', typeKey: 'credit', isLiability: true };
  p.onAccountTransfer({ currentTarget: { dataset: { account: creditAccount } } });
  assert.equal(mockApp.globalData.previousTabPath, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.type, 'transfer');
  assert.equal(mockApp.globalData.pendingRecordContext.sourceAccountId, '');
  assert.equal(mockApp.globalData.pendingRecordContext.toAccountId, 'acc_credit_01');
  assert.equal(global.wx._lastSwitchTab.url, '/pages/record/editor');
});

test('账户列表按具体类型分组，筛选、搜索、折叠和历史类型兼容', () => {
  const p = page();
  p.calculateAndSetAccounts([
    { id: 'cash-1', name: '现金', typeKey: 'cash', balance: 100 },
    { id: 'cash-2', name: '备用现金', typeKey: 'cash', balance: 20 },
    { id: 'bank', name: '银行卡', type: 'bank_card', balance: 500 },
    { id: 'credit', name: '信用卡', type: 'credit_card', balance: 200 },
    { id: 'house', name: '房产', typeKey: 'real_estate', balance: 1200000 },
    { id: 'unknown', name: '旧账户', type: 'old_type', typeName: '旧类型', balance: 1 },
    { id: 'hidden', name: '隐藏现金', typeKey: 'cash', balance: 3, hidden: true },
  ]);
  assert.deepEqual(p.data.filteredClassifications.map(section => section.key), ['cash', 'debit', 'real_estate', 'credit', 'old_type']);
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map(account => account.id), ['cash-1', 'cash-2']);
  assert.equal(p.data.hiddenAccounts.length, 1);
  p.onToggleClassification({ currentTarget: { dataset: { key: 'cash' } } });
  assert.equal(p.data.filteredClassifications[0].collapsed, true);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'liabilities' } } });
  assert.deepEqual(p.data.filteredClassifications.map(section => section.key), ['credit']);
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'all' } } });
  p.onAccountSearch({ detail: { value: '房产' } });
  assert.deepEqual(p.data.filteredClassifications.map(section => section.key), ['real_estate']);
});

test('全链路返回 URL 闭环配合：detail.js onTransferTap 与 onAddRecordTap 准确设置 returnUrl', () => {
  let detailDef;
  const originalPage = global.Page;
  global.Page = (d) => { detailDef = d; };
  delete require.cache[require.resolve('../miniprogram/pages/account/detail.js')];
  require('../miniprogram/pages/account/detail.js');
  global.Page = originalPage;

  const d = { ...detailDef, data: { ...detailDef.data, accountId: 'acc_det_01', accountName: '测试招行卡', ledgerId: 'led_99' } };
  d.setData = function(changes) { Object.assign(this.data, changes); };

  mockApp.globalData.previousTabPath = '';
  mockApp.globalData.pendingRecordContext = null;

  // 1. onAddRecordTap / onAddTransaction
  d.onAddRecordTap();
  assert.equal(mockApp.globalData.previousTabPath, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pages/account/detail?id=acc_det_01&name=%E6%B5%8B%E8%AF%95%E6%8B%9B%E8%A1%8C%E5%8D%A1');
  assert.equal(global.wx._lastSwitchTab.url, '/pages/record/editor');

  // 2. onTransferTap / onTransferTransaction
  d.onTransferTap();
  assert.equal(mockApp.globalData.previousTabPath, '/pages/account/account');
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pages/account/detail?id=acc_det_01&name=%E6%B5%8B%E8%AF%95%E6%8B%9B%E8%A1%8C%E5%8D%A1');
  assert.equal(mockApp.globalData.pendingRecordContext.type, 'transfer');
  assert.equal(global.wx._lastSwitchTab.url, '/pages/record/editor');
});

test('A.4 资产趋势图缓存优化避免重复切入时图表重绘闪烁', async () => {
  const p = page();
  p.data.ledgerId = 'test-ledger-cached';
  p.data.assetRevision = 1;

  // 首次无缓存无快照时，不伪造走势数据
  p.calculateAndSetAccounts(accounts);
  assert.deepEqual(p.data.trendPoints, []);

  // 模拟从云端成功拉取走势并写入缓存
  global.wx.cloud = {
    callFunction: ({ success }) => {
      if (success) {
        success({
          result: {
            ok: true,
            data: {
              points: [
                { date: '2026-01-01', netCents: 10000 },
                { date: '2026-02-01', netCents: 12000 },
              ],
            },
          },
        });
      }
    },
  };

  await p.loadNetWorthTrend();
  assert.equal(p.data.trendPoints.length, 2);

  // 再次执行 calculateAndSetAccounts (如从其他 Tab 切回或重新计算)，复用缓存，不会清空成 []
  p.calculateAndSetAccounts(accounts);
  assert.equal(p.data.trendPoints.length, 2);
  assert.equal(p.data.trendPoints[1].label, '02-01');
});

test('删除账户后刷新失败时缓存和当前汇总不再包含已删除账户', async () => {
  const p = page();
  mockApp.globalData.openid = 'synthetic-owner';
  p.data.assetRevision = 1;
  p.calculateAndSetAccounts(accounts);
  p.data.accountStateTarget = p.data.allAccounts[0];
  p.data.showModal = true;
  const originalCloud = global.wx.cloud;
  global.wx.cloud = {
    callFunction(options) {
      if (options.data.route === 'asset/accounts/delete') {
        options.success({ result: { success: true, data: { revision: 2 } } });
      } else {
        options.fail(new Error('offline'));
      }
    },
  };
  try {
    await p.onConfirmDeleteAccount();
    assert.equal(p.data.allAccounts.some(account => account.id === '1'), false);
    assert.equal(storage.get('bee_account_list_synthetic-owner').some(account => account.id === '1'), false);
    assert.equal(p.data.accountStateBusy, false);
  } finally {
    global.wx.cloud = originalCloud;
    delete mockApp.globalData.openid;
  }
});


test('编辑账户选择新类型后，提交的标准类型和界面类型一致', async () => {
  const p = page();
  const originalCloud = global.wx.cloud;
  let submitted;
  global.wx.cloud = {
    callFunction(options) {
      submitted = options.data.payload;
      options.success({ result: { success: true, data: { revision: 2 } } });
    },
  };
  p.loadAccounts = async () => {};
  p.calculateAndSetAccounts([{ id: 'bank-1', name: '工资卡', type: 'bank_card', typeKey: 'debit', balance: 100, balanceSigned: 100 }]);
  p.onEditAccountModal({ currentTarget: { dataset: { account: p.data.allAccounts[0] } } });
  const cashIndex = p.data.accountTypeOptions.findIndex(item => item.key === 'cash');
  p.onSelectAccountType({ currentTarget: { dataset: { index: cashIndex } } });
  try {
    await p.onSaveAccount();
    assert.equal(submitted.accounts[0].type, 'cash');
    assert.equal(submitted.accounts[0].typeKey, 'cash');
    assert.equal(submitted.accounts[0].balanceAdjusted, true);
    p.onEditAccountModal({ currentTarget: { dataset: { account: p.data.allAccounts[0] } } });
    await p.onSaveAccount();
    assert.equal(submitted.accounts[0].type, 'bank_card');
    assert.equal(submitted.accounts[0].balanceAdjusted, false);
  } finally {
    global.wx.cloud = originalCloud;
  }
});
