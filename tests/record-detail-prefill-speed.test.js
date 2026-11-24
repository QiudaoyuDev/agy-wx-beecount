// 单条记账明细提速优化（后端并行+头像短缓存 + 前端预填充秒开与安全守卫）单测
// Run with: node --test tests/record-detail-prefill-speed.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadHelpersWithCloudMock(getTempFileURLImpl) {
  const helpersPath = require.resolve('../cloudfunctions/yueji/shared/helpers.js');
  const originalLoad = Module._load;
  Module._load = function (request, parent) {
    if (request === 'wx-server-sdk') {
      return {
        DYNAMIC_CURRENT_ENV: 'test-env',
        init() {},
        database() {
          return { command: { aggregate: {} }, collection() { return {}; } };
        },
        getTempFileURL: getTempFileURLImpl,
      };
    }
    return originalLoad.apply(this, arguments);
  };
  delete require.cache[helpersPath];
  try {
    return require(helpersPath);
  } finally {
    Module._load = originalLoad;
  }
}

function setupDetailPage(cloudImpl, { appGlobalData = {}, wxOverrides = {} } = {}) {
  const file = require.resolve('../miniprogram/pkg-record/record/detail.js');
  const prev = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  const previewCalls = [];
  const toasts = [];
  let definition;

  const appInstance = {
    globalData: {
      openid: 'user-self',
      user: { nickName: '小蜜蜂', avatarUrl: 'cloud://env/avatars/self.png' },
      currentLedger: { _id: 'L1', name: '个人日常', type: 'personal' },
      ...appGlobalData,
    },
  };

  global.Page = (def) => { definition = def; };
  global.getApp = () => appInstance;
  global.wx = {
    setNavigationBarTitle() {},
    showToast: (opts) => toasts.push(opts),
    previewImage: (opts) => previewCalls.push(opts),
    switchTab() {},
    ...wxOverrides,
  };

  const original = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === file && request === '../../utils/cloud') {
      return { callCloud: cloudImpl };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[file];
  try { require(file); } finally { Module._load = original; }

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete global[k]; else global[k] = v;
    }
    delete require.cache[file];
  };
  return { page, app: appInstance, previewCalls, toasts, restore };
}

test('后端 resolveUsersAvatarUrls：15 分钟内命中缓存、过期重取、失败不写脏缓存且保留非 cloud 头像', async () => {
  const calls = [];
  let shouldFail = false;
  const helpers = loadHelpersWithCloudMock(async ({ fileList }) => {
    calls.push(fileList.slice());
    if (shouldFail) throw new Error('TEMP_URL_ERROR');
    return {
      fileList: fileList.map((fileID) => ({
        fileID,
        tempFileURL: `https://cdn.example.com/${encodeURIComponent(fileID)}?n=${calls.length}`,
      })),
    };
  });
  helpers.clearAvatarUrlCache();

  const users = {
    u1: { openid: 'u1', nickName: '张三', avatarUrl: 'cloud://env/a.png' },
    u2: { openid: 'u2', nickName: '李四', avatarUrl: 'https://img.example.com/u2.png' },
  };

  // 1. 首次换链
  const t0 = 1_700_000_000_000;
  const r1 = await helpers.resolveUsersAvatarUrls(users, { now: t0 });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['cloud://env/a.png']);
  assert.match(r1.u1.avatarUrl, /^https:\/\/cdn\.example\.com\/.*\?n=1$/);
  assert.equal(r1.u2.avatarUrl, 'https://img.example.com/u2.png');

  // 2. 10 分钟后命中缓存，不重复调 getTempFileURL
  const r2 = await helpers.resolveUsersAvatarUrls(users, { now: t0 + 10 * 60 * 1000 });
  assert.equal(calls.length, 1);
  assert.equal(r2.u1.avatarUrl, r1.u1.avatarUrl);

  // 3. 超过 15 分钟 TTL 后重新换链
  const r3 = await helpers.resolveUsersAvatarUrls(users, { now: t0 + 16 * 60 * 1000 });
  assert.equal(calls.length, 2);
  assert.match(r3.u1.avatarUrl, /\?n=2$/);

  // 4. 换链失败不写脏缓存，后续恢复正常
  helpers.clearAvatarUrlCache();
  shouldFail = true;
  const rFail = await helpers.resolveUsersAvatarUrls({ u3: { openid: 'u3', avatarUrl: 'cloud://env/fail.png' } }, { now: t0 });
  assert.equal(rFail.u3.avatarUrl, 'cloud://env/fail.png');
  shouldFail = false;
  const rRecovered = await helpers.resolveUsersAvatarUrls({ u3: { openid: 'u3', avatarUrl: 'cloud://env/fail.png' } }, { now: t0 + 1000 });
  assert.match(rRecovered.u3.avatarUrl, /^https:\/\/cdn\.example\.com\//);
});

test('后端 record/get：查用户与查账户并发执行，且仅对记账人解析头像', async () => {
  const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/record.handler.js');
  const originalLoad = Module._load;

  let usersStarted = false;
  let accountsStarted = false;
  let usersSawAccountsStarted = false;
  let resolvedAvatarOpenids = [];

  const mockHelpers = {
    db: {
      collection(name) {
        assert.equal(name, 'accounts');
        return {
          where() {
            return {
              limit() {
                return {
                  async get() {
                    accountsStarted = true;
                    await new Promise((r) => setTimeout(r, 10));
                    return { data: [{ id: 'acc-1', name: '招行卡', icon: '/icons/account/bank_card.svg', type: 'bank' }] };
                  },
                };
              },
            };
          },
        };
      },
    },
    _: { in: (v) => v },
    $: {},
    ok: (data) => ({ success: true, data }),
    fail: (message, code) => ({ success: false, code, message }),
    now: () => '2026-11-24T00:00:00.000Z',
    getUser: async () => ({}),
    getLedgerForUser: async () => ({
      _id: 'L-shared',
      name: '家庭账本',
      type: 'shared',
      ownerOpenid: 'u-owner',
      memberOpenids: ['u-owner', 'u-payer', 'u-consumer'],
      viewerOpenids: [],
    }),
    getUsersByOpenids: async () => {
      usersStarted = true;
      await new Promise((r) => setTimeout(r, 5));
      usersSawAccountsStarted = accountsStarted;
      return {
        'u-owner': { openid: 'u-owner', nickName: '记账人', avatarUrl: 'cloud://env/owner.png' },
        'u-payer': { openid: 'u-payer', nickName: '付款人', avatarUrl: 'cloud://env/payer.png' },
        'u-consumer': { openid: 'u-consumer', nickName: '消费人', avatarUrl: 'cloud://env/consumer.png' },
      };
    },
    resolveUsersAvatarUrls: async (usersMap) => {
      resolvedAvatarOpenids = Object.keys(usersMap);
      return {
        'u-owner': { ...usersMap['u-owner'], avatarUrl: 'https://cdn.example.com/owner.png' },
      };
    },
    getLedgerRole: () => 'owner',
    getRoleText: () => '管理员',
    assertReadable() {},
    assertWritable() {},
    defaultAvatarUrl: '/images/avatars/anon.svg',
    SCHEMA_VERSION: 1,
    defaultPaymentAccounts: [],
    getRecordById: async () => ({
      _id: 'rec-1',
      ledgerId: 'L-shared',
      type: 'expense',
      amount: 66,
      date: '2026-11-24',
      accountId: 'acc-1',
      ownerOpenid: 'u-owner',
      familyAttribution: {
        payerOpenid: 'u-payer',
        consumerKind: 'personal',
        consumerOpenid: 'u-consumer',
      },
    }),
    getCategoryById: async () => null,
  };

  Module._load = function (request, parent) {
    if (request === 'wx-server-sdk') return { DYNAMIC_CURRENT_ENV: 'test', init() {} };
    if (parent && parent.filename === handlerPath && request === '../shared/helpers') {
      return mockHelpers;
    }
    return originalLoad.apply(this, arguments);
  };
  delete require.cache[handlerPath];
  let handler;
  try {
    handler = require(handlerPath);
  } finally {
    Module._load = originalLoad;
  }

  const res = await handler.getRecord('u-owner', { recordId: 'rec-1' });
  assert.equal(res.success, true);
  assert.equal(usersStarted, true);
  assert.equal(accountsStarted, true);
  assert.equal(usersSawAccountsStarted, true, 'getUsersByOpenids 与 attachRecordAccounts 应并行启动');
  assert.deepEqual(resolvedAvatarOpenids, ['u-owner'], '仅应对记账人解析头像');
  assert.equal(res.data.record.memberAvatar, 'https://cdn.example.com/owner.png');
  assert.equal(res.data.record.memberName, '记账人');
  assert.equal(res.data.record.familyDisplay.payerName, '付款人');
  assert.equal(res.data.record.familyDisplay.consumerName, '消费人');
  assert.equal(res.data.record.account, '招行卡');
});

test('前端 record-detail-nav：消费即焚、跨账本不错传账本名、本人头像兜底', () => {
  const nav = require('../miniprogram/utils/record-detail-nav');
  const app = {
    globalData: {
      openid: 'u-self',
      user: { nickName: '我自己', avatarUrl: 'cloud://env/self.png' },
      currentLedger: { _id: 'L1', name: '当前账本', type: 'personal' },
    },
  };

  // 1. 跨账本流水不透传当前账本名，本人缺头像时兜底 globalData.user
  const prefill = nav.stageRecordDetailPrefill(app, {
    id: 'r-cross',
    ledgerId: 'L-other',
    type: 'expense',
    amount: 28,
    ownerOpenid: 'u-self',
  }, { now: 1000 });
  assert.equal(prefill.ledgerName, '');
  assert.equal(prefill.record.memberName, '我自己');
  assert.equal(prefill.record.memberAvatar, 'cloud://env/self.png');

  // 2. 消费即焚
  const consumed = nav.consumeRecordDetailPrefill(app, 'r-cross', 2000);
  assert.ok(consumed);
  assert.equal(app.globalData.pendingRecordDetailPrefill, null);
  assert.equal(nav.consumeRecordDetailPrefill(app, 'r-cross', 2000), null);

  // 3. 超时失效
  nav.stageRecordDetailPrefill(app, { id: 'r-old', ledgerId: 'L1', amount: 10 }, { now: 1000 });
  assert.equal(nav.consumeRecordDetailPrefill(app, 'r-old', 1000 + nav.PREFILL_TTL_MS + 1), null);
  assert.equal(app.globalData.pendingRecordDetailPrefill, null);
});

test('详情页预填充秒开：首次 onShow 不重复请求、鉴权前不放开操作、回填后放开且后续 onShow 正常刷新', async (t) => {
  const nav = require('../miniprogram/utils/record-detail-nav');
  const cloudCalls = [];
  let resolveCloud;
  const { page, app, restore } = setupDetailPage((route, payload) => {
    cloudCalls.push({ route, payload });
    return new Promise((resolve) => { resolveCloud = resolve; });
  });
  t.after(restore);

  nav.stageRecordDetailPrefill(app, {
    id: 'r-1',
    ledgerId: 'L1',
    type: 'expense',
    amount: 32.5,
    categoryName: '餐饮',
    date: '2026-11-24',
    account: '微信',
    memberName: '小蜜蜂',
    memberAvatar: 'https://cdn.example.com/a.png',
  });

  page.onLoad({ id: 'r-1', ledgerId: 'L1' });
  // 立即退出 loading 并渲染预填充内容，但权限未就绪
  assert.equal(page.data.loading, false);
  assert.equal(page.data.isPrefilled, true);
  assert.equal(page.data.permissionsReady, false);
  assert.equal(page.data.record.amountFormatted, '32.50');
  assert.equal(page.data.record.canEdit, false);
  assert.equal(page.data.record.canDelete, false);
  assert.equal(cloudCalls.length, 1);

  // 紧跟 onLoad 的首次 onShow 绝不重复发起 record/get
  page.onShow();
  assert.equal(cloudCalls.length, 1);

  // 后台 record/get 返回后：权限放开，更新真实数据
  resolveCloud({
    record: {
      _id: 'r-1',
      ledgerId: 'L1',
      type: 'expense',
      amount: 35,
      categoryName: '餐饮',
      date: '2026-11-24',
      account: '招行卡',
      memberName: '小蜜蜂',
      memberAvatar: 'https://cdn.example.com/a.png',
    },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
    canDelete: true,
  });
  await new Promise((r) => setImmediate(r));

  assert.equal(page.data.isPrefilled, false);
  assert.equal(page.data.permissionsReady, true);
  assert.equal(page.data.record.amountFormatted, '35.00');
  assert.equal(page.data.record.canEdit, true);
  assert.equal(page.data.record.canDelete, true);

  // 从编辑页返回再次触发 onShow 时，正常静默刷新
  page.onShow();
  assert.equal(cloudCalls.length, 2);
});

test('详情页预填充失败语义：RECORD_NOT_FOUND 强制清空，网络失败保留内容且不放开权限', async (t) => {
  const nav = require('../miniprogram/utils/record-detail-nav');
  let nextErr = null;
  const { page, app, restore } = setupDetailPage(async () => {
    throw nextErr;
  });
  t.after(restore);

  // 1. 网络错误：保留预填充内容，提示可重试，permissionsReady 仍为 false
  nextErr = Object.assign(new Error('network timeout'), { code: 'NETWORK_ERROR' });
  nav.stageRecordDetailPrefill(app, { id: 'r-net', ledgerId: 'L1', amount: 18, categoryName: '交通' });
  page.onLoad({ id: 'r-net', ledgerId: 'L1' });
  await new Promise((r) => setImmediate(r));
  assert.ok(page.data.record, '网络抖动时保留预填充内容');
  assert.equal(page.data.refreshFailed, true);
  assert.equal(page.data.permissionsReady, false);

  // 2. 服务端返回 RECORD_NOT_FOUND：fail-closed 清空预填充
  nextErr = Object.assign(new Error('记录不存在'), { code: 'RECORD_NOT_FOUND' });
  nav.stageRecordDetailPrefill(app, { id: 'r-del', ledgerId: 'L1', amount: 18, categoryName: '交通' });
  page.onLoad({ id: 'r-del', ledgerId: 'L1' });
  await new Promise((r) => setImmediate(r));
  assert.equal(page.data.record, null);
  assert.equal(page.data.permissionsReady, false);
  assert.equal(page.data.isPrefilled, false);
});

test('详情页并发防线与头像容错：旧响应不覆盖新响应、非 HTTP 头像不调 previewImage、加载失败回退默认图', async (t) => {
  const resolvers = [];
  const { page, previewCalls, restore } = setupDetailPage(() => new Promise((r) => resolvers.push(r)));
  t.after(restore);

  const p1 = page.fetchRecordDetail('r-1');
  const p2 = page.fetchRecordDetail('r-1', { silent: true });

  // 第 2 次请求先返回，第 1 次请求晚返回，旧响应必须被丢弃
  resolvers[1]({
    record: { _id: 'r-1', amount: 99, date: '2026-11-24', memberAvatar: 'cloud://env/raw.png' },
    ledger: { _id: 'L1', name: '最新账本', type: 'personal' },
    canEdit: true,
    canDelete: true,
  });
  await p2;
  assert.equal(page.data.record.amountFormatted, '99.00');

  resolvers[0]({
    record: { _id: 'r-1', amount: 11, date: '2026-11-24', memberAvatar: 'https://cdn.example.com/old.png' },
    ledger: { _id: 'L1', name: '旧账本', type: 'personal' },
    canEdit: false,
    canDelete: false,
  });
  await p1;
  assert.equal(page.data.record.amountFormatted, '99.00');
  assert.equal(page.data.ledgerName, '最新账本');

  // cloud:// 头像不触发 previewImage
  page.previewMemberAvatar();
  assert.equal(previewCalls.length, 0);

  // 图片加载失败回退默认头像
  page.onMemberAvatarError();
  assert.equal(page.data.record.memberAvatar, '/images/avatars/anon.svg');

  // https:// 头像正常预览
  page.setData({ record: { ...page.data.record, memberAvatar: 'https://cdn.example.com/ok.png' } });
  page.previewMemberAvatar();
  assert.equal(previewCalls.length, 1);
  assert.equal(previewCalls[0].current, 'https://cdn.example.com/ok.png');
});

test('静态契约：4 个列表入口统一使用 navigateToRecordDetail，详情页具备权限占位与头像容错', () => {
  const callers = [
    'miniprogram/pages/index/index.js',
    'miniprogram/pkg-record/calendar/calendar.js',
    'miniprogram/pkg-record/record/search.js',
    'miniprogram/pkg-record/account/detail.js',
  ];
  for (const rel of callers) {
    const src = read(rel);
    assert.match(src, /record-detail-nav/, `${rel} 应引入 record-detail-nav`);
    assert.match(src, /navigateToRecordDetail\(/, `${rel} 应使用 navigateToRecordDetail 跳转详情`);
  }

  const wxml = read('miniprogram/pkg-record/record/detail.wxml');
  assert.match(wxml, /wx:if="\{\{!permissionsReady\}\}" class="action-bar-pending"/);
  assert.match(wxml, /binderror="onMemberAvatarError"/);
});
