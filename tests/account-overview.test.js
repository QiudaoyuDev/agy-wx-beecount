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

test('默认按创建时间排序，独立排序按钮切换按金额倒序/正序/恢复创建时间，切换分类保留排序', () => {
  const p = page();
  p.calculateAndSetAccounts([
    { id: '2', name: '备用金', typeKey: 'cash', balance: '20', createdAt: '2026-01-01T00:00:00.000Z' },
    { id: '1', name: '现金', typeKey: 'cash', balance: '100', createdAt: '2026-01-02T00:00:00.000Z' },
    { id: '3', name: '信用卡', typeKey: 'credit', balance: 40, createdAt: '2026-01-03T00:00:00.000Z' },
  ]);
  // 默认按创建时间升序（2026-01-01 在前，即使余额较小）
  assert.equal(p.data.sortBy, 'createdAt');
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);

  // 重复点击当前分类不再意外改排序
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'all' } } });
  assert.equal(p.data.sortBy, 'createdAt');

  // 首次点击独立排序按钮：切换为按金额倒序
  p.onToggleAssetSort();
  assert.equal(p.data.sortBy, 'balance');
  assert.equal(p.data.sortDirection, 'desc');
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['1', '2']);

  // 再次点击独立排序按钮：切换为按金额正序
  p.onToggleAssetSort();
  assert.equal(p.data.sortBy, 'balance');
  assert.equal(p.data.sortDirection, 'asc');
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);

  // 切换分类保留当前排序状态
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'assets' } } });
  assert.equal(p.data.filteredClassifications.length, 1);
  assert.equal(p.data.sortBy, 'balance');
  assert.equal(p.data.sortDirection, 'asc');
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);

  // 再次点击独立排序按钮：恢复默认按创建时间排序
  p.onToggleAssetSort();
  assert.equal(p.data.sortBy, 'createdAt');
  assert.deepEqual(p.data.filteredClassifications[0].accounts.map((a) => a.id), ['2', '1']);

  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  assert.match(template, /bindtap="onToggleAssetSort"/);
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
  delete require.cache[require.resolve('../miniprogram/pkg-record/account/detail.js')];
  require('../miniprogram/pkg-record/account/detail.js');
  global.Page = originalPage;

  const d = { ...detailDef, data: { ...detailDef.data, accountId: 'acc_det_01', accountName: '测试招行卡', ledgerId: 'led_99' } };
  d.setData = function(changes) { Object.assign(this.data, changes); };

  mockApp.globalData.previousTabPath = '';
  mockApp.globalData.pendingRecordContext = null;

  let navigatedUrl = '';
  const prevNavigateTo = global.wx.navigateTo;
  global.wx.navigateTo = ({ url }) => { navigatedUrl = url; };

  // 1. onAddRecordTap / onAddTransaction -> 压栈打开分包记账页，不销毁当前明细页
  d.onAddRecordTap();
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pkg-record/account/detail?id=acc_det_01&name=%E6%B5%8B%E8%AF%95%E6%8B%9B%E8%A1%8C%E5%8D%A1');
  assert.equal(navigatedUrl, '/pkg-record/record/editor');

  // 2. onTransferTap / onTransferTransaction -> 压栈打开分包记账页
  navigatedUrl = '';
  d.onTransferTap();
  assert.equal(mockApp.globalData.pendingRecordContext.returnUrl, '/pkg-record/account/detail?id=acc_det_01&name=%E6%B5%8B%E8%AF%95%E6%8B%9B%E8%A1%8C%E5%8D%A1');
  assert.equal(mockApp.globalData.pendingRecordContext.type, 'transfer');
  assert.equal(navigatedUrl, '/pkg-record/record/editor');
  global.wx.navigateTo = prevNavigateTo;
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

test('已删除账户分组展开收起，彻底删除先确认并携带版本', async () => {
  const p = page(); const bar = { setData(changes) { Object.assign(this, changes); } };
  p.getTabBar = () => bar; p.data.deletedAccounts = [{ id: 'gone', name: '旧账户' }]; p.data.assetRevision = 3;
  mockApp.globalData.openid = 'user';
  p.onToggleDeletedAccounts(); assert.equal(p.data.deletedAccountsCollapsed, false);
  p.onOpenPurgeAccount({ currentTarget: { dataset: { account: p.data.deletedAccounts[0] } } });
  assert.equal(p.data.showAccountPurgeConfirm, true); assert.equal(bar.modalHidden, true);
  const requests = []; global.wx.cloud = { callFunction(o) { requests.push(o.data); o.success({ result: { success: true, data: { revision: 4 } } }); } };
  p.loadAccounts = async () => true;
  await p.onConfirmPurgeAccount();
  assert.equal(requests[0].route, 'asset/accounts/purge'); assert.equal(requests[0].payload.accountId, 'gone'); assert.equal(requests[0].payload.expectedRevision, 3);
  assert.equal(p.data.deletedAccounts.length, 0); assert.equal(p.data.assetRevision, 4); assert.equal(bar.modalHidden, false);
});

test('彻底删除时关联账单提示用户并保留账户', async () => {
  const p = page(); const messages = []; p.data.deletedAccounts = [{ id: 'gone', name: '旧账户' }]; p.data.assetRevision = 1;
  mockApp.globalData.openid = 'user';
  p.onOpenPurgeAccount({ currentTarget: { dataset: { account: p.data.deletedAccounts[0] } } });
  global.wx.cloud = { callFunction(o) { o.success({ result: { success: false, code: 'ASSET_ACCOUNT_HAS_RECORDS', message: '该账户存在关联账单，无法彻底删除' } }); } };
  global.wx.showModal = opts => messages.push(opts);
  await p.onConfirmPurgeAccount();
  assert.equal(p.data.deletedAccounts.length, 1); assert.equal(p.data.accountStateBusy, false); assert.equal(p.data.showAccountPurgeConfirm, false);
  assert.match(messages[0].content, /关联账单/);
});

test('彻底删除的网络结果不明确时不自动重试或判定成功', async () => {
  const p = page(); const requests = []; const messages = [];
  p.data.deletedAccounts = [{ id: 'gone', name: '旧账户' }]; p.data.assetRevision = 1; mockApp.globalData.openid = 'user';
  global.wx.cloud = { callFunction(o) { requests.push(o.data); o.fail(new Error('offline')); } };
  global.wx.showModal = options => messages.push(options);
  p.onOpenPurgeAccount({ currentTarget: { dataset: { account: p.data.deletedAccounts[0] } } });
  await p.onConfirmPurgeAccount();
  assert.equal(requests.length, 1); assert.equal(p.data.deletedAccounts.length, 1); assert.match(messages[0].title, /待确认/);
});

test('资产账户行进入详情，详情页保留账户设置入口并将转账放在记账左侧', () => {
  const fs = require('node:fs');
  const list = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const detail = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/detail.wxml'), 'utf8');
  assert.match(list, /class="account-item type-account-item"[^>]*bindtap="onAccountTap"/);
  assert.doesNotMatch(list, /catchtap="onAccountTransfer"|catchtap="onEditAccountModal"/);
  assert.ok(detail.indexOf('bindtap="onTransferTransaction"') < detail.indexOf('bindtap="onAddTransaction"'));
  assert.match(detail, /bindtap="onAccountSettings"/);
});

test('账户详情打开设置后，进入独立账户编辑页并保留账户上下文', async () => {
  const account = { id: 'acc-1', name: '现金', typeKey: 'cash', balance: 10 };
  mockApp.globalData.openid = 'user'; mockApp.globalData.currentLedger = { _id: 'ledger' };
  let detail;
  global.Page = value => { detail = value; };
  delete require.cache[require.resolve('../miniprogram/pkg-record/account/detail.js')];
  require('../miniprogram/pkg-record/account/detail.js');
  const detailPage = { ...detail, data: { ...detail.data, accountId: account.id, account } };
  detailPage.onAccountSettings();
  assert.match(global.wx._lastNavigateTo.url, /^\/pkg-record\/account\/edit\?id=acc-1/);
});

test('账户设置跳转失败提示用户并解除打开锁', async () => {
  let detail;
  global.Page = value => { detail = value; };
  delete require.cache[require.resolve('../miniprogram/pkg-record/account/detail.js')];
  require('../miniprogram/pkg-record/account/detail.js');
  mockApp.globalData.openid = 'user';
  const detailPage = { ...detail, data: { ...detail.data, accountId: 'id-1', account: { id: 'id-1' } } };
  global.wx.navigateTo = options => { options.fail(); options.complete(); };
  detailPage.onAccountSettings();
  assert.equal(detailPage._openingAccountSettings, false);
});

test('已删除账户名称横向显示，操作区域和触控区宽度固定', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxss'), 'utf8');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const style = selector => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rules = [...source.matchAll(new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'g'))];
    return rules.map(rule => rule[1]).join(' ');
  };
  assert.match(style('.deleted-account-item'), /flex-direction:\s*row/);
  assert.match(style('.deleted-account-name'), /white-space:\s*nowrap/);
  assert.match(style('.deleted-account-actions'), /width:\s*244rpx/);
  assert.match(style('.deleted-account-actions'), /flex:\s*0\s+0\s+244rpx/);
  assert.match(style('.deleted-action'), /width:\s*120rpx/);
  assert.match(template, /class="deleted-account-name"[^>]*>\{\{deletedAccount\.name\}\}/);
  assert.doesNotMatch(template, /<button[^>]*class="deleted-action/);
  assert.match(template, /bindtap="onOpenRestoreAccount"/);
  assert.match(template, /bindtap="onOpenPurgeAccount"/);
});

test('账户设置优先打开同一用户的已有数据，后台更新不改变编辑版本', async () => {
  const p = page(); const account = { id: 'acc-fast', name: '现金', typeKey: 'cash', balance: 10 };
  mockApp.globalData.openid = 'fast-owner'; mockApp.globalData.currentLedger = { _id: 'ledger' };
  mockApp.globalData.pendingAccountSettings = { accountId: account.id, openid: 'fast-owner' };
  p._loadedAccountsOwner = 'fast-owner'; p.data.ledgerId = 'ledger'; p.data.assetRevision = 5; p.data.allAccounts = [account];
  global.wx.getStorageInfoSync = () => ({ keys: [] });
  let finish; p.loadAccounts = () => new Promise(resolve => { finish = resolve; });
  p.onShow(); assert.equal(p.data.showModal, true); assert.equal(p.data.editingAccount.id, 'acc-fast');
  p.data.assetRevision = 6; finish(true); await new Promise(setImmediate);
  assert.equal(p.data.editingAssetRevision, 5);
  let sent; global.wx.cloud = { callFunction(o) { sent = o.data.payload; o.success({ result: { success: true, data: { revision: 7 } } }); } };
  p.loadAccounts = async () => true; await p.onSaveAccount(); assert.equal(sent.expectedRevision, 5);
});

test('账户详情只保留账户设置，不再提供独立余额校准', () => {
  const fs = require('node:fs'); const template = fs.readFileSync(require.resolve('../miniprogram/pkg-record/account/detail.wxml'), 'utf8');
  assert.match(template, /bindtap="onAccountSettings"/); assert.doesNotMatch(template, /校准余额|onOpenEditModal|onSaveBalance/);
});

test('编辑期间账户版本变化时提交原版本，冲突保留用户输入', async () => {
  const p = page(); const account = { id: 'versioned', name: '旧名称', typeKey: 'cash', balance: 10 };
  p.data.allAccounts = [account]; p.data.assetRevision = 2; p.onEditAccountModal({ currentTarget: { dataset: { account } } });
  p.onNameInput({ detail: { value: '正在编辑' } }); p.data.assetRevision = 3;
  let payload; let message;
  global.wx.showToast = ({ title }) => { message = title; };
  global.wx.cloud = { callFunction(o) { payload = o.data.payload; o.success({ result: { success: false, code: 'ASSET_ACCOUNT_CONFLICT', message: '账户已更新，请刷新' } }); } };
  await p.onSaveAccount();
  assert.equal(payload.expectedRevision, 2); assert.equal(p.data.showModal, true); assert.equal(p.data.inputName, '正在编辑'); assert.match(message, /刷新/);
});

test('无同用户账户快照时等待云端结果，不使用其他账号的数据', async () => {
  const p = page(); mockApp.globalData.openid = 'current-user'; mockApp.globalData.currentLedger = { _id: 'ledger' };
  mockApp.globalData.pendingAccountSettings = { openid: 'current-user', accountId: 'same-id' };
  p._loadedAccountsOwner = 'another-user'; p.data.ledgerId = 'ledger'; p.data.allAccounts = [{ id: 'same-id', name: '另一个账号', typeKey: 'cash', balance: 1 }];
  global.wx.getStorageInfoSync = () => ({ keys: [] }); let finish;
  p.loadAccounts = () => new Promise(resolve => { finish = resolve; });
  p.onShow(); assert.equal(p.data.showModal, false);
  p.data.allAccounts = [{ id: 'same-id', name: '当前账号', typeKey: 'cash', balance: 2 }]; finish(true); await new Promise(setImmediate);
  assert.equal(p.data.editingAccount.name, '当前账号');
});

test('账户分类显示当前筛选后的数量，已删除账户操作显示图标和简短文字', () => {
  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  assert.match(template, /\{\{section\.accounts\.length\}\}/);
  const p = page();
  p.calculateAndSetAccounts([{ id: 'a', name: '微信一', typeKey: 'wechat', balance: 1 }, { id: 'b', name: '微信二', typeKey: 'wechat', balance: 2 }]);
  assert.equal(p.data.filteredClassifications[0].accounts.length, 2);
  p.onAccountSearch({ detail: { value: '微信一' } }); assert.equal(p.data.filteredClassifications[0].accounts.length, 1);
  const deleted = template.slice(template.indexOf('class="account-section bee-card type-group deleted-group"'), template.indexOf('class="accounts-empty"'));
  assert.doesNotMatch(deleted, /<text>\{\{deletedAccountsCollapsed \?/);
  assert.doesNotMatch(deleted, /class="account-type-tag">已删除/);
  assert.match(deleted, /Undo2\.svg/); assert.match(deleted, /Trash2\.svg/);
  assert.match(deleted, /<text>恢复<\/text>/); assert.match(deleted, /<text>删除<\/text>/);
});

test('云端已删除账户名称传递到页面，恢复与删除始终绑定同一账户', async () => {
  const p = page(); const account = { id: 'deleted-1', name: '我的支付宝' };
  mockApp.globalData.openid = 'deleted-owner'; p.data.ledgerId = 'ledger';
  global.wx.cloud = { callFunction(o) { o.success({ result: { success: true, data: { revision: 4, accounts: [], deletedAccounts: [account] } } }); } };
  p.loadNetWorthTrend = () => {};
  await p.loadAccounts(false);
  assert.equal(p.data.deletedAccounts[0].name, '我的支付宝');
  p.onOpenRestoreAccount({ currentTarget: { dataset: { account: p.data.deletedAccounts[0] } } });
  assert.equal(p.data.accountStateTarget.name, '我的支付宝');
  p.onCancelRestoreAccount();
  p.onOpenPurgeAccount({ currentTarget: { dataset: { account: p.data.deletedAccounts[0] } } });
  assert.equal(p.data.accountStateTarget.name, '我的支付宝');
  const template = require('node:fs').readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const row = template.slice(template.indexOf('wx:for="{{deletedAccounts}}"'), template.indexOf('class="accounts-empty"'));
  assert.match(row, /wx:for-item="deletedAccount"/);
  assert.match(row, /class="deleted-account-name"[^>]*>\{\{deletedAccount\.name\}\}/);
  assert.equal((row.match(/data-account="\{\{deletedAccount\}\}"/g) || []).length, 2);
});

test('C.3 负资产与净资产显示：总资产为负时标记 isNegativeAssets 并使用 Math.abs 格式化，净资产为负时负号置于货币符号前', () => {
  const p = page();
  // 1. 纯支出导致总资产为负（例如 -2489.34）
  p.calculateAndSetAccounts([{ id: 'acc-neg', name: '微信零钱', typeKey: 'wechat', balance: -2489.34, balanceSigned: -2489.34 }]);
  assert.equal(p.data.isNegativeAssets, true);
  assert.equal(p.data.totalAssets, '2,489.34');
  assert.equal(p.data.isNegativeNet, true);
  assert.equal(p.data.netWorth, '2,489.34');

  // 2. 正常正资产
  p.calculateAndSetAccounts([{ id: 'acc-pos', name: '工资卡', typeKey: 'debit', balance: 5000, balanceSigned: 5000 }]);
  assert.equal(p.data.isNegativeAssets, false);
  assert.equal(p.data.totalAssets, '5,000.00');
  assert.equal(p.data.isNegativeNet, false);
  assert.equal(p.data.netWorth, '5,000.00');

  // 3. 模板结构断言
  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  assert.match(template, /\{\{isNegativeAssets \? 'text-expense' : 'text-income'\}\}/);
  assert.match(template, /\(\(isNegativeAssets \? '-¥' : '\+¥'\) \+ totalAssets\)/);
  assert.match(template, /\{\{isNegativeNet \? '-¥' : '¥'\}\}/);
});

test('C.1 账户弹窗头部优化：去除冗余的卡片标题保留副标题，提供左上角返回按钮', () => {
  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const modalHeader = template.slice(template.indexOf('class="modal-header"'), template.indexOf('class="modal-body"'));
  assert.match(modalHeader, /class="modal-back-btn"[^>]*bindtap="onCloseModal"/);
  assert.match(modalHeader, /ChevronLeft\.svg/);
  assert.match(modalHeader, /class="account-editor-subtitle"/);
  assert.doesNotMatch(modalHeader, /class="modal-title"/);
});

test('C.2 已删除账户列表包含图标、防换行省略样式以及精致药丸操作按钮', () => {
  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const deletedSection = template.slice(template.indexOf('class="account-item deleted-account-item"'), template.indexOf('class="accounts-empty"'));
  assert.match(deletedSection, /class="account-icon-wrap"/);
  assert.match(deletedSection, /class="account-svg-icon"[^>]*deletedAccount\.icon/);

  const wxss = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxss'), 'utf8');
  assert.match(wxss, /\.deleted-account-name\s*\{[^}]*overflow:\s*hidden;/);
  assert.match(wxss, /\.deleted-account-name\s*\{[^}]*text-overflow:\s*ellipsis;/);
  assert.match(wxss, /\.deleted-account-name\s*\{[^}]*white-space:\s*nowrap;/);
  assert.match(wxss, /\.deleted-action\s*\{[^}]*border-radius:\s*999rpx;/);
});

test('资产列表透支/负余额方向明确：非负债账户余额小于0时标记 isNegativeBalance 并展示 -¥ 与 text-expense', () => {
  const p = page();
  p.calculateAndSetAccounts([
    { id: 'acc-overdrawn', name: '储蓄卡', typeKey: 'bank', balance: -200, balanceSigned: -200 },
    { id: 'acc-credit', name: '信用卡', typeKey: 'credit', balance: 500, isLiability: true },
    { id: 'acc-normal', name: '微信钱包', typeKey: 'wechat', balance: 1000 },
  ]);

  const overdrawn = p.data.allAccounts.find(a => a.id === 'acc-overdrawn');
  assert.ok(overdrawn);
  assert.equal(overdrawn.isLiability, false);
  assert.equal(overdrawn.isNegativeBalance, true);
  assert.equal(overdrawn.balanceFormatted, '200.00');

  const normal = p.data.allAccounts.find(a => a.id === 'acc-normal');
  assert.ok(normal);
  assert.equal(normal.isLiability, false);
  assert.equal(normal.isNegativeBalance, false);
  assert.equal(normal.balanceFormatted, '1,000.00');

  const credit = p.data.allAccounts.find(a => a.id === 'acc-credit');
  assert.ok(credit);
  assert.equal(credit.isLiability, true);

  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  assert.match(template, /\{\{\(item\.isLiability \|\| item\.isNegativeBalance\) \? 'text-expense' : ''\}\}/);
  assert.match(template, /\{\{\(item\.isLiability \|\| item\.isNegativeBalance\) \? '-¥ ' : '¥ '\}\}/);
});

test('隐藏账户按正常分类样式可展开收起，且右侧使用闭眼图标快捷取消隐藏', async () => {
  const fs = require('node:fs');
  const template = fs.readFileSync(require.resolve('../miniprogram/pages/account/account.wxml'), 'utf8');
  const hiddenStart = template.indexOf('wx:if="{{hiddenAccounts.length}}"');
  const deletedStart = template.indexOf('wx:if="{{deletedAccounts.length}}"');
  const hiddenBlock = template.slice(hiddenStart, deletedStart);

  assert.match(hiddenBlock, /class="account-section bee-card type-group hidden-group"/);
  assert.match(hiddenBlock, /bindtap="onToggleHiddenAccounts"/);
  assert.match(hiddenBlock, /class="type-group-title">隐藏账户</);
  assert.match(hiddenBlock, /class="type-group-count">\{\{hiddenAccounts\.length\}\}</);
  assert.match(hiddenBlock, /class="type-group-chevron \{\{hiddenAccountsCollapsed \? '' : 'type-group-expanded'\}\}"/);
  assert.match(hiddenBlock, /wx:if="\{\{!hiddenAccountsCollapsed\}\}"/);
  assert.match(hiddenBlock, /catchtap="onUnhideAccount"/);
  assert.match(hiddenBlock, /src="\/icons\/ui\/EyeOff\.svg"/);

  const p = page();
  assert.equal(p.data.hiddenAccountsCollapsed, true);
  p.onToggleHiddenAccounts();
  assert.equal(p.data.hiddenAccountsCollapsed, false);

  const prevCall = global.wx.cloud.callFunction;
  const calls = [];
  global.wx.cloud.callFunction = (opts) => {
    calls.push(opts.data);
    if (opts.data.route === 'asset/accounts/update') {
      opts.success({ result: { success: true, data: { revision: 12 } } });
    } else if (opts.data.route === 'asset/accounts/get') {
      opts.success({ result: { success: true, data: { revision: 12, accounts: [{ id: 'hid-1', name: '备用金', typeKey: 'cash', balance: 50, hidden: false }] } } });
    }
  };
  p.data.allAccounts = [
    { id: 'hid-1', name: '备用金', typeKey: 'cash', balance: 50, hidden: true },
  ];
  p.data.assetRevision = 11;
  await p.onUnhideAccount({ currentTarget: { dataset: { account: { id: 'hid-1', name: '备用金', hidden: true } } } });
  global.wx.cloud.callFunction = prevCall;

  const updateCall = calls.find((c) => c.route === 'asset/accounts/update');
  assert.ok(updateCall);
  assert.equal(updateCall.payload.expectedRevision, 11);
  assert.equal(updateCall.payload.accounts[0].hidden, false);
  assert.equal(p.data.assetRevision, 12);
});
