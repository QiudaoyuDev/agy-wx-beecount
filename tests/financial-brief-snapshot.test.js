const test = require("node:test");
const assert = require("node:assert/strict");
const { getBriefPeriod, buildCashflowSnapshot } = require("../cloudfunctions/yueji/shared/financial-brief-snapshot");

test("当前月同期截断至上月月底", () => {
  const period = getBriefPeriod("month", "2024-03", "2024-03-30");
  assert.deepEqual(period.comparisonRange, { start: "2024-02-01", end: "2024-03-01" });
  assert.equal(period.periodRange.end, "2024-03-31");
});
test("当前年闰日同期截断，历史月完整比较", () => {
  assert.equal(getBriefPeriod("year", "2024", "2024-02-29").comparisonRange.end, "2023-03-01");
  assert.equal(getBriefPeriod("month", "2024-02", "2024-03-30").periodRange.end, "2024-03-01");
  assert.throws(() => getBriefPeriod("month", "2024-13", "2024-03-30"));
});
test("整数分、负结余、未来账单及转账分离", () => {
  const period = getBriefPeriod("month", "2024-03", "2024-03-10");
  const snapshot = buildCashflowSnapshot(period, [
    { date: "2024-03-01", type: "income", amount: 10.01 },
    { date: "2024-03-02", type: "expense", amount: 30.03 },
    { date: "2024-03-11", type: "expense", amount: 5 },
    { date: "2024-03-03", type: "transfer", amount: 100 },
  ]);
  assert.equal(snapshot.cashflow.balanceCents, -2002);
  assert.equal(snapshot.cashflow.saveRate, -200);
  assert.equal(snapshot.cashflow.recordCount, 2);
  assert.equal(snapshot.future.expenseCents, 500);
  assert.equal(snapshot.complete.expenseCents, 3503);
  assert.equal(snapshot.comparison.expense.rate, null);
});
test("拒绝无效金额，零收入时储蓄率不可计算", () => {
  const period = getBriefPeriod("month", "2024-03", "2024-03-10");
  assert.equal(buildCashflowSnapshot(period, []).cashflow.saveRate, null);
  assert.throws(() => buildCashflowSnapshot(period, [{ date: "2024-03-01", type: "expense", amount: -1 }]));
});

test("八大指标按稳定身份统计，历史预算不使用当前设置", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const period = getBriefPeriod("month", "2024-03", "2024-04-10");
  const rows = [
    { date: "2024-02-01", type: "expense", amount: 100, categoryId: "old" },
    { date: "2024-03-01", type: "expense", amount: 200, categoryId: "new", familyAttribution: { consumerKind: "public" } },
    { date: "2024-03-02", type: "income", amount: 300, categoryId: "salary" },
  ];
  const result = buildFinancialMetrics(period, rows, { type: "shared", budgetEnabled: true, monthlyBudget: 1000 }, "2024-04-10");
  assert.equal(result.categoryDrivers.find(x => x.key === "expense:old").deltaCents, -10000);
  assert.equal(result.budget.status, "historical_unavailable");
  assert.equal(result.family.consumerKinds.find(x => x.key === "public").amountCents, 20000);
  assert.equal(result.spendingBehavior.topRecordShare, 1);
  assert.equal(result.incomeStability.sourceShare, 1);
});

test("模型仅能选择允许的发现与建议，虚构事实回退规则简报", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const { buildBriefCandidates, resolveBrief } = require("../cloudfunctions/yueji/shared/financial-brief-evidence");
  const period = getBriefPeriod("month", "2024-03", "2024-03-10");
  const snapshot = buildFinancialMetrics(period, [{ date: "2024-03-01", type: "expense", amount: 200, accountId: "account", accountScope: "ledger" }]);
  const candidates = buildBriefCandidates(snapshot, "expense");
  assert.equal(resolveBrief(candidates, { findingIds: ["fake"], actionIds: [] }).generationSource, "rules");
  assert.equal(resolveBrief(candidates, { findingIds: ["cashflow.deficit"], actionIds: [], summary: "虚构金额" }).generationSource, "rules");
  assert.equal(resolveBrief(candidates, { findingIds: ["cashflow.deficit"], actionIds: ["review.cashflow"] }).generationSource, "ai");
});

test("简报事务保存、缓存复用、版本变化拒绝覆盖", async () => {
  const { createBriefStore } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const ledger = { _id: "ledger", syncRevision: 1, ownerOpenid: "owner" };
  const docs = new Map();
  const replaceField = Symbol("CloudBase command.set");
  const db = { command: { set: value => ({ [replaceField]: value }) }, runTransaction: async fn => fn({
    collection: name => ({ doc: id => ({
      get: async () => ({ data: name === "ledgers" ? { ...ledger } : docs.get(id) }),
      set: async ({ data }) => docs.set(id, data),
      update: async ({ data }) => {
        const previous = docs.get(id);
        const state = data.generationState;
        if (state && replaceField in state) {
          docs.set(id, { ...previous, generationState: state[replaceField] });
        } else {
          if (state && previous.generationState === null) {
            throw new Error("Cannot create field 'expiresAt' in element {generationState: null}");
          }
          docs.set(id, { ...previous, ...data });
        }
      },
    }) }),
  }) };
  const store = createBriefStore({ db, getLedgerRole: (who, l) => who === l.ownerOpenid ? "owner" : "readonly" });
  const data = { mode: "month", anchor: "2024-03", type: "expense" };
  const today = "2024-03-10";
  const load = async () => ({ ...buildFinancialMetrics(getBriefPeriod(data.mode,data.anchor,today),
    Array.from({length: 5}, () => ({ date: "2024-03-01", type: "expense", amount: 1, accountId: "a", accountScope: "ledger" }))), syncRevision: ledger.syncRevision });
  const first = await store.generate("owner", { ...ledger }, data, today, load, async () => { throw new Error("model unavailable"); });
  assert.equal(first.generationSource, "rules");
  assert.equal(first.evidenceSnapshot.cashflow.expenseCents, 500);
  assert.equal(docs.size, 1);
  const cached = await store.generate("owner", { ...ledger }, data, today, async () => { throw new Error("cache missed"); });
  assert.equal(cached.generatedAt, first.generatedAt);
  ledger.syncRevision = 2;
  await assert.rejects(store.generate("owner", { ...ledger }, { ...data, tone: "concise" }, today, load, async () => {
    ledger.syncRevision = 3;
    return {};
  }), { code: "ANALYSIS_SNAPSHOT_CHANGED" });
  assert.equal([...docs.values()][0].generatedAt, first.generatedAt);
  assert.equal([...docs.values()][0].generationState, null);
  const retry = await store.generate("owner", { ...ledger }, { ...data, topicVersion: 1 }, today, load);
  assert.equal(retry.syncRevision, 3);
  assert.equal(retry.topicVersion, 1);
  assert.equal([...docs.values()][0].generationState, null);
  assert.equal(docs.size, 1);
});

test("年度及分类预算、历史快照复用与未来账单口径", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const rows = [
    { date: "2024-01-01", type: "expense", amount: 120, categoryId: "food" },
    { date: "2024-03-11", type: "expense", amount: 50, categoryId: "food" },
  ];
  const ledger = { annualBudgetEnabled: true, annualBudget: 100, categoryBudgets: [{ categoryId: "food", monthlyBudget: 10 }] };
  const current = buildFinancialMetrics(getBriefPeriod("year", "2024", "2024-03-10"), rows, ledger, "2024-03-10");
  assert.equal(current.budget.status, "exceeded");
  assert.equal(current.budget.categories[0].source, "monthly_times_12");
  assert.equal(current.budget.categories[0].status, "exhausted");
  assert.equal(current.budget.remainingDailyCents, 0);
  assert.equal(current.future.expenseCents, 5000);
  const old = buildFinancialMetrics(getBriefPeriod("year", "2024", "2025-01-01"), rows,
    { annualBudgetEnabled: true, annualBudget: 900 }, "2025-01-01", { ...current.budget, settingsAsOf: current.asOf });
  assert.equal(old.budget.source, "saved_snapshot");
  assert.equal(old.budget.amountCents, 10000);
  assert.equal(old.budget.usedCents, 17000);
  assert.equal(old.budget.remainingDailyCents, null);
});

test("八类详情均从保存的快照生成且同名账户各自精确筛选", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const { buildFinancialBriefSections } = require("../miniprogram/utils/financial-brief-view");
  const period = getBriefPeriod("month", "2024-03", "2024-03-10");
  const rows = [
    { date: "2024-03-01", type: "expense", amount: 1, accountId: "a", accountScope: "personal", accountOwnerOpenid: "member-1", account: "钱包" },
    { date: "2024-03-02", type: "expense", amount: 2, accountId: "a", accountScope: "ledger", account: "钱包" },
  ];
  const snapshot = buildFinancialMetrics(period, rows, { type: "shared" });
  const sections = buildFinancialBriefSections({ evidenceSnapshot: snapshot, generationSource: "rules" });
  assert.equal(sections.length, 8);
  const accounts = sections.find(x => x.id === "spending").rows.filter(x => x.filter && x.filter.accountId);
  assert.equal(accounts.length, 2);
  assert.deepEqual(accounts.map(x => x.filter.accountScope).sort(), ["ledger", "personal"]);
  assert.equal(sections.find(x => x.id === "cashflow").rows.find(x => x.label === "净结余").value, "¥-3.00");
  assert.deepEqual(buildFinancialBriefSections({ headline: "旧简报" }), []);
});

test("简报快照视图生成三列 KPI、储蓄率与预算进度条及维度摘要元信息", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const { buildFinancialBriefSections, buildFinancialBriefSnapshotView } = require("../miniprogram/utils/financial-brief-view");
  const period = getBriefPeriod("month", "2024-03", "2024-03-15");
  const rows = [
    { date: "2024-02-01", type: "expense", amount: 100, categoryId: "food" },
    { date: "2024-03-01", type: "income", amount: 1000, categoryId: "salary" },
    { date: "2024-03-02", type: "expense", amount: 400, categoryId: "food" },
  ];
  const snapshot = buildFinancialMetrics(period, rows, { type: "personal", budgetEnabled: true, monthlyBudget: 500 }, "2024-03-15");
  const snapView = buildFinancialBriefSnapshotView({ evidenceSnapshot: snapshot });
  assert.equal(snapView.snapshot.length, 3);
  assert.equal(snapView.snapshot[0].tone, "income");
  assert.equal(snapView.snapshot[1].tone, "expense");
  assert.equal(snapView.snapshot[2].tone, "positive");
  assert.match(snapView.snapshot[1].deltaText, /^较上期 \+300\.0%$/);
  assert.equal(snapView.meters.length, 2);
  assert.equal(snapView.meters[0].id, "savings");
  assert.equal(snapView.meters[0].valueText, "60.0%");
  assert.equal(snapView.meters[1].id, "budget");
  assert.equal(snapView.meters[1].statusText, "使用偏快");
  assert.equal(snapView.meters[1].barPct, 80);
  assert.deepEqual(buildFinancialBriefSnapshotView({ headline: "旧简报" }), { snapshot: [], meters: [] });

  const sections = buildFinancialBriefSections({ evidenceSnapshot: snapshot, generationSource: "ai" });
  assert.equal(sections.length, 7);
  const cashflow = sections.find(x => x.id === "cashflow");
  assert.equal(cashflow.summary, "储蓄率 60.0%");
  assert.equal(cashflow.rows[0].groupLabel, "本期现金流");
  const budgetSec = sections.find(x => x.id === "budget");
  assert.equal(budgetSec.badgeText, "使用偏快");
  assert.equal(budgetSec.rows.find(x => x.label === "使用率").barPct, 80);
});

test("在途租约阻止重复生成，权限撤销时原子保存被拒绝", async () => {
  const { createBriefStore } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const ledger = { _id: "l", ownerOpenid: "owner", syncRevision: 1 };
  const documents = new Map();
  let queue = Promise.resolve();
  const db = { command: { set: value => value }, runTransaction(fn) {
    const result = queue.then(() => fn({ collection: name => ({ doc: id => ({
      get: async () => ({ data: name === "ledgers" ? { ...ledger } : documents.get(id) }),
      set: async ({ data }) => documents.set(id, data),
      update: async ({ data }) => documents.set(id, { ...documents.get(id), ...data }),
    }) }) }));
    queue = result.catch(() => {});
    return result;
  } };
  const store = createBriefStore({ db, getLedgerRole: (who, l) => who === l.ownerOpenid ? "owner" : "readonly" });
  const data = { mode: "month", anchor: "2024-03", type: "income" };
  const today = "2024-03-10";
  const snapshot = { ...buildFinancialMetrics(getBriefPeriod(data.mode, data.anchor, today),
    Array.from({ length: 5 }, () => ({ date: "2024-03-01", type: "income", amount: 1 }))), syncRevision: 1 };
  let entered;
  const modelStarted = new Promise(resolve => { entered = resolve; });
  let finish;
  const first = store.generate("owner", { ...ledger }, data, today, async () => snapshot, async () => {
    entered();
    return new Promise(resolve => { finish = resolve; });
  });
  await modelStarted;
  await assert.rejects(store.generate("owner", { ...ledger }, data, today, async () => snapshot), { code: "BRIEF_GENERATING" });
  ledger.ownerOpenid = "new-owner";
  finish({ parsed: { findingIds: ["cashflow.total"], actionIds: [] } });
  await assert.rejects(first, { code: "READONLY_LEDGER" });
  assert.equal([...documents.values()][0].headline, undefined);
  assert.equal([...documents.values()][0].generationState, null);
});

test("新增确定性指标：周期支出、分类异常、剩余日均可花、连续记账与正向证据", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const { buildBriefCandidates } = require("../cloudfunctions/yueji/shared/financial-brief-evidence");
  const period = getBriefPeriod("month", "2024-06", "2024-06-15");
  const rows = [
    // 近6个月历史完整月：餐饮每月100，房租每月1000（周期支出），6月餐饮暴涨到400（异常），收入10000
    { date: "2024-01-05", type: "expense", amount: 100, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-02-05", type: "expense", amount: 100, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-03-05", type: "expense", amount: 100, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-04-05", type: "expense", amount: 100, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-04-10", type: "expense", amount: 1000, categoryId: "rent", categoryName: "房租" },
    { date: "2024-05-05", type: "expense", amount: 100, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-05-10", type: "expense", amount: 1020, categoryId: "rent", categoryName: "房租" },
    { date: "2024-05-12", type: "expense", amount: 5000, categoryId: "travel", categoryName: "旅行" },
    { date: "2024-06-09", type: "expense", amount: 400, categoryId: "food", categoryName: "餐饮" },
    { date: "2024-06-10", type: "expense", amount: 980, categoryId: "rent", categoryName: "房租" },
    { date: "2024-06-11", type: "income", amount: 10000, categoryId: "salary", categoryName: "工资" },
    { date: "2024-06-12", type: "expense", amount: 10, categoryId: "coffee", categoryName: "饮品" },
    { date: "2024-06-13", type: "expense", amount: 10, categoryId: "coffee", categoryName: "饮品" },
    { date: "2024-06-14", type: "expense", amount: 10, categoryId: "coffee", categoryName: "饮品" },
    { date: "2024-06-15", type: "expense", amount: 10, categoryId: "coffee", categoryName: "饮品" },
  ];
  const snapshot = buildFinancialMetrics(period, rows, { type: "personal", budgetEnabled: true, monthlyBudget: 5000 }, "2024-06-15");
  assert.equal(snapshot.recurring.length, 1);
  assert.equal(snapshot.recurring[0].name, "房租");
  assert.equal(snapshot.recurringTotalCents, 100000);
  assert.equal(snapshot.anomalies.length, 1);
  assert.equal(snapshot.anomalies[0].name, "餐饮");
  assert.equal(snapshot.anomalies[0].deltaCents, 30000);
  assert.equal(snapshot.safeDaily.source, "budget");
  assert.equal(snapshot.safeDaily.remainingDays, 15);
  assert.equal(snapshot.streak.days, 7);

  // 无预算时回退近3月中位支出推算 safeDaily
  const noBudgetSnapshot = buildFinancialMetrics(period, rows, { type: "personal", budgetEnabled: false }, "2024-06-15");
  assert.equal(noBudgetSnapshot.safeDaily.source, "recent_median");
  assert.ok(noBudgetSnapshot.safeDaily.amountCents >= 0);

  const candidates = buildBriefCandidates(snapshot, "all");
  const ids = candidates.findings.map(f => f.findingId);
  assert.ok(ids.includes("cashflow.positive"));
  assert.ok(ids.includes("expense.down"));
  assert.ok(ids.includes("budget.healthy"));
  assert.ok(ids.includes("streak.record"));
  assert.ok(ids.includes("recurring.detected"));
  assert.ok(ids.includes("anomaly.category"));
  assert.ok(ids.includes("forecast.safeDaily"));
  assert.equal(candidates.findings.find(f => f.findingId === "cashflow.positive").tone, "positive");
  assert.equal(candidates.findings.find(f => f.findingId === "budget.healthy").tone, "positive");
});

test("占位符叙述校验器：合法替换通过，裸数字/未选占位符/超长/违规词/成员攻击均回退规则", () => {
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
  const { buildBriefCandidates, resolveBrief } = require("../cloudfunctions/yueji/shared/financial-brief-evidence");
  const period = getBriefPeriod("month", "2024-06", "2024-06-15");
  const rows = [
    { date: "2024-05-01", type: "income", amount: 10000, categoryId: "salary", categoryName: "工资", accountId: "a", accountScope: "ledger", incomeOwnerOpenid: "u1" },
    { date: "2024-05-01", type: "expense", amount: 500, categoryId: "food", categoryName: "餐饮", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
    { date: "2024-06-01", type: "income", amount: 10000, categoryId: "salary", categoryName: "工资", accountId: "a", accountScope: "ledger", incomeOwnerOpenid: "u1" },
    { date: "2024-06-02", type: "expense", amount: 200, categoryId: "food", categoryName: "餐饮", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
    { date: "2024-06-03", type: "expense", amount: 50, categoryId: "traffic", categoryName: "交通", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
    { date: "2024-06-04", type: "expense", amount: 50, categoryId: "traffic", categoryName: "交通", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
    { date: "2024-06-05", type: "expense", amount: 50, categoryId: "traffic", categoryName: "交通", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
    { date: "2024-06-06", type: "expense", amount: 50, categoryId: "traffic", categoryName: "交通", accountId: "a", accountScope: "ledger", familyAttribution: { consumerKind: "public", payerOpenid: "u1" } },
  ];
  const snapshot = buildFinancialMetrics(period, rows, { type: "shared", budgetEnabled: true, monthlyBudget: 5000 }, "2024-06-15");
  const candidates = buildBriefCandidates(snapshot, "all");

  // 合法占位符替换（含 .name 服务端回填）
  const valid = resolveBrief(candidates, {
    findingIds: ["cashflow.positive", "category.driver", "budget.healthy"],
    actionIds: ["budget.keep"],
    headline: "本月{{category.driver.name}}减少{{category.driver.delta}}",
    summary: "截至{{asOf}}，储蓄率{{cashflow.positive.saveRate}}，净结余{{cashflow.positive.balance}}，预算进度{{budget.healthy.usage}}。",
  }, { tone: "gentle" });
  assert.equal(valid.generationSource, "ai");
  assert.match(valid.headline, /餐饮/);
  assert.match(valid.summary, /2024-06-15/);

  // 裸数字或金额符号回退
  const rawNum = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: [],
    headline: "本月储蓄率96%很不错",
    summary: "截至{{asOf}}，储蓄率{{cashflow.positive.saveRate}}，净结余{{cashflow.positive.balance}}。",
  });
  assert.equal(rawNum.generationSource, "rules");

  // 使用未选 finding 的占位符回退
  const unselectedPh = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: [],
    headline: "储蓄率{{cashflow.positive.saveRate}}很健康",
    summary: "截至{{asOf}}，{{category.driver.name}}变化明显。",
  });
  assert.equal(unselectedPh.generationSource, "rules");

  // 标题超长(>28字)回退
  const tooLong = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: [],
    headline: "这是一段非常非常非常非常非常非常非常长的一句话用来测试长度上限",
    summary: "截至{{asOf}}，储蓄率{{cashflow.positive.saveRate}}，净结余{{cashflow.positive.balance}}。",
  });
  assert.equal(tooLong.generationSource, "rules");

  // 金融合规拦截（推荐基金/借贷）
  const forbidden = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: [],
    headline: "储蓄率{{cashflow.positive.saveRate}}很健康",
    summary: "截至{{asOf}}，建议拿结余{{cashflow.positive.balance}}去买基金定投。",
  });
  assert.equal(forbidden.generationSource, "rules");

  // 共享账本 sharp 语气攻击成员拦截
  const sharpShared = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: [],
    headline: "储蓄率{{cashflow.positive.saveRate}}很健康",
    summary: "截至{{asOf}}，家人乱花钱但储蓄率还有{{cashflow.positive.saveRate}}。",
  }, { tone: "sharp" });
  assert.equal(sharpShared.generationSource, "rules");

  // actionIds 未对应已选 finding 回退
  const unlinkedAction = resolveBrief(candidates, {
    findingIds: ["cashflow.positive"],
    actionIds: ["budget.keep"],
    headline: "储蓄率{{cashflow.positive.saveRate}}很健康",
    summary: "截至{{asOf}}，储蓄率{{cashflow.positive.saveRate}}，净结余{{cashflow.positive.balance}}。",
  });
  assert.equal(unlinkedAction.generationSource, "rules");
});

test("指纹过期与无变化复用：跨天不标过期，数据不变不调模型，三视角共用同一文档", async () => {
  const { identity, stale, createBriefStore } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");

  // 三视角命中同一文档 ID
  const idExpense = identity("l1", { mode: "month", anchor: "2024-03", type: "expense" }, "2024-03-10").id;
  const idIncome = identity("l1", { mode: "month", anchor: "2024-03", type: "income" }, "2024-03-10").id;
  const idBalance = identity("l1", { mode: "month", anchor: "2024-03", type: "balance" }, "2024-03-10").id;
  assert.equal(idExpense, idIncome);
  assert.equal(idIncome, idBalance);

  const ledger = { _id: "l1", syncRevision: 1, ownerOpenid: "owner" };
  const docs = new Map();
  const db = {
    command: { set: value => value },
    runTransaction: async fn => fn({
      collection: name => ({
        doc: id => ({
          get: async () => ({ data: name === "ledgers" ? { ...ledger } : docs.get(id) }),
          set: async ({ data }) => docs.set(id, data),
          update: async ({ data }) => docs.set(id, { ...docs.get(id), ...data }),
        }),
      }),
    }),
  };
  const store = createBriefStore({ db, getLedgerRole: (who, l) => who === l.ownerOpenid ? "owner" : "readonly" });
  const rows = Array.from({ length: 5 }, () => ({ date: "2024-03-01", type: "expense", amount: 10, accountId: "a", accountScope: "ledger" }));
  let modelCalls = 0;
  const choose = async () => {
    modelCalls += 1;
    return { parsed: { findingIds: ["cashflow.total"], actionIds: [] }, model: "test-model" };
  };
  const loadFor = day => async () => ({
    ...buildFinancialMetrics(getBriefPeriod("month", "2024-03", day), rows, ledger, day),
    syncRevision: ledger.syncRevision,
  });

  const first = await store.generate("owner", { ...ledger }, { mode: "month", anchor: "2024-03", type: "all", tone: "gentle" }, "2024-03-10", loadFor("2024-03-10"), choose);
  assert.equal(modelCalls, 1);
  // 跨天但 syncRevision 未变：不标 isStale
  assert.equal(stale(first, ledger, getBriefPeriod("month", "2024-03", "2024-03-11")), false);

  // 其他月份记账导致 syncRevision 变 2，但本月数据指纹未变：刷新直接复用且不调用模型
  ledger.syncRevision = 2;
  const reused = await store.generate("owner", { ...ledger }, { mode: "month", anchor: "2024-03", type: "all", tone: "gentle", force: true }, "2024-03-11", loadFor("2024-03-11"), choose);
  assert.equal(modelCalls, 1);
  assert.equal(reused.generatedAt, first.generatedAt);
  assert.equal(reused.syncRevision, 2);

  // 切换 tone 时指纹变化，重新调用模型
  const sharp = await store.generate("owner", { ...ledger }, { mode: "month", anchor: "2024-03", type: "all", tone: "sharp", force: true }, "2024-03-11", loadFor("2024-03-11"), choose);
  assert.equal(modelCalls, 2);
  assert.equal(sharp.tone, "sharp");
});
