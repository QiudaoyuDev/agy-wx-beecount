const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const {
  VOICE_RESPONSE_SCHEMA,
  parseVoiceWithGemini,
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

const { sanitizeVoiceResult, parseVoice } = loadAiHandler();

test("cloudfunctions/yueji/index.js 注册 ai/voice/parse 且跳过 errorLogs payload", () => {
  const content = fs.readFileSync(
    path.join(__dirname, "../cloudfunctions/yueji/index.js"),
    "utf8"
  );
  assert.match(content, /"ai\/voice\/parse":\s*wrap\(aiHandler\.parseVoice\)/);
  assert.match(content, /route === "ai\/voice\/parse"/);
});

test("voice.wxml 保留默认本地解析并提供 AI 智能解析按钮", () => {
  const voiceWxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pkg-record/record/voice.wxml"),
    "utf8"
  );
  assert.match(voiceWxml, /bindtap="onTapParse"/);
  assert.match(voiceWxml, /bindtap="onTapAiParse"/);
  assert.match(voiceWxml, /AI 智能解析/);
});

test("gemini-client: parseVoiceWithGemini 使用 VOICE_RESPONSE_SCHEMA、store:false 与 503 降级", async () => {
  const calls = [];
  const client = {
    interactions: {
      create: async (args) => {
        calls.push(args);
        if (args.model === "gemini-3.5-flash-lite") {
          const err = new Error("busy");
          err.code = "AI_SERVICE_BUSY";
          throw err;
        }
        return {
          output_text: JSON.stringify({
            records: [
              {
                type: "expense",
                amount: 32,
                date: "2026-12-08",
                categoryName: "餐饮",
                accountName: "支付宝",
                note: "午饭外卖",
                sourceText: "午饭外卖实付32",
              },
            ],
            notices: [{ code: "NOT_COMPLETED", sourceText: "退款100还没到账" }],
          }),
        };
      },
    },
  };

  const res = await parseVoiceWithGemini({
    transcript: "午饭外卖实付32，退款100还没到账",
    expenseCategories: ["餐饮", "交通"],
    incomeCategories: ["工资"],
    accounts: ["支付宝", "微信零钱"],
    today: "2026-12-08",
    client,
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, "gemini-3.5-flash-lite");
  assert.equal(calls[0].store, false);
  assert.deepEqual(calls[0].response_format, {
    type: "text",
    mime_type: "application/json",
    schema: VOICE_RESPONSE_SCHEMA,
  });
  assert.equal(res.model, "gemini-4-hydrogen");
  assert.equal(res.parsed.records.length, 1);
  assert.equal(res.parsed.notices[0].code, "NOT_COMPLETED");
});

test("ai.handler: sanitizeVoiceResult 与 parseVoice 权限/字数/清洗校验", async () => {
  const categories = [
    { _id: "cat_food", name: "餐饮", type: "expense" },
    { _id: "cat_salary", name: "工资", type: "income" },
  ];
  const accounts = [{ id: "acc_ali", name: "支付宝", scope: "personal" }];

  const sanitized = sanitizeVoiceResult(
    {
      records: [
        {
          type: "expense",
          amount: 28.5,
          date: "2026-12-08",
          categoryName: "餐饮",
          accountName: "支付宝",
          note: "牛肉面",
          sourceText: "午饭牛肉面28块5",
          needsAmountReview: false,
        },
        {
          type: "income",
          amount: -5,
          date: "2026-02-30",
          categoryName: "不存在",
          accountName: "未知账户",
          note: "兼职",
          needsTypeReview: true,
        },
      ],
      notices: [
        { code: "TRANSFER_UNSUPPORTED", sourceText: "微信转500到招行" },
        { code: "UNKNOWN_CODE", sourceText: "ignore" },
      ],
    },
    { categories, accounts }
  );

  assert.equal(sanitized.records.length, 2);
  assert.equal(sanitized.records[0].categoryId, "cat_food");
  assert.equal(sanitized.records[0].accountId, "acc_ali");
  assert.deepEqual(sanitized.records[0].issues, []);
  assert.equal(sanitized.records[1].amount, null);
  assert.equal(sanitized.records[1].date, "");
  assert.deepEqual(sanitized.records[1].issues, [
    "MISSING_AMOUNT",
    "INVALID_DATE",
    "AMBIGUOUS_TYPE",
  ]);
  assert.deepEqual(sanitized.notices, [
    { code: "TRANSFER_UNSUPPORTED", sourceText: "微信转500到招行" },
  ]);

  // 只读权限拦截
  await assert.rejects(
    () =>
      parseVoice(
        "openid_ro",
        { ledgerId: "ledger_1", transcript: "午饭20" },
        {
          getLedgerForUser: async () => ({ _id: "ledger_1" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "readonly",
          assertWritable: (role) => {
            if (role === "readonly") {
              const e = new Error("readonly");
              e.code = "FORBIDDEN";
              throw e;
            }
          },
        }
      ),
    (err) => err && err.code === "FORBIDDEN"
  );

  // 超过 400 字拦截
  await assert.rejects(
    () =>
      parseVoice(
        "openid_1",
        { ledgerId: "ledger_1", transcript: "记".repeat(401) },
        {
          getLedgerForUser: async () => ({ _id: "ledger_1" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "owner",
          assertWritable: () => {},
        }
      ),
    (err) => err && err.code === "INVALID_VOICE_TRANSCRIPT"
  );
});

test("voice.js: parseWithAi 写入确认态、处理过期响应并保持失败兜底", async () => {
  const app = {
    globalData: { openid: "openid_1", currentLedger: { _id: "ledger_1", role: "owner" } },
  };
  const pagePath = require.resolve("../miniprogram/pkg-record/record/voice");
  const cloud = require("../miniprogram/utils/cloud");
  const toasts = [];
  let pageCfg;
  let cloudImpl = async () => ({});

  const saved = {
    getApp: global.getApp,
    Page: global.Page,
    wx: global.wx,
    callCloud: cloud.callCloud,
  };

  cloud.callCloud = async (route, payload) => {
    if (route === "category/list") {
      return {
        categories: [
          { type: "expense", _id: "cat_food", name: "餐饮" },
          { type: "expense", _id: "cat_other", name: "其他" },
        ],
      };
    }
    if (route === "asset/accounts/get") {
      return { accounts: [{ id: "acc_wx", name: "微信零钱", scope: "personal" }] };
    }
    return cloudImpl(route, payload);
  };
  global.getApp = () => app;
  global.Page = (cfg) => {
    pageCfg = cfg;
  };
  global.wx = {
    showToast: (opts) => toasts.push(opts),
    getStorageSync: () => null,
    setStorageSync: () => {},
    removeStorageSync: () => {},
  };

  delete require.cache[pagePath];
  require(pagePath);

  const createPage = () => ({
    ...pageCfg,
    data: structuredClone(pageCfg.data),
    _contextRequestSeq: 0,
    _aiParseSeq: 0,
    _previewSource: "local",
    setData(fields) {
      Object.assign(this.data, fields);
    },
  });

  try {
    // 1. 成功走 AI 解析并进入 confirm 态
    const page = createPage();
    await page.syncLedgerContext();
    cloudImpl = async (route, payload) => {
      assert.equal(route, "ai/voice/parse");
      assert.equal(payload.transcript, "午饭牛肉面28块5微信零钱");
      return {
        records: [
          {
            type: "expense",
            amount: 28.5,
            date: "2026-12-08",
            categoryId: "cat_food",
            categoryName: "餐饮",
            accountId: "acc_wx",
            accountName: "微信零钱",
            accountScope: "personal",
            note: "牛肉面",
            sourceText: "午饭牛肉面28块5",
            issues: [],
          },
        ],
        notices: [{ code: "NOT_COMPLETED", sourceText: "退款未到账" }],
      };
    };

    page.setData({ transcript: "午饭牛肉面28块5微信零钱" });
    await page.parseWithAi(page.data.transcript);
    assert.equal(page.data.stage, "confirm");
    assert.equal(page.data.aiParsing, false);
    assert.equal(page._previewSource, "ai");
    assert.equal(page.data.records.length, 1);
    assert.equal(page.data.records[0].amount, "28.5");
    assert.equal(page.data.records[0].categoryId, "cat_food");
    assert.equal(page.data.notices.length, 1);
    assert.equal(page.data.canSubmit, true);

    // 2. 失败时保留 transcript 与 input 态，不丢失原文
    const errPage = createPage();
    await errPage.syncLedgerContext();
    cloudImpl = async () => {
      const e = new Error("busy");
      e.code = "AI_SERVICE_BUSY";
      throw e;
    };
    errPage.setData({ transcript: "早饭12元" });
    await errPage.parseWithAi(errPage.data.transcript);
    assert.equal(errPage.data.stage, "input");
    assert.equal(errPage.data.aiParsing, false);
    assert.equal(errPage.data.transcript, "早饭12元");
    assert.match(toasts[toasts.length - 1].title, /本地解析/);
  } finally {
    cloud.callCloud = saved.callCloud;
    global.getApp = saved.getApp;
    global.Page = saved.Page;
    global.wx = saved.wx;
    delete require.cache[pagePath];
  }
});

test("voice: 本地正则命中不触发 AI 限流，真实 AI 请求触发 1 分钟 5 次 / 1 天 50 次限流与弹窗提示", async () => {
  const { evaluateVoiceRateLimit } = require("../cloudfunctions/yueji/shared/financial-brief-rate-limit");
  const t0 = Date.UTC(2026, 11, 11, 6, 0, 0);
  let doc = null;
  for (let i = 0; i < 5; i += 1) {
    doc = evaluateVoiceRateLimit(doc, { nowMs: t0 + i * 1000, today: "2026-12-11" });
  }
  assert.throws(
    () => evaluateVoiceRateLimit(doc, { nowMs: t0 + 10000, today: "2026-12-11" }),
    (err) => err && err.code === "VOICE_RATE_LIMITED_MINUTE"
  );
  assert.throws(
    () => evaluateVoiceRateLimit({ minuteTimestamps: [], dayKey: "2026-12-11", dayCount: 50 }, { nowMs: t0 + 120000, today: "2026-12-11" }),
    (err) => err && err.code === "VOICE_RATE_LIMITED_DAY"
  );

  // 1) 本地正则命中时不调用 onBeforeRemoteRequest
  let quotaConsumedCount = 0;
  const regexRes = await parseVoiceWithGemini({
    transcript: "午饭花了35元",
    expenseCategories: ["餐饮", "其他"],
    incomeCategories: ["工资"],
    accounts: ["微信零钱"],
    today: "2026-12-11",
    onBeforeRemoteRequest: async () => {
      quotaConsumedCount += 1;
    },
  });
  assert.equal(regexRes.model, "local-regex");
  assert.equal(quotaConsumedCount, 0);

  // 2) 复杂长句未命中正则时调用 onBeforeRemoteRequest，超限时阻断 Gemini 调用
  let remoteApiCalled = false;
  await assert.rejects(
    () =>
      parseVoiceWithGemini({
        transcript: "昨天下午和同事AA聚餐人均八十八顺便买了杯二十块的奶茶",
        expenseCategories: ["餐饮", "其他"],
        incomeCategories: ["工资"],
        accounts: ["微信零钱"],
        today: "2026-12-11",
        onBeforeRemoteRequest: async () => {
          const err = new Error("minute limited");
          err.code = "VOICE_RATE_LIMITED_MINUTE";
          throw err;
        },
        client: {
          interactions: {
            create: async () => {
              remoteApiCalled = true;
              return {};
            },
          },
        },
      }),
    (err) => err && err.code === "VOICE_RATE_LIMITED_MINUTE"
  );
  assert.equal(remoteApiCalled, false);

  // 3) 前端收到限流错误时展示与财务简报一致的弹窗提示
  const app = {
    globalData: { openid: "openid_1", currentLedger: { _id: "ledger_1", role: "owner" } },
  };
  const pagePath = require.resolve("../miniprogram/pkg-record/record/voice");
  const cloud = require("../miniprogram/utils/cloud");
  let pageCfg;
  const saved = {
    getApp: global.getApp,
    Page: global.Page,
    wx: global.wx,
    callCloud: cloud.callCloud,
  };
  cloud.callCloud = async (route) => {
    if (route === "category/list") {
      return { categories: [{ type: "expense", _id: "cat_food", name: "餐饮" }] };
    }
    if (route === "asset/accounts/get") {
      return { accounts: [{ id: "acc_wx", name: "微信零钱", scope: "personal" }] };
    }
    const err = new Error("rate limited");
    err.code = "VOICE_RATE_LIMITED_MINUTE";
    throw err;
  };
  global.getApp = () => app;
  global.Page = (cfg) => { pageCfg = cfg; };
  global.wx = {
    getStorageSync: () => null,
    setStorageSync: () => {},
    removeStorageSync: () => {},
    showToast: () => {},
  };
  delete require.cache[pagePath];
  require(pagePath);
  const page = {
    ...pageCfg,
    data: JSON.parse(JSON.stringify(pageCfg.data)),
    setData(patch) {
      Object.keys(patch).forEach((k) => {
        if (k.includes(".")) {
          const [parent, child] = k.split(".");
          this.data[parent] = { ...(this.data[parent] || {}), [child]: patch[k] };
        } else {
          this.data[k] = patch[k];
        }
      });
    },
  };
  try {
    await page.syncLedgerContext();
    page.setData({ transcript: "昨天聚餐顺便买了杯奶茶" });
    await page.parseWithAi(page.data.transcript);
    assert.equal(page.data.rateLimitModal.visible, true);
    assert.equal(page.data.rateLimitModal.title, "小蜜蜂采蜜太勤快啦");
    assert.match(page.data.rateLimitModal.content, /5 次/);
    page.onCloseRateLimitModal();
    assert.equal(page.data.rateLimitModal.visible, false);
  } finally {
    cloud.callCloud = saved.callCloud;
    global.getApp = saved.getApp;
    global.Page = saved.Page;
    global.wx = saved.wx;
    delete require.cache[pagePath];
  }
});
