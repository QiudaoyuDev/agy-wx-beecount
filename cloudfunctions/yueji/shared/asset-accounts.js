const crypto = require("crypto");

const TYPE_ALIASES = {
  cash: "cash", wechat: "wechat", alipay: "alipay", debit: "bank_card",
  bank_card: "bank_card", credit: "credit_card", credit_card: "credit_card",
  investment: "investment", loan: "loan", other: "other", real_estate: "real_estate",
  vehicle: "vehicle", insurance: "insurance", social_fund: "social_fund",
};
const UI_TYPE_KEYS = { bank_card: "debit", credit_card: "credit" };
const VALUATION_ONLY_TYPES = new Set(["real_estate", "vehicle", "investment", "insurance", "social_fund", "loan"]);
const LIABILITY_TYPES = new Set(["credit_card", "loan"]);

function normalizeAccountType(value) {
  return TYPE_ALIASES[String(value || "")] || "";
}

function accountDocId(ownerOpenid, accountId) {
  return crypto.createHash("sha256").update(`${ownerOpenid}:${accountId}`).digest("hex");
}

function ledgerAccountDocId(ledgerId, accountId) {
  return crypto.createHash("sha256").update(`ledger:${ledgerId}:${accountId}`).digest("hex");
}

function normalizeAccountScope(value) {
  return value === "ledger" ? "ledger" : "personal";
}

function normalizeAllowedLedgerIds(value) {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) throw new Error("INVALID_ASSET_ACCOUNT");
  const seen = new Set();
  const list = [];
  for (const raw of value) {
    const id = String(raw || "").trim();
    if (!id || id.length > 128) throw new Error("INVALID_ASSET_ACCOUNT");
    if (!seen.has(id)) {
      seen.add(id);
      list.push(id);
    }
  }
  if (list.length > 64) throw new Error("INVALID_ASSET_ACCOUNT");
  return list;
}

function isAccountAllowedInLedger(account, ledgerId) {
  if (!account || !ledgerId) return false;
  if (normalizeAccountScope(account.scope) === "ledger") {
    return account.ledgerId === ledgerId;
  }
  if (!Array.isArray(account.allowedLedgerIds)) return true;
  return account.allowedLedgerIds.includes(ledgerId);
}

function accountMatchesRecordSide(account, record, side = "from", ledgerOwnerById = null) {
  if (!account || !record) return false;
  const idField = side === "to" ? "toAccountId" : "accountId";
  const scopeField = side === "to" ? "toAccountScope" : "accountScope";
  const ownerField = side === "to" ? "toAccountOwnerOpenid" : "accountOwnerOpenid";
  if (!record[idField] || record[idField] !== account.id) return false;
  const accountScope = normalizeAccountScope(account.scope);
  const recordScope = record[scopeField];
  if (recordScope === "ledger") {
    return accountScope === "ledger" && record.ledgerId === account.ledgerId;
  }
  if (recordScope === "personal") {
    if (accountScope !== "personal") return false;
    return !record[ownerField] || !account.ownerOpenid || record[ownerField] === account.ownerOpenid;
  }
  // 历史记录无 accountScope 字段：仅归属个人账户；若未记录 accountOwnerOpenid 且传入账本所有者映射，则按账本所有者归属
  if (accountScope === "ledger") return false;
  const implicitOwner = record[ownerField] || (ledgerOwnerById && record.ledgerId ? ledgerOwnerById.get(record.ledgerId) : "");
  return !implicitOwner || !account.ownerOpenid || implicitOwner === account.ownerOpenid;
}

function isValuationOnly(type) {
  return VALUATION_ONLY_TYPES.has(type);
}

function isTradable(type) {
  return !isValuationOnly(type);
}

function isLiability(type) {
  return LIABILITY_TYPES.has(type);
}

function toCents(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function fromCents(cents) {
  const rounded = Math.round(Number(cents) || 0);
  return rounded === 0 ? 0 : rounded / 100;
}

function roundToCents(value) {
  const num = Number(value);
  return Number.isFinite(num) ? fromCents(Math.round(num * 100)) : 0;
}

function signedBalance(type, amount) {
  const value = roundToCents(amount);
  return isLiability(type) ? -Math.abs(value) : value;
}

function accountBalanceEffect(account, record, ledgerOwnerById = null) {
  if (isValuationOnly(account.type)) return 0;
  const amount = Math.round(Number(record.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (record.type === "income" && accountMatchesRecordSide(account, record, "from", ledgerOwnerById)) return amount;
  if (record.type === "expense" && accountMatchesRecordSide(account, record, "from", ledgerOwnerById)) return -amount;
  if (record.type === "transfer") {
    let delta = 0;
    if (accountMatchesRecordSide(account, record, "from", ledgerOwnerById)) delta -= amount;
    if (accountMatchesRecordSide(account, record, "to", ledgerOwnerById)) delta += amount;
    return delta;
  }
  return 0;
}

function toClientAccount(account, balance) {
  const cleanBalance = roundToCents(balance);
  const cleanInitial = roundToCents(account.initialBalance || 0);
  const liability = isLiability(account.type);
  const creditOverpayment = account.type === "credit_card" && cleanBalance > 0;
  const shown = liability ? Math.abs(cleanBalance) : cleanBalance;
  const scope = normalizeAccountScope(account.scope);
  return {
    id: account.id,
    syncId: account.syncId || account.id,
    name: account.name,
    type: account.type,
    typeKey: account.typeKey || UI_TYPE_KEYS[account.type] || account.type,
    typeName: account.typeName || account.name,
    group: account.group || (liability ? "liability" : "bank"),
    scope,
    ledgerId: scope === "ledger" ? String(account.ledgerId || "") : "",
    allowedLedgerIds: scope === "ledger" ? null : (Array.isArray(account.allowedLedgerIds) ? account.allowedLedgerIds.slice() : null),
    currency: account.currency || "CNY",
    balance: shown,
    balanceSigned: cleanBalance,
    initialBalance: liability ? Math.abs(cleanInitial) : cleanInitial,
    isLiability: liability && !creditOverpayment,
    isCreditOverpayment: creditOverpayment,
    hidden: account.hidden === true,
    archived: account.archived === true,
    deleted: account.deleted === true,
    sortOrder: Number(account.sortOrder || 0),
    creditLimit: account.creditLimit == null ? null : Number(account.creditLimit),
    billingDay: account.billingDay == null ? null : Number(account.billingDay),
    paymentDueDay: account.paymentDueDay == null ? null : Number(account.paymentDueDay),
    bankName: account.bankName || "",
    cardLastFour: account.cardLastFour || "",
    note: account.note || "",
    icon: account.icon || "",
    color: account.color || "",
    createdAt: account.createdAt || null,
  };
}

async function readAccountDocSafe(transaction, docId) {
  try {
    const result = await transaction.collection("accounts").doc(docId).get();
    return (result && result.data) || null;
  } catch (_error) {
    return null;
  }
}

async function getAccountForLedger(transaction, ledger, openid, accountId, options = {}) {
  if (!accountId || !ledger) return null;
  const requestedScope = options.accountScope === "ledger" || options.accountScope === "personal"
    ? options.accountScope
    : "";
  const isSameAsPrevious = Boolean(options.previousId && options.previousId === accountId);

  if (requestedScope === "ledger") {
    const ledgerAcc = await readAccountDocSafe(transaction, ledgerAccountDocId(ledger._id, accountId));
    if (ledgerAcc && normalizeAccountScope(ledgerAcc.scope) === "ledger" && ledgerAcc.ledgerId === ledger._id) {
      return ledgerAcc;
    }
    return null;
  }

  if (requestedScope === "personal") {
    const ownAcc = await readAccountDocSafe(transaction, accountDocId(openid, accountId));
    if (ownAcc && normalizeAccountScope(ownAcc.scope) === "personal" &&
        (isSameAsPrevious || isAccountAllowedInLedger(ownAcc, ledger._id))) {
      return ownAcc;
    }
    if (isSameAsPrevious) {
      const legacyOwner = options.previousOwnerOpenid || (ledger.type === "shared" ? ledger.ownerOpenid : "");
      if (legacyOwner && legacyOwner !== openid) {
        return readAccountDocSafe(transaction, accountDocId(legacyOwner, accountId));
      }
    }
    return null;
  }

  // 未显式指定 scope 时（向后兼容）：先查本账本专属账户，再查当前用户个人账户
  const ledgerAcc = await readAccountDocSafe(transaction, ledgerAccountDocId(ledger._id, accountId));
  if (ledgerAcc && normalizeAccountScope(ledgerAcc.scope) === "ledger" && ledgerAcc.ledgerId === ledger._id) {
    return ledgerAcc;
  }
  const ownAcc = await readAccountDocSafe(transaction, accountDocId(openid, accountId));
  if (ownAcc && normalizeAccountScope(ownAcc.scope) === "personal" &&
      (isSameAsPrevious || isAccountAllowedInLedger(ownAcc, ledger._id))) {
    return ownAcc;
  }
  if (isSameAsPrevious) {
    const legacyOwner = options.previousOwnerOpenid || (ledger.type === "shared" ? ledger.ownerOpenid : "");
    if (legacyOwner && legacyOwner !== openid) {
      return readAccountDocSafe(transaction, accountDocId(legacyOwner, accountId));
    }
  }
  return null;
}

function accountCanBeUsed(account, previousId = "") {
  return Boolean(account && (account.id === previousId || (!account.hidden && !account.archived && !account.deleted && isTradable(account.type))));
}

module.exports = {
  TYPE_ALIASES,
  VALUATION_ONLY_TYPES,
  normalizeAccountType,
  normalizeAccountScope,
  normalizeAllowedLedgerIds,
  isAccountAllowedInLedger,
  accountMatchesRecordSide,
  accountDocId,
  ledgerAccountDocId,
  isValuationOnly,
  isTradable,
  isLiability,
  toCents,
  fromCents,
  roundToCents,
  signedBalance,
  accountBalanceEffect,
  toClientAccount,
  getAccountForLedger,
  accountCanBeUsed,
};
