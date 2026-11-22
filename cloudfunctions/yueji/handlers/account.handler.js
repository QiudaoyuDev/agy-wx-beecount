// 用户级账户实体。账本只保存交易引用，余额由初始余额和交易实时派生。
const {
  db, _, $, ok, getUser, listLedgersForUser, getLedgerForUser, getLedgerRole,
  assertReadable, assertWritable, now,
} = require("../shared/helpers");
const { dailyNetWorth } = require("../shared/net-worth");
const {
  normalizeAccountType, accountDocId, isValuationOnly, isLiability,
  isTradable, signedBalance, accountBalanceEffect, toClientAccount,
} = require("../shared/asset-accounts");

function dateValue(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

function shiftDate(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return dateValue(value);
}

function assertDateRange(startDate, endDate) {
  const valid = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && dateValue(new Date(`${value}T00:00:00Z`)) === value;
  if (!valid(startDate) || !valid(endDate) || startDate > endDate) throw new Error("INVALID_DATE_RANGE");
  if ((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000 > 3660)
    throw new Error("DATE_RANGE_TOO_LARGE");
}

function ownerLedgers(ledgers, ownerOpenid) {
  return (ledgers || []).filter((ledger) => ledger.ownerOpenid === ownerOpenid);
}

async function readRecords(ledgerIds, { endDate, accountIds } = {}) {
  if (!ledgerIds.length || (accountIds && !accountIds.length)) return [];
  const rows = [];
  for (const ledgerId of ledgerIds) {
    for (let offset = 0; ; offset += 100) {
      const query = { ledgerId };
      if (endDate) query.date = _.lte(endDate);
      const page = await db.collection("records").where(query)
        .orderBy("date", "asc").orderBy("createdAt", "asc").skip(offset).limit(100).get();
      rows.push(...(page.data || []));
      if (!page.data || page.data.length < 100) break;
    }
  }
  if (!accountIds) return rows;
  const requested = new Set(accountIds);
  return rows.filter((record) => requested.has(record.accountId) || requested.has(record.toAccountId));
}

async function readOwnerAccounts(ownerOpenid) {
  const accounts = [];
  for (let offset = 0; ; offset += 100) {
    const result = await db.collection("accounts").where({ ownerOpenid })
      .orderBy("_id", "asc").skip(offset).limit(100).get();
    const page = result.data || [];
    accounts.push(...page);
    if (page.length < 100) return accounts;
  }
}

function assetError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function businessDate() {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function accountOwnerAndScope(openid, data = {}) {
  if (data.scope === "ledger") {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    assertReadable(getLedgerRole(openid, ledger));
    return { ownerOpenid: ledger.ownerOpenid || openid, ledgers: [ledger], ledger };
  }
  const ledgers = ownerLedgers(await listLedgersForUser(openid), openid);
  return { ownerOpenid: openid, ledgers };
}

function signedAccountBalance(account, value) {
  return signedBalance(account.type, value);
}

function currentBalanceMap(accounts, records) {
  const balances = new Map(accounts.map((account) => [account.id, Number(account.initialBalance || 0)]));
  for (const record of records) {
    for (const account of accounts) {
      if (balances.has(account.id)) balances.set(account.id, balances.get(account.id) + accountBalanceEffect(account, record));
    }
  }
  return balances;
}

function normalizeInputAccount(item) {
  const id = String(item.id || item.syncId || "").trim();
  const name = String(item.name || "").trim();
  const type = normalizeAccountType(item.type || item.typeKey);
  const balance = Number(item.balance);
  const currency = String(item.currency || "CNY").trim().toUpperCase();
  if (!id || id.length > 128 || !name || [...name].length > 40 || !type ||
      !Number.isFinite(balance) || Math.abs(balance) > 999999999 ||
      Math.abs(balance * 100 - Math.round(balance * 100)) > 1e-6) {
    throw new Error("INVALID_ASSET_ACCOUNT");
  }
  if (!/^[A-Z]{3}$/.test(currency) || currency !== "CNY") throw new Error("UNSUPPORTED_ACCOUNT_CURRENCY");
  return {
    id, syncId: String(item.syncId || id), name, type, typeKey: String(item.typeKey || type),
    typeName: String(item.typeName || name), group: String(item.group || ""),
    currency,
    balance, balanceAdjusted: item.balanceAdjusted === true,
    hidden: item.hidden === true, archived: item.archived === true,
    sortOrder: Number.isInteger(item.sortOrder) ? item.sortOrder : 0,
    creditLimit: item.creditLimit == null ? null : Number(item.creditLimit),
    billingDay: item.billingDay == null ? null : Number(item.billingDay),
    paymentDueDay: item.paymentDueDay == null ? null : Number(item.paymentDueDay),
    bankName: item.bankName == null ? null : String(item.bankName),
    cardLastFour: item.cardLastFour == null ? null : String(item.cardLastFour),
    note: item.note == null ? null : String(item.note),
    icon: String(item.icon || ""), color: String(item.color || ""),
  };
}

async function getAccounts(openid, data = {}) {
  const { ownerOpenid, ledgers } = await accountOwnerAndScope(openid, data);
  const ownerUser = await getUser(ownerOpenid);
  if (!ownerUser) throw new Error("USER_NOT_FOUND");
  const all = await readOwnerAccounts(ownerOpenid);
  const selected = data.accountId ? all.filter((account) => account.id === String(data.accountId)) : all;
  if (data.accountId && !selected.length) throw new Error("ACCOUNT_NOT_FOUND");
  const active = selected.filter((account) => !account.archived && !account.deleted);
  const records = await readRecords(ledgers.map((ledger) => ledger._id), { accountIds: active.map((account) => account.id) });
  const balances = currentBalanceMap(active, records);
  const forTransactions = data.forTransactions === true || data.scope === "ledger";
  const accounts = active
    .filter((account) => !forTransactions || (!account.hidden && isTradable(account.type)))
    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "zh-CN"))
    .map((account) => toClientAccount(account, balances.get(account.id) ?? Number(account.initialBalance || 0)));
  const deletedAccounts = data.includeDeleted === true && data.scope !== "ledger"
    ? selected.filter(account => account.deleted && !account.archived).map(account => ({
      id: account.id, name: account.name, type: account.type,
      typeKey: account.typeKey, icon: account.icon || "", color: account.color || "",
    }))
    : undefined;
  return ok({ configured: true, revision: Number(ownerUser.assetRevision || 0), accounts, ...(deletedAccounts ? { deletedAccounts } : {}) });
}

async function updateAccounts(openid, data = {}) {
  const incomingValues = data.accounts;
  if (!Array.isArray(incomingValues) || incomingValues.length > 64) throw new Error("INVALID_ASSET_ACCOUNTS");
  const incoming = incomingValues.map(normalizeInputAccount);
  const seen = new Set();
  for (const account of incoming) {
    if (seen.has(account.id)) throw new Error("DUPLICATE_ACCOUNT_ID");
    seen.add(account.id);
  }
  const user = await getUser(openid);
  if (!user) throw new Error("USER_NOT_FOUND");
  const existing = await readOwnerAccounts(openid);
  const existingById = new Map(existing.map((account) => [account.id, account]));
  const duplicateName = incoming.find((account) => existing.some((other) => other.id !== account.id &&
    other.name === account.name && !other.archived && !other.deleted));
  if (duplicateName) throw new Error("DUPLICATE_ACCOUNT_NAME");
  const needsBalanceRead = incoming.some((account) => account.balanceAdjusted);
  const ledgers = ownerLedgers(await listLedgersForUser(openid), openid);
  const adjustedIds = incoming.filter((account) => account.balanceAdjusted).map((account) => account.id);
  const records = needsBalanceRead ? await readRecords(ledgers.map((ledger) => ledger._id), { accountIds: adjustedIds }) : [];
  const effectById = new Map();
  for (const account of incoming) {
    if (!account.balanceAdjusted) continue;
    const signedAccount = { ...account, initialBalance: 0 };
    effectById.set(account.id, records.reduce((sum, record) => sum + accountBalanceEffect(signedAccount, record), 0));
  }

  const updated = await db.runTransaction(async (transaction) => {
    const userRef = transaction.collection("users").doc(user._id);
    const currentUser = (await userRef.get()).data;
    const revision = Number(currentUser.assetRevision || 0);
    if (Number(user.assetRevision || 0) !== revision ||
        (data.expectedRevision !== undefined && Number(data.expectedRevision) !== revision)) {
      const error = new Error("账户列表已在其他设备更新，请刷新后重试");
      error.code = "ASSET_ACCOUNT_CONFLICT";
      throw error;
    }
    const incomingIds = new Set(incoming.map((account) => account.id));
    for (const account of incoming) {
      const accountRef = transaction.collection("accounts").doc(accountDocId(openid, account.id));
      const previousSnapshot = existingById.get(account.id);
      const previous = previousSnapshot ? (await accountRef.get()).data : null;
      if (previous && previous.deleted) {
        throw assetError("ASSET_ACCOUNT_DELETED", "账户已删除，请刷新后重试");
      }
      let initialBalance;
      if (!previous) {
        initialBalance = signedAccountBalance(account, account.balance);
      } else if (account.balanceAdjusted) {
        initialBalance = signedAccountBalance(account, account.balance) - (effectById.get(account.id) || 0);
      } else if (previous.type === account.type) {
        initialBalance = Number(previous.initialBalance || 0);
      } else {
        initialBalance = signedAccountBalance(account, Math.abs(Number(previous.initialBalance || 0)));
      }
      await accountRef.set({ data: {
        ...account,
        initialBalance,
        ownerOpenid: openid,
        hidden: account.hidden,
        archived: account.archived,
        deleted: false,
        statusChanges: previous && previous.statusChanges || [],
        createdAt: previous ? previous.createdAt : now(),
        updatedAt: now(),
      } });
    }
    for (const oldAccount of existing) {
      if (incomingIds.has(oldAccount.id) || oldAccount.archived || oldAccount.deleted) continue;
      await transaction.collection("accounts").doc(oldAccount._id).update({
        data: { hidden: true, updatedAt: now() },
      });
    }
    await userRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
    return revision + 1;
  });
  return ok({ revision: updated });
}

async function changeAccountDeletion(openid, data, deleted) {
  const accountId = String(data.accountId || "").trim();
  if (!accountId || data.expectedRevision === undefined) {
    throw assetError("INVALID_ASSET_ACCOUNT", "账户信息不完整，请刷新后重试");
  }
  const user = await getUser(openid);
  if (!user) throw assetError("USER_NOT_FOUND", "用户不存在");
  const accounts = await readOwnerAccounts(openid);
  const result = await db.runTransaction(async transaction => {
    const userRef = transaction.collection("users").doc(user._id);
    const userData = (await userRef.get()).data;
    const revision = Number(userData.assetRevision || 0);
    const accountRef = transaction.collection("accounts").doc(accountDocId(openid, accountId));
    const account = (await accountRef.get()).data;
    if (!account || account.ownerOpenid !== openid || account.archived) {
      throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在");
    }
    if (Boolean(account.deleted) === deleted) return { revision, deleted };
    if (Number(data.expectedRevision) !== revision) {
      throw assetError("ASSET_ACCOUNT_CONFLICT", "账户列表已更新，请刷新后重试");
    }
    if (!deleted && accounts.some(item => item.id !== accountId && !item.deleted && !item.archived && item.name === account.name)) {
      throw assetError("DUPLICATE_ACCOUNT_NAME", "已有同名账户，请先修改账户名称");
    }
    const statusChanges = Array.isArray(account.statusChanges) ? account.statusChanges.slice() : [];
    statusChanges.push({ date: businessDate(), deleted });
    await accountRef.update({ data: { deleted, statusChanges, updatedAt: now() } });
    await userRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
    return { revision: revision + 1, deleted };
  });
  return ok(result);
}

async function deleteAccount(openid, data = {}) {
  return changeAccountDeletion(openid, data, true);
}

async function restoreAccount(openid, data = {}) {
  return changeAccountDeletion(openid, data, false);
}

async function purgeAccount(openid, data = {}) {
  const accountId = String(data.accountId || "").trim();
  if (!accountId || !Number.isSafeInteger(data.expectedRevision) || data.expectedRevision < 0) {
    throw assetError("INVALID_ASSET_ACCOUNT", "账户信息不完整，请刷新后重试");
  }
  const user = await getUser(openid);
  if (!user) throw assetError("USER_NOT_FOUND", "用户不存在");
  const result = await db.runTransaction(async transaction => {
    const userRef = transaction.collection("users").doc(user._id);
    const currentUser = (await userRef.get()).data;
    if (!currentUser) throw assetError("USER_NOT_FOUND", "用户不存在");
    const revision = Number(currentUser.assetRevision || 0);
    if (Number(data.expectedRevision) !== revision) {
      throw assetError("ASSET_ACCOUNT_CONFLICT", "账户列表已更新，请刷新后重试");
    }
    const accountRef = transaction.collection("accounts").doc(accountDocId(openid, accountId));
    const account = (await accountRef.get()).data;
    if (!account || account.ownerOpenid !== openid || account.archived) {
      throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在，请刷新后重试");
    }
    if (!account.deleted) throw assetError("ASSET_ACCOUNT_NOT_DELETED", "请先删除账户，再进行彻底删除");
    // Check IDs globally: a formerly owned or transferred ledger may still
    // reference this account. Never depend only on the current ledger list.
    for (const field of ["accountId", "toAccountId"]) {
      const found = await transaction.collection("records").where({ [field]: accountId }).limit(1).get();
      if (!found || !Array.isArray(found.data)) {
        throw assetError("ASSET_ACCOUNT_REFERENCE_CHECK_FAILED", "无法确认账户是否关联账单，请稍后重试");
      }
      if (found.data.length) {
        throw assetError("ASSET_ACCOUNT_HAS_RECORDS", "该账户存在关联账单，无法彻底删除");
      }
    }
    await accountRef.remove();
    await userRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
    return { revision: revision + 1 };
  });
  return ok(result);
}

async function getNetWorthTrend(openid, data = {}) {
  const endDate = data.endDate || dateValue(new Date());
  const startDate = data.startDate || shiftDate(endDate, -179);
  assertDateRange(startDate, endDate);
  const ledgers = ownerLedgers(await listLedgersForUser(openid), openid);
  const accountResult = await readOwnerAccounts(openid);
  const accounts = accountResult.filter((account) => !account.archived).map((account) => ({
    id: account.id,
    kind: account.type === "credit_card" ? "credit" : (isLiability(account.type) ? "liability" : "asset"),
    initialCents: Math.round(Number(account.initialBalance || 0) * 100),
    valuationOnly: isValuationOnly(account.type),
    createdDate: account.createdAt ? dateValue(account.createdAt) : startDate,
    statusChanges: account.statusChanges || [],
  }));
  if (!accounts.length) return ok({ startDate, endDate, points: [] });
  const records = (await readRecords(ledgers.map((ledger) => ledger._id), { endDate, accountIds: accounts.map((account) => account.id) }))
    .filter((record) => record.accountId || record.toAccountId)
    .map((record) => ({
      date: record.date,
      type: record.type,
      accountId: record.accountId,
      toAccountId: record.toAccountId,
      amountCents: Math.round(Number(record.amount) * 100),
    }));
  const points = dailyNetWorth(accounts, records, startDate, endDate);
  return ok({ startDate, endDate, points });
}

const ACCOUNT_RECORD_LEDGER_CHUNK_SIZE = 500;
const ACCOUNT_RECORD_DEFAULT_PAGE_SIZE = 25;
const ACCOUNT_RECORD_MAX_PAGE_SIZE = 50;
const ACCOUNT_RECORD_SCAN_PAGE_SIZE = 100;

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function createdAtMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function compareAccountRecordsDesc(a, b) {
  const dateDiff = String(b.date || "").localeCompare(String(a.date || ""));
  if (dateDiff !== 0) return dateDiff;
  const timeDiff = createdAtMs(b.createdAt) - createdAtMs(a.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return String(b._id || b.id || "").localeCompare(String(a._id || a.id || ""));
}

function toAmountCents(amount) {
  return Math.round((Number(amount) || 0) * 100);
}

function summarizeAccountRows(rows, accountId) {
  let totalExpenseCents = 0;
  let totalIncomeCents = 0;
  for (const record of rows) {
    const cents = toAmountCents(record.amount);
    const direction = record.toAccountId === accountId ? "in" : "out";
    if (record.type === "expense" || (record.type === "transfer" && direction === "out")) {
      totalExpenseCents += cents;
    } else if (record.type === "income" || (record.type === "transfer" && direction === "in")) {
      totalIncomeCents += cents;
    }
  }
  return {
    recordCount: rows.length,
    totalExpenseCents,
    totalIncomeCents,
  };
}

function buildAccountRecordsQuery(ledgerIds, accountId, { date, cursor, cursorCreatedAt } = {}) {
  const ledgerClause = ledgerIds.length === 1
    ? { ledgerId: ledgerIds[0] }
    : { ledgerId: _.in(ledgerIds) };
  const clauses = [
    ledgerClause,
    _.or([{ accountId }, { toAccountId: accountId }]),
  ];
  if (date) clauses.push({ date });
  if (cursor) {
    clauses.push(_.or([
      { date: _.lt(cursor.date) },
      { date: cursor.date, createdAt: _.lt(cursorCreatedAt) },
      { date: cursor.date, createdAt: cursorCreatedAt, _id: _.lt(cursor.id) },
    ]));
  }
  return _.and(clauses);
}

async function queryAccountRecordsPage(ledgerIdChunks, accountId, { limit, date, cursor, cursorCreatedAt } = {}) {
  const merged = [];
  for (const chunk of ledgerIdChunks) {
    const query = buildAccountRecordsQuery(chunk, accountId, { date, cursor, cursorCreatedAt });
    const res = await db.collection("records")
      .where(query)
      .orderBy("date", "desc")
      .orderBy("createdAt", "desc")
      .orderBy("_id", "desc")
      .limit(limit)
      .get();
    merged.push(...(res.data || []));
  }
  if (ledgerIdChunks.length > 1) {
    merged.sort(compareAccountRecordsDesc);
  }
  return merged.slice(0, limit);
}

async function scanAccountRecordsByCursor(ledgerIdChunks, accountId, { date } = {}) {
  const rows = [];
  for (const chunk of ledgerIdChunks) {
    let cursor = null;
    let cursorCreatedAt = null;
    while (true) {
      const query = buildAccountRecordsQuery(chunk, accountId, { date, cursor, cursorCreatedAt });
      const res = await db.collection("records")
        .where(query)
        .orderBy("date", "desc")
        .orderBy("createdAt", "desc")
        .orderBy("_id", "desc")
        .limit(ACCOUNT_RECORD_SCAN_PAGE_SIZE)
        .get();
      const page = res.data || [];
      rows.push(...page);
      if (page.length < ACCOUNT_RECORD_SCAN_PAGE_SIZE) break;
      const last = page[page.length - 1];
      if (!last || !last._id || !last.date) break;
      cursor = { date: last.date, id: last._id };
      cursorCreatedAt = last.createdAt;
    }
  }
  rows.sort(compareAccountRecordsDesc);
  return rows;
}

async function aggregateAccountSummary(ledgerIdChunks, accountId, extraDate) {
  const canAggregate = Boolean(
    $ &&
    typeof $.sum === "function" &&
    typeof $.floor === "function" &&
    typeof $.add === "function" &&
    typeof $.multiply === "function" &&
    typeof $.eq === "function" &&
    typeof db.collection("records").aggregate === "function"
  );
  if (canAggregate) {
    try {
      let recordCount = 0;
      let totalExpenseCents = 0;
      let totalIncomeCents = 0;
      for (const chunk of ledgerIdChunks) {
        const matchQuery = buildAccountRecordsQuery(chunk, accountId, { date: extraDate });
        const agg = await db.collection("records")
          .aggregate()
          .match(matchQuery)
          .group({
            _id: {
              type: "$type",
              isTo: $.eq(["$toAccountId", accountId]),
            },
            totalCents: $.sum($.floor($.add([$.multiply(["$amount", 100]), 0.5]))),
            count: $.sum(1),
          })
          .end();
        for (const item of agg.list || []) {
          const id = item._id || {};
          const count = Number(item.count || 0);
          const cents = Number(item.totalCents || 0);
          recordCount += count;
          if (id.type === "expense" || (id.type === "transfer" && !id.isTo)) {
            totalExpenseCents += cents;
          } else if (id.type === "income" || (id.type === "transfer" && id.isTo)) {
            totalIncomeCents += cents;
          }
        }
      }
      return { recordCount, totalExpenseCents, totalIncomeCents };
    } catch (error) {
      console.warn("[AccountHandler] account summary aggregation fallback to cursor scan:", error);
    }
  }
  const rows = await scanAccountRecordsByCursor(ledgerIdChunks, accountId, { date: extraDate });
  return summarizeAccountRows(rows, accountId);
}

function formatClientAccountRecord(record, accountId, accountName) {
  return {
    ...record,
    account: record.accountId === accountId ? accountName : record.account || "",
    toAccount: record.toAccountId === accountId ? accountName : record.toAccount || "",
    accountDirection: record.toAccountId === accountId ? "in" : "out",
  };
}

async function listAccountRecords(openid, data = {}) {
  const { ownerOpenid, ledgers } = await accountOwnerAndScope(openid, data);
  const accountId = String(data.accountId || "").trim();
  if (!accountId) throw assetError("ACCOUNT_ID_REQUIRED", "缺少账户标识");
  const ownerUser = await getUser(ownerOpenid);
  if (!ownerUser) throw assetError("USER_NOT_FOUND", "用户不存在");
  const snapshotRevision = Number(ownerUser.assetRevision || 0);
  if (data.expectedRevision !== undefined && data.expectedRevision !== null) {
    const expected = Number(data.expectedRevision);
    if (!Number.isSafeInteger(expected) || expected !== snapshotRevision) {
      throw assetError("ASSET_RECORD_SNAPSHOT_CHANGED", "账户流水已更新，请刷新");
    }
  }
  const account = await db.collection("accounts").doc(accountDocId(ownerOpenid, accountId)).get();
  if (!account.data || account.data.archived) throw assetError("ACCOUNT_NOT_FOUND", "账户不存在");

  const ledgerIds = ledgers.map((ledger) => ledger._id).filter(Boolean);
  const isPaginated = (
    data.pageSize !== undefined ||
    data.cursor !== undefined ||
    data.includeSummary !== undefined ||
    data.expectedRevision !== undefined
  );
  const includeSummary = isPaginated ? data.includeSummary === true : true;

  if (!ledgerIds.length) {
    return ok({
      records: [],
      nextCursor: null,
      hasMore: false,
      snapshotRevision,
      ...(includeSummary ? { summary: { recordCount: 0, totalExpenseCents: 0, totalIncomeCents: 0 } } : {}),
      boundaryDaySummary: null,
    });
  }

  const ledgerIdChunks = chunkArray(ledgerIds, ACCOUNT_RECORD_LEDGER_CHUNK_SIZE);
  const accountName = account.data.name || "";

  // 向后兼容旧版无分页调用：数据库侧过滤并按稳定序全量返回
  if (!isPaginated) {
    const rows = await scanAccountRecordsByCursor(ledgerIdChunks, accountId);
    const finalUser = await getUser(ownerOpenid);
    if (!finalUser || Number(finalUser.assetRevision || 0) !== snapshotRevision) {
      throw assetError("ASSET_RECORD_SNAPSHOT_CHANGED", "账户流水已更新，请刷新");
    }
    const records = rows.map((record) => formatClientAccountRecord(record, accountId, accountName));
    return ok({
      records,
      nextCursor: null,
      hasMore: false,
      snapshotRevision,
      summary: summarizeAccountRows(rows, accountId),
      boundaryDaySummary: null,
    });
  }

  const pageSize = Math.min(
    ACCOUNT_RECORD_MAX_PAGE_SIZE,
    Math.max(1, Number(data.pageSize) || ACCOUNT_RECORD_DEFAULT_PAGE_SIZE)
  );
  let cursor = null;
  let cursorCreatedAt = null;
  if (data.cursor !== undefined && data.cursor !== null) {
    if (
      typeof data.cursor !== "object" ||
      typeof data.cursor.date !== "string" || !data.cursor.date ||
      typeof data.cursor.id !== "string" || !data.cursor.id
    ) {
      throw assetError("INVALID_RECORD_CURSOR", "分页游标无效");
    }
    const cursorDoc = await db.collection("records").doc(data.cursor.id).get();
    const cursorRecord = cursorDoc && cursorDoc.data;
    const ledgerIdSet = new Set(ledgerIds);
    if (
      !cursorRecord ||
      !ledgerIdSet.has(cursorRecord.ledgerId) ||
      cursorRecord.date !== data.cursor.date ||
      (cursorRecord.accountId !== accountId && cursorRecord.toAccountId !== accountId) ||
      cursorRecord.createdAt === undefined ||
      cursorRecord.createdAt === null
    ) {
      throw assetError("INVALID_RECORD_CURSOR", "分页游标无效");
    }
    cursor = { date: data.cursor.date, id: data.cursor.id };
    cursorCreatedAt = cursorRecord.createdAt;
  }

  const pagePromise = queryAccountRecordsPage(ledgerIdChunks, accountId, {
    limit: pageSize + 1,
    cursor,
    cursorCreatedAt,
  });
  const summaryPromise = includeSummary
    ? aggregateAccountSummary(ledgerIdChunks, accountId)
    : Promise.resolve(null);

  const [fetchedRows, summary] = await Promise.all([pagePromise, summaryPromise]);
  const hasMore = fetchedRows.length > pageSize;
  const pageRows = hasMore ? fetchedRows.slice(0, pageSize) : fetchedRows;
  const last = pageRows[pageRows.length - 1] || null;
  const nextCursor = hasMore && last ? { date: last.date, id: last._id } : null;

  let boundaryDaySummary = null;
  if (hasMore && last && last.date) {
    const dayStats = await aggregateAccountSummary(ledgerIdChunks, accountId, last.date);
    boundaryDaySummary = {
      date: last.date,
      expenseCents: dayStats.totalExpenseCents,
      incomeCents: dayStats.totalIncomeCents,
    };
  }

  // 读取后再次核验 assetRevision，保证页数据 + 汇总 + 边界日小计属于同一快照
  const finalUser = await getUser(ownerOpenid);
  if (!finalUser || Number(finalUser.assetRevision || 0) !== snapshotRevision) {
    throw assetError("ASSET_RECORD_SNAPSHOT_CHANGED", "账户流水已更新，请刷新");
  }

  const records = pageRows.map((record) => formatClientAccountRecord(record, accountId, accountName));
  return ok({
    records,
    nextCursor,
    hasMore,
    snapshotRevision,
    ...(includeSummary ? { summary } : {}),
    boundaryDaySummary,
  });
}

module.exports = { getAccounts, updateAccounts, deleteAccount, restoreAccount, purgeAccount, getNetWorthTrend, listAccountRecords };
