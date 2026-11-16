/**
 * 悦记 - 分类与图标配置中心 (icons.js)
 * 对齐 BeeCount 4.0 与 Lucide SVG 矢量图标规范
 */

// UI 操作与全局通用矢量图标定义
const UI_ICONS = {
  search: "/icons/ui/Search.svg",
  more: "/icons/ui/Ellipsis.svg",
  ellipsis: "/icons/ui/Ellipsis.svg",
  sparkles: "/icons/ui/Sparkles.svg",
  calendar: "/icons/ui/Calendar.svg",
  calendarDays: "/icons/ui/CalendarDays.svg",
  share: "/icons/ui/Share2.svg",
  trash: "/icons/ui/Trash2.svg",
  delete: "/icons/ui/Trash2.svg",
  check: "/icons/ui/Check.svg",
  circleCheck: "/icons/ui/CircleCheck.svg",
  arrowRight: "/icons/ui/ArrowRight.svg",
  arrowLeft: "/icons/ui/ArrowLeftRight.svg",
  arrowDown: "/icons/ui/ArrowDown.svg",
  chevronRight: "/icons/ui/ChevronRight.svg",
  chevronLeft: "/icons/ui/ChevronLeft.svg",
  chevronDown: "/icons/ui/ChevronDown.svg",
  chevronUp: "/icons/ui/ChevronUp.svg",
  eye: "/icons/ui/Eye.svg",
  eyeOff: "/icons/ui/EyeOff.svg",
  plus: "/icons/ui/Plus.svg",
  close: "/icons/ui/X.svg",
  settings: "/icons/ui/Settings2.svg",
  edit: "/icons/ui/PencilLine.svg",
  wallet: "/icons/ui/Wallet.svg",
  receipt: "/icons/ui/ReceiptText.svg",
  chartPie: "/icons/ui/ChartPie.svg",
  chartColumn: "/icons/ui/ChartColumn.svg",
  trendingUp: "/icons/ui/TrendingUp.svg",
  trendingDown: "/icons/ui/TrendingDown.svg",
  user: "/icons/ui/Users.svg",
  clock: "/icons/ui/Clock.svg",
  filter: "/icons/ui/ListFilter.svg",
  tag: "/icons/ui/Tag.svg",
  copy: "/icons/ui/Copy.svg",
  camera: "/icons/ui/Camera.svg",
  image: "/icons/ui/Images.svg",
  mic: "/icons/ui/Mic.svg",
  info: "/icons/ui/Info.svg",
  alert: "/icons/ui/TriangleAlert.svg",
  refresh: "/icons/ui/RefreshCw.svg",
  download: "/icons/ui/Download.svg",
  upload: "/icons/ui/Upload.svg",
};

// 预设支出分类 (对齐 BeeCount 4.0 矢量图标与色彩)
const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "餐饮", icon: "category-food", iconPath: "/icons/category/category-food.svg", emoji: "🍚", color: "#FF7D00" },
  { name: "购物", icon: "category-shopping", iconPath: "/icons/category/category-shopping.svg", emoji: "🛍️", color: "#EF4444" },
  { name: "日用", icon: "category-daily", iconPath: "/icons/category/category-daily.svg", emoji: "🧻", color: "#FA8C16" },
  { name: "交通", icon: "category-transport", iconPath: "/icons/category/category-transport.svg", emoji: "🚌", color: "#3B82F6" },
  { name: "蔬菜", icon: "category-vegetable", iconPath: "/icons/category/category-vegetable.svg", emoji: "🥬", color: "#22C55E" },
  { name: "水果", icon: "category-fruit", iconPath: "/icons/category/category-fruit.svg", emoji: "🍎", color: "#F97316" },
  { name: "零食", icon: "category-snack", iconPath: "/icons/category/category-snack.svg", emoji: "🍿", color: "#F59E0B" },
  { name: "运动", icon: "category-sport", iconPath: "/icons/category/category-sport.svg", emoji: "🏃", color: "#14B8A6" },
  { name: "娱乐", icon: "category-entertainment", iconPath: "/icons/category/category-entertainment.svg", emoji: "🎮", color: "#8B5CF6" },
  { name: "通讯", icon: "category-phone", iconPath: "/icons/category/category-phone.svg", emoji: "📱", color: "#6366F1" },
  { name: "服饰", icon: "category-clothes", iconPath: "/icons/category/category-clothes.svg", emoji: "👕", color: "#EC4899" },
  { name: "美容", icon: "category-beauty", iconPath: "/icons/category/category-beauty.svg", emoji: "💄", color: "#F43F5E" },
  { name: "住房", icon: "category-house", iconPath: "/icons/category/category-house.svg", emoji: "🏠", color: "#EA580C" },
  { name: "居家", icon: "category-home", iconPath: "/icons/category/category-home.svg", emoji: "🛋️", color: "#64748B" },
  { name: "孩子", icon: "category-baby", iconPath: "/icons/category/category-baby.svg", emoji: "👶", color: "#06B6D4" },
  { name: "长辈", icon: "category-elder", iconPath: "/icons/category/category-elder.svg", emoji: "👵", color: "#A855F7" },
  { name: "社交", icon: "category-social", iconPath: "/icons/category/category-social.svg", emoji: "👥", color: "#3B82F6" },
  { name: "旅行", icon: "category-flight", iconPath: "/icons/category/category-flight.svg", emoji: "✈️", color: "#0EA5E9" },
  { name: "烟酒", icon: "category-alcohol", iconPath: "/icons/category/category-alcohol.svg", emoji: "🍷", color: "#BE123C" },
  { name: "数码", icon: "category-digital", iconPath: "/icons/category/category-digital.svg", emoji: "💻", color: "#4F46E5" },
  { name: "汽车", icon: "category-car", iconPath: "/icons/category/category-car.svg", emoji: "🚗", color: "#2563EB" },
  { name: "医疗", icon: "category-medical", iconPath: "/icons/category/category-medical.svg", emoji: "💊", color: "#EF4444" },
  { name: "书籍", icon: "category-book", iconPath: "/icons/category/category-book.svg", emoji: "📖", color: "#16A34A" },
  { name: "学习", icon: "category-study", iconPath: "/icons/category/category-study.svg", emoji: "✏️", color: "#0D9488" },
  { name: "宠物", icon: "category-pet", iconPath: "/icons/category/category-pet.svg", emoji: "🐱", color: "#D97706" },
  { name: "礼金", icon: "category-giftmoney", iconPath: "/icons/category/category-giftmoney.svg", emoji: "🧧", color: "#DC2626" },
  { name: "礼物", icon: "category-gift", iconPath: "/icons/category/category-gift.svg", emoji: "🎁", color: "#F97316" },
  { name: "办公", icon: "category-office", iconPath: "/icons/category/category-office.svg", emoji: "💼", color: "#475569" },
  { name: "维修", icon: "category-repair", iconPath: "/icons/category/category-repair.svg", emoji: "🔧", color: "#64748B" },
  { name: "捐赠", icon: "category-donation", iconPath: "/icons/category/category-donation.svg", emoji: "🎗️", color: "#F43F5E" },
  { name: "彩票", icon: "category-lottery", iconPath: "/icons/category/category-lottery.svg", emoji: "🎫", color: "#EA580C" },
  { name: "亲友", icon: "category-family", iconPath: "/icons/category/category-family.svg", emoji: "👨‍👩‍👧", color: "#DB2777" },
  { name: "快递", icon: "category-delivery", iconPath: "/icons/category/category-delivery.svg", emoji: "📦", color: "#B45309" },
  { name: "还款", icon: "category-repayment", iconPath: "/icons/category/category-repayment.svg", emoji: "💳", color: "#2563EB" },
  { name: "高铁动车", icon: "category-train", iconPath: "/icons/category/category-train.svg", emoji: "🚄", color: "#1D4ED8" },
  { name: "其他", icon: "category-other", iconPath: "/icons/category/category-other.svg", emoji: "🔖", color: "#6B7280" },
];

// 预设收入分类
const DEFAULT_INCOME_CATEGORIES = [
  { name: "工资", icon: "category-salary", iconPath: "/icons/category/category-salary.svg", emoji: "💰", color: "#22C55E" },
  { name: "兼职", icon: "category-parttime", iconPath: "/icons/category/category-parttime.svg", emoji: "🕒", color: "#14B8A6" },
  { name: "理财", icon: "category-investment", iconPath: "/icons/category/category-investment.svg", emoji: "📈", color: "#3B82F6" },
  { name: "礼金", icon: "category-giftmoney", iconPath: "/icons/category/category-giftmoney.svg", emoji: "🧧", color: "#DC2626" },
  { name: "其它", icon: "category-income-other", iconPath: "/icons/category/category-income-other.svg", emoji: "🪙", color: "#F59E0B" },
];

// 图标映射索引
const ICON_MAP = {};
[...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].forEach((item) => {
  ICON_MAP[item.icon] = item;
  ICON_MAP[item.name] = item;
  // 别名支持
  const shortKey = item.icon.replace(/^category-/, '');
  ICON_MAP[shortKey] = item;
});

// 默认账户类型及图标配置
const DEFAULT_ACCOUNTS = [
  { id: "wechat", name: "微信钱包", icon: "/icons/account/wechat.svg", color: "#07C160" },
  { id: "alipay", name: "支付宝", icon: "/icons/account/alipay.svg", color: "#1677FF" },
  { id: "cash", name: "现金", icon: "/icons/account/cash.svg", color: "#FACB16" },
  { id: "bank_card", name: "储蓄卡", icon: "/icons/account/bank_card.svg", color: "#FA8C16" },
  { id: "credit_card", name: "信用卡", icon: "/icons/account/credit_card.svg", color: "#EF4444" },
  { id: "investment", name: "理财账户", icon: "/icons/account/investment.svg", color: "#722ED1" },
  { id: "other", name: "其他账户", icon: "/icons/account/other_account.svg", color: "#6B7280" },
];

/**
 * 根据图标标识或分类名获取分类元信息
 * @param {string} iconOrName 
 * @returns {{ name: string, icon: string, iconPath: string, emoji: string, color: string }}
 */
function getCategoryMeta(iconOrName) {
  if (!iconOrName) {
    return {
      name: "其他",
      icon: "category-other",
      iconPath: "/icons/category/category-other.svg",
      emoji: "🔖",
      color: "#6B7280",
    };
  }

  if (ICON_MAP[iconOrName]) {
    return ICON_MAP[iconOrName];
  }

  // 尝试自动推断与兜底
  return {
    name: iconOrName,
    icon: iconOrName,
    iconPath: `/icons/category/${iconOrName}.svg`,
    emoji: "🔖",
    color: "#6B7280",
  };
}

/**
 * 获取分类 SVG 矢量图标路径
 * @param {string} iconOrName 
 * @returns {string}
 */
function getCategoryIconPath(iconOrName) {
  return getCategoryMeta(iconOrName).iconPath;
}

/**
 * 获取分类 Emoji 图标 (向前兼容)
 * @param {string} iconOrName 
 * @returns {string}
 */
function getCategoryEmoji(iconOrName) {
  return getCategoryMeta(iconOrName).emoji;
}

/**
 * 获取分类主题色
 * @param {string} iconOrName 
 * @returns {string}
 */
function getCategoryColor(iconOrName) {
  return getCategoryMeta(iconOrName).color;
}

/**
 * 获取 UI 动作/组件矢量图标路径
 * @param {string} name 
 * @returns {string}
 */
function getUiIcon(name) {
  return UI_ICONS[name] || `/icons/ui/${name}.svg`;
}

module.exports = {
  UI_ICONS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_ACCOUNTS,
  getCategoryMeta,
  getCategoryIconPath,
  getCategoryEmoji,
  getCategoryColor,
  getUiIcon,
};
