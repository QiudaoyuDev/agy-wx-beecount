const money = cents => "¥" + (cents / 100).toFixed(2);
const percent = ratio => (ratio * 100).toFixed(1) + "%";

function buildBriefCandidates(snapshot, type) {
  const findings = [];
  const actions = [];
  const evidence = {};
  function add(id, value, label, detail, priority, tone = "neutral") {
    const unit = id.endsWith(".concentration") || id === "quality.account" || id === "quality.family" ? "ratio" :
      id.startsWith("quality.") ? "count" : id === "budget.status" ? "state" :
      typeof value === "object" ? "comparison" : "cents";
    evidence[id] = { evidenceId: id, value, unit, status: "applicable", periodRange: snapshot.periodRange,
      ...(id === "period.change" || id === "category.driver" ? { comparisonRange: snapshot.comparisonRange } : {}) };
    findings.push({ findingId: id, evidenceIds: [id], label, detail, priority, tone });
  }
  function action(id, evidenceId, text) {
    actions.push({ actionId: id, evidenceIds: [evidenceId], text });
  }
  const cash = snapshot.cashflow;
  const label = { expense: "支出", income: "收入", balance: "结余" }[type];
  add("cashflow.total", cash[type + "Cents"], label,
    "截至统计日，已记录" + label + money(cash[type + "Cents"]), 3);
  if (cash.balanceCents < 0) {
    add("cashflow.deficit", cash.balanceCents, "收支缺口",
      "已记录支出超过收入" + money(-cash.balanceCents), 0, "warning");
    action("review.cashflow", "cashflow.deficit", "核对本期收入和支出是否完整记录。");
  }
  if (!cash.recordCount) add("quality.empty", 0, "数据不足", "本期暂无收支记录", 0);
  const change = snapshot.comparison && snapshot.comparison[type];
  if (change && change.deltaCents && snapshot.referenceRecordCount && cash.recordCount >= 5) {
    add("period.change", change, "同期变化",
      label + (change.deltaCents > 0 ? "增加" : "减少") + money(Math.abs(change.deltaCents)), 1);
  }
  const driver = snapshot.categoryDrivers.find(item => item.significant && item.deltaCents &&
    (type === "balance" || item.key.startsWith(type + ":")));
  if (driver && snapshot.referenceRecordCount && cash.recordCount >= 5) {
    add("category.driver", driver, "主要分类变化", driver.name +
      (driver.state === "new" ? "新增" : driver.state === "zero" ? "归零，减少" : driver.deltaCents > 0 ? "增加" : "减少") +
      money(Math.abs(driver.deltaCents)), 1);
  }
  const budget = snapshot.budget;
  if (type !== "income" && ["exceeded", "fast", "exhausted"].includes(budget.status)) {
    add("budget.status", budget.status, "预算执行",
      "预算已使用" + percent(budget.usage) + "，" + (budget.status === "exceeded" ? "超支" + money(budget.overCents) : budget.status === "fast" ? "使用偏快" : "已用完"), budget.status === "exceeded" ? 0 : 2, "warning");
    action("review.budget", "budget.status", "结合剩余预算核对后续支出安排。");
  }
  if (type !== "income" && snapshot.spendingBehavior.topRecordShare >= 0.3) {
    add("expense.concentration", snapshot.spendingBehavior.topRecordShare, "大额支出",
      "最大单笔占支出" + percent(snapshot.spendingBehavior.topRecordShare), 2);
    action("review.largest", "expense.concentration", "核对大额支出是否属于一次性消费。");
  }
  if (type !== "expense" && snapshot.incomeStability.sourceShare >= 0.8) {
    add("income.concentration", snapshot.incomeStability.sourceShare, "收入来源",
      "最大收入分类占比" + percent(snapshot.incomeStability.sourceShare), 2);
  }
  const q = snapshot.dataQuality;
  if (q.missingAccountShare >= 0.2) {
    add("quality.account", q.missingAccountShare, "账户数据限制", "未选账户金额占已记录收支" + percent(q.missingAccountShare), 0);
  }
  if (Math.max(q.familyMissingPayerShare || 0, q.familyMissingConsumerShare || 0, q.familyMissingIncomeShare || 0) >= 0.2) {
    add("quality.family", Math.max(q.familyMissingPayerShare || 0, q.familyMissingConsumerShare || 0, q.familyMissingIncomeShare || 0),
      "家庭归属限制", "部分付款、消费或收入归属未明确，成员分布仅供记录核对", 0);
  }
  if (snapshot.trends.observedMonths >= 3 && snapshot.trends.recentExpenseDeltaCents !== null && type !== "income") {
    add("trend.recent", snapshot.trends.recentExpenseDeltaCents, "近期支出",
      "近三完整月支出中位数较近六完整月基线" +
      (snapshot.trends.recentExpenseDeltaCents >= 0 ? "增加" : "减少") + money(Math.abs(snapshot.trends.recentExpenseDeltaCents)), 3);
  }
  if (snapshot.family && type !== "income" && cash.recordCount >= 5) {
    const publicSpending = snapshot.family.consumerKinds.find(item => item.key === "public");
    if (publicSpending) {
      add("family.public", publicSpending.share, "公共消费",
        "家庭公共消费占已记录支出" + percent(publicSpending.share), 3);
      evidence["family.public"].unit = "ratio";
    }
  }
  if (snapshot.future.recordCount) add("quality.future", snapshot.future.recordCount, "未来账单",
    "另有" + snapshot.future.recordCount + "笔未来日期收支，未计入截至日分析", 3);
  findings.sort((a,b) => a.priority-b.priority);
  return { evidence, findings, actions };
}

function resolveBrief(candidates, selection) {
  const { findings, actions, evidence } = candidates;
  function select(items, ids, property, limit) {
    if (!Array.isArray(ids) || ids.length > limit || new Set(ids).size !== ids.length) throw new Error("INVALID_BRIEF_SELECTION");
    return ids.map(id => {
      const item = items.find(candidate => candidate[property] === id);
      if (!item || !item.evidenceIds.every(key => Object.prototype.hasOwnProperty.call(evidence, key))) throw new Error("INVALID_BRIEF_EVIDENCE");
      return item;
    });
  }
  let selected = findings.slice(0,3);
  let advice = actions.slice(0,2);
  let generationSource = "rules";
  if (selection) {
    try {
      if (Object.keys(selection).some(key => !["findingIds","actionIds"].includes(key))) throw new Error("INVALID_BRIEF_SELECTION");
      const next = select(findings, selection.findingIds, "findingId", 3);
      const nextAdvice = select(actions, selection.actionIds, "actionId", 2);
      if (!next.length || findings.filter(item => item.priority === 0).slice(0,3).some(item => !next.includes(item))) throw new Error("INVALID_BRIEF_SELECTION");
      selected = next;
      advice = nextAdvice;
      generationSource = "ai";
    } catch (_) {
      // 无法验证的模型输出全部回退到确定性候选。
    }
  }
  return { generationSource, evidence, findings: selected, actions: advice,
    headline: selected[0].detail, summary: selected.map(item => item.detail).join("。"),
    highlights: selected.map(({label,detail,tone}) => ({label,detail,tone})),
    suggestions: advice.map(item => item.text) };
}
module.exports = { buildBriefCandidates, resolveBrief };
