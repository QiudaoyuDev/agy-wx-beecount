const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const struct = (buf, off) => buf.readUInt32BE(off);

const root = path.resolve(__dirname, '..');

function loadModuleWithMocks(relPath, mocks = {}) {
  const Module = require('node:module');
  const fullPath = path.join(root, relPath);
  const prevLoad = Module._load;
  delete require.cache[fullPath];
  Module._load = function (request) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return prevLoad.apply(this, arguments);
  };
  try {
    return require(fullPath);
  } finally {
    Module._load = prevLoad;
  }
}

test('静态分享封面与公众平台头像素材尺寸、比例与大小达标（方向 2）', () => {
  const specs = [
    { rel: 'miniprogram/images/share/share-brand-5x4.png', w: 600, h: 480, maxBytes: 100 * 1024 },
    { rel: 'miniprogram/images/share/share-invite-5x4.png', w: 600, h: 480, maxBytes: 100 * 1024 },
    { rel: 'miniprogram/images/share/share-monthly-5x4.png', w: 600, h: 480, maxBytes: 100 * 1024 },
    { rel: 'miniprogram/images/share/share-annual-5x4.png', w: 600, h: 480, maxBytes: 100 * 1024 },
    { rel: 'miniprogram/images/share/share-record-5x4.png', w: 600, h: 480, maxBytes: 100 * 1024 },
    { rel: 'miniprogram/images/share/share-brand-1x1.png', w: 500, h: 500, maxBytes: 100 * 1024 },
    { rel: 'brand-assets/mp_avatar_512.png', w: 512, h: 512, maxBytes: 200 * 1024 },
  ];
  for (const spec of specs) {
    const full = path.join(root, spec.rel);
    assert.equal(fs.existsSync(full), true, `缺少素材 ${spec.rel}`);
    const buf = fs.readFileSync(full);
    assert.ok(buf.length > 1000 && buf.length <= spec.maxBytes, `${spec.rel} 体积异常: ${buf.length}`);
    assert.equal(struct(buf, 16), spec.w, `${spec.rel} 宽度应为 ${spec.w}`);
    assert.equal(struct(buf, 20), spec.h, `${spec.rel} 高度应为 ${spec.h}`);
  }
});

test('miniprogram/utils/share.js: 极简单行短标题、全场景封面、权限识别与过期拦截', () => {
  const share = require('../miniprogram/utils/share');

  const appCfg = share.buildAppShareConfig();
  assert.equal(appCfg.path, '/pages/index/index');
  assert.equal(appCfg.imageUrl, '/images/share/share-brand-5x4.png');
  assert.equal(appCfg.title, '一起来记账吧，每一笔都清晰');

  const tlCfg = share.buildAppTimelineConfig();
  assert.equal(tlCfg.imageUrl, '/images/share/share-brand-1x1.png');
  assert.equal(Object.prototype.hasOwnProperty.call(tlCfg, 'path'), false);

  const memberCfg = share.buildInviteShareConfig({
    token: 'bee8-k2m9',
    ledgerName: '小家日常账本超级长名字',
    ownerName: '林小蜜蜜爱记账',
    mode: 'member',
    isShared: true,
    isExpired: false,
  });
  assert.equal(memberCfg.title, '林小蜜蜜…邀你一起记「小家日常账本…」');
  assert.ok(Array.from(memberCfg.title).length <= 19);
  assert.equal(memberCfg.path, '/pages/share/invite?inviteCode=BEE8K2M9');
  assert.equal(memberCfg.imageUrl, '/images/share/share-invite-5x4.png');

  const visitorCfg = share.buildInviteShareConfig({
    token: 'BEE8K2M9',
    ledgerName: '',
    ownerName: '',
    mode: 'visitor',
    isShared: false,
    isExpired: false,
  });
  assert.equal(visitorCfg.title, '好友分享账本「个人账本」给你');

  const expiredCfg = share.buildInviteShareConfig({
    token: 'BEE8K2M9',
    ledgerName: '小家日常账本',
    isExpired: true,
  });
  assert.equal(expiredCfg.path, '/pages/index/index');
  assert.equal(expiredCfg.imageUrl, '/images/share/share-brand-5x4.png');

  const monthCfg = share.buildMonthlyReportShareConfig({ month: '2026-11', ledgerId: 'L1' });
  assert.equal(monthCfg.title, '来看看我的 11 月账单吧');
  assert.equal(monthCfg.imageUrl, '/images/share/share-monthly-5x4.png');
  assert.equal(monthCfg.path, '/pkg-report/report/share_card?month=2026-11&ledgerId=L1&fromShare=1');

  const yearCfg = share.buildAnnualReportShareConfig({ year: '2026', ledgerId: 'L1' });
  assert.equal(yearCfg.title, '我的 2026 年度账单出炉啦');
  assert.equal(yearCfg.imageUrl, '/images/share/share-annual-5x4.png');
  assert.equal(yearCfg.path, '/pkg-report/report/annual_report?year=2026&ledgerId=L1&fromShare=1');

  const recCfg = share.buildRecordShareCardConfig({ recordId: 'R1', ledgerId: 'L1' });
  assert.equal(recCfg.title, '分享一笔账单记录给你看');
  assert.equal(recCfg.imageUrl, '/images/share/share-record-5x4.png');
  assert.equal(recCfg.path, '/pkg-record/record/detail?id=R1&ledgerId=L1&fromShare=1');

  assert.equal(share.isShareAccessDeniedError({ code: 'NO_LEDGER_ACCESS' }), true);
  assert.equal(share.isShareAccessDeniedError({ message: '账本不存在或已删除' }), true);
  assert.equal(share.isShareAccessDeniedError({ message: 'network timeout' }), false);
});

test('app.js: 全局 Page 包装为未定义 onShareAppMessage 的页面注入默认主体分享', () => {
  const registeredPages = [];
  const prevPage = global.Page;
  const prevApp = global.App;
  const prevWx = global.wx;
  global.Page = (opts) => registeredPages.push(opts);
  global.App = () => {};
  global.wx = { getStorageSync: () => null };
  try {
    loadModuleWithMocks('miniprogram/app.js', {
      './utils/cloud': { callCloud: async () => ({}) },
      './utils/appearance': {
        getResolvedAppearance: () => ({ primaryColor: '#F8C91C' }),
        isDarkMode: () => false,
        subscribe: () => () => {},
      },
      './utils/loading': { createPageLoadingController: () => ({ show: () => {}, hide: () => {}, destroy: () => {} }) },
      './utils/data-cache': { dataCache: { invalidateByLedger: () => {}, invalidateNamespace: () => {} } },
      './utils/share': require('../miniprogram/utils/share'),
    });
    global.Page({ data: {} });
    assert.equal(registeredPages.length, 1);
    const res = registeredPages[0].onShareAppMessage();
    assert.equal(res.imageUrl, '/images/share/share-brand-5x4.png');
    assert.equal(res.title, '一起来记账吧，每一笔都清晰');
  } finally {
    global.Page = prevPage;
    global.App = prevApp;
    global.wx = prevWx;
  }
});

test('ledger.handler.js: previewLedgerInvite 返回 expiresAt 与 ledgerType 只读增强字段', async () => {
  const expiresAt = Date.now() + 3600 * 1000;
  const handler = loadModuleWithMocks('cloudfunctions/yueji/handlers/ledger.handler.js', {
    'wx-server-sdk': { init: () => {}, database: () => ({ command: { gt: () => ({}) } }) },
    '../shared/helpers': {
      db: {
        collection: () => ({ doc: () => ({ get: async () => ({ data: null }), set: async () => {} }) }),
        runTransaction: async (fn) => fn({ collection: () => ({ doc: () => ({ get: async () => ({ data: null }), set: async () => {} }) }) }),
      },
      _: { gt: () => ({}) },
      ok: (data) => ({ success: true, data }),
      fail: (message, code) => ({ success: false, message, code }),
      now: () => Date.now(),
      assertOpenid: () => {},
      getLedgerForUser: async () => ({}),
      getLedgerById: async () => ({ _id: 'l1', name: '小家日常账本', type: 'shared', ownerOpenid: 'o1', ownerEpoch: 1 }),
      getLedgerRole: () => 'none',
      getUser: async () => ({ nickName: '林小蜜' }),
      getLedgerInviteByToken: async () => ({ _id: 'inv1', ledgerId: 'l1', mode: 'member', ownerOpenid: 'o1', ownerEpoch: 1, expiresAt }),
      createDefaultCategories: async () => {},
      assertLedgerInput: () => {},
      assertInviteInput: () => {},
    },
    '../shared/ledger-state': { assertLedgerActive: () => {} },
    '../shared/account-cleanup': { purgeLedgerAccounts: async () => {} },
    '../invite-code': {
      createInviteCode: () => 'BEE8K2M9',
      normalizeInviteCode: (c) => String(c || '').toUpperCase(),
      getInviteStatus: () => 'available',
    },
  });

  const res = await handler.previewLedgerInvite('o2', { inviteCode: 'BEE8K2M9' });
  assert.equal(res.success, true);
  assert.equal(res.data.expiresAt, expiresAt);
  assert.equal(res.data.ledgerType, 'shared');
});

test('record-poster.js: 单笔账单海报尊重全局隐私开关，分享卡片使用极简 5:4 封面', () => {
  const {
    computeRecordPosterHeight,
    drawRecordPoster,
    buildRecordShareConfig,
    buildRecordTimelineConfig,
  } = require('../miniprogram/pkg-record/utils/record-poster');

  assert.ok(computeRecordPosterHeight({ tags: ['日常'], noteDisplay: '买菜' }) > computeRecordPosterHeight({}));

  const texts = [];
  const mockCtx = {
    save: () => {}, restore: () => {}, beginPath: () => {}, moveTo: () => {},
    lineTo: () => {}, arcTo: () => {}, closePath: () => {}, fill: () => {},
    stroke: () => {}, fillRect: () => {}, strokeRect: () => {}, setLineDash: () => {},
    fillText: (t) => texts.push(String(t)),
    drawImage: () => {},
  };
  drawRecordPoster(mockCtx, {
    categoryName: '餐饮',
    type: 'expense',
    amountFormatted: '88.50',
    hidden: true,
  }, { width: 256, height: 256 });
  assert.ok(texts.includes('¥ ••••'));
  assert.ok(!texts.some((t) => t.includes('88.50')));

  const cfg = buildRecordShareConfig({ recordId: 'rec_1', ledgerId: 'led_1' });
  assert.equal(cfg.title, '分享一笔账单记录给你看');
  assert.equal(cfg.path, '/pkg-record/record/detail?id=rec_1&ledgerId=led_1&fromShare=1');
  assert.equal(cfg.imageUrl, '/images/share/share-record-5x4.png');
  assert.equal(buildRecordTimelineConfig().imageUrl, '/images/share/share-brand-1x1.png');
});

test('源码静态契约：清理离屏 5:4 卡片画布、非成员落首页守卫与单笔隐私锁定', () => {
  const shareCardWxml = fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/share_card.wxml'), 'utf8');
  const annualWxml = fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/annual_report.wxml'), 'utf8');
  const detailWxml = fs.readFileSync(path.join(root, 'miniprogram/pkg-record/record/detail.wxml'), 'utf8');
  assert.doesNotMatch(shareCardWxml, /shareCardCanvas|shareCardWithBill/);
  assert.doesNotMatch(annualWxml, /shareCardCanvas|shareCardWithBill/);
  assert.doesNotMatch(detailWxml, /recordShareCardCanvas|shareCardWithBill/);

  const shareCardJs = fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/share_card.js'), 'utf8');
  const annualJs = fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/annual_report.js'), 'utf8');
  const detailJs = fs.readFileSync(path.join(root, 'miniprogram/pkg-record/record/detail.js'), 'utf8');
  assert.match(shareCardJs, /_fromShare/);
  assert.match(annualJs, /_fromShare/);
  assert.match(detailJs, /_fromShare/);
  assert.match(detailJs, /isExportAmountHidden\(\)/);

  // 海报分享弹窗单屏整合守卫：移除双 Tab 与卡片 mock，统一左键保存长图、右键 open-type="share" 转发微信卡片
  for (const wxml of [shareCardWxml, annualWxml, detailWxml]) {
    assert.doesNotMatch(wxml, /modal-tab-segment|activeShareTab|wx-card-mock|openShareSheet|sharePosterImage/);
    assert.match(wxml, /bindtap="savePosterImage"/);
    assert.match(wxml, /保存到相册/);
    assert.match(wxml, /open-type="share"/);
    assert.match(wxml, /分享给好友/);
    assert.match(wxml, /modal-action-hint/);
  }
  for (const js of [shareCardJs, annualJs, detailJs]) {
    assert.doesNotMatch(js, /onSwitchShareTab|openShareSheet|sharePosterImage/);
  }
  const shareCardJson = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/share_card.json'), 'utf8'));
  const annualJson = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/pkg-report/report/annual_report.json'), 'utf8'));
  assert.equal(Boolean(shareCardJson.usingComponents && shareCardJson.usingComponents['bee-action-sheet']), false);
  assert.equal(Boolean(annualJson.usingComponents && annualJson.usingComponents['bee-action-sheet']), false);
});
