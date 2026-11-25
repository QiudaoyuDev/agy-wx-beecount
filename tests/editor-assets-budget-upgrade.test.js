const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

function read(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

test('需求1：记账页移除分类提示文案，顶栏采用分段胶囊+语义圆点，分类管理置于分类网格底部', () => {
  const wxml = read('miniprogram/pages/record/editor.wxml');
  const wxss = read('miniprogram/pages/record/editor.wxss');

  assert.doesNotMatch(wxml, /category-prompt-bar/);
  assert.doesNotMatch(wxml, /选择支出分类，开始记录/);
  assert.doesNotMatch(wxml, /选择收入分类，开始记录/);
  assert.doesNotMatch(wxml, /nav-more-btn/);

  assert.match(wxml, /class="segment-dot segment-dot-expense"/);
  assert.match(wxml, /class="segment-dot segment-dot-income"/);
  assert.match(wxml, /class="segment-dot segment-dot-transfer"/);
  assert.match(wxml, /class="category-manage-footer"/);
  assert.match(wxml, /bindtap="openCategoryManagement"/);
  assert.match(wxml, /<text class="category-manage-text">分类管理<\/text>/);

  assert.match(wxss, /\.segment-pill\s*\{[^}]*background-color:\s*var\(--bee-soft/);
  assert.match(wxss, /\.segment-dot-expense\s*\{/);
  assert.match(wxss, /\.category-manage-footer\s*\{/);
});

test('需求2前端静态与行为：移除双视角 Tab、标题为账户列表、移除透支文案并展示个人/共享徽标，且按单账户 scope 路由与提交', async () => {
  const wxml = read('miniprogram/pages/account/account.wxml');
  const activeListBlock = wxml.slice(wxml.indexOf('filteredClassifications'), wxml.indexOf('hiddenAccounts'));
  assert.doesNotMatch(wxml, /asset-scope-switcher/);
  assert.doesNotMatch(wxml, /我的账户列表/);
  assert.doesNotMatch(activeListBlock, /透支/);
  assert.match(wxml, /class="accounts-main-title">账户列表<\/text>/);
  assert.match(activeListBlock, /class="account-scope-badge \{\{item\.isSharedAccount \? 'is-shared' : 'is-personal'\}\}"/);
  assert.match(activeListBlock, /\{\{item\.isSharedAccount \? '共享' : '个人'\}\}/);

  const storage = new Map();
  const calls = [];
  const prev = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  let def;
  let navigatedUrl = '';
  const mockApp = {
    globalData: {
      openid: 'u_owner',
      currentLedger: { _id: 'l_shared', name: '家庭账本', type: 'shared', role: 'owner' },
    },
  };
  global.getApp = () => mockApp;
  global.Page = (d) => { def = d; };
  global.wx = {
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    navigateTo: (opts) => { navigatedUrl = opts.url; },
    showToast: () => {},
    showLoading: () => {},
    hideLoading: () => {},
    cloud: {
      callFunction: (opts) => {
        calls.push(opts.data);
        if (opts.data.route === 'asset/accounts/get') {
          opts.success({
            result: {
              success: true,
              data: {
                scope: 'combined',
                personalRevision: 3,
                ledgerRevision: 7,
                canWriteLedger: true,
                accounts: [
                  { id: 'p1', name: '个人微信', typeKey: 'wechat', scope: 'personal', balance: 100 },
                  { id: 's1', name: '家庭银行卡', typeKey: 'debit', scope: 'ledger', ledgerId: 'l_shared', balance: 500 },
                ],
                deletedAccounts: [],
              },
            },
          });
        } else if (opts.data.route === 'asset/net-worth/trend') {
          opts.success({ result: { success: true, data: { points: [] } } });
        } else if (opts.data.route === 'asset/accounts/update') {
          opts.success({ result: { success: true, data: { revision: 8 } } });
        }
      },
    },
  };

  const accountPath = require.resolve('../miniprogram/pages/account/account.js');
  delete require.cache[accountPath];
  require(accountPath);

  try {
    const p = {
      ...def,
      data: structuredClone(def.data),
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    };
    p.syncCurrentLedgerFromApp();
    await p.loadAccounts(false);

    const getCall = calls.find((c) => c.route === 'asset/accounts/get');
    assert.deepEqual(getCall.payload, { scope: 'combined', ledgerId: 'l_shared', includeDeleted: true });
    assert.equal(p.data.netWorth, '600.00');
    assert.equal(p.data.personalRevision, 3);
    assert.equal(p.data.ledgerRevision, 7);

    // 点击个人账户 vs 共享账户跳转详情应按各自 scope 路由
    const personalAcc = p.data.allAccounts.find((a) => a.id === 'p1');
    const sharedAcc = p.data.allAccounts.find((a) => a.id === 's1');
    assert.equal(personalAcc.isSharedAccount, false);
    assert.equal(sharedAcc.isSharedAccount, true);

    p.onAccountTap({ currentTarget: { dataset: { account: personalAcc } } });
    assert.equal(navigatedUrl, '/pkg-record/account/detail?id=p1&name=%E4%B8%AA%E4%BA%BA%E5%BE%AE%E4%BF%A1');

    p.onAccountTap({ currentTarget: { dataset: { account: sharedAcc } } });
    assert.equal(navigatedUrl, '/pkg-record/account/detail?id=s1&name=%E5%AE%B6%E5%BA%AD%E9%93%B6%E8%A1%8C%E5%8D%A1&scope=ledger&ledgerId=l_shared');

    // 取消隐藏共享账户：仅提交 ledger scope 子集与 ledgerRevision (7)，不混入个人账户
    await p.onUnhideAccount({ currentTarget: { dataset: { account: sharedAcc } } });
    const updateCall = calls.find((c) => c.route === 'asset/accounts/update');
    assert.equal(updateCall.payload.scope, 'ledger');
    assert.equal(updateCall.payload.ledgerId, 'l_shared');
    assert.equal(updateCall.payload.expectedRevision, 7);
    assert.deepEqual(updateCall.payload.accounts.map((a) => a.id), ['s1']);
  } finally {
    global.Page = prev.Page;
    global.getApp = prev.getApp;
    global.wx = prev.wx;
    delete require.cache[accountPath];
  }
});

test('需求2后端：getAccounts 与 getNetWorthTrend 支持 scope=combined 合并个人与共享账本专属账户及跨作用域内部转账', async () => {
  const HELPERS_PATH = require.resolve('../cloudfunctions/yueji/shared/helpers');
  const ACCOUNT_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/account.handler');
  const { accountDocId, ledgerAccountDocId } = require('../cloudfunctions/yueji/shared/asset-accounts');

  const store = {
    users: new Map([['u_owner', { _id: 'u_owner', openid: 'u_owner', assetRevision: 2 }]]),
    ledgers: new Map([['l_shared', { _id: 'l_shared', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 5 }]]),
    accounts: new Map([
      [accountDocId('u_owner', 'acc_p'), { _id: accountDocId('u_owner', 'acc_p'), id: 'acc_p', name: '个人现金', type: 'cash', typeKey: 'cash', scope: 'personal', ownerOpenid: 'u_owner', initialBalance: 1000 }],
      [ledgerAccountDocId('l_shared', 'acc_s'), { _id: ledgerAccountDocId('l_shared', 'acc_s'), id: 'acc_s', name: '家庭卡', type: 'bank_card', typeKey: 'debit', scope: 'ledger', ledgerId: 'l_shared', ownerOpenid: 'u_owner', initialBalance: 2000 }],
    ]),
    records: new Map([
      ['r1', { _id: 'r1', ledgerId: 'l_shared', date: '2026-11-24', type: 'transfer', amount: 300, accountId: 'acc_p', accountScope: 'personal', accountOwnerOpenid: 'u_owner', toAccountId: 'acc_s', toAccountScope: 'ledger' }],
    ]),
  };

  const mockDb = {
    collection: (name) => ({
      where: (clause) => ({
        orderBy() { return this; },
        skip() { return this; },
        limit() { return this; },
        async get() {
          const rows = [...store[name].values()].filter((doc) => {
            if (!clause) return true;
            for (const [k, v] of Object.entries(clause)) {
              if (v && typeof v === 'object' && v.__lte !== undefined) {
                if (!(doc[k] <= v.__lte)) return false;
              } else if (doc[k] !== v) return false;
            }
            return true;
          });
          return { data: rows };
        },
      }),
    }),
  };

  const mockHelpers = {
    db: mockDb,
    _: { lte: (v) => ({ __lte: v }) },
    $: {},
    ok: (data) => ({ success: true, data }),
    now: () => new Date(),
    getUser: async (id) => store.users.get(id) || null,
    listLedgersForUser: async () => [...store.ledgers.values()],
    getLedgerForUser: async (_, id) => store.ledgers.get(id),
    getLedgerRole: () => 'owner',
    assertReadable: () => {},
  };

  const origLoad = Module._load;
  delete require.cache[HELPERS_PATH];
  delete require.cache[ACCOUNT_HANDLER_PATH];
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { init() {}, database: () => mockDb };
    if (request === '../shared/helpers' && parent && parent.filename.includes('cloudfunctions')) return mockHelpers;
    return origLoad.apply(this, arguments);
  };

  try {
    const handler = require(ACCOUNT_HANDLER_PATH);
    const accRes = await handler.getAccounts('u_owner', { scope: 'combined', ledgerId: 'l_shared', includeDeleted: true });
    assert.equal(accRes.success, true);
    assert.equal(accRes.data.scope, 'combined');
    assert.equal(accRes.data.accounts.length, 2);
    const pAcc = accRes.data.accounts.find((a) => a.id === 'acc_p');
    const sAcc = accRes.data.accounts.find((a) => a.id === 'acc_s');
    assert.equal(pAcc.balance, 700);
    assert.equal(sAcc.balance, 2300);

    // 跨作用域内部转账后，合并视图总净资产应始终保持 3000.00（300000分）无虚假波动
    const trendRes = await handler.getNetWorthTrend('u_owner', {
      scope: 'combined',
      ledgerId: 'l_shared',
      startDate: '2026-11-23',
      endDate: '2026-11-25',
    });
    assert.equal(trendRes.success, true);
    assert.deepEqual(trendRes.data.points.map((pt) => pt.netCents), [300000, 300000, 300000]);
  } finally {
    Module._load = origLoad;
    delete require.cache[ACCOUNT_HANDLER_PATH];
  }
});

test('需求3：预算管理页使用纯白 Underline Tab 并去除绿底圆点胶囊与灰底卡中卡', () => {
  const wxml = read('miniprogram/pkg-ledger/budget/budget.wxml');
  const wxss = read('miniprogram/pkg-ledger/budget/budget.wxss');

  assert.match(wxml, /class="budget-tab-item/);
  assert.match(wxml, /class="budget-tab-line"/);
  assert.match(wxml, /class="status-text status-text--\{\{progressStatus\}\}"/);
  assert.doesNotMatch(wxml, /bee-segmented/);
  assert.doesNotMatch(wxml, /status-badge/);
  assert.doesNotMatch(wxml, /status-dot/);

  assert.match(wxss, /\.budget-top-bar\s*\{[^}]*border-bottom:\s*1rpx solid/);
  assert.match(wxss, /\.metrics-strip\s*\{[^}]*border-top:\s*1rpx solid/);
  assert.doesNotMatch(wxss, /\.metrics-strip\s*\{[^}]*background-color:\s*var\(--bee-soft/);
});
