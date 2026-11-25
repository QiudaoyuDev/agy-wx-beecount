const { assertLedgerActive } = require("../shared/ledger-state");
// Budget 域：账本月度/年度总预算与分类预算管理（读取按账本权限，写入 Owner 专属）。
const {
  db,
  _,
  ok,
  now,
  getLedgerForUser,
  getLedgerRole,
  assertReadable,
  getCurrentMonthRange,
} = require("../shared/helpers");
const {
  assertBudgetInput,
  assertAnnualBudgetInput,
  assertCategoryBudgetInput,
} = require("../validators/schemas");
const { loadAllMonthRecords } = require("../dashboard.helpers");

function makeDateText(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addMonth(year, month, delta) {
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function roundCentsToYuan(cents) {
  return Math.round(Number(cents || 0)) / 100;
}

function toCents(amount) {
  const num = Number(amount);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function buildOwnerError(message) {
  const error = new Error(message || "仅账本所有者可修改预算");
  error.code = "ONLY_OWNER_CAN_UPDATE_BUDGET";
  return error;
}

/**
 * 扫描指定查询范围内的所有账单记录（分页拉取，避免单次 limit 截断）。
 */
async function scanExpenseRecords(query) {
  return loadAllMonthRecords(async (cursor, pageSize) => {
    const pageQuery = cursor
      ? _.and([
          query,
          _.or([
            { date: _.lt(cursor.date) },
            { date: cursor.date, createdAt: _.lt(cursor.createdAt) },
            { date: cursor.date, createdAt: cursor.createdAt, _id: _.lt(cursor._id) },
          ]),
        ])
      : query;
    const result = await db
      .collection("records")
      .where(pageQuery)
      .orderBy("date", "desc")
      .orderBy("createdAt", "desc")
      .orderBy("_id", "desc")
      .limit(pageSize)
      .get();
    return result.data || [];
  });
}

/**
 * 读取账本下的支出分类列表（按 sortOrder 排序）。
 */
async function fetchLedgerExpenseCategories(ledgerId) {
  const res = await db
    .collection("categories")
    .where({ ledgerId, type: "expense" })
    .orderBy("sortOrder", "asc")
    .limit(200)
    .get();
  return (res && res.data) || [];
}

/**
 * 兼容旧路由：更新月度总预算（同时支持可选传入 showBudgetOnHome / annualBudget）。
 */
async function updateBudget(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  if (role !== "owner") throw buildOwnerError("ONLY_OWNER_CAN_UPDATE_BUDGET");

  const { enabled: budgetEnabled, monthlyBudget } = assertBudgetInput({
    budgetEnabled: data.budgetEnabled,
    monthlyBudget: data.monthlyBudget,
  });

  const patch = {
    budgetEnabled,
    monthlyBudget,
    syncRevision: _.inc(1),
    updatedAt: now(),
  };

  if (data.showBudgetOnHome !== undefined) {
    patch.showBudgetOnHome = Boolean(data.showBudgetOnHome);
  }
  if (data.annualBudgetEnabled !== undefined || data.annualBudget !== undefined) {
    const annual = assertAnnualBudgetInput({
      annualBudgetEnabled:
        data.annualBudgetEnabled !== undefined ? data.annualBudgetEnabled : ledger.annualBudgetEnabled,
      annualBudget: data.annualBudget !== undefined ? data.annualBudget : ledger.annualBudget,
    });
    patch.annualBudgetEnabled = annual.enabled;
    patch.annualBudget = annual.annualBudget;
  }

  const updatedLedger = await db.runTransaction(async (transaction) => {
    const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
    const currentLedger = (await ledgerRef.get()).data;
    assertLedgerActive(currentLedger);
    if (getLedgerRole(openid, currentLedger) !== "owner") {
      throw buildOwnerError("ONLY_OWNER_CAN_UPDATE_BUDGET");
    }
    await ledgerRef.update({ data: patch });
    return {
      ...currentLedger,
      budgetEnabled,
      monthlyBudget,
      ...(patch.showBudgetOnHome !== undefined ? { showBudgetOnHome: patch.showBudgetOnHome } : {}),
      ...(patch.annualBudgetEnabled !== undefined
        ? { annualBudgetEnabled: patch.annualBudgetEnabled, annualBudget: patch.annualBudget }
        : {}),
      syncRevision: Number(currentLedger.syncRevision || 0) + 1,
    };
  });
  return ok({ ledger: updatedLedger });
}

/**
 * 更新预算综合设置：月度总预算、年度总预算、是否在首页展示。
 */
async function updateBudgetSettings(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  if (role !== "owner") throw buildOwnerError("仅账本所有者可修改预算设置");

  const patch = {
    syncRevision: _.inc(1),
    updatedAt: now(),
  };
  const localDiff = {};

  if (data.budgetEnabled !== undefined || data.monthlyBudget !== undefined) {
    const monthly = assertBudgetInput({
      budgetEnabled: data.budgetEnabled !== undefined ? data.budgetEnabled : ledger.budgetEnabled,
      monthlyBudget: data.monthlyBudget !== undefined ? data.monthlyBudget : ledger.monthlyBudget,
    });
    patch.budgetEnabled = monthly.enabled;
    patch.monthlyBudget = monthly.monthlyBudget;
    localDiff.budgetEnabled = monthly.enabled;
    localDiff.monthlyBudget = monthly.monthlyBudget;
  }

  if (data.annualBudgetEnabled !== undefined || data.annualBudget !== undefined) {
    const annual = assertAnnualBudgetInput({
      annualBudgetEnabled:
        data.annualBudgetEnabled !== undefined ? data.annualBudgetEnabled : ledger.annualBudgetEnabled,
      annualBudget: data.annualBudget !== undefined ? data.annualBudget : ledger.annualBudget,
    });
    patch.annualBudgetEnabled = annual.enabled;
    patch.annualBudget = annual.annualBudget;
    localDiff.annualBudgetEnabled = annual.enabled;
    localDiff.annualBudget = annual.annualBudget;
  }

  if (data.showBudgetOnHome !== undefined) {
    patch.showBudgetOnHome = Boolean(data.showBudgetOnHome);
    localDiff.showBudgetOnHome = Boolean(data.showBudgetOnHome);
  }

  const updatedLedger = await db.runTransaction(async (transaction) => {
    const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
    const currentLedger = (await ledgerRef.get()).data;
    assertLedgerActive(currentLedger);
    if (getLedgerRole(openid, currentLedger) !== "owner") {
      throw buildOwnerError("仅账本所有者可修改预算设置");
    }
    await ledgerRef.update({ data: patch });
    return {
      ...currentLedger,
      ...localDiff,
      syncRevision: Number(currentLedger.syncRevision || 0) + 1,
    };
  });

  return ok({ ledger: updatedLedger });
}

/**
 * 新增或更新分类预算（支持单条或批量 items）。
 */
async function upsertCategoryBudget(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  if (role !== "owner") throw buildOwnerError("仅账本所有者可设置分类预算");

  const rawItems = Array.isArray(data.items) && data.items.length > 0 ? data.items : [data];
  const normalizedInputs = rawItems.map((item) => {
    const valid = assertCategoryBudgetInput(item);
    return {
      ...valid,
      icon: String(item.icon || ""),
      iconPath: String(item.iconPath || ""),
      emoji: String(item.emoji || ""),
      color: String(item.color || "#F8C91C"),
    };
  });

  const updatedLedger = await db.runTransaction(async (transaction) => {
    const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
    const currentLedger = (await ledgerRef.get()).data;
    assertLedgerActive(currentLedger);
    if (getLedgerRole(openid, currentLedger) !== "owner") {
      throw buildOwnerError("仅账本所有者可设置分类预算");
    }

    const existingList = Array.isArray(currentLedger.categoryBudgets) ? [...currentLedger.categoryBudgets] : [];
    const ts = now();

    normalizedInputs.forEach((input) => {
      const idx = existingList.findIndex(
        (item) =>
          (input.categoryId && item.categoryId === input.categoryId) ||
          (input.categoryName && item.categoryName === input.categoryName)
      );
      const record = {
        categoryId: input.categoryId || (idx >= 0 ? existingList[idx].categoryId : ""),
        categoryName: input.categoryName || (idx >= 0 ? existingList[idx].categoryName : ""),
        monthlyBudget: input.monthlyBudget,
        annualBudget: input.annualBudget,
        icon: input.icon || (idx >= 0 ? existingList[idx].icon : ""),
        iconPath: input.iconPath || (idx >= 0 ? existingList[idx].iconPath : ""),
        emoji: input.emoji || (idx >= 0 ? existingList[idx].emoji : ""),
        color: input.color || (idx >= 0 ? existingList[idx].color : "#F8C91C"),
        updatedAt: ts,
      };
      if (idx >= 0) {
        existingList[idx] = record;
      } else {
        existingList.push(record);
      }
    });

    await ledgerRef.update({
      data: {
        categoryBudgets: existingList,
        syncRevision: _.inc(1),
        updatedAt: ts,
      },
    });

    return {
      ...currentLedger,
      categoryBudgets: existingList,
      syncRevision: Number(currentLedger.syncRevision || 0) + 1,
    };
  });

  return ok({
    categoryBudgets: updatedLedger.categoryBudgets || [],
    syncRevision: updatedLedger.syncRevision,
  });
}

/**
 * 删除指定分类预算。
 */
async function deleteCategoryBudget(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  if (role !== "owner") throw buildOwnerError("仅账本所有者可删除分类预算");

  const targetId = String(data.categoryId || "").trim();
  const targetName = String(data.categoryName || "").trim();
  if (!targetId && !targetName) {
    const error = new Error("缺少要删除的分类标识");
    error.code = "INVALID_CATEGORY_BUDGET";
    throw error;
  }

  const updatedLedger = await db.runTransaction(async (transaction) => {
    const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
    const currentLedger = (await ledgerRef.get()).data;
    assertLedgerActive(currentLedger);
    if (getLedgerRole(openid, currentLedger) !== "owner") {
      throw buildOwnerError("仅账本所有者可删除分类预算");
    }

    const existingList = Array.isArray(currentLedger.categoryBudgets) ? currentLedger.categoryBudgets : [];
    const nextList = existingList.filter((item) => {
      if (targetId && item.categoryId === targetId) return false;
      if (targetName && item.categoryName === targetName) return false;
      return true;
    });

    await ledgerRef.update({
      data: {
        categoryBudgets: nextList,
        syncRevision: _.inc(1),
        updatedAt: now(),
      },
    });

    return {
      ...currentLedger,
      categoryBudgets: nextList,
      syncRevision: Number(currentLedger.syncRevision || 0) + 1,
    };
  });

  return ok({
    categoryBudgets: updatedLedger.categoryBudgets || [],
    syncRevision: updatedLedger.syncRevision,
  });
}

/**
 * 汇总某账本在指定年/月下的预算全景数据（月预算、年预算、分类预算及真实已用金额）。
 */
async function getBudgetOverview(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  assertReadable(role);

  const currentRange = getCurrentMonthRange();
  const reqYear = Number(data.year);
  const reqMonth = Number(data.month);
  const year = Number.isInteger(reqYear) && reqYear >= 2000 && reqYear <= 2100 ? reqYear : currentRange.year;
  const month = Number.isInteger(reqMonth) && reqMonth >= 1 && reqMonth <= 12 ? reqMonth : currentRange.month;

  const nextMonth = addMonth(year, month, 1);
  const monthStart = makeDateText(year, month, 1);
  const monthEnd = makeDateText(nextMonth.year, nextMonth.month, 1);
  const yearStart = makeDateText(year, 1, 1);
  const yearEnd = makeDateText(year + 1, 1, 1);

  // 近3个月范围（用于智能建议平均支出），取所选月份前3个月（不含下月）
  const threeMonthsAgo = addMonth(year, month, -2);
  const avgStart = makeDateText(threeMonthsAgo.year, threeMonthsAgo.month, 1);
  const queryStart = avgStart < yearStart ? avgStart : yearStart;

  const [expenseCategories, expenseRecords] = await Promise.all([
    fetchLedgerExpenseCategories(ledger._id),
    scanExpenseRecords({
      ledgerId: ledger._id,
      type: "expense",
      date: _.gte(queryStart).and(_.lt(yearEnd)),
    }),
  ]);

  let monthExpenseCents = 0;
  let yearExpenseCents = 0;
  const monthlyTrendCents = Array(12).fill(0);
  const catMonthCents = {};
  const catYearCents = {};
  const cat3mCents = {};

  const catById = new Map();
  const catByName = new Map();
  expenseCategories.forEach((cat) => {
    if (cat._id) catById.set(cat._id, cat);
    if (cat.name) catByName.set(cat.name, cat);
  });

  expenseRecords.forEach((rec) => {
    const dateStr = String(rec.date || "");
    const cents = toCents(rec.amount);
    if (cents <= 0) return;

    const matchedCat =
      (rec.categoryId && catById.get(rec.categoryId)) ||
      (rec.categoryName && catByName.get(rec.categoryName)) ||
      (rec.parentCategory && catByName.get(rec.parentCategory));
    const catKey = (matchedCat && matchedCat._id) || rec.categoryId || rec.categoryName || "其他";
    const nameKey = (matchedCat && matchedCat.name) || rec.categoryName || "其他";

    if (dateStr >= yearStart && dateStr < yearEnd) {
      yearExpenseCents += cents;
      const mIdx = Number(dateStr.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthlyTrendCents[mIdx] += cents;
      }
      catYearCents[catKey] = (catYearCents[catKey] || 0) + cents;
      if (nameKey !== catKey) {
        catYearCents[nameKey] = (catYearCents[nameKey] || 0) + cents;
      }
    }

    if (dateStr >= monthStart && dateStr < monthEnd) {
      monthExpenseCents += cents;
      catMonthCents[catKey] = (catMonthCents[catKey] || 0) + cents;
      if (nameKey !== catKey) {
        catMonthCents[nameKey] = (catMonthCents[nameKey] || 0) + cents;
      }
    }

    if (dateStr >= avgStart && dateStr < monthEnd) {
      cat3mCents[catKey] = (cat3mCents[catKey] || 0) + cents;
      if (nameKey !== catKey) {
        cat3mCents[nameKey] = (cat3mCents[nameKey] || 0) + cents;
      }
    }
  });

  const storedCatBudgets = Array.isArray(ledger.categoryBudgets) ? ledger.categoryBudgets : [];
  const categoryBudgets = storedCatBudgets.map((item) => {
    const matchedCat =
      (item.categoryId && catById.get(item.categoryId)) ||
      (item.categoryName && catByName.get(item.categoryName));
    const key = (matchedCat && matchedCat._id) || item.categoryId || item.categoryName;
    const monthUsed = roundCentsToYuan(catMonthCents[key] || catMonthCents[item.categoryName] || 0);
    const yearUsed = roundCentsToYuan(catYearCents[key] || catYearCents[item.categoryName] || 0);
    const mBudget = Number(item.monthlyBudget || item.budget || 0);
    const aBudget = Number(item.annualBudget || (mBudget > 0 ? mBudget * 12 : 0));

    return {
      categoryId: (matchedCat && matchedCat._id) || item.categoryId || item.categoryName,
      categoryName: (matchedCat && matchedCat.name) || item.categoryName || "未命名分类",
      icon: (matchedCat && matchedCat.icon) || item.icon || "",
      iconPath: (matchedCat && matchedCat.iconPath) || item.iconPath || "",
      emoji: (matchedCat && matchedCat.emoji) || item.emoji || "",
      color: (matchedCat && matchedCat.color) || item.color || "#F8C91C",
      monthlyBudget: mBudget,
      annualBudget: aBudget,
      monthUsed,
      yearUsed,
    };
  });

  const categoriesWithAvg = expenseCategories.map((cat) => {
    const sum3m = cat3mCents[cat._id] || cat3mCents[cat.name] || 0;
    return {
      ...cat,
      recentAvgExpense: sum3m > 0 ? Math.round((sum3m / 300) * 100) / 100 : 0,
    };
  });

  return ok({
    ledgerId: ledger._id,
    ledgerName: ledger.name || "我的账本",
    ledgerType: ledger.type || "personal",
    isShared: ledger.type === "shared",
    role,
    isOwner: role === "owner",
    year,
    month,
    currentYear: currentRange.year,
    currentMonth: currentRange.month,
    currentDay: currentRange.day,
    budgetEnabled: Boolean(ledger.budgetEnabled),
    monthlyBudget: Number(ledger.monthlyBudget || 0),
    monthExpense: roundCentsToYuan(monthExpenseCents),
    annualBudgetEnabled: Boolean(ledger.annualBudgetEnabled),
    annualBudget: Number(ledger.annualBudget || 0),
    yearExpense: roundCentsToYuan(yearExpenseCents),
    monthlyTrend: monthlyTrendCents.map((c, idx) => ({
      month: idx + 1,
      expense: roundCentsToYuan(c),
    })),
    showBudgetOnHome: ledger.showBudgetOnHome !== false,
    categoryBudgets,
    categories: categoriesWithAvg,
  });
}

module.exports = {
  updateBudget,
  updateBudgetSettings,
  upsertCategoryBudget,
  deleteCategoryBudget,
  getBudgetOverview,
};
