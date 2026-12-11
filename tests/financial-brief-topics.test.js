const test = require("node:test");
const assert = require("node:assert/strict");
const { getBriefPeriod } = require("../cloudfunctions/yueji/shared/financial-brief-snapshot");
const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");
const { buildBriefTopics } = require("../cloudfunctions/yueji/shared/financial-brief-topics");

const today = "2026-12-15";
const period = getBriefPeriod("month", "2026-12", today);
function rows(month, amounts, categoryId = "food") {
  return amounts.map((amount, index) => ({
    _id: month + categoryId + index, type: "expense", amount, categoryId,
    categoryName: "外食", date: month + "-" + String(index + 1).padStart(2, "0"),
  }));
}

test("外食的频次差额和同源分类预算风险进入同一个主题", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-11", Array(8).fill(100)),
    ...rows("2026-12", Array(12).fill(100)),
  ], { budgetEnabled: true, monthlyBudget: 1100, categoryBudgets: [{ categoryId: "food", monthlyBudget: 1100 }] }, today);
  const view = buildBriefTopics(snapshot);
  const main = view.topics[0];
  assert.equal(main.reasonCode, "frequency");
  assert.equal(main.evidence.frequencyCents, 40000);
  assert.equal(main.evidence.averageEffectCents, 0);
  assert.equal(main.evidence.budget.remainingCents, -10000);
  assert.equal(main.actions[0].categoryId, "food");
  assert.equal(view.topics.filter(topic => topic.reasonCode === "budget").length, 0);
});

test("单笔支出剔除后变化缩小，证据可定位到具体账单", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-11", [100, 100, 100, 100, 100]),
    ...rows("2026-12", [100, 100, 100, 100, 600]),
  ], {}, today);
  const main = buildBriefTopics(snapshot).topics[0];
  assert.equal(main.reasonCode, "one_off");
  assert.equal(main.evidence.withoutRecordDeltaCents, -10000);
  assert.equal(main.actions[0].recordId, "2026-12food4");
});

test("区分缺样本与平稳，无法确认的疑似周期支出不会变成订阅", () => {
  const sparse = buildFinancialMetrics(period, rows("2026-12", [40]), {}, today);
  assert.equal(buildBriefTopics(sparse).status, "insufficient");
  const steady = buildFinancialMetrics(period, [
    ...rows("2026-10", [20, 20, 20, 20, 20]),
    ...rows("2026-11", [20, 20, 20, 20, 20]),
    ...rows("2026-12", [20, 20, 20, 20, 20]),
  ], {}, today);
  const view = buildBriefTopics(steady);
  assert.equal(view.status, "quiet");
  assert.deepEqual(view.topics, []);
});

const { buildTopicModelInput, applyTopicModelChoice } = require("../cloudfunctions/yueji/shared/financial-brief-topics");
const { prioritizeFinancialBriefWithGemini } = require("../cloudfunctions/yueji/shared/gemini-client");

test("Gemini 只接收脱敏汇总，校验主题排名、原因和实际动作", async () => {
  const report = { status: "ready", topics: [
    { key: "category:expense:personal-category-id", title: "私密分类", reasonCode: "frequency",
      direction: "up", evidence: { deltaCents: 40000, frequencyCents: 40000, averageEffectCents: 0 },
      actions: [{ kind: "category", categoryId: "personal-category-id" }] },
    { key: "budget", reasonCode: "budget", evidence: { budget: { status: "exceeded", remainingCents: -40000 } },
      actions: [{ kind: "budget" }] },
  ] };
  assert.equal(buildTopicModelInput(report, [], "gentle"), null);
  const input = buildTopicModelInput(report, ["budget"], "gentle");
  const choice = { order: [2, 1], priority: "check_budget", action: 1 };
  const result = await prioritizeFinancialBriefWithGemini(input, 1000, { interactions: {
    create: async request => {
      assert.equal(request.store, false);
      assert.doesNotMatch(request.input, /personal-category-id|私密分类/);
      return { output_text: JSON.stringify(choice) };
    },
  } });
  const ai = applyTopicModelChoice(report, result.parsed, input);
  assert.equal(ai.source, "ai");
  assert.equal(ai.topics[0].reasonCode, "budget");
  assert.match(ai.topics[0].priorityReason, /预算余量/);
  assert.equal(applyTopicModelChoice(report, { ...choice, action: 9 }, input).source, "rules");
  assert.equal(applyTopicModelChoice(report, { ...choice, priority: "confirm_large_record" }, input).source, "rules");
  assert.equal(applyTopicModelChoice(report, { ...choice, order: [1, 1] }, input).source, "rules");
  assert.equal(applyTopicModelChoice(report, { ...choice, summary: "任意文字" }, input).source, "rules");
});

test("受控追问基于同一快照，金额可按频次和预算复算", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-11", Array(8).fill(100)),
    ...rows("2026-12", Array(12).fill(100)),
  ], { budgetEnabled: true, monthlyBudget: 1100, categoryBudgets: [{ categoryId: "food", monthlyBudget: 1100 }] }, today);
  const [topic] = buildBriefTopics(snapshot).topics;
  const answers = Object.fromEntries(topic.questions.map(question => [question.id, question.answer]));
  assert.match(answers.why, /¥400\.00/);
  assert.match(answers["frequency-scenario"], /假设.*¥200\.00/);
  assert.match(answers["budget-gap"], /超过预算 ¥100\.00/);
  assert.equal(answers.without, undefined);
});

test("盲评样本覆盖三类主要归因及有无模型可选项", () => {
  const { buildCases } = require("../tools/financial-brief-blind-review");
  const cases = buildCases();
  assert.equal(cases.length, 30);
  assert.equal(new Set(cases.map(item => item.id)).size, 30);
  assert.deepEqual([...new Set(cases.map(item => item.group))], ["frequency", "average", "one_off"]);
  assert.ok(cases.some(item => item.input));
  assert.ok(cases.some(item => !item.input));
  for (const item of cases) assert.ok(item.report.topics.some(topic => topic.reasonCode === item.group), item.id);
});

test("主题简报事务保存模型回退，保留旧客户端字段和既有文档身份", async t => {
  const { createBriefStore, identity, publicBrief } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const priorSetting = process.env.FINANCIAL_BRIEF_AI_SCENARIOS;
  process.env.FINANCIAL_BRIEF_AI_SCENARIOS = "frequency";
  t.after(() => {
    if (priorSetting === undefined) delete process.env.FINANCIAL_BRIEF_AI_SCENARIOS;
    else process.env.FINANCIAL_BRIEF_AI_SCENARIOS = priorSetting;
  });
  const selected = { _id: "ledger-test", syncRevision: 1 };
  let saved;
  let storedId;
  let modelCalls = 0;
  const collection = name => ({ doc(id) {
    if (name === "ledgers") return { get: async () => ({ data: selected }) };
    storedId = id;
    return {
      get: async () => ({ data: saved }),
      set: async ({ data }) => { saved = data; },
      update: async ({ data }) => { saved = { ...saved, ...data }; },
    };
  } });
  const store = createBriefStore({ db: { command: { set: value => value }, runTransaction: fn => fn({ collection }) }, getLedgerRole: () => "owner",
    prioritizeTopics: async () => { modelCalls++; throw new Error("mock outage"); },
  });
  const records = [
    ...rows("2026-11", Array(8).fill(100)),
    ...rows("2026-12", Array(12).fill(100)),
    ...["2026-10", "2026-11", "2026-12"].flatMap(month => rows(month, [80], "utility")),
  ];
  const snapshot = { ...buildFinancialMetrics(period, records, {}, today), syncRevision: selected.syncRevision };
  const ctx = { mode: "month", anchor: "2026-12", type: "all", topicVersion: 1 };
  const make = () => store.generate("member-test", selected, ctx, today, async () => snapshot,
    async () => assert.fail("主题版不调用旧模型生成器"));
  const result = await make();
  assert.equal(modelCalls, 1);
  assert.equal(result.topicReport.source, "rules");
  assert.ok(result.headline);
  assert.ok(Array.isArray(result.highlights));
  assert.equal(storedId, identity(selected._id, { ...ctx, type: "expense" }, today).id);
  assert.equal(publicBrief(saved, selected, period).topicReport.topics[0].reasonCode, "frequency");
  await make();
  assert.equal(modelCalls, 1);
});

test("账本只有支出且没有同期收入参照，简报不会把零收入当成重点", () => {
  const snapshot = buildFinancialMetrics(period, rows("2026-12", [20, 30, 40, 50, 60]), {}, today);
  const report = buildBriefTopics(snapshot);
  assert.equal(report.status, "ready");
  assert.equal(report.topics.some(t => t.reasonCode === "missing_income"), false);
});

test("本月稍后有收入账单时提示截至日口径，并定位未来收入", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-12", [20, 30, 40, 50, 60]),
    { _id: "pay-future", date: "2026-12-20", type: "income", amount: 3000, categoryId: "pay" },
    { _id: "pay-prior", date: "2026-11-12", type: "income", amount: 3000, categoryId: "pay" },
  ], {}, today);
  const topics = buildBriefTopics(snapshot).topics;
  assert.equal(topics[0].reasonCode, "future_income");
  assert.match(topics[0].explanation, /2026-12-15/);
  assert.equal(topics[0].actions[0].type, "income");
  assert.deepEqual(topics[0].actions[0].range, { start: "2026-12-16", end: "2027-01-01" });
});

test("只有上期同期有收入证据时提醒变化，入口定位收入明细", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-11", [20, 30, 40, 50, 60]),
    ...rows("2026-12", [20, 30, 40, 50, 60]),
    { _id: "pay-prior", date: "2026-11-12", type: "income", amount: 3000, categoryId: "pay" },
  ], {}, today);
  const topics = buildBriefTopics(snapshot).topics;
  assert.equal(topics.length, 1);
  assert.equal(topics[0].reasonCode, "missing_income");
  assert.match(topics[0].explanation, /¥3000\.00/);
  assert.equal(topics[0].actions[0].type, "income");
  assert.deepEqual(topics[0].actions[1].range, period.comparisonRange);
});

test("账单日期等于简报截至日时，收入计入本期", () => {
  const snapshot = buildFinancialMetrics(period, [
    ...rows("2026-12", [20, 30, 40, 50, 60]),
    { _id: "pay-today", date: today, type: "income", amount: 3000, categoryId: "pay" },
  ], {}, today);
  assert.equal(snapshot.cashflow.incomeCount, 1);
  assert.equal(snapshot.cashflow.incomeCents, 300000);
  assert.equal(buildBriefTopics(snapshot).topics.some(topic => /income$/.test(topic.reasonCode)), false);
});

const { buildAiBriefPayload, sanitizeNote } = require("../cloudfunctions/yueji/shared/financial-brief-ai-payload");
const { normalizeAiTopicReport } = require("../cloudfunctions/yueji/shared/financial-brief-store");

test("sanitizeNote 与 buildAiBriefPayload 脱敏手机号/卡号/邮箱及家庭成员身份", () => {
  const masked = sanitizeNote("  联系13812345678 卡号6222021234567890123 邮箱alice@example.com 买菜支出记录超长截断测试  ");
  assert.doesNotMatch(masked, /13812345678|6222021234567890123|alice@example\.com/);
  assert.ok(masked.length <= 25);

  const sharedRecords = [
    {
      _id: "r1", type: "expense", amount: 180, categoryId: "food", categoryName: "餐饮",
      date: "2026-12-02", note: "13900001111 外卖", accountId: "acc-secret-1",
      familyAttribution: { payerOpenid: "openid-alice", consumerKind: "personal", consumerOpenid: "openid-alice" },
    },
    {
      _id: "r2", type: "expense", amount: 320, categoryId: "home", categoryName: "居家",
      date: "2026-12-05", note: "订单6222021234567890 水电费", accountId: "acc-secret-2",
      familyAttribution: { payerOpenid: "openid-bob", consumerKind: "public" },
    },
  ];
  const sharedLedger = { _id: "l-shared", type: "shared", budgetEnabled: true, monthlyBudget: 1000 };
  const snap = buildFinancialMetrics(period, sharedRecords, sharedLedger, today);
  const { payload, actionMap } = buildAiBriefPayload({ snapshot: snap, records: sharedRecords, ledger: sharedLedger, tone: "gentle" });

  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(serialized, /openid-alice|openid-bob|acc-secret|13900001111|6222021234567890/);
  assert.equal(payload.isSharedLedger, true);
  assert.equal(payload.cashflow.expenseYuan, 500);
  assert.ok(payload.sampledRecords.some(r => r.consumerKind === "成员A" || r.consumerKind === "public"));
  assert.ok(actionMap.budget_main && actionMap.budget_main.kind === "budget");
  assert.ok(actionMap.rec_0 && actionMap.rec_0.kind === "record");
});

test("buildAiBriefPayload 月度超 120 笔抽样去重与年度 12 月明细抽样", () => {
  const manyMonthRecords = Array.from({ length: 140 }, (_, i) => ({
    _id: "m" + i, type: "expense", amount: i === 0 ? 999 : 15,
    categoryId: i % 2 === 0 ? "food" : "coffee",
    categoryName: i % 2 === 0 ? "餐饮" : "咖啡",
    date: "2026-12-" + String((i % 15) + 1).padStart(2, "0"),
    note: i % 2 === 0 ? "午餐" : "拿铁",
  }));
  const monthSnap = buildFinancialMetrics(period, manyMonthRecords, {}, today);
  const monthPack = buildAiBriefPayload({ snapshot: monthSnap, records: manyMonthRecords, ledger: {}, tone: "concise" });
  assert.ok(monthPack.payload.sampledRecords.length <= 65);
  assert.ok(monthPack.payload.highFrequencyItems.length > 0);
  assert.equal(new Set(monthPack.payload.sampledRecords.map(r => r.id)).size, monthPack.payload.sampledRecords.length);

  const yearPeriod = getBriefPeriod("year", "2026", "2026-12-31");
  const yearRecords = Array.from({ length: 40 }, (_, i) => ({
    _id: "y" + i, type: i % 5 === 0 ? "income" : "expense", amount: (i + 1) * 50,
    categoryId: "shop", categoryName: "购物",
    date: `2026-${String((i % 12) + 1).padStart(2, "0")}-10`,
    note: "日常采买",
  }));
  const yearSnap = buildFinancialMetrics(yearPeriod, yearRecords, {}, "2026-12-31");
  const yearPack = buildAiBriefPayload({ snapshot: yearSnap, records: yearRecords, ledger: {}, tone: "gentle" });
  assert.equal(yearPack.payload.monthlyBreakdown.length, 12);
  assert.ok(yearPack.payload.sampledRecords.length > 0);
});

test("normalizeAiTopicReport 严格校验 actionIds 白名单并在畸形输出时返回 null", () => {
  const actionMap = {
    budget_main: { kind: "budget", label: "查看本期预算" },
    cat_exp_0: { kind: "category", type: "expense", categoryId: "food", range: { start: "2026-12-01", end: "2026-12-16" }, label: "查看「餐饮」账单" },
  };
  const valid = normalizeAiTopicReport({
    headline: "本月餐饮支出微增",
    cardSummary: "餐饮高频小额累计偏高，建议控制外卖频次。",
    annualProfile: { keyword: "稳中求进", peakInsight: "年末购物峰值", nextYearPlan: "控制非必要消费" },
    topics: [{
      key: "t1", tag: "高频习惯", title: "外卖频次偏高",
      explanation: "本月外卖共 12 笔，合计 ¥480.00。",
      advice: "每周减少 2 次外卖可节省约 ¥80.00。",
      evidenceRows: [{ label: "本月外卖", value: "¥480.00" }],
      actionIds: ["cat_exp_0", "fake_hacked_id", "budget_main"],
      questions: [{ id: "q1", label: "如何优化？", answer: "可尝试周末备餐。" }],
    }],
  }, actionMap, "year");

  assert.equal(valid.source, "ai");
  assert.equal(valid.annualProfile.keyword, "稳中求进");
  assert.equal(valid.topics[0].actions.length, 2);
  assert.equal(valid.topics[0].actions[0].categoryId, "food");
  assert.equal(valid.topics[0].actions[1].kind, "budget");

  assert.equal(normalizeAiTopicReport({ headline: "", cardSummary: "x", topics: [] }, actionMap, "month"), null);
  assert.equal(normalizeAiTopicReport(null, actionMap, "month"), null);
});

test("无去年对比数据时，年度规则兜底输出自身结构/峰值/结余主题；本期不足5笔仍为 insufficient", () => {
  const yearPeriod = getBriefPeriod("year", "2026", "2026-12-31");
  const yearRecords = [
    { _id: "y1", type: "income", amount: 10000, categoryId: "pay", categoryName: "工资", date: "2026-08-01" },
    { _id: "y2", type: "expense", amount: 1200, categoryId: "food", categoryName: "餐饮", date: "2026-08-10" },
    { _id: "y3", type: "expense", amount: 800, categoryId: "food", categoryName: "餐饮", date: "2026-09-12" },
    { _id: "y4", type: "expense", amount: 2500, categoryId: "shop", categoryName: "购物", date: "2026-10-05" },
    { _id: "y5", type: "expense", amount: 1500, categoryId: "food", categoryName: "餐饮", date: "2026-10-20" },
    { _id: "y6", type: "expense", amount: 500, categoryId: "food", categoryName: "餐饮", date: "2026-11-02" },
    { _id: "y7", type: "expense", amount: 600, categoryId: "food", categoryName: "餐饮", date: "2026-11-15" },
    { _id: "y8", type: "expense", amount: 300, categoryId: "traffic", categoryName: "交通", date: "2026-12-01" },
    { _id: "y9", type: "expense", amount: 400, categoryId: "traffic", categoryName: "交通", date: "2026-12-08" },
    { _id: "y10", type: "expense", amount: 200, categoryId: "food", categoryName: "餐饮", date: "2026-12-12" },
  ];
  const snap = buildFinancialMetrics(yearPeriod, yearRecords, {}, "2026-12-31");
  assert.equal(snap.referenceRecordCount, 0);
  const report = buildBriefTopics(snap);
  assert.equal(report.status, "ready");
  assert.ok(report.topics.some(t => t.reasonCode === "self_structure"));
  assert.ok(report.topics.some(t => t.reasonCode === "self_peak"));
  assert.ok(report.topics.some(t => t.reasonCode === "self_balance"));

  const sparseSnap = buildFinancialMetrics(yearPeriod, yearRecords.slice(0, 3), {}, "2026-12-31");
  assert.equal(buildBriefTopics(sparseSnap).status, "insufficient");

  const { payload } = buildAiBriefPayload({ snapshot: snap, records: yearRecords, ledger: {}, tone: "gentle" });
  assert.equal(payload.hasComparison, false);
  assert.equal(payload.comparison, null);
  assert.equal(payload.cashflow.saveRate, snap.cashflow.saveRate);
  assert.ok(payload.categoryDrivers.every(d => d.previousYuan === undefined && typeof d.share === "number"));
});
