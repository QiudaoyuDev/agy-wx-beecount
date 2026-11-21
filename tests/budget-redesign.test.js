const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

function read(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function loadBudgetHandlerWithMock(mockState) {
  const handlerPath = require.resolve("../cloudfunctions/yueji/handlers/budget.handler.js");
  const helpersPath = require.resolve("../cloudfunctions/yueji/shared/helpers.js");
  const ledgerStatePath = require.resolve("../cloudfunctions/yueji/shared/ledger-state.js");
  const dashHelpersPath = require.resolve("../cloudfunctions/yueji/dashboard.helpers.js");

  const origLoad = Module._load;
  delete require.cache[handlerPath];

  const ledgerDoc = mockState.ledger;
  const fakeDb = {
    collection(name) {
      return {
        where(query) {
          return {
            orderBy() { return this; },
            limit() { return this; },
            async get() {
              if (name === "categories") {
                return { data: mockState.categories || [] };
              }
              if (name === "records") {
                return { data: mockState.records || [] };
              }
              return { data: [] };
            },
          };
        },
        doc() {
          return {
            async get() {
              return { data: ledgerDoc };
            },
            async update({ data }) {
              Object.keys(data).forEach((k) => {
                if (data[k] && data[k].__inc) {
                  ledgerDoc[k] = Number(ledgerDoc[k] || 0) + data[k].__inc;
                } else {
                  ledgerDoc[k] = data[k];
                }
              });
            },
          };
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        collection: (name) => fakeDb.collection(name),
      };
      return fn(tx);
    },
  };

  const fakeHelpers = {
    db: fakeDb,
    _: {
      inc: (n) => ({ __inc: n }),
      gte: (v) => ({ gte: v, and: (other) => ({ gte: v, and: other }) }),
      lt: (v) => ({ lt: v }),
      and: (arr) => ({ and: arr }),
      or: (arr) => ({ or: arr }),
    },
    ok: (data) => ({ success: true, data }),
    now: () => 1700000000000,
    async getLedgerForUser() {
      return ledgerDoc;
    },
    getLedgerRole(openid, ledger) {
      if (ledger.ownerOpenid === openid) return "owner";
      if ((ledger.memberOpenids || []).includes(openid)) return "member";
      return "readonly";
    },
    assertReadable(role) {
      if (!role) throw new Error("FORBIDDEN");
    },
    getCurrentMonthRange() {
      return { year: 2026, month: 11, day: 21, start: "2026-11-01", end: "2026-12-01" };
    },
  };

  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === helpersPath) return fakeHelpers;
    if (resolved === ledgerStatePath) return { assertLedgerActive() {} };
    if (resolved === dashHelpersPath) {
      return {
        async loadAllMonthRecords(fetchPage) {
          return fetchPage(null, 100);
        },
      };
    }
    return origLoad.apply(this, arguments);
  };

  try {
    return require(handlerPath);
  } finally {
    Module._load = origLoad;
    delete require.cache[handlerPath];
  }
}

test("budget.json 注册了 bee-loading、bee-action-sheet 与 bee-confirm", () => {
  const json = JSON.parse(read("miniprogram/pkg-ledger/budget/budget.json"));
  assert.equal(json.usingComponents["bee-loading"], "/components/bee-loading/index");
  assert.equal(json.usingComponents["bee-action-sheet"], "/components/bee-action-sheet/index");
  assert.equal(json.usingComponents["bee-confirm"], "/components/bee-confirm/index");
});

test("后端 getBudgetOverview 聚合真实月/年支出与分类已用金额", async () => {
  const mockState = {
    ledger: {
      _id: "ledger_1",
      name: "家庭账本",
      type: "shared",
      ownerOpenid: "owner_1",
      memberOpenids: ["member_1"],
      syncRevision: 3,
      budgetEnabled: true,
      monthlyBudget: 5000,
      annualBudgetEnabled: true,
      annualBudget: 60000,
      showBudgetOnHome: true,
      categoryBudgets: [
        { categoryId: "cat_food", categoryName: "餐饮", monthlyBudget: 1500, annualBudget: 18000 },
      ],
    },
    categories: [
      { _id: "cat_food", name: "餐饮", icon: "food", color: "#FF9F1C" },
      { _id: "cat_shop", name: "购物", icon: "shopping", color: "#EC4899" },
    ],
    records: [
      { _id: "r1", type: "expense", date: "2026-11-05", amount: 120.5, categoryId: "cat_food", categoryName: "餐饮" },
      { _id: "r2", type: "expense", date: "2026-11-12", amount: 80, categoryId: "cat_food", categoryName: "餐饮" },
      { _id: "r3", type: "expense", date: "2026-09-10", amount: 300, categoryId: "cat_food", categoryName: "餐饮" },
      { _id: "r4", type: "expense", date: "2026-11-18", amount: 250, categoryId: "cat_shop", categoryName: "购物" },
    ],
  };

  const handler = loadBudgetHandlerWithMock(mockState);
  const res = await handler.getBudgetOverview("member_1", { ledgerId: "ledger_1", year: 2026, month: 11 });
  assert.equal(res.success, true);
  assert.equal(res.data.isOwner, false);
  assert.equal(res.data.monthExpense, 450.5);
  assert.equal(res.data.yearExpense, 750.5);
  assert.equal(res.data.monthlyTrend.length, 12);
  assert.equal(res.data.monthlyTrend[10].expense, 450.5);
  assert.equal(res.data.categoryBudgets.length, 1);
  assert.equal(res.data.categoryBudgets[0].monthUsed, 200.5);
  assert.equal(res.data.categoryBudgets[0].yearUsed, 500.5);
});

test("后端 upsertCategoryBudget / deleteCategoryBudget 权限校验与事务更新", async () => {
  const mockState = {
    ledger: {
      _id: "ledger_1",
      ownerOpenid: "owner_1",
      memberOpenids: ["member_1"],
      syncRevision: 1,
      categoryBudgets: [],
    },
  };
  const handler = loadBudgetHandlerWithMock(mockState);

  await assert.rejects(
    () =>
      handler.upsertCategoryBudget("member_1", {
        ledgerId: "ledger_1",
        categoryId: "cat_food",
        categoryName: "餐饮",
        monthlyBudget: 1200,
      }),
    (err) => err.code === "ONLY_OWNER_CAN_UPDATE_BUDGET"
  );

  const upsertRes = await handler.upsertCategoryBudget("owner_1", {
    ledgerId: "ledger_1",
    categoryId: "cat_food",
    categoryName: "餐饮",
    monthlyBudget: 1200,
  });
  assert.equal(upsertRes.data.categoryBudgets.length, 1);
  assert.equal(upsertRes.data.categoryBudgets[0].annualBudget, 14400);
  assert.equal(mockState.ledger.syncRevision, 2);

  const delRes = await handler.deleteCategoryBudget("owner_1", {
    ledgerId: "ledger_1",
    categoryId: "cat_food",
  });
  assert.equal(delRes.data.categoryBudgets.length, 0);
  assert.equal(mockState.ledger.syncRevision, 3);
});

test("前端 budget.js 支持月预算/年预算切换、真实分类支出展示与保存后失效首页缓存", async () => {
  const budgetPath = require.resolve("../miniprogram/pkg-ledger/budget/budget.js");
  const cloudPath = require.resolve("../miniprogram/utils/cloud.js");
  const iconsPath = require.resolve("../miniprogram/utils/icons.js");

  const origPage = global.Page;
  const origGetApp = global.getApp;
  const origWx = global.wx;
  const origLoad = Module._load;

  let pageDef = null;
  const cloudCalls = [];
  const invalidated = [];
  const storage = {};

  global.Page = (def) => { pageDef = def; };
  global.getApp = () => ({
    globalData: { safeAreaInsets: { bottom: 0 }, navHeight: 64 },
    whenLoginReady(cb) {
      cb({ currentLedger: { _id: "ledger_1", name: "日常", type: "personal", role: "owner" } });
    },
    invalidateDashboardCache(id) {
      invalidated.push(id);
    },
  });
  global.wx = {
    getStorageSync: (k) => storage[k],
    setStorageSync: (k, v) => { storage[k] = v; },
    showToast() {},
    showLoading() {},
    hideLoading() {},
    stopPullDownRefresh() {},
  };

  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === cloudPath) {
      return {
        async callCloud(route, payload) {
          cloudCalls.push({ route, payload });
          if (route === "ledger/budget/overview/get") {
            return {
              ledgerId: "ledger_1",
              ledgerName: "日常",
              isOwner: true,
              budgetEnabled: true,
              monthlyBudget: 4000,
              monthExpense: 1800,
              annualBudgetEnabled: true,
              annualBudget: 48000,
              yearExpense: 21000,
              monthlyTrend: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, expense: 1500 })),
              showBudgetOnHome: true,
              categoryBudgets: [
                {
                  categoryId: "c1",
                  categoryName: "餐饮",
                  monthlyBudget: 1500,
                  annualBudget: 18000,
                  monthUsed: 900,
                  yearUsed: 9600,
                },
              ],
              categories: [
                { _id: "c1", name: "餐饮", icon: "food", recentAvgExpense: 850 },
                { _id: "c2", name: "购物", icon: "shopping", recentAvgExpense: 600 },
              ],
            };
          }
          return { ok: true };
        },
      };
    }
    if (resolved === iconsPath) {
      return {
        DEFAULT_EXPENSE_CATEGORIES: [],
        getCategoryMeta: () => ({ iconPath: "/icons/category/other.svg", emoji: "🏷️", color: "#F8C91C" }),
      };
    }
    return origLoad.apply(this, arguments);
  };

  try {
    delete require.cache[budgetPath];
    require(budgetPath);
    const page = {
      ...pageDef,
      data: structuredClone(pageDef.data),
      setData(patch, cb) {
        Object.assign(this.data, patch);
        if (typeof cb === "function") cb();
      },
    };

    page.onLoad();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(page.data.period, "month");
    assert.equal(page.data.activeTotalBudget, 4000);
    assert.equal(page.data.activeUsedAmount, 1800);
    assert.equal(page.data.categoryBudgets[0].used, 900);

    // 切换到年预算
    page.onSwitchPeriod({ currentTarget: { dataset: { period: "year" } } });
    assert.equal(page.data.period, "year");
    assert.equal(page.data.activeTotalBudget, 48000);
    assert.equal(page.data.activeUsedAmount, 21000);
    assert.equal(page.data.categoryBudgets[0].used, 9600);
    assert.equal(page.data.monthlyTrendBars.length, 12);

    // 新增分类预算
    page.onSwitchPeriod({ currentTarget: { dataset: { period: "month" } } });
    page.onOpenAddCategoryBudgetModal();
    assert.equal(page.data.availableCategories[page.data.selectedCategoryIndex]._id, "c2");
    page.setData({ inputAmount: "800" });
    await page.onSaveBudget();

    const upsertCall = cloudCalls.find((c) => c.route === "ledger/budget/category/upsert");
    assert.ok(upsertCall);
    assert.equal(upsertCall.payload.categoryId, "c2");
    assert.equal(upsertCall.payload.monthlyBudget, 800);
    assert.equal(upsertCall.payload.annualBudget, 9600);
    assert.ok(invalidated.includes("ledger_1"));

    // 键盘高度联动与失焦复位
    page.onOpenAddCategoryBudgetModal();
    assert.equal(page.data.keyboardHeight, 0);
    page.onAmountFocus({ detail: { height: 296 } });
    assert.equal(page.data.keyboardHeight, 296);
    page.onKeyboardHeightChange({ detail: { height: 312 } });
    assert.equal(page.data.keyboardHeight, 312);
    page.onAmountBlur();
    assert.equal(page.data.keyboardHeight, 0);
  } finally {
    global.Page = origPage;
    global.getApp = origGetApp;
    global.wx = origWx;
    Module._load = origLoad;
    delete require.cache[budgetPath];
  }
});

test("budget.wxml 弹窗输入框移除 auto-focus 并通过 keyboardHeight 适配键盘高度", () => {
  const wxml = read("miniprogram/pkg-ledger/budget/budget.wxml");
  assert.doesNotMatch(wxml, /\bauto-focus\b/);
  assert.match(wxml, /adjust-position="\{\{false\}\}"/);
  assert.match(wxml, /bindkeyboardheightchange="onKeyboardHeightChange"/);
  assert.match(wxml, /modal-sheet--keyboard/);
});
