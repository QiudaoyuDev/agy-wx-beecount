const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CANCEL_SWIPE_PX,
  PENDING_VOICE_TTL_MS,
  isCancelSwipe,
  consumePendingVoiceTranscript,
  quickRecordBus,
} = require('../miniprogram/utils/quick-record-bus');

test('isCancelSwipe respects threshold and invalid inputs', () => {
  assert.equal(isCancelSwipe(700, 700), false);
  assert.equal(isCancelSwipe(700, 700 - CANCEL_SWIPE_PX), false);
  assert.equal(isCancelSwipe(700, 700 - CANCEL_SWIPE_PX - 1), true);
  assert.equal(isCancelSwipe(700, 740), false);
  assert.equal(isCancelSwipe('bad', 600), false);
});

test('consumePendingVoiceTranscript enforces one-shot consumption, scope, and TTL', () => {
  const now = 1_700_000_000_000;
  const app = {
    globalData: {
      pendingVoiceTranscript: {
        text: '  中午吃牛肉面28块5  ',
        openid: 'user-1',
        ledgerId: 'ledger-1',
        createdAt: now - 5000,
      },
    },
  };

  assert.equal(consumePendingVoiceTranscript(app, 'user-1', 'ledger-1', now), '中午吃牛肉面28块5');
  assert.equal(app.globalData.pendingVoiceTranscript, null);
  assert.equal(consumePendingVoiceTranscript(app, 'user-1', 'ledger-1', now), '');

  // Mismatched ledgerId clears and rejects
  app.globalData.pendingVoiceTranscript = {
    text: '打车30',
    openid: 'user-1',
    ledgerId: 'ledger-1',
    createdAt: now,
  };
  assert.equal(consumePendingVoiceTranscript(app, 'user-1', 'ledger-2', now), '');
  assert.equal(app.globalData.pendingVoiceTranscript, null);

  // Expired TTL clears and rejects
  app.globalData.pendingVoiceTranscript = {
    text: '早饭8元',
    openid: 'user-1',
    ledgerId: 'ledger-1',
    createdAt: now - PENDING_VOICE_TTL_MS - 1,
  };
  assert.equal(consumePendingVoiceTranscript(app, 'user-1', 'ledger-1', now), '');
});

test('quickRecordBus notifies subscribers and cleans up on unsubscribe', () => {
  const overlayEvents = [];
  const tabEvents = [];

  const unsubOverlay = quickRecordBus.subscribeOverlay((evt) => overlayEvents.push(evt));
  const unsubTab = quickRecordBus.subscribeTabBar((evt) => tabEvents.push(evt));

  quickRecordBus.emitOverlay('toggle-menu');
  quickRecordBus.setMenuOpen(true);
  quickRecordBus.setMenuOpen(false);

  assert.equal(overlayEvents.length, 1);
  assert.equal(overlayEvents[0].type, 'toggle-menu');
  assert.deepEqual(tabEvents.map((e) => e.menuOpen), [false, true, false]);

  unsubOverlay();
  unsubTab();
  quickRecordBus.emitOverlay('close-menu');
  assert.equal(overlayEvents.length, 1);
});

test('voice.js auto-consumes pendingVoiceTranscript on load and jumps to confirm stage', () => {
  const app = {
    globalData: {
      openid: 'synthetic-user',
      currentLedger: { _id: 'ledger-a', role: 'owner' },
      pendingVoiceTranscript: {
        text: '午饭32元支付宝支付',
        openid: 'synthetic-user',
        ledgerId: 'ledger-a',
        createdAt: Date.now(),
      },
    },
  };
  const pagePath = require.resolve('../miniprogram/pkg-record/record/voice');
  const cloud = require('../miniprogram/utils/cloud');
  const originalCallCloud = cloud.callCloud;
  cloud.callCloud = async (route) => {
    if (route === 'category/list') return { categories: [{ type: 'expense', _id: 'c1', name: '餐饮' }] };
    if (route === 'asset/accounts/get') return { accounts: [{ id: 'alipay', name: '支付宝', scope: 'personal' }] };
    return {};
  };

  let registeredPage;
  global.getApp = () => app;
  global.Page = (settings) => { registeredPage = settings; };
  global.wx = {
    showToast() {},
    getStorageSync: () => null,
    setStorageSync() {},
    removeStorageSync() {},
  };
  delete require.cache[pagePath];
  require(pagePath);
  cloud.callCloud = originalCallCloud;

  const instance = {
    ...registeredPage,
    data: structuredClone(registeredPage.data),
    _contextRequestSeq: 0,
    setData(fields) { Object.assign(this.data, fields); },
  };
  instance.onLoad();

  assert.equal(app.globalData.pendingVoiceTranscript, null);
  assert.equal(instance.data.transcript, '午饭32元支付宝支付');
  assert.equal(instance.data.stage, 'confirm');
  assert.equal(instance.data.records.length, 1);
  assert.equal(instance.data.records[0].amountCents, 3200);
});

test('bee-quick-record component has 3 modes without redundant sub-descriptions and is mounted on all 4 TabBar pages', () => {
  const root = path.resolve(__dirname, '..');
  const compWxml = fs.readFileSync(path.join(root, 'miniprogram/components/bee-quick-record/index.wxml'), 'utf8');
  assert.match(compWxml, /语音记账/);
  assert.match(compWxml, /手动记账/);
  assert.match(compWxml, /识图记账/);
  assert.doesNotMatch(compWxml, /bqr-card-sub|多笔\/可编辑|3秒随手记|小票\/账单截图/);
  assert.doesNotMatch(compWxml, /bqr-voice-badge|\{\{ledgerName\}\}/);
  assert.match(compWxml, /voiceTopPadding/);

  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/app.json'), 'utf8'));
  assert.equal(appJson.usingComponents['bee-quick-record'], '/components/bee-quick-record/index');

  for (const rel of [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/analytics/analytics.wxml',
    'miniprogram/pages/account/account.wxml',
    'miniprogram/pages/mine/mine.wxml',
  ]) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.match(content, /<bee-quick-record\b/, `${rel} must mount <bee-quick-record>`);
  }
});
