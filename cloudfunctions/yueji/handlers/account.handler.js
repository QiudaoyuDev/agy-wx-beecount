// 资产账户处理器：支持个人账户（scope="personal"，跟人走）与账本专属账户（scope="ledger"，跟账本走）。
// 账本只保存交易引用，余额由初始余额和交易实时派生。
const {
  db, _, $, ok, getUser, listLedgersForUser, getLedgerForUser, getLedgerRole,
  getOperation, assertReadable, assertWritable, now,
} = require("../shared/helpers");
const { assertNoAccountMigration } = require("../shared/ledger-state");
const { dailyNetWorth } = require("../shared/net-worth");
const {
  normalizeAccountType, normalizeAccountScope, normalizeAllowedLedgerIds,
  isAccountAllowedInLedger, accountMatchesRecordSide,
  accountDocId, ledgerAccountDocId, isValuationOnly, isLiability,
  isTradable, toCents, fromCents, roundToCents, signedBalance, accountBalanceEffect, toClientAccount,
} = require("../shared/asset-accounts");

function dateValue(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}

function beijingDateValue(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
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
  const canCursor = Boolean(_ && typeof _.gt === "function");
  for (const ledgerId of ledgerIds) {
    let lastId = "";
    for (let offset = 0; ; offset += 100) {
      const query = { ledgerId };
      if (endDate) query.date = _.lte(endDate);
      if (canCursor && lastId) query._id = _.gt(lastId);
      let builder = db.collection("records").where(query);
      if (typeof builder.field === "function") {
        builder = builder.field({
          _id: true, ledgerId: true, date: true, createdAt: true, type: true, amount: true,
          accountId: true, accountScope: true, accountOwnerOpenid: true,
          toAccountId: true, toAccountScope: true, toAccountOwnerOpenid: true, ownerOpenid: true,
        });
      }
      if (canCursor) {
        builder = builder.orderBy("_id", "asc");
      } else {
        builder = builder.orderBy("date", "asc").orderBy("createdAt", "asc").skip(offset);
      }
      const page = await builder.limit(100).get();
      const list = (page && page.data) || [];
      rows.push(...list);
      if (list.length < 100) break;
      if (canCursor) {
        const nextId = list[list.length - 1] && list[list.length - 1]._id;
        if (!nextId || nextId === lastId) break;
        lastId = nextId;
      }
    }
  }
  rows.sort((a, b) =>
    String(a.date || "").localeCompare(String(b.date || "")) ||
    Number(a.createdAt || 0) - Number(b.createdAt || 0) ||
    String(a._id || "").localeCompare(String(b._id || ""))
  );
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
    accounts.push(...page.filter((item) => normalizeAccountScope(item.scope) === "personal"));
    if (page.length < 100) return accounts;
  }
}

async function readLedgerAccounts(ledgerId) {
  const accounts = [];
  for (let offset = 0; ; offset += 100) {
    const result = await db.collection("accounts").where({ scope: "ledger", ledgerId })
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

async function userAccessibleLedgers(openid) {
  const ledgers = await listLedgersForUser(openid);
  return (ledgers || []).filter((ledger) => ledger && ledger._id);
}

async function accountOwnerAndScope(openid, data = {}) {
  if (data.scope === "ledger") {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    const role = getLedgerRole(openid, ledger);
    assertReadable(role);
    return {
      scope: "ledger",
      ownerOpenid: ledger.ownerOpenid || openid,
      ledgers: [ledger],
      ledger,
      role,
    };
  }
  const ledgers = await userAccessibleLedgers(openid);
  return { scope: "personal", ownerOpenid: openid, ledgers, ledger: null, role: "owner" };
}

function signedAccountBalance(account, value) {
  return signedBalance(account.type, value);
}

function buildLedgerOwnerMap(ledgers = []) {
  return new Map((ledgers || []).filter((l) => l && l._id).map((l) => [l._id, l.ownerOpenid || ""]));
}

function currentBalanceMap(accounts, records, ledgerOwnerById = null) {
  const balancesCents = new Map(accounts.map((account) => [account.id, toCents(account.initialBalance || 0)]));
  for (const record of records) {
    for (const account of accounts) {
      if (balancesCents.has(account.id)) {
        balancesCents.set(
          account.id,
          balancesCents.get(account.id) + toCents(accountBalanceEffect(account, record, ledgerOwnerById)),
        );
      }
    }
  }
  const balances = new Map();
  for (const [id, cents] of balancesCents.entries()) {
    balances.set(id, fromCents(cents));
  }
  return balances;
}

function normalizeInputAccount(item) {
  const id = String(item.id || item.syncId || "").trim();
  const name = String(item.name || "").trim();
  const type = normalizeAccountType(item.type || item.typeKey);
  const balance = Number(item.balance);
  const currency = String(item.currency || "CNY").trim().toUpperCase();
  const allowedLedgerIds = item.allowedLedgerIds !== undefined
    ? normalizeAllowedLedgerIds(item.allowedLedgerIds)
    : undefined;
  if (!id || id.length > 128 || !name || [...name].length > 40 || !type ||
      !Number.isFinite(balance) || Math.abs(balance) > 999999999 ||
      Math.abs(balance * 100 - Math.round(balance * 100)) > 1e-6) {
    throw new Error("INVALID_ASSET_ACCOUNT");
  }
  if (!/^[A-Z]{3}$/.test(currency) || currency !== "CNY") throw new Error("UNSUPPORTED_ACCOUNT_CURRENCY");
  const creditLimit = item.creditLimit == null ? null : Number(item.creditLimit);
  if (creditLimit !== null && (!Number.isFinite(creditLimit) || creditLimit < 0 || creditLimit > 999999999)) {
    const err = new Error("INVALID_ASSET_ACCOUNT");
    err.code = "INVALID_ASSET_ACCOUNT";
    throw err;
  }
  const billingDay = item.billingDay == null ? null : Number(item.billingDay);
  if (billingDay !== null && (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31)) {
    const err = new Error("INVALID_ASSET_ACCOUNT");
    err.code = "INVALID_ASSET_ACCOUNT";
    throw err;
  }
  const paymentDueDay = item.paymentDueDay == null ? null : Number(item.paymentDueDay);
  if (paymentDueDay !== null && (!Number.isInteger(paymentDueDay) || paymentDueDay < 1 || paymentDueDay > 31)) {
    const err = new Error("INVALID_ASSET_ACCOUNT");
    err.code = "INVALID_ASSET_ACCOUNT";
    throw err;
  }
  const bankName = item.bankName == null ? null : String(item.bankName);
  const cardLastFour = item.cardLastFour == null ? null : String(item.cardLastFour);
  const note = item.note == null ? null : String(item.note);
  const icon = String(item.icon || "");
  const color = String(item.color || "");
  if (
    (bankName !== null && bankName.length > 60) ||
    (cardLastFour !== null && cardLastFour.length > 8) ||
    (note !== null && note.length > 200) ||
    icon.length > 120 ||
    color.length > 32
  ) {
    const err = new Error("INVALID_ASSET_ACCOUNT");
    err.code = "INVALID_ASSET_ACCOUNT";
    throw err;
  }
  return {
    id, syncId: String(item.syncId || id), name, type, typeKey: String(item.typeKey || type),
    typeName: String(item.typeName || name), group: String(item.group || ""),
    currency,
    balance: roundToCents(balance), balanceAdjusted: item.balanceAdjusted === true,
    hidden: item.hidden === true, archived: item.archived === true,
    sortOrder: Number.isInteger(item.sortOrder) ? item.sortOrder : 0,
    creditLimit,
    billingDay,
    paymentDueDay,
    bankName,
    cardLastFour,
    note,
    icon, color,
    ...(allowedLedgerIds !== undefined ? { allowedLedgerIds } : {}),
  };
}

function sortAccounts(list) {
  return list.sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0) || String(a.name).localeCompare(String(b.name), "zh-CN"));
}

async function getAccounts(openid, data = {}) {
  // 合并资产视图：个人账户 + 当前共享账本专属账户
  if (data.scope === "combined" && data.ledgerId) {
    const callerUser = await getUser(openid);
    if (!callerUser) throw new Error("USER_NOT_FOUND");
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    const role = getLedgerRole(openid, ledger);
    assertReadable(role);

    const personalAll = await readOwnerAccounts(openid);
    const ledgerAll = ledger.type === "shared" ? await readLedgerAccounts(ledger._id) : [];

    const personalActive = personalAll.filter((account) => !account.archived && !account.deleted);
    const ledgerActive = ledgerAll.filter((account) => !account.archived && !account.deleted);

    let personalBalances = new Map();
    if (personalActive.length) {
      const accessible = await userAccessibleLedgers(openid);
      const personalRecords = await readRecords(
        accessible.map((l) => l._id),
        { accountIds: personalActive.map((a) => a.id) },
      );
      personalBalances = currentBalanceMap(personalActive, personalRecords, buildLedgerOwnerMap(accessible));
    }

    let ledgerBalances = new Map();
    if (ledgerActive.length) {
      const ledgerRecords = await readRecords([ledger._id], {
        accountIds: ledgerActive.map((a) => a.id),
      });
      ledgerBalances = currentBalanceMap(ledgerActive, ledgerRecords);
    }

    const personalClient = sortAccounts(personalActive.slice()).map((account) =>
      toClientAccount(account, personalBalances.get(account.id) ?? Number(account.initialBalance || 0)));
    const ledgerClient = sortAccounts(ledgerActive.slice()).map((account) =>
      toClientAccount(account, ledgerBalances.get(account.id) ?? Number(account.initialBalance || 0)));

    const deletedAccounts = data.includeDeleted === true
      ? [
        ...personalAll.filter((account) => account.deleted && !account.archived).map((account) => ({
          id: account.id, name: account.name, type: account.type,
          typeKey: account.typeKey, icon: account.icon || "", color: account.color || "",
          scope: "personal", ledgerId: "",
        })),
        ...ledgerAll.filter((account) => account.deleted && !account.archived).map((account) => ({
          id: account.id, name: account.name, type: account.type,
          typeKey: account.typeKey, icon: account.icon || "", color: account.color || "",
          scope: "ledger", ledgerId: ledger._id,
        })),
      ]
      : undefined;

    return ok({
      configured: true,
      scope: "combined",
      ledgerId: ledger._id,
      ledgerType: ledger.type || "personal",
      ledgerRole: role,
      canWriteLedger: role === "owner" || role === "member",
      personalRevision: Number(callerUser.assetRevision || 0),
      ledgerRevision: Number(ledger.assetRevision || 0),
      revision: Number(callerUser.assetRevision || 0),
      accounts: [...personalClient, ...ledgerClient],
      ...(deletedAccounts ? { deletedAccounts } : {}),
    });
  }

  const ctx = await accountOwnerAndScope(openid, data);

  // 记账/搜索选账户：返回「本账本专属可交易账户」+「本人允许在此账本使用的个人可交易账户」
  if (ctx.scope === "ledger" && data.forTransactions === true) {
    const ledger = ctx.ledger;
    const callerUser = await getUser(openid);
    if (!callerUser) throw new Error("USER_NOT_FOUND");

    const ledgerAll = (await readLedgerAccounts(ledger._id))
      .filter((acc) => !acc.archived && !acc.deleted && !acc.hidden && isTradable(acc.type));
    const personalAll = (await readOwnerAccounts(openid))
      .filter((acc) => !acc.archived && !acc.deleted && !acc.hidden && isTradable(acc.type) && isAccountAllowedInLedger(acc, ledger._id));

    const ledgerRecords = ledgerAll.length
      ? await readRecords([ledger._id], { accountIds: ledgerAll.map((a) => a.id) })
      : [];
    const ledgerBalances = currentBalanceMap(ledgerAll, ledgerRecords);

    let personalBalances = new Map();
    if (personalAll.length) {
      const accessible = await userAccessibleLedgers(openid);
      const personalRecords = await readRecords(accessible.map((l) => l._id), { accountIds: personalAll.map((a) => a.id) });
      personalBalances = currentBalanceMap(personalAll, personalRecords, buildLedgerOwnerMap(accessible));
    }

    const ledgerClient = sortAccounts(ledgerAll).map((acc) =>
      toClientAccount(acc, ledgerBalances.get(acc.id) ?? Number(acc.initialBalance || 0)));
    const personalClient = sortAccounts(personalAll).map((acc) =>
      toClientAccount(acc, personalBalances.get(acc.id) ?? Number(acc.initialBalance || 0)));

    return ok({
      configured: true,
      scope: "ledger",
      ledgerId: ledger._id,
      ledgerRole: ctx.role,
      revision: Number(ledger.assetRevision || 0),
      personalRevision: Number(callerUser.assetRevision || 0),
      accounts: [...ledgerClient, ...personalClient],
    });
  }

  // 账本专属资产管理视图（不混合个人账户）
  if (ctx.scope === "ledger") {
    const ledger = ctx.ledger;
    const all = await readLedgerAccounts(ledger._id);
    const selected = data.accountId ? all.filter((account) => account.id === String(data.accountId)) : all;
    if (data.accountId && !selected.length) throw new Error("ACCOUNT_NOT_FOUND");
    const active = selected.filter((account) => !account.archived && !account.deleted);
    const records = await readRecords([ledger._id], { accountIds: active.map((account) => account.id) });
    const balances = currentBalanceMap(active, records);
    const accounts = sortAccounts(active.slice())
      .map((account) => toClientAccount(account, balances.get(account.id) ?? Number(account.initialBalance || 0)));
    const deletedAccounts = data.includeDeleted === true
      ? selected.filter((account) => account.deleted && !account.archived).map((account) => ({
        id: account.id, name: account.name, type: account.type,
        typeKey: account.typeKey, icon: account.icon || "", color: account.color || "",
        scope: "ledger", ledgerId: ledger._id,
      }))
      : undefined;
    return ok({
      configured: true,
      scope: "ledger",
      ledgerId: ledger._id,
      ledgerRole: ctx.role,
      canWrite: ctx.role === "owner" || ctx.role === "member",
      revision: Number(ledger.assetRevision || 0),
      accounts,
      ...(deletedAccounts ? { deletedAccounts } : {}),
    });
  }

  // 个人资产视图（默认）
  const ownerUser = await getUser(ctx.ownerOpenid);
  if (!ownerUser) throw new Error("USER_NOT_FOUND");
  const all = await readOwnerAccounts(ctx.ownerOpenid);
  const selected = data.accountId ? all.filter((account) => account.id === String(data.accountId)) : all;
  if (data.accountId && !selected.length) throw new Error("ACCOUNT_NOT_FOUND");
  const active = selected.filter((account) => !account.archived && !account.deleted);
  const records = await readRecords(ctx.ledgers.map((ledger) => ledger._id), { accountIds: active.map((account) => account.id) });
  const balances = currentBalanceMap(active, records, buildLedgerOwnerMap(ctx.ledgers));
  const forTransactions = data.forTransactions === true;
  const accounts = sortAccounts(
    active.filter((account) => !forTransactions || (!account.hidden && isTradable(account.type)))
  ).map((account) => toClientAccount(account, balances.get(account.id) ?? Number(account.initialBalance || 0)));
  const deletedAccounts = data.includeDeleted === true
    ? selected.filter((account) => account.deleted && !account.archived).map((account) => ({
      id: account.id, name: account.name, type: account.type,
      typeKey: account.typeKey, icon: account.icon || "", color: account.color || "",
      scope: "personal", ledgerId: "",
    }))
    : undefined;
  return ok({
    configured: true,
    scope: "personal",
    revision: Number(ownerUser.assetRevision || 0),
    accounts,
    ...(deletedAccounts ? { deletedAccounts } : {}),
  });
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

  const isLedgerScope = data.scope === "ledger";

  if (isLedgerScope) {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    const role = getLedgerRole(openid, ledger);
    assertWritable(role);
    const existing = await readLedgerAccounts(ledger._id);
    const existingById = new Map(existing.map((account) => [account.id, account]));
    const duplicateName = incoming.find((account) => existing.some((other) => other.id !== account.id &&
      other.name === account.name && !other.archived && !other.deleted));
    if (duplicateName) throw new Error("DUPLICATE_ACCOUNT_NAME");

    const needsBalanceRead = incoming.some((account) => account.balanceAdjusted);
    const adjustedIds = incoming.filter((account) => account.balanceAdjusted).map((account) => account.id);
    const records = needsBalanceRead ? await readRecords([ledger._id], { accountIds: adjustedIds }) : [];
    const effectCentsById = new Map();
    for (const account of incoming) {
      if (!account.balanceAdjusted) continue;
      const signedAccount = { ...account, scope: "ledger", ledgerId: ledger._id, initialBalance: 0 };
      effectCentsById.set(
        account.id,
        records.reduce((sum, record) => sum + toCents(accountBalanceEffect(signedAccount, record)), 0),
      );
    }

    const updated = await db.runTransaction(async (transaction) => {
      const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
      const currentLedger = (await ledgerRef.get()).data;
      if (!currentLedger) throw assetError("LEDGER_NOT_FOUND", "账本不存在");
      assertWritable(getLedgerRole(openid, currentLedger));
      assertNoAccountMigration(currentLedger);
      const revision = Number(currentLedger.assetRevision || 0);
      if (Number(ledger.assetRevision || 0) !== revision ||
          (data.expectedRevision !== undefined && Number(data.expectedRevision) !== revision)) {
        throw assetError("ASSET_ACCOUNT_CONFLICT", "账户列表已在其他设备更新，请刷新后重试");
      }
      const incomingIds = new Set(incoming.map((account) => account.id));
      for (const account of incoming) {
        const accountRef = transaction.collection("accounts").doc(ledgerAccountDocId(ledger._id, account.id));
        const previousSnapshot = existingById.get(account.id);
        const previous = previousSnapshot ? (await accountRef.get()).data : null;
        if (previous && previous.deleted) {
          throw assetError("ASSET_ACCOUNT_DELETED", "账户已删除，请刷新后重试");
        }
        let initialBalance;
        if (!previous) {
          initialBalance = signedAccountBalance(account, account.balance);
        } else if (account.balanceAdjusted) {
          initialBalance = fromCents(toCents(signedAccountBalance(account, account.balance)) - (effectCentsById.get(account.id) || 0));
        } else if (previous.type === account.type) {
          initialBalance = roundToCents(previous.initialBalance || 0);
        } else {
          initialBalance = signedAccountBalance(account, Math.abs(roundToCents(previous.initialBalance || 0)));
        }
        await accountRef.set({ data: {
          ...account,
          scope: "ledger",
          ledgerId: ledger._id,
          allowedLedgerIds: null,
          initialBalance,
          ownerOpenid: currentLedger.ownerOpenid || openid,
          updatedByOpenid: openid,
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
          data: { hidden: true, updatedByOpenid: openid, updatedAt: now() },
        });
      }
      await ledgerRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
      return revision + 1;
    });
    return ok({ revision: updated, scope: "ledger", ledgerId: ledger._id });
  }

  const user = await getUser(openid);
  if (!user) throw new Error("USER_NOT_FOUND");
  const existing = await readOwnerAccounts(openid);
  const existingById = new Map(existing.map((account) => [account.id, account]));
  const duplicateName = incoming.find((account) => existing.some((other) => other.id !== account.id &&
    other.name === account.name && !other.archived && !other.deleted));
  if (duplicateName) throw new Error("DUPLICATE_ACCOUNT_NAME");
  const needsBalanceRead = incoming.some((account) => account.balanceAdjusted);
  const ledgers = await userAccessibleLedgers(openid);
  const adjustedIds = incoming.filter((account) => account.balanceAdjusted).map((account) => account.id);
  const records = needsBalanceRead ? await readRecords(ledgers.map((ledger) => ledger._id), { accountIds: adjustedIds }) : [];
  const ledgerOwnerMap = buildLedgerOwnerMap(ledgers);
  const effectCentsById = new Map();
  for (const account of incoming) {
    if (!account.balanceAdjusted) continue;
    const signedAccount = { ...account, scope: "personal", ownerOpenid: openid, initialBalance: 0 };
    effectCentsById.set(
      account.id,
      records.reduce((sum, record) => sum + toCents(accountBalanceEffect(signedAccount, record, ledgerOwnerMap)), 0),
    );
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
      if (previous && previous.migrationState === "migrating") {
        throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "账户正在迁移中，请稍后重试");
      }
      let initialBalance;
      if (!previous) {
        initialBalance = signedAccountBalance(account, account.balance);
      } else if (account.balanceAdjusted) {
        initialBalance = fromCents(toCents(signedAccountBalance(account, account.balance)) - (effectCentsById.get(account.id) || 0));
      } else if (previous.type === account.type) {
        initialBalance = roundToCents(previous.initialBalance || 0);
      } else {
        initialBalance = signedAccountBalance(account, Math.abs(roundToCents(previous.initialBalance || 0)));
      }
      const nextAllowedLedgerIds = account.allowedLedgerIds !== undefined
        ? account.allowedLedgerIds
        : (previous && Array.isArray(previous.allowedLedgerIds) ? previous.allowedLedgerIds : null);
      await accountRef.set({ data: {
        ...account,
        scope: "personal",
        ledgerId: null,
        allowedLedgerIds: nextAllowedLedgerIds,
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
  return ok({ revision: updated, scope: "personal" });
}

async function changeAccountDeletion(openid, data, deleted) {
  const accountId = String(data.accountId || "").trim();
  if (!accountId || data.expectedRevision === undefined) {
    throw assetError("INVALID_ASSET_ACCOUNT", "账户信息不完整，请刷新后重试");
  }
  const isLedgerScope = data.scope === "ledger";
  if (isLedgerScope) {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    assertWritable(getLedgerRole(openid, ledger));
    const accounts = await readLedgerAccounts(ledger._id);
    const result = await db.runTransaction(async (transaction) => {
      const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
      const currentLedger = (await ledgerRef.get()).data;
      if (!currentLedger) throw assetError("LEDGER_NOT_FOUND", "账本不存在");
      assertWritable(getLedgerRole(openid, currentLedger));
      assertNoAccountMigration(currentLedger);
      const revision = Number(currentLedger.assetRevision || 0);
      const accountRef = transaction.collection("accounts").doc(ledgerAccountDocId(ledger._id, accountId));
      const account = (await accountRef.get()).data;
      if (!account || normalizeAccountScope(account.scope) !== "ledger" || account.ledgerId !== ledger._id || account.archived) {
        throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在");
      }
      if (Boolean(account.deleted) === deleted) return { revision, deleted };
      if (Number(data.expectedRevision) !== revision) {
        throw assetError("ASSET_ACCOUNT_CONFLICT", "账户列表已更新，请刷新后重试");
      }
      if (!deleted && accounts.some((item) => item.id !== accountId && !item.deleted && !item.archived && item.name === account.name)) {
        throw assetError("DUPLICATE_ACCOUNT_NAME", "已有同名账户，请先修改账户名称");
      }
      const statusChanges = Array.isArray(account.statusChanges) ? account.statusChanges.slice() : [];
      statusChanges.push({ date: businessDate(), deleted });
      await accountRef.update({ data: { deleted, statusChanges, updatedByOpenid: openid, updatedAt: now() } });
      await ledgerRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
      return { revision: revision + 1, deleted };
    });
    return ok(result);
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
    if (!account || account.ownerOpenid !== openid || normalizeAccountScope(account.scope) !== "personal" || account.archived) {
      throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在");
    }
    if (account.migrationState === "migrating") {
      throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "账户正在迁移中，请稍后重试");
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
  const isLedgerScope = data.scope === "ledger";
  if (isLedgerScope) {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    assertWritable(getLedgerRole(openid, ledger));
    const result = await db.runTransaction(async (transaction) => {
      const ledgerRef = transaction.collection("ledgers").doc(ledger._id);
      const currentLedger = (await ledgerRef.get()).data;
      if (!currentLedger) throw assetError("LEDGER_NOT_FOUND", "账本不存在");
      assertWritable(getLedgerRole(openid, currentLedger));
      assertNoAccountMigration(currentLedger);
      const revision = Number(currentLedger.assetRevision || 0);
      if (Number(data.expectedRevision) !== revision) {
        throw assetError("ASSET_ACCOUNT_CONFLICT", "账户列表已更新，请刷新后重试");
      }
      const accountRef = transaction.collection("accounts").doc(ledgerAccountDocId(ledger._id, accountId));
      const account = (await accountRef.get()).data;
      if (!account || normalizeAccountScope(account.scope) !== "ledger" || account.ledgerId !== ledger._id || account.archived) {
        throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在，请刷新后重试");
      }
      if (!account.deleted) throw assetError("ASSET_ACCOUNT_NOT_DELETED", "请先删除账户，再进行彻底删除");
      for (const field of ["accountId", "toAccountId"]) {
        const found = await transaction.collection("records").where({ ledgerId: ledger._id, [field]: accountId }).limit(1).get();
        if (!found || !Array.isArray(found.data)) {
          throw assetError("ASSET_ACCOUNT_REFERENCE_CHECK_FAILED", "无法确认账户是否关联账单，请稍后重试");
        }
        if (found.data.length) {
          throw assetError("ASSET_ACCOUNT_HAS_RECORDS", "该账户存在关联账单，无法彻底删除");
        }
      }
      await accountRef.remove();
      await ledgerRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
      return { revision: revision + 1 };
    });
    return ok(result);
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
    if (!account || account.ownerOpenid !== openid || normalizeAccountScope(account.scope) !== "personal" || account.archived) {
      throw assetError("ASSET_ACCOUNT_NOT_FOUND", "账户不存在，请刷新后重试");
    }
    if (account.migrationState === "migrating") {
      throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "账户正在迁移中，请稍后重试");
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

function projectRecordsForTrend(rawAccounts, rawRecords, ledgerOwnerById = null) {
  const byId = new Map(rawAccounts.map((acc) => [acc.id, acc]));
  const projected = [];
  for (const record of rawRecords) {
    const amountCents = Math.round(Number(record.amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) continue;
    const fromAcc = record.accountId ? byId.get(record.accountId) : null;
    const toAcc = record.toAccountId ? byId.get(record.toAccountId) : null;
    const matchFrom = Boolean(fromAcc && accountMatchesRecordSide(fromAcc, record, "from", ledgerOwnerById));
    const matchTo = Boolean(toAcc && accountMatchesRecordSide(toAcc, record, "to", ledgerOwnerById));
    if (record.type === "transfer") {
      if (matchFrom && matchTo && record.accountId !== record.toAccountId) {
        projected.push({ date: record.date, type: "transfer", accountId: record.accountId, toAccountId: record.toAccountId, amountCents });
      } else if (matchFrom) {
        // 跨作用域转出（如个人账户 -> 共享账本专属账户）：对本视角净资产为流出
        projected.push({ date: record.date, type: "expense", accountId: record.accountId, toAccountId: "", amountCents });
      } else if (matchTo) {
        // 跨作用域转入（如个人账户 -> 共享账本专属账户）：对本视角净资产为流入
        projected.push({ date: record.date, type: "income", accountId: record.toAccountId, toAccountId: "", amountCents });
      }
    } else if (matchFrom && (record.type === "income" || record.type === "expense")) {
      projected.push({ date: record.date, type: record.type, accountId: record.accountId, toAccountId: "", amountCents });
    }
  }
  return projected;
}

function trendAccountKey(account) {
  return `${normalizeAccountScope(account && account.scope)}:${account && account.id ? account.id : ""}`;
}

function projectRecordsForTrendCombined(rawAccounts, rawRecords, ledgerOwnerById = null) {
  const byId = new Map();
  for (const acc of rawAccounts) {
    if (!acc || !acc.id) continue;
    if (!byId.has(acc.id)) byId.set(acc.id, []);
    byId.get(acc.id).push(acc);
  }
  const matchSide = (record, side) => {
    const targetId = side === "to" ? record.toAccountId : record.accountId;
    if (!targetId) return null;
    const candidates = byId.get(targetId) || [];
    return candidates.find((acc) => accountMatchesRecordSide(acc, record, side, ledgerOwnerById)) || null;
  };
  const projected = [];
  for (const record of rawRecords) {
    const amountCents = Math.round(Number(record.amount) * 100);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) continue;
    const fromAcc = matchSide(record, "from");
    const toAcc = matchSide(record, "to");
    const fromKey = fromAcc ? trendAccountKey(fromAcc) : "";
    const toKey = toAcc ? trendAccountKey(toAcc) : "";
    if (record.type === "transfer") {
      if (fromKey && toKey && fromKey !== toKey) {
        projected.push({ date: record.date, type: "transfer", accountId: fromKey, toAccountId: toKey, amountCents });
      } else if (fromKey && !toKey) {
        projected.push({ date: record.date, type: "expense", accountId: fromKey, toAccountId: "", amountCents });
      } else if (!fromKey && toKey) {
        projected.push({ date: record.date, type: "income", accountId: toKey, toAccountId: "", amountCents });
      }
    } else if (fromKey && (record.type === "income" || record.type === "expense")) {
      projected.push({ date: record.date, type: record.type, accountId: fromKey, toAccountId: "", amountCents });
    }
  }
  return projected;
}

async function getNetWorthTrend(openid, data = {}) {
  const endDate = data.endDate || beijingDateValue(new Date());
  const startDate = data.startDate || shiftDate(endDate, -179);
  assertDateRange(startDate, endDate);

  const earliestDateByAccount = (projectedRecords = []) => {
    const map = new Map();
    for (const rec of projectedRecords) {
      if (!rec || !rec.date) continue;
      for (const id of [rec.accountId, rec.toAccountId]) {
        if (!id) continue;
        const prev = map.get(id);
        if (!prev || rec.date < prev) map.set(id, rec.date);
      }
    }
    return map;
  };

  if (data.scope === "combined" && data.ledgerId) {
    const ledger = await getLedgerForUser(openid, data.ledgerId);
    assertReadable(getLedgerRole(openid, ledger));
    const personalRaw = (await readOwnerAccounts(openid)).filter((account) => !account.archived);
    const ledgerRaw = ledger.type === "shared"
      ? (await readLedgerAccounts(ledger._id)).filter((account) => !account.archived)
      : [];
    const rawAccounts = [
      ...personalRaw.map((acc) => ({ ...acc, scope: "personal" })),
      ...ledgerRaw.map((acc) => ({ ...acc, scope: "ledger", ledgerId: ledger._id })),
    ];
    if (!rawAccounts.length) return ok({ startDate, endDate, points: [] });

    const accessible = await userAccessibleLedgers(openid);
    const ledgerIds = Array.from(new Set([
      ...accessible.map((l) => l._id),
      ledger._id,
    ].filter(Boolean)));
    const rawRecords = await readRecords(ledgerIds, {
      endDate,
      accountIds: Array.from(new Set(rawAccounts.map((account) => account.id))),
    });
    const ledgerOwnerMap = buildLedgerOwnerMap([...accessible, ledger]);
    const records = projectRecordsForTrendCombined(rawAccounts, rawRecords, ledgerOwnerMap);
    const earliestMap = earliestDateByAccount(records);
    const accounts = rawAccounts.map((account) => {
      const id = trendAccountKey(account);
      const createdAtDate = account.createdAt ? (beijingDateValue(account.createdAt) || startDate) : startDate;
      const earliestRec = earliestMap.get(id);
      return {
        id,
        kind: account.type === "credit_card" ? "credit" : (isLiability(account.type) ? "liability" : "asset"),
        initialCents: Math.round(Number(account.initialBalance || 0) * 100),
        valuationOnly: isValuationOnly(account.type),
        createdDate: earliestRec && earliestRec < createdAtDate ? earliestRec : createdAtDate,
        statusChanges: account.statusChanges || [],
      };
    });
    const points = dailyNetWorth(accounts, records, startDate, endDate);
    return ok({ startDate, endDate, points });
  }

  const ctx = await accountOwnerAndScope(openid, data);
  const accountResult = ctx.scope === "ledger"
    ? await readLedgerAccounts(ctx.ledger._id)
    : await readOwnerAccounts(openid);
  const rawAccounts = accountResult.filter((account) => !account.archived);
  if (!rawAccounts.length) return ok({ startDate, endDate, points: [] });
  const rawRecords = await readRecords(ctx.ledgers.map((ledger) => ledger._id), {
    endDate,
    accountIds: rawAccounts.map((account) => account.id),
  });
  const records = projectRecordsForTrend(rawAccounts, rawRecords, buildLedgerOwnerMap(ctx.ledgers));
  const earliestMap = earliestDateByAccount(records);
  const accounts = rawAccounts.map((account) => {
    const createdAtDate = account.createdAt ? (beijingDateValue(account.createdAt) || startDate) : startDate;
    const earliestRec = earliestMap.get(account.id);
    return {
      id: account.id,
      kind: account.type === "credit_card" ? "credit" : (isLiability(account.type) ? "liability" : "asset"),
      initialCents: Math.round(Number(account.initialBalance || 0) * 100),
      valuationOnly: isValuationOnly(account.type),
      createdDate: earliestRec && earliestRec < createdAtDate ? earliestRec : createdAtDate,
      statusChanges: account.statusChanges || [],
    };
  });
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

function buildScopeAccountMatcher(accountId, { scope = "personal", ownerOpenid = "", memberLedgerOnly = false } = {}) {
  if (scope === "ledger") {
    return _.or([
      { accountId, accountScope: "ledger" },
      { toAccountId: accountId, toAccountScope: "ledger" },
    ]);
  }
  if (memberLedgerOnly) {
    return _.or([
      { accountId, accountScope: "personal", accountOwnerOpenid: ownerOpenid },
      { toAccountId: accountId, toAccountScope: "personal", toAccountOwnerOpenid: ownerOpenid },
    ]);
  }
  return _.or([{ accountId }, { toAccountId: accountId }]);
}

function buildAccountRecordsQuery(ledgerIds, accountId, { date, cursor, cursorCreatedAt, scope, ownerOpenid, memberLedgerOnly } = {}) {
  const ledgerClause = ledgerIds.length === 1
    ? { ledgerId: ledgerIds[0] }
    : { ledgerId: _.in(ledgerIds) };
  const clauses = [
    ledgerClause,
    buildScopeAccountMatcher(accountId, { scope, ownerOpenid, memberLedgerOnly }),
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

function buildQuerySpecs(ctx, ledgers) {
  if (ctx.scope === "ledger") {
    const ids = ledgers.map((l) => l._id).filter(Boolean);
    return chunkArray(ids, ACCOUNT_RECORD_LEDGER_CHUNK_SIZE).map((chunk) => ({
      chunk,
      scope: "ledger",
      ownerOpenid: "",
      memberLedgerOnly: false,
    }));
  }
  const ownedIds = ledgers.filter((l) => l.ownerOpenid === ctx.ownerOpenid).map((l) => l._id).filter(Boolean);
  const memberIds = ledgers.filter((l) => l.ownerOpenid !== ctx.ownerOpenid).map((l) => l._id).filter(Boolean);
  return [
    ...chunkArray(ownedIds, ACCOUNT_RECORD_LEDGER_CHUNK_SIZE).map((chunk) => ({
      chunk,
      scope: "personal",
      ownerOpenid: ctx.ownerOpenid,
      memberLedgerOnly: false,
    })),
    ...chunkArray(memberIds, ACCOUNT_RECORD_LEDGER_CHUNK_SIZE).map((chunk) => ({
      chunk,
      scope: "personal",
      ownerOpenid: ctx.ownerOpenid,
      memberLedgerOnly: true,
    })),
  ];
}

async function queryAccountRecordsPage(querySpecs, accountId, { limit, date, cursor, cursorCreatedAt } = {}) {
  const merged = [];
  for (const spec of querySpecs) {
    const query = buildAccountRecordsQuery(spec.chunk, accountId, {
      date,
      cursor,
      cursorCreatedAt,
      scope: spec.scope,
      ownerOpenid: spec.ownerOpenid,
      memberLedgerOnly: spec.memberLedgerOnly,
    });
    const res = await db.collection("records")
      .where(query)
      .orderBy("date", "desc")
      .orderBy("createdAt", "desc")
      .orderBy("_id", "desc")
      .limit(limit)
      .get();
    merged.push(...(res.data || []));
  }
  if (querySpecs.length > 1) {
    merged.sort(compareAccountRecordsDesc);
  }
  return merged.slice(0, limit);
}

async function scanAccountRecordsByCursor(querySpecs, accountId, { date } = {}) {
  const rows = [];
  for (const spec of querySpecs) {
    let cursor = null;
    let cursorCreatedAt = null;
    while (true) {
      const query = buildAccountRecordsQuery(spec.chunk, accountId, {
        date,
        cursor,
        cursorCreatedAt,
        scope: spec.scope,
        ownerOpenid: spec.ownerOpenid,
        memberLedgerOnly: spec.memberLedgerOnly,
      });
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

async function aggregateAccountSummary(querySpecs, accountId, extraDate) {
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
      for (const spec of querySpecs) {
        const matchQuery = buildAccountRecordsQuery(spec.chunk, accountId, {
          date: extraDate,
          scope: spec.scope,
          ownerOpenid: spec.ownerOpenid,
          memberLedgerOnly: spec.memberLedgerOnly,
        });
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
  const rows = await scanAccountRecordsByCursor(querySpecs, accountId, { date: extraDate });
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

async function readSnapshotRevision(ctx) {
  if (ctx.scope === "ledger") {
    const ledgerDoc = await db.collection("ledgers").doc(ctx.ledger._id).get();
    if (!ledgerDoc || !ledgerDoc.data) return null;
    return Number(ledgerDoc.data.assetRevision || 0);
  }
  const user = await getUser(ctx.ownerOpenid);
  if (!user) return null;
  return Number(user.assetRevision || 0);
}

async function listAccountRecords(openid, data = {}) {
  const ctx = await accountOwnerAndScope(openid, data);
  const { ownerOpenid, ledgers } = ctx;
  const accountId = String(data.accountId || "").trim();
  if (!accountId) throw assetError("ACCOUNT_ID_REQUIRED", "缺少账户标识");
  const snapshotRevision = await readSnapshotRevision(ctx);
  if (snapshotRevision === null) {
    throw assetError(ctx.scope === "ledger" ? "LEDGER_NOT_FOUND" : "USER_NOT_FOUND", ctx.scope === "ledger" ? "账本不存在" : "用户不存在");
  }
  if (data.expectedRevision !== undefined && data.expectedRevision !== null) {
    const expected = Number(data.expectedRevision);
    if (!Number.isSafeInteger(expected) || expected !== snapshotRevision) {
      throw assetError("ASSET_RECORD_SNAPSHOT_CHANGED", "账户流水已更新，请刷新");
    }
  }
  const docId = ctx.scope === "ledger"
    ? ledgerAccountDocId(ctx.ledger._id, accountId)
    : accountDocId(ownerOpenid, accountId);
  const account = await db.collection("accounts").doc(docId).get();
  if (!account.data || account.data.archived) throw assetError("ACCOUNT_NOT_FOUND", "账户不存在");
  if (ctx.scope === "ledger" && (normalizeAccountScope(account.data.scope) !== "ledger" || account.data.ledgerId !== ctx.ledger._id)) {
    throw assetError("ACCOUNT_NOT_FOUND", "账户不存在");
  }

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

  const ledgerOwnerById = buildLedgerOwnerMap(ledgers);
  const querySpecs = buildQuerySpecs(ctx, ledgers);
  const accountName = account.data.name || "";
  const matchesTarget = (record) => (
    accountMatchesRecordSide(account.data, record, "from", ledgerOwnerById) ||
    accountMatchesRecordSide(account.data, record, "to", ledgerOwnerById)
  );

  // 向后兼容旧版无分页调用：数据库侧过滤并按稳定序全量返回
  if (!isPaginated) {
    const rows = (await scanAccountRecordsByCursor(querySpecs, accountId)).filter(matchesTarget);
    const finalRevision = await readSnapshotRevision(ctx);
    if (finalRevision === null || finalRevision !== snapshotRevision) {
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
      !matchesTarget(cursorRecord) ||
      cursorRecord.createdAt === undefined ||
      cursorRecord.createdAt === null
    ) {
      throw assetError("INVALID_RECORD_CURSOR", "分页游标无效");
    }
    cursor = { date: data.cursor.date, id: data.cursor.id };
    cursorCreatedAt = cursorRecord.createdAt;
  }

  const pagePromise = queryAccountRecordsPage(querySpecs, accountId, {
    limit: pageSize + 1,
    cursor,
    cursorCreatedAt,
  });
  const summaryPromise = includeSummary
    ? aggregateAccountSummary(querySpecs, accountId)
    : Promise.resolve(null);

  const [fetchedRowsRaw, summary] = await Promise.all([pagePromise, summaryPromise]);
  const fetchedRows = fetchedRowsRaw.filter(matchesTarget);
  const hasMore = fetchedRows.length > pageSize;
  const pageRows = hasMore ? fetchedRows.slice(0, pageSize) : fetchedRows;
  const last = pageRows[pageRows.length - 1] || null;
  const nextCursor = hasMore && last ? { date: last.date, id: last._id } : null;

  let boundaryDaySummary = null;
  if (hasMore && last && last.date) {
    const dayStats = await aggregateAccountSummary(querySpecs, accountId, last.date);
    boundaryDaySummary = {
      date: last.date,
      expenseCents: dayStats.totalExpenseCents,
      incomeCents: dayStats.totalIncomeCents,
    };
  }

  // 读取后再次核验 assetRevision，保证页数据 + 汇总 + 边界日小计属于同一快照
  const finalRevision = await readSnapshotRevision(ctx);
  if (finalRevision === null || finalRevision !== snapshotRevision) {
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

const ACCOUNT_MIGRATE_BATCH_SIZE = 25;

async function findCrossLedgerAccountRecords(account, targetLedgerId, ownerOpenid) {
  const rows = [];
  for (let offset = 0; ; offset += 100) {
    const res = await db.collection("records")
      .where(_.or([{ accountId: account.id }, { toAccountId: account.id }]))
      .orderBy("_id", "asc")
      .skip(offset)
      .limit(100)
      .get();
    const page = (res && res.data) || [];
    for (const record of page) {
      const matchFrom = accountMatchesRecordSide(account, record, "from");
      const matchTo = accountMatchesRecordSide(account, record, "to");
      if (!matchFrom && !matchTo) continue;
      if (record.ledgerId !== targetLedgerId) {
        return { hasOtherLedger: true, otherLedgerId: record.ledgerId || "" };
      }
      rows.push(record);
    }
    if (page.length < 100) break;
  }
  return { hasOtherLedger: false, targetRecords: rows, ownerOpenid };
}

async function advanceAccountMigration(operation, expectedStage, nextStage, patch = {}) {
  return db.runTransaction(async (transaction) => {
    const ref = transaction.collection("ledgerOperations").doc(operation._id);
    const current = (await ref.get()).data;
    if (
      !current ||
      current.type !== "account-scope-migrate" ||
      current.accountId !== operation.accountId ||
      current.targetLedgerId !== operation.targetLedgerId ||
      current.ownerOpenid !== operation.ownerOpenid
    ) {
      throw assetError("ACCOUNT_MIGRATION_STATE_INVALID", "账户迁移状态异常，请刷新后重试");
    }
    if (current.stage !== expectedStage) return { ...current, _id: operation._id };
    const changes = { ...patch, stage: nextStage, updatedAt: now() };
    await ref.update({ data: changes });
    return { ...current, ...changes, _id: operation._id };
  });
}

async function migrateAccountToLedger(openid, data = {}) {
  const accountId = String(data.accountId || "").trim();
  const targetLedgerId = String(data.targetLedgerId || "").trim();
  const expectedUserRevision = data.expectedUserRevision;
  if (!accountId || !targetLedgerId || !Number.isSafeInteger(expectedUserRevision) || expectedUserRevision < 0) {
    throw assetError("INVALID_ASSET_ACCOUNT", "账户迁移参数不完整，请刷新后重试");
  }

  const user = await getUser(openid);
  if (!user) throw assetError("USER_NOT_FOUND", "用户不存在");

  const ledger = await getLedgerForUser(openid, targetLedgerId);
  if (getLedgerRole(openid, ledger) !== "owner") {
    throw assetError("ONLY_OWNER_CAN_MIGRATE_ACCOUNT", "仅账本创建者可将账户转为该账本专属");
  }
  if (ledger.categoryDeletionId || ledger.categoryRepairState) {
    throw assetError("CATEGORY_DELETION_IN_PROGRESS", "账本正在整理分类，请稍后重试");
  }

  const key = `migrate:personal:${openid}:${accountId}:${targetLedgerId}`;
  let operation = await getOperation("account-scope-migrate", key);
  if (operation && operation.ownerOpenid !== openid) {
    throw assetError("ONLY_OWNER_CAN_MIGRATE_ACCOUNT", "仅账本创建者可将账户转为该账本专属");
  }
  if (ledger.accountMigrationId && (!operation || ledger.accountMigrationId !== operation._id)) {
    assertNoAccountMigration(ledger);
  }
  if (operation && operation.stage === "complete") {
    const freshUser = await getUser(openid);
    const freshLedger = await getLedgerForUser(openid, targetLedgerId);
    return ok({
      accountId,
      targetLedgerId,
      scope: "ledger",
      migratedRecords: Number(operation.migratedRecords || 0),
      userRevision: Number((freshUser && freshUser.assetRevision) || 0),
      ledgerRevision: Number((freshLedger && freshLedger.assetRevision) || 0),
      operationId: operation._id,
    });
  }

  const sourceDocId = accountDocId(openid, accountId);
  const targetDocId = ledgerAccountDocId(targetLedgerId, accountId);

  if (!operation) {
    const sourceSnap = await db.collection("accounts").doc(sourceDocId).get();
    const sourceAccount = sourceSnap && sourceSnap.data;
    if (!sourceAccount || sourceAccount.ownerOpenid !== openid ||
        normalizeAccountScope(sourceAccount.scope) !== "personal" ||
        sourceAccount.archived || sourceAccount.deleted) {
      throw assetError("ASSET_ACCOUNT_NOT_FOUND", "个人账户不存在或不可迁移");
    }
    if (sourceAccount.migrationState === "migrating") {
      throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "该账户正在迁移中，请稍后重试");
    }

    const existingLedgerAccounts = await readLedgerAccounts(targetLedgerId);
    if (existingLedgerAccounts.some((item) => item.id === accountId && !item.archived)) {
      throw assetError("DUPLICATE_ACCOUNT_ID", "目标账本已存在同标识账户");
    }
    if (existingLedgerAccounts.some((item) => !item.archived && !item.deleted && item.name === sourceAccount.name)) {
      throw assetError("DUPLICATE_ACCOUNT_NAME", "目标账本已存在同名账户，请先修改账户名称");
    }

    const check = await findCrossLedgerAccountRecords(sourceAccount, targetLedgerId, openid);
    if (check.hasOtherLedger) {
      throw assetError(
        "ACCOUNT_HAS_OTHER_LEDGER_RECORDS",
        "该账户在其他账本存在关联账单，无法转为当前账本专属"
      );
    }

    // 阶段 1：fence（事务内核验版本、加栅栏并创建可恢复操作记录）
    operation = await db.runTransaction(async (transaction) => {
      const userRef = transaction.collection("users").doc(user._id);
      const currentUser = (await userRef.get()).data;
      if (!currentUser) throw assetError("USER_NOT_FOUND", "用户不存在");
      if (Number(currentUser.assetRevision || 0) !== expectedUserRevision) {
        throw assetError("ASSET_ACCOUNT_CONFLICT", "个人账户列表已更新，请刷新后重试");
      }

      const ledgerRef = transaction.collection("ledgers").doc(targetLedgerId);
      const currentLedger = (await ledgerRef.get()).data;
      if (!currentLedger || getLedgerRole(openid, currentLedger) !== "owner") {
        throw assetError("ONLY_OWNER_CAN_MIGRATE_ACCOUNT", "仅账本创建者可将账户转为该账本专属");
      }
      assertNoAccountMigration(currentLedger);
      if (currentLedger.categoryDeletionId || currentLedger.categoryRepairState) {
        throw assetError("CATEGORY_DELETION_IN_PROGRESS", "账本正在整理分类，请稍后重试");
      }

      const accRef = transaction.collection("accounts").doc(sourceDocId);
      const currentAccount = (await accRef.get()).data;
      if (!currentAccount || currentAccount.ownerOpenid !== openid ||
          normalizeAccountScope(currentAccount.scope) !== "personal" ||
          currentAccount.archived || currentAccount.deleted) {
        throw assetError("ASSET_ACCOUNT_NOT_FOUND", "个人账户不存在或不可迁移");
      }
      if (currentAccount.migrationState === "migrating") {
        throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "该账户正在迁移中，请稍后重试");
      }

      const opState = {
        type: "account-scope-migrate",
        key,
        accountId,
        targetLedgerId,
        ownerOpenid: openid,
        stage: "migrate_records",
        status: "running",
        migratedRecords: 0,
        accountSnapshot: currentAccount,
        createdAt: now(),
        updatedAt: now(),
      };
      const createdOp = await transaction.collection("ledgerOperations").add({ data: opState });
      await accRef.update({
        data: { migrationState: "migrating", migrationOperationId: createdOp._id, updatedAt: now() },
      });
      await ledgerRef.update({
        data: { accountMigrationId: createdOp._id, syncRevision: _.inc(1), updatedAt: now() },
      });
      return { ...opState, _id: createdOp._id };
    });
  }

  const snapshot = operation.accountSnapshot || {};
  let migratedCount = Number(operation.migratedRecords || 0);

  // 阶段 2：migrate_records（分批幂等改写目标账本内关联账单的 scope）
  if (operation.stage === "migrate_records") {
    const query = _.and([
      { ledgerId: targetLedgerId },
      _.or([{ accountId }, { toAccountId: accountId }]),
    ]);
    const candidates = [];
    for (let offset = 0; ; offset += 100) {
      const pageRes = await db.collection("records").where(query)
        .orderBy("_id", "asc").skip(offset).limit(100).get();
      const page = (pageRes && pageRes.data) || [];
      candidates.push(...page);
      if (page.length < 100) break;
    }

    const pending = candidates.filter((record) => {
      const fromMatches = accountMatchesRecordSide(snapshot, record, "from") && record.accountScope !== "ledger";
      const toMatches = accountMatchesRecordSide(snapshot, record, "to") && record.toAccountScope !== "ledger";
      return fromMatches || toMatches;
    });

    for (let i = 0; i < pending.length; i += ACCOUNT_MIGRATE_BATCH_SIZE) {
      const batch = pending.slice(i, i + ACCOUNT_MIGRATE_BATCH_SIZE);
      await db.runTransaction(async (transaction) => {
        for (const row of batch) {
          const recRef = transaction.collection("records").doc(row._id);
          const current = (await recRef.get()).data;
          if (!current || current.ledgerId !== targetLedgerId) continue;
          const patch = {};
          if (accountMatchesRecordSide(snapshot, current, "from") && current.accountScope !== "ledger") {
            patch.accountScope = "ledger";
            patch.accountOwnerOpenid = "";
          }
          if (accountMatchesRecordSide(snapshot, current, "to") && current.toAccountScope !== "ledger") {
            patch.toAccountScope = "ledger";
            patch.toAccountOwnerOpenid = "";
          }
          if (Object.keys(patch).length) {
            patch.syncVersion = _.inc(1);
            patch.updatedAt = now();
            await recRef.update({ data: patch });
            migratedCount += 1;
          }
        }
      });
    }

    operation = await advanceAccountMigration(operation, "migrate_records", "switch_account", {
      migratedRecords: migratedCount,
    });
  }

  // 阶段 3：switch_account（单事务原子新建账本专属账户、删除原个人账户、解栅栏并递增双端 assetRevision）
  if (operation.stage === "switch_account") {
    const result = await db.runTransaction(async (transaction) => {
      const opRef = transaction.collection("ledgerOperations").doc(operation._id);
      const currentOp = (await opRef.get()).data;
      if (!currentOp || currentOp.ownerOpenid !== openid || currentOp.accountId !== accountId) {
        throw assetError("ACCOUNT_MIGRATION_STATE_INVALID", "账户迁移状态异常");
      }
      if (currentOp.stage === "complete") {
        const u = (await transaction.collection("users").doc(user._id).get()).data;
        const l = (await transaction.collection("ledgers").doc(targetLedgerId).get()).data;
        return {
          userRevision: Number((u && u.assetRevision) || 0),
          ledgerRevision: Number((l && l.assetRevision) || 0),
          migratedRecords: Number(currentOp.migratedRecords || 0),
        };
      }

      const userRef = transaction.collection("users").doc(user._id);
      const currentUser = (await userRef.get()).data;
      const ledgerRef = transaction.collection("ledgers").doc(targetLedgerId);
      const currentLedger = (await ledgerRef.get()).data;
      if (!currentUser || !currentLedger) {
        throw assetError("ACCOUNT_MIGRATION_STATE_INVALID", "用户或账本不存在");
      }

      const srcRef = transaction.collection("accounts").doc(sourceDocId);
      const srcData = (await srcRef.get()).data || snapshot;
      const targetRef = transaction.collection("accounts").doc(targetDocId);
      const { _id: _omitId, migrationState: _omitMs, migrationOperationId: _omitMo, ...cleanAccount } = srcData;

      await targetRef.set({
        data: {
          ...cleanAccount,
          scope: "ledger",
          ledgerId: targetLedgerId,
          allowedLedgerIds: null,
          ownerOpenid: currentLedger.ownerOpenid || openid,
          updatedByOpenid: openid,
          updatedAt: now(),
        },
      });
      await srcRef.remove();

      const nextUserRevision = Number(currentUser.assetRevision || 0) + 1;
      const nextLedgerRevision = Number(currentLedger.assetRevision || 0) + 1;

      await userRef.update({ data: { assetRevision: _.inc(1), updatedAt: now() } });
      await ledgerRef.update({
        data: {
          accountMigrationId: "",
          assetRevision: _.inc(1),
          syncRevision: _.inc(1),
          updatedAt: now(),
        },
      });
      await opRef.update({
        data: {
          stage: "complete",
          status: "complete",
          migratedRecords: migratedCount,
          completedAt: now(),
          updatedAt: now(),
        },
      });

      return {
        userRevision: nextUserRevision,
        ledgerRevision: nextLedgerRevision,
        migratedRecords: migratedCount,
      };
    });

    return ok({
      accountId,
      targetLedgerId,
      scope: "ledger",
      ...result,
      operationId: operation._id,
    });
  }

  throw assetError("ACCOUNT_MIGRATION_IN_PROGRESS", "账户迁移进行中，请稍后重试");
}

module.exports = {
  getAccounts,
  updateAccounts,
  deleteAccount,
  restoreAccount,
  purgeAccount,
  migrateAccountToLedger,
  getNetWorthTrend,
  listAccountRecords,
};
