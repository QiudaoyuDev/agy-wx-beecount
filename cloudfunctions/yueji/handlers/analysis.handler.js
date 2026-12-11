// Analysis 域：收支分析——按时间区间聚合、对比、趋势、分类占比。
const { familyExpenseGroups, creatorExpenseGroups } = require("../family.helpers");
const {
  db,
  _,
  $,
  ok,
  getLedgerForUser,
  getLedgerRole,
  assertReadable,
  getUsersByOpenids,
  getCurrentMonthRange,
  makeDateText,
  addMonth,
} = require("../shared/helpers");
const {
  applyCategoryIcons,
  collapseRanking: collapseAnalysisRanking,
  groupCategories: groupAnalysisCategories,
  makeComparison: getAnalysisComparison,
  makeAnalysisDashboard,
  makeRecentYearTrend: makeAnalysisRecentYearTrend,
  makeTrendBuckets: makeAnalysisTrendBuckets,
  makeAllTimeTrend,
  moneyCents,
  roundMoney: roundAnalysisMoney,
  summarizeRecords: summarizeAnalysisRecords,
} = require("../analysis.helpers");

function analysisSnapshotChangedError() {
  const error = new Error("ANALYSIS_SNAPSHOT_CHANGED");
  error.code = "ANALYSIS_SNAPSHOT_CHANGED";
  return error;
}

function assertNoAnalysisCategoryMigration(ledger) {
  if (ledger && ledger.categoryRepairState) throw new Error("CATEGORY_REPAIR_IN_PROGRESS");
  if (ledger && ledger.categoryDeletionId) {
    const error = new Error("分类迁移进行中，请稍后重试");
    error.code = "CATEGORY_DELETION_IN_PROGRESS";
    throw error;
  }
}

function readAnalysisRevision(ledger) {
  return ledger &&
    typeof ledger.syncRevision === "number" &&
    Number.isSafeInteger(ledger.syncRevision) &&
    ledger.syncRevision >= 1
    ? ledger.syncRevision
    : null;
}

function assertAnalysisSnapshot(ledger, startRevision) {
  assertNoAnalysisCategoryMigration(ledger);
  const endRevision = readAnalysisRevision(ledger);
  // A response is never safe to publish without both sides of the revision
  // fence. Legacy initialization happens in getLedgerForUser; if a caller
  // still observes a missing or malformed revision, fail closed instead of
  // returning an unfenced result.
  if (startRevision === null || endRevision === null || startRevision !== endRevision)
    throw analysisSnapshotChangedError();
  return endRevision;
}

function isAnalysisDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
  );
}

function addAnalysisDays(dateText, delta) {
  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function getAnalysisRange(mode, anchor, customStart, customEnd) {
  const current = getCurrentMonthRange();
  const today = makeDateText(current.year, current.month, current.day);
  if (mode === "all") return { start: "", end: "", label: "全部时间" };
  if (mode === "week") {
    const selected = String(anchor || today);
    if (!isAnalysisDate(selected) || selected > today) throw new Error("INVALID_ANALYSIS_RANGE");
    const weekday = new Date(`${selected}T00:00:00Z`).getUTCDay();
    const start = addAnalysisDays(selected, -((weekday + 6) % 7));
    const end = addAnalysisDays(start, 7);
    return { start, end, label: `${start} 至 ${addAnalysisDays(end, -1)}` };
  }
  if (mode === "year") {
    const year = Number(anchor) || current.year;
    return {
      start: String(year) + "-01-01",
      end: String(year + 1) + "-01-01",
      label: `${year}年`,
    };
  }
  if (mode === "calendar") {
    const match = /^(\d{4})-(\d{1,2})$/.exec(String(anchor || ""));
    const year = match ? Number(match[1]) : current.year;
    const month = match ? Number(match[2]) : current.month;
    const nextMonth = addMonth(year, month, 1);
    return {
      year,
      month,
      start: makeDateText(year, month, 1),
      end: makeDateText(nextMonth.year, nextMonth.month, 1),
      label: `${year}年${month}月`,
    };
  }
  if (mode === "custom") {
    const start = String(customStart || current.start);
    const endInclusive = String(customEnd || today);
    if (
      !isAnalysisDate(start) ||
      !isAnalysisDate(endInclusive) ||
      endInclusive < start ||
      endInclusive > today ||
      (new Date(`${endInclusive}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000 >= 366
    )
      throw new Error("INVALID_ANALYSIS_RANGE");
    return {
      start,
      end: addAnalysisDays(endInclusive, 1),
      label: `${start} 至 ${endInclusive}`,
    };
  }
  const match = /^(\d{4})-(\d{1,2})$/.exec(String(anchor || ""));
  if (!match) return { ...current, label: `${current.year}年${current.month}月` };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const next = addMonth(year, month, 1);
  return {
    year,
    month,
    start: makeDateText(year, month, 1),
    end: makeDateText(next.year, next.month, 1),
    label: `${year}年${month}月`,
  };
}

function getTrendRange(mode, range, current) {
  if (mode === "week" && range.end > makeDateText(current.year, current.month, current.day)) {
    return {
      ...range,
      end: addAnalysisDays(makeDateText(current.year, current.month, current.day), 1),
      isPartial: true,
      asOf: makeDateText(current.year, current.month, current.day),
    };
  }
  if (mode === "month" && range.start === current.start) {
    return {
      ...range,
      end: addAnalysisDays(makeDateText(current.year, current.month, current.day), 1),
      isPartial: true,
      asOf: makeDateText(current.year, current.month, current.day),
    };
  }
  if (mode === "year" && Number(range.start.slice(0, 4)) === current.year) {
    const nextMonth = addMonth(current.year, current.month, 1);
    return {
      ...range,
      end: makeDateText(nextMonth.year, nextMonth.month, 1),
      isPartial: true,
      asOf: makeDateText(current.year, current.month, current.day),
    };
  }
  return { ...range, isPartial: false, asOf: "" };
}

function getPreviousAnalysisRange(mode, range, current) {
  if (mode === "week") {
    const today = makeDateText(current.year, current.month, current.day);
    const end = range.end > today ? addAnalysisDays(today, -6) : range.start;
    return { start: addAnalysisDays(range.start, -7), end };
  }
  if (mode === "month") {
    const previous = addMonth(range.year, range.month, -1);
    return {
      start: makeDateText(previous.year, previous.month, 1),
      end: range.start,
    };
  }
  if (mode === "year") {
    const year = Number(range.start.slice(0, 4));
    return {
      start: `${year - 1}-01-01`,
      end: range.start,
    };
  }
  if (["calendar", "custom"].includes(mode)) {
    const days = Math.round(
      (new Date(`${range.end}T00:00:00Z`) - new Date(`${range.start}T00:00:00Z`)) / 86400000
    );
    return { start: addAnalysisDays(range.start, -Math.max(1, days)), end: range.start };
  }
  return null;
}

async function getAnalysisRecords(query, maxRecords = Infinity, deadline = Infinity) {
  const rows = [];
  let offset = 0;
  let cursor = null;
  while (true) {
    if (Date.now() >= deadline) {
      const error = new Error("BRIEF_STATISTICS_TIMEOUT");
      error.code = "BRIEF_STATISTICS_TIMEOUT";
      throw error;
    }
    const pageQuery = cursor
      ? _.and([
          query,
          _.or([{ date: _.gt(cursor.date) }, { date: cursor.date, _id: _.gt(cursor._id) }]),
        ])
      : query;
    let queryBuilder = db
      .collection("records")
      .where(pageQuery)
      .field({
        _id: true,
        date: true,
        type: true,
        amount: true,
        account: true,
        accountId: true,
        accountScope: true,
        accountOwnerOpenid: true,
        incomeOwnerOpenid: true,
        ownerOpenid: true,
        familyAttribution: true,
        categoryId: true,
        categoryName: true,
        parentCategory: true,
        categoryIcon: true,
        note: true,
      })
      .orderBy("date", "asc")
      .orderBy("_id", "asc");
    if (typeof queryBuilder.skip === "function") {
      queryBuilder = queryBuilder.skip(cursor ? 0 : offset);
    }
    const page = (await queryBuilder.limit(100).get()).data || [];
    rows.push(...page);
    if (rows.length > maxRecords) throw new Error("ANALYSIS_RECORD_LIMIT_EXCEEDED");
    if (page.length < 100) return rows;
    const next = page[page.length - 1];
    if (!next.date || !next._id || (cursor && cursor.date === next.date && cursor._id === next._id)) throw analysisSnapshotChangedError();
    cursor = next;
    offset += page.length;
  }
}

async function loadAnalysisCategoryRows(ledgerId, rows = []) {
  if (!ledgerId || !Array.isArray(rows) || !rows.length) return [];
  const hasLegacyWithoutId = rows.some((item) => item && !item.categoryId);
  if (hasLegacyWithoutId) {
    const result = await db
      .collection("categories")
      .where({ ledgerId })
      .limit(200)
      .get();
    return result.data || [];
  }
  const ids = [...new Set(rows.map((item) => item && item.categoryId).filter(Boolean))];
  if (!ids.length) return [];
  const categoryRows = [];
  for (let index = 0; index < ids.length; index += 20) {
    const batch = ids.slice(index, index + 20);
    const result = await db
      .collection("categories")
      .where({ ledgerId, _id: _.in(batch) })
      .limit(20)
      .get();
    categoryRows.push(...(result.data || []));
  }
  return categoryRows;
}

async function aggregatePeriodTotals(ledgerId, startDate, endDate, prefixLength) {
  if (!db || typeof db.collection !== "function" || !$ || typeof $.substr !== "function") {
    return null;
  }
  const coll = db.collection("records");
  if (!coll || typeof coll.aggregate !== "function") return null;
  try {
    const res = await coll
      .aggregate()
      .match({
        ledgerId,
        date: _.gte(startDate).and(_.lt(endDate)),
        type: _.in(["income", "expense"]),
      })
      .group({
        _id: {
          period: $.substr(["$date", 0, prefixLength]),
          type: "$type",
        },
        total: $.sum($.floor($.add([$.multiply(["$amount", 100]), 0.5]))),
      })
      .end();
    const map = new Map();
    for (const row of (res && res.list) || []) {
      const period = row && row._id && row._id.period ? String(row._id.period) : "";
      const type = row && row._id && row._id.type ? String(row._id.type) : "";
      if (!period || (type !== "income" && type !== "expense")) continue;
      const bucket = map.get(period) || { income: 0, expense: 0 };
      bucket[type] += Number(row.total || 0);
      map.set(period, bucket);
    }
    return map;
  } catch (error) {
    console.warn("analysis aggregation fallback to record scan", error);
    return null;
  }
}

async function getAnalysis(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  if (!ledger) return ok({ noLedger: true });
  const role = getLedgerRole(openid, ledger);
  assertReadable(role);
  assertNoAnalysisCategoryMigration(ledger);
  const snapshotRevision = readAnalysisRevision(ledger);
  const mode = ["week", "month", "year", "calendar", "custom", "all"].includes(data.mode)
    ? data.mode
    : "month";
  const range = getAnalysisRange(mode, data.anchor, data.customStart, data.customEnd);
  const currentMonthRange = getCurrentMonthRange();
  const today = makeDateText(
    currentMonthRange.year,
    currentMonthRange.month,
    currentMonthRange.day
  );
  // Keep monthly and yearly totals aligned with the full selected period,
  // including records dated later in the current period. Trend cutoff and
  // daily-average day counts are calculated separately below.
  if (mode === "week" && range.end > today) {
    range.end = addAnalysisDays(today, 1);
  }
  const query = { ledgerId: ledger._id };
  if (range.start) query.date = _.gte(range.start).and(_.lt(range.end));
  const previousRange = getPreviousAnalysisRange(mode, range, currentMonthRange);
  const isCurrentMonth = mode === "month" && range.start === currentMonthRange.start;
  const selectedYear = mode === "year" ? Number(range.start.slice(0, 4)) : 0;

  let extendedRecords = null;
  let aggregatedMonthsMap = null;
  let aggregatedYearsMap = null;

  if (data.analysisView && mode === "month") {
    const first = addMonth(range.year, range.month, -5);
    const start = makeDateText(first.year, first.month, 1);
    aggregatedMonthsMap = await aggregatePeriodTotals(ledger._id, start, range.end, 7);
    if (!aggregatedMonthsMap) {
      extendedRecords = await getAnalysisRecords({
        ledgerId: ledger._id,
        date: _.gte(start).and(_.lt(range.end)),
      });
    }
  }
  if (mode === "year" && selectedYear <= currentMonthRange.year) {
    const yearTrendStart = `${selectedYear - 4}-01-01`;
    const yearTrendEnd =
      selectedYear === currentMonthRange.year
        ? addAnalysisDays(today, 1)
        : `${selectedYear + 1}-01-01`;
    aggregatedYearsMap = await aggregatePeriodTotals(ledger._id, yearTrendStart, yearTrendEnd, 4);
    if (!aggregatedYearsMap && data.analysisView) {
      extendedRecords = await getAnalysisRecords({
        ledgerId: ledger._id,
        date: _.gte(yearTrendStart).and(_.lt(range.end)),
      });
    }
  }

  const previousWeekFullRange =
    mode === "week"
      ? { start: addAnalysisDays(range.start, -7), end: range.start }
      : null;
  const previousFetchRange = previousWeekFullRange || previousRange;

  let records;
  let previousRecords = [];
  let previousFullWeekRecords = [];
  if (extendedRecords) {
    records = extendedRecords.filter((record) => record.date >= range.start && record.date < range.end);
    if (previousRange) {
      previousRecords = extendedRecords.filter(
        (record) => record.date >= previousRange.start && record.date < previousRange.end
      );
    }
  } else {
    const [curRes, prevRes] = await Promise.all([
      getAnalysisRecords(query),
      previousFetchRange
        ? getAnalysisRecords({
            ledgerId: ledger._id,
            date: _.gte(previousFetchRange.start).and(_.lt(previousFetchRange.end)),
          })
        : Promise.resolve([]),
    ]);
    records = curRes;
    if (previousWeekFullRange) {
      previousFullWeekRecords = prevRes;
      previousRecords = prevRes.filter(
        (record) => record.date >= previousRange.start && record.date < previousRange.end
      );
    } else {
      previousRecords = prevRes;
    }
  }

  let recentYearRecords = [];
  if (mode === "year" && selectedYear <= currentMonthRange.year && !aggregatedYearsMap) {
    recentYearRecords =
      extendedRecords ||
      (await getAnalysisRecords({
        ledgerId: ledger._id,
        date: _.gte(String(selectedYear - 4) + "-01-01").and(
          _.lt(
            selectedYear === currentMonthRange.year
              ? addAnalysisDays(today, 1)
              : String(selectedYear + 1) + "-01-01"
          )
        ),
      }));
  }

  let recentMonths = [];
  if (data.analysisView && mode === "month") {
    const first = addMonth(range.year, range.month, -5);
    if (aggregatedMonthsMap) {
      recentMonths = Array.from({ length: 6 }, (_, index) => {
        const month = addMonth(first.year, first.month, index);
        const key = `${month.year}-${String(month.month).padStart(2, "0")}`;
        const bucket = aggregatedMonthsMap.get(key) || { income: 0, expense: 0 };
        return {
          key,
          label: `${month.month}月`,
          income: bucket.income / 100,
          expense: bucket.expense / 100,
        };
      });
    } else {
      const buckets = new Map(
        Array.from({ length: 6 }, (_, index) => {
          const month = addMonth(first.year, first.month, index);
          const key = `${month.year}-${String(month.month).padStart(2, "0")}`;
          return [key, { key, label: `${month.month}月`, income: 0, expense: 0 }];
        })
      );
      (extendedRecords || []).forEach((record) => {
        const bucket = buckets.get(record.date.slice(0, 7));
        if (bucket && (record.type === "income" || record.type === "expense"))
          bucket[record.type] += moneyCents(record.amount);
      });
      recentMonths = Array.from(buckets.values(), (bucket) => ({
        ...bucket,
        income: bucket.income / 100,
        expense: bucket.expense / 100,
      }));
    }
  }
  const hasDailyRange = ["week", "month", "year", "calendar", "custom"].includes(mode);
  const analysisEnd = hasDailyRange ? range.end : "";
  const analysisDayCount = hasDailyRange
    ? mode === "month" && isCurrentMonth
      ? currentMonthRange.day
      : Math.max(
          1,
          Math.round(
            (new Date(`${analysisEnd}T00:00:00Z`) - new Date(`${range.start}T00:00:00Z`)) / 86400000
          )
        )
    : 0;
  const trendRange = getTrendRange(mode, range, currentMonthRange);
  const trendRecords = records.filter(
    (record) =>
      !trendRange.start || (record.date >= trendRange.start && record.date < trendRange.end)
  );
  const allTimeTrend = mode === "all" && data.autoTrend ? makeAllTimeTrend(trendRecords) : null;
  const recordDates = mode === "all" ? records.map((record) => record.date).sort() : [];
  const overview = summarizeAnalysisRecords(records);
  const previousOverview = summarizeAnalysisRecords(previousRecords);
  const expense = overview.expense;
  const incomeTotal = overview.income;
  const expenseAccounts = {},
    incomeAccounts = {},
    members = {},
    dailyExpense = {};
  records.forEach((record) => {
    const amount = moneyCents(record.amount);
    if (record.type === "income") {
      const account = String(record.account || "未设置账户");
      const acc = incomeAccounts[account] || { amount: 0, recordCount: 0 };
      acc.amount += amount;
      acc.recordCount += 1;
      incomeAccounts[account] = acc;
      return;
    }
    if (record.type !== "expense") return;
    const account = String(record.account || "未设置账户");
    const acc = expenseAccounts[account] || { amount: 0, recordCount: 0 };
    acc.amount += amount;
    acc.recordCount += 1;
    expenseAccounts[account] = acc;
    const creatorId = String(record.ownerOpenid || "");
    const member = members[creatorId] || { amount: 0, recordCount: 0 };
    member.amount += amount;
    member.recordCount += 1;
    members[creatorId] = member;
    dailyExpense[record.date] = (dailyExpense[record.date] || 0) + amount;
  });
  const categoryList = groupAnalysisCategories(records, "expense");
  const incomeCategoryList = groupAnalysisCategories(records, "income");
  const accountList = Object.keys(expenseAccounts)
    .map((name) => ({
      name,
      amount: expenseAccounts[name].amount / 100,
      recordCount: expenseAccounts[name].recordCount,
      rate: expense ? Math.round(expenseAccounts[name].amount / expense) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
  const incomeAccountList = Object.keys(incomeAccounts)
    .map((name) => ({
      name,
      amount: incomeAccounts[name].amount / 100,
      recordCount: incomeAccounts[name].recordCount,
      rate: incomeTotal ? Math.round(incomeAccounts[name].amount / incomeTotal) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
  const categoryChanges = (items) => {
    const result = {};
    ["income", "expense"].forEach((type) => {
      groupAnalysisCategories(items, type).forEach((item) => {
        result[`${type}:${item.key}`] = { amount: item.amount, name: item.name, type };
      });
    });
    return result;
  };
  const previousCategory = categoryChanges(previousRecords);
  const currentCategory = categoryChanges(records);
  const money = (value) =>
    Number(value || 0)
      .toFixed(2)
      .replace(/\.00$/, "");
  const insights = [];
  const topExpense = categoryList[0];
  if (topExpense)
    insights.push(
      "支出最多的是" +
        topExpense.name +
        "，共 ¥" +
        money(topExpense.amount) +
        "，占支出 " +
        topExpense.rate +
        "%"
    );
  if (mode !== "all") {
    const changes = Object.keys({ ...currentCategory, ...previousCategory })
      .map((key) => ({
        key,
        current: (currentCategory[key] || {}).amount || 0,
        previous: (previousCategory[key] || {}).amount || 0,
        name: (currentCategory[key] || previousCategory[key]).name,
        type: (currentCategory[key] || previousCategory[key]).type,
      }))
      .filter((item) => item.current !== item.previous)
      .sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous));
    const change = changes[0];
    if (change) {
      const label = change.name + (change.type === "income" ? "收入" : "支出"),
        delta = change.current - change.previous;
      if (!change.previous) insights.push(label + "本期新增 ¥" + money(change.current));
      else
        insights.push(
          label +
            "较上期" +
            (delta > 0 ? "增加" : "减少") +
            " ¥" +
            money(Math.abs(delta)) +
            "，变化 " +
            Math.round((Math.abs(delta) * 100) / change.previous) +
            "%"
        );
    }
    const recordDelta = records.length - previousRecords.length;
    if (recordDelta && insights.length < 3)
      insights.push(
        "这期记了 " +
          records.length +
          " 笔，比上期" +
          (recordDelta > 0 ? "多" : "少") +
          " " +
          Math.abs(recordDelta) +
          " 笔"
      );
  } else {
    const peakDate = Object.keys(dailyExpense).sort((a, b) => dailyExpense[b] - dailyExpense[a])[0];
    if (peakDate && insights.length < 3)
      insights.push(peakDate + " 是累计支出最高的一天，共 ¥" + money(dailyExpense[peakDate] / 100));
    const topIncome = incomeCategoryList[0];
    if (topIncome && insights.length < 3)
      insights.push(topIncome.name + "是最主要的收入来源，累计 ¥" + money(topIncome.amount));
  }
  if (!insights.length) insights.push("这段时间还没有足够的记录可以分析");
  const comparison = getAnalysisComparison(overview, previousOverview, mode !== "all");
  const insightGroups = { up: [], down: [], neutral: [...insights] };
  if (comparison.enabled) {
    const labels = {
      income: "收入",
      expense: "支出",
      balance: "结余",
    };
    Object.keys(labels).forEach((metric) => {
      const item = comparison[metric];
      if (!item || item.direction === "flat") return;
      const direction = item.direction === "up" ? "up" : "down";
      const amount = money(Math.abs(item.delta));
      insightGroups[direction].push(
        `${labels[metric]}${direction === "up" ? "上升" : "下降"} ¥${amount}`
      );
    });
  }
  const family = ledger.type === "shared" ? familyExpenseGroups(records) : null;
  const familyIds = family
    ? [...family.payers, ...family.consumers].map((item) => item.openid)
    : [];
  const users = await getUsersByOpenids([...Object.keys(members), ...familyIds]);
  const decorateFamily = (rows) =>
    rows.map((item) => ({
      ...item,
      name: item.openid
        ? (users[item.openid] || {}).nickName || (item.openid === openid ? "我" : "历史成员")
        : "其他",
    }));
  let dashboard = null;
  if (data.analysisView) {
    dashboard = makeAnalysisDashboard(
      records,
      previousRecords,
      data.analysisType === "income" ? "income" : "expense",
      analysisDayCount
    );
  }
  const categoryRows = await loadAnalysisCategoryRows(ledger._id, [
    ...categoryList,
    ...incomeCategoryList,
    ...(dashboard ? dashboard.categories : []),
  ]);
  const attachPreviousAmount = (rows, type) =>
    rows.map((item) => {
      const prevEntry = previousCategory[`${type}:${item.key}`];
      return {
        ...item,
        previousAmount: prevEntry ? roundAnalysisMoney(prevEntry.amount) : 0,
      };
    });
  const enrichedCategoryList = attachPreviousAmount(
    applyCategoryIcons(categoryList, categoryRows, "expense"),
    "expense"
  );
  const enrichedIncomeCategoryList = attachPreviousAmount(
    applyCategoryIcons(incomeCategoryList, categoryRows, "income"),
    "income"
  );
  if (dashboard) {
    dashboard.categories = applyCategoryIcons(dashboard.categories, categoryRows, dashboard.type);
  }
  const finalLedger = await getLedgerForUser(openid, ledger._id);
  const finalRole = getLedgerRole(openid, finalLedger);
  assertReadable(finalRole);
  const endRevision = assertAnalysisSnapshot(finalLedger, snapshotRevision);
  const stableRevision = snapshotRevision !== null && endRevision !== null ? endRevision : null;
  return ok({
    ledger: {
      _id: finalLedger._id,
      name: finalLedger.name,
      type: finalLedger.type || "personal",
    },
    role: finalRole,
    readonly: finalRole === "readonly",
    ...(stableRevision !== null ? { snapshotRevision: stableRevision } : {}),
    mode,
    range,
    // 兼容顶层直接读取
    expense: overview.expense,
    income: overview.income,
    balance: overview.balance,
    count: overview.recordCount,
    expenseCount: overview.expenseCount,
    incomeCount: overview.incomeCount,
    ...(dashboard ? { dashboard } : {}),
    recentMonths,
    previousTrend:
      mode === "week"
        ? makeAnalysisTrendBuckets("week", previousWeekFullRange, previousFullWeekRecords)
        : [],
    overview: {
      ...overview,
      dayCount: analysisDayCount,
      dailyExpense: hasDailyRange ? roundAnalysisMoney(expense / Math.max(1, analysisDayCount)) : 0,
    },
    previousOverview,
    comparisonRange: previousRange,
    comparison,
    insightGroups,
    budget: {
      enabled: isCurrentMonth && Boolean(finalLedger.budgetEnabled),
      amount: isCurrentMonth ? Number(finalLedger.monthlyBudget || 0) : 0,
      spent: expense,
      remaining: isCurrentMonth
        ? roundAnalysisMoney(Number(finalLedger.monthlyBudget || 0) - expense)
        : 0,
      rate:
        isCurrentMonth && Number(finalLedger.monthlyBudget || 0)
          ? Math.round((expense * 100) / Number(finalLedger.monthlyBudget || 0))
          : 0,
      annualEnabled: mode === "year" && Boolean(finalLedger.annualBudgetEnabled),
      annualAmount: mode === "year" ? Number(finalLedger.annualBudget || 0) : 0,
      categoryBudgets: Array.isArray(finalLedger.categoryBudgets)
        ? finalLedger.categoryBudgets.map((item) => ({
            categoryId: String(item.categoryId || ""),
            categoryName: String(item.categoryName || ""),
            monthlyBudget: Number(item.monthlyBudget || item.budget || 0),
            annualBudget: Number(item.annualBudget || 0),
          }))
        : [],
    },
    trend: allTimeTrend
      ? allTimeTrend.buckets
      : makeAnalysisTrendBuckets(mode, trendRange, trendRecords),
    recordRange: recordDates.length
      ? { start: recordDates[0], end: addAnalysisDays(recordDates[recordDates.length - 1], 1) }
      : null,
    trendMeta: {
      granularity: allTimeTrend ? allTimeTrend.granularity : mode === "custom" ? "day" : "",
      isPartial: trendRange.isPartial,
      asOf: trendRange.asOf,
    },
    recentYearTrend:
      mode === "year" && selectedYear <= currentMonthRange.year
        ? (aggregatedYearsMap
            ? Array.from({ length: 5 }, (_, idx) => {
                const yr = selectedYear - 4 + idx;
                const key = String(yr);
                const bucket = aggregatedYearsMap.get(key) || { income: 0, expense: 0 };
                return {
                  key,
                  label: key,
                  income: bucket.income / 100,
                  expense: bucket.expense / 100,
                  balance: (bucket.income - bucket.expense) / 100,
                };
              })
            : makeAnalysisRecentYearTrend(selectedYear, recentYearRecords))
        : [],
    calendarDays:
      mode === "calendar"
        ? (() => {
            const byDate = {};
            for (const record of records) {
              if (record.type !== "income" && record.type !== "expense") continue;
              const item = byDate[record.date] || {
                date: record.date,
                income: 0,
                expense: 0,
                recordCount: 0,
              };
              item[record.type] += moneyCents(record.amount);
              item.recordCount += 1;
              byDate[record.date] = item;
            }
            return Object.keys(byDate)
              .sort()
              .map((date) => ({
                date,
                income: byDate[date].income / 100,
                expense: byDate[date].expense / 100,
                recordCount: byDate[date].recordCount,
              }));
          })()
        : [],
    calendarRecords:
      mode === "calendar"
        ? records.map((record) => ({
            _id: record._id,
            date: record.date,
            type: record.type,
            amount: Number(record.amount || 0),
            categoryName: record.parentCategory || record.categoryName || "其他",
            account: record.account || "",
            note: record.note || "",
          }))
        : [],
    topExpenseRecords: ["week", "month", "year", "all"].includes(mode)
      ? records
          .filter((record) => record.type === "expense")
          .sort(
            (left, right) =>
              Number(right.amount || 0) - Number(left.amount || 0) ||
              String(right.date || "").localeCompare(String(left.date || "")) ||
              String(right._id || "").localeCompare(String(left._id || ""))
          )
          .slice(0, 10)
          .map((record) => ({
            _id: record._id,
            date: record.date,
            amount: roundAnalysisMoney(record.amount),
            categoryName: record.parentCategory || record.categoryName || "其他",
            categoryIcon: record.categoryIcon || "",
            account: record.account || "",
            note: record.note || "",
          }))
      : [],
    topIncomeRecords: ["week", "month", "year", "all"].includes(mode)
      ? records
          .filter((record) => record.type === "income")
          .sort(
            (left, right) =>
              Number(right.amount || 0) - Number(left.amount || 0) ||
              String(right.date || "").localeCompare(String(left.date || "")) ||
              String(right._id || "").localeCompare(String(left._id || ""))
          )
          .slice(0, 10)
          .map((record) => ({
            _id: record._id,
            date: record.date,
            amount: roundAnalysisMoney(record.amount),
            categoryName: record.parentCategory || record.categoryName || "其他",
            categoryIcon: record.categoryIcon || "",
            account: record.account || "",
            note: record.note || "",
          }))
      : [],
    categories: enrichedCategoryList,
    categoryChart: collapseAnalysisRanking(enrichedCategoryList),
    incomeCategories: enrichedIncomeCategoryList,
    incomeCategoryChart: collapseAnalysisRanking(enrichedIncomeCategoryList),
    accounts: accountList,
    incomeAccounts: incomeAccountList,
    family: family
      ? {
          ...family,
          payers: decorateFamily(family.payers),
          consumers: decorateFamily(family.consumers),
        }
      : null,
    members: Object.keys(members)
      .map((id) => ({
        openid: id,
        name: id ? (users[id] || {}).nickName || (id === openid ? "我" : "历史成员") : "其他",
        amount: members[id].amount / 100,
        recordCount: members[id].recordCount,
        categories: applyCategoryIcons(
          groupAnalysisCategories(
            records.filter((record) => String(record.ownerOpenid || "") === id),
            "expense"
          ),
          categoryRows,
          "expense"
        ),
        rate: expense ? Math.round(members[id].amount / expense) : 0,
      }))
      .sort((a, b) => b.amount - a.amount),
    insights,
  });
}

function getComparisonPeriods(unit, periods, current) {
  const max = unit === "month" ? 12 : unit === "year" ? 5 : 0;
  if (
    !max ||
    !Array.isArray(periods) ||
    periods.length < 2 ||
    periods.length > max ||
    new Set(periods).size !== periods.length
  )
    throw new Error("INVALID_COMPARISON_PERIODS");
  const today = makeDateText(current.year, current.month, current.day);
  return periods.map((value) => {
    if (
      typeof value !== "string" ||
      !(unit === "month" ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/).test(value)
    )
      throw new Error("INVALID_COMPARISON_PERIODS");
    const year = Number(value.slice(0, 4));
    const month = unit === "month" ? Number(value.slice(5, 7)) : 1;
    if (
      year < current.year - 10 ||
      year > current.year ||
      (unit === "month" && year === current.year && month > current.month)
    )
      throw new Error("INVALID_COMPARISON_PERIODS");
    const start = makeDateText(year, month, 1);
    const next = unit === "month" ? addMonth(year, month, 1) : { year: year + 1, month: 1 };
    const naturalEnd = makeDateText(next.year, next.month, 1);
    const partial = start <= today && naturalEnd > today;
    return { key: value, start, end: partial ? addAnalysisDays(today, 1) : naturalEnd, partial };
  });
}

async function getPeriodComparison(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  assertReadable(role);
  assertNoAnalysisCategoryMigration(ledger);
  const snapshotRevision = readAnalysisRevision(ledger);
  const periods = getComparisonPeriods(data.unit, data.periods, getCurrentMonthRange());
  const start = periods.map((item) => item.start).sort()[0];
  const sortedEnds = periods.map((item) => item.end).sort();
  const end = sortedEnds[sortedEnds.length - 1];
  const records = await getAnalysisRecords(
    { ledgerId: ledger._id, date: _.gte(start).and(_.lt(end)) },
    5000
  );
  const results = periods.map((period) => {
    const rows = records.filter(
      (record) => record.date >= period.start && record.date < period.end
    );
    return {
      ...period,
      overview: summarizeAnalysisRecords(rows),
      incomeCategories: groupAnalysisCategories(rows, "income"),
      expenseCategories: groupAnalysisCategories(rows, "expense"),
      family: ledger.type === "shared" ? familyExpenseGroups(rows) : null,
      creators: ledger.type === "shared" ? creatorExpenseGroups(rows) : [],
    };
  });
  if (ledger.type === "shared") {
    const ids = results.flatMap((item) =>
      [...item.family.payers, ...item.family.consumers, ...item.creators].map((row) => row.openid)
    );
    const users = await getUsersByOpenids(ids);
    const decorate = (rows) =>
      rows.map((row) => ({
        ...row,
        name: row.openid
          ? (users[row.openid] || {}).nickName || (row.openid === openid ? "我" : "历史成员")
          : "其他",
      }));
    results.forEach((item) => {
      item.family.payers = decorate(item.family.payers);
      item.family.consumers = decorate(item.family.consumers);
      item.creators = decorate(item.creators);
    });
  }
  const finalLedger = await getLedgerForUser(openid, ledger._id);
  const finalRole = getLedgerRole(openid, finalLedger);
  assertReadable(finalRole);
  const endRevision = assertAnalysisSnapshot(finalLedger, snapshotRevision);
  const stableRevision = snapshotRevision !== null && endRevision !== null ? endRevision : null;
  return ok({
    ledger: {
      _id: finalLedger._id,
      name: finalLedger.name,
      type: finalLedger.type || "personal",
    },
    role: finalRole,
    ...(stableRevision !== null ? { snapshotRevision: stableRevision } : {}),
    unit: data.unit,
    periods: results,
  });
}

// 简报与洞察共用分页读取及账本版本校验。
async function loadFinancialBriefSnapshot(openid, data, knownBudget = null) {
  const { getBriefPeriod } = require("../shared/financial-brief-snapshot");
  const { buildFinancialMetrics, monthStart } = require("../shared/financial-brief-metrics");
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertReadable(getLedgerRole(openid, ledger));
  const revision = readAnalysisRevision(ledger);
  assertAnalysisSnapshot(ledger, revision);
  const current = getCurrentMonthRange();
  const today = makeDateText(current.year, current.month, current.day);
  const period = getBriefPeriod(data.mode, data.anchor, today);
  const query = { ledgerId: ledger._id };
  if (period.comparisonRange) {
    const historyStart = period.mode === "year" ? String(Number(period.asOf.slice(0, 4)) - 4) + "-01-01" : monthStart(period.periodRange.end, -6);
    const start = historyStart < period.comparisonRange.start ? historyStart : period.comparisonRange.start;
    query.date = _.gte(start).and(_.lt(period.completeRange.end));
  }
  const records = await getAnalysisRecords(query, Infinity, Date.now() + 12000);
  const snapshot = buildFinancialMetrics(period, records, ledger, today, knownBudget);
  if (snapshot.family) {
    const members = [...snapshot.family.payers, ...snapshot.family.incomeOwners];
    const ids = [...new Set(members.map(item => item.key).filter(Boolean))];
    const names = [];
    for (let i = 0; i < ids.length; i += 50) {
      const users = await getUsersByOpenids(ids.slice(i, i + 50));
      for (const id of ids.slice(i, i + 50)) {
        names.push({ openid: id, name: (users[id] || {}).nickName || "" });
      }
    }
    snapshot.family.memberLabels = names;
  }
  const finalLedger = await getLedgerForUser(openid, ledger._id);
  assertReadable(getLedgerRole(openid, finalLedger));
  assertAnalysisSnapshot(finalLedger, revision);
  const currentPeriodRecords = records.filter((r) =>
    r &&
    ["income", "expense"].includes(r.type) &&
    (!period.periodRange.start || r.date >= period.periodRange.start) &&
    (!period.periodRange.end || r.date < period.periodRange.end)
  );
  return { ...snapshot, ledgerId: ledger._id, syncRevision: revision, _aiRecords: currentPeriodRecords };
}

module.exports = {
  loadFinancialBriefSnapshot,
  getAnalysis,
  getPeriodComparison,
  getComparisonPeriods,
  getAnalysisRange,
  getPreviousAnalysisRange,
  getTrendRange,
  readAnalysisRevision,
  assertAnalysisSnapshot,
};
