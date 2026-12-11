const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const {
  DEFAULT_RECEIPT_MODEL,
  RECEIPT_RESPONSE_SCHEMA,
  getGeminiClient,
  extractInteractionText,
  parseJsonOutput,
  parseReceiptWithGemini,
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
  isReceiptFileForUser,
  normalizeImageInput,
  isValidCalendarDate,
  sanitizeReceiptResult,
  parseReceipt,
} = loadAiHandler();

test("UI 入口：识图记账位于我的-实验室菜单下并指向 pkg-record/record/receipt-scan", () => {
  const appJson = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../miniprogram/app.json"), "utf8")
  );
  const pkgRecord = appJson.subpackages.find((p) => p.root === "pkg-record");
  assert.ok(pkgRecord && pkgRecord.pages.includes("record/receipt-scan"));

  const mineWxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pages/mine/mine.wxml"),
    "utf8"
  );
  const editorWxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pages/record/editor.wxml"),
    "utf8"
  );
  const labBlockStart = mineWxml.indexOf("<text>实验室</text>");
  assert.ok(labBlockStart >= 0, "mine.wxml should contain 实验室 section");
  const labBlock = mineWxml.slice(labBlockStart);
  assert.match(labBlock, /data-url="\/pkg-record\/record\/receipt-scan"/);
  assert.match(labBlock, /识图记账/);

  assert.doesNotMatch(editorWxml, /onAiReceiptScanTap/);
  assert.doesNotMatch(editorWxml, /onAiScanCurrentReceipt/);
});

test("cloudfunctions/yueji/index.js 注册 ai/receipt/parse 且脱敏并跳过 errorLogs payload", () => {
  const indexPath = path.join(__dirname, "../cloudfunctions/yueji/index.js");
  const content = fs.readFileSync(indexPath, "utf8");
  assert.match(content, /"ai\/receipt\/parse":\s*wrap\(aiHandler\.parseReceipt\)/);
  assert.match(content, /sensitiveFieldPattern\s*=.*image\|base64/);
  assert.match(content, /route === "ai\/receipt\/parse"/);
});

test("gemini-client: 缺少 GEMINI_API_KEY 抛出 AI_NOT_CONFIGURED 且不依赖 ReadableStream/@google/genai", () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  try {
    assert.throws(
      () => getGeminiClient(),
      (err) => err && err.code === "AI_NOT_CONFIGURED"
    );
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle !== undefined) process.env.GOOGLE_API_KEY = prevGoogle;
  }

  // 验证 REST 返回的 steps 结构可正确提取文本
  const text = extractInteractionText({
    id: "int_1",
    status: "completed",
    steps: [
      { type: "thought", summary: "thinking" },
      { type: "model_output", content: [{ type: "text", text: '{"readable":true}' }] },
    ],
  });
  assert.equal(text, '{"readable":true}');
});

test("gemini-client: parseReceiptWithGemini 使用 Interactions API、gemini-3.5-flash-lite、store:false 与 JSON Schema", async () => {
  const calls = [];
  const fakeClient = {
    interactions: {
      create: async (args) => {
        calls.push(args);
        return {
          output_text: '```json\n{"readable":true,"type":"expense","amount":38.5,"date":"2026-12-08","categoryName":"餐饮","accountName":"微信零钱","note":"瑞幸咖啡","confidence":"high"}\n```',
        };
      },
    },
  };

  const result = await parseReceiptWithGemini({
    imageBase64: "AAAA",
    mimeType: "image/jpeg",
    expenseCategories: ["餐饮", "交通"],
    incomeCategories: ["工资"],
    accounts: ["微信零钱", "招商银行"],
    today: "2026-12-08",
    client: fakeClient,
  });

  assert.equal(calls.length, 1);
  const req = calls[0];
  assert.equal(req.model, DEFAULT_RECEIPT_MODEL);
  assert.equal(req.model, "gemini-3.5-flash-lite");
  assert.equal(req.store, false);
  assert.deepEqual(req.input[0], {
    type: "image",
    data: "AAAA",
    mime_type: "image/jpeg",
  });
  assert.equal(req.input[1].type, "text");
  assert.match(req.input[1].text, /餐饮、交通/);
  assert.match(req.input[1].text, /微信零钱、招商银行/);
  assert.deepEqual(req.response_format, {
    type: "text",
    mime_type: "application/json",
    schema: RECEIPT_RESPONSE_SCHEMA,
  });

  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(result.parsed.amount, 38.5);
  assert.equal(result.parsed.note, "瑞幸咖啡");

  assert.throws(
    () => parseJsonOutput("not-json"),
    (err) => err && err.code === "AI_PARSE_FAILED"
  );

  // 503 / AI_SERVICE_BUSY 自动降级到 gemini-4-hydrogen
  const fallbackModels = [];
  const fallbackClient = {
    interactions: {
      create: async (args) => {
        fallbackModels.push(args.model);
        if (args.model === "gemini-3.5-flash-lite") {
          const busy = new Error("busy");
          busy.code = "AI_SERVICE_BUSY";
          throw busy;
        }
        return {
          output_text: '{"readable":true,"type":"expense","amount":9.55,"date":"2026-12-08","categoryName":"餐饮","accountName":"上海银行信用卡","note":"瑞幸咖啡","confidence":"high"}',
        };
      },
    },
  };
  const fallbackRes = await parseReceiptWithGemini({
    imageBase64: "AAAA",
    mimeType: "image/jpeg",
    client: fallbackClient,
  });
  assert.deepEqual(fallbackModels, ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  assert.equal(fallbackRes.model, "gemini-4-hydrogen");
  assert.equal(fallbackRes.parsed.amount, 9.55);
});

test("ai.handler: normalizeImageInput 与 isValidCalendarDate 校验边界", () => {
  const stripped = normalizeImageInput("data:image/png;base64,QUJDRA==", "");
  assert.equal(stripped.mimeType, "image/png");
  assert.equal(stripped.base64, "QUJDRA==");

  const jpgNormalized = normalizeImageInput("QUJDRA==", "image/jpg");
  assert.equal(jpgNormalized.mimeType, "image/jpeg");

  assert.throws(
    () => normalizeImageInput("", "image/jpeg"),
    (err) => err && err.code === "INVALID_RECEIPT_IMAGE"
  );
  assert.throws(
    () => normalizeImageInput("QUJDRA==", "image/gif"),
    (err) => err && err.code === "INVALID_RECEIPT_IMAGE"
  );
  assert.throws(
    () => normalizeImageInput("A".repeat(4 * 1024 * 1024 + 1), "image/jpeg"),
    (err) => err && err.code === "INVALID_RECEIPT_IMAGE"
  );

  assert.equal(isValidCalendarDate("2026-12-08"), true);
  assert.equal(isValidCalendarDate("2026-02-30"), false);
  assert.equal(isValidCalendarDate("2026/12/08"), false);
});

test("ai.handler: isReceiptFileForUser 与 fileID 云存储拉取识别", async () => {
  assert.equal(
    isReceiptFileForUser("cloud://env-1/receipts/openid_1/ledger_1_123.jpg", "openid_1"),
    true
  );
  assert.equal(
    isReceiptFileForUser("cloud://env-1/receipts/other_user/ledger_1_123.jpg", "openid_1"),
    false
  );
  assert.equal(
    isReceiptFileForUser("cloud://env-1/receipts/openid_1/../secret.jpg", "openid_1"),
    false
  );
  assert.equal(
    isReceiptFileForUser("https://example.com/receipts/openid_1/a.jpg", "openid_1"),
    false
  );

  // PNG magic bytes
  const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const res = await parseReceipt(
    "openid_1",
    {
      ledgerId: "ledger_1",
      fileID: "cloud://env-1/receipts/openid_1/ledger_1_123.png",
      today: "2026-12-08",
    },
    {
      getLedgerForUser: async () => ({ _id: "ledger_1" }),
      assertLedgerActive: () => {},
      getLedgerRole: () => "owner",
      assertWritable: () => {},
      downloadFile: async ({ fileID }) => {
        assert.equal(fileID, "cloud://env-1/receipts/openid_1/ledger_1_123.png");
        return { fileContent: pngBuffer };
      },
      loadCategories: async () => [{ _id: "cat_1", name: "餐饮", type: "expense" }],
      loadAccounts: async () => [{ id: "acc_1", name: "微信零钱" }],
      parseReceiptWithGemini: async (args) => {
        assert.equal(args.mimeType, "image/png");
        assert.equal(args.imageBase64, pngBuffer.toString("base64"));
        return {
          model: "gemini-4-hydrogen",
          parsed: {
            readable: true,
            type: "expense",
            amount: 28,
            date: "2026-12-08",
            categoryName: "餐饮",
            accountName: "微信零钱",
            note: "午饭",
            confidence: "high",
          },
        };
      },
    }
  );
  assert.equal(res.success, true);
  assert.equal(res.data.amount, 28);

  // 拒绝越权 fileID
  await assert.rejects(
    () =>
      parseReceipt(
        "openid_1",
        {
          ledgerId: "ledger_1",
          fileID: "cloud://env-1/receipts/other_user/a.jpg",
        },
        {
          getLedgerForUser: async () => ({ _id: "ledger_1" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "owner",
          assertWritable: () => {},
        }
      ),
    (err) => err && err.code === "INVALID_RECEIPT_IMAGE"
  );
});

test("ai.handler: sanitizeReceiptResult 匹配真实分类与账户并过滤非法金额日期", () => {
  const categories = [
    { _id: "cat_food", name: "餐饮", type: "expense" },
    { _id: "cat_salary", name: "工资", type: "income" },
  ];
  const accounts = [{ id: "acc_wx", name: "微信零钱" }];

  const valid = sanitizeReceiptResult(
    {
      readable: true,
      type: "expense",
      amount: 25.678,
      date: "2026-12-08",
      categoryName: "餐饮",
      accountName: "微信零钱",
      note: "  午餐外卖  ",
      confidence: "high",
    },
    { categories, accounts }
  );
  assert.equal(valid.readable, true);
  assert.equal(valid.records.length, 1);
  assert.deepEqual(valid.records[0], {
    type: "expense",
    amount: 25.68,
    date: "2026-12-08",
    categoryId: "cat_food",
    categoryName: "餐饮",
    accountId: "acc_wx",
    accountName: "微信零钱",
    accountScope: "personal",
    note: "午餐外卖",
    confidence: "high",
  });
  assert.equal(valid.amount, 25.68);
  assert.equal(valid.categoryId, "cat_food");

  // 多笔订单同时识别清洗（如两张支付宝付款通知）
  const multi = sanitizeReceiptResult(
    {
      readable: true,
      records: [
        {
          type: "expense",
          amount: 19.54,
          date: "2026-12-09",
          categoryName: "餐饮",
          accountName: "微信零钱",
          note: "天猫第一店",
          confidence: "high",
        },
        {
          type: "expense",
          amount: 22.98,
          date: "2026-12-09",
          categoryName: "餐饮",
          accountName: "微信零钱",
          note: "天猫第二店",
          confidence: "high",
        },
      ],
    },
    { categories, accounts }
  );
  assert.equal(multi.readable, true);
  assert.equal(multi.records.length, 2);
  assert.equal(multi.records[0].amount, 19.54);
  assert.equal(multi.records[1].amount, 22.98);

  const invalidFields = sanitizeReceiptResult(
    {
      readable: true,
      type: "income",
      amount: -10,
      date: "2026-02-30",
      categoryName: "不存在分类",
      accountName: "不存在账户",
      note: "奖金",
      confidence: "unknown",
    },
    { categories, accounts }
  );
  assert.equal(invalidFields.amount, null);
  assert.equal(invalidFields.date, "");
  assert.equal(invalidFields.categoryId, "");
  assert.equal(invalidFields.accountId, "");
  assert.equal(invalidFields.confidence, "medium");

  const unreadable = sanitizeReceiptResult(
    { readable: false, reason: "图片过于模糊" },
    { categories, accounts }
  );
  assert.deepEqual(unreadable, { readable: false, records: [], reason: "图片过于模糊" });
});

test("ai.handler: parseReceipt 校验只读权限并返回结构化识别结果", async () => {
  await assert.rejects(
    () =>
      parseReceipt(
        "openid_ro",
        { ledgerId: "ledger_1", imageBase64: "QUJDRA==", mimeType: "image/jpeg" },
        {
          getLedgerForUser: async () => ({ _id: "ledger_1" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "readonly",
          assertWritable: (role) => {
            if (role === "readonly") {
              const e = new Error("只读成员无权操作");
              e.code = "FORBIDDEN";
              throw e;
            }
          },
        }
      ),
    (err) => err && err.code === "FORBIDDEN"
  );

  const res = await parseReceipt(
    "openid_owner",
    {
      ledgerId: "ledger_1",
      imageBase64: "QUJDRA==",
      mimeType: "image/png",
      today: "2026-12-08",
    },
    {
      getLedgerForUser: async () => ({ _id: "ledger_1" }),
      assertLedgerActive: () => {},
      getLedgerRole: () => "owner",
      assertWritable: () => {},
      loadCategories: async () => [
        { _id: "cat_1", name: "餐饮", type: "expense" },
        { _id: "cat_2", name: "工资", type: "income" },
      ],
      loadAccounts: async () => [{ id: "acc_1", name: "支付宝" }],
      parseReceiptWithGemini: async (args) => {
        assert.deepEqual(args.expenseCategories, ["餐饮"]);
        assert.deepEqual(args.incomeCategories, ["工资"]);
        assert.deepEqual(args.accounts, ["支付宝"]);
        return {
          model: "gemini-4-hydrogen",
          parsed: {
            readable: true,
            type: "expense",
            amount: 19.9,
            date: "2026-12-08",
            categoryName: "餐饮",
            accountName: "支付宝",
            note: "麦当劳",
            confidence: "high",
          },
        };
      },
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.data.amount, 19.9);
  assert.equal(res.data.categoryId, "cat_1");
  assert.equal(res.data.accountId, "acc_1");
  assert.equal(res.data.model, "gemini-4-hydrogen");
});

function createReceiptScanPage({ callCloudImpl, ledgerId = "ledger_1" } = {}) {
  const toasts = [];
  const invalidated = [];
  const uploads = [];
  let pageConfig = null;
  const savedGlobals = {
    wx: global.wx,
    Page: global.Page,
    getApp: global.getApp,
  };

  global.Page = (cfg) => {
    pageConfig = cfg;
  };
  global.getApp = () => ({
    globalData: {
      openid: "openid_1",
      currentLedger: { _id: ledgerId, name: "日常账本", role: "owner", type: "personal" },
    },
    getHideAmounts: () => false,
    subscribeHideAmounts: () => () => {},
    invalidateDomain: (domain, id) => invalidated.push({ domain, id }),
  });
  global.wx = {
    showToast: (opts) => toasts.push(opts),
    compressImage: ({ src, success }) => success({ tempFilePath: `${src}.compressed.jpg` }),
    cloud: {
      uploadFile: async ({ cloudPath, filePath }) => {
        uploads.push({ cloudPath, filePath });
        return { fileID: `cloud://test/${cloudPath}` };
      },
    },
  };

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === "../../utils/cloud") {
      return { callCloud: callCloudImpl };
    }
    if (request === "../../utils/icons") {
      return {
        DEFAULT_EXPENSE_CATEGORIES: [{ name: "餐饮", icon: "餐饮", iconPath: "/icons/food.svg", family: "orange", softBg: "#fff", ink: "#000" }],
        DEFAULT_INCOME_CATEGORIES: [{ name: "工资", icon: "工资", iconPath: "/icons/salary.svg", family: "green", softBg: "#fff", ink: "#000" }],
        getCategoryMeta: () => ({ icon: "其他", iconPath: "/icons/other.svg", family: "gray", softBg: "#fff", ink: "#000" }),
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  const modulePath = require.resolve("../miniprogram/pkg-record/record/receipt-scan.js");
  delete require.cache[modulePath];
  try {
    require(modulePath);
  } finally {
    Module._load = originalLoad;
  }

  const instance = {
    ...pageConfig,
    data: JSON.parse(JSON.stringify(pageConfig.data)),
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
  instance._contextKey = `openid_1:${ledgerId}`;
  instance.data.ledgerId = ledgerId;
  instance.data.metadataState = "ready";
  instance.data.expenseCategories = [
    { _id: "cat_food", name: "餐饮", icon: "餐饮", iconPath: "/icons/food.svg", softBg: "#fff", ink: "#000" },
  ];
  instance.data.incomeCategories = [
    { _id: "cat_salary", name: "工资", icon: "工资", iconPath: "/icons/salary.svg", softBg: "#fff", ink: "#000" },
  ];
  instance.data.accounts = [
    { id: "acc_wx", name: "微信零钱", scope: "personal", scopeLabel: "" },
  ];

  const restore = () => {
    global.wx = savedGlobals.wx;
    global.Page = savedGlobals.Page;
    global.getApp = savedGlobals.getApp;
    delete require.cache[modulePath];
  };
  return { instance, toasts, invalidated, uploads, restore };
}

test("receipt-scan: 选图先压缩上传云存储传 fileID 识别、微调保存复用 fileID 且不重复上传", async () => {
  const calls = [];
  const { instance, invalidated, uploads, restore } = createReceiptScanPage({
    callCloudImpl: async (route, payload) => {
      calls.push({ route, payload });
      if (route === "ai/receipt/parse") {
        assert.equal(payload.imageBase64, undefined);
        assert.match(payload.fileID, /^cloud:\/\/test\/receipts\/openid_1\//);
        return {
          readable: true,
          type: "expense",
          amount: 42.5,
          date: "2026-12-07",
          categoryId: "cat_food",
          categoryName: "餐饮",
          accountId: "acc_wx",
          accountName: "微信零钱",
          note: "星巴克",
          confidence: "high",
        };
      }
      if (route === "record/create") {
        return { _id: "rec_1" };
      }
      return {};
    },
  });

  try {
    await instance.scanImage("wxfile://tmp_receipt.png");
    assert.equal(uploads.length, 1);
    assert.match(uploads[0].cloudPath, /^receipts\/openid_1\//);
    assert.equal(instance.data.stage, "confirm");
    assert.equal(instance.data.isScanning, false);
    assert.equal(instance.data.canSubmit, true);
    assert.equal(instance.data.draft.amount, "42.5");
    assert.equal(instance.data.draft.categoryId, "cat_food");
    assert.equal(instance.data.draft.accountId, "acc_wx");
    assert.equal(instance.data.draft.note, "星巴克");

    // 用户微调金额与备注后提交，直接复用已上传的 fileID，不重复 uploadFile
    instance.onAmountInput({ detail: { value: "45" } });
    instance.onNoteInput({ detail: { value: "星巴克早餐" } });
    await instance.submitRecord();

    assert.equal(uploads.length, 1);
    assert.equal(instance.data.stage, "done");
    const createCall = calls.find((c) => c.route === "record/create");
    assert.ok(createCall);
    assert.equal(createCall.payload.amount, 45);
    assert.equal(createCall.payload.note, "星巴克早餐");
    assert.equal(createCall.payload.attachmentUrl, instance.data.uploadedFileID);
    assert.deepEqual(invalidated, [
      { domain: "ledger", id: "ledger_1" },
      { domain: "asset", id: "openid_1" },
    ]);
  } finally {
    restore();
  }

  // 不可识别时停留在 input 态并显示原因
  {
    const { instance: badInstance, restore: badRestore } = createReceiptScanPage({
      callCloudImpl: async () => ({ readable: false, reason: "图片过于模糊" }),
    });
    try {
      await badInstance.scanImage("wxfile://blur.jpg");
      assert.equal(badInstance.data.stage, "input");
      assert.equal(badInstance.data.scanError, "图片过于模糊");
    } finally {
      badRestore();
    }
  }

  // 一图多单：识别 2 笔，支持单笔微调并走 record/batch-create-v2 共享凭证批量入账
  {
    const batchCalls = [];
    const { instance: multiInstance, uploads: multiUploads, restore: multiRestore } = createReceiptScanPage({
      callCloudImpl: async (route, payload) => {
        batchCalls.push({ route, payload });
        if (route === "ai/receipt/parse") {
          return {
            readable: true,
            records: [
              {
                type: "expense",
                amount: 19.54,
                date: "2026-12-09",
                categoryId: "cat_food",
                categoryName: "餐饮",
                accountId: "acc_wx",
                accountName: "微信零钱",
                note: "天猫 1",
                confidence: "high",
              },
              {
                type: "expense",
                amount: 22.98,
                date: "2026-12-09",
                categoryId: "cat_food",
                categoryName: "餐饮",
                accountId: "acc_wx",
                accountName: "微信零钱",
                note: "天猫 2",
                confidence: "high",
              },
            ],
          };
        }
        if (route === "record/batch-create-v2") {
          return { status: "committed", count: payload.records.length, recordIds: ["r1", "r2"] };
        }
        return {};
      },
    });
    try {
      await multiInstance.scanImage("wxfile://two_orders.jpg");
      assert.equal(multiInstance.data.stage, "confirm");
      assert.equal(multiInstance.data.records.length, 2);
      assert.equal(multiInstance.data.summary.expenseTotalText, "42.52");
      assert.equal(multiInstance.data.canSubmit, true);

      // 微调第 2 笔备注后批量提交
      multiInstance.onNoteInput({ currentTarget: { dataset: { index: 1 } }, detail: { value: "天猫第二单" } });
      await multiInstance.submitRecord();

      assert.equal(multiUploads.length, 1);
      assert.equal(multiInstance.data.stage, "done");
      assert.equal(multiInstance.data.savedCount, 2);
      const batchCall = batchCalls.find((c) => c.route === "record/batch-create-v2");
      assert.ok(batchCall);
      assert.equal(batchCall.payload.records.length, 2);
      assert.equal(batchCall.payload.records[0].amount, 19.54);
      assert.equal(batchCall.payload.records[1].amount, 22.98);
      assert.equal(batchCall.payload.records[1].note, "天猫第二单");
      assert.equal(batchCall.payload.records[0].attachmentUrl, multiInstance.data.uploadedFileID);
      assert.equal(batchCall.payload.records[1].attachmentUrl, multiInstance.data.uploadedFileID);
    } finally {
      multiRestore();
    }
  }
});

test("receipt-scan: 限流 1 分钟 5 次与 1 天 50 次校验、前端弹窗及 UI 文案清理", async () => {
  const {
    evaluateReceiptRateLimit,
    AI_RECORD_RATE_LIMIT_PER_MINUTE,
    AI_RECORD_RATE_LIMIT_PER_DAY,
  } = require("../cloudfunctions/yueji/shared/financial-brief-rate-limit");

  assert.equal(AI_RECORD_RATE_LIMIT_PER_MINUTE, 5);
  assert.equal(AI_RECORD_RATE_LIMIT_PER_DAY, 50);

  const t0 = Date.UTC(2026, 11, 11, 6, 0, 0);
  let doc = null;
  for (let i = 0; i < 5; i += 1) {
    doc = evaluateReceiptRateLimit(doc, { nowMs: t0 + i * 1000, today: "2026-12-11" });
  }
  assert.throws(
    () => evaluateReceiptRateLimit(doc, { nowMs: t0 + 10000, today: "2026-12-11" }),
    (err) => err && err.code === "RECEIPT_RATE_LIMITED_MINUTE"
  );

  const nearDayLimit = { minuteTimestamps: [], dayKey: "2026-12-11", dayCount: 50 };
  assert.throws(
    () => evaluateReceiptRateLimit(nearDayLimit, { nowMs: t0 + 120000, today: "2026-12-11" }),
    (err) => err && err.code === "RECEIPT_RATE_LIMITED_DAY"
  );

  // parseReceipt 在调用模型前校验限流
  let geminiCalled = false;
  await assert.rejects(
    () =>
      parseReceipt(
        "openid_1",
        { ledgerId: "ledger_1", imageBase64: "QUJDRA==", mimeType: "image/png" },
        {
          getLedgerForUser: async () => ({ _id: "ledger_1" }),
          assertLedgerActive: () => {},
          getLedgerRole: () => "owner",
          assertWritable: () => {},
          consumeRateLimit: async () => {
            const err = new Error("rate limited");
            err.code = "RECEIPT_RATE_LIMITED_MINUTE";
            throw err;
          },
          parseReceiptWithGemini: async () => {
            geminiCalled = true;
            return { parsed: {}, model: "mock" };
          },
        }
      ),
    (err) => err && err.code === "RECEIPT_RATE_LIMITED_MINUTE"
  );
  assert.equal(geminiCalled, false);

  // 前端限流弹窗对齐简报提示
  const { instance, restore } = createReceiptScanPage({
    callCloudImpl: async (route) => {
      if (route === "ai/receipt/parse") {
        const err = new Error("daily limited");
        err.code = "RECEIPT_RATE_LIMITED_DAY";
        throw err;
      }
      return {};
    },
  });
  try {
    await instance.scanImage("wxfile://rate_limit.jpg");
    assert.equal(instance.data.rateLimitModal.visible, true);
    assert.equal(instance.data.rateLimitModal.title, "今日识图次数已采满");
    assert.match(instance.data.rateLimitModal.content, /50 次/);
    assert.equal(instance.data.rateLimitModal.confirmText, "明天再来");
    instance.onCloseRateLimitModal();
    assert.equal(instance.data.rateLimitModal.visible, false);
  } finally {
    restore();
  }

  // 页面 UI 不再包含 Beta 与 "AI 正在识别票据"，且置信度标签使用 view 包裹对齐
  const wxml = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pkg-record/record/receipt-scan.wxml"),
    "utf8"
  );
  const wxss = fs.readFileSync(
    path.join(__dirname, "../miniprogram/pkg-record/record/receipt-scan.wxss"),
    "utf8"
  );
  assert.doesNotMatch(wxml, />Beta</);
  assert.doesNotMatch(wxml, /AI 正在识别票据/);
  assert.match(wxml, /智能识别票据中/);
  assert.match(wxml, /<view class="receipt-confidence-tag/);
  assert.match(wxss, /align-items:\s*center;/);
});
