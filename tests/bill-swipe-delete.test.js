const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const {
  computeSwipeMetrics,
  resolveSwipeOutcome,
  removeRecordFromGroupedRecords,
} = require('../miniprogram/utils/swipe-delete-helper');

const ROOT = path.join(__dirname, '../miniprogram');

test('swipe-delete-helper: 物理阈值换算与吸附/过半删除判定准确', () => {
  // 375px 标准视口下，首页 inset=68rpx -> actionWidth=80, A=40, rowWidth=341, half=170.5
  const homeMetrics = computeSwipeMetrics(375, 68);
  assert.equal(homeMetrics.actionWidthPx, 80);
  assert.equal(homeMetrics.snapThresholdPx, 40);
  assert.equal(homeMetrics.rowWidthPx, 341);
  assert.equal(homeMetrics.directDeleteThresholdPx, 170.5);

  // 搜索页 inset=48rpx -> rowWidth=351, half=175.5
  const searchMetrics = computeSwipeMetrics(375, 48);
  assert.equal(searchMetrics.rowWidthPx, 351);
  assert.equal(searchMetrics.directDeleteThresholdPx, 175.5);

  // 异常视口回退到 375
  const fallbackMetrics = computeSwipeMetrics(0, 68);
  assert.equal(fallbackMetrics.actionWidthPx, 80);
  assert.equal(fallbackMetrics.snapThresholdPx, 40);

  // 拖动距离 < 40px 弹回；>= 40px 且 < 一半宽度吸附展开；>= 一半宽度直接触发删除
  assert.equal(resolveSwipeOutcome({ offsetX: -39, startOffset: 0, ...homeMetrics }), 'close');
  assert.equal(resolveSwipeOutcome({ offsetX: -40, startOffset: 0, ...homeMetrics }), 'open');
  assert.equal(resolveSwipeOutcome({ offsetX: -120, startOffset: 0, ...homeMetrics }), 'open');
  assert.equal(resolveSwipeOutcome({ offsetX: -170.5, startOffset: 0, ...homeMetrics }), 'direct-delete');
  assert.equal(resolveSwipeOutcome({ offsetX: -240, startOffset: 0, ...homeMetrics }), 'direct-delete');

  // 展开态右滑收起：拖回 >= 24px（剩余 <= 56px）收起，否则保持展开
  assert.equal(resolveSwipeOutcome({ offsetX: -56, startOffset: -80, ...homeMetrics }), 'close');
  assert.equal(resolveSwipeOutcome({ offsetX: -65, startOffset: -80, ...homeMetrics }), 'open');

  // 向右越界（offsetX >= 0）始终收起
  assert.equal(resolveSwipeOutcome({ offsetX: 12, startOffset: 0, ...homeMetrics }), 'close');
});

test('swipe-delete-helper: removeRecordFromGroupedRecords 精确重算当日小计并清理空分组', () => {
  const groups = [
    {
      date: '2026-11-25',
      dayExpense: 30.3,
      dayIncome: 100,
      dayExpenseFormatted: '30.30',
      dayIncomeFormatted: '100.00',
      items: [
        { id: 'r1', type: 'expense', isExpense: true, amount: 10.1 },
        { id: 'r2', type: 'expense', isExpense: true, amount: 20.2 },
        { id: 'r3', type: 'income', isIncome: true, amount: 100 },
      ],
    },
    {
      date: '2026-11-24',
      dayExpense: 15,
      dayIncome: 0,
      dayExpenseFormatted: '15.00',
      dayIncomeFormatted: '0.00',
      items: [
        { id: 'r4', type: 'expense', isExpense: true, amount: 15 },
      ],
    },
  ];

  // 移除 r1 后，2026-11-25 小计应为 20.20 与 100.00
  const res1 = removeRecordFromGroupedRecords(groups, 'r1');
  assert.equal(res1.removed, true);
  assert.equal(res1.groupedRecords.length, 2);
  assert.equal(res1.groupedRecords[0].items.length, 2);
  assert.equal(res1.groupedRecords[0].dayExpenseFormatted, '20.20');
  assert.equal(res1.groupedRecords[0].dayIncomeFormatted, '100.00');

  // 移除 r4 后，2026-11-24 空分组应被移除
  const res2 = removeRecordFromGroupedRecords(res1.groupedRecords, 'r4');
  assert.equal(res2.removed, true);
  assert.equal(res2.groupedRecords.length, 1);
  assert.equal(res2.groupedRecords[0].date, '2026-11-25');
});

test('静态契约：swipe-delete.wxs 严格遵守 ES5 语法且首页与搜索页均已接入 300ms ease-out 动效', () => {
  const wxs = fs.readFileSync(path.join(ROOT, 'utils/swipe-delete.wxs'), 'utf8');
  assert.doesNotMatch(wxs, /\b(const|let)\b/, 'WXS 禁止使用 const/let');
  assert.doesNotMatch(wxs, /=>/, 'WXS 禁止使用箭头函数');
  assert.doesNotMatch(wxs, /`/, 'WXS 禁止使用模板字符串');
  assert.doesNotMatch(wxs, /Number\.isFinite/, 'WXS 禁止使用 Number.isFinite');
  assert.doesNotMatch(wxs, /\b(Number|String|Boolean|Object|Array)\s*\(/, 'WXS 禁止调用全局构造函数');
  assert.match(wxs, /300ms ease-out/, 'WXS 应当使用 300ms ease-out 吸附过渡');
  assert.match(wxs, /ownerInstance\.selectComponent/, 'WXS 应当通过 ownerInstance.selectComponent 操作节点');

  const indexWxml = fs.readFileSync(path.join(ROOT, 'pages/index/index.wxml'), 'utf8');
  const indexWxss = fs.readFileSync(path.join(ROOT, 'pages/index/index.wxss'), 'utf8');
  assert.match(indexWxml, /<wxs\s+src="\.\.\/\.\.\/utils\/swipe-delete\.wxs"\s+module="swipe"/);
  assert.match(indexWxml, /change:close-seq="\{\{swipe\.onCloseSignalChange\}\}"/);
  assert.doesNotMatch(indexWxml, /<view class="swipe-actions-right" wx:if=/, '右侧操作槽应常驻以支持跟手滑动');
  assert.match(indexWxss, /\.swipe-actions-right\s*\{[^}]*width:\s*0;[^}]*opacity:\s*0;/s, '默认 width:0 防止透明皮肤透红');
  assert.match(indexWxss, /\.record-row\s*\{[^}]*transition:\s*transform 300ms ease-out/s);
  assert.match(indexWxss, /\.swipe-cell-wrapper\.is-removing-collapse\s*\{[^}]*height:\s*0\s*!important;[^}]*transition:\s*height 300ms ease-out,\s*opacity 300ms ease-out/s);

  const searchWxml = fs.readFileSync(path.join(ROOT, 'pkg-record/record/search.wxml'), 'utf8');
  const searchWxss = fs.readFileSync(path.join(ROOT, 'pkg-record/record/search.wxss'), 'utf8');
  assert.match(searchWxml, /<wxs\s+src="\.\.\/\.\.\/utils\/swipe-delete\.wxs"\s+module="swipe"/);
  assert.match(searchWxml, /change:close-seq="\{\{swipe\.onCloseSignalChange\}\}"/);
  assert.doesNotMatch(searchWxml, /<view class="swipe-actions-right" wx:if=/, '搜索页右侧操作槽应常驻以支持跟手滑动');
  assert.match(searchWxss, /\.swipe-cell-wrapper\.is-removing-collapse\s*\{[^}]*height:\s*0\s*!important;\s*margin-bottom:\s*0\s*!important;/s);
});

function loadIndexPage(cloudImpl) {
  const pagePath = require.resolve('../miniprogram/pages/index/index');
  let definition;
  const navigations = [];
  const toasts = [];
  const invalidated = [];
  let vibrateCount = 0;

  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'l-1', name: '家庭', type: 'shared' } },
    invalidateDashboardCache: (id) => invalidated.push(id),
    whenLoginReady() {},
  });
  global.Page = (val) => { definition = val; };
  global.wx = {
    navigateTo: ({ url }) => navigations.push(url),
    showToast: (opts) => toasts.push(opts),
    vibrateShort: () => { vibrateCount += 1; },
    setStorageSync() {},
    getStorageSync: () => undefined,
  };

  const original = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/cloud') {
      return { callCloud: cloudImpl || (async () => ({})) };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
    async loadDashboardData() {},
  };
  return { page, navigations, toasts, invalidated, getVibrateCount: () => vibrateCount };
}

test('首页左滑交互：半宽直接唤起确认、取消弹回、确认删除失败 fail-closed、成功平滑退场移除', async () => {
  let shouldFail = false;
  const ctx = loadIndexPage(async (route) => {
    if (route === 'record/delete' && shouldFail) {
      throw new Error('网络异常');
    }
    return { ok: true };
  });
  const { page } = ctx;

  const sampleGroups = [
    {
      date: '2026-11-25',
      dayExpense: 88,
      dayIncome: 0,
      dayExpenseFormatted: '88.00',
      dayIncomeFormatted: '0.00',
      items: [
        { id: 'rec-1', type: 'expense', isExpense: true, amount: 38, categoryName: '餐饮', ledgerId: 'l-1' },
        { id: 'rec-2', type: 'expense', isExpense: true, amount: 50, categoryName: '交通', ledgerId: 'l-1' },
      ],
    },
  ];
  page.setData({
    currentLedger: { _id: 'l-1', name: '家庭' },
    groupedRecords: structuredClone(sampleGroups),
    hasRecords: true,
    appearance: { animationEnabled: false },
  });

  // 1. 超过半宽触发震动与二次确认弹窗
  page.onSwipeHalfThreshold();
  assert.equal(ctx.getVibrateCount(), 1);
  page.onSwipeDirectDelete({ id: 'rec-1', suppressTap: true });
  assert.equal(page.data.showDeleteModal, true);
  assert.equal(page.data.deletingRecord.id, 'rec-1');
  assert.equal(page.data.openedRecordId, 'rec-1');

  // 2. 拖动后防误跳详情
  page.onRecordTap({ currentTarget: { dataset: { item: sampleGroups[0].items[0] } } });
  assert.equal(ctx.navigations.length, 0);
  page._suppressNextTapUntil = 0;

  // 3. 取消删除应当收起滑开行
  const seqBeforeCancel = page.data.swipeCloseSeq;
  page.closeDeleteModal();
  assert.equal(page.data.showDeleteModal, false);
  assert.equal(page.data.openedRecordId, '');
  assert.equal(page.data.swipeCloseSeq, seqBeforeCancel + 1);

  // 4. 云端删除失败（fail-closed）：不移除本地行
  shouldFail = true;
  page.onSwipeDirectDelete({ id: 'rec-1', suppressTap: false });
  await page.confirmDeleteRecord();
  assert.equal(page.data.groupedRecords[0].items.length, 2);
  assert.equal(page.data.deletingLoading, false);

  // 5. 云端删除成功（关闭动效快速分支）：本地移除 rec-1 并重算小计
  shouldFail = false;
  await page.confirmDeleteRecord();
  assert.equal(page.data.showDeleteModal, false);
  assert.equal(page.data.groupedRecords[0].items.length, 1);
  assert.equal(page.data.groupedRecords[0].items[0].id, 'rec-2');
  assert.equal(page.data.groupedRecords[0].dayExpenseFormatted, '50.00');
  assert.deepEqual(ctx.invalidated, ['l-1']);
});

test('首页左滑删除动画态：开启动效时依次进入 lock -> collapse -> 移除', async () => {
  const ctx = loadIndexPage(async () => ({ ok: true }));
  const { page } = ctx;
  const phases = [];
  const origSetData = page.setData;
  page.setData = function (patch) {
    if (patch.removingPhase) phases.push(patch.removingPhase);
    origSetData.call(this, patch);
  };

  page.setData({
    currentLedger: { _id: 'l-1', name: '家庭' },
    groupedRecords: [
      {
        date: '2026-11-25',
        dayExpense: 38,
        dayIncome: 0,
        dayExpenseFormatted: '38.00',
        dayIncomeFormatted: '0.00',
        items: [{ id: 'rec-anim', type: 'expense', isExpense: true, amount: 38, categoryName: '餐饮', ledgerId: 'l-1' }],
      },
    ],
    hasRecords: true,
    appearance: { animationEnabled: true },
  });

  page.onSwipeDirectDelete({ id: 'rec-anim', suppressTap: false });
  await page.confirmDeleteRecord();

  assert.deepEqual(phases, ['lock', 'collapse']);
  assert.equal(page.data.removingRecordId, '');
  assert.equal(page.data.groupedRecords.length, 0);
  assert.equal(page.data.hasRecords, false);
});
