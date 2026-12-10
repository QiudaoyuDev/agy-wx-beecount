const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const insights = require('../miniprogram/utils/analytics-insights');

function loadWithMocks(relPath, mocks) {
  const fullPath = path.join(root, relPath);
  delete require.cache[require.resolve(fullPath)];
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    return origLoad.apply(this, arguments);
  };
  try {
    return require(fullPath);
  } finally {
    Module._load = origLoad;
  }
}

test('analytics-insights: buildComparisonBadge 覆盖月/年/全部与金额掩码', () => {
  const upExpense = insights.buildComparisonBadge({
    comparison: { enabled: true, expense: { delta: 460, rate: 12 } },
    mode: 'month',
    type: 'expense',
    hideAmounts: false,
  });
  assert.deepEqual(upExpense, { show: true, text: '较上月 ↑12%', tone: 'up-warn' });

  const maskedBalance = insights.buildComparisonBadge({
    comparison: { enabled: true, balance: { delta: 600, rate: 18 } },
    mode: 'month',
    type: 'balance',
    hideAmounts: true,
  });
  assert.equal(maskedBalance.show, true);
  assert.equal(maskedBalance.tone, 'down-good');
  assert.equal(maskedBalance.text.includes('600'), false);
  assert.match(maskedBalance.text, /••••/);

  const allHidden = insights.buildComparisonBadge({
    comparison: { enabled: true, expense: { delta: 100, rate: 10 } },
    mode: 'all',
    type: 'expense',
    hideAmounts: false,
  });
  assert.equal(allHidden.show, false);
});

test('analytics-insights: buildBudgetPace 覆盖稳健/偏快/超支/未设预算与 3 月均值', () => {
  const recentMonths = [
    { key: '2026-08', expense: 3600 },
    { key: '2026-09', expense: 4200 },
    { key: '2026-10', expense: 4500 },
    { key: '2026-11', expense: 3000 },
  ];

  const healthy = insights.buildBudgetPace({
    budget: { enabled: true, amount: 6000, spent: 2500 },
    recentMonths,
    mode: 'month',
    type: 'expense',
    isCurrentPeriod: true,
    currentYear: 2026,
    currentMonth: 11,
    todayDay: 15,
    isOwner: true,
    hideAmounts: false,
  });
  assert.equal(healthy.show, true);
  assert.equal(healthy.state, 'healthy');
  assert.equal(healthy.timeProgressPct, 50);
  assert.equal(healthy.usedPct, 42);

  const fast = insights.buildBudgetPace({
    budget: { enabled: true, amount: 5000, spent: 3500 },
    recentMonths,
    mode: 'month',
    type: 'expense',
    isCurrentPeriod: true,
    currentYear: 2026,
    currentMonth: 11,
    todayDay: 15,
    isOwner: true,
    hideAmounts: false,
  });
  assert.equal(fast.state, 'fast');

  const over = insights.buildBudgetPace({
    budget: { enabled: true, amount: 3000, spent: 3450 },
    recentMonths,
    mode: 'month',
    type: 'expense',
    isCurrentPeriod: true,
    currentYear: 2026,
    currentMonth: 11,
    todayDay: 15,
    isOwner: true,
    hideAmounts: true,
  });
  assert.equal(over.state, 'over');
  assert.equal(over.overAmountText, '••••');
  assert.equal(over.statusLabel.includes('450'), false);

  const unset = insights.buildBudgetPace({
    budget: { enabled: false, amount: 0, spent: 3000 },
    recentMonths,
    mode: 'month',
    type: 'expense',
    isCurrentPeriod: true,
    currentYear: 2026,
    currentMonth: 11,
    todayDay: 15,
    isOwner: true,
    hideAmounts: false,
  });
  assert.equal(unset.show, true);
  assert.equal(unset.state, 'unset');
  assert.equal(unset.recent3mAvg, 4100);
});

test('analytics-insights: buildSmartDiagnostics、buildDeepReport 与 buildTopRecordsSummary 覆盖图标、堆叠图、弹层动作与隐私掩码', () => {
  const categoriesList = [
    {
      name: '餐饮',
      icon: 'category-food',
      iconPath: '/icons/category/category-food.svg',
      colorFamily: 'amber',
      color: '#F59E0B',
      count: 24,
      amountNum: 1580,
      previousAmount: 1120,
      rateVal: 36,
      percent: '36.0%',
      budgetTag: '超预算',
      budgetOver: true,
    },
    {
      name: '购物',
      icon: 'category-shopping',
      iconPath: '/icons/category/category-shopping.svg',
      colorFamily: 'pink',
      color: '#EC4899',
      count: 6,
      amountNum: 1140,
      previousAmount: 620,
      rateVal: 26,
      percent: '26.0%',
    },
  ];
  const topRecords = [
    { amount: 780 },
    { amount: 620 },
  ];
  const budgetPace = {
    show: true,
    state: 'fast',
    timeProgressPct: 50,
    usedPct: 72,
    remainingDays: 15,
    projectedText: '••••',
    dailyAvailableText: '••••',
  };

  const diagMasked = insights.buildSmartDiagnostics({
    mode: 'month',
    type: 'expense',
    overview: { expense: 4320, dayCount: 15 },
    categoriesList,
    topRecords,
    budgetPace,
    isOwner: true,
    hideAmounts: true,
  });
  assert.equal(diagMasked.length, 3);
  assert.equal(diagMasked[0].id, 'budget-pace');
  assert.equal(diagMasked[1].id, 'cat-surge');
  assert.equal(diagMasked[2].id, 'large-concentration');
  assert.equal(diagMasked[2].actionType, 'top-sheet');
  for (const item of diagMasked) {
    assert.equal(item.text.includes('460'), false, '隐私开启时不应泄露环比差额');
    assert.equal(item.text.includes('1400'), false, '隐私开启时不应泄露大额合计');
  }

  const reportMasked = insights.buildDeepReport({
    mode: 'month',
    type: 'expense',
    periodLabel: '2026年11月',
    overview: { income: 10000, expense: 4320, balance: 5680, recordCount: 42 },
    comparison: { enabled: true, expense: { delta: 460 } },
    comparisonBadge: { show: true, text: '较上月 ↑12%', tone: 'up-warn' },
    categoriesList,
    topRecords,
    budgetPace,
    isOwner: true,
    hideAmounts: true,
  });
  assert.equal(reportMasked.kpiCards.length, 3);
  assert.equal(reportMasked.kpiCards[0].value, '••••');
  assert.equal(reportMasked.stackSegments.length, 2);
  assert.equal(reportMasked.findings.length, 3);
  assert.equal(reportMasked.findings[0].useCategoryIcon, true);
  assert.equal(reportMasked.findings[0].icon, 'category-food');
  assert.equal(reportMasked.budgetPlans.length, 2);
  assert.equal(reportMasked.budgetPlans[0].iconPath, '/icons/category/category-food.svg');
  assert.equal(reportMasked.budgetPlans[0].colorFamily, 'amber');
  assert.equal(reportMasked.budgetPlans[0].suggestedText, '••••');

  const topSummaryMasked = insights.buildTopRecordsSummary({
    topRecords,
    periodTotal: 4320,
    hideAmounts: true,
  });
  assert.equal(topSummaryMasked.count, 2);
  assert.equal(topSummaryMasked.sumText, '••••');
  assert.equal(topSummaryMasked.sharePct, 32);
});

test('analytics-insights: buildTrendSeries 严格展示当月每日、当年12月与全部趋势及 X 轴采样', () => {
  const daily = Array.from({ length: 20 }, (_, i) => ({
    key: `2026-11-${String(i + 1).padStart(2, '0')}`,
    label: `${i + 1}日`,
    expense: (i + 1) * 10,
    income: 0,
  }));
  const recentMonths = [
    { key: '2026-10', label: '10月', expense: 300, income: 1000 },
    { key: '2026-11', label: '11月', expense: 500, income: 1200 },
  ];
  const monthDaily = insights.buildTrendSeries({
    res: { trend: daily, recentMonths },
    mode: 'month',
    type: 'expense',
  });
  assert.equal(monthDaily.bars.length, 20);
  assert.equal(monthDaily.granularityLabel, '按日走势');
  assert.equal(monthDaily.xLabels.length, 6);
  assert.equal(monthDaily.xLabels[0].index, 0);
  assert.equal(monthDaily.xLabels[5].index, 19);

  const yearMonths = Array.from({ length: 12 }, (_, i) => ({
    key: `2026-${String(i + 1).padStart(2, '0')}`,
    label: `${i + 1}月`,
    expense: 1000 + i * 100,
    income: 5000,
  }));
  const yearTrend = insights.buildTrendSeries({
    res: {
      trend: yearMonths,
      recentYearTrend: [
        { key: '2025', label: '2025', expense: 40000, income: 100000 },
        { key: '2026', label: '2026', expense: 35000, income: 110000 },
      ],
    },
    mode: 'year',
    type: 'expense',
  });
  assert.equal(yearTrend.bars.length, 12);
  assert.equal(yearTrend.granularityLabel, '按月走势');
  assert.equal(yearTrend.selectedIndex, 11);

  const allMode = insights.buildTrendSeries({
    res: {
      trend: [{ key: '2026', label: '2026年', expense: 35000, income: 110000 }],
      trendMeta: { granularity: 'year' },
    },
    mode: 'all',
    type: 'balance',
  });
  assert.equal(allMode.bars.length, 1);
  assert.equal(allMode.granularityLabel, '按年汇总');
});

test('analysis.handler.js: 返回 previousAmount、categoryBudgets、多模式 topRecords 且保持 2 次记录扫描', async () => {
  let recordScanCalls = 0;
  const rows = [
    { _id: 'r1', ledgerId: 'l1', date: '2026-11-10', type: 'expense', amount: 180, categoryId: 'c1', categoryName: '餐饮', note: '聚餐' },
    { _id: 'r2', ledgerId: 'l1', date: '2026-11-08', type: 'income', amount: 5000, categoryId: 'c2', categoryName: '工资', note: '月薪' },
  ];
  const handler = loadWithMocks('cloudfunctions/yueji/handlers/analysis.handler.js', {
    '../shared/helpers': {
      db: {
        collection: (name) => ({
          aggregate: () => ({
            match() { return this; },
            group() { return this; },
            async end() {
              return {
                list: [
                  { _id: { period: '2026-11', type: 'expense' }, total: 18000 },
                  { _id: { period: '2026-11', type: 'income' }, total: 500000 },
                ],
              };
            },
          }),
          where: (q) => ({
            field() { return this; },
            orderBy() { return this; },
            skip() { return this; },
            limit() { return this; },
            async get() {
              if (name === 'records') {
                recordScanCalls += 1;
                const isPrev = q.date && q.date.s === '2026-10-01';
                return {
                  data: isPrev
                    ? [{ _id: 'p1', ledgerId: 'l1', date: '2026-10-10', type: 'expense', amount: 100, categoryId: 'c1', categoryName: '餐饮' }]
                    : rows,
                };
              }
              return { data: [] };
            },
          }),
        }),
      },
      _: { gte: (s) => ({ and: (e) => ({ s, e }) }), lt: (e) => e, in: (v) => v },
      $: { substr: (a) => a, sum: (a) => a, floor: (a) => a, add: (a) => a, multiply: (a) => a },
      ok: (d) => ({ success: true, data: d }),
      getLedgerForUser: async () => ({
        _id: 'l1',
        type: 'personal',
        syncRevision: 2,
        budgetEnabled: true,
        monthlyBudget: 2000,
        categoryBudgets: [{ categoryId: 'c1', categoryName: '餐饮', monthlyBudget: 500 }],
      }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      getUsersByOpenids: async () => ({}),
      getCurrentMonthRange: () => ({ year: 2026, month: 11, day: 10, start: '2026-11-01', end: '2026-12-01' }),
      makeDateText: (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      addMonth: (y, m, d) => {
        const dt = new Date(Date.UTC(y, m - 1 + d, 1));
        return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
      },
    },
  });

  const res = await handler.getAnalysis('u1', { ledgerId: 'l1', mode: 'month', anchor: '2026-11', analysisView: true });
  assert.equal(recordScanCalls, 2);
  assert.equal(res.data.categories[0].previousAmount, 100);
  assert.equal(res.data.budget.categoryBudgets.length, 1);
  assert.equal(res.data.budget.categoryBudgets[0].monthlyBudget, 500);
  assert.equal(res.data.topExpenseRecords.length, 1);
  assert.equal(res.data.topIncomeRecords.length, 1);
  assert.equal(res.data.topIncomeRecords[0].categoryName, '工资');
});

test('结构守卫：新版洞察页（周/月/年）、底部抽屉弹窗与账本成员统计对齐', () => {
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  const analyticsWxss = read('miniprogram/pages/analytics/analytics.wxss');
  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  const searchJs = read('miniprogram/pkg-record/record/search.js');

  assert.doesNotMatch(analyticsWxml, /class="insight-section/);
  assert.doesNotMatch(analyticsWxml, /结余 = 收入 − 支出/);
  assert.doesNotMatch(analyticsWxml, /data-type="balance"/);
  assert.match(analyticsWxml, /class="cat-sheet-panel/);
  assert.doesNotMatch(analyticsWxml, /class="cat-accordion"/);
  assert.doesNotMatch(analyticsWxml, /class="cal-grid"/);
  assert.match(analyticsWxml, /账本成员统计/);
  assert.match(analyticsWxml, /class="week-days-strip"/);
  assert.match(analyticsWxml, /我是有底线的～/);
  assert.match(analyticsJs, /pieSelectedIndex:\s*-1/);
  assert.match(analyticsWxss, /\.cat-name-pct\s*\{[\s\S]*text-overflow:\s*ellipsis;/);
  assert.match(analyticsJs, /require\("\.\.\/\.\.\/utils\/analytics-insights"\)/);
  assert.match(analyticsJs, /require\("\.\.\/\.\.\/utils\/analytics-charts"\)/);
  assert.match(searchJs, /options\.accountName/);
});

test('analytics-insights & data-cache & analytics-charts: 新增周度、日历、差额与环图命中单测', () => {
  const { getPeriodStaleTimeMs, STALE_TIMES } = require('../miniprogram/utils/data-cache');
  const { hitTestDonutSlice } = require('../miniprogram/utils/analytics-charts');

  // 1) buildComparisonBadge week
  const weekBadge = insights.buildComparisonBadge({
    comparison: { enabled: true, expense: { delta: 120, rate: 15 } },
    mode: 'week',
    type: 'expense',
    hideAmounts: false,
  });
  assert.deepEqual(weekBadge, { show: true, text: '较上周 ↑15%', tone: 'up-warn' });

  // 2) getWeekRangeParts
  const wInfo = insights.getWeekRangeParts('2026-12-09', '2026-12-09');
  assert.equal(wInfo.weekStart, '2026-12-07');
  assert.equal(wInfo.weekEnd, '2026-12-13');
  assert.equal(wInfo.isCurrentWeek, true);
  assert.equal(wInfo.canGoNext, false);
  assert.equal(wInfo.days.length, 7);
  assert.equal(wInfo.days[2].isToday, true);
  assert.equal(wInfo.days[3].isFuture, true);

  // 3) buildMonthCalendarGrid + hideAmounts
  const cells = insights.buildMonthCalendarGrid({
    year: 2026,
    month: 12,
    trend: [{ key: '2026-12-07', expense: 1238, income: 0 }],
    type: 'expense',
    todayParts: { dateText: '2026-12-09' },
    hideAmounts: true,
  });
  const day7 = cells.find((c) => !c.empty && c.day === 7);
  assert.equal(day7.amountText, '••');

  // 4) buildCategoryDelta + findPeakMonthIndex
  assert.deepEqual(insights.buildCategoryDelta(300, 200, 'expense', false), { text: '+¥100.00', tone: 'up' });
  assert.deepEqual(insights.buildCategoryDelta(300, 200, 'expense', true), { text: '••••', tone: 'flat' });
  assert.equal(
    insights.findPeakMonthIndex([{ expense: 100 }, { expense: 500 }, { expense: 200 }], 'expense'),
    1
  );

  // 5) data-cache week stale time
  const nowMs = Date.UTC(2026, 11, 9, 8, 0, 0);
  assert.equal(getPeriodStaleTimeMs({ mode: 'week', weekStart: '2026-12-07', now: nowMs }), STALE_TIMES.CURRENT_MONTH_MS);
  assert.equal(getPeriodStaleTimeMs({ mode: 'week', weekStart: '2026-11-30', now: nowMs }), STALE_TIMES.HISTORY_PERIOD_MS);

  // 6) hitTestDonutSlice
  const geom = {
    cx: 100,
    cy: 100,
    innerR: 30,
    outerR: 60,
    slices: [
      { idx: 0, startAng: -Math.PI / 2, endAng: Math.PI / 2 },
      { idx: 1, startAng: Math.PI / 2, endAng: 1.5 * Math.PI },
    ],
  };
  assert.equal(hitTestDonutSlice(145, 100, geom), 0);
  assert.equal(hitTestDonutSlice(55, 100, geom), 1);
  assert.equal(hitTestDonutSlice(100, 100, geom), -1);
});

test('analysis.handler.js: week 完整上周桶、incomeAccounts、accounts.recordCount 与分类 topRecords', async () => {
  let recordScanCalls = 0;
  const curRows = [
    { _id: 'r1', ledgerId: 'l1', date: '2026-12-07', type: 'expense', amount: 180, categoryId: 'c1', categoryName: '餐饮', account: '微信', note: '午餐' },
    { _id: 'r2', ledgerId: 'l1', date: '2026-12-08', type: 'expense', amount: 300, categoryId: 'c1', categoryName: '餐饮', account: '微信', note: '聚餐' },
    { _id: 'r3', ledgerId: 'l1', date: '2026-12-08', type: 'income', amount: 5000, categoryId: 'c2', categoryName: '工资', account: '招行卡', note: '月薪' },
  ];
  const prevRows = [
    { _id: 'p1', ledgerId: 'l1', date: '2026-11-30', type: 'expense', amount: 100, categoryId: 'c1', categoryName: '餐饮', account: '微信' },
    { _id: 'p2', ledgerId: 'l1', date: '2026-12-06', type: 'expense', amount: 250, categoryId: 'c1', categoryName: '餐饮', account: '微信' },
  ];
  const handler = loadWithMocks('cloudfunctions/yueji/handlers/analysis.handler.js', {
    '../shared/helpers': {
      db: {
        collection: (name) => ({
          where: (q) => ({
            field() { return this; },
            orderBy() { return this; },
            skip() { return this; },
            limit() { return this; },
            async get() {
              if (name === 'records') {
                recordScanCalls += 1;
                const isPrev = q.date && q.date.s === '2026-11-30';
                return { data: isPrev ? prevRows : curRows };
              }
              return { data: [] };
            },
          }),
        }),
      },
      _: { gte: (s) => ({ and: (e) => ({ s, e }) }), lt: (e) => e, in: (v) => v },
      $: {},
      ok: (d) => ({ success: true, data: d }),
      getLedgerForUser: async () => ({ _id: 'l1', type: 'personal', syncRevision: 3 }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      getUsersByOpenids: async () => ({}),
      getCurrentMonthRange: () => ({ year: 2026, month: 12, day: 9, start: '2026-12-01', end: '2027-01-01' }),
      makeDateText: (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      addMonth: (y, m, d) => {
        const dt = new Date(Date.UTC(y, m - 1 + d, 1));
        return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
      },
    },
  });

  const res = await handler.getAnalysis('u1', { ledgerId: 'l1', mode: 'week', anchor: '2026-12-09', analysisView: true });
  assert.equal(recordScanCalls, 2);
  assert.equal(res.data.previousTrend.length, 7);
  assert.equal(res.data.previousTrend[6].expense, 250);
  assert.equal(res.data.accounts[0].recordCount, 2);
  assert.equal(res.data.incomeAccounts[0].name, '招行卡');
  assert.equal(res.data.incomeAccounts[0].recordCount, 1);
  assert.equal(res.data.topExpenseRecords.length, 2);
  assert.equal(res.data.categories[0].topRecords.length, 2);
  assert.equal(res.data.categories[0].topRecords[0].amount, 300);
});
