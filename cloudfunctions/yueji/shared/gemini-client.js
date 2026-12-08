const DEFAULT_RECEIPT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-4-hydrogen";
const DEFAULT_INSIGHT_MODEL = "gemini-3.5-flash-lite";

const RECEIPT_SYSTEM_INSTRUCTION =
  "你是蜜记账本的票据与支付截图识别助手。请从图片中提取最主要的一笔个人收支交易，严格按 JSON Schema 返回。若图片模糊、非账单或无法识别有效交易，将 readable 设为 false 并给出简短中文 reason。";

const RECEIPT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    type: { type: "string", enum: ["expense", "income"] },
    amount: { type: ["number", "null"] },
    date: { type: "string" },
    categoryName: { type: "string" },
    accountName: { type: "string" },
    note: { type: "string" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    reason: { type: "string" },
  },
  required: [
    "readable",
    "type",
    "amount",
    "date",
    "categoryName",
    "accountName",
    "note",
    "confidence",
  ],
};

const VOICE_SYSTEM_INSTRUCTION = [
  "你是蜜记账本的语音记账批量语义解析助手。请将用户的口语记账文字拆分为结构化收支条目（最多30条），严格按 JSON Schema 返回：",
  "1. 只提取已发生的支出(expense)或收入(income)。",
  "2. 区分实付/实收金额与原价、优惠、单价、合计或更正：如“原价50优惠10实付40”仅记40；“25不对是28”仅记28；只说单价或含糊约数时将 needsAmountReview 设为 true。",
  "3. 若原文出现“取消订单 / 退款未到账 / 待付款 / 没花钱”等未完成交易，不生成 records，放入 notices（code 为 NOT_COMPLETED）。",
  "4. 若原文是自己账户间转账、充值、提现或还信用卡，不生成 records，放入 notices（code 为 TRANSFER_UNSUPPORTED）。",
  "5. date 按今天日期推算相对日期（今天/昨天/前天/上周五等）并输出 YYYY-MM-DD；完全无法确定日期时填 \"\"。",
  "6. categoryName 必须严格从对应 type 的可选分类列表中选一个最贴切的名称；无法匹配填 \"\"。",
  "7. accountName 必须严格从可选支付账户列表中选一个最贴切的名称；无法匹配填 \"\"。",
  "8. note 为简明消费摘要（不超过40字），sourceText 为对应的原句片段。",
].join("\n");

const VOICE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    records: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["expense", "income"] },
          amount: { type: ["number", "null"] },
          date: { type: "string" },
          categoryName: { type: "string" },
          accountName: { type: "string" },
          note: { type: "string" },
          sourceText: { type: "string" },
          needsAmountReview: { type: "boolean" },
          needsTypeReview: { type: "boolean" },
        },
        required: ["type", "amount", "date", "categoryName", "accountName", "note"],
      },
    },
    notices: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: { type: "string", enum: ["NOT_COMPLETED", "TRANSFER_UNSUPPORTED"] },
          sourceText: { type: "string" },
        },
        required: ["code", "sourceText"],
      },
    },
  },
  required: ["records", "notices"],
};

const INSIGHT_SYSTEM_INSTRUCTION = [
  "你是蜜记账本的个人与家庭财务洞察助手。请根据用户当前周期的聚合收支统计，生成简洁、温暖、克制且有实际参考价值的中文财务简报，严格按 JSON Schema 返回：",
  "1. 只依据提供的数据作答，不得编造未出现的金额、商户、分类或趋势。",
  "2. headline：一句话总评当前周期收支或结余状态（不超过24字）。",
  "3. summary：2-3句简明分析，点出核心收支结构、环比变化或预算执行情况（不超过110字）。",
  "4. highlights：1-3条关键观察，每条包含 label（2-8字短标签）、detail（不超过40字具体说明）、tone（positive / warning / neutral）。",
  "5. suggestions：1-2条下一周期的可执行建议（每条不超过40字）。",
].join("\n");

const INSIGHT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    summary: { type: "string" },
    highlights: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          detail: { type: "string" },
          tone: { type: "string", enum: ["positive", "warning", "neutral"] },
        },
        required: ["label", "detail", "tone"],
      },
    },
    suggestions: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["headline", "summary", "highlights", "suggestions"],
};

// 微信云函数默认 Node 运行时低于 18，缺少全局 fetch / ReadableStream，
// 无法加载 @google/genai SDK，因此这里直接用 Node 内置 https 调用 Interactions REST 接口。
const http = require("http");
const https = require("https");

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_API_VERSION = "v1beta";
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

function createCodeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function resolveApiKey(apiKey) {
  const resolvedKey = String(
    apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ""
  ).trim();
  if (!resolvedKey) {
    throw createCodeError(
      "AI_NOT_CONFIGURED",
      "未配置 Gemini API 密钥（请在云函数环境变量中设置 GEMINI_API_KEY）"
    );
  }
  return resolvedKey;
}

function mapHttpError(statusCode, bodyText) {
  let apiMessage = "";
  try {
    const parsed = JSON.parse(bodyText);
    apiMessage = (parsed && parsed.error && parsed.error.message) || "";
  } catch (e) {
    apiMessage = "";
  }
  if (statusCode === 429 || statusCode === 503) {
    return createCodeError("AI_SERVICE_BUSY", "AI 服务繁忙，请稍后重试");
  }
  if (statusCode === 401 || statusCode === 403) {
    return createCodeError("AI_AUTH_FAILED", "Gemini API 密钥无效或无权限，请检查 GEMINI_API_KEY");
  }
  if (statusCode === 400) {
    return createCodeError("AI_BAD_REQUEST", apiMessage ? `AI 请求参数有误：${apiMessage}` : "AI 请求参数有误");
  }
  return createCodeError("AI_REQUEST_FAILED", `AI 服务请求失败（HTTP ${statusCode}）`);
}

function postJson(urlString, apiKey, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(urlString);
    } catch (e) {
      reject(createCodeError("AI_NOT_CONFIGURED", "GEMINI_BASE_URL 格式无效"));
      return;
    }
    const body = JSON.stringify(payload);
    const isHttp = url.protocol === "http:";
    const transport = isHttp ? http : https;
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttp ? 80 : 443),
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "x-goog-api-key": apiKey,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(mapHttpError(res.statusCode, text));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (e) {
            reject(createCodeError("AI_PARSE_FAILED", "AI 返回结果解析失败，请重试"));
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(createCodeError("TIMEOUT", "AI 识别超时，请重试"));
    });
    req.on("error", (err) => {
      if (err && err.code === "TIMEOUT") {
        reject(err);
        return;
      }
      reject(createCodeError("AI_NETWORK_ERROR", "无法连接 AI 服务，请检查云函数网络或配置 GEMINI_BASE_URL"));
    });
    req.write(body);
    req.end();
  });
}

// 返回与 SDK 形状一致的轻量客户端（client.interactions.create），便于测试注入替换。
function getGeminiClient({ apiKey, baseUrl, timeoutMs } = {}) {
  const resolvedKey = resolveApiKey(apiKey);
  const resolvedBase = String(baseUrl || process.env.GEMINI_BASE_URL || DEFAULT_BASE_URL)
    .trim()
    .replace(/\/+$/, "");
  const endpoint = `${resolvedBase}/${DEFAULT_API_VERSION}/interactions`;
  const requestTimeout = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_REQUEST_TIMEOUT_MS;
  return {
    interactions: {
      create: (params) => postJson(endpoint, resolvedKey, params, requestTimeout),
    },
  };
}

function buildReceiptPrompt({
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
} = {}) {
  const expText = expenseCategories.length ? expenseCategories.join("、") : "餐饮、购物、交通、其他";
  const incText = incomeCategories.length ? incomeCategories.join("、") : "工资、兼职、理财、其他";
  const accText = accounts.length ? accounts.join("、") : "（无预设账户）";

  return [
    `今天日期：${today || "未知"}`,
    `可选支出分类：${expText}`,
    `可选收入分类：${incText}`,
    `可选支付账户：${accText}`,
    "请识别这张小票、发票或支付截图（微信支付/支付宝/银行账单等）中的主要一笔交易：",
    "1. type：支出填 expense，收入填 income。",
    "2. amount：实付或实收总金额（正数，最多两位小数）；无法识别填 null。",
    "3. date：交易日期，格式 YYYY-MM-DD；若图中只有月日可结合今天日期推断，完全没有日期填 \"\"。",
    "4. categoryName：必须严格从对应 type 的可选分类列表中选一个最贴切的名称；无法匹配填 \"\"。",
    "5. accountName：必须严格从可选支付账户列表中选一个最贴切的名称（如微信零钱/银行卡等）；无法匹配填 \"\"。",
    "6. note：商户名或简明消费内容（不超过40个字）。",
    "7. 若图片不是账单/小票或完全无法辨认，readable 设为 false，并在 reason 给出简短中文说明。",
  ].join("\n");
}

function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== "object") return "";
  if (typeof interaction.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text;
  }
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!step || step.type !== "model_output" || !Array.isArray(step.content)) continue;
    const texts = step.content
      .filter((part) => part && part.type === "text" && typeof part.text === "string")
      .map((part) => part.text);
    if (texts.length) return texts.join("");
  }
  return "";
}

function parseJsonOutput(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    throw createCodeError("AI_PARSE_FAILED", "AI 返回结果为空，请重试");
  }
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    return parsed;
  } catch (error) {
    throw createCodeError("AI_PARSE_FAILED", "AI 返回结果解析失败，请重试");
  }
}

function buildVoicePrompt({
  transcript = "",
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
} = {}) {
  const expText = expenseCategories.length ? expenseCategories.join("、") : "餐饮、购物、交通、其他";
  const incText = incomeCategories.length ? incomeCategories.join("、") : "工资、兼职、理财、其他";
  const accText = accounts.length ? accounts.join("、") : "（无预设账户）";

  return [
    `今天日期：${today || "未知"}`,
    `可选支出分类：${expText}`,
    `可选收入分类：${incText}`,
    `可选支付账户：${accText}`,
    "请解析以下语音记账原文：",
    String(transcript || "").trim(),
  ].join("\n");
}

async function createInteractionWithFallback(ai, { targetModel, fallbackModel, requestBody }) {
  let usedModel = targetModel;
  let interaction;
  try {
    interaction = await ai.interactions.create({
      model: targetModel,
      ...requestBody,
    });
  } catch (error) {
    const canFallback =
      error &&
      error.code === "AI_SERVICE_BUSY" &&
      fallbackModel &&
      fallbackModel !== targetModel;
    if (!canFallback) throw error;
    usedModel = fallbackModel;
    interaction = await ai.interactions.create({
      model: fallbackModel,
      ...requestBody,
    });
  }
  return { interaction, model: usedModel };
}

async function parseReceiptWithGemini({
  imageBase64,
  mimeType,
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
  model,
  fallbackModel,
  client,
  apiKey,
} = {}) {
  const ai = client || getGeminiClient({ apiKey });
  const targetModel = String(
    model || process.env.GEMINI_RECEIPT_MODEL || DEFAULT_RECEIPT_MODEL
  ).trim();
  const resolvedFallback = String(
    fallbackModel !== undefined
      ? fallbackModel
      : (process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL)
  ).trim();

  const requestBody = {
    store: false,
    system_instruction: RECEIPT_SYSTEM_INSTRUCTION,
    input: [
      {
        type: "text",
        text: buildReceiptPrompt({ expenseCategories, incomeCategories, accounts, today }),
      },
      {
        type: "image",
        data: imageBase64,
        mime_type: mimeType,
      },
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: RECEIPT_RESPONSE_SCHEMA,
    },
  };

  const { interaction, model: usedModel } = await createInteractionWithFallback(ai, {
    targetModel,
    fallbackModel: resolvedFallback,
    requestBody,
  });

  const rawText = extractInteractionText(interaction);
  const parsed = parseJsonOutput(rawText);
  return { parsed, model: usedModel };
}

async function parseVoiceWithGemini({
  transcript = "",
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
  model,
  fallbackModel,
  client,
  apiKey,
} = {}) {
  const ai = client || getGeminiClient({ apiKey });
  const targetModel = String(
    model || process.env.GEMINI_RECEIPT_MODEL || DEFAULT_RECEIPT_MODEL
  ).trim();
  const resolvedFallback = String(
    fallbackModel !== undefined
      ? fallbackModel
      : (process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL)
  ).trim();

  const requestBody = {
    store: false,
    system_instruction: VOICE_SYSTEM_INSTRUCTION,
    input: buildVoicePrompt({
      transcript,
      expenseCategories,
      incomeCategories,
      accounts,
      today,
    }),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: VOICE_RESPONSE_SCHEMA,
    },
  };

  const { interaction, model: usedModel } = await createInteractionWithFallback(ai, {
    targetModel,
    fallbackModel: resolvedFallback,
    requestBody,
  });

  const rawText = extractInteractionText(interaction);
  const parsed = parseJsonOutput(rawText);
  return { parsed, model: usedModel };
}

function buildInsightPrompt({
  mode = "month",
  type = "expense",
  periodLabel = "",
  totalAmount = 0,
  previousAmount = null,
  totalCount = 0,
  expenseTotal = 0,
  incomeTotal = 0,
  budgetAmount = 0,
  topCategories = [],
  topAccounts = [],
  topRecords = [],
} = {}) {
  const modeLabel = mode === "year" ? "年度" : mode === "all" ? "全部历史" : "月度";
  const typeLabel = type === "income" ? "收入" : type === "balance" ? "结余" : "支出";
  const lines = [
    `统计维度：${modeLabel} · ${typeLabel}视角`,
    `账期：${periodLabel || "当前周期"}`,
    `本期${typeLabel}总额：¥${Number(totalAmount || 0).toFixed(2)}（共 ${Number(totalCount || 0)} 笔）`,
  ];

  if (previousAmount !== null && previousAmount !== undefined && Number.isFinite(Number(previousAmount))) {
    lines.push(`上一周期${typeLabel}总额：¥${Number(previousAmount).toFixed(2)}`);
  }
  if (type === "balance") {
    lines.push(
      `本期总收入：¥${Number(incomeTotal || 0).toFixed(2)}，总支出：¥${Number(expenseTotal || 0).toFixed(2)}`
    );
  }
  if (Number(budgetAmount) > 0) {
    lines.push(`当期预算：¥${Number(budgetAmount).toFixed(2)}`);
  }
  if (Array.isArray(topCategories) && topCategories.length > 0) {
    const catText = topCategories
      .map((c) => `${c.name} ¥${Number(c.amount || 0).toFixed(2)}（${c.percent || "0%"}，${c.count || 0}笔）`)
      .join("；");
    lines.push(`主要分类：${catText}`);
  }
  if (Array.isArray(topAccounts) && topAccounts.length > 0) {
    const accText = topAccounts
      .map((a) => `${a.name} ¥${Number(a.amount || 0).toFixed(2)}（${a.percent || "0%"}）`)
      .join("；");
    lines.push(`主要账户：${accText}`);
  }
  if (Array.isArray(topRecords) && topRecords.length > 0) {
    const recText = topRecords
      .map((r) => `${r.categoryName || "其他"} ¥${Number(r.amount || 0).toFixed(2)}（${r.date || ""}）`)
      .join("；");
    lines.push(`大额单笔：${recText}`);
  }

  return lines.join("\n");
}

async function generateAnalysisInsightWithGemini({
  summaryInput = {},
  model,
  fallbackModel,
  client,
  apiKey,
} = {}) {
  const ai = client || getGeminiClient({ apiKey });
  const targetModel = String(
    model || process.env.GEMINI_INSIGHT_MODEL || DEFAULT_INSIGHT_MODEL
  ).trim();
  const resolvedFallback = String(
    fallbackModel !== undefined
      ? fallbackModel
      : (process.env.GEMINI_INSIGHT_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL)
  ).trim();

  const requestBody = {
    store: false,
    system_instruction: INSIGHT_SYSTEM_INSTRUCTION,
    input: buildInsightPrompt(summaryInput),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: INSIGHT_RESPONSE_SCHEMA,
    },
  };

  const { interaction, model: usedModel } = await createInteractionWithFallback(ai, {
    targetModel,
    fallbackModel: resolvedFallback,
    requestBody,
  });

  const rawText = extractInteractionText(interaction);
  const parsed = parseJsonOutput(rawText);
  return { parsed, model: usedModel };
}

module.exports = {
  DEFAULT_RECEIPT_MODEL,
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_INSIGHT_MODEL,
  RECEIPT_RESPONSE_SCHEMA,
  RECEIPT_SYSTEM_INSTRUCTION,
  VOICE_SYSTEM_INSTRUCTION,
  VOICE_RESPONSE_SCHEMA,
  INSIGHT_SYSTEM_INSTRUCTION,
  INSIGHT_RESPONSE_SCHEMA,
  createCodeError,
  getGeminiClient,
  buildReceiptPrompt,
  buildVoicePrompt,
  buildInsightPrompt,
  extractInteractionText,
  parseJsonOutput,
  parseReceiptWithGemini,
  parseVoiceWithGemini,
  generateAnalysisInsightWithGemini,
};
