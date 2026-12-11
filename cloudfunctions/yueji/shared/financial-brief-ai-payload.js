const { moneyCents } = require("../analysis.helpers");

function centsToYuan(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 0;
  return Number((n / 100).toFixed(2));
}

function nullableCentsToYuan(cents) {
  if (cents === null || cents === undefined || !Number.isFinite(Number(cents))) return null;
  return centsToYuan(cents);
}

function roundRate(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return null;
  return Number(Number(val).toFixed(4));
}

/**
 * 脱敏单条备注：替换手机号、12~19位卡号/订单号、邮箱，清理空白并截断至25字。
 */
function sanitizeNote(text) {
  if (typeof text !== "string") return "";
  let s = text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "*")
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "*")
    .replace(/\d{12,19}/g, "*")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length > 25) s = s.slice(0, 25);
  return s;
}

function buildMemberAliasMap(snapshot, records) {
  const map = new Map();
  const labels = ["成员A", "成员B", "成员C", "成员D", "成员E", "成员F"];
  const assign = (openid) => {
    if (!openid || typeof openid !== "string") return "";
    if (!map.has(openid)) {
      const idx = map.size;
      map.set(openid, idx < labels.length ? labels[idx] : `成员${idx + 1}`);
    }
    return map.get(openid);
  };

  const family = snapshot && snapshot.family;
  if (family) {
    (family.payers || []).forEach((p) => assign(p && p.key));
    (family.incomeOwners || []).forEach((o) => assign(o && o.key));
  }
  (records || []).forEach((r) => {
    if (!r) return;
    const attr = r.familyAttribution || {};
    if (attr.payerOpenid) assign(attr.payerOpenid);
    if (attr.consumerOpenid) assign(attr.consumerOpenid);
    if (r.incomeOwnerOpenid) assign(r.incomeOwnerOpenid);
  });
  return map;
}

function resolveConsumerKind(row, memberAliasMap) {
  const attr = (row && row.familyAttribution) || {};
  if (attr.consumerKind === "public") return "public";
  if (attr.consumerKind === "multiple") return "multiple";
  if (attr.consumerKind === "personal" && attr.consumerOpenid) {
    return memberAliasMap.get(attr.consumerOpenid) || "成员A";
  }
  if (attr.payerOpenid) {
    return memberAliasMap.get(attr.payerOpenid) || "成员A";
  }
  return "unknown";
}

function toCompactRecord(row, memberAliasMap, isSharedLedger) {
  const category = row.categoryName || row.parentCategory || "其他";
  const item = {
    id: String(row._id || row.id || ""),
    date: String(row.date || ""),
    type: row.type === "income" ? "income" : "expense",
    amountYuan: centsToYuan(moneyCents(row.amount)),
    category,
    note: sanitizeNote(row.note || ""),
  };
  if (isSharedLedger) {
    item.consumerKind = resolveConsumerKind(row, memberAliasMap);
  }
  return item;
}

function aggregateHighFrequency(compactRecords, limit = 25) {
  const groups = new Map();
  for (const r of compactRecords) {
    if (r.type !== "expense") continue;
    const normNote = r.note || "(无备注)";
    const key = `${r.category}::${normNote}`;
    const existing = groups.get(key) || {
      category: r.category,
      note: r.note,
      count: 0,
      totalCents: 0,
    };
    existing.count += 1;
    existing.totalCents += Math.round(r.amountYuan * 100);
    groups.set(key, existing);
  }
  return [...groups.values()]
    .filter((g) => g.count >= 2)
    .sort((a, b) => b.count - a.count || b.totalCents - a.totalCents)
    .slice(0, limit)
    .map((g) => ({
      category: g.category,
      note: g.note,
      count: g.count,
      totalYuan: centsToYuan(g.totalCents),
      avgYuan: centsToYuan(Math.round(g.totalCents / g.count)),
    }));
}

function buildMonthlyBreakdown(periodRecords, anchorYear) {
  const yearPrefix = String(anchorYear || "").slice(0, 4);
  const buckets = new Map();
  for (let m = 1; m <= 12; m++) {
    const key = `${yearPrefix}-${String(m).padStart(2, "0")}`;
    buckets.set(key, { month: key, incomeCents: 0, expenseCents: 0, incomeCount: 0, expenseCount: 0 });
  }
  for (const r of periodRecords) {
    const mKey = String(r.date || "").slice(0, 7);
    if (!buckets.has(mKey)) continue;
    const b = buckets.get(mKey);
    const cents = moneyCents(r.amount);
    if (r.type === "income") {
      b.incomeCents += cents;
      b.incomeCount += 1;
    } else if (r.type === "expense") {
      b.expenseCents += cents;
      b.expenseCount += 1;
    }
  }
  return [...buckets.values()].map((b) => ({
    month: b.month,
    incomeYuan: centsToYuan(b.incomeCents),
    expenseYuan: centsToYuan(b.expenseCents),
    balanceYuan: centsToYuan(b.incomeCents - b.expenseCents),
    incomeCount: b.incomeCount,
    expenseCount: b.expenseCount,
  }));
}

function normalizeSnapshotMetrics(snapshot, memberAliasMap, hasComparison = true) {
  const cf = snapshot.cashflow || {};
  const cmp = snapshot.comparison || {};
  const cmpSide = (side) => side ? {
    currentYuan: centsToYuan(side.currentCents),
    previousYuan: centsToYuan(side.previousCents),
    deltaYuan: centsToYuan(side.deltaCents),
    rate: roundRate(side.rate),
  } : null;

  const budget = snapshot.budget || {};
  const normBudget = {
    status: budget.status || "unset",
    source: budget.source || null,
    amountYuan: nullableCentsToYuan(budget.amountCents),
    usedYuan: nullableCentsToYuan(budget.usedCents),
    remainingYuan: nullableCentsToYuan(budget.remainingCents),
    overYuan: nullableCentsToYuan(budget.overCents),
    usage: roundRate(budget.usage),
    progress: roundRate(budget.progress),
    remainingDailyYuan: nullableCentsToYuan(budget.remainingDailyCents),
    projectedYuan: nullableCentsToYuan(budget.projectedCents),
    categories: (budget.categories || []).slice(0, 10).map((c) => ({
      name: c.name || "未命名分类",
      status: c.status,
      amountYuan: nullableCentsToYuan(c.amountCents),
      usedYuan: nullableCentsToYuan(c.usedCents),
      remainingYuan: nullableCentsToYuan(c.remainingCents),
    })),
  };

  const totalExpenseCents = Number((snapshot.cashflow && snapshot.cashflow.expenseCents) || 0);
  const totalIncomeCents = Number((snapshot.cashflow && snapshot.cashflow.incomeCents) || 0);
  const categoryDrivers = hasComparison
    ? (snapshot.categoryDrivers || []).slice(0, 12).map((d) => ({
      name: d.name,
      type: String(d.key || "").startsWith("income:") ? "income" : "expense",
      currentYuan: centsToYuan(d.currentCents),
      previousYuan: centsToYuan(d.previousCents),
      deltaYuan: centsToYuan(d.deltaCents),
      rate: roundRate(d.rate),
      significant: Boolean(d.significant),
      currentCount: d.currentCount || 0,
      previousCount: d.previousCount || 0,
      state: d.state,
    }))
    : (snapshot.categoryDrivers || [])
      .filter((d) => (d.currentCount || 0) > 0 || (d.currentCents || 0) > 0)
      .sort((a, b) => (b.currentCents || 0) - (a.currentCents || 0))
      .slice(0, 12)
      .map((d) => {
        const type = String(d.key || "").startsWith("income:") ? "income" : "expense";
        const denom = type === "income" ? totalIncomeCents : totalExpenseCents;
        return {
          name: d.name,
          type,
          currentYuan: centsToYuan(d.currentCents),
          currentCount: d.currentCount || 0,
          share: roundRate(denom > 0 ? (d.currentCents || 0) / denom : 0),
        };
      });

  const incStab = snapshot.incomeStability || {};
  const incomeStability = {
    sourceShare: roundRate(incStab.sourceShare),
    recordedMonths: incStab.recordedMonths || 0,
    missingMonths: incStab.missingMonths || 0,
    medianMonthlyYuan: nullableCentsToYuan(incStab.medianMonthlyCents),
    volatility: roundRate(incStab.volatility),
    sources: (incStab.sources || []).slice(0, 5).map((s) => ({
      name: s.name,
      amountYuan: centsToYuan(s.amountCents),
      count: s.count,
      share: roundRate(s.share),
    })),
  };

  const tr = snapshot.trends || {};
  const trends = {
    observedMonths: tr.observedMonths || 0,
    incomeVolatility: roundRate(tr.incomeVolatility),
    expenseVolatility: roundRate(tr.expenseVolatility),
    recentExpenseDeltaYuan: nullableCentsToYuan(tr.recentExpenseDeltaCents),
    medianIncomeYuan: nullableCentsToYuan(tr.medianIncomeCents),
    medianExpenseYuan: nullableCentsToYuan(tr.medianExpenseCents),
    surplusMonths: tr.surplusMonths || 0,
    months: (tr.months || []).map((m) => ({
      month: m.month,
      incomeYuan: centsToYuan(m.incomeCents),
      expenseYuan: centsToYuan(m.expenseCents),
      balanceYuan: centsToYuan(m.balanceCents),
      incomeCount: m.incomeCount,
      expenseCount: m.expenseCount,
    })),
    highExpenseMonths: (tr.highExpenseMonths || []).map((m) => ({
      month: m.month,
      expenseYuan: centsToYuan(m.expenseCents),
    })),
    structureChanges: (tr.structureChanges || []).slice(0, 6).map((s) => ({
      name: s.name,
      shareChange: roundRate(s.shareChange),
    })),
  };

  const recurring = (snapshot.recurring || []).slice(0, 8).map((r) => ({
    name: r.name,
    amountYuan: centsToYuan(r.amountCents),
    months: r.months || [],
  }));

  const anomalies = (snapshot.anomalies || []).slice(0, 8).map((a) => ({
    name: a.name,
    currentYuan: centsToYuan(a.currentCents),
    baselineMedianYuan: nullableCentsToYuan(a.baselineMedianCents),
    multiple: roundRate(a.multiple),
  }));

  const safeDaily = snapshot.safeDaily ? {
    amountYuan: centsToYuan(snapshot.safeDaily.amountCents),
    remainingDays: snapshot.safeDaily.remainingDays,
    source: snapshot.safeDaily.source,
    referenceYuan: centsToYuan(snapshot.safeDaily.referenceCents),
  } : null;

  let family = null;
  if (snapshot.family) {
    family = {
      consumerKinds: (snapshot.family.consumerKinds || []).map((c) => ({
        kind: ["public", "multiple", "personal", "unknown"].includes(c.key) ? c.key : "unknown",
        amountYuan: centsToYuan(c.amountCents),
        count: c.count,
        share: roundRate(c.share),
      })),
      payers: (snapshot.family.payers || []).map((p) => ({
        member: p.key ? (memberAliasMap.get(p.key) || "成员") : "unknown",
        amountYuan: centsToYuan(p.amountCents),
        count: p.count,
        share: roundRate(p.share),
      })),
      incomeOwners: (snapshot.family.incomeOwners || []).map((o) => ({
        member: o.key ? (memberAliasMap.get(o.key) || "成员") : "unknown",
        amountYuan: centsToYuan(o.amountCents),
        count: o.count,
        share: roundRate(o.share),
      })),
      publicChangeYuan: nullableCentsToYuan(snapshot.family.publicChangeCents),
    };
  }

  return {
    cashflow: {
      incomeYuan: centsToYuan(cf.incomeCents),
      expenseYuan: centsToYuan(cf.expenseCents),
      balanceYuan: centsToYuan(cf.balanceCents),
      incomeCount: cf.incomeCount || 0,
      expenseCount: cf.expenseCount || 0,
      recordCount: cf.recordCount || 0,
      saveRate: roundRate(cf.saveRate !== undefined ? cf.saveRate : cf.savingsRate),
    },
    comparison: hasComparison ? {
      income: cmpSide(cmp.income),
      expense: cmpSide(cmp.expense),
      balance: cmpSide(cmp.balance),
    } : null,
    categoryDrivers,
    budget: normBudget,
    incomeStability,
    trends,
    recurring,
    anomalies,
    safeDaily,
    family,
    streakDays: snapshot.streak ? snapshot.streak.days : 0,
  };
}

function buildActionCatalog(snapshot, periodRecords) {
  const catalog = [];
  const actionMap = {};
  const add = (id, label, action) => {
    if (!id || actionMap[id]) return;
    catalog.push({ id, label });
    actionMap[id] = action;
  };

  if (snapshot.budget && snapshot.budget.source === "current_settings") {
    add("budget_main", "查看本期预算", { kind: "budget", label: "查看本期预算" });
  }

  const drivers = Array.isArray(snapshot.categoryDrivers) ? snapshot.categoryDrivers : [];
  let expIdx = 0;
  let incIdx = 0;
  for (const d of drivers) {
    if (expIdx + incIdx >= 8) break;
    const key = String(d.key || "");
    const colonIdx = key.indexOf(":");
    if (colonIdx <= 0) continue;
    const type = key.slice(0, colonIdx);
    const categoryId = key.slice(colonIdx + 1);
    if (!categoryId || categoryId === "other" || categoryId.startsWith("legacy:")) continue;
    const id = type === "income" ? `cat_inc_${incIdx++}` : `cat_exp_${expIdx++}`;
    const label = `查看「${d.name || "该分类"}」账单`;
    add(id, label, {
      kind: "category",
      type,
      categoryId,
      range: snapshot.periodRange,
      label,
    });
  }

  const largestFromRecords = [...periodRecords]
    .filter((r) => r && (r._id || r.id) && (r.type === "expense" || r.type === "income"))
    .sort((a, b) => moneyCents(b.amount) - moneyCents(a.amount))
    .slice(0, 10);
  const largestFallback = (snapshot.spendingBehavior && snapshot.spendingBehavior.largestRecords) || [];
  const topRecords = largestFromRecords.length ? largestFromRecords : largestFallback;

  topRecords.slice(0, 10).forEach((r, idx) => {
    const recordId = String(r._id || r.id || "");
    if (!recordId) return;
    const label = `查看该笔大额账单`;
    add(`rec_${idx}`, label, {
      kind: "record",
      recordId,
      label,
    });
  });

  const cf = snapshot.cashflow || {};
  if (cf.incomeCount === 0) {
    const future = snapshot.future;
    const futureRange = snapshot.periodRange && snapshot.completeRange
      ? { start: snapshot.periodRange.end, end: snapshot.completeRange.end }
      : null;
    if (future && future.incomeCount > 0 && futureRange && futureRange.start < futureRange.end) {
      add("range_future_income", "查看未来日期的收入账单", {
        kind: "range",
        range: futureRange,
        type: "income",
        label: "查看未来日期的收入账单",
      });
    } else if (cf.expenseCount > 0 && snapshot.comparisonRange && snapshot.comparison &&
      snapshot.comparison.income && snapshot.comparison.income.previousCents > 0) {
      add("range_prev_income", "查看上期同期收入", {
        kind: "range",
        range: snapshot.comparisonRange,
        type: "income",
        label: "查看上期同期收入",
      });
    }
  }

  return { actionCatalog: catalog, actionMap };
}

function buildAiBriefPayload({ snapshot, records = [], ledger = {}, tone = "gentle" }) {
  const periodRange = snapshot.periodRange || {};
  const completeRange = snapshot.completeRange || {};
  const isInProgress = Boolean(periodRange.end && completeRange.end && periodRange.end < completeRange.end);
  const remainingDays = snapshot.safeDaily && typeof snapshot.safeDaily.remainingDays === "number"
    ? snapshot.safeDaily.remainingDays
    : (isInProgress && periodRange.end && completeRange.end
      ? Math.max(0, Math.round((Date.parse(completeRange.end) - Date.parse(periodRange.end)) / 86400000))
      : 0);
  const isSharedLedger = Boolean(
    (ledger && ledger.type === "shared") || snapshot.family
  );

  const periodRecords = (Array.isArray(records) ? records : []).filter((r) =>
    r &&
    (r.type === "income" || r.type === "expense") &&
    (!periodRange.start || r.date >= periodRange.start) &&
    (!periodRange.end || r.date < periodRange.end)
  );

  const hasComparison = Boolean(
    snapshot.comparisonRange && snapshot.comparison && Number(snapshot.referenceRecordCount || 0) >= 5
  );
  const referenceRecordCount = Number(snapshot.referenceRecordCount || 0);

  const memberAliasMap = buildMemberAliasMap(snapshot, periodRecords);
  const metrics = normalizeSnapshotMetrics(snapshot, memberAliasMap, hasComparison);
  const compactAll = periodRecords.map((r) => toCompactRecord(r, memberAliasMap, isSharedLedger));

  let sampledRecords = [];
  let highFrequencyItems = [];
  let monthlyBreakdown = null;

  if (snapshot.mode === "year") {
    monthlyBreakdown = buildMonthlyBreakdown(periodRecords, snapshot.anchor);
    const byAmountDesc = [...compactAll].sort((a, b) => b.amountYuan - a.amountYuan);
    const top20 = byAmountDesc.slice(0, 20);
    highFrequencyItems = aggregateHighFrequency(compactAll, 20);

    const peakMonth = [...monthlyBreakdown]
      .sort((a, b) => b.expenseYuan - a.expenseYuan)[0];
    const peakMonthTop15 = peakMonth
      ? compactAll
        .filter((r) => r.type === "expense" && r.date.startsWith(peakMonth.month))
        .sort((a, b) => b.amountYuan - a.amountYuan)
        .slice(0, 15)
      : [];

    const seen = new Set();
    for (const r of [...top20, ...peakMonthTop15]) {
      const dedupKey = r.id || `${r.date}|${r.amountYuan}|${r.category}|${r.note}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      sampledRecords.push(r);
    }
  } else {
    if (compactAll.length <= 120) {
      sampledRecords = compactAll;
      highFrequencyItems = aggregateHighFrequency(compactAll, 25);
    } else {
      const top25 = [...compactAll].sort((a, b) => b.amountYuan - a.amountYuan).slice(0, 25);
      const top3DriverNames = new Set(
        (snapshot.categoryDrivers || []).slice(0, 3).map((d) => d.name).filter(Boolean)
      );
      const driverTop40 = compactAll
        .filter((r) => top3DriverNames.has(r.category))
        .sort((a, b) => b.amountYuan - a.amountYuan)
        .slice(0, 40);
      highFrequencyItems = aggregateHighFrequency(compactAll, 25);

      const seen = new Set();
      for (const r of [...top25, ...driverTop40]) {
        const dedupKey = r.id || `${r.date}|${r.amountYuan}|${r.category}|${r.note}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        sampledRecords.push(r);
      }
    }
  }

  const { actionCatalog, actionMap } = buildActionCatalog(snapshot, periodRecords);

  const payload = {
    mode: snapshot.mode,
    anchor: snapshot.anchor,
    asOf: snapshot.asOf,
    tone,
    isInProgress,
    remainingDays,
    isSharedLedger,
    hasComparison,
    referenceRecordCount,
    periodRange,
    comparisonRange: snapshot.comparisonRange || null,
    ...metrics,
    ...(monthlyBreakdown ? { monthlyBreakdown } : {}),
    highFrequencyItems,
    sampledRecords,
    actionCatalog,
  };

  return { payload, actionMap };
}

module.exports = {
  buildAiBriefPayload,
  sanitizeNote,
};
