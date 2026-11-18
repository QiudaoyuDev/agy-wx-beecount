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

function isValuationOnly(type) {
  return VALUATION_ONLY_TYPES.has(type);
}

function isTradable(type) {
  return !isValuationOnly(type);
}

function isLiability(type) {
  return LIABILITY_TYPES.has(type);
}

function signedBalance(type, amount) {
  const value = Number(amount);
  return isLiability(type) ? -Math.abs(value) : value;
}

function accountBalanceEffect(account, record) {
  if (isValuationOnly(account.type)) return 0;
  const amount = Math.round(Number(record.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (record.type === "income" && record.accountId === account.id) return amount;
  if (record.type === "expense" && record.accountId === account.id) return -amount;
  if (record.type === "transfer" && record.accountId === account.id) return -amount;
  if (record.type === "transfer" && record.toAccountId === account.id) return amount;
  return 0;
}

function toClientAccount(account, balance) {
  const liability = isLiability(account.type);
  const creditOverpayment = account.type === "credit_card" && balance > 0;
  const shown = liability ? Math.abs(balance) : balance;
  return {
    id: account.id,
    syncId: account.syncId || account.id,
    name: account.name,
    type: account.type,
    typeKey: account.typeKey || UI_TYPE_KEYS[account.type] || account.type,
    typeName: account.typeName || account.name,
    group: account.group || (liability ? "liability" : "bank"),
    currency: account.currency || "CNY",
    balance: shown,
    balanceSigned: balance,
    initialBalance: liability ? Math.abs(Number(account.initialBalance || 0)) : Number(account.initialBalance || 0),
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

async function getAccountForLedger(transaction, ledger, openid, accountId) {
  if (!accountId) return null;
  const ownerOpenid = ledger && ledger.type === "shared" && ledger.ownerOpenid
    ? ledger.ownerOpenid
    : openid;
  try {
    const result = await transaction.collection("accounts").doc(accountDocId(ownerOpenid, accountId)).get();
    return result.data || null;
  } catch (_error) {
    return null;
  }
}

function accountCanBeUsed(account, previousId = "") {
  return Boolean(account && (account.id === previousId || (!account.hidden && !account.archived && !account.deleted && isTradable(account.type))));
}

module.exports = {
  TYPE_ALIASES,
  VALUATION_ONLY_TYPES,
  normalizeAccountType,
  accountDocId,
  isValuationOnly,
  isTradable,
  isLiability,
  signedBalance,
  accountBalanceEffect,
  toClientAccount,
  getAccountForLedger,
  accountCanBeUsed,
};
