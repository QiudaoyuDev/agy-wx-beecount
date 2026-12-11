const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const {
  DEFAULT_INSIGHT_MODEL,
  chooseFinancialBriefWithGemini,
} = require("../cloudfunctions/yueji/shared/gemini-client");

function loadAiHandler() {
  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "wx-server-sdk") {
      return {
        DYNAMIC_CURRENT_ENV: "test-env",
        init() {},
        database() {
          return { command: { aggregate: {} } };
        },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require("../cloudfunctions/yueji/handlers/ai.handler");
  } finally {
    Module._load = originalLoad;
  }
}

const {
  sanitizeInsightResult,
  getAnalysisInsight,
  generateAnalysisInsight,
} = loadAiHandler();

test("cloudfunctions/yueji/index.js 注册 ai/analysis/insight 与 ai/analysis/insight/get 且跳过 errorLogs payload", () => {
  const content = fs.readFileSync(
    path.join(__dirname, "../cloudfunctions/yueji/index.js"),
    "utf8"
  );
  assert.match(content, /"ai\/analysis\/insight":\s*wrap\(aiHandler\.generateAnalysisInsight\)/);
  assert.match(content, /"ai\/analysis\/insight\/get":\s*wrap\(aiHandler\.getAnalysisInsight\)/);
  assert.match(content, /route === "ai\/analysis\/insight"/);
  assert.match(content, /route === "ai\/analysis\/insight\/get"/);
});

test("Gemini 仅接收匿名聚合证据和候选 ID，禁止自由生成财务事实", async () => {
  const calls = [];
  const client = { interactions: { create: async args => {
    calls.push(args);
    return { output_text: JSON.stringify({ findingIds: ["category.driver"], actionIds: [] }) };
  } } };
  const result = await chooseFinancialBriefWithGemini({
    isSharedLedger: true,
    placeholders: { byFinding: { "category.driver": ["{{category.driver.name}}", "{{category.driver.delta}}"] } },
    evidence: { "category.driver": { value: { name: "private-label", key: "private-key", deltaCents: 5000 } } },
    findings: [{ findingId: "category.driver", priority: 1, label: "分类变化", tone: "neutral", dimension: "expense", detail: "private-label" }],
    actions: [],
  }, 1000, client, { tone: "sharp" });
  assert.equal(calls[0].model, DEFAULT_INSIGHT_MODEL);
  assert.equal(calls[0].store, false);
  assert.doesNotMatch(calls[0].input, /private-label|private-key/);
  assert.match(calls[0].input, /5000/);
  assert.match(calls[0].input, /\{\{category\.driver\.name\}\}/);
  assert.match(calls[0].system_instruction, /严禁评价、指责或提及任何家庭成员/);
  assert.deepEqual(calls[0].response_format.schema.required, ["findingIds", "actionIds", "headline", "summary"]);
  assert.deepEqual(result.parsed.findingIds, ["category.driver"]);
});

test("旧简报读取时继续限制文本和字段格式", () => {
  const output = sanitizeInsightResult({
    headline: "收支结构健康",
    summary: "本月结余为正。",
    highlights: [
      { label: "结余提升", detail: "储蓄率达到 35%", tone: "positive" },
      { label: "异常标签", detail: "未知语气回退 neutral", tone: "unknown_tone" },
    ],
    suggestions: ["保持记账习惯", "定期复盘预算", "超出两条将被截断"],
  });

  assert.equal(output.highlights[1].tone, "neutral");
  assert.equal(output.suggestions.length, 2);
});

test("ai.handler: 访客不可生成，成员请求转交权威快照生成器", async () => {
  const data = { ledgerId: "l1", mode: "month", anchor: "2026-12", type: "expense", totalAmount: 999 };
  const deps = {
    getLedgerForUser: async () => ({ _id: "l1", syncRevision: 7 }),
    assertLedgerActive: () => {},
    getLedgerRole: () => "readonly",
  };
  await assert.rejects(() => generateAnalysisInsight("viewer", data, deps), { code: "READONLY_LEDGER" });
  const result = await generateAnalysisInsight("member", data, {
    ...deps, getLedgerRole: () => "member", loadSnapshot: async () => ({}),
    store: { generate: async (openid, ledger, request) => {
      assert.equal(openid, "member");
      assert.equal(ledger.syncRevision, 7);
      assert.equal(request.anchor, "2026-12");
      return { schemaVersion: 2, syncRevision: 7 };
    } },
  });
  assert.equal(result.data.schemaVersion, 2);
});

test("ai.handler: getAnalysisInsight 读取落库简报并依据 syncRevision 判断是否过期", async () => {
  const emptyRes = await getAnalysisInsight(
    "openid-ro",
    { ledgerId: "l1", mode: "month", anchor: "2026-12", type: "expense", schemaVersion: 2 },
    {
      getLedgerForUser: async () => ({ _id: "l1", status: "active", syncRevision: 8 }),
      assertLedgerActive: () => {},
      getLedgerRole: () => "readonly",
      assertReadable: () => {},
      loadInsight: async () => null,
    }
  );
  assert.equal(emptyRes.data.insight, null);

  const staleRes = await getAnalysisInsight(
    "openid-ro",
    { ledgerId: "l1", mode: "month", anchor: "2026-12", type: "expense", schemaVersion: 2 },
    {
      getLedgerForUser: async () => ({ _id: "l1", status: "active", syncRevision: 9 }),
      assertLedgerActive: () => {},
      getLedgerRole: () => "readonly",
      assertReadable: () => {},
      loadInsight: async () => ({
        headline: "本月支出节制",
        summary: "共消费 3 笔合计 ¥500.00。",
        highlights: [{ label: "小额高频", detail: "单笔均价较低", tone: "positive" }],
        suggestions: ["继续保持当前消费节奏。"],
        model: "gemini-4-hydrogen",
        syncRevision: 7,
        generatedAt: 1700000000000,
      }),
    }
  );
  assert.equal(staleRes.data.insight.isStale, true);
  assert.equal(staleRes.data.insight.syncRevision, 7);
});

test("财务简报入口保留落库读取，主题和操作由独立分包详情展示", () => {
  const read = filename => fs.readFileSync(path.join(__dirname, "../miniprogram/", filename), "utf8");
  const analytics = read("pages/analytics/analytics.wxml");
  const entry = read("pages/analytics/analytics.js");
  const detail = read("pkg-report/report/financial_brief.wxml");
  const detailJs = read("pkg-report/report/financial_brief.js");
  const packages = JSON.parse(read("app.json")).subpackages;

  assert.match(analytics, /class="ai-brief-card bee-card/);
  assert.match(analytics, /bindtap="onOpenAiBrief"/);
  assert.match(analytics, /hideAmounts/);
  assert.doesNotMatch(analytics, /完整简报|AI 月度总结|· 财务简报|ai-brief-regen-btn/);
  assert.match(detail, /brief\.isStale/);
  assert.doesNotMatch(analytics, /ai-brief-sheet-mask|ai-brief-chips/);
  assert.match(entry, /"ai\/analysis\/insight\/get"/);
  assert.match(entry, /_aiBriefRequestId/);
  assert.ok(packages.find(item => item.root === "pkg-report").pages.includes("report/financial_brief"));
  assert.match(detail, /wx:if="{{hiddenAmounts}}"/);
  assert.match(detail, /bindtap="openAction"/);
  assert.match(detail, /查看比较依据/);
  assert.doesNotMatch(detail, /不用于训练/);
  assert.match(detailJs, /topicVersion: 1/);
  assert.match(detailJs, /BRIEF_STATISTICS_TIMEOUT/);
  assert.match(detailJs, /subscribeHideAmounts/);
});

test("appearance 与个性化设置支持 briefTone 白名单同步与入口", () => {
  const appearanceHandler = fs.readFileSync(
    path.join(__dirname, "../cloudfunctions/yueji/handlers/appearance.handler.js"),
    "utf8"
  );
  const appearanceClient = fs.readFileSync(
    path.join(__dirname, "../miniprogram/utils/appearance.js"),
    "utf8"
  );
  const personalizeWxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pkg-settings/settings/personalize.wxml"),
    "utf8"
  );
  assert.match(appearanceHandler, /'briefTone'/);
  assert.match(appearanceHandler, /'gentle',\s*'concise',\s*'sharp'/);
  assert.match(appearanceClient, /briefTone:\s*'gentle'/);
  assert.match(appearanceClient, /'briefTone'/);
  assert.match(personalizeWxml, /财务简报语气/);
  assert.match(personalizeWxml, /openBriefTone/);
});

test("store.generate 月度与年度均触发 generateFullBrief，剥离 _aiRecords 且异常降级回规则", async () => {
  const { createBriefStore, publicBrief } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const { getBriefPeriod } = require("../cloudfunctions/yueji/shared/financial-brief-snapshot");
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");

  const ledger = { _id: "l-full", syncRevision: 2, budgetEnabled: true, monthlyBudget: 2000 };
  const savedDocs = {};
  const collection = name => ({ doc(id) {
    if (name === "ledgers") return { get: async () => ({ data: ledger }) };
    return {
      get: async () => ({ data: savedDocs[id] || null }),
      set: async ({ data }) => { savedDocs[id] = data; },
      update: async ({ data }) => { savedDocs[id] = { ...(savedDocs[id] || {}), ...data }; },
    };
  } });
  const db = { command: { set: v => v }, runTransaction: fn => fn({ collection }) };

  const today = "2026-12-15";
  const yearPeriod = getBriefPeriod("year", "2026", today);
  const records = [
    { _id: "yr1", type: "expense", amount: 600, categoryId: "food", categoryName: "餐饮", date: "2026-11-10", note: "聚餐" },
    { _id: "yr2", type: "expense", amount: 800, categoryId: "food", categoryName: "餐饮", date: "2026-12-03", note: "13800138000 订餐" },
    { _id: "yr3", type: "income", amount: 5000, categoryId: "pay", categoryName: "工资", date: "2026-12-01", note: "工资" },
  ];
  const snapshot = { ...buildFinancialMetrics(yearPeriod, records, ledger, today), syncRevision: 2, _aiRecords: records };

  let calledMode = "";
  const storeAi = createBriefStore({
    db,
    getLedgerRole: () => "owner",
    generateFullBrief: async ({ mode, payload }) => {
      calledMode = mode;
      assert.doesNotMatch(JSON.stringify(payload), /13800138000/);
      return {
        model: "gemini-4-hydrogen",
        parsed: {
          headline: "2026 年度结余稳健",
          cardSummary: "全年储蓄率良好，年末餐饮略有抬升。",
          annualProfile: { keyword: "稳健储蓄", peakInsight: "12月餐饮较高", nextYearPlan: "保持当前节奏" },
          topics: [{
            key: "y-food", tag: "消费变化", title: "年末餐饮支出增加",
            explanation: "12月餐饮支出 ¥800.00。", advice: "适当控制聚餐频次。",
            evidenceRows: [{ label: "12月餐饮", value: "¥800.00" }],
            actionIds: ["budget_main"],
            questions: [{ id: "q1", label: "预算还剩多少？", answer: "预算充足。" }],
          }],
        },
      };
    },
  });

  const yearBrief = await storeAi.generate("u1", ledger, { mode: "year", anchor: "2026", type: "all", topicVersion: 1 }, today, async () => snapshot);
  assert.equal(calledMode, "year");
  assert.equal(yearBrief.generationSource, "ai");
  assert.equal(yearBrief.topicReport.annualProfile.keyword, "稳健储蓄");
  const savedYear = Object.values(savedDocs)[0];
  assert.equal("_aiRecords" in savedYear.evidenceSnapshot, false);
  assert.equal(publicBrief(savedYear, ledger, yearPeriod).topicReport.cardSummary, "全年储蓄率良好，年末餐饮略有抬升。");

  // 超时或失败降级回规则
  const monthPeriod = getBriefPeriod("month", "2026-12", today);
  const monthSnap = { ...buildFinancialMetrics(monthPeriod, records, ledger, today), syncRevision: 2, _aiRecords: records };
  const storeFallback = createBriefStore({
    db,
    getLedgerRole: () => "owner",
    generateFullBrief: async () => { throw new Error("TIMEOUT"); },
  });
  const monthBrief = await storeFallback.generate("u1", ledger, { mode: "month", anchor: "2026-12", type: "all", topicVersion: 1 }, today, async () => monthSnap);
  assert.equal(monthBrief.generationSource, "rules");
  assert.equal(monthBrief.topicReport.source, "rules");
});

test("store.generate 首次降级为 rules 后再次 force=true 会重新调用 AI，且无去年数据时年度仍产出 annualProfile", async () => {
  const { createBriefStore } = require("../cloudfunctions/yueji/shared/financial-brief-store");
  const { getBriefPeriod } = require("../cloudfunctions/yueji/shared/financial-brief-snapshot");
  const { buildFinancialMetrics } = require("../cloudfunctions/yueji/shared/financial-brief-metrics");

  const ledger = { _id: "l-retry", syncRevision: 5 };
  const savedDocs = {};
  const collection = name => ({ doc(id) {
    if (name === "ledgers") return { get: async () => ({ data: ledger }) };
    return {
      get: async () => ({ data: savedDocs[id] || null }),
      set: async ({ data }) => { savedDocs[id] = data; },
      update: async ({ data }) => { savedDocs[id] = { ...(savedDocs[id] || {}), ...data }; },
    };
  } });
  const db = { command: { set: v => v }, runTransaction: fn => fn({ collection }) };

  const today = "2026-12-15";
  const yearPeriod = getBriefPeriod("year", "2026", today);
  const yearOnlyRecords = [
    { _id: "r1", type: "income", amount: 8000, categoryId: "pay", categoryName: "工资", date: "2026-10-01" },
    { _id: "r2", type: "expense", amount: 1000, categoryId: "food", categoryName: "餐饮", date: "2026-10-05" },
    { _id: "r3", type: "expense", amount: 1200, categoryId: "food", categoryName: "餐饮", date: "2026-11-05" },
    { _id: "r4", type: "expense", amount: 600, categoryId: "shop", categoryName: "购物", date: "2026-11-15" },
    { _id: "r5", type: "expense", amount: 500, categoryId: "food", categoryName: "餐饮", date: "2026-12-02" },
  ];
  const snapshot = { ...buildFinancialMetrics(yearPeriod, yearOnlyRecords, ledger, today), syncRevision: 5, _aiRecords: yearOnlyRecords };
  assert.equal(snapshot.referenceRecordCount, 0);

  let aiCalls = 0;
  const store = createBriefStore({
    db,
    getLedgerRole: () => "owner",
    generateFullBrief: async ({ payload }) => {
      aiCalls++;
      if (aiCalls === 1) throw new Error("MOCK_TIMEOUT");
      assert.equal(payload.hasComparison, false);
      return {
        model: "gemini-4-hydrogen",
        parsed: {
          headline: "2026 年度储蓄稳健",
          cardSummary: "本年结余率良好，餐饮为主要支出。",
          annualProfile: { keyword: "稳步积累", peakInsight: "11月支出略高", nextYearPlan: "控制餐饮占比" },
          topics: [{
            key: "self-food", tag: "高频习惯", title: "餐饮为核心支出",
            explanation: "本年餐饮累计 ¥2700.00。", advice: "保持当前消费节奏。",
            evidenceRows: [{ label: "餐饮支出", value: "¥2700.00" }],
            actionIds: ["cat_exp_0"], questions: [],
          }],
        },
      };
    },
  });

  const first = await store.generate("u1", ledger, { mode: "year", anchor: "2026", type: "all", topicVersion: 1 }, today, async () => snapshot);
  assert.equal(first.generationSource, "rules");
  assert.equal(first.topicReport.status, "ready");

  const second = await store.generate("u1", ledger, { mode: "year", anchor: "2026", type: "all", topicVersion: 1, force: true }, today, async () => snapshot);
  assert.equal(aiCalls, 2);
  assert.equal(second.generationSource, "ai");
  assert.equal(second.topicReport.annualProfile.keyword, "稳步积累");
});
