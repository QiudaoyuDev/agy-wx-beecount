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

test("analytics 页面契约：包含 ai-brief-card、隐私模式保护、落库回显与过期提示", () => {
  const analyticsWxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pages/analytics/analytics.wxml"),
    "utf8"
  );
  const analyticsJs = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pages/analytics/analytics.js"),
    "utf8"
  );
  const analyticsWxss = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pages/analytics/analytics.wxss"),
    "utf8"
  );

  assert.match(analyticsWxml, /class="ai-brief-card bee-card/);
  assert.match(analyticsWxml, /bindtap="onGenerateAiBrief"/);
  assert.match(analyticsWxml, /wx:if="\{\{hideAmounts\}\}"/);
  assert.doesNotMatch(analyticsWxml, /Sparkles\.svg/);
  assert.doesNotMatch(analyticsWxml, /ai-brief-accent/);
  assert.match(analyticsWxml, /aiBrief\.isStale/);
  assert.match(analyticsWxml, /bindtap="onOpenAiBriefSheet"/);
  assert.match(analyticsWxml, /class="ai-brief-sheet-mask"/);
  assert.match(analyticsWxml, /class="ai-brief-snapshot-strip"/);
  assert.match(analyticsWxml, /class="ai-brief-meters"/);
  assert.match(analyticsWxml, /class="ai-brief-acc-card/);
  assert.match(analyticsWxml, /class="ai-brief-footnote"/);
  assert.match(analyticsWxml, /class="ai-brief-privacy-note"/);
  assert.match(analyticsWxml, /不用于训练/);
  assert.match(analyticsWxml, /class="ai-brief-insight-card/);
  assert.match(analyticsWxml, /class="ai-brief-action-list"/);
  assert.match(analyticsWxml, /ai-brief-num-hl/);
  assert.match(analyticsWxml, /class="ai-brief-chips"/);
  assert.match(analyticsJs, /callCloud\("ai\/analysis\/insight"/);
  assert.match(analyticsJs, /"ai\/analysis\/insight\/get"/);
  assert.match(analyticsJs, /_aiBriefRequestId/);
  assert.match(analyticsJs, /splitInsightHighlightSegments/);
  assert.match(analyticsJs, /buildAiBriefView/);
  assert.match(analyticsJs, /buildFinancialBriefSnapshotView/);
  assert.match(analyticsJs, /aiBrief.evidenceSnapshot.cashflow.balanceCents/);
  assert.match(analyticsJs, /schemaVersion: 2/);
  assert.match(analyticsJs, /onOpenAiBriefSheet/);
  assert.match(analyticsJs, /onCloseAiBriefSheet/);
  assert.match(analyticsJs, /formatAiBriefErrorMessage/);
  assert.match(analyticsJs, /BRIEF_STATISTICS_TIMEOUT/);
  assert.match(analyticsJs, /BRIEF_SNAPSHOT_TOO_LARGE/);
  assert.match(analyticsJs, /INVALID_ANALYSIS_RANGE/);
  assert.match(analyticsJs, /服务暂不可用，请联系管理员或稍后重试/);
  assert.match(analyticsJs, /type:\s*"all"/);
  assert.match(analyticsWxss, /\.ai-brief-section\s*\{[\s\S]*padding:\s*12rpx var\(--bee-page-inset/);
  assert.match(analyticsWxss, /\.ai-brief-sheet-mask/);
  assert.match(analyticsWxss, /\.ai-brief-acc-card/);
  assert.match(analyticsWxss, /\.ai-brief-insight-card--positive/);
  assert.match(analyticsWxss, /\.ai-brief-action-row/);
  assert.match(analyticsWxss, /\.appearance-skinned \.ai-brief-card/);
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
