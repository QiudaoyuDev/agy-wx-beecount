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
  assert.equal(report.status, "insufficient");
  assert.deepEqual(report.topics, []);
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
