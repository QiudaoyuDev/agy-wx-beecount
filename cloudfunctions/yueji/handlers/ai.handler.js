const cloud = require("wx-server-sdk");
const { assertLedgerActive } = require("../shared/ledger-state");
const {
  db,
  ok,
  getLedgerForUser,
  getLedgerRole,
  assertReadable,
  assertWritable,
} = require("../shared/helpers");
const { isAccountAllowedInLedger } = require("../shared/asset-accounts");
const {
  createCodeError,
  parseReceiptWithGemini,
  parseVoiceWithGemini,
  chooseFinancialBriefWithGemini,
  prioritizeFinancialBriefWithGemini,
  generateFullFinancialBriefWithGemini,
} = require("../shared/gemini-client");

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BASE64_LENGTH = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_AMOUNT = 99999999;
const MAX_VOICE_TRANSCRIPT_LENGTH = 400;
const MAX_VOICE_RECORDS = 30;
const ALLOWED_NOTICE_CODES = new Set(["NOT_COMPLETED", "TRANSFER_UNSUPPORTED"]);

function isReceiptFileForUser(fileID, openid) {
  if (!openid || typeof fileID !== "string") return false;
  const trimmed = fileID.trim();
  if (!trimmed || trimmed.length > 512 || !trimmed.startsWith("cloud://")) return false;
  const pathStart = trimmed.indexOf("/", "cloud://".length);
  if (pathStart <= "cloud://".length) return false;
  const cloudPath = trimmed.slice(pathStart + 1);
  if (!cloudPath || cloudPath.includes("..")) return false;
  const parts = cloudPath.split("/");
  return parts.length === 3 && parts[0] === "receipts" && parts[1] === openid && Boolean(parts[2]);
}

function detectMimeFromBuffer(buf, fallbackMime) {
  if (Buffer.isBuffer(buf) && buf.length >= 12) {
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return "image/jpeg";
    }
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return "image/png";
    }
    if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") {
      return "image/webp";
    }
  }
  const normalized = normalizeMimeType(fallbackMime);
  if (ALLOWED_MIME_TYPES.has(normalized)) return normalized;
  throw createCodeError("INVALID_RECEIPT_IMAGE", "仅支持 JPG、PNG 或 WebP 图片");
}

async function resolveReceiptImageInput(openid, data = {}, deps = {}) {
  const fileID = typeof data.fileID === "string" ? data.fileID.trim() : "";
  if (fileID) {
    if (!isReceiptFileForUser(fileID, openid)) {
      throw createCodeError("INVALID_RECEIPT_IMAGE", "票据文件无效或无权访问");
    }
    const downloadFileFn = deps.downloadFile || ((opts) => cloud.downloadFile(opts));
    const res = await downloadFileFn({ fileID });
    const fileContent = res && res.fileContent;
    if (!Buffer.isBuffer(fileContent) || fileContent.length === 0) {
      throw createCodeError("INVALID_RECEIPT_IMAGE", "票据图片读取失败，请重新上传");
    }
    if (fileContent.length > MAX_IMAGE_BYTES) {
      throw createCodeError("INVALID_RECEIPT_IMAGE", "图片过大，请压缩或裁剪后重试");
    }
    const mimeType = detectMimeFromBuffer(fileContent, data.mimeType);
    return { base64: fileContent.toString("base64"), mimeType };
  }
  return normalizeImageInput(data.imageBase64, data.mimeType);
}

function normalizeMimeType(mimeType) {
  const lower = String(mimeType || "").trim().toLowerCase();
  if (lower === "image/jpg") return "image/jpeg";
  return lower;
}

function normalizeImageInput(imageBase64, mimeType) {
  let raw = typeof imageBase64 === "string" ? imageBase64.trim() : "";
  let resolvedMime = normalizeMimeType(mimeType);

  const dataUrlMatch = raw.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    if (!resolvedMime) {
      resolvedMime = normalizeMimeType(dataUrlMatch[1]);
    }
    raw = dataUrlMatch[2].trim();
  }

  raw = raw.replace(/\s+/g, "");
  if (!raw) {
    throw createCodeError("INVALID_RECEIPT_IMAGE", "请提供需要识别的票据图片");
  }
  if (raw.length > MAX_BASE64_LENGTH) {
    throw createCodeError("INVALID_RECEIPT_IMAGE", "图片过大，请压缩或裁剪后重试");
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(raw)) {
    throw createCodeError("INVALID_RECEIPT_IMAGE", "票据图片编码格式无效");
  }
  if (!resolvedMime) {
    resolvedMime = "image/jpeg";
  }
  if (!ALLOWED_MIME_TYPES.has(resolvedMime)) {
    throw createCodeError("INVALID_RECEIPT_IMAGE", "仅支持 JPG、PNG 或 WebP 图片");
  }

  return { base64: raw, mimeType: resolvedMime };
}

function isValidCalendarDate(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function getBeijingTodayYMD(nowMs = Date.now()) {
  const dt = new Date(nowMs + 8 * 60 * 60 * 1000);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function findBestNamedMatch(candidates, rawName) {
  const target = String(rawName || "").trim();
  if (!target || !Array.isArray(candidates) || !candidates.length) return null;
  const exact = candidates.find((item) => String(item && item.name ? item.name : "").trim() === target);
  if (exact) return exact;
  const lowerTarget = target.toLowerCase();
  return (
    candidates.find(
      (item) => String(item && item.name ? item.name : "").trim().toLowerCase() === lowerTarget
    ) || null
  );
}

function sanitizeSingleReceiptRecord(raw, { categories = [], accounts = [] } = {}) {
  const entry = raw && typeof raw === "object" ? raw : {};
  const type = entry.type === "income" ? "income" : "expense";
  const parsedAmount = Number(entry.amount);
  const amount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= MAX_AMOUNT
      ? Math.round(parsedAmount * 100) / 100
      : null;

  const dateText = typeof entry.date === "string" ? entry.date.trim() : "";
  const date = isValidCalendarDate(dateText) ? dateText : "";

  const typedCategories = (Array.isArray(categories) ? categories : []).filter(
    (c) => c && c.type === type
  );
  const matchedCategory = findBestNamedMatch(typedCategories, entry.categoryName);
  const matchedAccount = findBestNamedMatch(accounts, entry.accountName);

  const note = String(entry.note || "").trim().slice(0, 80);
  const confidence = ["high", "medium", "low"].includes(entry.confidence)
    ? entry.confidence
    : "medium";

  return {
    type,
    amount,
    date,
    categoryId: matchedCategory ? String(matchedCategory._id || matchedCategory.id || "") : "",
    categoryName: matchedCategory ? String(matchedCategory.name || "") : "",
    accountId: matchedAccount ? String(matchedAccount.id || matchedAccount._id || "") : "",
    accountName: matchedAccount ? String(matchedAccount.name || "") : "",
    accountScope: matchedAccount ? String(matchedAccount.scope || "personal") : "",
    note,
    confidence,
  };
}

function sanitizeReceiptResult(raw, { categories = [], accounts = [] } = {}) {
  if (!raw || raw.readable === false) {
    return {
      readable: false,
      records: [],
      reason: String((raw && raw.reason) || "未能从图片中识别出有效账单信息")
        .trim()
        .slice(0, 80),
    };
  }

  // 支持新版多单 records 数组，同时向后兼容旧版单对象结构
  const rawList = Array.isArray(raw.records)
    ? raw.records
    : raw.amount !== undefined || raw.type !== undefined || raw.note !== undefined
    ? [raw]
    : [];

  const records = rawList
    .slice(0, MAX_VOICE_RECORDS)
    .map((item) => sanitizeSingleReceiptRecord(item, { categories, accounts }));

  if (!records.length) {
    return {
      readable: false,
      records: [],
      reason: String((raw && raw.reason) || "未能从图片中识别出有效账单信息")
        .trim()
        .slice(0, 80),
    };
  }

  const first = records[0];
  return {
    readable: true,
    records,
    // 向后兼容旧客户端单笔顶层字段
    ...first,
  };
}

async function defaultLoadCategories(ledgerId) {
  const res = await db
    .collection("categories")
    .where({ ledgerId })
    .orderBy("sort", "asc")
    .limit(200)
    .get();
  return (res && res.data) || [];
}

async function defaultLoadAccounts(openid, ledgerId) {
  const [personalRes, ledgerRes] = await Promise.all([
    db.collection("accounts").where({ ownerOpenid: openid }).limit(200).get(),
    db
      .collection("accounts")
      .where({ scope: "ledger", ledgerId })
      .limit(200)
      .get(),
  ]);
  const combined = [...((personalRes && personalRes.data) || []), ...((ledgerRes && ledgerRes.data) || [])];
  const deduped = [];
  const seen = new Set();
  for (const acc of combined) {
    if (!acc || acc.deletedAt) continue;
    const key = String(acc._id || acc.id || "");
    if (!key || seen.has(key)) continue;
    if (!isAccountAllowedInLedger(acc, ledgerId)) continue;
    seen.add(key);
    deduped.push({
      id: String(acc.id || acc._id || ""),
      name: String(acc.name || ""),
      scope: String(acc.scope || "personal"),
    });
  }
  return deduped;
}

async function parseReceipt(openid, data = {}, deps = {}) {
  const getLedgerForUserFn = deps.getLedgerForUser || getLedgerForUser;
  const assertLedgerActiveFn = deps.assertLedgerActive || assertLedgerActive;
  const getLedgerRoleFn = deps.getLedgerRole || getLedgerRole;
  const assertWritableFn = deps.assertWritable || assertWritable;
  const loadCategoriesFn = deps.loadCategories || defaultLoadCategories;
  const loadAccountsFn = deps.loadAccounts || defaultLoadAccounts;
  const parseReceiptWithGeminiFn = deps.parseReceiptWithGemini || parseReceiptWithGemini;

  const ledger = await getLedgerForUserFn(openid, data.ledgerId);
  assertLedgerActiveFn(ledger);
  const role = getLedgerRoleFn(openid, ledger);
  assertWritableFn(role);

  const { base64, mimeType } = await resolveReceiptImageInput(openid, data, {
    downloadFile: deps.downloadFile,
  });

  const beijingToday = getBeijingTodayYMD();
  if (typeof deps.consumeRateLimit === "function") {
    await deps.consumeRateLimit({ db, openid, today: beijingToday });
  } else if (!deps.parseReceiptWithGemini) {
    const { consumeReceiptRateLimit } = require("../shared/financial-brief-rate-limit");
    await consumeReceiptRateLimit({ db, openid, today: beijingToday });
  }

  const [categories, accounts] = await Promise.all([
    loadCategoriesFn(ledger._id),
    loadAccountsFn(openid, ledger._id),
  ]);

  const expenseCategories = categories
    .filter((c) => c && c.type === "expense" && c.name)
    .map((c) => String(c.name));
  const incomeCategories = categories
    .filter((c) => c && c.type === "income" && c.name)
    .map((c) => String(c.name));
  const accountNames = accounts.filter((a) => a && a.name).map((a) => String(a.name));
  const today = isValidCalendarDate(data.today) ? data.today.trim() : getBeijingTodayYMD();

  const { parsed, model } = await parseReceiptWithGeminiFn({
    imageBase64: base64,
    mimeType,
    expenseCategories,
    incomeCategories,
    accounts: accountNames,
    today,
  });

  const sanitized = sanitizeReceiptResult(parsed, { categories, accounts });
  return ok({
    ...sanitized,
    model,
  });
}

function sanitizeVoiceResult(raw, { categories = [], accounts = [] } = {}) {
  const rawRecords = raw && Array.isArray(raw.records) ? raw.records : [];
  const rawNotices = raw && Array.isArray(raw.notices) ? raw.notices : [];

  const records = rawRecords.slice(0, MAX_VOICE_RECORDS).map((item) => {
    const entry = item && typeof item === "object" ? item : {};
    const type = entry.type === "income" ? "income" : "expense";
    const parsedAmount = Number(entry.amount);
    const amount =
      Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= MAX_AMOUNT
        ? Math.round(parsedAmount * 100) / 100
        : null;

    const dateText = typeof entry.date === "string" ? entry.date.trim() : "";
    const date = isValidCalendarDate(dateText) ? dateText : "";

    const typedCategories = (Array.isArray(categories) ? categories : []).filter(
      (c) => c && c.type === type
    );
    const matchedCategory = findBestNamedMatch(typedCategories, entry.categoryName);
    const matchedAccount = findBestNamedMatch(accounts, entry.accountName);

    const issues = [];
    if (!amount) issues.push("MISSING_AMOUNT");
    if (!date) issues.push("INVALID_DATE");
    if (entry.needsAmountReview && amount) issues.push("AMBIGUOUS_AMOUNT");
    if (entry.needsTypeReview) issues.push("AMBIGUOUS_TYPE");

    return {
      type,
      amount,
      date,
      categoryId: matchedCategory ? String(matchedCategory._id || matchedCategory.id || "") : "",
      categoryName: matchedCategory ? String(matchedCategory.name || "") : "",
      accountId: matchedAccount ? String(matchedAccount.id || matchedAccount._id || "") : "",
      accountName: matchedAccount ? String(matchedAccount.name || "") : "",
      accountScope: matchedAccount ? String(matchedAccount.scope || "personal") : "",
      note: String(entry.note || "").trim().slice(0, 80),
      sourceText: String(entry.sourceText || "").trim().slice(0, 120),
      issues,
    };
  });

  const notices = rawNotices
    .slice(0, 10)
    .filter((n) => n && ALLOWED_NOTICE_CODES.has(n.code))
    .map((n) => ({
      code: n.code,
      sourceText: String(n.sourceText || "").trim().slice(0, 120),
    }));

  return { records, notices };
}

async function parseVoice(openid, data = {}, deps = {}) {
  const getLedgerForUserFn = deps.getLedgerForUser || getLedgerForUser;
  const assertLedgerActiveFn = deps.assertLedgerActive || assertLedgerActive;
  const getLedgerRoleFn = deps.getLedgerRole || getLedgerRole;
  const assertWritableFn = deps.assertWritable || assertWritable;
  const loadCategoriesFn = deps.loadCategories || defaultLoadCategories;
  const loadAccountsFn = deps.loadAccounts || defaultLoadAccounts;
  const parseVoiceWithGeminiFn = deps.parseVoiceWithGemini || parseVoiceWithGemini;

  const ledger = await getLedgerForUserFn(openid, data.ledgerId);
  assertLedgerActiveFn(ledger);
  const role = getLedgerRoleFn(openid, ledger);
  assertWritableFn(role);

  const transcript = typeof data.transcript === "string" ? data.transcript.trim() : "";
  if (!transcript) {
    throw createCodeError("INVALID_VOICE_TRANSCRIPT", "请先输入或说出需要解析的记账内容");
  }
  if (transcript.length > MAX_VOICE_TRANSCRIPT_LENGTH) {
    throw createCodeError("INVALID_VOICE_TRANSCRIPT", "语音文本超过 400 字，请拆开后解析");
  }

  const [categories, accounts] = await Promise.all([
    loadCategoriesFn(ledger._id),
    loadAccountsFn(openid, ledger._id),
  ]);

  const expenseCategories = categories
    .filter((c) => c && c.type === "expense" && c.name)
    .map((c) => String(c.name));
  const incomeCategories = categories
    .filter((c) => c && c.type === "income" && c.name)
    .map((c) => String(c.name));
  const accountNames = accounts.filter((a) => a && a.name).map((a) => String(a.name));
  const today = isValidCalendarDate(data.today) ? data.today.trim() : getBeijingTodayYMD();
  const beijingToday = getBeijingTodayYMD();
  const onBeforeRemoteRequest = async () => {
    if (typeof deps.consumeRateLimit === "function") {
      await deps.consumeRateLimit({ db, openid, today: beijingToday });
    } else if (!deps.parseVoiceWithGemini) {
      const { consumeVoiceRateLimit } = require("../shared/financial-brief-rate-limit");
      await consumeVoiceRateLimit({ db, openid, today: beijingToday });
    }
  };

  const { parsed, model } = await parseVoiceWithGeminiFn({
    transcript,
    expenseCategories,
    incomeCategories,
    accounts: accountNames,
    today,
    onBeforeRemoteRequest,
  });

  const sanitized = sanitizeVoiceResult(parsed, { categories, accounts });
  return ok({
    ...sanitized,
    model,
  });
}

function sanitizeInsightResult(raw) {
  if (!raw || typeof raw !== "object") {
    throw createCodeError("AI_PARSE_FAILED", "AI 简报格式异常，请重试");
  }
  const headline = String(raw.headline || "").trim().slice(0, 48);
  const summary = String(raw.summary || "").trim().slice(0, 200);
  if (!headline || !summary) {
    throw createCodeError("AI_PARSE_FAILED", "AI 简报内容不完整，请重试");
  }
  const highlights = (Array.isArray(raw.highlights) ? raw.highlights : [])
    .slice(0, 3)
    .map((item) => ({
      label: String((item && item.label) || "").trim().slice(0, 16),
      detail: String((item && item.detail) || "").trim().slice(0, 80),
      tone: ["positive", "warning", "neutral"].includes(item && item.tone)
        ? item.tone
        : "neutral",
    }))
    .filter((item) => item.label && item.detail);

  const suggestions = (Array.isArray(raw.suggestions) ? raw.suggestions : [])
    .slice(0, 2)
    .map((s) => String(s || "").trim().slice(0, 80))
    .filter(Boolean);

  return {
    headline,
    summary,
    highlights,
    suggestions,
  };
}

async function defaultLoadInsight({ ledgerId, mode, anchor, id }) {
  const { readDoc } = require("../shared/financial-brief-store");
  const collection = db.collection("aiInsights");
  const current = await readDoc(collection.doc(id));
  if (current && current.headline) return current;
  const res = await collection.where({ ledgerId, mode, anchor }).limit(100).get();
  const legacy = (res.data || []).filter(item => item.headline).sort((a, b) => Number(b.generatedAt || 0) - Number(a.generatedAt || 0))[0];
  return legacy ? { ...legacy, generationState: current && current.generationState } : current;
}

async function getAnalysisInsight(openid, data = {}, deps = {}) {
  const { identity, publicBrief } = require("../shared/financial-brief-store");
  const ledger = await (deps.getLedgerForUser || getLedgerForUser)(openid, data.ledgerId);
  (deps.assertLedgerActive || assertLedgerActive)(ledger);
  const role = (deps.getLedgerRole || getLedgerRole)(openid, ledger);
  (deps.assertReadable || assertReadable)(role);
  const { id, period, type } = identity(ledger._id, data, getBeijingTodayYMD());
  const doc = await (deps.loadInsight || defaultLoadInsight)({ ledgerId: ledger._id, mode: period.mode, anchor: period.anchor, type, id });
  const latest = await (deps.getLedgerForUser || getLedgerForUser)(openid, ledger._id);
  (deps.assertLedgerActive || assertLedgerActive)(latest);
  const latestRole = (deps.getLedgerRole || getLedgerRole)(openid, latest);
  (deps.assertReadable || assertReadable)(latestRole);
  let insight = publicBrief(doc, latest, period);
  if (insight && insight.schemaVersion !== 2) {
    try {
      insight = { ...sanitizeInsightResult(insight), isStale: true,
        generatedAt: Number(insight.generatedAt) || 0, syncRevision: Number(insight.syncRevision) || 0 };
    } catch (_) {
      insight = null;
    }
  }
  return ok({ insight: data.schemaVersion === 2 || (insight && !insight.isStale) ? insight : null,
    canGenerate: latestRole === "owner" || latestRole === "member",
    generating: Boolean(doc && doc.generationState && doc.generationState.expiresAt > Date.now()) });
}

async function generateAnalysisInsight(openid, data = {}, deps = {}) {
  const { createBriefStore, normalizeTone } = require("../shared/financial-brief-store");
  const { consumeBriefRateLimit } = require("../shared/financial-brief-rate-limit");
  const ledger = await (deps.getLedgerForUser || getLedgerForUser)(openid, data.ledgerId);
  (deps.assertLedgerActive || assertLedgerActive)(ledger);
  const role = (deps.getLedgerRole || getLedgerRole)(openid, ledger);
  if (!["owner", "member"].includes(role)) throw createCodeError("READONLY_LEDGER", "访客仅可查看简报");
  const today = getBeijingTodayYMD();
  if (typeof deps.consumeRateLimit === "function") {
    await deps.consumeRateLimit({ db, openid, today });
  } else if (!deps.store) {
    await consumeBriefRateLimit({ db, openid, today });
  }
  let tone = data.tone;
  if (!tone && (!deps.store || deps.getUser)) {
    try {
      const user = await (deps.getUser || require("../shared/helpers").getUser)(openid);
      tone = user && user.appearance && user.appearance.briefTone;
    } catch (_) {}
  }
  const store = deps.store || createBriefStore({
    db,
    getLedgerRole,
    prioritizeTopics: prioritizeFinancialBriefWithGemini,
    generateFullBrief: deps.generateFullBrief || generateFullFinancialBriefWithGemini,
  });
  const loadSnapshot = deps.loadSnapshot || require("./analysis.handler").loadFinancialBriefSnapshot;
  const chooseFn = deps.chooseFinancialBrief || ((candidates, remaining, options) =>
    chooseFinancialBriefWithGemini(candidates, remaining, undefined, options));
  const brief = await store.generate(openid, ledger, { ...data, tone: normalizeTone(tone) }, today, loadSnapshot, chooseFn);
  return ok(brief);
}

module.exports = {
  ALLOWED_MIME_TYPES,
  MAX_BASE64_LENGTH,
  MAX_IMAGE_BYTES,
  MAX_VOICE_TRANSCRIPT_LENGTH,
  MAX_VOICE_RECORDS,
  isReceiptFileForUser,
  detectMimeFromBuffer,
  resolveReceiptImageInput,
  normalizeImageInput,
  isValidCalendarDate,
  getBeijingTodayYMD,
  sanitizeReceiptResult,
  sanitizeVoiceResult,
  sanitizeInsightResult,
  parseReceipt,
  parseVoice,
  getAnalysisInsight,
  generateAnalysisInsight,
};
