const cloud = require("wx-server-sdk");
const { assertLedgerActive } = require("../shared/ledger-state");
const {
  db,
  ok,
  getLedgerForUser,
  getLedgerRole,
  assertWritable,
} = require("../shared/helpers");
const { isAccountAllowedInLedger } = require("../shared/asset-accounts");
const { createCodeError, parseReceiptWithGemini } = require("../shared/gemini-client");

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BASE64_LENGTH = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_AMOUNT = 99999999;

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

function sanitizeReceiptResult(raw, { categories = [], accounts = [] } = {}) {
  if (!raw || raw.readable === false) {
    return {
      readable: false,
      reason: String((raw && raw.reason) || "未能从图片中识别出有效账单信息")
        .trim()
        .slice(0, 80),
    };
  }

  const type = raw.type === "income" ? "income" : "expense";
  const parsedAmount = Number(raw.amount);
  const amount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= MAX_AMOUNT
      ? Math.round(parsedAmount * 100) / 100
      : null;

  const dateText = typeof raw.date === "string" ? raw.date.trim() : "";
  const date = isValidCalendarDate(dateText) ? dateText : "";

  const typedCategories = (Array.isArray(categories) ? categories : []).filter(
    (c) => c && c.type === type
  );
  const matchedCategory = findBestNamedMatch(typedCategories, raw.categoryName);
  const matchedAccount = findBestNamedMatch(accounts, raw.accountName);

  const note = String(raw.note || "").trim().slice(0, 80);
  const confidence = ["high", "medium", "low"].includes(raw.confidence)
    ? raw.confidence
    : "medium";

  return {
    readable: true,
    type,
    amount,
    date,
    categoryId: matchedCategory ? String(matchedCategory._id || matchedCategory.id || "") : "",
    categoryName: matchedCategory ? String(matchedCategory.name || "") : "",
    accountId: matchedAccount ? String(matchedAccount.id || matchedAccount._id || "") : "",
    accountName: matchedAccount ? String(matchedAccount.name || "") : "",
    note,
    confidence,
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

module.exports = {
  ALLOWED_MIME_TYPES,
  MAX_BASE64_LENGTH,
  MAX_IMAGE_BYTES,
  isReceiptFileForUser,
  detectMimeFromBuffer,
  resolveReceiptImageInput,
  normalizeImageInput,
  isValidCalendarDate,
  getBeijingTodayYMD,
  sanitizeReceiptResult,
  parseReceipt,
};
