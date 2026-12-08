const DEFAULT_RECEIPT_MODEL = "gemini-4-hydrogen";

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

let cachedClient = null;
let cachedApiKey = "";

function createCodeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function getGeminiClient({ apiKey, importSdk } = {}) {
  const resolvedKey = String(
    apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ""
  ).trim();
  if (!resolvedKey) {
    throw createCodeError(
      "AI_NOT_CONFIGURED",
      "未配置 Gemini API 密钥（请在云函数环境变量中设置 GEMINI_API_KEY）"
    );
  }

  if (!importSdk && cachedClient && cachedApiKey === resolvedKey) {
    return cachedClient;
  }

  const sdk = importSdk ? await importSdk() : await import("@google/genai");
  const GoogleGenAI = sdk && (sdk.GoogleGenAI || (sdk.default && sdk.default.GoogleGenAI));
  if (typeof GoogleGenAI !== "function") {
    throw createCodeError("AI_SDK_LOAD_FAILED", "Gemini SDK 加载失败");
  }

  const client = new GoogleGenAI({ apiKey: resolvedKey });
  if (!importSdk) {
    cachedClient = client;
    cachedApiKey = resolvedKey;
  }
  return client;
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

async function parseReceiptWithGemini({
  imageBase64,
  mimeType,
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
  model,
  client,
  apiKey,
  importSdk,
} = {}) {
  const ai = client || (await getGeminiClient({ apiKey, importSdk }));
  const targetModel = String(
    model || process.env.GEMINI_RECEIPT_MODEL || DEFAULT_RECEIPT_MODEL
  ).trim();

  const interaction = await ai.interactions.create({
    model: targetModel,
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
  });

  const rawText = extractInteractionText(interaction);
  const parsed = parseJsonOutput(rawText);
  return { parsed, model: targetModel };
}

module.exports = {
  DEFAULT_RECEIPT_MODEL,
  RECEIPT_RESPONSE_SCHEMA,
  RECEIPT_SYSTEM_INSTRUCTION,
  createCodeError,
  getGeminiClient,
  buildReceiptPrompt,
  extractInteractionText,
  parseJsonOutput,
  parseReceiptWithGemini,
};
