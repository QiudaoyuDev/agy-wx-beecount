const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadPageDef(relPath, appMock, wxMock) {
  const prevApp = global.getApp;
  const prevWx = global.wx;
  const prevPage = global.Page;
  let def;
  global.getApp = () => appMock;
  global.wx = wxMock;
  global.Page = (val) => { def = val; };
  const resolved = require.resolve(relPath);
  delete require.cache[resolved];
  require(resolved);
  global.Page = prevPage;
  return {
    def,
    restore() {
      global.getApp = prevApp;
      global.wx = prevWx;
      global.Page = prevPage;
    },
  };
}

function createPageInstance(def, overrides = {}) {
  const instance = {
    ...def,
    data: structuredClone(def.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
    ...overrides,
  };
  return instance;
}

test('WXML/WXSS 结构：returningToAccountDetail 优先于骨架与资产列表渲染，保留主题与动效降级', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/account/account.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/account/account.wxss'), 'utf8');

  const transitionIdx = wxml.indexOf('wx:if="{{returningToAccountDetail}}"');
  const skeletonIdx = wxml.indexOf('wx:elif="{{loading}}"');
  const listIdx = wxml.indexOf('<view class="asset-overview-section">');
  assert.ok(transitionIdx > 0, '应存在 returningToAccountDetail 过渡分支');
  assert.ok(skeletonIdx > transitionIdx, '骨架屏应作为 wx:elif 位于过渡层之后');
  assert.ok(listIdx > skeletonIdx, '资产列表主体必须在过渡层之外，过渡期间不渲染');

  assert.match(wxml, /class="detail-return-transition[\s\S]*?role="status"[\s\S]*?aria-live="polite"/);
  assert.match(wxml, /<bee-loading[\s\S]*?variant="block"[\s\S]*?appearance-style="\{\{appearance\.style\}\}"[\s\S]*?animation-enabled="\{\{appearance\.animationEnabled && appearanceVisible\}\}"/);
  assert.match(wxml, /bindtap="onCancelDetailReturnTransition"/);

  assert.match(wxss, /\.detail-return-transition\s*\{/);
  assert.match(wxss, /\.detail-return-transition--still\s+\.detail-return-transition__body\s*\{/);
  assert.match(wxss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(wxss, /\.detail-return-fallback-btn\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\)/);
});

test('资产页过渡态在切 Tab 前完成就绪，onShow 保持遮罩不触发列表加载，detail onReady 静默恢复', () => {
  const appMock = {
    globalData: {
      openid: 'user-1',
      currentLedger: { _id: 'ledger-1', type: 'personal' },
      safeAreaInsets: { bottom: 0 },
    },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const titles = [];
  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: () => {},
    switchTab: () => {},
    navigateTo: () => {},
  };

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  const detLoader = loadPageDef('../miniprogram/pkg-record/account/detail.js', appMock, wxMock);
  try {
    const tabBar = { data: { selected: 3, modalHidden: false }, setData(p) { Object.assign(this.data, p); } };
    let loadAccountsCalls = 0;
    const accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadAccountsCalls += 1; return true; },
    });
    const detailPage = createPageInstance(detLoader.def, {
      loadAccountInfo: async () => {},
      loadAccountTransactions: async () => {},
    });

    // 1. 资产页已挂载并注册 host
    accountPage.onLoad();
    assert.equal(appMock.globalData._accountDetailReturnHost, accountPage);
    loadAccountsCalls = 0;

    // 2. 发起返回账户明细过渡
    const handoff = {
      token: 'acc_ret_test_1',
      targetUrl: '/pkg-record/account/detail?id=acc-1&name=%E6%8B%9B%E8%A1%8C%E5%8D%A1',
      accountName: '招行卡',
      createdAt: Date.now(),
    };
    appMock.globalData.pendingAccountDetailReturn = handoff;

    let readyCalledBeforeSwitch = false;
    accountPage.prepareDetailReturnTransition(handoff, () => {
      assert.equal(accountPage.data.returningToAccountDetail, true, '切 Tab 前资产页必须已切入过渡态');
      assert.equal(accountPage.data.returningAccountName, '招行卡');
      assert.equal(tabBar.data.modalHidden, true, '切 Tab 前 TabBar 必须已隐藏');
      readyCalledBeforeSwitch = true;
    });
    assert.equal(readyCalledBeforeSwitch, true);

    // 3. switchTab 触发资产页 onShow：继续遮罩、不重置 TabBar、不拉取资产列表、标题平滑为明细
    accountPage.onShow();
    assert.equal(accountPage.data.returningToAccountDetail, true);
    assert.equal(tabBar.data.modalHidden, true);
    assert.equal(loadAccountsCalls, 0, '过渡期间不应触发资产列表刷新');
    assert.equal(titles.at(-1), '招行卡 · 账户明细');

    // 4. navigateTo 打开账户明细：detail onLoad 立即消费 pending，onReady 静默恢复资产页且不覆盖 detail 标题
    detailPage.onLoad({ id: 'acc-1', name: encodeURIComponent('招行卡') });
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null, 'detail onLoad 应立即消费 pending 防止快速返回误触发');
    assert.equal(accountPage.data.returningToAccountDetail, true, 'detail onReady 前资产页保持过渡态');

    const titleCountBeforeReady = titles.length;
    detailPage.onReady();
    assert.equal(accountPage.data.returningToAccountDetail, false, 'detail onReady 后资产页应在后台恢复正常列表');
    assert.equal(tabBar.data.modalHidden, false, 'detail onReady 后恢复 TabBar 状态');
    assert.equal(titles.length, titleCountBeforeReady, 'detail onReady 不得覆盖当前明细页导航栏标题');

    // 5. 稍后用户从账户明细原生返回资产页：恢复「资产」标题并正常刷新数据
    accountPage.onShow();
    assert.equal(accountPage.data.returningToAccountDetail, false);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(titles.at(-1), '资产');
    assert.equal(loadAccountsCalls, 1);

    accountPage.onUnload();
    assert.equal(appMock.globalData._accountDetailReturnHost, null);
  } finally {
    detLoader.restore();
    accLoader.restore();
  }
});

test('快速返回兜底：用户在 detail onReady 之前就返回资产页，account onShow 立即解除遮罩不卡死', () => {
  const appMock = {
    globalData: { openid: 'u1', currentLedger: { _id: 'l1' }, safeAreaInsets: { bottom: 0 } },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const titles = [];
  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: () => {},
  };

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  const detLoader = loadPageDef('../miniprogram/pkg-record/account/detail.js', appMock, wxMock);
  try {
    const tabBar = { data: { selected: 3, modalHidden: false }, setData(p) { Object.assign(this.data, p); } };
    let loadCalls = 0;
    const accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadCalls += 1; return true; },
    });
    const detailPage = createPageInstance(detLoader.def, {
      loadAccountInfo: async () => {},
      loadAccountTransactions: async () => {},
    });

    accountPage.onLoad();
    loadCalls = 0;
    const handoff = { token: 'fast_back_1', targetUrl: '/pkg-record/account/detail?id=a1', accountName: '微信', createdAt: Date.now() };
    appMock.globalData.pendingAccountDetailReturn = handoff;
    accountPage.prepareDetailReturnTransition(handoff);
    accountPage.onShow();
    detailPage.onLoad({ id: 'a1', name: encodeURIComponent('微信') });

    // 未执行 detailPage.onReady() 直接返回资产页
    accountPage.onShow();
    assert.equal(accountPage.data.returningToAccountDetail, false);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(titles.at(-1), '资产');
    assert.equal(loadCalls, 1);

    accountPage.onUnload();
  } finally {
    detLoader.restore();
    accLoader.restore();
  }
});

test('超时兜底与手动恢复：1.5s 展示查看资产列表入口，3.5s 看门狗自动恢复且不卡死', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const appMock = {
    globalData: { openid: 'u1', currentLedger: { _id: 'l1' }, safeAreaInsets: { bottom: 0 } },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const titles = [];
  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: () => {},
  };

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  try {
    const tabBar = { data: { modalHidden: false }, setData(p) { Object.assign(this.data, p); } };
    let loadCalls = 0;
    const accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadCalls += 1; return true; },
    });

    accountPage.onLoad();
    loadCalls = 0;

    // 场景 A：3.5s 看门狗自动恢复
    const handoffA = { token: 'watchdog_1', targetUrl: '/pkg-record/account/detail?id=a1', accountName: '现金', createdAt: Date.now() };
    appMock.globalData.pendingAccountDetailReturn = handoffA;
    accountPage.prepareDetailReturnTransition(handoffA);
    accountPage.onShow();
    assert.equal(accountPage.data.returningToAccountDetail, true);
    assert.equal(accountPage.data.returningToAccountDetailSlow, false);

    t.mock.timers.tick(1500);
    assert.equal(accountPage.data.returningToAccountDetailSlow, true, '1500ms 后应展示手动恢复入口');

    t.mock.timers.tick(2000);
    assert.equal(accountPage.data.returningToAccountDetail, false, '3500ms 后看门狗应自动恢复资产页');
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(titles.at(-1), '资产');
    assert.equal(loadCalls, 1);

    // 场景 B：用户在 1.5s 后主动点击“查看资产列表”恢复
    const handoffB = { token: 'manual_1', targetUrl: '/pkg-record/account/detail?id=a2', accountName: '支付宝', createdAt: Date.now() };
    appMock.globalData.pendingAccountDetailReturn = handoffB;
    accountPage.prepareDetailReturnTransition(handoffB);
    accountPage.onShow();
    t.mock.timers.tick(1500);
    assert.equal(accountPage.data.returningToAccountDetailSlow, true);
    accountPage.onCancelDetailReturnTransition();
    assert.equal(accountPage.data.returningToAccountDetail, false);
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(loadCalls, 2);

    accountPage.onUnload();
  } finally {
    accLoader.restore();
  }
});

test('过期 handoff 不会在正常切回资产 Tab 时误触过渡遮罩，冷启动有效 handoff 兜底恢复时同步 ledgerId/isOwner', () => {
  const appMock = {
    globalData: {
      openid: 'u1',
      currentLedger: { _id: 'l-shared-1', type: 'shared', role: 'member' },
      safeAreaInsets: { bottom: 0 },
    },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: () => {},
    showToast: () => {},
  };

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  try {
    const tabBar = { data: { modalHidden: false }, setData(p) { Object.assign(this.data, p); } };
    let loadCalls = 0;
    let ledgerAtReload = '';
    let ownerAtReload = null;
    const coldPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async function () {
        loadCalls += 1;
        ledgerAtReload = this.data.ledgerId;
        ownerAtReload = this.data.isOwner;
        return true;
      },
    });

    // 冷启动时已有未过期 handoff：onLoad 直接进入过渡态，跳过 initLedgerAndLoad
    appMock.globalData.pendingAccountDetailReturn = {
      token: 'cold_1',
      targetUrl: '/pkg-record/account/detail?id=a1',
      accountName: '储蓄卡',
      createdAt: Date.now(),
    };
    coldPage.onLoad();
    assert.equal(coldPage.data.returningToAccountDetail, true);
    assert.equal(tabBar.data.modalHidden, true);
    assert.equal(loadCalls, 0);
    assert.equal(coldPage.data.ledgerId, '');

    // 异常/超时触发 reload 兜底恢复：应先同步 currentLedger 的 ledgerId/isOwner 再调用 loadAccounts
    coldPage.clearDetailReturnTransition({ token: 'cold_1', reload: true });
    assert.equal(coldPage.data.returningToAccountDetail, false);
    assert.equal(loadCalls, 1);
    assert.equal(ledgerAtReload, 'l-shared-1');
    assert.equal(ownerAtReload, false);

    // 过期 handoff（>5s）：自动丢弃并正常加载资产列表
    appMock.globalData.pendingAccountDetailReturn = {
      token: 'stale_1',
      targetUrl: '/pkg-record/account/detail?id=a1',
      accountName: '旧卡',
      createdAt: Date.now() - 8000,
    };
    coldPage.onShow();
    assert.equal(coldPage.data.returningToAccountDetail, false);
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null);
    assert.equal(loadCalls, 2);

    coldPage.onUnload();
  } finally {
    accLoader.restore();
  }
});

test('端到端闭环（记一笔 & 快捷转账）：detail -> editor -> 直接返回，切 Tab 前已遮罩且全程不闪现资产列表', () => {
  const appMock = {
    globalData: {
      openid: 'u-e2e',
      currentLedger: { _id: 'ledger-e2e', type: 'personal' },
      safeAreaInsets: { bottom: 0 },
      previousTabPath: '',
      pendingRecordContext: null,
    },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const events = [];
  const titles = [];
  let accountPage;
  let detailPage;
  const tabBar = { data: { selected: 3, modalHidden: false }, setData(p) { Object.assign(this.data, p); } };

  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: () => {},
    switchTab: ({ url, success, complete }) => {
      events.push(['switchTab', url, accountPage ? accountPage.data.returningToAccountDetail : null, tabBar.data.modalHidden]);
      if (url === '/pages/account/account' && accountPage) {
        accountPage.onShow();
      }
      if (success) success();
      if (complete) complete();
    },
    navigateTo: ({ url, success }) => {
      events.push(['navigateTo', url, accountPage ? accountPage.data.returningToAccountDetail : null]);
      if (url.startsWith('/pkg-record/account/detail') && detailPage) {
        const query = url.split('?')[1] || '';
        const params = Object.fromEntries(query.split('&').filter(Boolean).map((kv) => kv.split('=')));
        detailPage.onLoad(params);
      }
      if (success) success();
    },
  };

  const prevGetCurrentPages = global.getCurrentPages;
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  const detLoader = loadPageDef('../miniprogram/pkg-record/account/detail.js', appMock, wxMock);
  const edLoader = loadPageDef('../miniprogram/pages/record/editor.js', appMock, wxMock);

  try {
    let loadAccountsCalls = 0;
    accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadAccountsCalls += 1; return true; },
    });
    detailPage = createPageInstance(detLoader.def, {
      loadAccountInfo: async () => {},
      loadAccountTransactions: async () => {},
    });
    detailPage.data.accountId = 'acc-cmb';
    detailPage.data.accountName = '招行储蓄卡';
    detailPage.data.ledgerId = 'ledger-e2e';
    detailPage.data.account = { id: 'acc-cmb', name: '招行储蓄卡', typeKey: 'debit', isLiability: false };

    const editorPage = createPageInstance(edLoader.def, {
      fetchAssetAccounts: async () => {},
      fetchCustomCategories: async () => {},
      fetchTags: async () => {},
      loadAssetAccountOptions: async () => [{ id: 'acc-cmb', name: '招行储蓄卡' }],
    });

    // 资产页已加载
    accountPage.onLoad();
    loadAccountsCalls = 0;

    // 链路 1：账户明细 -> 记一笔 -> 直接返回
    detailPage.onAddTransaction();
    editorPage.consumePendingRecordContext();
    events.length = 0;

    editorPage.handleBack();
    assert.deepEqual(events[0], ['switchTab', '/pages/account/account', true, true], '记一笔返回切 Tab 瞬间资产页必须已处于遮罩且 TabBar 隐藏');
    assert.equal(events[1][0], 'navigateTo');
    assert.match(events[1][1], /^\/pkg-record\/account\/detail\?id=acc-cmb/);
    assert.equal(loadAccountsCalls, 0, '过渡态期间不得拉取资产列表');
    assert.equal(titles.at(-1), '招行储蓄卡 · 账户明细');

    // 明细页就绪后后台解除过渡态，再从明细页原生返回资产页
    detailPage.onReady();
    assert.equal(accountPage.data.returningToAccountDetail, false);
    assert.equal(tabBar.data.modalHidden, false);
    accountPage.onShow();
    assert.equal(titles.at(-1), '资产');
    assert.equal(loadAccountsCalls, 1);

    // 链路 2：账户明细 -> 快捷转账 -> 直接返回
    loadAccountsCalls = 0;
    detailPage.onTransferTransaction();
    editorPage.consumePendingRecordContext();
    events.length = 0;

    editorPage.handleBack();
    assert.deepEqual(events[0], ['switchTab', '/pages/account/account', true, true], '快捷转账返回切 Tab 瞬间资产页必须已处于遮罩且 TabBar 隐藏');
    assert.equal(events[1][0], 'navigateTo');
    assert.match(events[1][1], /^\/pkg-record\/account\/detail\?id=acc-cmb/);
    assert.equal(loadAccountsCalls, 0);

    detailPage.onReady();
    assert.equal(accountPage.data.returningToAccountDetail, false);

    // 链路 3：在 editor 内直接点底部“资产”Tab，不应触发账户明细过渡遮罩
    detailPage.onAddTransaction();
    editorPage.consumePendingRecordContext();
    events.length = 0;
    loadAccountsCalls = 0;

    editorPage.navigateAfterExit('/pages/account/account');
    assert.deepEqual(events[0], ['switchTab', '/pages/account/account', false, false], '直接切到资产 Tab 不应启用明细返回遮罩');
    assert.equal(events.length, 1);
    assert.equal(loadAccountsCalls, 1);

    accountPage.onUnload();
  } finally {
    global.getCurrentPages = prevGetCurrentPages;
    edLoader.restore();
    detLoader.restore();
    accLoader.restore();
  }
});

test('端到端异常兜底：navigateTo 失败或 switchTab 失败时立即解除遮罩并恢复可操作状态', () => {
  const appMock = {
    globalData: {
      openid: 'u-err',
      currentLedger: { _id: 'ledger-err', type: 'personal' },
      safeAreaInsets: { bottom: 0 },
      previousTabPath: '/pages/account/account',
      pendingRecordContext: null,
    },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };
  const titles = [];
  const toasts = [];
  let failMode = 'navigateTo';
  let accountPage;
  const tabBar = { data: { selected: 3, modalHidden: false }, setData(p) { Object.assign(this.data, p); } };

  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: (opts) => toasts.push(opts.title),
    switchTab: ({ url, success, fail }) => {
      if (failMode === 'switchTab') {
        if (fail) fail(new Error('switchTab failed'));
        return;
      }
      if (url === '/pages/account/account' && accountPage) accountPage.onShow();
      if (success) success();
    },
    navigateTo: ({ fail }) => {
      if (fail) fail(new Error('navigateTo failed'));
    },
  };

  const prevGetCurrentPages = global.getCurrentPages;
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  const edLoader = loadPageDef('../miniprogram/pages/record/editor.js', appMock, wxMock);

  try {
    let loadAccountsCalls = 0;
    accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadAccountsCalls += 1; return true; },
    });
    const editorPage = createPageInstance(edLoader.def);

    accountPage.onLoad();
    loadAccountsCalls = 0;

    // 场景 A：switchTab 成功但 navigateTo 失败 -> 立即恢复资产页、标题、TabBar 并刷新列表
    failMode = 'navigateTo';
    editorPage._recordReturnUrl = '/pkg-record/account/detail?id=acc-1&name=%E7%8E%B0%E9%87%91';
    editorPage.handleBack();

    assert.equal(accountPage.data.returningToAccountDetail, false, 'navigateTo 失败后必须立即解除过渡遮罩');
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(titles.at(-1), '资产');
    assert.equal(loadAccountsCalls, 1);
    assert.equal(editorPage._leaving, false);
    assert.match(toasts.at(-1), /返回失败/);

    // 场景 B：switchTab 本身失败 -> 清理过渡态、保留在 editor 可重试、不误触 reload
    failMode = 'switchTab';
    loadAccountsCalls = 0;
    editorPage._recordReturnUrl = '/pkg-record/account/detail?id=acc-1&name=%E7%8E%B0%E9%87%91';
    editorPage.handleBack();

    assert.equal(accountPage.data.returningToAccountDetail, false);
    assert.equal(appMock.globalData.pendingAccountDetailReturn, null);
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(loadAccountsCalls, 0);
    assert.equal(editorPage._leaving, false);

    accountPage.onUnload();
  } finally {
    global.getCurrentPages = prevGetCurrentPages;
    edLoader.restore();
    accLoader.restore();
  }
});


test('从账户明细点单笔进入账单详情再编辑返回时，同样经资产 Tab 过渡遮罩与隐藏 TabBar 且无闪现', () => {
  const appMock = {
    globalData: {
      openid: 'user-1',
      currentLedger: { _id: 'ledger-1', type: 'personal' },
      previousTabPath: '/pages/account/account',
      safeAreaInsets: { bottom: 0 },
    },
    whenLoginReady(cb) { cb({ currentLedger: appMock.globalData.currentLedger }); },
  };

  const tabBarEvents = [];
  const navEvents = [];
  const titles = [];
  const tabBar = { data: { selected: 3, modalHidden: false }, setData(p) { Object.assign(this.data, p); } };
  let accountPage = null;
  let recordDetailPage = null;

  const wxMock = {
    getStorageSync: () => undefined,
    setStorageSync: () => {},
    getStorageInfoSync: () => ({ keys: [] }),
    setNavigationBarTitle: ({ title }) => titles.push(title),
    showToast: () => {},
    hideTabBar: (opts) => tabBarEvents.push({ type: 'hideTabBar', opts }),
    showTabBar: (opts) => tabBarEvents.push({ type: 'showTabBar', opts }),
    nextTick: (cb) => cb(),
    switchTab: ({ url, success }) => {
      navEvents.push(`switchTab:${url}:${accountPage.data.returningToAccountDetail}:${tabBar.data.modalHidden}`);
      if (url === '/pages/account/account' && accountPage) accountPage.onShow();
      if (success) success();
    },
    navigateTo: ({ url, success }) => {
      navEvents.push(`navigateTo:${url}`);
      if (url.startsWith('/pkg-record/record/detail') && recordDetailPage) {
        recordDetailPage.onLoad({ id: 'rec-99', ledgerId: 'ledger-1' });
      }
      if (success) success();
    },
  };

  const prevGetCurrentPages = global.getCurrentPages;
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const accLoader = loadPageDef('../miniprogram/pages/account/account.js', appMock, wxMock);
  const edLoader = loadPageDef('../miniprogram/pages/record/editor.js', appMock, wxMock);
  const recDetLoader = loadPageDef('../miniprogram/pkg-record/record/detail.js', appMock, wxMock);

  try {
    let loadAccountsCalls = 0;
    accountPage = createPageInstance(accLoader.def, {
      getTabBar: () => tabBar,
      loadAccounts: async () => { loadAccountsCalls += 1; return true; },
    });
    const editorPage = createPageInstance(edLoader.def);
    recordDetailPage = createPageInstance(recDetLoader.def, {
      fetchRecordDetail: async () => {},
    });

    accountPage.onLoad();
    loadAccountsCalls = 0;

    editorPage._recordReturnTab = '/pages/account/account';
    editorPage._recordReturnUrl = '/pkg-record/record/detail?id=rec-99&ledgerId=ledger-1';
    editorPage.handleBack();

    assert.equal(tabBarEvents[0]?.type, 'hideTabBar', '切 Tab 前必须先调用 wx.hideTabBar 隐藏底部菜单');
    assert.deepEqual(navEvents, [
      'switchTab:/pages/account/account:true:true',
      'navigateTo:/pkg-record/record/detail?id=rec-99&ledgerId=ledger-1',
    ]);
    assert.equal(titles.at(-1), '账单详情');
    assert.equal(loadAccountsCalls, 0, '返回账单详情过渡期不得拉取资产列表');

    recordDetailPage.onReady();
    assert.equal(accountPage.data.returningToAccountDetail, false, '账单详情 onReady 后后台解除过渡遮罩');
    assert.equal(tabBar.data.modalHidden, false);
    assert.equal(tabBarEvents.at(-1)?.type, 'showTabBar', '过渡结束后恢复原生 TabBar');

    accountPage.onUnload();
  } finally {
    global.getCurrentPages = prevGetCurrentPages;
    recDetLoader.restore();
    edLoader.restore();
    accLoader.restore();
  }
});

test('custom-tab-bar 在 pendingAccountDetailReturn 有效期内 show() 时强制保持 modalHidden: true', () => {
  const prevApp = global.getApp;
  const prevComponent = global.Component;
  let compDef = null;
  const appMock = {
    globalData: {
      isLoggedIn: true,
      pendingAccountDetailReturn: {
        token: 'acc_ret_bar',
        targetUrl: '/pkg-record/account/detail?id=acc-1',
        createdAt: Date.now(),
      },
    },
    whenLoginReady: () => () => {},
  };
  global.getApp = () => appMock;
  global.Component = (def) => { compDef = def; };

  try {
    const resolved = require.resolve('../miniprogram/custom-tab-bar/index.js');
    delete require.cache[resolved];
    require(resolved);

    const inst = {
      data: { ...structuredClone(compDef.data), modalHidden: false },
      setData(patch) { Object.assign(this.data, patch); },
      ...compDef.methods,
    };
    compDef.pageLifetimes.show.call(inst);
    assert.equal(inst.data.modalHidden, true, '过渡期间 TabBar show() 不得显示菜单标识');
  } finally {
    global.getApp = prevApp;
    global.Component = prevComponent;
  }
});
