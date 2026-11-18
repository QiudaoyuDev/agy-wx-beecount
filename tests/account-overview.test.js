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

test('A.1 账户分类对齐 BeeCount 支持日常账户与估值账户大类及分类选择', () => {
  const p = page();
  // 校验包含日常账户与估值账户两大类
  const dailyKeys = p.data.accountTypeOptions.filter(t => t.category === 'daily').map(t => t.key);
  const valuationKeys = p.data.accountTypeOptions.filter(t => t.category === 'valuation').map(t => t.key);
  assert.deepEqual(dailyKeys, ['cash', 'wechat', 'alipay', 'debit', 'credit', 'other']);
  assert.deepEqual(valuationKeys, ['real_estate', 'vehicle', 'investment', 'insurance', 'social_fund', 'loan']);

  // 新增弹窗初始为 daily，弹窗选项严格只展示日常账户类型与切换选项，不包含估值账户
  p.onOpenAddAccountModal();
  assert.equal(p.data.modalCategory, 'daily');
  const dailySheetIds = p.data.accountTypeSheetItems.map(item => item.id);
  assert.ok(dailySheetIds.includes('cash'));
  assert.ok(dailySheetIds.includes('credit'));
  assert.ok(!dailySheetIds.includes('real_estate'));
  assert.ok(!dailySheetIds.includes('vehicle'));
  assert.ok(dailySheetIds.includes('__switch_valuation__'));

  // 切换为 valuation 大类
  p.onModalCategoryChange({ currentTarget: { dataset: { category: 'valuation' } } });
  assert.equal(p.data.modalCategory, 'valuation');
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].category, 'valuation');
  const valuationSheetIds = p.data.accountTypeSheetItems.map(item => item.id);
  assert.ok(valuationSheetIds.includes('real_estate'));
  assert.ok(valuationSheetIds.includes('loan'));
  assert.ok(!valuationSheetIds.includes('cash'));
  assert.ok(!valuationSheetIds.includes('credit'));
  assert.ok(valuationSheetIds.includes('__switch_daily__'));

  // 在弹窗中点击顶部一键切换选项切回 daily
  p.onTypeSheetSelect({ detail: { id: '__switch_daily__' } });
  assert.equal(p.data.modalCategory, 'daily');
  assert.ok(p.data.accountTypeSheetItems.map(item => item.id).includes('cash'));

  // 在弹窗中选中具体分类并自动联动所属大类
  p.onTypeSheetSelect({ detail: { id: 'alipay' } });
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'alipay');
  assert.equal(p.data.modalCategory, 'daily');
});

test('A.2 弹窗层级协调确保分类选择弹窗置顶于账户编辑弹窗之上', () => {
  const fs = require('fs');
  const path = require('path');
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/account/account.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/account/account.wxss'), 'utf8');

  // 账户新建/编辑弹窗遮罩为 z-index: 10000
  assert.match(wxss, /\.modal-mask\s*\{[^}]*z-index:\s*10000/);

  // bee-action-sheet 及其容器类样式设置层级高于 10000 (11000)
  assert.match(wxss, /\.account-type-sheet[^{]*\{[^}]*z-index:\s*11000/);
  assert.match(wxml, /class="account-type-sheet"/);
  assert.match(wxml, /appearanceStyle="\{\{appearance\.style \? appearance\.style \+ ';' : ''\}\}z-index:\s*11000 !important;"/);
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

test('日常账户与估值账户主列表彻底分离并独立小计统计 (对标 BeeCount)', () => {
  const p = page();
  const mixedAccounts = [
    { id: 'acc_cash', name: '现金钱包', typeKey: 'cash', balance: 100 },
    { id: 'acc_bank', name: '工资借记卡', typeKey: 'debit', balance: 500 },
    { id: 'acc_credit', name: '信用卡待还', typeKey: 'credit', balance: 200 },
    { id: 'acc_house', name: '房产估值', typeKey: 'real_estate', balance: 1200000 },
    { id: 'acc_loan', name: '亲友借款欠款', typeKey: 'loan', balance: 50000 },
  ];

  p.calculateAndSetAccounts(mixedAccounts);

  // 校验主界面呈现两个独立分类区块
  assert.equal(p.data.filteredClassifications.length, 2);

  // 区块1: 日常账户 (走流水)
  const dailySection = p.data.filteredClassifications.find(s => s.key === 'daily');
  assert.ok(dailySection);
  assert.equal(dailySection.name, '日常账户');
  assert.equal(dailySection.badge, '走流水');
  assert.equal(dailySection.count, 3);
  assert.deepEqual(dailySection.accounts.map(a => a.id), ['acc_bank', 'acc_credit', 'acc_cash']);
  // 小计: 100 + 500 - 200 = 400
  assert.equal(dailySection.subtotalNum, 400);
  assert.equal(dailySection.subtotal, '400.00');

  // 区块2: 估值账户 (不走流水)
  const valuationSection = p.data.filteredClassifications.find(s => s.key === 'valuation');
  assert.ok(valuationSection);
  assert.equal(valuationSection.name, '估值账户');
  assert.equal(valuationSection.badge, '不走流水');
  assert.equal(valuationSection.count, 2);
  assert.deepEqual(valuationSection.accounts.map(a => a.id), ['acc_house', 'acc_loan']);
  // 小计: 1200000 - 50000 = 1150000
  assert.equal(valuationSection.subtotalNum, 1150000);
  assert.equal(valuationSection.subtotal, '1,150,000.00');

  // 筛选负债时，日常负债(信用卡)与估值负债(欠款)分别归于各自区块
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'liabilities' } } });
  assert.equal(p.data.filteredClassifications.length, 2);
  assert.equal(p.data.filteredClassifications.find(s => s.key === 'daily').accounts[0].name, '信用卡待还');
  assert.equal(p.data.filteredClassifications.find(s => s.key === 'valuation').accounts[0].name, '亲友借款欠款');

  // 重置筛选为全部并搜索特定账户时，只展示命中该账户的区块
  p.onAssetFilterChange({ currentTarget: { dataset: { filter: 'all' } } });
  p.onAccountSearch({ detail: { value: '房产' } });
  assert.equal(p.data.filteredClassifications.length, 1);
  assert.equal(p.data.filteredClassifications[0].key, 'valuation');
  assert.equal(p.data.filteredClassifications[0].accounts[0].name, '房产估值');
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
