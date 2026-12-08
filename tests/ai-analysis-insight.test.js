const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const {
  DEFAULT_INSIGHT_MODEL,
  INSIGHT_RESPONSE_SCHEMA,
  generateAnalysisInsightWithGemini,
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
  sanitizeInsightInput,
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

test("gemini-client: generateAnalysisInsightWithGemini 使用 gemini-3.5-flash-lite、store:false、INSIGHT_RESPONSE_SCHEMA 与 503 降级", async () => {
  const calls = [];
  const client = {
    interactions: {
      create: async (args) => {
        calls.push(args);
        if (args.model === DEFAULT_INSIGHT_MODEL) {
          const err = new Error("busy");
          err.code = "AI_SERVICE_BUSY";
          throw err;
        }
        return {
          output_text: JSON.stringify({
            headline: "本月支出稳健，餐饮占比偏高",
            summary: "本月共支出 ¥2,450.00，较上月小幅下降 6%，整体节奏平稳。",
            highlights: [
              { label: "核心支出", detail: "餐饮消费 ¥980.00，占总支出 40%", tone: "neutral" },
              { label: "预算控制", detail: "剩余预算充足，当前进度低于时间线", tone: "positive" },
            ],
            suggestions: ["下月可适当控制外卖频次，预留更多结余。"],
          }),
        };
      },
    },
  };

  const res = await generateAnalysisInsightWithGemini({
    summaryInput: {
      mode: "month",
      type: "expense",
      periodLabel: "2026年12月",
      totalAmount: 2450,
      previousAmount: 2600,
      totalCount: 18,
      budgetAmount: 4000,
      topCategories: [{ name: "餐饮", amount: 980, percent: "40%", count: 9 }],
    },
    client,
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, "gemini-3.5-flash-lite");
  assert.equal(calls[0].store, false);
  assert.deepEqual(calls[0].response_format, {
    type: "text",
    mime_type: "application/json",
    schema: INSIGHT_RESPONSE_SCHEMA,
  });
  assert.equal(calls[1].model, "gemini-4-hydrogen");
  assert.equal(res.model, "gemini-4-hydrogen");
  assert.equal(res.parsed.headline, "本月支出稳健，餐饮占比偏高");
  assert.equal(res.parsed.highlights.length, 2);
});

test("ai.handler: sanitizeInsightInput 与 sanitizeInsightResult 边界裁剪与兜底", () => {
  const input = sanitizeInsightInput({
    mode: "invalid",
    type: "balance",
    periodLabel: "2026年12月",
    totalAmount: 1234.567,
    totalCount: 12,
    topCategories: new Array(10).fill({ name: "餐饮", amount: 100, percent: "10%", count: 2 }),
    topAccounts: new Array(8).fill({ name: "微信零钱", amount: 100, percent: "10%" }),
    topRecords: new Array(5).fill({ categoryName: "餐饮", amount: 88, date: "2026-12-08" }),
  });

  assert.equal(input.mode, "month");
  assert.equal(input.type, "balance");
  assert.equal(input.totalAmount, 1234.57);
  assert.equal(input.topCategories.length, 6);
  assert.equal(input.topAccounts.length, 5);
  assert.equal(input.topRecords.length, 3);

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

test("ai.handler: generateAnalysisInsight 校验只读权限、空数据拦截并持久化落库", async () => {
  await assert.rejects(
    () =>
      generateAnalysisInsight(
        "openid-ro",
        { ledgerId: "l1", mode: "month", type: "expense", totalCount: 0, expenseTotal: 0, incomeTotal: 0 },
        {
          getLedgerForUser: async () => ({ _id: "l1", status: "active" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "readonly",
          assertReadable: () => {},
        }
      ),
    (err) => err && err.code === "INVALID_INSIGHT_INPUT"
  );

  let savedDoc = null;
  const okRes = await generateAnalysisInsight(
    "openid-ro",
    {
      ledgerId: "l1",
      mode: "month",
      anchor: "2026-12",
      type: "expense",
      periodLabel: "2026年12月",
      totalAmount: 500,
      totalCount: 3,
      expenseTotal: 500,
    },
    {
      getLedgerForUser: async () => ({ _id: "l1", status: "active", syncRevision: 7 }),
      assertLedgerActive: () => {},
      getLedgerRole: () => "readonly",
      assertReadable: () => {},
      generateAnalysisInsightWithGemini: async () => ({
        model: "gemini-4-hydrogen",
        parsed: {
          headline: "本月支出节制",
          summary: "共消费 3 笔合计 ¥500.00。",
          highlights: [{ label: "小额高频", detail: "单笔均价较低", tone: "positive" }],
          suggestions: ["继续保持当前消费节奏。"],
        },
      }),
      saveInsight: async (doc) => {
        savedDoc = doc;
        return true;
      },
    }
  );

  assert.equal(okRes.success, true);
  assert.equal(okRes.data.model, "gemini-4-hydrogen");
  assert.equal(okRes.data.syncRevision, 7);
  assert.equal(okRes.data.isStale, false);
  assert.equal(savedDoc.anchor, "2026-12");
  assert.equal(savedDoc.syncRevision, 7);
  assert.equal(savedDoc.generatedBy, "openid-ro");
});

test("ai.handler: getAnalysisInsight 读取落库简报并依据 syncRevision 判断是否过期", async () => {
  const emptyRes = await getAnalysisInsight(
    "openid-ro",
    { ledgerId: "l1", mode: "month", anchor: "2026-12", type: "expense" },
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
    { ledgerId: "l1", mode: "month", anchor: "2026-12", type: "expense" },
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
  assert.match(analyticsWxml, /class="ai-brief-insight-card/);
  assert.match(analyticsWxml, /class="ai-brief-action-list"/);
  assert.match(analyticsWxml, /ai-brief-num-hl/);
  assert.match(analyticsWxml, /class="ai-brief-chips"/);
  assert.match(analyticsJs, /callCloud\("ai\/analysis\/insight"/);
  assert.match(analyticsJs, /"ai\/analysis\/insight\/get"/);
  assert.match(analyticsJs, /_aiBriefRequestId/);
  assert.match(analyticsJs, /splitInsightHighlightSegments/);
  assert.match(analyticsJs, /buildAiBriefView/);
  assert.match(analyticsJs, /mode === "month" && type === "expense" && budgetAmount > 0/);
  assert.match(analyticsJs, /较上年\|较上月\|较上期/);
  assert.match(analyticsJs, /onOpenAiBriefSheet/);
  assert.match(analyticsJs, /onCloseAiBriefSheet/);
  assert.match(analyticsJs, /formatAiBriefErrorMessage/);
  assert.match(analyticsJs, /服务暂不可用，请联系管理员或稍后重试/);
  assert.match(analyticsWxss, /\.ai-brief-section\s*\{[\s\S]*padding:\s*12rpx var\(--bee-page-inset/);
  assert.match(analyticsWxss, /\.ai-brief-sheet-mask/);
  assert.match(analyticsWxss, /\.ai-brief-insight-card--positive/);
  assert.match(analyticsWxss, /\.ai-brief-action-row/);
  assert.match(analyticsWxss, /\.appearance-skinned \.ai-brief-card/);
});
