/**
 * 蜜记 - 洞察页纯规则诊断、消费节奏测算与趋势归一化工具 (miniprogram/utils/analytics-insights.js)
 * 纯函数实现，零 wx 依赖，支持 Node 单元测试与小程序直接复用。
 */

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function formatYuan(value, decimals = 2) {
  const num = toFiniteNumber(value, 0);
  const abs = Math.abs(num);
  return abs.toFixed(decimals);
}

function formatCompactYuan(value) {
  const num = Math.round(Math.abs(toFiniteNumber(value, 0)));
  return num.toLocaleString("en-US");
}

function maskMoney(value, hideAmounts, { compact = false, prefix = "¥" } = {}) {
  if (hideAmounts) return "••••";
  const num = toFiniteNumber(value, 0);
  const sign = num < 0 ? "-" : "";
  const body = compact ? formatCompactYuan(num) : formatYuan(num, 2);
  return `${sign}${prefix}${body}`;
}

function roundBudgetStep(amount) {
  const safe = Math.max(0, toFiniteNumber(amount, 0));
  if (safe <= 0) return 0;
  if (safe <= 200) return Math.max(50, Math.ceil(safe / 50) * 50);
  return Math.ceil(safe / 50) * 50;
}

function buildComparisonBadge({ comparison, mode, type, hideAmounts } = {}) {
  if (mode === "all" || !comparison || !comparison.enabled) {
    return { show: false, text: "", tone: "neutral" };
  }
  const unit = mode === "week" ? "周" : mode === "year" ? "年" : "月";
  const metricKey = type === "income" ? "income" : type === "balance" ? "balance" : "expense";
  const item = comparison[metricKey];
  if (!item) return { show: false, text: "", tone: "neutral" };

  const delta = toFiniteNumber(item.delta, 0);
  if (Math.abs(delta) < 0.005) {
    return { show: false, text: "", tone: "neutral" };
  }

  const rate = item.rate === null || item.rate === undefined ? null : Math.round(Math.abs(toFiniteNumber(item.rate, 0)));

  if (metricKey === "expense") {
    if (delta > 0) {
      const text =
        rate !== null && rate > 0
          ? `较上${unit} ↑${rate}%`
          : `较上${unit}新增 ${maskMoney(delta, hideAmounts, { compact: true })}`;
      return { show: true, text, tone: "up-warn" };
    }
    const text =
      rate !== null && rate > 0
        ? `较上${unit} ↓${rate}%`
        : `较上${unit}少花 ${maskMoney(Math.abs(delta), hideAmounts, { compact: true })}`;
    return { show: true, text, tone: "down-good" };
  }

  if (metricKey === "income") {
    if (delta > 0) {
      const text =
        rate !== null && rate > 0
          ? `较上${unit} ↑${rate}%`
          : `较上${unit}多收 ${maskMoney(delta, hideAmounts, { compact: true })}`;
      return { show: true, text, tone: "income-up" };
    }
    const text =
      rate !== null && rate > 0
        ? `较上${unit} ↓${rate}%`
        : `较上${unit}少收 ${maskMoney(Math.abs(delta), hideAmounts, { compact: true })}`;
    return { show: true, text, tone: "neutral" };
  }

  // balance
  if (delta > 0) {
    return {
      show: true,
      text: `较上${unit}多存 ${maskMoney(delta, hideAmounts, { compact: true })}`,
      tone: "down-good",
    };
  }
  return {
    show: true,
    text: `较上${unit}少存 ${maskMoney(Math.abs(delta), hideAmounts, { compact: true })}`,
    tone: "up-warn",
  };
}

function buildBudgetPace({
  budget,
  recentMonths = [],
  mode,
  type,
  isCurrentPeriod,
  currentYear,
  currentMonth,
  todayDay,
  isOwner,
  hideAmounts,
} = {}) {
  if (type !== "expense" || mode !== "month" || !isCurrentPeriod) {
    return { show: false };
  }

  const totalDays = new Date(Number(currentYear) || 2026, Number(currentMonth) || 1, 0).getDate() || 30;
  const elapsedDays = Math.max(1, Math.min(totalDays, Number(todayDay) || 1));
  const remainingDays = Math.max(0, totalDays - elapsedDays);
  const timeProgressPct = Math.round((elapsedDays / totalDays) * 100);

  const currentYM = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
  const priorExpenses = (Array.isArray(recentMonths) ? recentMonths : [])
    .filter((item) => item && item.key !== currentYM && toFiniteNumber(item.expense, 0) > 0)
    .slice(-3)
    .map((item) => toFiniteNumber(item.expense, 0));
  const recent3mAvg =
    priorExpenses.length > 0
      ? Math.round(priorExpenses.reduce((sum, val) => sum + val, 0) / priorExpenses.length)
      : 0;

  if (budget && budget.enabled && toFiniteNumber(budget.amount, 0) > 0) {
    const amount = toFiniteNumber(budget.amount, 0);
    const spent = Math.max(0, toFiniteNumber(budget.spent, 0));
    const usedPct = Math.round((spent * 100) / amount);
    const barPct = Math.min(100, Math.max(0, usedPct));
    const projected = Math.round((spent / elapsedDays) * totalDays);
    const remaining = amount - spent;
    const dailyAvailable = remaining > 0 ? Math.round(remaining / Math.max(1, remainingDays)) : 0;
    const state = spent > amount ? "over" : usedPct > timeProgressPct + 8 ? "fast" : "healthy";
    const overAmountText = maskMoney(Math.max(0, spent - amount), hideAmounts, { compact: true });
    const statusLabel =
      state === "over"
        ? `预算已超支 ${overAmountText}`
        : state === "fast"
          ? `消费节奏偏快 · 预算已用 ${usedPct}%`
          : `消费节奏稳健 · 预算已用 ${usedPct}%`;

    return {
      show: true,
      state,
      usedPct,
      barPct,
      timeProgressPct,
      remainingDays,
      recent3mAvg,
      projectedText: maskMoney(projected, hideAmounts, { compact: true }),
      dailyAvailableText: maskMoney(dailyAvailable, hideAmounts, { compact: true }),
      overAmountText,
      statusLabel,
      canManage: Boolean(isOwner),
    };
  }

  return {
    show: Boolean(isOwner),
    state: "unset",
    recent3mAvg,
    guideText:
      recent3mAvg > 0
        ? `近 3 月均支出 ${maskMoney(recent3mAvg, hideAmounts, { compact: true })}，设个月预算心里更有数`
        : "设置月度总预算，随时掌握消费节奏与日均可用",
    ctaText: "去设置",
    canManage: Boolean(isOwner),
  };
}

function buildSmartDiagnostics({
  mode,
  type,
  overview = {},
  comparison = {},
  categoriesList = [],
  topRecords = [],
  budgetPace = {},
  isOwner = false,
  hideAmounts = false,
} = {}) {
  const items = [];
  const pushUnique = (item) => {
    if (!item || items.length >= 3 || items.some((existing) => existing.id === item.id)) return;
    items.push(item);
  };

  if (type === "expense") {
    const totalExpense = toFiniteNumber(overview.expense, 0);

    // 1. 预算节奏/超支预警
    if (budgetPace && budgetPace.show && (budgetPace.state === "over" || budgetPace.state === "fast")) {
      pushUnique({
        id: "budget-pace",
        kind: "warn",
        icon: "/icons/ui/TriangleAlert.svg",
        text:
          budgetPace.state === "over"
            ? `本月支出已超出预算 ${budgetPace.overAmountText}，建议收紧非必要消费`
            : `本月已过 ${budgetPace.timeProgressPct}%，预算已用 ${budgetPace.usedPct}%，照此节奏月底预计 ${budgetPace.projectedText}`,
        sub:
          budgetPace.state === "over"
            ? "可前往预算页核对各分类限额"
            : `剩余 ${budgetPace.remainingDays} 天日均可花 ${budgetPace.dailyAvailableText}`,
        cta: "看预算",
        actionType: isOwner ? "budget" : "none",
        actionValue: "",
      });
    }

    // 2. 环比波动最大分类归因
    if (mode !== "all" && categoriesList.length > 0) {
      const surged = categoriesList
        .filter((cat) => toFiniteNumber(cat.previousAmount, 0) > 0 && toFiniteNumber(cat.amountNum, 0) > 0)
        .map((cat) => {
          const cur = toFiniteNumber(cat.amountNum, 0);
          const prev = toFiniteNumber(cat.previousAmount, 0);
          const delta = cur - prev;
          const pct = Math.round((delta * 100) / prev);
          return { cat, delta, pct };
        })
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];

      if (surged && surged.pct >= 15) {
        pushUnique({
          id: "cat-surge",
          kind: "warn",
          icon: "/icons/ui/TrendingUp.svg",
          text: `「${surged.cat.name}」较上期多花 ${maskMoney(surged.delta, hideAmounts, { compact: true })}（↑${surged.pct}%），占总支出 ${surged.cat.percent}`,
          sub: `共 ${surged.cat.count} 笔，是本期支出增长主因`,
          cta: "查流水",
          actionType: "category",
          actionValue: surged.cat.name,
        });
      } else if (surged && surged.pct <= -15) {
        pushUnique({
          id: "cat-drop",
          kind: "good",
          icon: "/icons/ui/CircleCheck.svg",
          text: `「${surged.cat.name}」较上期节省 ${maskMoney(Math.abs(surged.delta), hideAmounts, { compact: true })}（↓${Math.abs(surged.pct)}%）`,
          sub: "消费控制有效，继续保持当前节奏",
          cta: "查流水",
          actionType: "category",
          actionValue: surged.cat.name,
        });
      }
    }

    // 3. 花钱方式识别：大额集中度 vs 高频小额
    if (totalExpense > 0 && Array.isArray(topRecords) && topRecords.length >= 2) {
      const top2Sum = toFiniteNumber(topRecords[0].amount, 0) + toFiniteNumber(topRecords[1].amount, 0);
      const top2Pct = Math.round((top2Sum * 100) / totalExpense);
      if (top2Pct >= 30) {
        const restDaily = overview.dayCount > 0 ? (totalExpense - top2Sum) / overview.dayCount : 0;
        pushUnique({
          id: "large-concentration",
          kind: "info",
          icon: "/icons/ui/Zap.svg",
          text: `前 2 笔大额支出占本期 ${top2Pct}%（${maskMoney(top2Sum, hideAmounts, { compact: true })}）`,
          sub:
            restDaily > 0
              ? `扣除这两笔大额后，日常日均支出为 ${maskMoney(restDaily, hideAmounts, { compact: true })}`
              : "大额单笔是本期总额偏高的主要原因",
          cta: "看大额",
          actionType: "top-sheet",
          actionValue: "top",
        });
      }
    }

    if (items.length < 3 && categoriesList.length > 0) {
      const freqCat = categoriesList.find((cat) => {
        const count = toFiniteNumber(cat.count, 0);
        const avg = count > 0 ? toFiniteNumber(cat.amountNum, 0) / count : 0;
        return count >= 10 && avg > 0 && avg <= 60;
      });
      if (freqCat) {
        const avg = toFiniteNumber(freqCat.amountNum, 0) / Math.max(1, toFiniteNumber(freqCat.count, 1));
        pushUnique({
          id: "high-freq-small",
          kind: "info",
          icon: "/icons/ui/Flame.svg",
          text: `「${freqCat.name}」高频消费 ${freqCat.count} 笔，笔均 ${maskMoney(avg, hideAmounts, { compact: true })}`,
          sub: `累计已花 ${maskMoney(freqCat.amountNum, hideAmounts, { compact: true })}，留意小额积少成多`,
          cta: "查流水",
          actionType: "category",
          actionValue: freqCat.name,
        });
      }
    }

    // 4. 分类预算/规划建议
    if (items.length < 3 && categoriesList.length > 0) {
      const overBudgetCat = categoriesList.find((cat) => cat.budgetOver);
      if (overBudgetCat) {
        pushUnique({
          id: "cat-budget-over",
          kind: "plan",
          icon: "/icons/ui/Goal.svg",
          text: `「${overBudgetCat.name}」已超出分类预算（${overBudgetCat.budgetTag}）`,
          sub: isOwner ? "建议前往预算管理调整配额或控制后续消费" : "当前由账本所有者管理分类预算",
          cta: isOwner ? "调预算" : "查流水",
          actionType: isOwner ? "budget" : "category",
          actionValue: isOwner ? "" : overBudgetCat.name,
        });
      } else if (isOwner && mode === "month") {
        const unbudgetedTop = categoriesList.find(
          (cat) => !cat.budgetTag && toFiniteNumber(cat.rateVal, 0) >= 25
        );
        if (unbudgetedTop) {
          const suggested = roundBudgetStep(toFiniteNumber(unbudgetedTop.amountNum, 0));
          pushUnique({
            id: "plan-cat-budget",
            kind: "plan",
            icon: "/icons/ui/Goal.svg",
            text: `「${unbudgetedTop.name}」占本月支出 ${unbudgetedTop.percent}，建议设 ${maskMoney(suggested, hideAmounts, { compact: true })} 分类预算`,
            sub: "给主力消费加个上限，花钱更心里有数",
            cta: "去设置",
            actionType: "budget",
            actionValue: "",
          });
        }
      }
    }

    // 5. 兜底：最大支出总结
    if (items.length === 0 && categoriesList.length > 0) {
      const top = categoriesList[0];
      pushUnique({
        id: "top-expense",
        kind: "info",
        icon: "/icons/ui/Sparkles.svg",
        text: `本期支出最多的是「${top.name}」，共 ${maskMoney(top.amountNum, hideAmounts, { compact: true })}（占 ${top.percent}）`,
        sub: `共记录 ${top.count} 笔，点击可查看对应明细`,
        cta: "查流水",
        actionType: "category",
        actionValue: top.name,
      });
    }
    return items;
  }

  if (type === "income") {
    if (categoriesList.length > 0) {
      const top = categoriesList[0];
      pushUnique({
        id: "top-income",
        kind: "info",
        icon: "/icons/ui/TrendingUp.svg",
        text: `「${top.name}」是本期主要收入来源，占 ${top.percent}（${maskMoney(top.amountNum, hideAmounts, { compact: true })}）`,
        sub: categoriesList.length > 1 ? `其余 ${categoriesList.length - 1} 项收入合计占 ${(100 - toFiniteNumber(top.rateVal, 0)).toFixed(1)}%` : "收入结构较为集中",
        cta: "查流水",
        actionType: "category",
        actionValue: top.name,
      });
    }
    if (overview.saveRateAvailable) {
      const saveRate = toFiniteNumber(overview.saveRate, 0);
      pushUnique({
        id: "income-save-rate",
        kind: saveRate >= 20 ? "good" : "warn",
        icon: saveRate >= 20 ? "/icons/ui/CircleCheck.svg" : "/icons/ui/Goal.svg",
        text: `本期储蓄率为 ${hideAmounts ? "••••" : `${saveRate}%`}，净结余 ${maskMoney(overview.balance, hideAmounts, { compact: true })}`,
        sub: saveRate >= 20 ? "收支留存健康，可继续保持储蓄节奏" : "支出占收入比重偏高，可切换结余视角复盘",
        cta: "看结余",
        actionType: "type",
        actionValue: "balance",
      });
    }
    return items;
  }

  // balance
  const income = toFiniteNumber(overview.income, 0);
  const expense = toFiniteNumber(overview.expense, 0);
  const balance = toFiniteNumber(overview.balance, 0);
  if (income > 0 || expense > 0) {
    const saveRate = income > 0 ? Math.round((balance * 100) / income) : 0;
    pushUnique({
      id: "balance-summary",
      kind: balance >= 0 ? "good" : "warn",
      icon: balance >= 0 ? "/icons/ui/CircleCheck.svg" : "/icons/ui/TriangleAlert.svg",
      text:
        balance >= 0
          ? `本期净存下 ${maskMoney(balance, hideAmounts, { compact: true })}，储蓄率 ${hideAmounts ? "••••" : `${Math.max(0, saveRate)}%`}`
          : `本期入不敷出，净透支 ${maskMoney(Math.abs(balance), hideAmounts, { compact: true })}`,
      sub:
        comparison && comparison.enabled && comparison.balance && comparison.balance.delta !== 0
          ? `较上期${comparison.balance.delta > 0 ? "多存" : "少存"} ${maskMoney(Math.abs(comparison.balance.delta), hideAmounts, { compact: true })}`
          : "对比收入与支出构成，优化下期留存率",
      cta: "看支出",
      actionType: "type",
      actionValue: "expense",
    });
  }
  return items;
}

function buildDeepReport({
  mode,
  type,
  periodLabel = "",
  overview = {},
  comparison = {},
  comparisonBadge = {},
  categoriesList = [],
  topRecords = [],
  budgetPace = {},
  isOwner = false,
  hideAmounts = false,
} = {}) {
  const income = toFiniteNumber(overview.income, 0);
  const expense = toFiniteNumber(overview.expense, 0);
  const balance = toFiniteNumber(overview.balance, 0);
  const recordCount = toFiniteNumber(overview.recordCount, 0);
  const dayCount = Math.max(1, toFiniteNumber(overview.dayCount, 30));
  const saveRate = income > 0 ? Math.round((balance * 100) / income) : 0;
  const top2Sum =
    Array.isArray(topRecords) && topRecords.length >= 2
      ? toFiniteNumber(topRecords[0].amount, 0) + toFiniteNumber(topRecords[1].amount, 0)
      : Array.isArray(topRecords) && topRecords.length === 1
        ? toFiniteNumber(topRecords[0].amount, 0)
        : 0;
  const top2Pct = expense > 0 ? Math.round((top2Sum * 100) / expense) : 0;

  let headline = `${periodLabel || "本期"}共记 ${recordCount} 笔`;
  if (type === "income") {
    headline = `${periodLabel || "本期"}入账 ${maskMoney(income, hideAmounts, { compact: true })}，${
      income > 0 ? `储蓄率 ${hideAmounts ? "••••" : `${Math.max(0, saveRate)}%`}` : "收入结构清晰"
    }`;
  } else if (budgetPace && budgetPace.show && budgetPace.state !== "unset") {
    headline =
      budgetPace.state === "over"
        ? `本月已超支 ${budgetPace.overAmountText}，建议控制弹性消费`
        : budgetPace.state === "fast"
          ? `消费节奏偏快，月底预计支出 ${budgetPace.projectedText}`
          : `预算节奏稳健，余 ${budgetPace.remainingDays} 天日均可用 ${budgetPace.dailyAvailableText}`;
  } else if (income > 0) {
    headline = `${periodLabel || "本期"}净结余 ${maskMoney(balance, hideAmounts, { compact: true })}，储蓄率 ${hideAmounts ? "••••" : `${Math.max(0, saveRate)}%`}`;
  } else {
    headline = categoriesList[0]
      ? `支出主要集中在「${categoriesList[0].name}」（占 ${categoriesList[0].percent}）`
      : `${periodLabel || "本期"}累计支出 ${maskMoney(expense, hideAmounts, { compact: true })}`;
  }

  const totalLabel = type === "income" ? "总收入" : type === "balance" ? "净结余" : "总支出";
  const totalValue = type === "income" ? income : type === "balance" ? balance : expense;
  const avgDivisor = mode === "year" ? 12 : mode === "all" ? Math.max(1, recordCount) : dayCount;
  const avgLabel = mode === "year" ? "月均" : mode === "all" ? "笔均" : "日均";
  const avgValue = totalValue / Math.max(1, avgDivisor);

  const kpiCards = [
    {
      label: totalLabel,
      value: maskMoney(totalValue, hideAmounts, { compact: true }),
      sub: comparisonBadge && comparisonBadge.show ? comparisonBadge.text : `共 ${recordCount} 笔`,
      tone: type === "income" ? "income" : type === "balance" ? "balance" : "expense",
    },
    {
      label: `${avgLabel}${type === "income" ? "收入" : type === "balance" ? "结余" : "支出"}`,
      value: maskMoney(avgValue, hideAmounts, { compact: true }),
      sub:
        budgetPace && budgetPace.show && budgetPace.state !== "unset"
          ? `预计 ${budgetPace.projectedText}`
          : "当前周期均值",
      tone: "neutral",
    },
    income > 0
      ? {
          label: "储蓄率",
          value: hideAmounts ? "••••" : `${Math.max(0, saveRate)}%`,
          sub: `结余 ${maskMoney(balance, hideAmounts, { compact: true })}`,
          tone: balance >= 0 ? "good" : "warn",
        }
      : {
          label: "大额占比",
          value: `${top2Pct}%`,
          sub: "前 2 笔合计",
          tone: top2Pct >= 35 ? "warn" : "neutral",
        },
  ];

  // 水平堆叠条形图（Top 4 + 其余）
  const stackSegments = [];
  if (categoriesList.length > 0) {
    const top4 = categoriesList.slice(0, 4);
    let usedPct = 0;
    top4.forEach((cat) => {
      const pct = Math.max(2, Math.round(toFiniteNumber(cat.rateVal, 0) * 10) / 10);
      usedPct += pct;
      stackSegments.push({
        key: cat.key || cat.name,
        name: cat.name,
        percent: cat.percent || `${pct}%`,
        widthPct: pct,
        color: cat.color || "#F8C91C",
      });
    });
    if (categoriesList.length > 4) {
      const restPct = Math.max(0, Math.round((100 - usedPct) * 10) / 10);
      if (restPct > 0) {
        stackSegments.push({
          key: "__rest__",
          name: "其余",
          percent: `${restPct.toFixed(1)}%`,
          widthPct: restPct,
          color: "#94A3B8",
        });
      }
    }
  }

  const findings = [];
  if (categoriesList.length > 0) {
    const top = categoriesList[0];
    const prev = toFiniteNumber(top.previousAmount, 0);
    const cur = toFiniteNumber(top.amountNum, 0);
    const deltaShort =
      mode !== "all" && prev > 0 && cur !== prev
        ? ` · 较上期${cur > prev ? "↑" : "↓"}${Math.round((Math.abs(cur - prev) * 100) / prev)}%`
        : "";
    findings.push({
      id: "main-category",
      title: `主力去向 · ${top.name}`,
      metric: top.percent,
      desc: `${maskMoney(cur, hideAmounts, { compact: true })}${deltaShort}`,
      kind: "primary",
      useCategoryIcon: true,
      icon: top.icon || top.name,
      iconPath: top.iconPath || "",
      colorFamily: top.colorFamily || "",
    });
  }
  if (expense > 0 && Array.isArray(topRecords) && topRecords.length >= 2) {
    findings.push({
      id: "top2-concentration",
      title: "大额集中度",
      metric: `占 ${top2Pct}%`,
      desc: `前 2 笔单笔合计 ${maskMoney(top2Sum, hideAmounts, { compact: true })}`,
      kind: top2Pct >= 35 ? "warn" : "info",
      useCategoryIcon: false,
      icon: "/icons/ui/Zap.svg",
      iconPath: "",
      colorFamily: "",
    });
  }
  if (comparison && comparison.enabled && comparison.expense && comparison.expense.delta !== 0) {
    const d = toFiniteNumber(comparison.expense.delta, 0);
    findings.push({
      id: "mom-delta",
      title: "较上期变动",
      metric: `${d > 0 ? "多花" : "节省"} ${maskMoney(Math.abs(d), hideAmounts, { compact: true })}`,
      desc: d > 0 ? "整体支出高于上期" : "消费控制优于上期",
      kind: d > 0 ? "warn" : "good",
      useCategoryIcon: false,
      icon: d > 0 ? "/icons/ui/TrendingUp.svg" : "/icons/ui/CircleCheck.svg",
      iconPath: "",
      colorFamily: "",
    });
  }

  const budgetPlans = categoriesList.slice(0, 3).map((cat) => {
    const cur = toFiniteNumber(cat.amountNum, 0);
    const prev = toFiniteNumber(cat.previousAmount, 0);
    let suggested = roundBudgetStep(cur);
    let tag = "按期取整";
    let tagTone = "neutral";
    if (prev > 0 && cur > prev * 1.2) {
      suggested = roundBudgetStep((cur + prev) / 2);
      tag = "适度收敛";
      tagTone = "warn";
    } else if (prev > 0) {
      suggested = roundBudgetStep(Math.max(cur, (cur + prev) / 2));
      tag = "稳健参考";
      tagTone = "good";
    }
    return {
      name: cat.name,
      icon: cat.icon || cat.name,
      iconPath: cat.iconPath || "",
      colorFamily: cat.colorFamily || "",
      color: cat.color || "#F8C91C",
      currentText: maskMoney(cur, hideAmounts, { compact: true }),
      suggestedText: maskMoney(suggested, hideAmounts, { compact: true }),
      tag,
      tagTone,
    };
  });

  return {
    headline,
    kpiCards,
    stackSegments,
    findings,
    budgetPlans,
    canManageBudget: Boolean(isOwner),
  };
}

function buildTopRecordsSummary({ topRecords = [], periodTotal = 0, hideAmounts = false } = {}) {
  const list = Array.isArray(topRecords) ? topRecords : [];
  const sum = list.reduce((acc, item) => acc + toFiniteNumber(item && item.amount, 0), 0);
  const total = toFiniteNumber(periodTotal, 0);
  const sharePct = total > 0 ? Math.min(100, Math.round((sum * 100) / total)) : 0;
  return {
    count: list.length,
    sumText: maskMoney(sum, hideAmounts, { compact: true }),
    sharePct,
    barPct: Math.min(100, Math.max(list.length > 0 ? 4 : 0, sharePct)),
  };
}

function buildTrendSeries({ res = {}, mode = "month", type = "expense" } = {}) {
  const rawSeries = Array.isArray(res.trend) ? res.trend : [];
  const gran = res.trendMeta && res.trendMeta.granularity;
  const granularityLabel =
    mode === "month"
      ? "按日走势"
      : mode === "year"
        ? "按月走势"
        : gran === "year"
          ? "按年汇总"
          : gran === "month"
            ? "按月汇总"
            : "";

  let maxTrend = 1;
  let trendSum = 0;

  rawSeries.forEach((item) => {
    const val =
      type === "expense"
        ? toFiniteNumber(item.expense, 0)
        : type === "income"
          ? toFiniteNumber(item.income, 0)
          : Math.abs(toFiniteNumber(item.income, 0) - toFiniteNumber(item.expense, 0));
    if (val > maxTrend) maxTrend = val;
  });

  const bars = rawSeries.map((item, idx) => {
    let val = 0;
    let signedVal = 0;
    let isNegative = false;
    if (type === "expense") {
      val = toFiniteNumber(item.expense, 0);
      signedVal = val;
    } else if (type === "income") {
      val = toFiniteNumber(item.income, 0);
      signedVal = val;
    } else {
      const net = toFiniteNumber(item.income, 0) - toFiniteNumber(item.expense, 0);
      val = Math.abs(net);
      signedVal = net;
      isNegative = net < 0;
    }
    trendSum += signedVal;
    return {
      key: item.key || item.label || String(idx),
      label: item.label || item.key || "",
      value: signedVal,
      absValue: val,
      amount: (isNegative ? "-¥" : "¥") + val.toFixed(0),
      height: maxTrend > 0 ? Math.max(10, Math.round((val / maxTrend) * 100)) : 10,
      isNegative,
      isActive: idx === rawSeries.length - 1,
    };
  });

  const selectedIndex = Math.max(0, bars.length - 1);
  const averageVal = bars.length > 0 ? trendSum / bars.length : 0;
  const averageFormatted = (averageVal < 0 ? "-¥" : "¥") + Math.abs(averageVal).toFixed(2);

  let xLabels = [];
  if (bars.length <= 7) {
    xLabels = bars.map((bar, index) => ({ index, label: bar.label }));
  } else {
    const count = 6;
    const picked = new Set();
    for (let i = 0; i < count; i += 1) {
      const idx = Math.round((i * (bars.length - 1)) / (count - 1));
      picked.add(idx);
    }
    xLabels = Array.from(picked)
      .sort((a, b) => a - b)
      .map((index) => ({ index, label: bars[index].label }));
  }

  return {
    bars,
    selectedIndex,
    maxTrendVal: maxTrend,
    averageVal,
    averageFormatted,
    xLabels,
    granularityLabel,
  };
}

const WEEKDAY_SHORT = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function formatYmdUtc(dateObj) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseYmdUtc(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function getWeekRangeParts(anchorDateStr, todayDateStr) {
  const todayDate = parseYmdUtc(todayDateStr) || new Date(Date.UTC(2026, 11, 9));
  const todayStr = formatYmdUtc(todayDate);
  let base = parseYmdUtc(anchorDateStr) || new Date(todayDate.getTime());
  if (base.getTime() > todayDate.getTime()) {
    base = new Date(todayDate.getTime());
  }
  const weekday = base.getUTCDay();
  const monday = new Date(base.getTime());
  monday.setUTCDate(monday.getUTCDate() - ((weekday + 6) % 7));
  const sunday = new Date(monday.getTime());
  sunday.setUTCDate(sunday.getUTCDate() + 6);

  const todayWeekday = todayDate.getUTCDay();
  const currentMonday = new Date(todayDate.getTime());
  currentMonday.setUTCDate(currentMonday.getUTCDate() - ((todayWeekday + 6) % 7));
  const currentMondayStr = formatYmdUtc(currentMonday);

  const weekStart = formatYmdUtc(monday);
  const weekEnd = formatYmdUtc(sunday);
  const isCurrentWeek = weekStart === currentMondayStr;
  const canGoNext = weekStart < currentMondayStr;
  const anchor = isCurrentWeek ? todayStr : weekEnd;

  const jan1 = new Date(Date.UTC(monday.getUTCFullYear(), 0, 1));
  const dayOfYear = Math.floor((monday.getTime() - jan1.getTime()) / 86400000) + 1;
  const weekNum = Math.max(1, Math.ceil(dayOfYear / 7));
  const watermark = `W${String(weekNum).padStart(2, "0")}`;

  const startShort = `${weekStart.slice(5, 7)}.${weekStart.slice(8, 10)}`;
  const endShort = `${weekEnd.slice(5, 7)}.${weekEnd.slice(8, 10)}`;
  const displayPeriod = isCurrentWeek ? `本周 ${startShort}-${endShort}` : `${startShort}-${endShort}`;

  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(monday.getTime());
    cur.setUTCDate(cur.getUTCDate() + i);
    const date = formatYmdUtc(cur);
    days.push({
      date,
      shortDate: `${date.slice(5, 7)}.${date.slice(8, 10)}`,
      weekdayLabel: WEEKDAY_SHORT[i],
      isToday: date === todayStr,
      isFuture: date > todayStr,
    });
  }

  return {
    weekStart,
    weekEnd,
    anchor,
    displayPeriod,
    watermark,
    isCurrentWeek,
    canGoNext,
    days,
  };
}

function buildMonthCalendarGrid({ year, month, trend = [], type = "expense", todayParts, hideAmounts = false } = {}) {
  const safeYear = Number(year) || 2026;
  const safeMonth = Math.max(1, Math.min(12, Number(month) || 1));
  const daysInMonth = new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate();
  const firstDayUtc = new Date(Date.UTC(safeYear, safeMonth - 1, 1)).getUTCDay();
  const leadingEmpty = (firstDayUtc + 6) % 7;

  const todayStr =
    todayParts && todayParts.dateText
      ? todayParts.dateText
      : formatYmdUtc(new Date());

  const amountByDate = new Map();
  (Array.isArray(trend) ? trend : []).forEach((item) => {
    if (!item || !item.key) return;
    const val =
      type === "income"
        ? toFiniteNumber(item.income, 0)
        : type === "balance"
          ? toFiniteNumber(item.income, 0) - toFiniteNumber(item.expense, 0)
          : toFiniteNumber(item.expense, 0);
    amountByDate.set(String(item.key), val);
  });

  const cells = [];
  for (let i = 0; i < leadingEmpty; i += 1) {
    cells.push({ empty: true, key: `empty-${i}` });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = `${safeYear}-${String(safeMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const isToday = date === todayStr;
    const isFuture = date > todayStr;
    const amount = amountByDate.has(date) ? amountByDate.get(date) : 0;
    const hasData = Math.abs(amount) >= 0.01;
    let amountText = "-";
    if (isFuture) {
      amountText = "";
    } else if (hideAmounts) {
      amountText = hasData ? "••" : "-";
    } else if (hasData) {
      if (Math.abs(amount) >= 10000) {
        amountText = `${(amount / 10000).toFixed(1)}w`;
      } else {
        amountText = String(Math.round(amount));
      }
    }
    cells.push({
      empty: false,
      key: date,
      day: d,
      date,
      amount,
      amountText,
      hasData,
      isToday,
      isFuture,
    });
  }
  return cells;
}

function buildCategoryDelta(currentAmount, previousAmount, type = "expense", hideAmounts = false) {
  if (hideAmounts) return { text: "••••", tone: "flat" };
  const cur = toFiniteNumber(currentAmount, 0);
  const prev = toFiniteNumber(previousAmount, 0);
  const diff = cur - prev;
  if (Math.abs(diff) < 0.01) return { text: "+0.00", tone: "flat" };
  const sign = diff > 0 ? "+" : "-";
  const text = `${sign}¥${Math.abs(diff).toFixed(2)}`;
  const tone =
    type === "expense"
      ? diff > 0
        ? "up"
        : "down"
      : diff > 0
        ? "down"
        : "up";
  return { text, tone };
}

function buildSummaryTakeaway({ mode = "month", type = "expense", overview = {}, comparison = {}, categoriesList = [], hideAmounts = false } = {}) {
  const unit = mode === "week" ? "上周" : mode === "year" ? "上年" : "上月";
  const compMetric = type === "income" ? comparison.income : type === "balance" ? comparison.balance : comparison.expense;
  let periodText = "";
  let periodHighlight = "";

  if (comparison && comparison.enabled && compMetric && Math.abs(toFiniteNumber(compMetric.delta, 0)) >= 0.01) {
    const d = toFiniteNumber(compMetric.delta, 0);
    if (type === "expense") {
      periodText = d > 0 ? `较${unit}同周期支出增加` : `较${unit}同周期支出减少`;
      periodHighlight = maskMoney(Math.abs(d), hideAmounts, { compact: false });
    } else if (type === "income") {
      periodText = d > 0 ? `较${unit}同周期多收` : `较${unit}同周期少收`;
      periodHighlight = maskMoney(Math.abs(d), hideAmounts, { compact: false });
    } else {
      periodText = d > 0 ? `较${unit}多存` : `较${unit}少存`;
      periodHighlight = maskMoney(Math.abs(d), hideAmounts, { compact: false });
    }
  } else {
    const count = toFiniteNumber(overview.recordCount, 0);
    periodText = count > 0 ? `本期累计记账 ${count} 笔` : "本期暂无收支记录";
  }

  let categoryHighlight = "";
  let categoryTail = "";
  if (Array.isArray(categoriesList) && categoriesList.length > 0) {
    const top = categoriesList[0];
    categoryHighlight = top.name || "";
    categoryTail = `占比最高（${top.percent || "0%"}）`;
  }

  return {
    periodText,
    periodHighlight,
    categoryHighlight,
    categoryTail,
  };
}

function findPeakMonthIndex(trend = [], type = "expense") {
  const list = Array.isArray(trend) ? trend : [];
  if (!list.length) return 0;
  let bestIdx = list.length - 1;
  let bestVal = -Infinity;
  list.forEach((item, idx) => {
    const val =
      type === "income"
        ? toFiniteNumber(item && item.income, 0)
        : type === "balance"
          ? toFiniteNumber(item && item.income, 0) - toFiniteNumber(item && item.expense, 0)
          : toFiniteNumber(item && item.expense, 0);
    if (val > bestVal) {
      bestVal = val;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

module.exports = {
  formatYuan,
  formatCompactYuan,
  maskMoney,
  buildComparisonBadge,
  buildBudgetPace,
  buildSmartDiagnostics,
  buildDeepReport,
  buildTopRecordsSummary,
  buildTrendSeries,
  getWeekRangeParts,
  buildMonthCalendarGrid,
  buildCategoryDelta,
  buildSummaryTakeaway,
  findPeakMonthIndex,
};
