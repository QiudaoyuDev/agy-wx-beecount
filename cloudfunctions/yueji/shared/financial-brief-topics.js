const money = cents => "¥" + (Math.abs(cents) / 100).toFixed(2);
const budgetRisk = budget => budget && ["fast", "exhausted", "exceeded"].includes(budget.status);
const stableCategory = key => typeof key === "string" && /^(income|expense):[^:]+/.test(key) &&
  !key.split(":").slice(1).join(":").startsWith("legacy:");

function formatSigned(cents) {
  return (cents < 0 ? "减少 " : cents > 0 ? "增加 " : "") + money(cents);
}

function buildQuestions(topic, snapshot) {
  const { evidence, reasonCode } = topic;
  const questions = [];
  if (Number.isSafeInteger(evidence.frequencyCents)) {
    questions.push({ id: "why", label: "频次与笔均各影响多少？",
      answer: "跟上一比较期间相比，笔数变化对应" + formatSigned(evidence.frequencyCents) +
        "，笔均金额变化对应" + formatSigned(evidence.averageEffectCents) + "。两项合计为该分类的支出或收入差额。" });
  }
  if (Number.isSafeInteger(evidence.overallWithoutRecordDeltaCents)) {
    questions.push({ id: "without", label: "去掉这笔后怎样？",
      answer: "在假设剔除这笔的情况下，本期总支出比上一比较期间" +
        formatSigned(evidence.overallWithoutRecordDeltaCents) + "。原账单与实际统计口径保持原状。" });
  }
  if (reasonCode === "frequency" && topic.key.startsWith("category:expense:") &&
    snapshot.mode === "month" && snapshot.periodRange.end < snapshot.completeRange.end &&
    evidence.frequencyCents > 0 && evidence.currentCount >= 5) {
    const estimate = Math.round(evidence.currentCents * 2 / evidence.currentCount);
    questions.push({ id: "frequency-scenario", label: "如果接下来少花两笔？",
      answer: "假设减少的两笔都等于本期笔均金额，估算可少支出 " + money(estimate) +
        "。这是情景估算，金额取决于实际发生的账单。" });
  }
  if (evidence.budget && Number.isSafeInteger(evidence.budget.remainingCents)) {
    const amount = evidence.budget.remainingCents;
    questions.push({ id: "budget-gap", label: "离预算目标还差多少？",
      answer: amount < 0 ? "截至统计日，已记录支出超过预算 " + money(amount) + "。" :
        "截至统计日，预算尚余 " + money(amount) + "。" });
  }
  return questions;
}

function budgetAction(snapshot) {
  if (snapshot.budget.source === "current_settings") {
    return { kind: "budget", label: "查看本期预算" };
  }
  return null;
}

function categoryAction(snapshot, key, range = snapshot.periodRange, label = "查看相关账单") {
  return { kind: "category", type: key.split(":")[0], categoryId: key.slice(key.indexOf(":") + 1), range, label };
}

function comparisonTopic(snapshot, driver) {
  const { currentCents, previousCents, currentCount, previousCount, deltaCents, key, name } = driver;
  const hasBothPeriods = currentCount > 0 && previousCount > 0;
  const frequencyCents = hasBothPeriods ? Math.round((currentCount - previousCount) * previousCents / previousCount) : null;
  const averageEffectCents = hasBothPeriods ? deltaCents - frequencyCents : null;
  const type = key.split(":")[0];
  const comparableDays = (Date.parse(snapshot.periodRange.end) - Date.parse(snapshot.periodRange.start)) ===
    (Date.parse(snapshot.comparisonRange.end) - Date.parse(snapshot.comparisonRange.start));
  const baseline = snapshot.comparison[type].deltaCents;
  const record = (snapshot.spendingBehavior.largestRecords || []).find(item => item.id && item.categoryKey === key &&
    deltaCents > 0 && Math.abs(deltaCents - item.amountCents) <= deltaCents / 2 &&
    baseline > 0 && Math.abs(baseline - item.amountCents) <= baseline / 2);
  let reasonCode = "change";
  if (record) {
    reasonCode = "one_off";
  } else if (comparableDays && hasBothPeriods && Math.sign(frequencyCents) === Math.sign(deltaCents) &&
    Math.abs(frequencyCents) >= Math.abs(averageEffectCents) * 2) {
    reasonCode = "frequency";
  } else if (comparableDays && hasBothPeriods && Math.sign(averageEffectCents) === Math.sign(deltaCents) &&
    Math.abs(averageEffectCents) >= Math.abs(frequencyCents) * 2) {
    reasonCode = "average";
  }
  const direction = deltaCents > 0 ? "增加" : "减少";
  const details = {
    change: "下方可核对两期金额和笔数。",
    one_off: "一笔 " + money(record ? record.amountCents : 0) + " 的账单是主要变化来源。",
    frequency: "主要由笔数变化推动。",
    average: "主要由笔均金额变化推动。",
  };
  const action = currentCount > 0
    ? categoryAction(snapshot, key, snapshot.periodRange, "查看本期分类账单")
    : categoryAction(snapshot, key, snapshot.comparisonRange, "查看上一比较期间的分类账单");
  const actions = record ? [{ kind: "record", recordId: record.id, label: "查看影响最大的账单" }, action] : [action];
  return {
    key: "category:" + key, reasonCode, direction: deltaCents > 0 ? "up" : "down",
    title: name + direction, explanation: "比上一比较期间" + direction + " " + money(deltaCents) + "。" + details[reasonCode],
    evidence: { currentCents, previousCents, currentCount, previousCount, deltaCents,
      frequencyCents: comparableDays ? frequencyCents : null,
      averageEffectCents: comparableDays ? averageEffectCents : null,
      withoutRecordDeltaCents: record ? deltaCents - record.amountCents : null,
      overallWithoutRecordDeltaCents: record ? baseline - record.amountCents : null,
    },
    actions,
  };
}

function nextMonthStart(ym) {
  const [y, m] = String(ym || "").split("-").map(Number);
  if (!y || !m) return "";
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-01`;
}

function buildBriefTopics(snapshot) {
  const topics = [];
  const { cashflow = {}, comparison, comparisonRange, budget = {}, recurring = [] } = snapshot;
  const active = budget.source === "current_settings";
  const risk = budgetRisk(budget) && (budget.status !== "fast" ||
    (snapshot.days >= 7 && cashflow.expenseCount >= 5 && snapshot.spendingBehavior.topRecordShare < 0.3));
  const hasCurrentEnough = Number(cashflow.recordCount || 0) >= 5;
  const hasComparison = Boolean(
    comparisonRange && comparison && hasCurrentEnough && Number(snapshot.referenceRecordCount || 0) >= 5
  );
  const driver = hasComparison && (snapshot.categoryDrivers || []).find(item =>
    stableCategory(item.key) && item.significant && Number.isInteger(item.currentCount) && Number.isInteger(item.previousCount) &&
    (cashflow.incomeCount > 0 || !item.key.startsWith("income:")) &&
    (item.currentCount > 0 || item.previousCount > 0) &&
    Math.sign(comparison[item.key.split(":")[0]].deltaCents) === Math.sign(item.deltaCents));
  if (driver) {
    const topic = comparisonTopic(snapshot, driver);
    const categoryBudget = driver.key.startsWith("expense:") &&
      (budget.categories || []).find(item => item.categoryId === topic.actions.find(action => action.kind === "category").categoryId);
    if (topic.direction === "up" && (budgetRisk(categoryBudget) ||
      (driver.key.startsWith("expense:") && risk && driver.deltaCents >= Math.max(1, budget.overCents || 0)))) {
      const matched = budgetRisk(categoryBudget) ? categoryBudget : budget;
      topic.evidence.budget = { remainingCents: matched.remainingCents,
        amountCents: matched.amountCents, status: matched.status, category: matched === categoryBudget };
      if (active) topic.actions.push(budgetAction(snapshot));
    }
    topics.push(topic);
  }
  if (risk && !topics.some(topic => topic.evidence.budget)) {
    const title = budget.status === "exceeded" ? "账本预算已超出" :
      budget.status === "exhausted" ? "账本预算已用完" : "账本预算使用偏快";
    topics.push({ key: "budget", reasonCode: "budget", title,
      explanation: "已记录支出 " + money(budget.usedCents) + "，预算 " + money(budget.amountCents) + "。",
      evidence: { budget: { remainingCents: budget.remainingCents, amountCents: budget.amountCents, status: budget.status } },
      actions: active ? [budgetAction(snapshot)] : [] });
  }
  const categoryRisk = (budget.categories || []).find(item => item.categoryId &&
    ["exhausted", "exceeded"].includes(item.status)) || null;
  if (categoryRisk && !topics.some(topic => topic.evidence.budget)) {
    const driverInfo = (snapshot.categoryDrivers || []).find(item => item.key === "expense:" + categoryRisk.categoryId);
    topics.push({ key: "category:expense:" + categoryRisk.categoryId, reasonCode: "budget",
      title: (categoryRisk.name || driverInfo?.name || "一个支出分类") +
        (categoryRisk.status === "exceeded" ? "已超出分类预算" : "分类预算已用完"),
      explanation: "核对这个分类已发生的支出和对应的预算。",
      evidence: { budget: { remainingCents: categoryRisk.remainingCents,
        amountCents: categoryRisk.amountCents, status: categoryRisk.status, category: true } },
      actions: [...(active ? [budgetAction(snapshot)] : []),
        categoryAction(snapshot, "expense:" + categoryRisk.categoryId, snapshot.periodRange, "查看本期分类账单")],
    });
  }
  const pattern = snapshot.mode === "month" && recurring.find(item =>
    stableCategory(item.key) && item.records && item.records.length === 3 &&
    !topics.some(topic => topic.key === "category:" + item.key));
  if (pattern) {
    topics.push({ key: "recurring:" + pattern.key, reasonCode: "recurring", title: pattern.name + "可能存在周期支出",
      explanation: "近三期在相近日期各有一笔金额相近的账单，建议核对是否为同一笔费用。",
      evidence: { records: pattern.records },
      actions: pattern.records.map((row, i) => ({ kind: "record", recordId: row.id, label: "核对 " + pattern.months[i] + " 账单" })) });
  }
  if (!topics.length && cashflow.incomeCount === 0) {
    const future = snapshot.future;
    const futureRange = { start: snapshot.periodRange.end, end: snapshot.completeRange.end };
    if (future && future.incomeCount > 0 && futureRange.start < futureRange.end) {
      topics.push({ key: "coverage", reasonCode: "future_income", title: "本期有未来日期的收入",
        explanation: "有 " + future.incomeCount + " 笔收入账单的日期晚于 " + snapshot.asOf + "，未计入截至该日的收支。",
        evidence: {}, actions: [{ kind: "range", range: futureRange, type: "income", label: "查看未来日期的收入账单" }] });
    } else if (hasComparison && cashflow.expenseCount > 0 && comparisonRange && comparison && comparison.income.previousCents > 0) {
      topics.push({ key: "coverage", reasonCode: "missing_income", title: "上期同期有收入记录，本期截至统计日为零",
        explanation: "上期同期已记录收入 " + money(comparison.income.previousCents) + "。可以核对本期明细是否符合实际到账情况。",
        evidence: {}, actions: [
          { kind: "range", range: snapshot.periodRange, type: "income", label: "核对本期收入" },
          { kind: "range", range: comparisonRange, type: "income", label: "查看上期同期收入" },
        ] });
    }
  }
  if (hasCurrentEnough && !hasComparison && topics.length < 3) {
    const periodWord = snapshot.mode === "year" ? "本年" : "本期";
    const topExp = (snapshot.categoryDrivers || [])
      .filter(item => item.key && item.key.startsWith("expense:") && item.currentCount > 0 && stableCategory(item.key))
      .sort((a, b) => b.currentCents - a.currentCents)[0];
    if (topExp && !topics.some(t => t.key === "self-category:" + topExp.key || t.key === "category:" + topExp.key)) {
      const sharePct = cashflow.expenseCents > 0 ? Math.round((topExp.currentCents / cashflow.expenseCents) * 100) : 0;
      topics.push({
        key: "self-category:" + topExp.key,
        reasonCode: "self_structure",
        title: topExp.name + "是" + periodWord + "最大支出",
        explanation: "累计支出 " + money(topExp.currentCents) + "（" + topExp.currentCount + " 笔，占总支出 " + sharePct + "%）。",
        evidence: {},
        evidenceRows: [
          { label: "分类支出", value: money(topExp.currentCents) },
          { label: "消费笔数", value: topExp.currentCount + " 笔" },
          { label: "占总支出", value: sharePct + "%" },
        ],
        actions: [categoryAction(snapshot, topExp.key, snapshot.periodRange, "查看分类账单")],
      });
    }

    if (topics.length < 3) {
      const yearMonths = snapshot.mode === "year" && snapshot.trends && Array.isArray(snapshot.trends.months)
        ? snapshot.trends.months.filter(item => item.month && item.month.startsWith(snapshot.anchor) && item.expenseCount > 0)
        : [];
      if (yearMonths.length >= 2) {
        const peakMonth = [...yearMonths].sort((a, b) => b.expenseCents - a.expenseCents)[0];
        const avgMonthCents = Math.round(yearMonths.reduce((sum, item) => sum + item.expenseCents, 0) / yearMonths.length);
        const start = peakMonth.month + "-01";
        const rawEnd = nextMonthStart(peakMonth.month);
        const end = snapshot.periodRange && snapshot.periodRange.end && rawEnd > snapshot.periodRange.end
          ? snapshot.periodRange.end : rawEnd;
        topics.push({
          key: "self-peak:" + peakMonth.month,
          reasonCode: "self_peak",
          title: peakMonth.month + " 是本年支出峰值月",
          explanation: "当月支出 " + money(peakMonth.expenseCents) + "，高于有支出月份均值 " + money(avgMonthCents) + "。",
          evidence: {},
          evidenceRows: [
            { label: "峰值月支出", value: money(peakMonth.expenseCents) },
            { label: "月均支出", value: money(avgMonthCents) },
            { label: "峰值月笔数", value: peakMonth.expenseCount + " 笔" },
          ],
          actions: start && end ? [{ kind: "range", range: { start, end }, type: "expense", label: "查看峰值月支出" }] : [],
        });
      } else if (
        snapshot.spendingBehavior &&
        snapshot.spendingBehavior.largestRecords &&
        snapshot.spendingBehavior.largestRecords[0] &&
        snapshot.spendingBehavior.topRecordShare >= 0.25
      ) {
        const largest = snapshot.spendingBehavior.largestRecords[0];
        const sharePct = Math.round(snapshot.spendingBehavior.topRecordShare * 100);
        const withoutCents = Math.max(0, cashflow.expenseCents - largest.amountCents);
        topics.push({
          key: "self-large:" + (largest.id || largest.date),
          reasonCode: "self_large",
          title: "单笔大额支出占比较高",
          explanation: "最大一笔支出 " + money(largest.amountCents) + "，占总支出 " + sharePct + "%；剔除后其余支出共 " + money(withoutCents) + "。",
          evidence: {},
          evidenceRows: [
            { label: "最大单笔", value: money(largest.amountCents) },
            { label: "占总支出", value: sharePct + "%" },
            { label: "剔除后支出", value: money(withoutCents) },
          ],
          actions: largest.id ? [{ kind: "record", recordId: largest.id, label: "查看该笔大额账单" }] : [],
        });
      }
    }

    if (topics.length < 3) {
      if (cashflow.incomeCount > 0) {
        const saveRatePct = cashflow.saveRate != null ? Math.round(cashflow.saveRate) : 0;
        const surplusMonths = snapshot.trends && typeof snapshot.trends.surplusMonths === "number"
          ? snapshot.trends.surplusMonths : null;
        topics.push({
          key: "self-balance",
          reasonCode: "self_balance",
          title: cashflow.balanceCents >= 0 ? periodWord + "实现净结余" : periodWord + "支出大于收入",
          explanation: "累计收入 " + money(cashflow.incomeCents) + "，支出 " + money(cashflow.expenseCents) +
            "，净结余 " + (cashflow.balanceCents < 0 ? "-" : "") + money(cashflow.balanceCents) + "（储蓄率 " + saveRatePct + "%）。",
          evidence: {},
          evidenceRows: [
            { label: "累计收入", value: money(cashflow.incomeCents) },
            { label: "累计支出", value: money(cashflow.expenseCents) },
            { label: "净结余", value: (cashflow.balanceCents < 0 ? "-" : "") + money(cashflow.balanceCents) },
            ...(surplusMonths !== null
              ? [{ label: "盈余月数", value: surplusMonths + " 个月" }]
              : [{ label: "储蓄率", value: saveRatePct + "%" }]),
          ],
          actions: [{ kind: "range", range: snapshot.periodRange, type: "expense", label: "查看本期支出明细" }],
        });
      } else if (cashflow.expenseCount > 0 && !topics.some(t => t.key === "coverage")) {
        topics.push({
          key: "self-expense-summary",
          reasonCode: "self_balance",
          title: periodWord + "累计支出概览",
          explanation: "共记录 " + cashflow.expenseCount + " 笔支出合计 " + money(cashflow.expenseCents) + "。补充收入记录后可查看完整储蓄率与结余表现。",
          evidence: {},
          evidenceRows: [
            { label: "累计支出", value: money(cashflow.expenseCents) },
            { label: "支出笔数", value: cashflow.expenseCount + " 笔" },
          ],
          actions: [{ kind: "range", range: snapshot.periodRange, type: "expense", label: "查看本期支出明细" }],
        });
      }
    }
  }
  return {
    topics: topics.slice(0, 3).map(topic => ({ ...topic, questions: buildQuestions(topic, snapshot) })),
    status: topics.length ? "ready" : hasCurrentEnough ? "quiet" : "insufficient",
  };
}

const AI_PRIORITIES = {
  investigate_change: "优先核对推动本期变化的账单，再决定是否调整支出。",
  confirm_large_record: "先核对影响最大的账单，判断变化是否主要由一次性支出造成。",
  check_budget: "优先核对预算余量，结合已发生的支出决定本期安排。",
  verify_pattern: "先确认这几笔是否属于同一费用，再判断是否会继续发生。",
  confirm_coverage: "先核对账单是否齐全，以免把漏记误判为收支变化。",
};

function buildTopicModelInput(report, scenarios, tone) {
  const relevant = report.topics.some(topic => scenarios.includes(topic.reasonCode));
  if (!relevant || report.topics.length < 2) return null;
  return { tone, topics: report.topics.map((topic, index) => {
    const evidence = topic.evidence;
    const reasons = [];
    if (topic.actions.some(action => action.kind === "category")) reasons.push("investigate_change");
    if (topic.reasonCode === "one_off") reasons.push("confirm_large_record");
    if (evidence.budget && topic.actions.some(action => action.kind === "budget")) reasons.push("check_budget");
    if (topic.reasonCode === "recurring") reasons.push("verify_pattern");
    if (topic.reasonCode === "missing_income") reasons.push("confirm_coverage");
    return { slot: index + 1, signal: topic.reasonCode, eligible: scenarios.includes(topic.reasonCode), direction: topic.direction || "none",
      deltaCents: evidence.deltaCents ?? null,
      frequencyEffectCents: evidence.frequencyCents ?? null,
      averageEffectCents: evidence.averageEffectCents ?? null,
      adjustedDeltaCents: evidence.withoutRecordDeltaCents ?? null,
      budgetRemainingCents: evidence.budget?.remainingCents ?? null,
      budgetStatus: evidence.budget?.status ?? null,
      priorities: reasons,
      actions: topic.actions.map((action, actionIndex) => ({ slot: actionIndex + 1, kind: action.kind })),
    };
  }) };
}

function resolveTopicModelChoice(report, choice, input) {
  if (!choice || !input || !Array.isArray(choice.order) ||
    Object.keys(choice).some(key => !["order", "priority", "action"].includes(key))) return null;
  const { order, priority, action } = choice;
  if (order.length !== report.topics.length || new Set(order).size !== order.length ||
    order.some(slot => !Number.isInteger(slot) || slot < 1 || slot > report.topics.length)) return null;
  const first = input.topics[order[0] - 1];
  if (!first.eligible || !first.priorities.includes(priority)) return null;
  const option = first.actions.find(item => item.slot === action);
  const matchingKinds = {
    investigate_change: "category", confirm_large_record: "record", check_budget: "budget",
    verify_pattern: "record", confirm_coverage: "range",
  };
  if (!option || option.kind !== matchingKinds[priority]) return null;
  return { order, priority, action };
}

function applyTopicModelChoice(report, choice, input) {
  const selection = resolveTopicModelChoice(report, choice, input);
  if (!selection) return { ...report, source: "rules" };
  const topics = selection.order.map(slot => report.topics[slot - 1]);
  const first = topics[0];
  const actionIndex = selection.action - 1;
  topics[0] = { ...first, priorityReason: AI_PRIORITIES[selection.priority],
    actions: [first.actions[actionIndex], ...first.actions.filter((_, index) => index !== actionIndex)] };
  return { ...report, topics, source: "ai" };
}

module.exports = { buildBriefTopics, buildTopicModelInput, resolveTopicModelChoice, applyTopicModelChoice };
