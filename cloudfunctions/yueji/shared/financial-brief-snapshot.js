// 财务简报周期与金额统计。日期以北京时间日期字符串为准。
const { moneyCents, summarizeRecords } = require("../analysis.helpers");

const DAY_MS = 86400000;
function dateText(date) {
  return date.toISOString().slice(0, 10);
}
function addDays(value, days) {
  return dateText(new Date(Date.parse(value + "T00:00:00Z") + days * DAY_MS));
}
function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && dateText(new Date(value)) === value;
}
function shiftMonth(start, months) {
  const date = new Date(start + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + months);
  return dateText(date);
}
function invalid(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function getBriefPeriod(mode, anchor, today) {
  if (!validDate(today)) invalid("INVALID_ANALYSIS_RANGE");
  const tomorrow = addDays(today, 1);
  if (mode === "all" && anchor === "all") {
    return { mode, anchor, asOf: today, periodRange: { start: "", end: tomorrow },
      completeRange: { start: "", end: "" }, comparisonRange: null };
  }
  const month = mode === "month";
  if ((!month && mode !== "year") || typeof anchor !== "string" ||
    !(month ? /^\d{4}-\d{2}$/ : /^\d{4}$/).test(anchor)) invalid("INVALID_ANALYSIS_RANGE");
  const start = anchor + (month ? "-01" : "-01-01");
  if (!validDate(start) || start > today || start < "0002-01-01") invalid("INVALID_ANALYSIS_RANGE");
  const months = month ? 1 : 12;
  const fullEnd = shiftMonth(start, months);
  const end = fullEnd < tomorrow ? fullEnd : tomorrow;
  const previousStart = shiftMonth(start, -months);
  let previousEnd = start;
  if (end < fullEnd) {
    if (month) {
      previousEnd = addDays(previousStart, Number(today.slice(8, 10)));
      if (previousEnd > start) previousEnd = start;
    } else {
      const previousMonth = previousStart.slice(0, 4) + today.slice(4, 7) + "-01";
      const candidate = addDays(previousMonth, Number(today.slice(8, 10)));
      const nextMonth = shiftMonth(previousMonth, 1);
      previousEnd = candidate < nextMonth ? candidate : nextMonth;
    }
  }
  return { mode, anchor, asOf: addDays(end, -1), periodRange: { start, end },
    completeRange: { start, end: fullEnd },
    comparisonRange: { start: previousStart, end: previousEnd } };
}
function contains(range, date) {
  return range && (!range.start || date >= range.start) && (!range.end || date < range.end);
}
function ratio(numerator, denominator) {
  return denominator ? numerator / denominator : null;
}
function summarize(rows, days) {
  const result = summarizeRecords(rows);
  const incomeCents = moneyCents(result.income);
  const expenseCents = moneyCents(result.expense);
  const balanceCents = incomeCents - expenseCents;
  if (![incomeCents, expenseCents, balanceCents].every(Number.isSafeInteger)) invalid("INVALID_ANALYSIS_AMOUNT");
  return {
    incomeCents, expenseCents, balanceCents,
    incomeCount: result.incomeCount, expenseCount: result.expenseCount,
    recordCount: result.incomeCount + result.expenseCount,
    saveRate: ratio(balanceCents * 100, incomeCents),
    expenseIncomeRatio: ratio(expenseCents, incomeCents),
    averageIncomeCents: ratio(incomeCents, result.incomeCount),
    averageExpenseCents: ratio(expenseCents, result.expenseCount),
    dailyIncomeCents: ratio(incomeCents, days),
    dailyExpenseCents: ratio(expenseCents, days),
  };
}
function buildCashflowSnapshot(period, records) {
  const relevant = records.filter(row => row.type === "income" || row.type === "expense");
  for (const row of relevant) {
    if (!validDate(row.date)) invalid("INVALID_ANALYSIS_RANGE");
    if (typeof row.amount !== "number" || !Number.isFinite(row.amount) || row.amount <= 0 ||
      row.amount > 99999999 || Math.abs(row.amount * 100 - moneyCents(row.amount)) > 0.00001) {
      invalid("INVALID_ANALYSIS_AMOUNT");
    }
  }
  const current = relevant.filter(row => contains(period.periodRange, row.date));
  const complete = relevant.filter(row => contains(period.completeRange, row.date));
  const future = complete.filter(row => row.date >= period.periodRange.end);
  const previous = relevant.filter(row => contains(period.comparisonRange, row.date));
  const first = period.periodRange.start || current.reduce((min, row) => !min || row.date < min ? row.date : min, "");
  const days = first ? (Date.parse(period.periodRange.end) - Date.parse(first)) / DAY_MS : 0;
  const cashflow = summarize(current, days);
  const reference = summarize(previous);
  const comparison = period.comparisonRange ? Object.fromEntries(["income", "expense", "balance"].map(key => {
    const currentCents = cashflow[key + "Cents"];
    const previousCents = reference[key + "Cents"];
    const deltaCents = currentCents - previousCents;
    return [key, { evidenceId: key + ".change", currentCents, previousCents, deltaCents,
      rate: ratio(deltaCents * 100, Math.abs(previousCents)) }];
  })) : null;
  return { ...period, periodRange: { ...period.periodRange, start: first }, days,
    cashflow, complete: summarize(complete), future: summarize(future), referenceRecordCount: period.comparisonRange ? reference.recordCount : null, comparison };
}
module.exports = { getBriefPeriod, buildCashflowSnapshot };
