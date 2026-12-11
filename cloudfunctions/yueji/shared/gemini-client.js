const DEFAULT_RECEIPT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_VOICE_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-4-hydrogen";
const DEFAULT_INSIGHT_MODEL = "gemini-3.5-flash-lite";
const LOCAL_VOICE_REGEX_MODEL = "local-regex";

const RECEIPT_SYSTEM_INSTRUCTION = [
  "你是蜜记账本的票据与支付截图识别助手。请从图片中提取所有独立的已发生个人收支交易，严格按 JSON Schema 返回：",
  "1. 如果图片包含多张独立付款通知、账单列表或多张小票（例如同一截图中出现多笔“付款成功”或“支付成功”卡片），请将每一笔独立交易都提取到 records 数组中。",
  "2. 如果图片是一张包含多个商品明细行与实付合计的小票/订单详情，它属于同一笔消费，只输出 1 条记录（金额取实付总金额），不要把商品行拆成多笔。",
  "3. 金额始终取实付或实收金额，忽略原价、抵扣优惠金额、立减金额和累计节省金额。",
  "4. 若图片模糊、非账单或无法识别任何有效交易，将 readable 设为 false，records 设为 []，并给出简短中文 reason。",
].join("\n");

const RECEIPT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    reason: { type: "string" },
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
          confidence: { type: "string", enum: ["high", "medium", "low"] },
        },
        required: ["type", "amount", "date", "categoryName", "accountName", "note", "confidence"],
      },
    },
  },
  required: ["readable", "records"],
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

// 微信云函数默认 Node 运行时低于 18，缺少全局 fetch / ReadableStream，
// 无法加载 @google/genai SDK，因此这里直接用 Node 内置 https 调用 Interactions REST 接口。
const http = require("http");
const https = require("https");

const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com";
const DEFAULT_API_VERSION = "v1beta";
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

// 命中以下任一模式时，直接放行给大模型，不在本地硬猜
const COMPLEX_VOICE_PATTERNS = [
  /[;；。！？!?、]/, // 多句或并列分隔（单笔内 ASR 停顿逗号允许继续校验单金额）
  /(还有|另外|以及|顺便|然后|接着|再买|又买|又花)/, // 多笔连接词
  /(不对|改一下|改成|其实是|原价|优惠|立减|满减|抵扣|券|打折|凑单|单价|每个|每份|一斤|大概|左右|约)/, // 更正/优惠/约数
  /(取消|退款|退货|待付|没花|没付|未付|转账|充值|提现|还信用卡|还款|借给|借了)/, // 未完成或转账（需走 notices）
  /(上周|下周|这周|星期|礼拜|上个月|月初|月底|\d+月|\d+日|\d+号)/, // 复杂日期
  /[一二三四五六七八九十百千万两]+(?:块|元|毛|角)/, // 中文数字金额
];

const INCOME_KEYWORDS = /(收入|收款|进账|发工资|工资|奖金|红包|报销|兼职|理财收益|分红|赚了|收到|退税)/;

// 常见口语词到分类关键词的轻量映射（仅在命中用户传入的可选分类列表时生效）
const CATEGORY_KEYWORD_HINTS = [
  { keywords: /(早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|吃饭|外卖|奶茶|咖啡|火锅|烧烤|点餐|食堂|零食|水果|买菜|牛肉面|拉面|米线|盖饭|炒饭|快餐|饺子|包子|豆浆|油条|中午吃|晚上吃|早上吃)/, candidates: ["餐饮", "饮食", "美食", "三餐", "买菜"] },
  { keywords: /(打车|滴滴|出租车|地铁|公交|高铁|火车|机票|加油|停车|高速|骑车|共享单车)/, candidates: ["交通", "出行"] },
  { keywords: /(超市|淘宝|京东|拼多多|网购|买衣服|日用品|护肤|化妆品|快递)/, candidates: ["购物", "日用", "百货"] },
  { keywords: /(电影|游戏|充值会员|KTV|旅游|门票|演出|看展)/, candidates: ["娱乐", "休闲", "旅行"] },
  { keywords: /(看病|买药|挂号|体检|医院|牙科)/, candidates: ["医疗", "健康"] },
  { keywords: /(房租|水费|电费|燃气|物业|宽带|话费)/, candidates: ["居住", "居家", "通讯", "水电"] },
  { keywords: /(工资|薪水|发薪|奖金|年终奖)/, candidates: ["工资", "薪资"] },
  { keywords: /(兼职|外快|副业|稿费)/, candidates: ["兼职", "副业"] },
  { keywords: /(理财|利息|分红|基金|股票)/, candidates: ["理财", "投资"] },
];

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
    const deadline = setTimeout(() => {
      req.destroy(createCodeError("TIMEOUT", "AI 识别超时，请重试"));
    }, timeoutMs);
    req.on("close", () => clearTimeout(deadline));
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

// 兼容通过环境变量切换到 Gemma 4 时自动关闭 Thinking，避免输出长推理过程触发云函数 15s 超时。
function buildGenerationConfig(modelName) {
  const normalized = String(modelName || "").toLowerCase();
  if (normalized.startsWith("gemma-4")) {
    return {
      thinking_config: {
        thinking_budget: 0,
      },
    };
  }
  return undefined;
}

function attachModelGenerationConfig(requestBody, modelName) {
  const generationConfig = buildGenerationConfig(modelName);
  if (!generationConfig) return requestBody;
  return {
    ...requestBody,
    generation_config: {
      ...(requestBody.generation_config || {}),
      ...generationConfig,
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
    "请识别这张小票、发票或支付截图（微信支付/支付宝/银行账单等）中的所有独立交易（若有多张付款卡片或账单列表请全部提取，按从上到下顺序放入 records）：",
    "1. type：支出填 expense，收入填 income。",
    "2. amount：实付或实收金额（正数，最多两位小数，忽略优惠/立减/原价）；无法识别填 null。",
    "3. date：交易日期，格式 YYYY-MM-DD；若图中只有月日可结合今天日期推断，只有时间（如 20:53）无日期时可结合今天日期推断或填 \"\"。",
    "4. categoryName：必须严格从对应 type 的可选分类列表中选一个最贴切的名称；无法匹配填 \"\"。",
    "5. accountName：必须严格从可选支付账户列表中选一个最贴切的名称（如余额宝/微信零钱/银行卡等）；无法匹配填 \"\"。",
    "6. note：商户名或简明消费内容（不超过40个字）。",
    "7. 若图片不是账单/小票或完全无法辨认，readable 设为 false，records 设为 []，并在 reason 给出简短中文说明。",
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

function shiftDateYmd(today, offsetDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ""))) return "";
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function matchFromList(text, list = []) {
  if (!Array.isArray(list) || !list.length) return "";
  // 按名称长度降序匹配，避免“微信”抢先匹配掉“微信零钱”
  const sorted = [...list]
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (let i = 0; i < sorted.length; i += 1) {
    if (text.includes(sorted[i])) return sorted[i];
  }
  return "";
}

function matchCategoryName(text, categories = []) {
  // 1. 优先直接命中用户分类原名
  const direct = matchFromList(text, categories);
  if (direct) return direct;

  // 2. 其次通过口语词映射到用户已有的分类列表
  for (let i = 0; i < CATEGORY_KEYWORD_HINTS.length; i += 1) {
    const hint = CATEGORY_KEYWORD_HINTS[i];
    if (!hint.keywords.test(text)) continue;
    for (let j = 0; j < hint.candidates.length; j += 1) {
      const hit = categories.find((cat) => String(cat || "").includes(hint.candidates[j]));
      if (hit) return hit;
    }
  }
  return "";
}

/**
 * 尝试纯离线正则解析简单单笔语音记账。
 * 命中时返回与 VOICE_RESPONSE_SCHEMA 完全一致的对象；不命中返回 null（交由大模型处理）。
 */
function tryParseSimpleVoiceLocally({
  transcript = "",
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  today = "",
} = {}) {
  const raw = String(transcript || "").trim();
  if (!raw || raw.length > 24) return null;

  const normalized = raw.replace(/^[，,。！？!\s]+|[，,。！？!\s]+$/g, "");
  if (!normalized) return null;

  for (let i = 0; i < COMPLEX_VOICE_PATTERNS.length; i += 1) {
    if (COMPLEX_VOICE_PATTERNS[i].test(normalized)) return null;
  }

  // 支持“28块5 / 28元5毛”口语小数，且整句必须只包含唯一一笔金额
  const colloquialMatch = normalized.match(/(\d+)\s*(?:块钱|块|元)\s*(\d)(?:\s*(?:毛|角))?/);
  let amount = 0;
  let amountRegex = null;
  if (colloquialMatch) {
    const withoutColloquial = normalized.replace(colloquialMatch[0], " ");
    if (/\d/.test(withoutColloquial)) return null;
    amount = Number(`${colloquialMatch[1]}.${colloquialMatch[2]}`);
    const escapedToken = colloquialMatch[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    amountRegex = new RegExp(escapedToken);
  } else {
    const numberMatches = normalized.match(/\d+(?:\.\d{1,2})?/g);
    if (!numberMatches || numberMatches.length !== 1) return null;
    amount = Number(numberMatches[0]);
    const escapedAmount = numberMatches[0].replace(".", "\\.");
    amountRegex = new RegExp(`${escapedAmount}(?:\\s*(?:块钱|块|元|rmb|RMB|人民币))?`);
    const invalidUnitRegex = new RegExp(`${escapedAmount}\\s*(?:个|杯|份|斤|瓶|张|次|天|小时|公里|号|月|日)`);
    if (invalidUnitRegex.test(normalized)) return null;
  }

  if (!Number.isFinite(amount) || amount <= 0) return null;

  // 解析相对日期（今天/昨天/前天）
  let date = shiftDateYmd(today, 0);
  let rest = normalized;
  if (/前天/.test(rest)) {
    date = shiftDateYmd(today, -2);
    rest = rest.replace(/前天/g, "");
  } else if (/昨天/.test(rest)) {
    date = shiftDateYmd(today, -1);
    rest = rest.replace(/昨天/g, "");
  } else if (/今天/.test(rest)) {
    date = shiftDateYmd(today, 0);
    rest = rest.replace(/今天/g, "");
  }

  const type = INCOME_KEYWORDS.test(normalized) ? "income" : "expense";
  const categoryList = type === "income" ? incomeCategories : expenseCategories;

  const accountName = matchFromList(normalized, accounts);
  if (accountName) {
    rest = rest.replace(accountName, "");
  }
  const categoryName = matchCategoryName(normalized, categoryList);

  let note = rest
    .replace(amountRegex, "")
    .replace(/(花了|消费了|消费|付了|支付了|支付|用了|买了|支出|收入|收到|收款|进账|用|给|一共|总共)/g, "")
    .replace(/[，,\s]+/g, " ")
    .trim()
    .slice(0, 40);

  if (!note && !categoryName) return null;
  if (!note) note = categoryName;

  return {
    records: [
      {
        type,
        amount,
        date,
        categoryName,
        accountName,
        note,
        sourceText: raw,
        needsAmountReview: false,
        needsTypeReview: false,
      },
    ],
    notices: [],
  };
}

async function createInteractionWithFallback(ai, { targetModel, fallbackModel, requestBody }) {
  let usedModel = targetModel;
  let interaction;
  try {
    interaction = await ai.interactions.create({
      model: targetModel,
      ...attachModelGenerationConfig(requestBody, targetModel),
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
      ...attachModelGenerationConfig(requestBody, fallbackModel),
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
        type: "image",
        data: imageBase64,
        mime_type: mimeType,
      },
      {
        type: "text",
        text: buildReceiptPrompt({ expenseCategories, incomeCategories, accounts, today }),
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
  enableLocalFastPath = true,
  onBeforeRemoteRequest,
} = {}) {
  // 1. 简单单笔口语优先走纯离线正则分流（零延迟、零 Token 消耗）
  const transcriptLength = String(transcript || "").length;
  if (enableLocalFastPath) {
    const localParsed = tryParseSimpleVoiceLocally({
      transcript,
      expenseCategories,
      incomeCategories,
      accounts,
      today,
    });
    if (localParsed) {
      console.info("[VoiceParse][gemini-client]", {
        stage: "ai_entry",
        matchedBy: "local_regex",
        model: LOCAL_VOICE_REGEX_MODEL,
        transcriptLength,
      });
      return { parsed: localParsed, model: LOCAL_VOICE_REGEX_MODEL };
    }
  }

  // 2. 复杂长句、多笔交易或含糊表达，放行给大模型
  if (typeof onBeforeRemoteRequest === "function") {
    await onBeforeRemoteRequest();
  }
  const ai = client || getGeminiClient({ apiKey });
  const targetModel = String(
    model ||
      process.env.GEMINI_VOICE_MODEL ||
      process.env.GEMINI_RECEIPT_MODEL ||
      DEFAULT_VOICE_MODEL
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

  console.info("[VoiceParse][gemini-client]", {
    stage: "ai_entry",
    matchedBy: "gemini_request",
    targetModel,
    fallbackModel: resolvedFallback,
    transcriptLength,
  });

  const { interaction, model: usedModel } = await createInteractionWithFallback(ai, {
    targetModel,
    fallbackModel: resolvedFallback,
    requestBody,
  });

  console.info("[VoiceParse][gemini-client]", {
    stage: "ai_done",
    matchedBy: "gemini_response",
    model: usedModel,
    transcriptLength,
  });

  const rawText = extractInteractionText(interaction);
  const parsed = parseJsonOutput(rawText);
  return { parsed, model: usedModel };
}

async function chooseFinancialBriefWithGemini(candidates, timeoutMs, client = getGeminiClient({ timeoutMs }), options = {}) {
  // 只发送候选 ID、优先级、数值和可用占位符名；不发送账单、分类名、成员或账户身份。
  const tone = ["gentle", "concise", "sharp"].includes(options.tone) ? options.tone : "gentle";
  const isSharedLedger = Boolean(candidates.isSharedLedger);
  const byFinding = (candidates.placeholders && candidates.placeholders.byFinding) || {};
  const input = {
    tone,
    isSharedLedger,
    globalPlaceholders: ["{{asOf}}"],
    findings: candidates.findings.map(({ findingId, priority, label, tone: itemTone, dimension }) => {
      const value = candidates.evidence[findingId].value;
      const metrics = typeof value === "number" || typeof value === "string" ? value :
        Object.fromEntries(["currentCents", "previousCents", "deltaCents", "rate", "baselineMedianCents", "multiple"].filter(key =>
          value && typeof value[key] === "number").map(key => [key, value[key]]));
      return {
        findingId,
        priority,
        label,
        tone: itemTone,
        dimension,
        metrics,
        placeholders: byFinding[findingId] || [],
      };
    }),
    actions: candidates.actions.map(({ actionId, evidenceIds }) => ({ actionId, evidenceIds })),
  };
  const schema = {
    type: "object",
    properties: {
      findingIds: { type: "array", items: { type: "string" } },
      actionIds: { type: "array", items: { type: "string" } },
      headline: { type: "string" },
      summary: { type: "string" },
    },
    required: ["findingIds", "actionIds", "headline", "summary"],
  };
  const toneGuide = tone === "sharp"
    ? (isSharedLedger
      ? "语气要求：直率犀利指出超支或异常，但严禁评价、指责或提及任何家庭成员。"
      : "语气要求：直率犀利指出超支或异常，若整体健康则干脆肯定。")
    : tone === "concise"
      ? "语气要求：极简干练，直接给核心结论。"
      : "语气要求：温和鼓励，好坏都说，延续温暖贴心的小蜜蜂风格。";
  const systemInstruction = [
    "从给定候选选择最多3条发现（必须保留全部priority为0的发现）和最多2条对应已选发现的建议。",
    "用中文撰写headline（4~28字）和summary（8~90字），按「整体→支出→收入」组织。",
    "严禁在headline和summary中直接写出任何阿拉伯数字、货币符号或百分号；所有数字与分类名称必须使用已选发现提供的placeholders或globalPlaceholders中的{{...}}占位符。",
    "仅限记账习惯和预算管理建议，严禁提供投资、借贷或理财产品推荐。",
    toneGuide,
  ].join("");
  const model = process.env.GEMINI_INSIGHT_MODEL || DEFAULT_INSIGHT_MODEL;
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
  const requestBody = {
    store: false,
    system_instruction: systemInstruction,
    input: JSON.stringify(input),
    response_format: { type: "text", mime_type: "application/json", schema },
  };
  const { interaction, model: usedModel } = await createInteractionWithFallback(client, {
    targetModel: model,
    fallbackModel,
    requestBody,
  });
  return { parsed: parseJsonOutput(extractInteractionText(interaction)), model: usedModel };
}

async function prioritizeFinancialBriefWithGemini(input, timeoutMs, client = getGeminiClient({ timeoutMs })) {
  const model = process.env.GEMINI_INSIGHT_MODEL || DEFAULT_INSIGHT_MODEL;
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
  const requestBody = {
    store: false,
    system_instruction: [
      "排序匿名的同账本周期复盘主题，使用户优先处理最有实际影响且可操作的一项。",
      "考虑主因、一次性大额、预算余量、数据缺口。仅使用输入给出的证据和选项。",
      "order 必须包含全部主题 slot 且各一次，首项必须 eligible。priority 必须取首主题的 priorities 中的一项。",
      "action 必须是首主题内与 priority 对应的操作 slot。仅返回规定的 JSON 字段。",
    ].join(" "),
    input: JSON.stringify(input),
    response_format: { type: "text", mime_type: "application/json", schema: {
      type: "object",
      properties: { order: { type: "array", items: { type: "integer" } },
        priority: { type: "string" }, action: { type: "integer" } },
      required: ["order", "priority", "action"],
    } },
  };
  const { interaction, model: usedModel } = await createInteractionWithFallback(client, {
    targetModel: model,
    fallbackModel,
    requestBody,
  });
  return { parsed: parseJsonOutput(extractInteractionText(interaction)), model: usedModel };
}

const FULL_BRIEF_RESPONSE_SCHEMA = {
  type: "object",
  required: ["headline", "cardSummary", "topics"],
  properties: {
    headline: { type: "string" },
    cardSummary: { type: "string" },
    annualProfile: {
      type: "object",
      properties: {
        keyword: { type: "string" },
        peakInsight: { type: "string" },
        nextYearPlan: { type: "string" },
      },
    },
    topics: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      items: {
        type: "object",
        required: ["key", "tag", "title", "explanation", "advice", "evidenceRows", "actionIds", "questions"],
        properties: {
          key: { type: "string" },
          tag: {
            type: "string",
            enum: ["消费变化", "大额影响", "高频习惯", "预算节奏", "周期支出", "收入与结余", "记账完整度"],
          },
          priorityReason: { type: "string" },
          title: { type: "string" },
          explanation: { type: "string" },
          advice: { type: "string" },
          evidenceRows: {
            type: "array",
            maxItems: 4,
            items: {
              type: "object",
              required: ["label", "value"],
              properties: {
                label: { type: "string" },
                value: { type: "string" },
              },
            },
          },
          actionIds: { type: "array", maxItems: 2, items: { type: "string" } },
          questions: {
            type: "array",
            maxItems: 2,
            items: {
              type: "object",
              required: ["id", "label", "answer"],
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                answer: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
};

async function generateFullFinancialBriefWithGemini(
  { mode = "month", tone = "gentle", payload = {} } = {},
  timeoutMs,
  client
) {
  const ai = client || getGeminiClient({ timeoutMs });
  const normalizedTone = ["gentle", "concise", "sharp"].includes(tone) ? tone : "gentle";
  const isSharedLedger = Boolean(payload && payload.isSharedLedger);

  const toneGuide = normalizedTone === "sharp"
    ? (isSharedLedger
      ? "语气要求：直率犀利指出超支或异常，但严禁评价、对比或指责任何家庭成员。"
      : "语气要求：直率犀利指出超支或异常，若整体健康则干脆肯定。")
    : normalizedTone === "concise"
      ? "语气要求：极简干练，直击重点，减少修饰。"
      : "语气要求：温和陪伴，好坏都说，延续温暖贴心的小蜜蜂风格。";

  const systemInstruction = [
    "你是蜜记账本的专业个人与家庭财务分析师。请基于脱敏后的统计快照与精选消费流水样本，挖掘真实消费模式（如偶发大额 vs 日常均值、高频小额累积、周期订阅、周末或季节峰值、储蓄质量与预算节奏），输出克制、具体、可落地的中文财务简报。",
    "强约束：",
    "1. 所有统计总额、占比、同比环比与日期范围必须严格以输入快照为准，禁止自行重新加总或编造不存在的金额、分类或日期。",
    "2. actionIds 必须严格从输入 actionCatalog 中选取 1~2 个合法 id，严禁编造未出现的 id。",
    "3. 仅限记账习惯、消费结构与预算管理建议，严禁提供任何理财、股票、基金、保险或借贷推荐。",
    "4. 当 isSharedLedger === true 时，严禁评价、对比、揣测或指责任何家庭成员。",
    "5. 仅当本周期自身 cashflow.recordCount < 5 时才提示样本不足并温和鼓励继续记账；不要因为没有上期/去年对比数据而判定样本不足。",
    "6. headline 控制在 18 字以内；cardSummary 为 1~2 句精炼摘要（不超过 80 字），适合在洞察页卡片直接展示。",
    toneGuide,
  ].join("\n");

  const comparisonPrompt = payload && payload.hasComparison === false
    ? "重要：上一周期无足够对比数据（hasComparison=false），严禁提及「较去年/同比/较上期」或抱怨「记录不足无法比较」。请完全围绕本周期自身数据，从支出结构占比、月度峰值与消费节奏、高频小额习惯、一次性大额占比、储蓄率与预算规划切入，给出完整且有价值的简报。"
    : "当前存在有效上期对比数据（hasComparison=true），可结合同比/环比变化解释核心驱动因素。";

  const modePrompt = mode === "year"
    ? [
      "当前分析周期为【年度】。",
      comparisonPrompt,
      "请重点分析：全年储蓄率与盈余月数、12 个月收支峰值与低谷成因、全年高频隐形开销大头、收入稳定性与来年预算锚点。",
      "请输出 3~4 个最有价值的 topics，并且必须输出 annualProfile（即使无去年对比，也要根据本年自身数据输出 keyword 年度关键词、peakInsight 本年峰值月份及成因、nextYearPlan 来年预算与储蓄参考）。",
    ].join("\n")
    : [
      "当前分析周期为【月度】。",
      comparisonPrompt,
      "请重点分析：区分一次性大额支出与日常消费基线、挖掘备注中的高频小额消费与疑似周期扣款。",
      payload && payload.isInProgress
        ? "当前月份尚未结束（isInProgress=true），请结合 remainingDays 与预算/近期均值给出剩余天数的日均控制建议。"
        : "当前月份已结束（isInProgress=false），请结合本月结构给出下月分类预算配额建议。",
      "请输出 2~3 个最有价值的 topics。",
    ].join("\n");

  const model = process.env.GEMINI_INSIGHT_MODEL || DEFAULT_INSIGHT_MODEL;
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
  const requestBody = {
    store: false,
    system_instruction: systemInstruction,
    input: `${modePrompt}\n\n输入数据(JSON)：\n${JSON.stringify(payload)}`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: FULL_BRIEF_RESPONSE_SCHEMA,
    },
  };

  const { interaction, model: usedModel } = await createInteractionWithFallback(ai, {
    targetModel: model,
    fallbackModel,
    requestBody,
  });

  const parsed = parseJsonOutput(extractInteractionText(interaction));
  return { parsed, model: usedModel };
}

module.exports = {
  DEFAULT_RECEIPT_MODEL,
  DEFAULT_VOICE_MODEL,
  DEFAULT_FALLBACK_MODEL,
  DEFAULT_INSIGHT_MODEL,
  LOCAL_VOICE_REGEX_MODEL,
  RECEIPT_RESPONSE_SCHEMA,
  RECEIPT_SYSTEM_INSTRUCTION,
  VOICE_SYSTEM_INSTRUCTION,
  VOICE_RESPONSE_SCHEMA,
  FULL_BRIEF_RESPONSE_SCHEMA,
  createCodeError,
  getGeminiClient,
  buildReceiptPrompt,
  buildVoicePrompt,
  extractInteractionText,
  parseJsonOutput,
  tryParseSimpleVoiceLocally,
  parseReceiptWithGemini,
  parseVoiceWithGemini,
  chooseFinancialBriefWithGemini,
  prioritizeFinancialBriefWithGemini,
  generateFullFinancialBriefWithGemini,
};