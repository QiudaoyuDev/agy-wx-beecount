const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const {
  groupCategories,
  applyCategoryIcons,
} = require('../cloudfunctions/yueji/analysis.helpers');
const { getCategoryMeta, CATEGORY_COLOR_FAMILIES } = require('../miniprogram/utils/icons');

function loadAnalysisHandlerWithData({ records, categories, ledger }, t) {
  const originalLoad = Module._load;
  const command = {
    gte: (start) => ({ and: (end) => ({ start, end: end.end }) }),
    lt: (end) => ({ end }),
    in: (values) => ({ values }),
  };
  const db = {
    collection(name) {
      return {
        where(query) {
          return {
            field() { return this; },
            orderBy() { return this; },
            skip() { return this; },
            limit() { return this; },
            async get() {
              if (name === 'records') {
                return {
                  data: records.filter(
                    (r) =>
                      r.ledgerId === query.ledgerId &&
                      (!query.date || (r.date >= query.date.start && r.date < query.date.end))
                  ),
                };
              }
              if (name === 'categories') {
                return {
                  data: categories.filter((c) => {
                    if (c.ledgerId !== query.ledgerId) return false;
                    if (query._id && Array.isArray(query._id.values)) {
                      return query._id.values.includes(c._id);
                    }
                    return true;
                  }),
                };
              }
              return { data: [] };
            },
          };
        },
      };
    },
  };

  const makeDateText = (y, m, d) =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const addMonth = (year, month, delta) => {
    const date = new Date(Date.UTC(year, month - 1 + delta, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
  };
  const fakeHelpers = {
    db,
    _: command,
    ok: (data) => ({ data }),
    getLedgerForUser: async () => ledger,
    getLedgerRole: () => 'owner',
    assertReadable() {},
    getUsersByOpenids: async () => ({}),
    getCurrentMonthRange: () => ({
      year: 2026,
      month: 11,
      day: 22,
      start: '2026-11-01',
      end: '2026-12-01',
    }),
    makeDateText,
    addMonth,
  };

  const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/analysis.handler.js');
  delete require.cache[handlerPath];
  Module._load = function (request, parent) {
    if (
      request === '../shared/helpers' &&
      parent &&
      parent.filename &&
      /[/\\]analysis\.handler\.js$/.test(parent.filename)
    ) {
      return fakeHelpers;
    }
    return originalLoad.apply(this, arguments);
  };

  let handler;
  try {
    handler = require(handlerPath);
  } finally {
    Module._load = originalLoad;
  }

  t.after(() => {
    delete require.cache[handlerPath];
  });
  return handler;
}

function loadAnalyticsPage({ storage = new Map(), responseByLedger = {} } = {}, t) {
  const previous = {
    Page: global.Page,
    getApp: global.getApp,
    wx: global.wx,
  };
  let definition = null;
  const app = {
    globalData: {
      isLoggedIn: true,
      openid: 'user-synthetic-1',
      currentLedger: { _id: 'ledger-a', name: '日常账本', syncRevision: 1 },
    },
    whenLoginReady(cb) {
      if (cb) cb({ currentLedger: this.globalData.currentLedger });
      return () => {};
    },
    getDashboardCacheRevision() {
      return 1;
    },
  };

  global.getApp = () => app;
  global.Page = (def) => {
    definition = def;
  };
  global.wx = {
    getStorageInfoSync: () => ({ keys: Array.from(storage.keys()) }),
    getStorageSync: (k) => (storage.has(k) ? storage.get(k) : ''),
    setStorageSync: (k, v) => {
      storage.set(k, v);
    },
    removeStorageSync: (k) => {
      storage.delete(k);
    },
    cloud: {
      callFunction: ({ data, success }) => {
        const ledgerId = (data && data.payload && data.payload.ledgerId) || 'ledger-a';
        const payload = responseByLedger[ledgerId] || responseByLedger.default;
        if (success) {
          success({ result: { success: true, data: payload } });
        }
      },
    },
  };

  const pagePath = require.resolve('../miniprogram/pages/analytics/analytics.js');
  delete require.cache[pagePath];
  require(pagePath);

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, done) {
      Object.assign(this.data, patch);
      if (done) done();
    },
  };
  page.data.currentLedger = app.globalData.currentLedger;
  page.data.currentYear = 2026;
  page.data.currentMonth = 11;

  t.after(() => {
    global.Page = previous.Page;
    global.getApp = previous.getApp;
    global.wx = previous.wx;
    delete require.cache[pagePath];
  });

  return { page, app };
}

test('后端 groupCategories 与 applyCategoryIcons 正确补齐自定义支出/收入分类图标、色族与历史大小写兼容', async (t) => {
  const ledger = { _id: 'ledger-ai', name: '家庭账本', type: 'personal', syncRevision: 3 };
  const categories = [
    { _id: 'cat-food', ledgerId: 'ledger-ai', type: 'expense', name: '餐饮', icon: 'category-food', colorFamily: 'amber' },
    { _id: 'cat-ai', ledgerId: 'ledger-ai', type: 'expense', name: 'AI', icon: 'Brain', colorFamily: 'indigo' },
    { _id: 'cat-ai-inc', ledgerId: 'ledger-ai', type: 'income', name: 'AI咨询', icon: 'Sparkles', colorFamily: 'emerald' },
  ];
  const records = [
    { _id: 'r1', ledgerId: 'ledger-ai', date: '2026-11-05', type: 'expense', amount: 120, categoryId: 'cat-food', categoryName: '餐饮', categoryIcon: 'category-food' },
    // 即使历史记录里保存了旧占位图标或旧图标，后端也应回填 categories 最新 icon 与 colorFamily
    { _id: 'r2', ledgerId: 'ledger-ai', date: '2026-11-08', type: 'expense', amount: 68, categoryId: 'cat-ai', categoryName: 'AI', categoryIcon: 'price-tag-3-line' },
    // 历史无 categoryId 且大小写不同的记录（"ai"）也能关联到自定义支出分类 "AI"
    { _id: 'r3', ledgerId: 'ledger-ai', date: '2026-11-09', type: 'expense', amount: 30, categoryId: '', categoryName: 'ai', categoryIcon: '' },
    // 自定义收入分类也应同时补齐 icon 与 colorFamily（不因 analysisType="expense" 而遗漏）
    { _id: 'r4', ledgerId: 'ledger-ai', date: '2026-11-10', type: 'income', amount: 500, categoryId: 'cat-ai-inc', categoryName: 'AI咨询', categoryIcon: 'price-tag-3-line' },
  ];

  const handler = loadAnalysisHandlerWithData({ records, categories, ledger }, t);
  const { data } = await handler.getAnalysis('user-1', {
    ledgerId: 'ledger-ai',
    mode: 'month',
    anchor: '2026-11',
    analysisView: true,
    analysisType: 'expense',
  });

  const aiExp = data.categories.find((c) => c.categoryId === 'cat-ai');
  assert.ok(aiExp, '支出 categories 应包含自定义分类 AI');
  assert.equal(aiExp.name, 'AI');
  assert.equal(aiExp.categoryIcon, 'Brain');
  assert.equal(aiExp.colorFamily, 'indigo');

  const legacyAi = data.categories.find((c) => !c.categoryId && c.name === 'ai');
  assert.ok(legacyAi, '应保留历史无 categoryId 的 ai 记录分组');
  assert.equal(legacyAi.categoryIcon, 'Brain');
  assert.equal(legacyAi.colorFamily, 'indigo');

  const aiInc = data.incomeCategories.find((c) => c.categoryId === 'cat-ai-inc');
  assert.ok(aiInc, '收入 incomeCategories 应补齐自定义分类元信息');
  assert.equal(aiInc.categoryIcon, 'Sparkles');
  assert.equal(aiInc.colorFamily, 'emerald');

  // 确认 groupCategories 不会被后来的占位图标或空名称覆盖已有图标/名称
  const grouped = groupCategories(
    [
      { type: 'expense', amount: 20, categoryId: 'cat-ai', categoryName: 'AI', categoryIcon: 'Brain' },
      { type: 'expense', amount: 15, categoryId: 'cat-ai', categoryName: '', categoryIcon: 'price-tag-3-line' },
    ],
    'expense'
  );
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].name, 'AI');
  assert.equal(grouped[0].categoryIcon, 'Brain');
  const applied = applyCategoryIcons(grouped, categories, 'expense');
  assert.equal(applied[0].categoryIcon, 'Brain');
  assert.equal(applied[0].colorFamily, 'indigo');
});

test('洞察页自定义分类 AI（第 5/6 名）图标与明细/详情一致，且占比图直接显示 AI 而不归为“其他”', async (t) => {
  const response = {
    overview: { income: 3000, expense: 1000, incomeCount: 1, expenseCount: 5, recordCount: 6 },
    categories: [
      { key: '["id","c1"]', categoryId: 'c1', name: '餐饮', categoryIcon: 'category-food', colorFamily: 'amber', amount: 400, count: 1 },
      { key: '["id","c2"]', categoryId: 'c2', name: '购物', categoryIcon: 'category-shopping', colorFamily: 'coral', amount: 250, count: 1 },
      { key: '["id","c3"]', categoryId: 'c3', name: '交通', categoryIcon: 'category-transport', colorFamily: 'azure', amount: 150, count: 1 },
      { key: '["id","c4"]', categoryId: 'c4', name: '日用', categoryIcon: 'category-daily', colorFamily: 'stone', amount: 120, count: 1 },
      { key: '["id","c5"]', categoryId: 'c5', name: 'AI', categoryIcon: 'Brain', colorFamily: 'indigo', amount: 80, count: 1 },
    ],
    incomeCategories: [
      { key: '["id","i1"]', categoryId: 'i1', name: 'AI顾问', categoryIcon: 'sparkles', colorFamily: 'amber', amount: 3000, count: 1 },
    ],
    recentMonths: [],
  };

  const { page } = loadAnalyticsPage({ responseByLedger: { default: response } }, t);
  await page.loadAnalysisData();

  // 1. 支出分类排行：AI 应使用 Brain 图标与 indigo 色族，与明细页 getCategoryMeta(record.categoryIcon || record.categoryName) 完全一致
  const expectedDetailMeta = getCategoryMeta('Brain', 'indigo');
  const aiRankItem = page.data.categoriesList.find((c) => c.name === 'AI');
  assert.ok(aiRankItem);
  assert.equal(aiRankItem.icon, 'Brain');
  assert.equal(aiRankItem.iconPath, expectedDetailMeta.iconPath);
  assert.equal(aiRankItem.iconPath, '/icons/category/Brain.svg');
  assert.equal(aiRankItem.colorFamily, 'indigo');
  assert.equal(aiRankItem.color, CATEGORY_COLOR_FAMILIES.indigo.color);

  // 2. 支出分类占比：共 5 个分类时，第 5 项 AI 直接展示为 "AI"，绝不被吞并改名为 "其他"
  assert.equal(page.data.pieCategories.length, 5);
  const aiPieItem = page.data.pieCategories.find((c) => c.name === 'AI');
  assert.ok(aiPieItem, '占比图应直接展示自定义分类 AI，不能被归并为“其他”');
  assert.equal(aiPieItem.amount, '80.00');
  assert.equal(aiPieItem.percent, '8.0%');
  assert.equal(aiPieItem.color, CATEGORY_COLOR_FAMILIES.indigo.color);
  assert.equal(page.data.pieCategories.some((c) => c.name === '其他'), false);

  // 3. 切换收入视角：大小写不一致的图标标识 "sparkles" 也能正确归一化为 "Sparkles" 并展示正确色族
  page.onTypeChange({ currentTarget: { dataset: { type: 'income' } } });
  assert.equal(page.data.categoriesList.length, 1);
  assert.equal(page.data.categoriesList[0].name, 'AI顾问');
  assert.equal(page.data.categoriesList[0].icon, 'Sparkles');
  assert.equal(page.data.categoriesList[0].iconPath, '/icons/category/Sparkles.svg');
  assert.equal(page.data.categoriesList[0].colorFamily, 'amber');
  assert.equal(page.data.pieCategories[0].name, 'AI顾问');
});

test('分类超过 6 项时尾部分类归并为“其余N类”且不与真实“其他”分类冲突，同时支持旧云函数 dashboard 回退与占位图标回退', async (t) => {
  const response = {
    overview: { income: 0, expense: 700, incomeCount: 0, expenseCount: 7, recordCount: 7 },
    // 模拟旧云函数：categories 中缺少自定义分类图标，但 dashboard.categories 有 applyCategoryIcons 结果
    dashboard: {
      type: 'expense',
      categories: [
        { key: '["id","c7"]', categoryId: 'c7', name: 'AI', categoryIcon: 'Laptop', colorFamily: 'indigo', amount: 20 },
      ],
    },
    categories: [
      { key: '["id","c1"]', categoryId: 'c1', name: '餐饮', categoryIcon: 'price-tag-3-line', amount: 200, count: 2 },
      { key: '["id","c2"]', categoryId: 'c2', name: '其他', categoryIcon: 'category-other', amount: 150, count: 1 },
      { key: '["id","c3"]', categoryId: 'c3', name: '交通', categoryIcon: 'category-transport', amount: 120, count: 1 },
      { key: '["id","c4"]', categoryId: 'c4', name: '购物', categoryIcon: 'category-shopping', amount: 100, count: 1 },
      { key: '["id","c5"]', categoryId: 'c5', name: '娱乐', categoryIcon: 'category-entertainment', amount: 80, count: 1 },
      { key: '["id","c6"]', categoryId: 'c6', name: '数码', categoryIcon: 'category-digital', amount: 30, count: 1 },
      { key: '["id","c7"]', categoryId: 'c7', name: 'AI', categoryIcon: 'price-tag-3-line', amount: 20, count: 1 },
    ],
    incomeCategories: [],
    recentMonths: [],
  };

  const { page } = loadAnalyticsPage({ responseByLedger: { default: response } }, t);
  await page.loadAnalysisData();

  // 占位图标 price-tag-3-line 在内置分类“餐饮”上应回退到 category-food.svg
  const foodItem = page.data.categoriesList.find((c) => c.name === '餐饮');
  assert.equal(foodItem.icon, 'category-food');
  assert.equal(foodItem.iconPath, '/icons/category/category-food.svg');

  // 自定义分类 AI 应通过 dashboard.categories 回退拿到 Laptop.svg
  const aiItem = page.data.categoriesList.find((c) => c.name === 'AI');
  assert.equal(aiItem.icon, 'Laptop');
  assert.equal(aiItem.iconPath, '/icons/category/Laptop.svg');
  assert.equal(aiItem.colorFamily, 'indigo');

  // 占比图：7 项超过 6 槽，展示前 5 项 + "其余2类"，不与真实“其他”重名或 key 冲突
  assert.equal(page.data.pieCategories.length, 6);
  const realOther = page.data.pieCategories.find((c) => c.name === '其他');
  const collapsedOther = page.data.pieCategories.find((c) => c.isCollapsedOther);
  assert.ok(realOther, '应保留真实“其他”分类');
  assert.ok(collapsedOther, '超出部分应归并为其余分类切片');
  assert.equal(collapsedOther.name, '其余2类');
  assert.equal(collapsedOther.amount, '50.00');
  assert.notEqual(realOther.key, collapsedOther.key);
  assert.equal(new Set(page.data.pieCategories.map((c) => c.key)).size, page.data.pieCategories.length);
});

test('多账本切换、金额隐私隐藏及模板 bee-category-icon 传参契约', async (t) => {
  const storage = new Map([['yueji_hide_amounts', true]]);
  const responseByLedger = {
    'ledger-a': {
      overview: { income: 0, expense: 100, incomeCount: 0, expenseCount: 1, recordCount: 1 },
      categories: [
        { key: '["id","a1"]', categoryId: 'a1', name: 'AI', categoryIcon: 'Brain', colorFamily: 'indigo', amount: 100, count: 1 },
      ],
      incomeCategories: [],
    },
    'ledger-b': {
      overview: { income: 0, expense: 200, incomeCount: 0, expenseCount: 1, recordCount: 1 },
      categories: [
        { key: '["id","b1"]', categoryId: 'b1', name: 'AI', categoryIcon: 'Code', colorFamily: 'azure', amount: 200, count: 1 },
      ],
      incomeCategories: [],
    },
  };

  const { page, app } = loadAnalyticsPage({ storage, responseByLedger }, t);
  page.onLoad();
  await new Promise(setImmediate);
  assert.equal(page.data.hideAmounts, true);
  assert.equal(page.data.categoriesList[0].icon, 'Brain');
  assert.equal(page.data.categoriesList[0].colorFamily, 'indigo');

  // 切换账本后缓存失效并按新账本自定义分类渲染
  app.globalData.currentLedger = { _id: 'ledger-b', name: '共享账本', syncRevision: 2 };
  storage.set('yueji_hide_amounts', false);
  page.onShow();
  await new Promise(setImmediate);
  assert.equal(page.data.hideAmounts, false);
  assert.equal(page.data.categoriesList[0].icon, 'Code');
  assert.equal(page.data.categoriesList[0].iconPath, '/icons/category/Code.svg');
  assert.equal(page.data.categoriesList[0].colorFamily, 'azure');

  // 验证 WXML 正确透传 family、使用唯一 key、并覆盖金额隐私隐藏
  const wxml = fs.readFileSync(
    path.join(__dirname, '../miniprogram/pages/analytics/analytics.wxml'),
    'utf8'
  );
  assert.match(wxml, /<bee-category-icon[\s\S]*?icon="\{\{item\.icon \|\| item\.name\}\}"[\s\S]*?src="\{\{item\.iconPath\}\}"[\s\S]*?family="\{\{item\.colorFamily\}\}"/);
  assert.match(wxml, /wx:for="\{\{pieCategories\}\}"\s+wx:key="key"/);
  assert.match(wxml, /wx:for="\{\{categoriesList\}\}"\s+wx:key="key"/);
  assert.match(wxml, /hideAmounts \? '••••'/);
});
