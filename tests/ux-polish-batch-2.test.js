const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadPageWithMocks(relPath, appMock, wxMock, moduleMocks = {}) {
  const prevApp = global.getApp;
  const prevWx = global.wx;
  const prevPage = global.Page;
  const originalLoad = Module._load;
  let def = null;
  global.getApp = () => appMock;
  global.wx = wxMock;
  global.Page = (v) => { def = v; };
  const resolved = require.resolve(path.join(root, relPath));
  delete require.cache[resolved];
  Module._load = function (request, parent, isMain) {
    if (Object.hasOwn(moduleMocks, request)) return moduleMocks[request];
    return originalLoad.apply(this, arguments);
  };
  try {
    require(resolved);
  } finally {
    Module._load = originalLoad;
  }
  return {
    def,
    restore() {
      global.getApp = prevApp;
      global.wx = prevWx;
      global.Page = prevPage;
      delete require.cache[resolved];
    },
  };
}

test('项1：成员管理 SWR 缓存与脏标记（未变化返回零 loading 零请求，生成/撤销邀请后静默更新）', async () => {
  const calls = [];
  const appMock = {
    globalData: { openid: 'u_owner', currentLedger: { _id: 'led_swr' }, membersDirtyLedgerId: '' },
    whenLoginReady(cb) { cb(); },
  };
  const wxMock = {
    showToast() {},
    cloud: {
      callFunction(opts) {
        calls.push(opts.data.route);
        if (opts.data.route === 'ledger/members/get') {
          opts.success({ result: { ok: true, data: { ledger: { _id: 'led_swr', type: 'shared' }, canManage: true, members: [{ openid: 'u_owner', role: 'owner' }] } } });
        } else if (opts.data.route === 'invite/list') {
          opts.success({ result: { ok: true, data: { invites: [{ id: 'inv_1', token: 'ABCD2345', expiresAt: Date.now() + 3600000 }] } } });
        } else {
          opts.success({ result: { ok: true, data: {} } });
        }
      },
    },
  };

  const loader = loadPageWithMocks('miniprogram/pkg-ledger/members/members.js', appMock, wxMock);
  try {
    const p = { ...loader.def, data: structuredClone(loader.def.data), setData(patch) { Object.assign(this.data, patch); } };
    p._ready = true;
    await p.loadMembers();
    assert.equal(p.data.loading, false);
    assert.equal(calls.length, 2);

    // 模拟进入邀请页后直接取消返回：无脏标记且缓存未过期 -> 零请求零 loading
    calls.length = 0;
    p.onHide();
    p.onShow();
    assert.equal(p.data.loading, false);
    assert.equal(calls.length, 0, '无变更返回不应再次请求或展示 loading');

    // 模拟邀请页生成/撤销后设置脏标记：返回时静默刷新（不置 loading: true）
    appMock.globalData.membersDirtyLedgerId = 'led_swr';
    const loadingObserved = [];
    const origSetData = p.setData.bind(p);
    p.setData = (patch) => {
      if (Object.hasOwn(patch, 'loading')) loadingObserved.push(patch.loading);
      origSetData(patch);
    };
    p.onHide();
    await p.onShow();
    assert.equal(calls.includes('ledger/members/get'), true);
    assert.equal(loadingObserved.includes(true), false, '脏标记触发静默刷新不应重新展示 loading');
    assert.equal(appMock.globalData.membersDirtyLedgerId, '');
  } finally {
    loader.restore();
  }
});

test('项2/3/4/5：我的账本与 bee-action-sheet 精简文案、原子关闭、图标与切换按钮契约', () => {
  const wxml = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');
  const wxss = read('miniprogram/pkg-ledger/ledgers/ledgers.wxss');
  const js = read('miniprogram/pkg-ledger/ledgers/ledgers.js');
  const sheetWxml = read('miniprogram/components/bee-action-sheet/index.wxml');
  const sheetJs = read('miniprogram/components/bee-action-sheet/index.js');

  // 项2：精简冗余文案、原子关闭、退出时卸载 input/textarea、overlay-exit 保持可见
  const createSection = wxml.slice(wxml.indexOf('创建新账本对话框'), wxml.indexOf('编辑账本信息对话框'));
  assert.doesNotMatch(createSection, /点滴采蜜，见账心悦/);
  assert.doesNotMatch(createSection, /创建后不可修改/);
  assert.doesNotMatch(createSection, /type-hint-banner/);
  assert.match(wxml, /wx:if="\{\{showCreateDialog && createPhase === 'idle'\}\}"/);
  assert.match(wxss, /\.overlay-exit\s*\{[^}]*visibility:\s*visible;/);
  assert.match(js, /this\.setData\(\{\s*showCreateDialog:\s*false,\s*overlayClosing:\s*"create"/);

  // 项3：titleIcon 支持 + 菜单无描述
  assert.match(sheetJs, /titleIcon:\s*\{/);
  assert.match(sheetWxml, /class="sheet-title-logo"/);
  assert.match(wxml, /titleIcon="\/images\/logo_216\.png"/);

  // 项4：无「新账本已启用」弹窗
  assert.doesNotMatch(wxml, /新账本已启用/);
  assert.doesNotMatch(js, /finishCreateSuccess/);

  // 项5：矢量图标替代生硬文字、去掉重复类型芯片、切换按钮优化
  assert.doesNotMatch(wxml, /ledger-type-mark/);
  assert.match(wxml, /class="ledger-type-svg"/);
  assert.doesNotMatch(wxml, /item\.remark \|\| item\.typeLabel/);
  assert.doesNotMatch(wxml, /<text class="chip-label">\{\{item\.typeLabel\}\}<\/text>/);
  assert.match(wxml, /<text class="switch-text">切换账本<\/text>/);
});

test('项7：账户明细进入编辑账户消费快照实现零 loading 秒开，后台静默校对版本', async () => {
  const appMock = {
    globalData: { openid: 'u_1', safeAreaInsets: { bottom: 0 } },
    whenLoginReady(cb) { cb(); },
  };
  let remoteCalled = false;
  const wxMock = {
    setNavigationBarTitle() {},
    getStorageSync: () => undefined,
    setStorageSync() {},
    showToast() {},
    cloud: {
      callFunction(opts) {
        remoteCalled = true;
        opts.success({
          result: {
            ok: true,
            data: {
              revision: 9,
              accounts: [{ id: 'acc_1', name: '招行卡', typeKey: 'debit', balance: 1200 }],
            },
          },
        });
      },
    },
  };

  appMock.globalData.pendingAccountEditSnapshot = {
    openid: 'u_1',
    accountId: 'acc_1',
    account: { id: 'acc_1', name: '招行卡', typeKey: 'debit', balance: 1000 },
    accounts: [{ id: 'acc_1', name: '招行卡', typeKey: 'debit', balance: 1000 }],
    revision: 8,
    createdAt: Date.now(),
  };

  const loader = loadPageWithMocks('miniprogram/pkg-record/account/edit.js', appMock, wxMock);
  try {
    const p = { ...loader.def, data: structuredClone(loader.def.data), setData(patch) { Object.assign(this.data, patch); } };
    p.onLoad({ id: 'acc_1' });
    assert.equal(p.data.loading, false, '命中快照后首帧必须直接 loading: false');
    assert.equal(p.data.inputName, '招行卡');
    assert.equal(p.data.editingAssetRevision, 8);
    assert.equal(appMock.globalData.pendingAccountEditSnapshot, null);

    await new Promise((r) => setTimeout(r, 20));
    assert.equal(remoteCalled, true, '后台仍应静默校对最新 revision');
    assert.equal(p.data.editingAssetRevision, 9);
  } finally {
    loader.restore();
  }
});

test('项8/9/10：协同邀请简化、个性化去描述、皮肤改名「星座」并隐藏「周年蛋糕」', () => {
  const inviteWxml = read('miniprogram/pages/share/invite.wxml');
  assert.doesNotMatch(inviteWxml, /pass-type-pill/);
  assert.match(inviteWxml, /共同记账与查看/);
  assert.match(inviteWxml, /仅查看不可编辑/);

  const personalizeWxml = read('miniprogram/pkg-settings/settings/personalize.wxml');
  assert.doesNotMatch(personalizeWxml, /自定义应用的外观与显示方式/);
  assert.match(personalizeWxml, /跟随主题色，叠在头部纸上/);

  const appPage = require('../miniprogram/pkg-settings/settings/appearance-page.js');
  const ids = appPage.data.skins.map((s) => s.id);
  const anniv = appPage.data.skins.find((s) => s.id === 'anniversary');
  assert.equal(anniv.name, '星座');
  assert.equal(ids.includes('anniv_cake'), false, '皮肤列表应隐藏周年蛋糕');
});

test('项11：年度记账成就方案 A 点击待解锁展开提示与进度、已达成不展开、导出海报不受影响', () => {
  const wxml = read('miniprogram/pkg-report/report/annual_report.wxml');
  const js = read('miniprogram/pkg-report/report/annual_report.js');
  assert.match(wxml, /bindtap="onToggleAchievementHint"/);
  assert.match(wxml, /ach-guide-drawer/);
  assert.match(wxml, /item\.id === 'saver' && hidePosterAmount/);

  const appMock = { globalData: {}, whenLoginReady() {} };
  const wxMock = { getStorageSync: () => undefined };
  const loader = loadPageWithMocks('miniprogram/pkg-report/report/annual_report.js', appMock, wxMock);
  try {
    const p = { ...loader.def, data: structuredClone(loader.def.data), setData(patch) { Object.assign(this.data, patch); } };
    p.onToggleAchievementHint({ currentTarget: { dataset: { id: 'consistent', unlocked: false } } });
    assert.equal(p.data.expandedAchievementId, 'consistent');
    p.onToggleAchievementHint({ currentTarget: { dataset: { id: 'consistent', unlocked: false } } });
    assert.equal(p.data.expandedAchievementId, '');
    p.onToggleAchievementHint({ currentTarget: { dataset: { id: 'detailed', unlocked: true } } });
    assert.equal(p.data.expandedAchievementId, '', '已达成成就不应展开提示');
    // 导出海报函数不读取 expandedAchievementId
    assert.doesNotMatch(js.slice(js.indexOf('generatePoster')), /expandedAchievementId/);
  } finally {
    loader.restore();
  }
});
