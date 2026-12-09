const { moneyCents } = require("../analysis.helpers");
const { buildCashflowSnapshot } = require("./financial-brief-snapshot");

const ratio = (a, b) => b ? a / b : null;
const sum = rows => rows.reduce((total, row) => total + moneyCents(row.amount), 0);
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length ? (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2 : null;
}
function groups(rows, identity, name = identity) {
  const map = new Map();
  for (const row of rows) {
    const key = identity(row);
    const item = map.get(key) || { key, name: name(row), amountCents: 0, count: 0 };
    item.name = name(row) || item.name;
    item.amountCents += moneyCents(row.amount);
    item.count++;
    map.set(key, item);
  }
  const total = sum(rows);
  return [...map.values()].map(item => ({
    ...item, share: ratio(item.amountCents, total), averageCents: ratio(item.amountCents, item.count),
  })).sort((a, b) => b.amountCents - a.amountCents || a.key.localeCompare(b.key));
}
const categoryKey = row => row.type + ":" + (row.categoryId || "legacy:" + JSON.stringify([row.parentCategory || "", row.categoryName || ""]));
const categoryName = row => row.categoryName || row.parentCategory || "未知分类";
const accountKey = row => row.accountId
  ? JSON.stringify([row.accountScope || "", row.accountScope === "ledger" ? "" : row.accountOwnerOpenid || "", row.accountId])
  : "legacy:" + (row.account || "");
function within(rows, range) {
  return range ? rows.filter(row => (!range.start || row.date >= range.start) && (!range.end || row.date < range.end)) : [];
}
function monthStart(date, offset) {
  const value = new Date(date.slice(0, 7) + "-01T00:00:00Z");
  value.setUTCMonth(value.getUTCMonth() + offset);
  return value.toISOString().slice(0, 10);
}
function addDaysYMD(date, days) {
  const value = new Date(Date.parse(date + "T00:00:00Z") + days * 86400000);
  return value.toISOString().slice(0, 10);
}
function computeStreak(records, period, today) {
  const relevantDates = [...new Set(
    records
      .filter(row => ["income", "expense"].includes(row.type) && row.date <= period.asOf)
      .map(row => row.date)
  )].sort((a, b) => b.localeCompare(a));
  const dateSet = new Set(relevantDates);
  let cursor = period.asOf;
  if (period.asOf === today && !dateSet.has(cursor)) {
    cursor = addDaysYMD(today, -1);
  }
  let currentDays = 0;
  while (dateSet.has(cursor)) {
    currentDays += 1;
    cursor = addDaysYMD(cursor, -1);
  }
  const periodDates = [...new Set(
    within(records, period.periodRange)
      .filter(row => ["income", "expense"].includes(row.type))
      .map(row => row.date)
  )].sort();
  let maxDaysInPeriod = 0;
  let run = 0;
  for (let i = 0; i < periodDates.length; i++) {
    if (i === 0 || addDaysYMD(periodDates[i - 1], 1) === periodDates[i]) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > maxDaysInPeriod) maxDaysInPeriod = run;
  }
  const days = currentDays >= 7 ? currentDays : maxDaysInPeriod;
  return { currentDays, maxDaysInPeriod, days };
}
function isWithinFivePercent(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min >= 100 && max - min <= min * 0.05;
}
function findBestRecurringTriplet(lists) {
  let best = null;
  for (const a of lists[0]) {
    for (const b of lists[1]) {
      for (const c of lists[2]) {
        if (isWithinFivePercent([a, b, c])) {
          const avg = Math.round((a + b + c) / 3);
          if (!best || avg > best) best = avg;
        }
      }
    }
  }
  return best;
}
function computeRecurring(records, period, months) {
  const windowStarts = period.mode === "month"
    ? [monthStart(period.anchor + "-01", -2), monthStart(period.anchor + "-01", -1), period.anchor + "-01"]
    : months.slice(-3).map(item => item.month + "-01");
  if (windowStarts.length < 3) return { recurring: [], recurringTotalCents: 0 };
  const monthRanges = windowStarts.map((start, idx) => ({
    start,
    end: period.mode === "month" && idx === 2 ? period.periodRange.end : monthStart(start, 1),
  }));
  const byCategory = new Map();
  monthRanges.forEach((range, mIdx) => {
    const rows = within(records, range).filter(row => row.type === "expense" && row.date <= period.asOf);
    for (const row of rows) {
      const key = categoryKey(row);
      if (!byCategory.has(key)) {
        byCategory.set(key, { key, name: categoryName(row), lists: [[], [], []], rows: [[], [], []] });
      }
      const entry = byCategory.get(key);
      entry.name = categoryName(row) || entry.name;
      entry.lists[mIdx].push(moneyCents(row.amount));
      entry.rows[mIdx].push(row);
    }
  });
  const recurring = [];
  const monthLabels = windowStarts.map(s => s.slice(0, 7));
  for (const entry of byCategory.values()) {
    if (entry.lists.some(list => list.length === 0)) continue;
    let amountCents = findBestRecurringTriplet(entry.lists);
    if (amountCents === null && entry.lists.every(list => list.length <= 2)) {
      const totals = entry.lists.map(list => list.reduce((a, b) => a + b, 0));
      if (isWithinFivePercent(totals)) {
        amountCents = Math.round((totals[0] + totals[1] + totals[2]) / 3);
      }
    }
    if (amountCents !== null) {
      const matches = entry.rows.every(list => list.length === 1) ? entry.rows.map(list => list[0]) : [];
      const days = matches.map(row => Number(row.date.slice(8, 10)));
      const records = matches.length === 3 && matches.every(row => row._id && row.categoryId) &&
        Math.max(...days) - Math.min(...days) <= 3
        ? matches.map(row => ({ id: row._id, date: row.date, amountCents: moneyCents(row.amount) }))
        : [];
      recurring.push({ key: entry.key, name: entry.name, amountCents, months: monthLabels, records });
    }
  }
  recurring.sort((a, b) => b.amountCents - a.amountCents || a.key.localeCompare(b.key));
  const topRecurring = recurring.slice(0, 5);
  const recurringTotalCents = topRecurring.reduce((sumVal, item) => sumVal + item.amountCents, 0);
  return { recurring: topRecurring, recurringTotalCents };
}
function computeAnomalies(records, period, expenseCategories) {
  if (period.mode !== "month" || !period.completeRange || !period.completeRange.start) return [];
  const histMonths = Array.from({ length: 6 }, (_, i) => {
    const start = monthStart(period.completeRange.start, i - 6);
    const rows = within(records, { start, end: monthStart(start, 1) }).filter(row => ["income", "expense"].includes(row.type));
    const expenseRows = rows.filter(row => row.type === "expense");
    return { observed: rows.length > 0, expenses: groups(expenseRows, categoryKey, categoryName) };
  }).filter(item => item.observed);
  if (histMonths.length < 3) return [];
  const anomalies = [];
  for (const item of expenseCategories) {
    const histAmounts = histMonths.map(m => {
      const found = m.expenses.find(cat => cat.key === item.key);
      return found ? found.amountCents : 0;
    });
    const baseline = median(histAmounts);
    if (baseline > 0 && item.amountCents > baseline * 1.5 && item.amountCents - baseline >= 10000) {
      anomalies.push({
        key: item.key,
        name: item.name,
        currentCents: item.amountCents,
        baselineMedianCents: Math.round(baseline),
        deltaCents: Math.round(item.amountCents - baseline),
        multiple: Number((item.amountCents / baseline).toFixed(2)),
      });
    }
  }
  return anomalies.sort((a, b) => b.deltaCents - a.deltaCents || a.key.localeCompare(b.key)).slice(0, 3);
}
function volatility(values) {
  if (values.length < 3) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return ratio(Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length), mean);
}
function budgetMetrics(amountCents, usedCents, days, totalDays) {
  if (amountCents <= 0) return { status: "unset" };
  const remainingCents = amountCents - usedCents;
  const usage = usedCents / amountCents;
  const progress = days / totalDays;
  const deviation = usage - progress;
  return { amountCents, usedCents, remainingCents, usage, progress, deviation,
    overCents: Math.max(0, -remainingCents),
    remainingDailyCents: ratio(Math.max(0, remainingCents), totalDays - days),
    status: remainingCents < 0 ? "exceeded" : remainingCents === 0 ? "exhausted" : deviation > 0.08 ? "fast" : "normal" };
}
function buildFinancialMetrics(period, records, ledger = {}, today = period.asOf, knownBudget = null) {
  const snapshot = buildCashflowSnapshot(period, records);
  const current = within(records, period.periodRange).filter(row => ["income", "expense"].includes(row.type));
  const previous = within(records, period.comparisonRange).filter(row => ["income", "expense"].includes(row.type));
  const expense = current.filter(row => row.type === "expense");
  const income = current.filter(row => row.type === "income");
  const categories = groups(current, categoryKey, categoryName);
  const previousCategories = groups(previous, categoryKey, categoryName);
  const keys = new Set([...categories, ...previousCategories].map(item => item.key));
  const categoryDrivers = period.comparisonRange ? [...keys].map(key => {
    const now = categories.find(item => item.key === key);
    const prior = previousCategories.find(item => item.key === key);
    const currentCents = (now && now.amountCents) || 0;
    const previousCents = (prior && prior.amountCents) || 0;
    const deltaCents = currentCents - previousCents;
    const type = key.split(":")[0];
    const change = snapshot.comparison[type];
    const rate = ratio(deltaCents, previousCents);
    const significant = (Math.abs(deltaCents) >= 5000 && (rate === null || Math.abs(rate) >= 0.15)) ||
      (snapshot.cashflow[type + "Cents"] > 0 && Math.abs(deltaCents) >= snapshot.cashflow[type + "Cents"] * 0.05);
    return { key, name: (now || prior).name, currentCents, previousCents, deltaCents, rate,
      significant, currentCount: now ? now.count : 0, previousCount: prior ? prior.count : 0,
      contribution: change.deltaCents && Math.sign(change.deltaCents) === Math.sign(deltaCents)
        ? ratio(deltaCents, change.deltaCents) : null,
      state: !previousCents ? "new" : !currentCents ? "zero" : "changed",
      countChange: ((now && now.count) || 0) - ((prior && prior.count) || 0),
      averageChangeCents: now && prior ? now.averageCents - prior.averageCents : null };
  }).sort((a,b) => Math.abs(b.deltaCents) - Math.abs(a.deltaCents)) : [];
  const expenseCategories = groups(expense, categoryKey, categoryName);
  const amounts = expense.map(row => moneyCents(row.amount)).sort((a,b) => b-a);
  const total = snapshot.cashflow.expenseCents;
  const spendingBehavior = {
    categoryTopShare: expenseCategories.length ? expenseCategories[0].share : null,
    categoryTop3Share: ratio(expenseCategories.slice(0,3).reduce((a,b) => a+b.amountCents,0), total),
    topRecordShare: ratio(amounts[0] || 0, total),
    top3RecordShare: ratio(amounts.slice(0,3).reduce((a,b) => a+b,0), total),
    medianCents: median(amounts), activeDays: new Set(expense.map(row => row.date)).size,
    withoutLargestCents: total - (amounts[0] || 0),
    largestRecords: [...expense].sort((a,b) => moneyCents(b.amount) - moneyCents(a.amount)).slice(0, 3)
      .map(row => ({ id: row._id || "", date: row.date, amountCents: moneyCents(row.amount), categoryName: categoryName(row), categoryKey: categoryKey(row) })),
    frequentCategories: expenseCategories.filter(item => item.count >= 10 && item.averageCents <= 6000),
    accounts: groups(expense, accountKey, row => row.account || "未知账户"),
  };
  const endMonth = monthStart(period.periodRange.end, 0);
  const months = Array.from({length: 6}, (_, i) => {
    const start = monthStart(endMonth, i-6);
    const rows = within(records, { start, end: monthStart(start, 1) });
    const incoming = rows.filter(row => row.type === "income");
    const outgoing = rows.filter(row => row.type === "expense");
    return { month: start.slice(0,7), incomeCents: sum(incoming), expenseCents: sum(outgoing),
      incomeCount: incoming.length, expenseCount: outgoing.length, balanceCents: sum(incoming)-sum(outgoing) };
  });
  const incomeMonths = months.filter(item => item.incomeCount > 0).map(item => item.incomeCents);
  const sources = groups(income, categoryKey, categoryName);
  const incomeStability = { sources, sourceShare: sources.length ? sources[0].share : null,
    accounts: groups(income, accountKey, row => row.account || "未知账户"),
    recordedMonths: incomeMonths.length, missingMonths: 6-incomeMonths.length,
    medianMonthlyCents: median(incomeMonths), volatility: volatility(incomeMonths) };
  const observed = months.filter(item => item.incomeCount || item.expenseCount);
  const recent = months.slice(-3).filter(item => item.incomeCount || item.expenseCount);
  const historyExpenseMedian = median(observed.map(item => item.expenseCents));
  const recentExpenseMedian = median(recent.map(item => item.expenseCents));
  const year = Number(period.asOf.slice(0,4));
  const years = period.mode === "month" ? [] : Array.from({length: 5}, (_, i) => {
    const y = String(year - 4 + i);
    const end = String(Number(y) + 1) + "-01-01";
    const rows = within(records, { start: y + "-01-01", end: end < period.periodRange.end ? end : period.periodRange.end });
    const incoming = rows.filter(row => row.type === "income");
    const outgoing = rows.filter(row => row.type === "expense");
    return { year: y, incomeCents: sum(incoming), expenseCents: sum(outgoing), recordCount: incoming.length + outgoing.length };
  });
  const olderRows = within(records, { start: monthStart(endMonth, -6), end: monthStart(endMonth, -3) }).filter(row => row.type === "expense");
  const recentRows = within(records, { start: monthStart(endMonth, -3), end: endMonth }).filter(row => row.type === "expense");
  const olderCategories = groups(olderRows, categoryKey, categoryName);
  const recentCategories = groups(recentRows, categoryKey, categoryName);
  const structureChanges = observed.length >= 3 && olderRows.length && recentRows.length
    ? [...new Set([...olderCategories, ...recentCategories].map(x => x.key))].map(key => {
      const old = olderCategories.find(x => x.key === key);
      const next = recentCategories.find(x => x.key === key);
      return { key, name: (next || old).name, shareChange: ((next && next.share) || 0) - ((old && old.share) || 0) };
    }) : [];
  const trends = { months, years, observedMonths: observed.length,
    incomeVolatility: volatility(incomeMonths),
    expenseVolatility: volatility(observed.map(item => item.expenseCents)),
    highExpenseMonths: observed.length >= 3 && historyExpenseMedian > 0
      ? observed.filter(item => item.expenseCents >= historyExpenseMedian * 1.5) : [],
    recentExpenseDeltaCents: recentExpenseMedian == null || observed.length < 3 ? null : recentExpenseMedian - historyExpenseMedian,
    structureChanges,
    medianIncomeCents: median(months.slice(-3).filter(x=>x.incomeCount).map(x=>x.incomeCents)),
    medianExpenseCents: median(months.slice(-3).filter(x=>x.expenseCount).map(x=>x.expenseCents)),
    surplusMonths: months.filter(x=>x.balanceCents>0).length };
  let budget = { status: "historical_unavailable" };
  if (period.mode === "all") budget = { status: "not_applicable" };
  else if (today >= period.completeRange.start && today < period.completeRange.end) {
    const annual = period.mode === "year";
    const enabled = annual ? ledger.annualBudgetEnabled : ledger.budgetEnabled;
    const totalDays = (Date.parse(period.completeRange.end)-Date.parse(period.completeRange.start))/86400000;
    budget = { ...budgetMetrics(enabled ? moneyCents(annual ? ledger.annualBudget : ledger.monthlyBudget) : 0,
      total, snapshot.days, totalDays), source: "current_settings",
      categories: (ledger.categoryBudgets || []).map(item => {
        const monthly = item.monthlyBudget || item.budget || 0;
        const amount = annual ? item.annualBudget || monthly*12 : monthly;
        return { categoryId: item.categoryId || "", name: item.categoryName || "",
          source: annual && !item.annualBudget ? "monthly_times_12" : "current_settings",
          ...budgetMetrics(moneyCents(amount), sum(expense.filter(row => item.categoryId && row.categoryId === item.categoryId)), snapshot.days, totalDays) };
      }) };
  }
  if (budget.status === "historical_unavailable" && knownBudget) {
    const totalDays = (Date.parse(period.completeRange.end)-Date.parse(period.completeRange.start))/86400000;
    budget = { ...budgetMetrics(knownBudget.amountCents || 0, total, snapshot.days, totalDays),
      source: "saved_snapshot", settingsAsOf: knownBudget.settingsAsOf,
      categories: (knownBudget.categories || []).map(item => ({
        categoryId: item.categoryId, name: item.name, source: item.source,
        ...budgetMetrics(item.amountCents || 0, sum(expense.filter(row => item.categoryId && row.categoryId === item.categoryId)), snapshot.days, totalDays),
      })) };
  }
  if (budget.amountCents && snapshot.days >= 7 && expense.length >= 5 && spendingBehavior.topRecordShare < 0.3 &&
      snapshot.days < (Date.parse(period.completeRange.end) - Date.parse(period.completeRange.start)) / 86400000) {
    budget.projectedCents = Math.round(total / snapshot.days * (Date.parse(period.completeRange.end) - Date.parse(period.completeRange.start)) / 86400000);
  }
  const family = ledger.type === "shared" ? {
    consumerKinds: groups(expense, row => {
      const attribution = row.familyAttribution || {};
      return ["public","multiple"].includes(attribution.consumerKind) || (attribution.consumerKind === "personal" && attribution.consumerOpenid)
        ? attribution.consumerKind : "unknown";
    }),
    payers: groups(expense, row => (row.familyAttribution && row.familyAttribution.payerOpenid) || ""),
    incomeOwners: groups(income, row => row.incomeOwnerOpenid || ""),
    publicCategories: groups(expense.filter(row => (row.familyAttribution && row.familyAttribution.consumerKind) === "public"), categoryKey, categoryName),
    publicChangeCents: period.comparisonRange ? sum(expense.filter(row => (row.familyAttribution && row.familyAttribution.consumerKind) === "public")) -
      sum(previous.filter(row => row.type === "expense" && (row.familyAttribution && row.familyAttribution.consumerKind) === "public")) : null,
  } : null;
  const totalCents = snapshot.cashflow.incomeCents + total;
  const dates = current.map(row => row.date).sort();
  const dataQuality = { recordCount: current.length, futureCount: snapshot.future.recordCount,
    recordedRange: dates.length ? { start: dates[0], end: dates[dates.length - 1] } : null,
    otherCategoryShare: ratio(sum(current.filter(row => categoryName(row) === "其他")), totalCents),
    missingAccountShare: ratio(sum(current.filter(row => !row.accountId && !row.account)), totalCents),
    legacyAccountShare: ratio(sum(current.filter(row => !row.accountId && row.account || row.accountId && (!row.accountScope || row.accountScope === "personal" && !row.accountOwnerOpenid))), totalCents),
    familyMissingPayerShare: family ? (family.payers.find(x => !x.key) || {}).share || 0 : null,
    familyMissingConsumerShare: family ? (family.consumerKinds.find(x => x.key === "unknown") || {}).share || 0 : null,
    familyMissingIncomeShare: family ? (family.incomeOwners.find(x => !x.key) || {}).share || 0 : null,
    missingCategoryCount: current.filter(row => !row.categoryId).length,
    missingAccountCount: current.filter(row => !row.accountId).length,
    missingIncomeMonths: incomeStability.missingMonths,
    insufficientDistribution: expense.length < 5 };
  const streak = computeStreak(records, period, today);
  const { recurring, recurringTotalCents } = computeRecurring(records, period, months);
  const anomalies = computeAnomalies(records, period, expenseCategories);
  let safeDaily = null;
  if (period.mode !== "all" && period.completeRange && period.completeRange.start && period.completeRange.end) {
    const periodTotalDays = (Date.parse(period.completeRange.end) - Date.parse(period.completeRange.start)) / 86400000;
    const remainingDays = periodTotalDays - snapshot.days;
    if (remainingDays > 0) {
      if (budget && budget.amountCents > 0 && budget.remainingDailyCents != null) {
        safeDaily = {
          amountCents: Math.round(budget.remainingDailyCents),
          remainingDays,
          source: "budget",
          referenceCents: budget.amountCents,
        };
      } else if (period.mode === "month" && trends.medianExpenseCents != null && trends.medianExpenseCents > 0) {
        const remainingEstimate = Math.max(0, Math.round(trends.medianExpenseCents) - total);
        safeDaily = {
          amountCents: Math.round(remainingEstimate / remainingDays),
          remainingDays,
          source: "recent_median",
          referenceCents: Math.round(trends.medianExpenseCents),
        };
      }
    }
  }
  return { ...snapshot, categoryDrivers, spendingBehavior, budget, incomeStability, family, trends, dataQuality,
    streak, recurring, recurringTotalCents, anomalies, safeDaily };
}
module.exports = { buildFinancialMetrics, monthStart };
