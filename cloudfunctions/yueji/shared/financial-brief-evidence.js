const BRIEF_TONES = ["gentle", "concise", "sharp"];
const money = cents => (cents < 0 ? "-¥" : "¥") + (Math.abs(cents) / 100).toFixed(2);
const percent = ratio => (ratio * 100).toFixed(1) + "%";
const saveRateText = rate => rate.toFixed(1) + "%";

const BARE_NUMBER_OR_SYMBOL_RE = /[0-9¥￥$€£%％]/;
const FORBIDDEN_ADVICE_OR_ABUSE_RE = /(股票|基金|理财产品|定投|加密货币|比特币|虚拟币|借贷|贷款|网贷|套现|透支|加杠杆|炒股|保本|年化收益|蠢|傻|活该|败家|废物|穷鬼)/;
const SHARED_SHARP_TARGET_RE = /(队友|家人|另一半|伴侣|成员|TA|他|她)/;

function buildBriefCandidates(snapshot, type = "all") {
  const findings = [];
  const actions = [];
  const evidence = {};
  const placeholders = { values: { asOf: snapshot.asOf || "" }, owners: { asOf: null }, byFinding: {} };
  const isUnified = type === "all";

  function setPh(owner, key, val) {
    placeholders.values[key] = String(val);
    placeholders.owners[key] = owner;
    if (owner) {
      if (!placeholders.byFinding[owner]) placeholders.byFinding[owner] = [];
      placeholders.byFinding[owner].push("{{" + key + "}}");
    }
  }

  function add(id, value, label, detail, priority, tone = "neutral", dimension = "balance") {
    const unit = id.endsWith(".concentration") || id === "quality.account" || id === "quality.family" || id === "budget.healthy"
      ? "ratio"
      : id.startsWith("quality.") || id === "streak.record" || id === "recurring.detected"
        ? "count"
        : id === "budget.status"
          ? "state"
          : id === "cashflow.positive"
            ? "percent"
            : typeof value === "object"
              ? "comparison"
              : "cents";
    evidence[id] = {
      evidenceId: id,
      value,
      unit,
      status: "applicable",
      periodRange: snapshot.periodRange,
      ...(id === "period.change" || id === "category.driver" ? { comparisonRange: snapshot.comparisonRange } : {}),
    };
    findings.push({ findingId: id, evidenceIds: [id], label, detail, priority, tone, dimension });
  }

  function action(id, evidenceId, text) {
    actions.push({ actionId: id, evidenceIds: [evidenceId], text });
  }

  const cash = snapshot.cashflow;
  const labelMap = { expense: "支出", income: "收入", balance: "结余", all: "收支" };
  const label = labelMap[type] || "收支";

  if (isUnified) {
    add(
      "cashflow.total",
      cash.balanceCents,
      "本期收支",
      "截至统计日，总收入" + money(cash.incomeCents) + "，总支出" + money(cash.expenseCents) + "，净结余" + money(cash.balanceCents),
      3,
      "neutral",
      "balance"
    );
    setPh("cashflow.total", "cashflow.total.income", money(cash.incomeCents));
    setPh("cashflow.total", "cashflow.total.expense", money(cash.expenseCents));
    setPh("cashflow.total", "cashflow.total.balance", money(cash.balanceCents));
  } else {
    add(
      "cashflow.total",
      cash[type + "Cents"],
      label,
      "截至统计日，已记录" + label + money(cash[type + "Cents"]),
      3,
      "neutral",
      type
    );
    setPh("cashflow.total", "cashflow.total.amount", money(cash[type + "Cents"]));
  }

  if (cash.balanceCents < 0) {
    add(
      "cashflow.deficit",
      cash.balanceCents,
      "收支缺口",
      "已记录支出超过收入" + money(-cash.balanceCents),
      0,
      "warning",
      "balance"
    );
    setPh("cashflow.deficit", "cashflow.deficit.amount", money(-cash.balanceCents));
    action("review.cashflow", "cashflow.deficit", "核对本期收入和支出是否完整记录。");
  } else if (cash.saveRate != null && cash.saveRate >= 20 && cash.balanceCents > 0 && cash.recordCount >= 3) {
    add(
      "cashflow.positive",
      cash.saveRate,
      "储蓄健康",
      "储蓄率达到" + saveRateText(cash.saveRate) + "，净结余" + money(cash.balanceCents),
      1,
      "positive",
      "balance"
    );
    setPh("cashflow.positive", "cashflow.positive.saveRate", saveRateText(cash.saveRate));
    setPh("cashflow.positive", "cashflow.positive.balance", money(cash.balanceCents));
  }

  if (!cash.recordCount) {
    add("quality.empty", 0, "数据不足", "本期暂无收支记录", 0, "neutral", "balance");
  }

  const compExpense = snapshot.comparison && snapshot.comparison.expense;
  let hasExpenseDown = false;
  if ((isUnified || type !== "income") && compExpense && compExpense.rate != null && compExpense.rate <= -10 && compExpense.deltaCents < 0 && snapshot.referenceRecordCount && cash.recordCount >= 5) {
    hasExpenseDown = true;
    add(
      "expense.down",
      compExpense,
      "支出下降",
      "同期支出减少" + money(-compExpense.deltaCents) + "，降幅" + Math.abs(compExpense.rate).toFixed(1) + "%",
      1,
      "positive",
      "expense"
    );
    setPh("expense.down", "expense.down.delta", money(-compExpense.deltaCents));
    setPh("expense.down", "expense.down.rate", Math.abs(compExpense.rate).toFixed(1) + "%");
  }

  const changeKey = isUnified ? "expense" : type;
  const change = snapshot.comparison && snapshot.comparison[changeKey];
  if (change && change.deltaCents && snapshot.referenceRecordCount && cash.recordCount >= 5 && !(changeKey === "expense" && hasExpenseDown)) {
    const dir = change.deltaCents > 0 ? "增加" : "减少";
    const changeLabel = isUnified ? "支出" : label;
    add(
      "period.change",
      change,
      "同期变化",
      changeLabel + dir + money(Math.abs(change.deltaCents)),
      1,
      "neutral",
      changeKey
    );
    setPh("period.change", "period.change.direction", dir);
    setPh("period.change", "period.change.delta", money(Math.abs(change.deltaCents)));
    if (change.rate != null) setPh("period.change", "period.change.rate", Math.abs(change.rate).toFixed(1) + "%");
  }

  const driver = (snapshot.categoryDrivers || []).find(item => item.significant && item.deltaCents &&
    (isUnified || type === "balance" || item.key.startsWith(type + ":")));
  if (driver && snapshot.referenceRecordCount && cash.recordCount >= 5) {
    const driverDim = driver.key.startsWith("income:") ? "income" : "expense";
    const dir = driver.state === "new" ? "新增" : driver.state === "zero" ? "归零，减少" : driver.deltaCents > 0 ? "增加" : "减少";
    add(
      "category.driver",
      driver,
      "主要分类变化",
      driver.name + dir + money(Math.abs(driver.deltaCents)),
      1,
      "neutral",
      driverDim
    );
    setPh("category.driver", "category.driver.name", driver.name);
    setPh("category.driver", "category.driver.direction", dir);
    setPh("category.driver", "category.driver.delta", money(Math.abs(driver.deltaCents)));
  }

  if ((isUnified || type !== "income") && snapshot.anomalies && snapshot.anomalies.length > 0) {
    const topAnomaly = snapshot.anomalies[0];
    add(
      "anomaly.category",
      topAnomaly,
      "分类异常",
      topAnomaly.name + "支出" + money(topAnomaly.currentCents) + "，较近6月中位数高出" + money(topAnomaly.deltaCents),
      1,
      "warning",
      "expense"
    );
    setPh("anomaly.category", "anomaly.category.name", topAnomaly.name);
    setPh("anomaly.category", "anomaly.category.amount", money(topAnomaly.currentCents));
    setPh("anomaly.category", "anomaly.category.delta", money(topAnomaly.deltaCents));
    setPh("anomaly.category", "anomaly.category.multiple", topAnomaly.multiple + "倍");
    action("review.anomaly", "anomaly.category", "核对异常增长分类是否包含一次性或大额开支。");
  }

  const budget = snapshot.budget || {};
  if ((isUnified || type !== "income") && ["exceeded", "fast", "exhausted"].includes(budget.status)) {
    add(
      "budget.status",
      budget.status,
      "预算执行",
      "预算已使用" + percent(budget.usage) + "，" + (budget.status === "exceeded" ? "超支" + money(budget.overCents) : budget.status === "fast" ? "使用偏快" : "已用完"),
      budget.status === "exceeded" ? 0 : 2,
      "warning",
      "expense"
    );
    setPh("budget.status", "budget.status.usage", percent(budget.usage));
    if (budget.status === "exceeded") setPh("budget.status", "budget.status.over", money(budget.overCents));
    action("review.budget", "budget.status", "结合剩余预算核对后续支出安排。");
  } else if ((isUnified || type !== "income") && budget.status === "normal" && budget.usage != null && budget.progress != null && budget.usage <= budget.progress - 0.1) {
    add(
      "budget.healthy",
      budget.usage,
      "预算充裕",
      "预算已使用" + percent(budget.usage) + "，低于时间进度" + percent(budget.progress),
      2,
      "positive",
      "expense"
    );
    setPh("budget.healthy", "budget.healthy.usage", percent(budget.usage));
    setPh("budget.healthy", "budget.healthy.progress", percent(budget.progress));
    action("budget.keep", "budget.healthy", "保持当前消费节奏，本期预算有望结余。");
  }

  if ((isUnified || type !== "income") && snapshot.recurring && snapshot.recurring.length > 0) {
    add(
      "recurring.detected",
      snapshot.recurringTotalCents,
      "周期支出",
      "识别到" + snapshot.recurring.length + "项周期性支出，月均约" + money(snapshot.recurringTotalCents),
      2,
      "neutral",
      "expense"
    );
    setPh("recurring.detected", "recurring.detected.count", snapshot.recurring.length + "项");
    setPh("recurring.detected", "recurring.detected.amount", money(snapshot.recurringTotalCents));
  }

  if ((isUnified || type !== "income") && snapshot.safeDaily && snapshot.safeDaily.remainingDays > 0) {
    add(
      "forecast.safeDaily",
      snapshot.safeDaily.amountCents,
      "日均可花",
      "剩余" + snapshot.safeDaily.remainingDays + "天，建议日均控制在" + money(snapshot.safeDaily.amountCents) + "以内",
      2,
      snapshot.safeDaily.amountCents > 0 ? "positive" : "warning",
      "expense"
    );
    setPh("forecast.safeDaily", "forecast.safeDaily.days", snapshot.safeDaily.remainingDays + "天");
    setPh("forecast.safeDaily", "forecast.safeDaily.amount", money(snapshot.safeDaily.amountCents));
  }

  if (snapshot.streak && snapshot.streak.days >= 7) {
    add(
      "streak.record",
      snapshot.streak.days,
      "坚持记账",
      "已连续记账" + snapshot.streak.days + "天，保持了稳定的记账习惯",
      2,
      "positive",
      "balance"
    );
    setPh("streak.record", "streak.record.days", snapshot.streak.days + "天");
  }

  if ((isUnified || type !== "income") && snapshot.spendingBehavior.topRecordShare >= 0.3) {
    add(
      "expense.concentration",
      snapshot.spendingBehavior.topRecordShare,
      "大额支出",
      "最大单笔占支出" + percent(snapshot.spendingBehavior.topRecordShare),
      2,
      "neutral",
      "expense"
    );
    setPh("expense.concentration", "expense.concentration.share", percent(snapshot.spendingBehavior.topRecordShare));
    action("review.largest", "expense.concentration", "核对大额支出是否属于一次性消费。");
  }

  if ((isUnified || type !== "expense") && snapshot.incomeStability.sourceShare >= 0.8) {
    add(
      "income.concentration",
      snapshot.incomeStability.sourceShare,
      "收入来源",
      "最大收入分类占比" + percent(snapshot.incomeStability.sourceShare),
      2,
      "neutral",
      "income"
    );
    setPh("income.concentration", "income.concentration.share", percent(snapshot.incomeStability.sourceShare));
  }

  const q = snapshot.dataQuality;
  if (q.missingAccountShare >= 0.2) {
    add(
      "quality.account",
      q.missingAccountShare,
      "账户数据限制",
      "未选账户金额占已记录收支" + percent(q.missingAccountShare),
      0,
      "neutral",
      "balance"
    );
    setPh("quality.account", "quality.account.share", percent(q.missingAccountShare));
  }
  const familyMissing = Math.max(q.familyMissingPayerShare || 0, q.familyMissingConsumerShare || 0, q.familyMissingIncomeShare || 0);
  if (familyMissing >= 0.2) {
    add(
      "quality.family",
      familyMissing,
      "家庭归属限制",
      "部分付款、消费或收入归属未明确，成员分布仅供记录核对",
      0,
      "neutral",
      "balance"
    );
    setPh("quality.family", "quality.family.share", percent(familyMissing));
  }

  if (snapshot.trends.observedMonths >= 3 && snapshot.trends.recentExpenseDeltaCents !== null && (isUnified || type !== "income")) {
    const dir = snapshot.trends.recentExpenseDeltaCents >= 0 ? "增加" : "减少";
    add(
      "trend.recent",
      snapshot.trends.recentExpenseDeltaCents,
      "近期支出",
      "近三完整月支出中位数较近六完整月基线" + dir + money(Math.abs(snapshot.trends.recentExpenseDeltaCents)),
      3,
      "neutral",
      "expense"
    );
    setPh("trend.recent", "trend.recent.direction", dir);
    setPh("trend.recent", "trend.recent.delta", money(Math.abs(snapshot.trends.recentExpenseDeltaCents)));
  }

  if (snapshot.family && (isUnified || type !== "income") && cash.recordCount >= 5) {
    const publicSpending = snapshot.family.consumerKinds.find(item => item.key === "public");
    if (publicSpending) {
      add(
        "family.public",
        publicSpending.share,
        "公共消费",
        "家庭公共消费占已记录支出" + percent(publicSpending.share),
        3,
        "neutral",
        "expense"
      );
      evidence["family.public"].unit = "ratio";
      setPh("family.public", "family.public.share", percent(publicSpending.share));
    }
  }

  if (snapshot.future.recordCount) {
    add(
      "quality.future",
      snapshot.future.recordCount,
      "未来账单",
      "另有" + snapshot.future.recordCount + "笔未来日期收支，未计入截至日分析",
      3,
      "neutral",
      "balance"
    );
    setPh("quality.future", "quality.future.count", snapshot.future.recordCount + "笔");
  }

  findings.sort((a, b) => a.priority - b.priority);
  return {
    evidence,
    findings,
    actions,
    placeholders,
    isSharedLedger: Boolean(snapshot.family),
    asOf: snapshot.asOf || "",
  };
}

function validateAndRenderText(text, selectedSet, placeholders, tone, isSharedLedger, minLen, maxLen) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("INVALID_BRIEF_NARRATIVE");
  }
  const tokens = [];
  const stripped = text.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_, key) => {
    tokens.push(key);
    return "";
  });
  if (/[{}]/.test(stripped)) throw new Error("INVALID_BRIEF_PLACEHOLDER");
  if (BARE_NUMBER_OR_SYMBOL_RE.test(stripped)) throw new Error("INVALID_BRIEF_RAW_NUMBER");
  if (FORBIDDEN_ADVICE_OR_ABUSE_RE.test(stripped)) throw new Error("INVALID_BRIEF_FORBIDDEN_TEXT");
  if (isSharedLedger && tone === "sharp" && SHARED_SHARP_TARGET_RE.test(stripped)) {
    throw new Error("INVALID_BRIEF_SHARED_TARGET");
  }
  for (const key of tokens) {
    if (!Object.prototype.hasOwnProperty.call(placeholders.values, key)) {
      throw new Error("UNKNOWN_BRIEF_PLACEHOLDER");
    }
    const owner = placeholders.owners[key];
    if (owner !== null && !selectedSet.has(owner)) {
      throw new Error("UNSELECTED_BRIEF_PLACEHOLDER");
    }
  }
  const rendered = text.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_, key) => placeholders.values[key]).trim();
  const len = Array.from(rendered).length;
  if (len < minLen || len > maxLen) throw new Error("INVALID_BRIEF_LENGTH");
  return rendered;
}

function renderAndValidateNarrative({ headline, summary, selectedFindingIds, placeholders, tone = "gentle", isSharedLedger = false }) {
  const selectedSet = new Set(selectedFindingIds || []);
  return {
    headline: validateAndRenderText(headline, selectedSet, placeholders, tone, isSharedLedger, 4, 28),
    summary: validateAndRenderText(summary, selectedSet, placeholders, tone, isSharedLedger, 8, 90),
  };
}

function buildRuleNarrative(selected, tone = "gentle") {
  if (!selected || !selected.length) {
    return { headline: "暂无可展示的财务简报", summary: "本期暂无足够收支数据。" };
  }
  if (tone === "sharp") {
    const warn = selected.find(item => item.tone === "warning");
    const headItem = warn || selected[0];
    const headline = warn ? ("需要留意：" + headItem.detail) : headItem.detail;
    return {
      headline,
      summary: selected.map(item => item.detail).join("。") + "。",
    };
  }
  if (tone === "concise") {
    return {
      headline: selected[0].detail,
      summary: selected.map(item => item.detail).join("；") + "。",
    };
  }
  const positive = selected.find(item => item.tone === "positive");
  const headItem = positive && selected[0].priority > 0 ? positive : selected[0];
  return {
    headline: headItem.detail,
    summary: selected.map(item => item.detail).join("。") + "。",
  };
}

function resolveBrief(candidates, selection, options = {}) {
  const { findings, actions, evidence, placeholders, isSharedLedger } = candidates;
  const tone = BRIEF_TONES.includes(options.tone) ? options.tone : "gentle";

  function select(items, ids, property, limit) {
    if (!Array.isArray(ids) || ids.length > limit || new Set(ids).size !== ids.length) {
      throw new Error("INVALID_BRIEF_SELECTION");
    }
    return ids.map(id => {
      const item = items.find(candidate => candidate[property] === id);
      if (!item || !item.evidenceIds.every(key => Object.prototype.hasOwnProperty.call(evidence, key))) {
        throw new Error("INVALID_BRIEF_EVIDENCE");
      }
      return item;
    });
  }

  let selected = findings.slice(0, 3);
  let advice = actions.filter(item => item.evidenceIds.every(id => selected.some(f => f.findingId === id))).slice(0, 2);
  let generationSource = "rules";
  let narrative = buildRuleNarrative(selected, tone);

  if (selection) {
    try {
      const allowedKeys = ["findingIds", "actionIds", "headline", "summary"];
      if (Object.keys(selection).some(key => !allowedKeys.includes(key))) {
        throw new Error("INVALID_BRIEF_SELECTION");
      }
      const next = select(findings, selection.findingIds, "findingId", 3);
      const nextAdvice = select(actions, selection.actionIds, "actionId", 2);
      const nextFindingSet = new Set(next.map(item => item.findingId));
      if (!next.length || findings.filter(item => item.priority === 0).slice(0, 3).some(item => !next.includes(item))) {
        throw new Error("INVALID_BRIEF_SELECTION");
      }
      if (nextAdvice.some(item => !item.evidenceIds.every(id => nextFindingSet.has(id)))) {
        throw new Error("INVALID_BRIEF_ACTION_LINK");
      }
      const hasHeadline = selection.headline !== undefined;
      const hasSummary = selection.summary !== undefined;
      let nextNarrative;
      if (hasHeadline || hasSummary) {
        if (!hasHeadline || !hasSummary) throw new Error("INVALID_BRIEF_NARRATIVE");
        nextNarrative = renderAndValidateNarrative({
          headline: selection.headline,
          summary: selection.summary,
          selectedFindingIds: next.map(item => item.findingId),
          placeholders,
          tone,
          isSharedLedger,
        });
      } else {
        nextNarrative = buildRuleNarrative(next, tone);
      }
      selected = next;
      advice = nextAdvice;
      narrative = nextNarrative;
      generationSource = "ai";
    } catch (_) {
      // 无法验证的模型输出全部回退到确定性候选与规则模板。
    }
  }

  return {
    generationSource,
    evidence,
    findings: selected,
    actions: advice,
    headline: narrative.headline,
    summary: narrative.summary,
    highlights: selected.map(({ findingId, dimension, label, detail, tone: itemTone }) => ({
      findingId,
      dimension,
      label,
      detail,
      tone: itemTone,
    })),
    suggestions: advice.map(item => item.text),
  };
}

module.exports = { BRIEF_TONES, buildBriefCandidates, resolveBrief, renderAndValidateNarrative };
