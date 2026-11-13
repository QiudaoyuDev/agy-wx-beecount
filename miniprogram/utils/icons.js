/**
 * 蜜蜂记账 - 分类与图标配置中心 (icons.js)
 * 对齐 BeeCount 与 ourNest 后端预设分类及图标定义
 */

// 预设支出分类
const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "餐饮", icon: "category-food", emoji: "🍚", color: "#FF7D00" },
  { name: "购物", icon: "category-shopping", emoji: "🛍️", color: "#F5222D" },
  { name: "日用", icon: "category-daily", emoji: "🧻", color: "#FA8C16" },
  { name: "交通", icon: "category-transport", emoji: "🚌", color: "#1890FF" },
  { name: "蔬菜", icon: "category-vegetable", emoji: "🥬", color: "#52C41A" },
  { name: "水果", icon: "category-fruit", emoji: "🍎", color: "#F5222D" },
  { name: "零食", icon: "category-snack", emoji: "🍿", color: "#FAAD14" },
  { name: "运动", icon: "category-sport", emoji: "🏃", color: "#13C2C2" },
  { name: "娱乐", icon: "category-entertainment", emoji: "🎮", color: "#722ED1" },
  { name: "通讯", icon: "category-phone", emoji: "📱", color: "#2F54EB" },
  { name: "服饰", icon: "category-clothes", emoji: "👕", color: "#EB2F96" },
  { name: "美容", icon: "category-beauty", emoji: "💄", color: "#F759AB" },
  { name: "住房", icon: "category-house", emoji: "🏠", color: "#FA8C16" },
  { name: "居家", icon: "category-home", emoji: "🛋️", color: "#597EF7" },
  { name: "孩子", icon: "category-baby", emoji: "👶", color: "#36CFC9" },
  { name: "长辈", icon: "category-elder", emoji: "👵", color: "#9254DE" },
  { name: "社交", icon: "category-social", emoji: "👥", color: "#1890FF" },
  { name: "旅行", icon: "category-flight", emoji: "✈️", color: "#40A9FF" },
  { name: "烟酒", icon: "category-alcohol", emoji: "🍷", color: "#A8071A" },
  { name: "数码", icon: "category-digital", emoji: "💻", color: "#1D39C4" },
  { name: "汽车", icon: "category-car", emoji: "🚗", color: "#096DD9" },
  { name: "医疗", icon: "category-medical", emoji: "💊", color: "#FF4D4F" },
  { name: "书籍", icon: "category-book", emoji: "📖", color: "#52C41A" },
  { name: "学习", icon: "category-study", emoji: "✏️", color: "#13C2C2" },
  { name: "宠物", icon: "category-pet", emoji: "🐱", color: "#FA8C16" },
  { name: "礼金", icon: "category-giftmoney", emoji: "🧧", color: "#F5222D" },
  { name: "礼物", icon: "category-gift", emoji: "🎁", color: "#FA541C" },
  { name: "办公", icon: "category-office", emoji: "💼", color: "#595959" },
  { name: "维修", icon: "category-repair", emoji: "🔧", color: "#8C8C8C" },
  { name: "捐赠", icon: "category-donation", emoji: "🎗️", color: "#FF4D4F" },
  { name: "彩票", icon: "category-lottery", emoji: "🎫", color: "#FF7A45" },
  { name: "亲友", icon: "category-family", emoji: "👨‍👩‍👧", color: "#FF85C0" },
  { name: "快递", icon: "category-delivery", emoji: "📦", color: "#D48806" },
  { name: "还款", icon: "category-repayment", emoji: "💳", color: "#1890FF" },
  { name: "高铁动车", icon: "category-train", emoji: "🚄", color: "#0050B3" },
  { name: "其他", icon: "category-other", emoji: "🔖", color: "#8C8C8C" },
];

// 预设收入分类
const DEFAULT_INCOME_CATEGORIES = [
  { name: "工资", icon: "category-salary", emoji: "💰", color: "#52C41A" },
  { name: "兼职", icon: "category-parttime", emoji: "🕒", color: "#13C2C2" },
  { name: "理财", icon: "category-investment", emoji: "📈", color: "#1890FF" },
  { name: "礼金", icon: "category-giftmoney", emoji: "🧧", color: "#F5222D" },
  { name: "其它", icon: "category-income-other", emoji: "🪙", color: "#FAAD14" },
];

// 图标映射索引
const ICON_MAP = {};
[...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].forEach((item) => {
  ICON_MAP[item.icon] = item;
  ICON_MAP[item.name] = item;
});

// 默认账户类型及图标配置
const DEFAULT_ACCOUNTS = [
  { id: "wechat", name: "微信钱包", icon: "/icons/account/wechat.svg", color: "#07C160" },
  { id: "alipay", name: "支付宝", icon: "/icons/account/alipay.svg", color: "#1677FF" },
  { id: "cash", name: "现金", icon: "/icons/account/cash.svg", color: "#F8C91C" },
  { id: "bank_card", name: "储蓄卡", icon: "/icons/account/bank_card.svg", color: "#FA8C16" },
  { id: "credit_card", name: "信用卡", icon: "/icons/account/credit_card.svg", color: "#F5222D" },
  { id: "investment", name: "理财账户", icon: "/icons/account/investment.svg", color: "#722ED1" },
  { id: "other", name: "其他账户", icon: "/icons/account/other_account.svg", color: "#8C8C8C" },
];

/**
 * 根据图标标识或分类名获取分类元信息
 * @param {string} iconOrName 
 * @returns {{ name: string, icon: string, emoji: string, color: string }}
 */
function getCategoryMeta(iconOrName) {
  if (ICON_MAP[iconOrName]) {
    return ICON_MAP[iconOrName];
  }
  return {
    name: iconOrName || "其他",
    icon: "category-other",
    emoji: "🔖",
    color: "#8C8C8C",
  };
}

/**
 * 获取分类 Emoji 图标
 */
function getCategoryEmoji(iconOrName) {
  return getCategoryMeta(iconOrName).emoji;
}

/**
 * 获取分类主题色
 */
function getCategoryColor(iconOrName) {
  return getCategoryMeta(iconOrName).color;
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_ACCOUNTS,
  getCategoryMeta,
  getCategoryEmoji,
  getCategoryColor,
};
