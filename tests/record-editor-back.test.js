const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 1. 静态结构检查
test('记账页面 WXML 与 WXSS 包含规范的顶部返回按钮与样式', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxssPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxss');

  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(wxssPath, 'utf8');

  // WXML: 顶部提供唯一左侧返回按钮，绑定 handleBack，无障碍标签为“返回”并使用 ChevronLeft.svg
  assert.match(wxml, /class="[^"]*nav-back-btn[^"]*"/);
  assert.match(wxml, /bindtap="handleBack"/);
  assert.match(wxml, /aria-label="返回"/);
  assert.match(wxml, /ChevronLeft\.svg/);

  // WXML: 顶部右侧使用对称占位（分类管理已下移至分类网格底部），避免重复与歧义
  assert.doesNotMatch(wxml, /class="[^"]*nav-more-btn[^"]*"/);
  assert.match(wxml, /class="[^"]*nav-more-spacer[^"]*"/);
  assert.match(wxml, /class="[^"]*category-manage-footer[^"]*"/);
  assert.match(wxml, /bindtap="openCategoryManagement"/);
  assert.match(wxml, /Grid2x2\.svg/);

  // WXSS: 包含 nav-back-btn、nav-more-spacer 与 category-manage-btn 样式
  assert.match(wxss, /\.nav-back-btn\s*\{/);
  assert.match(wxss, /\.nav-back-btn-hover\s*\{/);
  assert.match(wxss, /\.nav-more-spacer\s*\{/);
  assert.match(wxss, /\.category-manage-btn\s*\{/);
});

// 2. 自定义 TabBar switchTab 记录切入前页面路径
test('自定义 TabBar 切入 /pages/record/editor 时记录 previousTabPath，已在 editor 则保持原值', () => {
  let tabbarDef;
  global.Component = (val) => { tabbarDef = val; };
  require('../miniprogram/custom-tab-bar/index');
  delete global.Component;

  const app = {
    globalData: {
      isLoggedIn: true,
      previousTabPath: '',
      pendingRecordContext: null,
    },
  };
  global.getApp = () => app;

  let switchedUrl = '';
  global.wx = {
    switchTab: ({ url, success }) => { switchedUrl = url; if (success) success(); },
    getStorageSync: () => undefined,
  };

  const barInstance = {
    data: { ...tabbarDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    ...tabbarDef.methods,
  };

  // 场景 A: 从 /pages/index/index 点击记账 Tab
  global.getCurrentPages = () => [{ route: 'pages/index/index' }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/index/index');
  assert.equal(switchedUrl, '/pages/record/editor');

  // 场景 B: 从 /pages/account/account 点击记账 Tab
  global.getCurrentPages = () => [{ route: 'pages/account/account' }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/account/account');

  // 场景 C: 当前已经在 /pages/record/editor，再次点击记账 Tab，保持 previousTabPath 原值
  global.getCurrentPages = () => [{ route: 'pages/record/editor', hasUnsavedDraft: () => false }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/account/account', '已在 editor 时应当保持 previousTabPath 原值');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 辅助函数：加载 editor 定义
function loadEditorDefinition(appMock) {
  let editorDef;
  global.getApp = () => appMock || { globalData: {} };
  global.wx = global.wx || { getStorageSync: () => undefined };
  global.Page = (val) => { editorDef = val; };
  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');
  delete global.Page;
  return editorDef;
}

// 3. 记账页面 handleBack 行为测试
test('记账页面 handleBack: 正在保存时忽略操作', () => {
  const app = { globalData: {} };
  const editorDef = loadEditorDefinition(app);

  let navigatedBack = false;
  let switchedTabUrl = '';
  global.wx = {
    navigateBack: () => { navigatedBack = true; },
    switchTab: ({ url, success }) => { switchedTabUrl = url; success(); },
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      isSaving: true,
      amountStr: '0',
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  page.handleBack();
  assert.equal(navigatedBack, false);
  assert.equal(switchedTabUrl, '');

  delete global.getCurrentPages;
  delete global.wx;
  delete global.getApp;
});

test('记账页面 handleBack: 无草稿时切回 previousTabPath 或 navigateBack', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/account/account',
    },
  };
  const editorDef = loadEditorDefinition(app);

  let switchedUrl = '';
  let navigatedBack = false;
  global.wx = {
    switchTab: ({ url, success }) => { switchedUrl = url; if (success) success(); },
    navigateBack: () => { navigatedBack = true; },
    getStorageSync: () => undefined,
  };

  // 场景 A: 页面栈长度为 1（Tab 切换进入），无草稿直接切回 previousTabPath
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  const pageA = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '0',
      note: '',
      isEdit: false,
      isSaving: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  pageA.handleBack();
  assert.equal(switchedUrl, '/pages/account/account');
  assert.equal(navigatedBack, false);

  // 场景 B: 页面栈长度 > 1（由 navigateTo 打开），无草稿直接 navigateBack
  switchedUrl = '';
  navigatedBack = false;
  global.getCurrentPages = () => [{ route: 'pkg-record/record/detail' }, { route: 'pages/record/editor' }];
  const pageB = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '0',
      note: '',
      isEdit: false,
      isSaving: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  pageB.handleBack();
  assert.equal(navigatedBack, true);
  assert.equal(switchedUrl, '');

  // 场景 C: previousTabPath 未定义时默认回切到 /pages/index/index
  app.globalData.previousTabPath = '';
  switchedUrl = '';
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  pageA.handleBack();
  assert.equal(switchedUrl, '/pages/index/index');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

test('记账页面 handleBack: 有草稿时弹出二次确认，取消保持页面，确认后执行返回并重置', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/index/index',
    },
  };
  const editorDef = loadEditorDefinition(app);

  let switchedUrl = '';
  global.wx = {
    switchTab: ({ url, success }) => { switchedUrl = url; if (success) success(); },
    navigateBack: () => {},
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '68.5',
      note: '午餐',
      isEdit: false,
      isSaving: false,
      showAbandonModal: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  // 1. 调用 handleBack 触发弹窗
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true, '有草稿时应展示放弃确认弹窗');
  assert.equal(switchedUrl, '', '未确认放弃前不得执行页面跳转');

  // 2. 用户点击“取消”（继续记账）
  page.onCancelAbandon();
  assert.equal(page.data.showAbandonModal, false, '取消后弹窗关闭');
  assert.equal(switchedUrl, '', '取消后不跳转');

  // 3. 再次触发 handleBack，并点击“确认放弃”
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true);
  page.onConfirmAbandon();
  assert.equal(page.data.showAbandonModal, false);
  assert.equal(page.data.amountStr, '68.5', '导航期间保持离开的表单');
  assert.equal(page._resetOnShow, true);
  assert.equal(switchedUrl, '/pages/index/index', '确认放弃后执行切换回上一浏览页面');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 4. 优先响应 returnUrl（深层非 Tab 页面 navigateTo，TabBar 页面 switchTab）
test('记账页面 handleBack / navigateAfterExit: 优先响应 returnUrl (深层非 Tab 页面使用 navigateTo，Tab 页面使用 switchTab)', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/index/index',
      pendingRecordSearchState: null,
      pendingRecordContext: null,
    },
  };
  const editorDef = loadEditorDefinition(app);

  let navigatedToUrl = '';
  let switchedTabUrl = '';
  let navigatedBack = false;

  const resetSpies = () => {
    navigatedToUrl = '';
    switchedTabUrl = '';
    navigatedBack = false;
  };

  global.wx = {
    navigateTo: ({ url, success }) => { navigatedToUrl = url; success(); },
    switchTab: ({ url, success }) => { switchedTabUrl = url; success(); },
    navigateBack: () => { navigatedBack = true; },
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const createPage = (initialData = {}) => ({
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '0',
      note: '',
      isEdit: false,
      isSaving: false,
      ...initialData,
    },
    setData(patch) { Object.assign(this.data, patch); },
  });

  // 场景 A: 来源为账户明细 (非 TabBar 深层页面)，应当 navigateTo 返回并清空 _recordReturnUrl
  const pageA = createPage();
  pageA._recordReturnUrl = '/pkg-record/account/detail?id=acc_001&name=%E7%8E%B0%E9%87%91';
  pageA.handleBack();
  assert.equal(navigatedToUrl, '/pkg-record/account/detail?id=acc_001&name=%E7%8E%B0%E9%87%91', '深层非 Tab 页面应通过 navigateTo 返回');
  assert.equal(switchedTabUrl, '', '深层非 Tab 页面不应调用 switchTab');
  assert.equal(pageA._recordReturnUrl, '', '返回后应当清空 _recordReturnUrl');

  // 场景 B: 来源为搜索页 (携带 returnState)，应当 navigateTo 并恢复 pendingRecordSearchState
  resetSpies();
  const pageB = createPage();
  const searchState = { keyword: '晚餐', selectedType: 'expense', hasSearched: true };
  pageB._recordReturnUrl = '/pkg-record/record/search?ledgerId=ledger_01';
  pageB._recordReturnState = searchState;
  pageB.handleBack();
  assert.equal(navigatedToUrl, '/pkg-record/record/search?ledgerId=ledger_01');
  assert.deepEqual(app.globalData.pendingRecordSearchState, searchState, '应当恢复搜索状态');
  assert.equal(pageB._recordReturnState, null, '状态恢复后应清空');
  assert.equal(pageB._recordReturnUrl, '');

  // 场景 C: 来源为 TabBar 页面 (如 /pages/account/account)，应当 switchTab 避免 navigateTo 到 Tab 页失败
  resetSpies();
  const pageC = createPage();
  pageC._recordReturnUrl = '/pages/account/account';
  pageC.handleBack();
  assert.equal(switchedTabUrl, '/pages/account/account', 'TabBar 页面必须通过 switchTab 返回');
  assert.equal(navigatedToUrl, '', 'TabBar 页面不得调用 navigateTo');
  assert.equal(pageC._recordReturnUrl, '');

  // 场景 D: 来源为 TabBar 页面 /pages/mine/mine
  resetSpies();
  const pageD = createPage();
  pageD._recordReturnUrl = '/pages/mine/mine';
  pageD.handleBack();
  assert.equal(switchedTabUrl, '/pages/mine/mine');
  assert.equal(navigatedToUrl, '');

  // 场景 E: context 传入 returnUrl（当 _recordReturnUrl 为空时兜底消费）
  resetSpies();
  const pageE = createPage();
  app.globalData.pendingRecordContext = {
    returnUrl: '/pkg-record/calendar/calendar?date=2026-11-18',
  };
  pageE._recordReturnUrl = '';
  pageE.handleBack();
  assert.equal(navigatedToUrl, '/pkg-record/calendar/calendar?date=2026-11-18');
  assert.equal(app.globalData.pendingRecordContext, null, '消费后应清空 pendingRecordContext');

  // 场景 F: 账户明细来源于资产 Tab，先恢复资产 Tab 再打开明细，明细返回不会落回记账分类页
  resetSpies();
  app.globalData.previousTabPath = '/pages/account/account';
  const pageF = createPage();
  pageF._recordReturnUrl = '/pkg-record/account/detail?id=acc_001';
  pageF.handleBack();
  assert.equal(switchedTabUrl, '/pages/account/account');
  assert.equal(navigatedToUrl, '/pkg-record/account/detail?id=acc_001');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 5. 存在草稿且有深层 returnUrl 时，放弃确认后正确 navigateTo 回跳深层页面
test('记账页面 handleBack: 存在草稿且有深层 returnUrl 时，放弃确认后正确 navigateTo 回跳深层页面', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/index/index',
    },
  };
  const editorDef = loadEditorDefinition(app);

  let navigatedToUrl = '';
  let switchedTabUrl = '';
  global.wx = {
    navigateTo: ({ url, success }) => { navigatedToUrl = url; success(); },
    switchTab: ({ url, success }) => { switchedTabUrl = url; success(); },
    navigateBack: () => {},
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '299.00',
      note: '购买设备',
      isEdit: false,
      isSaving: false,
      showAbandonModal: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };
  page._recordReturnUrl = '/pkg-record/account/detail?id=acc_bank_01';

  // 1. 触发 handleBack 应当打开确认弹窗，不立即跳转
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true);
  assert.equal(navigatedToUrl, '');
  assert.equal(switchedTabUrl, '');

  // 2. 取消放弃，依然保留页面与 returnUrl
  page.onCancelAbandon();
  assert.equal(page.data.showAbandonModal, false);
  assert.equal(page._recordReturnUrl, '/pkg-record/account/detail?id=acc_bank_01');

  // 3. 再次触发 handleBack 并确认放弃，应重置表单并 navigateTo 回深层页面
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true);
  page.onConfirmAbandon();
  assert.equal(page.data.showAbandonModal, false);
  assert.equal(page.data.amountStr, '299.00');
  assert.equal(page._resetOnShow, true);
  assert.equal(navigatedToUrl, '/pkg-record/account/detail?id=acc_bank_01', '放弃后应成功 navigateTo 返回深层页面');
  assert.equal(page._recordReturnUrl, '');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 6. 验证 navigateAfterExit 保证 saveRecord 与 handleBack 的退出回跳逻辑一致
test('记账页面 navigateAfterExit: 统一支持 saveRecord 与 handleBack 平滑回跳', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/account/account',
      pendingRecordSearchState: null,
    },
  };
  const editorDef = loadEditorDefinition(app);

  let navigatedToUrl = '';
  let switchedTabUrl = '';
  let navigatedBack = false;

  global.wx = {
    navigateTo: ({ url, success }) => { navigatedToUrl = url; success(); },
    switchTab: ({ url, success }) => { switchedTabUrl = url; success(); },
    navigateBack: () => { navigatedBack = true; },
    getStorageSync: () => undefined,
  };

  const createPage = () => ({
    ...editorDef,
    data: {
      ...editorDef.data,
    },
    setData(patch) { Object.assign(this.data, patch); },
  });

  // 分支 1: 保存成功后有非 Tab returnUrl（如从 record/detail 进入）
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  const page1 = createPage();
  page1._recordReturnUrl = '/pkg-record/record/detail?id=rec_999&ledgerId=led_01';
  page1.navigateAfterExit();
  assert.equal(navigatedToUrl, '/pkg-record/record/detail?id=rec_999&ledgerId=led_01');
  assert.equal(switchedTabUrl, '');
  assert.equal(page1._recordReturnUrl, '');

  // 分支 2: 保存成功后有 TabBar returnUrl
  navigatedToUrl = '';
  switchedTabUrl = '';
  const page2 = createPage();
  page2._recordReturnUrl = '/pages/index/index';
  page2.navigateAfterExit();
  assert.equal(switchedTabUrl, '/pages/index/index');
  assert.equal(navigatedToUrl, '');

  // 分支 3: 保存成功后无 returnUrl 且页面栈为 1，回切到 previousTabPath
  navigatedToUrl = '';
  switchedTabUrl = '';
  const page3 = createPage();
  page3._recordReturnUrl = '';
  page3.navigateAfterExit();
  assert.equal(switchedTabUrl, '/pages/account/account');
  assert.equal(navigatedToUrl, '');

  // 分支 4: 保存成功后无 returnUrl 且页面栈 > 1，调用 navigateBack
  navigatedToUrl = '';
  switchedTabUrl = '';
  navigatedBack = false;
  global.getCurrentPages = () => [{ route: 'pages/index/index' }, { route: 'pages/record/editor' }];
  const page4 = createPage();
  page4._recordReturnUrl = '';
  page4.navigateAfterExit();
  assert.equal(navigatedBack, true);
  assert.equal(switchedTabUrl, '');
  assert.equal(navigatedToUrl, '');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

test('记账退出等待导航成功，失败后仍可继续填写或重试', () => {
  const app = { globalData: { previousTabPath: '/pages/index/index' } };
  const definition = loadEditorDefinition(app);
  const attempts = [];
  global.wx = {
    switchTab: options => attempts.push(options),
    setNavigationBarTitle() {},
    showToast() {},
  };
  global.getCurrentPages = () => [];
  const page = {
    ...definition,
    data: { ...definition.data, entryStep: 'form', amountStr: '18.50' },
    setData(patch) { Object.assign(this.data, patch); },
  };

  try {
    page._recordReturnUrl = '/pages/account/account';
    page.handleBack();
    page.onConfirmAbandon();
    assert.equal(page.data.entryStep, 'form');
    assert.equal(page.data.amountStr, '18.50');
    page.handleBack();
    assert.equal(attempts.length, 1);
    attempts[0].fail({ errMsg: 'navigation failed' });
    assert.equal(page._recordReturnUrl, '/pages/account/account');
    page.handleBack();
    page.onConfirmAbandon();
    assert.equal(attempts.length, 2);
    attempts[1].success();
    assert.equal(page.data.entryStep, 'form');
    page.onShow();
    assert.equal(page.data.entryStep, 'category');
    assert.equal(page.data.amountStr, '0');
  } finally {
    delete global.getCurrentPages;
    delete global.getApp;
    delete global.wx;
  }
});

test('快捷转账立即展示入口账户，查询完成后验证方向且不预填另一侧', async () => {
  const definition = loadEditorDefinition({ globalData: {} });
  let resolveAccounts;
  const accounts = new Promise(resolve => { resolveAccounts = resolve; });
  global.wx = { setNavigationBarTitle() {} };
  const page = {
    ...definition,
    data: { ...definition.data, fromAccount: '上一笔账户', fromAccountId: 'old' },
    setData(patch) { Object.assign(this.data, patch); },
    loadAssetAccountOptions: async () => accounts,
  };

  try {
    const loading = page.startRecordContext({
      type: 'transfer', ledgerId: 'ledger-1', toAccountId: 'credit',
      defaultAccount: '信用卡',
    });
    assert.equal(page.data.entryStep, 'form');
    assert.equal(page.data.fromAccount, '');
    assert.equal(page.data.toAccount, '信用卡');
    assert.equal(page.data.toAccountId, '');
    assert.equal(page.data.transferAccountsState, 'loading');
    resolveAccounts([{ id: 'cash', name: '现金' }, { id: 'credit', name: '信用卡' }]);
    await loading;
    assert.equal(page.data.toAccountId, 'credit');
    assert.equal(page.data.fromAccountId, '');
    assert.equal(page.data.transferAccountsState, 'ready');
  } finally {
    delete global.wx;
    delete global.getApp;
  }
});

test('快捷转账冷启动只请求一次，加载失败可原地重试且可识别不可用账户', async () => {
  const app = { globalData: { pendingRecordContext: {
    type: 'transfer', ledgerId: 'ledger-1', fromAccountId: 'cash',
    defaultAccount: '现金', returnUrl: '/pages/account/account',
  } } };
  const definition = loadEditorDefinition(app);
  let requests = 0;
  global.wx = { setNavigationBarTitle() {} };
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch); },
    async loadAssetAccountOptions() {
      requests++;
      if (requests === 1) throw new Error('offline');
      return [{ id: 'bank', name: '银行卡' }];
    },
  };

  try {
    page.onLoad();
    page.onShow();
    await Promise.resolve();
    assert.equal(requests, 1);
    assert.equal(app.globalData.pendingRecordContext, null);
    assert.equal(page.data.transferAccountsState, 'error');
    assert.equal(page.data.fromAccount, '现金');
    assert.equal(page.data.fromAccountId, '');
    await page.retryQuickTransferAccounts();
    assert.equal(page.data.transferAccountsState, 'unavailable');
    assert.equal(page.data.fromAccount, '');
    assert.equal(page.data.accountOptions[0].id, 'bank');
  } finally {
    delete global.wx;
    delete global.getApp;
  }
});

test('旧入口的账户响应不能覆盖同一账本的快捷转账', async () => {
  const definition = loadEditorDefinition({ globalData: {} });
  const requests = [];
  global.wx = { setNavigationBarTitle() {} };
  const page = {
    ...definition,
    data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch); },
    loadAssetAccountOptions() {
      return new Promise(resolve => requests.push(resolve));
    },
  };

  try {
    const first = page.startRecordContext({ type: 'transfer', ledgerId: 'ledger-1' });
    const quick = page.startRecordContext({
      type: 'transfer', ledgerId: 'ledger-1', fromAccountId: 'cash', defaultAccount: '现金',
    });
    requests[0]([{ id: 'bank', name: '银行卡' }]);
    await first;
    assert.equal(page.data.fromAccount, '现金');
    assert.equal(page.data.fromAccountId, '');
    requests[1]([{ id: 'bank', name: '银行卡' }, { id: 'cash', name: '现金' }]);
    await quick;
    assert.equal(page.data.fromAccountId, 'cash');
    assert.equal(page.data.toAccountId, '');
  } finally {
    delete global.wx;
    delete global.getApp;
  }
});

test('编辑账单选择分类保留草稿，返回编辑不弹放弃，保存仍更新原记录', async () => {
  const invalidations = [];
  const definition = loadEditorDefinition({ globalData: {}, invalidateDashboardCache: id => invalidations.push(id) });
  const calls = []; const tab = [];
  global.wx = { showLoading() {}, hideLoading() {}, showToast() {}, cloud: { callFunction(o) { calls.push(o.data); o.success({ result: { success: true, data: {} } }); } } };
  const original = { id: 'old', name: '餐饮', icon: 'food' };
  const replacement = { id: 'new', name: '交通', icon: 'car' };
  const page = { ...definition, data: { ...definition.data, isEdit: true, entryStep: 'form', recordId: 'record-1', syncVersion: 4, ledgerId: 'ledger-1', recordType: 'expense', selectedCategory: original, amountStr: '123.45', note: '原备注', date: '2025-02-15', time: '12:00:00', selectedAccountId: 'account-1', selectedAccount: '现金', receiptImage: 'cloud://attachment' }, setData(patch) { Object.assign(this.data, patch); }, getTabBar() { return { setData(value) { tab.push(value); } }; }, navigateAfterExit() {} };
  page._recordReturnUrl = '/pkg-record/record/detail?id=record-1';
  page.backToCategories();
  assert.equal(page.data.entryStep, 'category'); assert.equal(page.data.showAbandonModal, false); assert.equal(tab.at(-1).modalHidden, true);
  page.handleBack(); assert.equal(page.data.entryStep, 'form'); assert.equal(page.data.selectedCategory.id, 'old');
  page.backToCategories(); page.switchType({ currentTarget: { dataset: { type: 'income' } } }); assert.equal(page.data.recordType, 'expense');
  page.selectCategory({ currentTarget: { dataset: { category: replacement } } });
  assert.equal(page.data.entryStep, 'form'); assert.equal(page.data.recordId, 'record-1'); assert.equal(page.data.amountStr, '123.45'); assert.equal(page.data.note, '原备注'); assert.equal(page._recordReturnUrl, '/pkg-record/record/detail?id=record-1');
  await page.saveRecord();
  assert.equal(calls[0].route, 'record/update'); assert.equal(calls[0].payload.recordId, 'record-1'); assert.equal(calls[0].payload.syncVersion, 4); assert.equal(calls[0].payload.categoryId, 'new'); assert.equal(calls[0].payload.attachmentUrl, 'cloud://attachment'); assert.deepEqual(invalidations, ['ledger-1']);
});

test('新增记录切换分类保留金额，真正退出仍需要确认', () => {
  const definition = loadEditorDefinition({ globalData: {} });
  const page = { ...definition, data: { ...definition.data, entryStep: 'form', recordType: 'expense', amountStr: '19.90', note: '备注', selectedCategory: { id: 'old' } }, setData(patch) { Object.assign(this.data, patch); } };
  page.backToCategories(); assert.equal(page.data.entryStep, 'category'); assert.equal(page.data.showAbandonModal, false);
  page.selectCategory({ currentTarget: { dataset: { category: { id: 'new' } } } });
  assert.equal(page.data.entryStep, 'form'); assert.equal(page.data.amountStr, '19.90'); assert.equal(page.data.note, '备注');
  page.handleBack(); assert.equal(page.data.showAbandonModal, true);
});

test('新增记录返回分类后可退出或重新选分类，草稿退出需要确认', () => {
  const definition = loadEditorDefinition({ globalData: {} });
  let exits = 0;
  const page = { ...definition, data: { ...definition.data, entryStep: 'form', recordType: 'expense', selectedCategory: { id: 'food' } }, setData(patch) { Object.assign(this.data, patch); }, navigateAfterExit() { exits++; } };
  page.backToCategories();
  page.handleBack();
  assert.equal(exits, 1);
  assert.equal(page.data.entryStep, 'category');

  page.selectCategory({ currentTarget: { dataset: { category: { id: 'food' } } } });
  assert.equal(page.data.entryStep, 'form');
  assert.equal(page.data.selectedCategory.id, 'food');
  page.data.amountStr = '19.90';
  page.backToCategories();
  page.handleBack();
  assert.equal(exits, 1);
  assert.equal(page.data.showAbandonModal, true);
  page.onCancelAbandon();
  assert.equal(page.data.entryStep, 'category');
  page.selectCategory({ currentTarget: { dataset: { category: { id: 'food' } } } });
  assert.equal(page.data.amountStr, '19.90');
  page.backToCategories();
  page.handleBack();
  page.onConfirmAbandon();
  assert.equal(exits, 2);
});

test('分类页不显示继续填写，切换类型后需要重新选择分类', () => {
  const definition = loadEditorDefinition({ globalData: {} });
  const page = { ...definition, data: { ...definition.data, entryStep: 'form', recordType: 'expense', selectedCategory: { id: 'food' } }, setData(patch) { Object.assign(this.data, patch); }, initCategories() {} };
  page.backToCategories();
  page.switchType({ currentTarget: { dataset: { type: 'income' } } });
  assert.equal(page.data.categoryReturnToForm, false);
  assert.equal(page.data.entryStep, 'category');
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxml'), 'utf8');
  assert.doesNotMatch(wxml, /continueRecord|category-continue/);
});

test('编辑分类界面只展示当前收支类型，不提供更改交易类型入口', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxml'), 'utf8');
  assert.match(wxml, /class="segment-pill" wx:if="\{\{!isEdit\}\}"/);
  assert.match(wxml, /编辑\{\{recordType === 'income' \? '收入' : \(recordType === 'transfer' \? '转账' : '支出'\)\}\}/);
});

test('从分类管理返回时，新增草稿的预选日期与备注不被刷新为今天', () => {
  const definition = loadEditorDefinition({ globalData: {} });
  const calls = [];
  const page = { ...definition, data: { ...definition.data, isEdit: false, entryStep: 'category', categoryReturnToForm: true, ledgerId: 'ledger-1', recordType: 'income', date: '2024-01-02', displayDate: '2024-01-02', amountStr: '0', note: '待保存备注' }, setData(patch) { Object.assign(this.data, patch); }, fetchCustomCategories(ledgerId, type) { calls.push([ledgerId, type]); } };
  page._returningFromCategories = true;
  page.onShow();
  assert.deepEqual(calls, [['ledger-1', 'income']]); assert.equal(page.data.date, '2024-01-02'); assert.equal(page.data.note, '待保存备注'); assert.equal(page.data.categoryReturnToForm, true);
});

test('保存中不可切换分类或收支类型', () => {
  const definition = loadEditorDefinition({ globalData: {} });
  const page = { ...definition, data: { ...definition.data, entryStep: 'form', recordType: 'expense', isSaving: true }, setData(patch) { Object.assign(this.data, patch); } };
  page.backToCategories(); page.selectCategory({ currentTarget: { dataset: { category: { id: 'x' } } } }); page.switchType({ currentTarget: { dataset: { type: 'income' } } });
  assert.equal(page.data.entryStep, 'form'); assert.equal(page.data.recordType, 'expense'); assert.equal(page.data.selectedCategory.id, undefined);
});

test('明细首页 -> 账单详情 -> 编辑账单 -> 返回详情 -> 再返回应回到明细首页而非分类页', () => {
  const app = { globalData: { previousTabPath: '', pendingRecordContext: null } };
  const calls = [];

  global.getApp = () => app;
  global.wx = {
    switchTab({ url, success }) { calls.push(['switchTab', url]); if (success) success(); },
    navigateTo({ url, success }) { calls.push(['navigateTo', url]); if (success) success(); },
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/index/index' }, { route: 'pkg-record/record/detail' }];

  let detailDef;
  global.Page = (val) => { detailDef = val; };
  delete require.cache[require.resolve('../miniprogram/pkg-record/record/detail')];
  require('../miniprogram/pkg-record/record/detail');
  delete global.Page;

  const detailPage = {
    ...detailDef,
    data: { ...detailDef.data, ledgerId: 'ledger_1', record: { id: 'rec_1', ledgerId: 'ledger_1', canEdit: true } },
    setData(patch) { Object.assign(this.data, patch); },
  };

  detailPage.onEditTap();
  assert.equal(app.globalData.previousTabPath, '/pages/index/index');
  assert.equal(app.globalData.pendingRecordContext.returnTab, '/pages/index/index');
  assert.equal(app.globalData.pendingRecordContext.returnUrl, '/pkg-record/record/detail?id=rec_1&ledgerId=ledger_1');
  assert.deepEqual(calls, [['navigateTo', '/pkg-record/record/editor']]);

  calls.length = 0;
  const editorDef = loadEditorDefinition(app);
  const editorPage = {
    ...editorDef,
    data: { ...editorDef.data, isEdit: true, entryStep: 'form', isSaving: false },
    setData(patch) { Object.assign(this.data, patch); },
  };
  editorPage._recordReturnUrl = app.globalData.pendingRecordContext.returnUrl;
  editorPage._recordReturnTab = app.globalData.pendingRecordContext.returnTab;
  app.globalData.pendingRecordContext = null;

  editorPage.navigateAfterExit();
  assert.deepEqual(calls, [
    ['switchTab', '/pages/index/index'],
    ['navigateTo', '/pkg-record/record/detail?id=rec_1&ledgerId=ledger_1'],
  ]);

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 7. 问题 5 回归测试：编辑模式未改动直接返回不弹窗，改动任意字段返回弹窗，新建模式草稿保护不受破坏
test('编辑模式初始化完成且未做实质修改时，直接返回不弹放弃确认框（含进出分类页、加载失败、转账编辑）', async (t) => {
  const Module = require('node:module');
  const editorPath = require.resolve('../miniprogram/pages/record/editor');
  const prevPage = global.Page;
  const prevGetApp = global.getApp;
  const prevWx = global.wx;
  const prevGetCurrentPages = global.getCurrentPages;
  const originalLoad = Module._load;

  const navCalls = [];
  const app = {
    globalData: {
      currentLedger: { _id: 'ledger_edit_1', name: '日常账本' },
      previousTabPath: '/pages/index/index',
      pendingRecordContext: null,
    },
  };

  let mockRecord = {
    _id: 'rec_edit_clean',
    ledgerId: 'ledger_edit_1',
    type: 'expense',
    amount: 68.5,
    categoryId: 'cat_food',
    categoryName: '餐饮',
    categoryIcon: 'category-food',
    accountId: 'acc_wx',
    account: '微信零钱',
    date: '2026-11-20',
    time: '12:30:00',
    note: '工作日午餐',
    attachmentUrl: 'cloud://receipt-1.jpg',
    tagIds: ['tag_1'],
    tags: ['聚会'],
    syncVersion: 3,
  };
  let failRecordGet = false;

  let editorDef;
  global.Page = (def) => { editorDef = def; };
  global.getApp = () => app;
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  global.wx = {
    getStorageSync: () => undefined,
    setStorageSync() {},
    setNavigationBarTitle() {},
    showToast() {},
    switchTab({ url, success }) { navCalls.push(['switchTab', url]); if (success) success(); },
    navigateTo({ url, success }) { navCalls.push(['navigateTo', url]); if (success) success(); },
    navigateBack({ success } = {}) { navCalls.push(['navigateBack']); if (success) success(); },
  };

  Module._load = function (request, parent) {
    if (parent && parent.filename === editorPath && request === '../../utils/cloud') {
      return {
        callCloud: async (route) => {
          if (route === 'record/get') {
            if (failRecordGet) throw new Error('network error');
            return { record: mockRecord };
          }
          if (route === 'asset/accounts/get') {
            return {
              accounts: [
                { id: 'acc_wx', name: '微信零钱', typeKey: 'wechat' },
                { id: 'acc_bank', name: '招行储蓄卡', typeKey: 'debit' },
              ],
            };
          }
          if (route === 'category/list') {
            return {
              categories: [
                { _id: 'cat_food', name: '餐饮', icon: 'category-food', type: 'expense', sort: 1 },
                { _id: 'cat_car', name: '交通', icon: 'category-transport', type: 'expense', sort: 2 },
              ],
            };
          }
          if (route === 'tag/list') {
            return {
              tags: [
                { _id: 'tag_1', name: '聚会', color: '#FF7D00' },
                { _id: 'tag_2', name: '外卖', color: '#10B981' },
              ],
            };
          }
          return {};
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = originalLoad;
    delete require.cache[editorPath];
    if (prevPage === undefined) delete global.Page; else global.Page = prevPage;
    if (prevGetApp === undefined) delete global.getApp; else global.getApp = prevGetApp;
    if (prevWx === undefined) delete global.wx; else global.wx = prevWx;
    if (prevGetCurrentPages === undefined) delete global.getCurrentPages; else global.getCurrentPages = prevGetCurrentPages;
  });

  delete require.cache[editorPath];
  require(editorPath);

  const createPage = () => ({
    ...editorDef,
    data: structuredClone(editorDef.data),
    setData(patch) { Object.assign(this.data, patch); },
    getTabBar() { return { setData() {} }; },
  });

  // 1. 普通支出编辑加载完成后，不做任何改动直接返回 -> 不弹放弃确认，直接回详情
  const page = createPage();
  await page.startRecordContext({
    id: 'rec_edit_clean',
    ledgerId: 'ledger_edit_1',
    returnTab: '/pages/index/index',
    returnUrl: '/pkg-record/record/detail?id=rec_edit_clean&ledgerId=ledger_edit_1',
  });
  assert.equal(page.data.isEdit, true);
  assert.equal(page.data.editLoading, false);
  assert.equal(page.hasUnsavedDraft(), false, '刚加载完成的编辑记录不应判定为有未保存草稿');

  // 进入分类页再点返回（不改分类）-> 回到编辑表单，仍无草稿
  page.backToCategories();
  assert.equal(page.data.entryStep, 'category');
  page.handleBack();
  assert.equal(page.data.entryStep, 'form');
  assert.equal(page.data.showAbandonModal, false);
  assert.equal(navCalls.length, 0);

  // 进入分类页并再次点选同一分类 -> 回到编辑表单，仍无草稿
  page.backToCategories();
  page.selectCategory({ currentTarget: { dataset: { category: { id: 'cat_food', name: '餐饮', icon: 'category-food' } } } });
  assert.equal(page.hasUnsavedDraft(), false);

  // 在编辑表单点返回 -> 不弹放弃确认，直接跳回账单详情
  page.handleBack();
  assert.equal(page.data.showAbandonModal, false, '未改动时点击返回不应弹出放弃确认框');
  assert.deepEqual(navCalls, [
    ['switchTab', '/pages/index/index'],
    ['navigateTo', '/pkg-record/record/detail?id=rec_edit_clean&ledgerId=ledger_edit_1'],
  ]);

  // 2. 编辑加载失败时点击返回 -> 不弹放弃确认，直接离开
  navCalls.length = 0;
  failRecordGet = true;
  const errPage = createPage();
  await errPage.startRecordContext({
    id: 'rec_edit_clean',
    ledgerId: 'ledger_edit_1',
    returnTab: '/pages/index/index',
    returnUrl: '/pkg-record/record/detail?id=rec_edit_clean&ledgerId=ledger_edit_1',
  });
  assert.ok(errPage.data.editLoadError);
  assert.equal(errPage.hasUnsavedDraft(), false);
  errPage.handleBack();
  assert.equal(errPage.data.showAbandonModal, false);
  assert.equal(navCalls.length, 2);

  // 3. 转账记录编辑加载完成后未改动 -> 直接返回不弹窗
  failRecordGet = false;
  navCalls.length = 0;
  mockRecord = {
    _id: 'rec_trf_clean',
    ledgerId: 'ledger_edit_1',
    type: 'transfer',
    amount: 500,
    accountId: 'acc_bank',
    account: '招行储蓄卡',
    toAccountId: 'acc_wx',
    toAccount: '微信零钱',
    date: '2026-11-20',
    note: '零钱充值',
    syncVersion: 1,
  };
  const trfPage = createPage();
  await trfPage.startRecordContext({
    id: 'rec_trf_clean',
    ledgerId: 'ledger_edit_1',
    returnTab: '/pages/index/index',
    returnUrl: '/pkg-record/record/detail?id=rec_trf_clean&ledgerId=ledger_edit_1',
  });
  assert.equal(trfPage.hasUnsavedDraft(), false);
  trfPage.handleBack();
  assert.equal(trfPage.data.showAbandonModal, false);
  assert.equal(navCalls.length, 2);
});

test('编辑模式改动任意字段后返回弹出放弃确认框，还原为原值后不再弹窗，新建模式草稿保护正常', async (t) => {
  const Module = require('node:module');
  const editorPath = require.resolve('../miniprogram/pages/record/editor');
  const prevPage = global.Page;
  const prevGetApp = global.getApp;
  const prevWx = global.wx;
  const prevGetCurrentPages = global.getCurrentPages;
  const originalLoad = Module._load;

  const app = {
    globalData: {
      currentLedger: { _id: 'ledger_edit_2', name: '日常账本' },
      previousTabPath: '/pages/index/index',
      pendingRecordContext: null,
    },
    invalidateDashboardCache() {},
  };

  let editorDef;
  global.Page = (def) => { editorDef = def; };
  global.getApp = () => app;
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  global.wx = {
    getStorageSync: () => undefined,
    setStorageSync() {},
    setNavigationBarTitle() {},
    showLoading() {},
    hideLoading() {},
    showToast() {},
    switchTab({ success }) { if (success) success(); },
    navigateTo({ success }) { if (success) success(); },
    chooseMedia({ success }) { success({ tempFiles: [{ tempFilePath: 'wxfile://new-receipt.jpg' }] }); },
  };

  Module._load = function (request, parent) {
    if (parent && parent.filename === editorPath && request === '../../utils/cloud') {
      return {
        callCloud: async (route) => {
          if (route === 'record/get') {
            return {
              record: {
                _id: 'rec_edit_dirty',
                ledgerId: 'ledger_edit_2',
                type: 'expense',
                amount: 68.5,
                categoryId: 'cat_food',
                categoryName: '餐饮',
                categoryIcon: 'category-food',
                accountId: 'acc_wx',
                account: '微信零钱',
                date: '2026-11-20',
                time: '12:30:00',
                note: '原备注',
                attachmentUrl: 'cloud://old-receipt.jpg',
                tagIds: ['tag_1'],
                tags: ['聚会'],
                syncVersion: 2,
              },
            };
          }
          if (route === 'asset/accounts/get') {
            return {
              accounts: [
                { id: 'acc_wx', name: '微信零钱', typeKey: 'wechat' },
                { id: 'acc_bank', name: '招行储蓄卡', typeKey: 'debit' },
              ],
            };
          }
          if (route === 'category/list') {
            return {
              categories: [
                { _id: 'cat_food', name: '餐饮', icon: 'category-food', type: 'expense', sort: 1 },
                { _id: 'cat_car', name: '交通', icon: 'category-transport', type: 'expense', sort: 2 },
              ],
            };
          }
          if (route === 'tag/list') {
            return {
              tags: [
                { _id: 'tag_1', name: '聚会', color: '#FF7D00' },
                { _id: 'tag_2', name: '外卖', color: '#10B981' },
              ],
            };
          }
          return {};
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  t.after(() => {
    Module._load = originalLoad;
    delete require.cache[editorPath];
    if (prevPage === undefined) delete global.Page; else global.Page = prevPage;
    if (prevGetApp === undefined) delete global.getApp; else global.getApp = prevGetApp;
    if (prevWx === undefined) delete global.wx; else global.wx = prevWx;
    if (prevGetCurrentPages === undefined) delete global.getCurrentPages; else global.getCurrentPages = prevGetCurrentPages;
  });

  delete require.cache[editorPath];
  require(editorPath);

  const loadEditPage = async () => {
    const p = {
      ...editorDef,
      data: structuredClone(editorDef.data),
      setData(patch) { Object.assign(this.data, patch); },
      getTabBar() { return { setData() {} }; },
    };
    await p.startRecordContext({ id: 'rec_edit_dirty', ledgerId: 'ledger_edit_2' });
    assert.equal(p.hasUnsavedDraft(), false);
    return p;
  };

  // 1. 修改金额（退格 / 输入）触发确认，还原为原金额恢复干净
  const pAmount = await loadEditPage();
  pAmount.onBackspace(); // '68.5' -> '68.'
  assert.equal(pAmount.hasUnsavedDraft(), true, '退格修改金额后应识别为脏草稿');
  pAmount.handleBack();
  assert.equal(pAmount.data.showAbandonModal, true);
  pAmount.onCancelAbandon();
  pAmount.onKeyTap({ currentTarget: { dataset: { key: '5' } } }); // '68.' -> '68.5'
  assert.equal(pAmount.hasUnsavedDraft(), false, '恢复为原始金额后不应再误报脏草稿');

  // 2. 修改分类触发确认
  const pCat = await loadEditPage();
  pCat.backToCategories();
  pCat.selectCategory({ currentTarget: { dataset: { category: { id: 'cat_car', name: '交通', icon: 'category-transport' } } } });
  assert.equal(pCat.hasUnsavedDraft(), true);
  pCat.handleBack();
  assert.equal(pCat.data.showAbandonModal, true);

  // 3. 修改账户触发确认
  const pAcc = await loadEditPage();
  pAcc.data.pickingAccountTarget = 'normal';
  pAcc.onAccountSelected({ currentTarget: { dataset: { account: { id: 'acc_bank', name: '招行储蓄卡' }, name: '招行储蓄卡' } } });
  assert.equal(pAcc.hasUnsavedDraft(), true);
  pAcc.handleBack();
  assert.equal(pAcc.data.showAbandonModal, true);

  // 4. 修改日期触发确认
  const pDate = await loadEditPage();
  pDate.onDateChange({ detail: { value: '2026-11-19' } });
  assert.equal(pDate.hasUnsavedDraft(), true);
  pDate.handleBack();
  assert.equal(pDate.data.showAbandonModal, true);

  // 5. 修改备注触发确认
  const pNote = await loadEditPage();
  pNote.onNoteInput({ detail: { value: '修改后的备注' } });
  assert.equal(pNote.hasUnsavedDraft(), true);
  pNote.handleBack();
  assert.equal(pNote.data.showAbandonModal, true);

  // 6. 移除/更换凭证触发确认
  const pReceipt = await loadEditPage();
  pReceipt.removeReceipt();
  assert.equal(pReceipt.hasUnsavedDraft(), true);
  pReceipt.handleBack();
  assert.equal(pReceipt.data.showAbandonModal, true);

  // 7. 增删标签触发确认，撤销后恢复干净
  const pTag = await loadEditPage();
  pTag.toggleTag({ currentTarget: { dataset: { id: 'tag_2' } } });
  assert.equal(pTag.hasUnsavedDraft(), true);
  pTag.handleBack();
  assert.equal(pTag.data.showAbandonModal, true);
  pTag.onCancelAbandon();
  pTag.toggleTag({ currentTarget: { dataset: { id: 'tag_2' } } });
  assert.equal(pTag.hasUnsavedDraft(), false);

  // 8. 新建模式草稿保护正常（无输入直接退出，输入标签/金额/备注后弹窗保护）
  const pNew = {
    ...editorDef,
    data: structuredClone(editorDef.data),
    setData(patch) { Object.assign(this.data, patch); },
    getTabBar() { return { setData() {} }; },
  };
  await pNew.startRecordContext({ type: 'expense', ledgerId: 'ledger_edit_2' });
  assert.equal(pNew.hasUnsavedDraft(), false);
  pNew.toggleTag({ currentTarget: { dataset: { id: 'tag_1' } } });
  assert.equal(pNew.hasUnsavedDraft(), true);
  pNew.handleBack();
  assert.equal(pNew.data.showAbandonModal, true);
});
