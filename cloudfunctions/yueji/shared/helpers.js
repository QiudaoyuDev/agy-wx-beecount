const cloud = require("wx-server-sdk");
const { assertLedgerActive } = require("./ledger-state");
const { canRead, canWrite, isOwner } = require("../policies/ledger-access");

// --- 云数据库 singleton（cloud.init 全局只执行一次） ---
let _db;
let _command;
let _aggregate;

function getDb() {
  if (!_db) {
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    _db = cloud.database();
    _command = _db.command;
    _aggregate = _db.command.aggregate;
  }
  return { db: _db, _: _command, $: _aggregate };
}

Object.defineProperty(module.exports, "db", {
  get() {
    return getDb().db;
  },
});
Object.defineProperty(module.exports, "_", {
  get() {
    return getDb()._;
  },
});
Object.defineProperty(module.exports, "$", {
  get() {
    return getDb().$;
  },
});

// --- 常量 ---
const defaultAvatarUrl = "/images/logo_216.png";
const SCHEMA_VERSION = 1;
const OTHER_CATEGORY_SORT = 9999999999999;
const defaultQuickAmounts = [9.9, 20, 100, 200, 500];
// Asset accounts are user-owned rows in the accounts collection; new ledgers
// must not seed payment names as if they were real financial accounts.
const defaultPaymentAccounts = [];

const REQUIRED_COLLECTIONS = [
  "users",
  "ledgers",
  "accounts",
  "records",
  "categories",
  "tags",
  "ledgerInvites",
  "ledgerOperations",
  "errorLogs",
  "feedbacks",
  "aiInsights",
];

let _collectionsEnsured = false;
let _collectionsPromise = null;
async function ensureCollections() {
  if (_collectionsEnsured) return;
  if (_collectionsPromise) return _collectionsPromise;
  const { db } = getDb();
  _collectionsPromise = Promise.allSettled(
    REQUIRED_COLLECTIONS.map((name) => db.createCollection(name))
  )
    .then(() => {
      _collectionsEnsured = true;
    })
    .finally(() => {
      _collectionsPromise = null;
    });
  return _collectionsPromise;
}

// --- 响应工具 ---
function ok(data = {}) {
  return { success: true, data };
}

function fail(message, code = "FAILED") {
  return { success: false, code, message };
}

function now() {
  return getDb().db.serverDate();
}

// --- 同步辅助 ---
async function bumpLedgerSyncRevision(ledgerId) {
  if (!ledgerId) return;
  const { db, _ } = getDb();
  try {
    await db
      .collection("ledgers")
      .doc(ledgerId)
      .update({ data: { syncRevision: _.inc(1), updatedAt: now() } });
  } catch (error) {
    console.error("failed to bump ledger sync revision", ledgerId, error);
  }
}

// --- 编码生成 ---
function makeCode(prefix = "", length = 8) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = prefix;
  for (let index = 0; index < length; index += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function randomLength(min = 6, max = 12) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

async function generateUniqueLedgerCode(field, options = {}) {
  const { db } = getDb();
  const { prefix = "", min = 6, max = 12, attempts = 40 } = options;
  for (let index = 0; index < attempts; index += 1) {
    const code = makeCode(prefix, randomLength(min, max));
    const found = await db
      .collection("ledgers")
      .where({ [field]: code })
      .limit(1)
      .get();
    if (!found.data.length) return code;
  }
  return `${prefix}${Date.now().toString(36).toUpperCase()}`;
}

// --- 读取工具 ---
function normalizeUserAvatar(user) {
  if (!user || typeof user.avatarUrl !== "string" || !user.avatarUrl.startsWith("/images/brand/")) {
    return user;
  }
  return { ...user, avatarUrl: defaultAvatarUrl };
}

async function getUser(openid) {
  const { db } = getDb();
  const found = await db.collection("users").where({ openid }).limit(1).get();
  return normalizeUserAvatar(found.data[0]);
}

async function getLedgerById(ledgerId) {
  if (!ledgerId) return null;
  const { db } = getDb();
  try {
    const ledgerRes = await db.collection("ledgers").doc(ledgerId).get();
    return ledgerRes.data || null;
  } catch (_error) {
    return null;
  }
}

async function listLedgersForUser(openid) {
  const { db, _ } = getDb();
  const ledgers = await db
    .collection("ledgers")
    .where(_.or([{ ownerOpenid: openid }, { memberOpenids: openid }, { viewerOpenids: openid }]))
    .get();
  return ledgers.data || [];
}

// --- 跨域读取 ---

// --- 日期辅助 ---
function makeDateText(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addMonth(year, month, delta) {
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

function getCurrentMonthRange() {
  const nowDate = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const year = nowDate.getUTCFullYear();
  const month = nowDate.getUTCMonth() + 1;
  const next = addMonth(year, month, 1);
  return {
    year,
    month,
    day: nowDate.getUTCDate(),
    start: makeDateText(year, month, 1),
    end: makeDateText(next.year, next.month, 1),
  };
}

// --- 跨域读取 ---
function assertLedgerSyncRevision(ledger) {
  if (
    !ledger ||
    typeof ledger.syncRevision !== "number" ||
    !Number.isSafeInteger(ledger.syncRevision) ||
    ledger.syncRevision < 1
  ) {
    const error = new Error("INVALID_LEDGER_REVISION");
    error.code = "INVALID_LEDGER_REVISION";
    throw error;
  }
  return ledger.syncRevision;
}

// Legacy ledgers predate syncRevision. Initialize only after re-reading the
// ledger in an authorized transaction; never overwrite a value written by a
// concurrent mutation and never turn malformed data into a valid revision.
async function ensureLedgerSyncRevision(openid, ledgerId) {
  if (!ledgerId) return null;
  const { db } = getDb();
  return db.runTransaction(async (transaction) => {
    const ledgerRef = transaction.collection("ledgers").doc(ledgerId);
    const ledger = (await ledgerRef.get()).data;
    if (!ledger) return null;
    if (getLedgerRole(openid, ledger) === "none") throw new Error("NO_LEDGER_ACCESS");
    if (Object.prototype.hasOwnProperty.call(ledger, "syncRevision")) {
      assertLedgerSyncRevision(ledger);
      return ledger;
    }
    await ledgerRef.update({ data: { syncRevision: 1, updatedAt: now() } });
    return { ...ledger, syncRevision: 1 };
  });
}

async function getLedgerForUser(openid, ledgerId) {
  const { db } = getDb();
  let selectedLedgerId = ledgerId;
  if (!selectedLedgerId) {
    const user = await getUser(openid);
    selectedLedgerId = user && user.currentLedgerId;
    if (!selectedLedgerId) {
      const list = await db.collection("ledgers").where({ memberOpenids: openid }).limit(1).get();
      selectedLedgerId = list.data[0] && list.data[0]._id;
    }
  }

  // The common path is a normal read: transactions are reserved for legacy
  // ledgers that genuinely need their first revision initialized.
  const ledger = await getLedgerById(selectedLedgerId);
  if (!ledger) return null;
  if (getLedgerRole(openid, ledger) === "none") throw new Error("NO_LEDGER_ACCESS");
  assertLedgerActive(ledger);
  if (Object.prototype.hasOwnProperty.call(ledger, "syncRevision")) {
    assertLedgerSyncRevision(ledger);
    return ledger;
  }
  return ensureLedgerSyncRevision(openid, selectedLedgerId);
}

async function getUsersByOpenids(openids = []) {
  const { db, _ } = getDb();
  const uniqueOpenids = Array.from(new Set(openids.filter(Boolean)));
  if (!uniqueOpenids.length) return {};
  const result = await db
    .collection("users")
    .where({ openid: _.in(uniqueOpenids) })
    .get();
  return (result.data || []).reduce((map, user) => {
    map[user.openid] = normalizeUserAvatar(user);
    return map;
  }, {});
}

const AVATAR_URL_CACHE_TTL_MS = 15 * 60 * 1000;
const AVATAR_URL_CACHE_MAX_ENTRIES = 200;
const avatarTempUrlCache = new Map();

function clearAvatarUrlCache() {
  avatarTempUrlCache.clear();
}

function getCachedAvatarTempUrl(fileId, nowMs = Date.now()) {
  const entry = avatarTempUrlCache.get(fileId);
  if (!entry) return "";
  if (entry.expiresAt <= nowMs) {
    avatarTempUrlCache.delete(fileId);
    return "";
  }
  avatarTempUrlCache.delete(fileId);
  avatarTempUrlCache.set(fileId, entry);
  return entry.url;
}

function setCachedAvatarTempUrl(fileId, url, nowMs = Date.now()) {
  if (!fileId || !url) return;
  if (avatarTempUrlCache.has(fileId)) {
    avatarTempUrlCache.delete(fileId);
  } else if (avatarTempUrlCache.size >= AVATAR_URL_CACHE_MAX_ENTRIES) {
    const oldestKey = avatarTempUrlCache.keys().next().value;
    if (oldestKey !== undefined) avatarTempUrlCache.delete(oldestKey);
  }
  avatarTempUrlCache.set(fileId, { url, expiresAt: nowMs + AVATAR_URL_CACHE_TTL_MS });
}

async function resolveUsersAvatarUrls(users = {}, options = {}) {
  const fileIds = Array.from(
    new Set(
      Object.values(users)
        .map((user) => user && user.avatarUrl)
        .filter((avatarUrl) => typeof avatarUrl === "string" && avatarUrl.startsWith("cloud://"))
    )
  );
  if (!fileIds.length) return users;

  const nowMs = typeof options.now === "number" ? options.now : Date.now();
  const urlMap = {};
  const missingFileIds = [];
  for (const fileId of fileIds) {
    const cached = getCachedAvatarTempUrl(fileId, nowMs);
    if (cached) {
      urlMap[fileId] = cached;
    } else {
      missingFileIds.push(fileId);
    }
  }

  let fetchFailed = false;
  if (missingFileIds.length) {
    try {
      const result = await cloud.getTempFileURL({ fileList: missingFileIds });
      for (const item of result.fileList || []) {
        if (item.fileID && item.tempFileURL) {
          urlMap[item.fileID] = item.tempFileURL;
          setCachedAvatarTempUrl(item.fileID, item.tempFileURL, nowMs);
        }
      }
    } catch (error) {
      fetchFailed = true;
      console.warn("resolve users avatar URLs failed", error);
      if (!Object.keys(urlMap).length) return users;
    }
  }

  return Object.keys(users).reduce((map, openid) => {
    const user = users[openid];
    if (!user) {
      map[openid] = user;
      return map;
    }
    const rawAvatar = user.avatarUrl;
    const isCloudFile = typeof rawAvatar === "string" && rawAvatar.startsWith("cloud://");
    const resolvedAvatar = isCloudFile
      ? urlMap[rawAvatar] || (fetchFailed ? rawAvatar : defaultAvatarUrl)
      : rawAvatar || defaultAvatarUrl;
    map[openid] = {
      ...user,
      avatarUrl: resolvedAvatar,
    };
    return map;
  }, {});
}

async function getRecordById(id) {
  if (!id) return null;
  const { db } = getDb();
  const res = await db.collection("records").doc(id).get();
  return res.data || null;
}

async function getCategoryById(id) {
  if (!id) return null;
  const { db } = getDb();
  const res = await db.collection("categories").doc(id).get();
  return res.data || null;
}

async function getLedgerInviteByToken(token) {
  if (!token) return null;
  const { db } = getDb();
  const res = await db.collection("ledgerInvites").where({ token }).limit(1).get();
  return res.data[0] || null;
}

// --- 可恢复操作日志（账本删除 / 分类迁移共用） ---
async function getOperation(type, key) {
  const { db } = getDb();
  const result = await db.collection("ledgerOperations").where({ type, key }).limit(1).get();
  return result.data[0] || null;
}

async function saveOperation(operation, patch) {
  const { db } = getDb();
  const data = { ...patch, updatedAt: now() };
  if (operation && operation._id) {
    await db.collection("ledgerOperations").doc(operation._id).update({ data });
    return { ...operation, ...data };
  }
  const created = { ...data, createdAt: now() };
  const result = await db.collection("ledgerOperations").add({ data: created });
  return { _id: result._id, ...created };
}

// --- 角色 & 权限工具 ---
function getLedgerRole(openid, ledger) {
  if (!ledger) return "none";
  if (ledger.ownerOpenid === openid) return "owner";
  if ((ledger.memberOpenids || []).includes(openid)) return "member";
  if ((ledger.viewerOpenids || []).includes(openid)) return "readonly";
  return "none";
}

function getRoleText(role) {
  if (role === "owner") return "拥有者";
  if (role === "member") return "成员";
  return "访客";
}

function assertReadable(role) {
  if (!canRead(role)) throw new Error("NO_LEDGER_ACCESS");
}

function assertWritable(role) {
  if (!canWrite(role)) throw new Error("READONLY_LEDGER");
}

function assertOwner(role, code = "ONLY_OWNER_ALLOWED") {
  if (!isOwner(role)) throw new Error(code);
}

function assertLedgerId(ledgerId) {
  if (!String(ledgerId || "").trim()) throw new Error("LEDGER_ID_REQUIRED");
}

// --- 导出 ---
Object.assign(module.exports, {
  // cloud primitives
  getDb,
  // constants
  defaultAvatarUrl,
  SCHEMA_VERSION,
  OTHER_CATEGORY_SORT,
  defaultQuickAmounts,
  defaultPaymentAccounts,
  // response
  ok,
  fail,
  now,
  // helpers
  ensureCollections,
  bumpLedgerSyncRevision,
  makeCode,
  randomLength,
  generateUniqueLedgerCode,
  // queries
  getUser,
  getLedgerById,
  listLedgersForUser,
  getLedgerForUser,
  ensureLedgerSyncRevision,
  assertLedgerSyncRevision,
  getUsersByOpenids,
  resolveUsersAvatarUrls,
  clearAvatarUrlCache,
  getRecordById,
  getCategoryById,
  getLedgerInviteByToken,
  // resumable operations
  getOperation,
  saveOperation,
  // date helpers
  makeDateText,
  addMonth,
  getCurrentMonthRange,
  // role & authz
  getLedgerRole,
  getRoleText,
  assertReadable,
  assertWritable,
  assertOwner,
  assertLedgerId,
});
