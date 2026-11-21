// Run with: node --test tests/ledgers-modal-theme.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

test('ledgers wxml and wxss modal sheet adapts to dynamic theme variables', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/ledgers/ledgers.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-ledger/ledgers/ledgers.wxss'), 'utf8');

  // Modal sheets have appearance style in wxml
  assert.match(wxml, /class="modal-sheet"[^>]*style="\{\{appearance\.style\}\}"/);

  // Modal sheet uses --bee-surface
  assert.match(wxss, /\.modal-sheet\s*\{[^}]*background-color:\s*var\(--bee-surface/);

  // Type options use dynamic semantic variables and avoid static hardcoded colors
  assert.match(wxss, /\.type-option\s*\{[^}]*background-color:\s*var\(--bee-soft/);
  assert.match(wxss, /\.type-option\s*\{[^}]*border:\s*2rpx solid var\(--bee-border/);
  assert.match(wxss, /\.type-option\.selected\s*\{[^}]*border-color:\s*var\(--bee-primary/);
  assert.match(wxss, /\.type-option\.selected\s*\{[^}]*background-color:\s*var\(--bee-primary-light/);

  // Submit and cancel buttons use theme variables
  assert.match(wxss, /\.btn-submit\s*\{[^}]*background:\s*var\(--bee-primary/);
  assert.match(wxss, /\.btn-submit\s*\{[^}]*color:\s*var\(--bee-on-primary/);
  assert.match(wxss, /\.btn-cancel\s*\{[^}]*background-color:\s*var\(--bee-soft/);

  // Form input uses theme variables
  assert.match(wxss, /\.form-input\s*\{[^}]*background-color:\s*var\(--bee-soft/);
  assert.match(wxss, /\.form-input\s*\{[^}]*color:\s*var\(--bee-text-primary/);

  // Ensure hardcoded static colors like #FAFAFA and #FFFDF5 are removed from type-option
  assert.doesNotMatch(wxss, /\.type-option\s*\{[^}]*#FAFAFA/i);
  assert.doesNotMatch(wxss, /\.type-option\.selected\s*\{[^}]*#FFFDF5/i);

  // 新建账本 Sheet 升级契约：移除顶部动态预览卡，采用方向 1 胶囊分段 + 一体化分组白卡 + 方向 2 小蜜蜂装订/盖章动效 + 方向 3 说明式无取消操作菜单
  assert.match(wxml, /class="sheet-grabber"/);
  assert.match(wxml, /class="sheet-brand-bee"\s+src="\/images\/logo_216\.png"[^>]*aria-hidden="true"/);
  assert.match(wxml, /<text class="sheet-slogan">点滴采蜜，见账心悦<\/text>/);
  assert.doesNotMatch(wxml, /class="live-ledger-preview/);
  assert.match(wxml, /class="type-segmented"/);
  assert.match(wxml, /class="type-hint-banner"/);
  assert.match(wxml, /class="form-group-card/);
  assert.match(wxml, /class="bee-binding-stage"/);
  assert.match(wxml, /class="bee-stamp-stage"/);
  assert.match(wxml, /<bee-action-sheet[\s\S]*showCancel="\{\{false\}\}"/);
  assert.match(wxml, /role="radiogroup"/);
  assert.match(wxml, /role="radio"/);
  assert.match(wxml, /aria-checked="\{\{newLedgerType === 'personal'\}\}"/);
  assert.match(wxml, /aria-checked="\{\{newLedgerType === 'shared'\}\}"/);
  assert.match(wxml, /role="alert"/);

  // 修复 .req 误用 --bee-expense、去除彩色发光阴影与 transition: all、高可读磨砂表面防低透明度透底
  assert.match(wxss, /\.req\s*\{[^}]*var\(--bee-danger/);
  assert.doesNotMatch(wxss, /\.req\s*\{[^}]*--bee-expense/);
  assert.doesNotMatch(wxss, /\.type-option\s*\{[^}]*transition:\s*all/);
  assert.match(wxss, /\.type-option\.selected\s*\{[^}]*box-shadow:\s*none/);
  assert.match(wxss, /\.btn-submit\s*\{[^}]*box-shadow:\s*none/);
  assert.match(wxss, /\.appearance-skinned\s+\.modal-sheet\s*\{[^}]*rgba\(255,\s*255,\s*255,\s*0\.94\)/);
  assert.match(wxss, /\.appearance-skinned\.theme-dark\s+\.modal-sheet\s*\{[^}]*rgba\(24,\s*27,\s*32,\s*0\.94\)/);
});

test('submitCreateLedger streamlines feedback without wx.showLoading or success toast', async () => {
  let definition;
  const previousPage = global.Page;
  const previousGetApp = global.getApp;
  const previousWx = global.wx;

  const currentLedger = { _id: 'ledger-new', name: '新账本' };
  let appCurrentLedger = null;
  global.getApp = () => ({
    globalData: { openid: 'user_1', currentLedger: null },
    whenLoginReady(fn) { fn(); },
    setCurrentLedger(l) { appCurrentLedger = l; },
  });
  global.Page = (val) => { definition = val; };

  const calls = {
    showLoading: [],
    hideLoading: [],
    showToast: [],
    cloudCalls: [],
  };

  global.wx = {
    showLoading(opt) { calls.showLoading.push(opt); },
    hideLoading() { calls.hideLoading.push(true); },
    showToast(opt) { calls.showToast.push(opt); },
    getSystemInfoSync: () => ({ theme: 'light' }),
    setNavigationBarColor() {},
  };

  // Mock cloud call
  const cloudPath = require.resolve('../miniprogram/utils/cloud');
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === '../../utils/cloud' || request === '../utils/cloud' || request === './utils/cloud') {
      return {
        callCloud: async (route, payload) => {
          calls.cloudCalls.push({ route, payload });
          if (route === 'ledger/create') {
            return { ledger: currentLedger };
          }
          return {};
        },
      };
    }
    return originalLoad.apply(this, arguments);
  };

  const ledgersJsPath = require.resolve('../miniprogram/pkg-ledger/ledgers/ledgers.js');
  delete require.cache[ledgersJsPath];
  require(ledgersJsPath);
  Module._load = originalLoad;

  let loadedCalled = false;
  const instance = {
    ...definition,
    data: {
      ...definition.data,
      showCreateDialog: true,
      newLedgerName: '新账本',
      newLedgerRemark: '测试用途',
      newLedgerType: 'personal',
      creating: false,
    },
    setData(patch) {
      Object.assign(this.data, patch);
    },
    loadLedgers(showLoading) {
      loadedCalled = true;
    },
  };

  await instance.submitCreateLedger();

  // 1. wx.showLoading should NOT be called
  assert.equal(calls.showLoading.length, 0, 'wx.showLoading should not be called');
  assert.equal(calls.hideLoading.length, 0, 'wx.hideLoading should not be called');

  // 2. wx.showToast with '创建成功' should NOT be called
  const successToast = calls.showToast.find(t => t && t.title === '创建成功');
  assert.equal(successToast, undefined, 'wx.showToast with "创建成功" should not be called');

  // 3. 成功后进入蜜金印章确认态（createPhase === 'success'），并可调用 finishCreateSuccess 收起
  assert.equal(instance.data.creating, false);
  assert.equal(instance.data.createPhase, 'success');
  assert.equal(instance.data.showCreateDialog, true);
  assert.deepEqual(instance.data.createdLedgerSummary, { name: '新账本', isShared: false });
  instance.finishCreateSuccess();
  assert.equal(instance.data.showCreateDialog, false);
  assert.equal(instance.data.createPhase, 'idle');

  // 4. loadLedgers(false) should be called to refresh
  assert.equal(loadedCalled, true);
  assert.deepEqual(appCurrentLedger, currentLedger);

  // 5. 账本操作菜单项具备说明式副标题与右箭头
  instance.setData({
    ledgers: [
      { _id: 'l1', name: '丁丁和老刘', role: 'owner', isShared: true, isActive: true },
      { _id: 'l2', name: '日常开销', role: 'owner', isShared: false, isActive: false },
    ],
  });
  instance.onLedgerActionMenu({ currentTarget: { dataset: { ledger: instance.data.ledgers[0] } } });
  assert.equal(instance.data.showActionMenu, true);
  assert.ok(instance.data.actionMenuItems.length >= 3);
  for (const action of instance.data.actionMenuItems) {
    assert.ok(action.description && action.description.length > 0, `action ${action.id} should have description`);
    assert.equal(action.showArrow, true, `action ${action.id} should show arrow`);
  }

  // Cleanup
  global.Page = previousPage;
  global.getApp = previousGetApp;
  global.wx = previousWx;
});
