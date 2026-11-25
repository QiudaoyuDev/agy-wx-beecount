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

test("budget.wxss 修复反转收支别名并遵守 --bee-* 语义变量与皮肤/弹窗隔离", () => {
  const wxss = read("miniprogram/pkg-ledger/budget/budget.wxss");
  assert.doesNotMatch(wxss, /--income-green|--expense-red/);
  assert.match(wxss, /\.progress-normal\s*\{[^}]*var\(--bee-primary/);
  assert.match(wxss, /\.progress-warning\s*\{[^}]*var\(--bee-liability/);
  assert.match(wxss, /\.progress-danger\s*\{[^}]*var\(--bee-danger/);
  assert.match(wxss, /\.year-bar-fill\.over\s*\{[^}]*var\(--bee-danger/);
  assert.match(wxss, /\.modal-sheet\s*\{[^}]*background-color:\s*#FFFFFF/);
  assert.match(wxss, /\.appearance-skinned\s+\.budget-card/);
});

test("budget.wxml 所有金额展示均接入 hideAmounts 全局隐私遮罩且使用 tabular-nums", () => {
  const wxml = read("miniprogram/pkg-ledger/budget/budget.wxml");
  assert.match(wxml, /hideAmounts \? '••••' : activeRemainingText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ activeTotalBudgetText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ activeUsedAmountText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ \(period === 'month' \? dailyAvailableText : monthlyAvailableText\)/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ item\.usedText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ item\.budgetText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ item\.remainingText/);
  assert.match(wxml, /hideAmounts \? '••••' : '¥' \+ categoryBudgetSumText/);
  assert.match(wxml, /hero-amount amount-font tabular-nums/);
});

test("前端 budget.js 遵守全局金额隐私、千分位两位小数格式、只读权限拦截与并发防乱序", async () => {
  const budgetPath = require.resolve("../miniprogram/pkg-ledger/budget/budget.js");
  const cloudPath = require.resolve("../miniprogram/utils/cloud.js");
  const iconsPath = require.resolve("../miniprogram/utils/icons.js");

  const origPage = global.Page;
  const origGetApp = global.getApp;
  const origWx = global.wx;
  const origLoad = Module._load;

  let pageDef = null;
  let unsubCalled = false;
  const toasts = [];
  const storage = { yueji_hide_amounts: true };
  const pendingResolvers = [];

  global.Page = (def) => { pageDef = def; };
  global.getApp = () => ({
    globalData: {
      safeAreaInsets: { bottom: 0 },
      navHeight: 64,
      currentLedger: { _id: "ledger_shared", name: "家庭共享", type: "shared", role: "owner" },
    },
    whenLoginReady(cb) {
      cb({ currentLedger: { _id: "ledger_shared", name: "家庭共享", type: "shared", role: "owner" } });
      return () => { unsubCalled = true; };
    },
    invalidateDashboardCache() {},
  });
  global.wx = {
    getStorageInfoSync: () => ({ keys: Object.keys(storage) }),
    getStorageSync: (k) => storage[k],
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: (k) => { delete storage[k]; },
    showToast(opts) { toasts.push(opts); },
    showLoading() {},
    hideLoading() {},
    stopPullDownRefresh() {},
  };

  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === cloudPath) {
      return {
        callCloud(route, payload) {
          if (route === "ledger/budget/overview/get") {
            return new Promise((resolve) => {
              pendingResolvers.push({ payload, resolve });
            });
          }
          return Promise.resolve({ ok: true });
        },
      };
    }
    if (resolved === iconsPath) {
      return {
        DEFAULT_EXPENSE_CATEGORIES: [],
        getCategoryMeta: () => ({ iconPath: "/icons/category/other.svg", emoji: "", color: "#F8C91C" }),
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
    assert.equal(page.data.hideAmounts, true);

    // 连续切换月份制造并发在途请求：旧请求晚返回不得覆盖新月份结果
    page.onPrevPeriod();
    assert.equal(pendingResolvers.length, 2);

    // 先返回较新的请求 #2
    pendingResolvers[1].resolve({
      ledgerId: "ledger_shared",
      ledgerName: "家庭共享",
      isOwner: true,
      isShared: true,
      budgetEnabled: true,
      monthlyBudget: 5000,
      monthExpense: 1234.5,
      annualBudgetEnabled: false,
      annualBudget: 0,
      yearExpense: 1234.5,
      monthlyTrend: [],
      showBudgetOnHome: true,
      categoryBudgets: [
        { categoryId: "c1", categoryName: "餐饮", monthlyBudget: 2000, annualBudget: 24000, monthUsed: 1234.5, yearUsed: 1234.5 },
      ],
      categories: [
        { _id: "c1", name: "餐饮", icon: "food", recentAvgExpense: 920 },
      ],
    });
    await new Promise((r) => setTimeout(r, 10));

    // 后返回已过期的请求 #1（不同金额），应被丢弃
    pendingResolvers[0].resolve({
      ledgerId: "ledger_shared",
      ledgerName: "家庭共享",
      isOwner: true,
      budgetEnabled: true,
      monthlyBudget: 9999,
      monthExpense: 8888,
      annualBudgetEnabled: false,
      annualBudget: 0,
      yearExpense: 8888,
      monthlyTrend: [],
      showBudgetOnHome: true,
      categoryBudgets: [],
      categories: [],
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(page.data.activeTotalBudget, 5000);
    assert.equal(page.data.activeTotalBudgetText, "5,000.00");
    assert.equal(page.data.activeUsedAmountText, "1,234.50");
    assert.equal(page.data.activeRemainingText, "3,765.50");
    assert.equal(page.data.categoryBudgetSumText, "2,000.00");
    assert.equal(page.data.categoryAllocationPercent, 40);
    assert.equal(page.data.categoryOverTotal, false);
    assert.equal(page.data.categoryBudgets[0].usedText, "1,234.50");
    assert.equal(page.data.categoryBudgets[0].budgetText, "2,000.00");

    // 金额隐藏开启时，编辑弹窗不自动预填明文，派生快捷项不泄露明文金额
    page.onOpenTotalBudgetModal();
    assert.equal(page.data.inputAmount, "");
    const sumChip = page.data.quickAmountChips.find((c) => c.label.includes("按分类汇总"));
    assert.ok(sumChip);
    assert.equal(sumChip.label, "按分类汇总");
    assert.equal(sumChip.valueStr, "2000");

    // 关闭隐藏后 onShow 同步生效并恢复编辑预填
    storage.yueji_hide_amounts = false;
    page.onShow();
    assert.equal(page.data.hideAmounts, false);
    page.onOpenTotalBudgetModal();
    assert.equal(page.data.inputAmount, "5000");

    // 只读成员无法打开总预算/分类预算编辑弹窗
    page.setData({ isOwner: false, showEditModal: false });
    page.onOpenTotalBudgetModal();
    assert.equal(page.data.showEditModal, false);
    page.onOpenAddCategoryBudgetModal();
    assert.equal(page.data.showEditModal, false);
    page.onEditCategoryBudget({ currentTarget: { dataset: { index: 0 } } });
    assert.equal(page.data.showEditModal, false);
    assert.ok(toasts.some((t) => t.title && t.title.includes("仅账本所有者")));

    // onUnload 解除登录监听
    page.onUnload();
    assert.equal(unsubCalled, true);
  } finally {
    global.Page = origPage;
    global.getApp = origGetApp;
    global.wx = origWx;
    Module._load = origLoad;
    delete require.cache[budgetPath];
  }
});
