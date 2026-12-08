// 仅格式化服务端保存的快照，证据行关联同一周期。
const money = value => value == null ? "不可计算" : "¥" + (value / 100).toFixed(2);
const percent = value => value == null ? "不可计算" : (value * 100).toFixed(1) + "%";
const count = value => value == null ? "数据不足" : String(value);
const budgetStatus = {
  unset: "未设置", normal: "正常执行", fast: "使用偏快", exhausted: "已用完",
  exceeded: "已超支", historical_unavailable: "历史预算数据不足", not_applicable: "不适用",
};
function buildFinancialBriefSections(brief, members = []) {
  const s = brief && brief.evidenceSnapshot;
  if (!s) return [];
  const row = (label, value, filter) => ({ label, value, filter: filter || null });
  const section = (id, title, rows) => ({ id, title, rows });
  const categoryFilter = (item, type) => {
    const key = item.key.split(":").slice(1).join(":");
    return key && !key.startsWith("legacy:") ? { categoryId: key, categoryName: item.name, type } : null;
  };
  const accountRows = (items, type) => items.map(item => {
    let filter = null;
    if (!item.key.startsWith("legacy:")) {
      const [scope, owner, id] = JSON.parse(item.key);
      if (scope === "ledger" || (scope === "personal" && owner)) filter = {
        accountId: id, accountScope: scope, accountOwnerOpenid: owner, accountName: item.name, type,
      };
    }
    return row(item.name + " · " + (filter ? (filter.accountScope === "ledger" ? "共享" : "个人") : "历史账户"), money(item.amountCents), filter);
  });
  const memberName = key => {
    if (!key) return "未明确归属";
    const member = members.find(item => item.openid === key) ||
      (s.family && (s.family.memberLabels || []).find(item => item.openid === key));
    if (member && (member.name || member.nickName)) return member.name || member.nickName;
    const ids = s.family ? [...new Set([...s.family.payers, ...s.family.incomeOwners].map(item => item.key).filter(Boolean))].sort() : [];
    return "历史成员 " + (ids.indexOf(key) + 1);
  };
  const c = s.cashflow;
  const b = s.budget;
  const spending = s.spendingBehavior;
  const income = s.incomeStability;
  const sections = [
    section("cashflow", "收支健康", [
      row("总收入", money(c.incomeCents)), row("总支出", money(c.expenseCents)),
      row("净结余", money(c.balanceCents)), row("储蓄率", c.saveRate == null ? "不可计算" : c.saveRate.toFixed(1) + "%"),
      row("支出 / 收入", percent(c.expenseIncomeRatio)),
      row("笔均收入", money(c.averageIncomeCents)), row("笔均支出", money(c.averageExpenseCents)),
      row("日均收入", money(c.dailyIncomeCents)), row("日均支出", money(c.dailyExpenseCents)),
    ]),
    section("drivers", "变化归因", s.comparison ? [
      row("收入变化", money(s.comparison.income.deltaCents)),
      row("收入变化率", s.comparison.income.rate == null ? "不可计算" : s.comparison.income.rate.toFixed(1) + "%"),
      row("支出变化", money(s.comparison.expense.deltaCents)),
      row("支出变化率", s.comparison.expense.rate == null ? "不可计算" : s.comparison.expense.rate.toFixed(1) + "%"),
      row("结余变化", money(s.comparison.balance.deltaCents)),
      row("参考区间", s.comparisonRange.start + " 至 " + s.comparisonRange.end + "（不含末日）"),
      row("参考期记录", s.referenceRecordCount ? count(s.referenceRecordCount) + " 笔" : "无收支记录"),
      ...s.categoryDrivers.map(item => row(item.name + " · " + (item.key.startsWith("income:") ? "收入" : "支出"),
        money(item.deltaCents) + " · " + (item.state === "new" ? "新增" : item.state === "zero" ? "归零" : "变化") + " · " + item.countChange + "笔",
        item.state === "zero" && categoryFilter(item, item.key.split(":")[0]) ?
          { ...categoryFilter(item, item.key.split(":")[0]), start: s.comparisonRange.start, end: s.comparisonRange.end } : categoryFilter(item, item.key.split(":")[0]))),
    ] : [row("对比周期", "不适用")]),
    section("spending", "消费行为", [
      row("最大分类占比", percent(spending.categoryTopShare)), row("前三分类占比", percent(spending.categoryTop3Share)),
      row("最大单笔占比", percent(spending.topRecordShare)), row("前三单笔占比", percent(spending.top3RecordShare)),
      row("单笔中位数", money(spending.medianCents)), row("消费笔数", count(c.expenseCount)),
      row("活跃天数", count(spending.activeDays)), row("排除最大单笔后", money(spending.withoutLargestCents)),
      ...spending.frequentCategories.map(item => row(item.name + " · 高频小额", count(item.count) + " 笔", categoryFilter(item, "expense"))),
      ...(spending.largestRecords || []).map(item => row(item.date + " · " + item.categoryName, money(item.amountCents),
        item.id ? { recordId: item.id } : null)),
      ...accountRows(spending.accounts, "expense"),
    ]),
    section("budget", "预算执行", [
      row("预算状态", budgetStatus[b.status] || "数据不足"),
      ...(b.source === "current_settings" ? [row("预算依据", "本期现行设置", { budgetPage: true })] : b.source === "saved_snapshot" ?
        [row("预算依据", "已保存快照 · " + b.settingsAsOf)] : []),
      ...(b.amountCents != null ? [
        row("预算额度", money(b.amountCents)), row("使用率", percent(b.usage)), row("时间进度", percent(b.progress)),
        row("剩余预算", money(b.remainingCents)), row("超支金额", money(b.overCents)), row("剩余日均可用", money(b.remainingDailyCents)),
        ...(b.projectedCents == null ? [] : [row("按当前日均外推（参考）", money(b.projectedCents))]),
      ] : []),
      ...(b.categories || []).map(item => row(item.name + " · " + (item.source === "monthly_times_12" ? "月度折算" : b.source === "saved_snapshot" ? "历史快照" : "现行预算"), (budgetStatus[item.status] || "数据不足") + (item.amountCents ? " · " + money(item.usedCents) + " / " + money(item.amountCents) : ""),
        item.categoryId ? { categoryId: item.categoryId, categoryName: item.name, type: "expense" } : null)),
    ]),
    section("income", "收入稳定性", [
      row("最大来源占比", percent(income.sourceShare)), row("收入笔数", count(c.incomeCount)),
      row("有收入记录的完整月", count(income.recordedMonths) + " / 6"),
      row("月收入中位数", money(income.medianMonthlyCents)), row("月度收入波动率", percent(income.volatility)),
      ...income.sources.map(item => row(item.name, money(item.amountCents), categoryFilter(item, "income"))),
      ...accountRows(income.accounts, "income"),
    ]),
  ];
  if (s.family) sections.push(section("family", "家庭财务", [
    ...s.family.consumerKinds.map(item => row(({ public: "公共消费", personal: "个人消费", multiple: "多成员消费", unknown: "未知消费归属" })[item.key], percent(item.share))),
    ...s.family.payers.map(item => row(memberName(item.key) + " · 付款", money(item.amountCents))),
    ...s.family.incomeOwners.map(item => row(memberName(item.key) + " · 收入", money(item.amountCents))),
    row("公共消费变化", money(s.family.publicChangeCents)),
    ...s.family.publicCategories.map(item => row(item.name + " · 公共消费", money(item.amountCents))),
  ]));
  sections.push(section("trends", "长期趋势", [
    row("近三完整月收入中位数", money(s.trends.medianIncomeCents)),
    row("近三完整月支出中位数", money(s.trends.medianExpenseCents)),
    row("盈余月份", count(s.trends.surplusMonths)),
    row("完整观测月份", count(s.trends.observedMonths)),
    row("支出波动率", percent(s.trends.expenseVolatility)),
    row("近期支出与历史基线差", money(s.trends.recentExpenseDeltaCents)),
    ...(s.trends.highExpenseMonths || []).map(item => row(item.month + " · 高额支出", money(item.expenseCents))),
    ...(s.trends.structureChanges || []).map(item => row(item.name + " · 占比变化", percent(item.shareChange))),
    ...(s.trends.years || []).map(item => row(item.year + " · 收入 / 支出", item.recordCount ? money(item.incomeCents) + " / " + money(item.expenseCents) : "无收支记录")),
    ...s.trends.months.map(item => row(item.month + " · 结余", item.incomeCount || item.expenseCount ? money(item.balanceCents) : "无收支记录")),
  ]));
  const q = s.dataQuality;
  sections.push(section("quality", "数据质量", [
    row("统计截止日期", s.asOf), row("有效收支笔数", count(q.recordCount)),
    row("实际记录范围", q.recordedRange ? q.recordedRange.start + " 至 " + q.recordedRange.end : "无记录"),
    row("未来收入 / 支出", money(s.future.incomeCents) + " / " + money(s.future.expenseCents)),
    row("完整期间收入 / 支出", money(s.complete.incomeCents) + " / " + money(s.complete.expenseCents)),
    row("未选账户金额占比", percent(q.missingAccountShare)),
    row("历史账户身份限制", percent(q.legacyAccountShare)),
    row("其他分类占比", percent(q.otherCategoryShare)),
    ...(s.family ? [
      row("未知付款归属", percent(q.familyMissingPayerShare)),
      row("未知消费归属", percent(q.familyMissingConsumerShare)),
      row("未知收入归属", percent(q.familyMissingIncomeShare)),
    ] : []),
    row("未来收支笔数", count(q.futureCount)), row("缺少分类身份", count(q.missingCategoryCount)),
    row("缺少账户身份", count(q.missingAccountCount)), row("无收入记录的完整月", count(q.missingIncomeMonths)),
    row("消费分布", q.insufficientDistribution ? "样本少于5笔" : "可观察"),
    row("生成方式", brief.generationSource === "rules" ? "基础分析" : "AI 证据选择"),
  ]));
  return sections.map(item => ({ ...item, rows: item.rows.map((entry, index) => ({ ...entry, id: index })) }));
}
module.exports = { buildFinancialBriefSections };
