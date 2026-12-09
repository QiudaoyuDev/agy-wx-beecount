// 仅格式化服务端保存的快照，证据行关联同一周期。
const money = value => value == null ? "不可计算" : "¥" + (value / 100).toFixed(2);
const signedMoney = value => {
  if (value == null) return "不可计算";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return sign + "¥" + (Math.abs(value) / 100).toFixed(2);
};
const percent = value => value == null ? "不可计算" : (value * 100).toFixed(1) + "%";
const count = value => value == null ? "数据不足" : String(value);
const clamp = (min, max, val) => Math.max(min, Math.min(max, val));
const ratioBarPct = value => (value == null || !Number.isFinite(value)) ? null : clamp(0, 100, Math.round(value * 100));

const budgetStatus = {
  unset: "未设置", normal: "正常执行", fast: "使用偏快", exhausted: "已用完",
  exceeded: "已超支", historical_unavailable: "历史预算数据不足", not_applicable: "不适用",
};

function formatComparisonDelta(comp) {
  if (!comp || comp.deltaCents == null) return "";
  if (comp.rate != null && Number.isFinite(comp.rate)) {
    const sign = comp.rate > 0 ? "+" : "";
    return "较上期 " + sign + comp.rate.toFixed(1) + "%";
  }
  if (comp.deltaCents === 0) return "";
  return "较上期 " + signedMoney(comp.deltaCents);
}

function buildFinancialBriefSnapshotView(brief) {
  const s = brief && brief.evidenceSnapshot;
  if (!s || !s.cashflow) return { snapshot: [], meters: [] };
  const c = s.cashflow;
  const b = s.budget;
  const comp = s.comparison || null;

  const snapshot = [
    {
      label: "总收入",
      val: money(c.incomeCents),
      tone: "income",
      deltaText: comp ? formatComparisonDelta(comp.income) : "",
    },
    {
      label: "总支出",
      val: money(c.expenseCents),
      tone: "expense",
      deltaText: comp ? formatComparisonDelta(comp.expense) : "",
    },
    {
      label: "净结余",
      val: money(c.balanceCents),
      tone: c.balanceCents < 0 ? "danger" : (c.balanceCents > 0 ? "positive" : ""),
      deltaText: comp ? formatComparisonDelta(comp.balance) : "",
    },
  ];

  const meters = [];
  if (c.saveRate != null && Number.isFinite(c.saveRate)) {
    meters.push({
      id: "savings",
      label: "储蓄率",
      valueText: c.saveRate.toFixed(1) + "%",
      subText: c.expenseIncomeRatio != null ? ("支出占收入 " + percent(c.expenseIncomeRatio)) : "",
      barPct: clamp(0, 100, Math.round(Math.max(0, c.saveRate))),
      markerPct: null,
      tone: c.saveRate < 0 ? "danger" : (c.saveRate < 15 ? "warn" : "good"),
    });
  }
  if (b && b.amountCents != null) {
    meters.push({
      id: "budget",
      label: "预算执行",
      statusText: budgetStatus[b.status] || "",
      valueText: percent(b.usage),
      subText: b.progress != null ? ("时间进度 " + percent(b.progress)) : "",
      barPct: clamp(0, 100, Math.round((b.usage || 0) * 100)),
      markerPct: b.progress != null ? clamp(0, 100, Math.round(b.progress * 100)) : null,
      tone: b.status === "exceeded" ? "danger" : (b.status === "fast" || b.status === "exhausted" ? "warn" : "good"),
    });
  }

  return { snapshot, meters };
}

function buildFinancialBriefSections(brief, members = []) {
  const s = brief && brief.evidenceSnapshot;
  if (!s) return [];
  const row = (label, value, filter, meta = {}) => ({
    label,
    value,
    filter: filter || null,
    tone: meta.tone || "",
    barPct: meta.barPct !== undefined ? meta.barPct : null,
    groupLabel: meta.groupLabel || "",
  });
  const section = (id, title, rows, meta = {}) => ({
    id,
    title,
    rows,
    summary: meta.summary || "",
    badgeText: meta.badgeText || "",
    badgeTone: meta.badgeTone || "",
    accent: meta.accent || id,
  });
  const categoryFilter = (item, type) => {
    const key = item.key.split(":").slice(1).join(":");
    return key && !key.startsWith("legacy:") ? { categoryId: key, categoryName: item.name, type } : null;
  };
  const accountRows = (items, type, groupLabel = "") => items.map((item, idx) => {
    let filter = null;
    if (!item.key.startsWith("legacy:")) {
      const [scope, owner, id] = JSON.parse(item.key);
      if (scope === "ledger" || (scope === "personal" && owner)) filter = {
        accountId: id, accountScope: scope, accountOwnerOpenid: owner, accountName: item.name, type,
      };
    }
    return row(
      item.name + " · " + (filter ? (filter.accountScope === "ledger" ? "共享" : "个人") : "历史账户"),
      money(item.amountCents),
      filter,
      { groupLabel: idx === 0 ? groupLabel : "", barPct: ratioBarPct(item.share) }
    );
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

  const cashflowSummary = c.saveRate != null
    ? ("储蓄率 " + c.saveRate.toFixed(1) + "%")
    : ("净结余 " + money(c.balanceCents));
  const driversSummary = s.comparison
    ? ("支出 " + signedMoney(s.comparison.expense.deltaCents))
    : "不适用";
  const spendingSummary = (c.expenseCount != null ? (c.expenseCount + " 笔") : "") +
    (spending.activeDays != null ? (" · 活跃 " + spending.activeDays + " 天") : "");
  const budgetSummary = b.amountCents != null ? ("已用 " + percent(b.usage)) : "";
  const budgetBadgeTone = b.status === "exceeded"
    ? "danger"
    : (b.status === "fast" || b.status === "exhausted")
      ? "warn"
      : b.status === "normal"
        ? "positive"
        : "muted";
  const incomeSummary = income.sourceShare != null
    ? ("主来源占 " + percent(income.sourceShare))
    : (c.incomeCount != null ? (c.incomeCount + " 笔") : "");

  const sections = [
    section("cashflow", "收支健康", [
      row("总收入", money(c.incomeCents), null, { tone: "income", groupLabel: "本期现金流" }),
      row("总支出", money(c.expenseCents), null, { tone: "expense" }),
      row("净结余", money(c.balanceCents), null, { tone: c.balanceCents < 0 ? "danger" : (c.balanceCents > 0 ? "positive" : "") }),
      row("储蓄率", c.saveRate == null ? "不可计算" : c.saveRate.toFixed(1) + "%", null, {
        tone: c.saveRate != null && c.saveRate < 0 ? "danger" : "",
        barPct: c.saveRate == null ? null : clamp(0, 100, Math.round(Math.max(0, c.saveRate))),
      }),
      row("支出 / 收入", percent(c.expenseIncomeRatio), null, { barPct: ratioBarPct(c.expenseIncomeRatio) }),
      row("笔均收入", money(c.averageIncomeCents), null, { groupLabel: "均值水平" }),
      row("笔均支出", money(c.averageExpenseCents)),
      row("日均收入", money(c.dailyIncomeCents)),
      row("日均支出", money(c.dailyExpenseCents)),
      ...(s.streak && s.streak.days >= 2 ? [row("连续记账", count(s.streak.days) + " 天", null, { tone: s.streak.days >= 7 ? "positive" : "" })] : []),
    ], { summary: cashflowSummary, accent: "cashflow" }),

    section("drivers", "变化归因", s.comparison ? [
      row("收入变化", money(s.comparison.income.deltaCents), null, { groupLabel: "收支环比" }),
      row("收入变化率", s.comparison.income.rate == null ? "不可计算" : s.comparison.income.rate.toFixed(1) + "%"),
      row("支出变化", money(s.comparison.expense.deltaCents), null, {
        tone: s.comparison.expense.deltaCents > 0 ? "warn" : (s.comparison.expense.deltaCents < 0 ? "positive" : ""),
      }),
      row("支出变化率", s.comparison.expense.rate == null ? "不可计算" : s.comparison.expense.rate.toFixed(1) + "%"),
      row("结余变化", money(s.comparison.balance.deltaCents), null, {
        tone: s.comparison.balance.deltaCents < 0 ? "danger" : (s.comparison.balance.deltaCents > 0 ? "positive" : ""),
      }),
      row("参考区间", s.comparisonRange.start + " 至 " + s.comparisonRange.end + "（不含末日）", null, { groupLabel: "参考基线" }),
      row("参考期记录", s.referenceRecordCount ? count(s.referenceRecordCount) + " 笔" : "无收支记录"),
      ...s.categoryDrivers.map((item, idx) => row(
        item.name + " · " + (item.key.startsWith("income:") ? "收入" : "支出"),
        money(item.deltaCents) + " · " + (item.state === "new" ? "新增" : item.state === "zero" ? "归零" : "变化") + " · " + item.countChange + "笔",
        item.state === "zero" && categoryFilter(item, item.key.split(":")[0]) ?
          { ...categoryFilter(item, item.key.split(":")[0]), start: s.comparisonRange.start, end: s.comparisonRange.end } : categoryFilter(item, item.key.split(":")[0]),
        { groupLabel: idx === 0 ? "分类变动明细" : "" }
      )),
      ...(s.anomalies || []).map((item, idx) => row(
        item.name + " · 较近6月中位数",
        money(item.currentCents) + "（+" + money(item.deltaCents) + "）",
        categoryFilter(item, "expense"),
        { groupLabel: idx === 0 ? "基线异常分类" : "", tone: "warn" }
      )),
    ] : [row("对比周期", "不适用")], { summary: driversSummary, accent: "drivers" }),

    section("spending", "消费行为", [
      row("最大分类占比", percent(spending.categoryTopShare), null, { barPct: ratioBarPct(spending.categoryTopShare), groupLabel: "集中度与频次" }),
      row("前三分类占比", percent(spending.categoryTop3Share), null, { barPct: ratioBarPct(spending.categoryTop3Share) }),
      row("最大单笔占比", percent(spending.topRecordShare), null, { barPct: ratioBarPct(spending.topRecordShare) }),
      row("前三单笔占比", percent(spending.top3RecordShare), null, { barPct: ratioBarPct(spending.top3RecordShare) }),
      row("单笔中位数", money(spending.medianCents)),
      row("消费笔数", count(c.expenseCount)),
      row("活跃天数", count(spending.activeDays)),
      row("排除最大单笔后", money(spending.withoutLargestCents)),
      ...spending.frequentCategories.map((item, idx) => row(
        item.name + " · 高频小额",
        count(item.count) + " 笔",
        categoryFilter(item, "expense"),
        { groupLabel: idx === 0 ? "高频小额分类" : "" }
      )),
      ...(spending.largestRecords || []).map((item, idx) => row(
        item.date + " · " + item.categoryName,
        money(item.amountCents),
        item.id ? { recordId: item.id } : null,
        { groupLabel: idx === 0 ? "大额单笔记录" : "" }
      )),
      ...(s.recurring || []).map((item, idx) => row(
        item.name + " · 近3月周期",
        "月均 " + money(item.amountCents),
        categoryFilter(item, "expense"),
        { groupLabel: idx === 0 ? "周期性支出" : "" }
      )),
      ...accountRows(spending.accounts, "expense", "支出账户分布"),
    ], { summary: spendingSummary, accent: "spending" }),

    section("budget", "预算执行", [
      row("预算状态", budgetStatus[b.status] || "数据不足", null, { tone: budgetBadgeTone, groupLabel: "预算总览" }),
      ...(b.source === "current_settings" ? [row("预算依据", "本期现行设置", { budgetPage: true })] : b.source === "saved_snapshot" ?
        [row("预算依据", "已保存快照 · " + b.settingsAsOf)] : []),
      ...(b.amountCents != null ? [
        row("预算额度", money(b.amountCents)),
        row("使用率", percent(b.usage), null, { barPct: ratioBarPct(b.usage), tone: budgetBadgeTone }),
        row("时间进度", percent(b.progress), null, { barPct: ratioBarPct(b.progress) }),
        row("剩余预算", money(b.remainingCents), null, { tone: b.remainingCents < 0 ? "danger" : "" }),
        row("超支金额", money(b.overCents), null, { tone: b.overCents > 0 ? "danger" : "" }),
        row("剩余日均可用", money(b.remainingDailyCents)),
        ...(b.projectedCents == null ? [] : [row("按当前日均外推（参考）", money(b.projectedCents))]),
      ] : []),
      ...(s.safeDaily && s.safeDaily.remainingDays > 0 ? [
        row(
          "剩余日均可花（参考）",
          money(s.safeDaily.amountCents) + " / 天（余 " + count(s.safeDaily.remainingDays) + " 天 · " + (s.safeDaily.source === "budget" ? "预算口径" : "近3月中位推算") + "）"
        ),
      ] : []),
      ...(b.categories || []).map((item, idx) => row(
        item.name + " · " + (item.source === "monthly_times_12" ? "月度折算" : b.source === "saved_snapshot" ? "历史快照" : "现行预算"),
        (budgetStatus[item.status] || "数据不足") + (item.amountCents ? " · " + money(item.usedCents) + " / " + money(item.amountCents) : ""),
        item.categoryId ? { categoryId: item.categoryId, categoryName: item.name, type: "expense" } : null,
        {
          groupLabel: idx === 0 ? "分类预算执行" : "",
          barPct: ratioBarPct(item.usage),
          tone: item.status === "exceeded" ? "danger" : (item.status === "fast" || item.status === "exhausted" ? "warn" : ""),
        }
      )),
    ], {
      summary: budgetSummary,
      badgeText: budgetStatus[b.status] || "数据不足",
      badgeTone: budgetBadgeTone,
      accent: "budget",
    }),

    section("income", "收入稳定性", [
      row("最大来源占比", percent(income.sourceShare), null, { barPct: ratioBarPct(income.sourceShare), groupLabel: "稳定性概览" }),
      row("收入笔数", count(c.incomeCount)),
      row("有收入记录的完整月", count(income.recordedMonths) + " / 6"),
      row("月收入中位数", money(income.medianMonthlyCents)),
      row("月度收入波动率", percent(income.volatility)),
      ...income.sources.map((item, idx) => row(
        item.name,
        money(item.amountCents),
        categoryFilter(item, "income"),
        { groupLabel: idx === 0 ? "收入来源分布" : "", barPct: ratioBarPct(item.share) }
      )),
      ...accountRows(income.accounts, "income", "收入账户分布"),
    ], { summary: incomeSummary, accent: "income" }),
  ];

  if (s.family) {
    const publicItem = s.family.consumerKinds.find(item => item.key === "public");
    const familySummary = publicItem && publicItem.share != null ? ("公共消费 " + percent(publicItem.share)) : "";
    sections.push(section("family", "家庭财务", [
      ...s.family.consumerKinds.map((item, idx) => row(
        ({ public: "公共消费", personal: "个人消费", multiple: "多成员消费", unknown: "未知消费归属" })[item.key],
        percent(item.share),
        null,
        { barPct: ratioBarPct(item.share), groupLabel: idx === 0 ? "消费归属占比" : "" }
      )),
      ...s.family.payers.map((item, idx) => row(
        memberName(item.key) + " · 付款",
        money(item.amountCents),
        null,
        { groupLabel: idx === 0 ? "成员付款" : "", barPct: ratioBarPct(item.share) }
      )),
      ...s.family.incomeOwners.map((item, idx) => row(
        memberName(item.key) + " · 收入",
        money(item.amountCents),
        null,
        { groupLabel: idx === 0 ? "成员收入" : "", barPct: ratioBarPct(item.share) }
      )),
      row("公共消费变化", money(s.family.publicChangeCents), null, { groupLabel: "公共消费明细" }),
      ...s.family.publicCategories.map(item => row(item.name + " · 公共消费", money(item.amountCents), null, { barPct: ratioBarPct(item.share) })),
    ], { summary: familySummary, accent: "family" }));
  }

  const trendsSummary = s.trends.observedMonths
    ? ("盈余 " + count(s.trends.surplusMonths) + " / " + count(s.trends.observedMonths) + " 月")
    : "";
  sections.push(section("trends", "长期趋势", [
    row("近三完整月收入中位数", money(s.trends.medianIncomeCents), null, { groupLabel: "基线与波动" }),
    row("近三完整月支出中位数", money(s.trends.medianExpenseCents)),
    row("盈余月份", count(s.trends.surplusMonths)),
    row("完整观测月份", count(s.trends.observedMonths)),
    row("支出波动率", percent(s.trends.expenseVolatility)),
    row("近期支出与历史基线差", money(s.trends.recentExpenseDeltaCents)),
    ...(s.trends.highExpenseMonths || []).map((item, idx) => row(
      item.month + " · 高额支出",
      money(item.expenseCents),
      null,
      { tone: "warn", groupLabel: idx === 0 ? "高额支出月份" : "" }
    )),
    ...(s.trends.structureChanges || []).map((item, idx) => row(
      item.name + " · 占比变化",
      percent(item.shareChange),
      null,
      { groupLabel: idx === 0 ? "消费结构变化" : "" }
    )),
    ...(s.trends.years || []).map((item, idx) => row(
      item.year + " · 收入 / 支出",
      item.recordCount ? money(item.incomeCents) + " / " + money(item.expenseCents) : "无收支记录",
      null,
      { groupLabel: idx === 0 ? "年度收支概览" : "" }
    )),
    ...s.trends.months.map((item, idx) => row(
      item.month + " · 结余",
      item.incomeCount || item.expenseCount ? money(item.balanceCents) : "无收支记录",
      null,
      {
        groupLabel: idx === 0 ? "近 6 月结余走势" : "",
        tone: (item.incomeCount || item.expenseCount) ? (item.balanceCents < 0 ? "danger" : (item.balanceCents > 0 ? "positive" : "")) : "muted",
      }
    )),
  ], { summary: trendsSummary, accent: "trends" }));

  const q = s.dataQuality;
  const hasQualityWarn = Boolean(q.insufficientDistribution || q.missingAccountCount > 0 || q.missingCategoryCount > 0);
  sections.push(section("quality", "数据质量", [
    row("统计截止日期", s.asOf, null, { groupLabel: "统计范围" }),
    row("有效收支笔数", count(q.recordCount)),
    row("实际记录范围", q.recordedRange ? q.recordedRange.start + " 至 " + q.recordedRange.end : "无记录"),
    row("未来收入 / 支出", money(s.future.incomeCents) + " / " + money(s.future.expenseCents)),
    row("完整期间收入 / 支出", money(s.complete.incomeCents) + " / " + money(s.complete.expenseCents)),
    row("未选账户金额占比", percent(q.missingAccountShare), null, { barPct: ratioBarPct(q.missingAccountShare), groupLabel: "字段完整度" }),
    row("历史账户身份限制", percent(q.legacyAccountShare), null, { barPct: ratioBarPct(q.legacyAccountShare) }),
    row("其他分类占比", percent(q.otherCategoryShare), null, { barPct: ratioBarPct(q.otherCategoryShare) }),
    ...(s.family ? [
      row("未知付款归属", percent(q.familyMissingPayerShare), null, { barPct: ratioBarPct(q.familyMissingPayerShare) }),
      row("未知消费归属", percent(q.familyMissingConsumerShare), null, { barPct: ratioBarPct(q.familyMissingConsumerShare) }),
      row("未知收入归属", percent(q.familyMissingIncomeShare), null, { barPct: ratioBarPct(q.familyMissingIncomeShare) }),
    ] : []),
    row("未来收支笔数", count(q.futureCount)),
    row("缺少分类身份", count(q.missingCategoryCount)),
    row("缺少账户身份", count(q.missingAccountCount)),
    row("无收入记录的完整月", count(q.missingIncomeMonths)),
    row("消费分布", q.insufficientDistribution ? "样本少于5笔" : "可观察", null, { tone: q.insufficientDistribution ? "warn" : "positive" }),
    row("生成方式", brief.generationSource === "rules" ? "基础分析" : "AI 证据选择"),
  ], {
    summary: count(q.recordCount) + " 笔有效",
    badgeText: hasQualityWarn ? "待补全" : "样本良好",
    badgeTone: hasQualityWarn ? "warn" : "positive",
    accent: "quality",
  }));

  return sections.map(item => ({ ...item, rows: item.rows.map((entry, index) => ({ ...entry, id: index })) }));
}

module.exports = { buildFinancialBriefSections, buildFinancialBriefSnapshotView };
