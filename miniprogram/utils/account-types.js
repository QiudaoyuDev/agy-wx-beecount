// 预设账户类型定义 (对标 BeeCount：日常账户走流水，估值账户只记市值/欠款不走流水)
const ACCOUNT_TYPES = [
  // 日常账户 (daily - 走流水)
  { key: "cash", label: "现金", category: "daily", group: "cash", icon: "/icons/account/cash.svg", color: "#52C41A", isLiability: false, desc: "走流水 · 现金零钱" },
  { key: "wechat", label: "微信支付", category: "daily", group: "cash", icon: "/icons/account/wechat.svg", color: "#07C160", isLiability: false, desc: "走流水 · 微信零钱/零钱通" },
  { key: "alipay", label: "支付宝", category: "daily", group: "cash", icon: "/icons/account/alipay.svg", color: "#1677FF", isLiability: false, desc: "走流水 · 支付宝余额/余额宝" },
  { key: "debit", label: "储蓄卡", category: "daily", group: "bank", icon: "/icons/account/bank_card.svg", color: "#722ED1", isLiability: false, desc: "走流水 · 银行借记卡/储蓄账户" },
  { key: "credit", label: "信用卡", category: "daily", group: "liability", icon: "/icons/account/credit_card.svg", color: "#EF4444", isLiability: true, desc: "走流水 · 信用卡透支/还款" },
  { key: "other", label: "其他账户", category: "daily", group: "cash", icon: "/icons/account/other_account.svg", color: "#8C8C8C", isLiability: false, desc: "走流水 · 购物卡/预付卡等" },

  // 估值账户 (valuation - 不走流水)
  { key: "real_estate", label: "房产", category: "valuation", group: "investment", icon: "/icons/account/real_estate.svg", color: "#795548", isLiability: false, desc: "不走流水 · 房产不动产估值" },
  { key: "vehicle", label: "车辆", category: "valuation", group: "investment", icon: "/icons/account/vehicle.svg", color: "#009688", isLiability: false, desc: "不走流水 · 机动车当前估值" },
  { key: "investment", label: "理财/基金股票", category: "valuation", group: "investment", icon: "/icons/account/investment.svg", color: "#3B82F6", isLiability: false, desc: "不走流水 · 证券理财及股票基金" },
  { key: "insurance", label: "保险", category: "valuation", group: "investment", icon: "/icons/account/insurance.svg", color: "#10B981", isLiability: false, desc: "不走流水 · 储蓄/年金险现金价值" },
  { key: "social_fund", label: "社保公积金", category: "valuation", group: "investment", icon: "/icons/account/social_fund.svg", color: "#6366F1", isLiability: false, desc: "不走流水 · 住房公积金与社保养老金" },
  { key: "loan", label: "借入借出欠款", category: "valuation", group: "liability", icon: "/icons/account/loan.svg", color: "#F59E0B", isLiability: true, desc: "不走流水 · 个人借贷及各类借款欠款" },
];

const ACCOUNT_TYPE_ORDER = [
  "cash", "debit", "alipay", "wechat", "other",
  "real_estate", "vehicle", "investment", "insurance", "social_fund",
  "credit", "loan",
];

function accountTypeKey(account) {
  const type = account.typeKey || account.type || "other";
  if (type === "bank_card") return "debit";
  if (type === "credit_card") return "credit";
  return type;
}


module.exports = { ACCOUNT_TYPES, ACCOUNT_TYPE_ORDER, accountTypeKey };
