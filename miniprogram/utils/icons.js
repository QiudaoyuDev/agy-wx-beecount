/**
 * 蜜记 - 分类与图标配置中心 (icons.js)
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

// 8 大清透「蜜记果园色系」（方案 A · 蜜糖双色 Warm Duotone）
const CATEGORY_COLOR_FAMILIES = Object.freeze({
  amber: {
    id: "amber",
    name: "食饮暖珀",
    ink: "#B04804",
    color: "#DC6A0E",
    softBg: "#FFF3E6",
    softBorder: "rgba(220, 106, 14, 0.14)",
    darkBg: "#332417",
    darkInk: "#FF9E44",
    pebbleBg: "#FFF3E6",
  },
  coral: {
    id: "coral",
    name: "消费珊瑚",
    ink: "#C4334A",
    color: "#EC5B70",
    softBg: "#FFF0F2",
    softBorder: "rgba(236, 91, 112, 0.14)",
    darkBg: "#351C22",
    darkInk: "#FF7A8E",
    pebbleBg: "#FFF0F2",
  },
  azure: {
    id: "azure",
    name: "出行晴蓝",
    ink: "#2563EB",
    color: "#3B82F6",
    softBg: "#EEF5FF",
    softBorder: "rgba(59, 130, 246, 0.14)",
    darkBg: "#1A2840",
    darkInk: "#60A5FA",
    pebbleBg: "#EEF5FF",
  },
  emerald: {
    id: "emerald",
    name: "生鲜抹茶",
    ink: "#108052",
    color: "#16A36A",
    softBg: "#EAF9F1",
    softBorder: "rgba(22, 163, 106, 0.14)",
    darkBg: "#142E24",
    darkInk: "#34D399",
    pebbleBg: "#EAF9F1",
  },
  indigo: {
    id: "indigo",
    name: "文娱芋紫",
    ink: "#5E3EE0",
    color: "#7C5CFC",
    softBg: "#F2EEFF",
    softBorder: "rgba(124, 92, 252, 0.14)",
    darkBg: "#251F3E",
    darkInk: "#A78BFA",
    pebbleBg: "#F2EEFF",
  },
  gold: {
    id: "gold",
    name: "进账琥珀",
    ink: "#945D00",
    color: "#C77D00",
    softBg: "#FEF8E7",
    softBorder: "rgba(199, 125, 0, 0.16)",
    darkBg: "#322814",
    darkInk: "#FBBF24",
    pebbleBg: "#FEF8E7",
  },
  rose: {
    id: "rose",
    name: "关怀玫瑰",
    ink: "#BE2F4E",
    color: "#E14968",
    softBg: "#FDEFF2",
    softBorder: "rgba(225, 73, 104, 0.14)",
    darkBg: "#341B23",
    darkInk: "#FB7185",
    pebbleBg: "#FDEFF2",
  },
  stone: {
    id: "stone",
    name: "居家暖灰",
    ink: "#475264",
    color: "#647082",
    softBg: "#F2F4F7",
    softBorder: "rgba(100, 112, 130, 0.14)",
    darkBg: "#252932",
    darkInk: "#94A3B8",
    pebbleBg: "#F2F4F7",
  },
});

const FAMILY_LIST = Object.values(CATEGORY_COLOR_FAMILIES);

function getCategoryFamily(familyOrColor) {
  if (familyOrColor && CATEGORY_COLOR_FAMILIES[familyOrColor]) {
    return CATEGORY_COLOR_FAMILIES[familyOrColor];
  }
  return CATEGORY_COLOR_FAMILIES.stone;
}

function withFamily(item) {
  const fam = getCategoryFamily(item.family);
  return {
    ...item,
    ink: fam.ink,
    color: fam.color,
    softBg: fam.softBg,
    softBorder: fam.softBorder,
    darkBg: fam.darkBg,
    darkInk: fam.darkInk,
    pebbleBg: fam.pebbleBg,
  };
}

// 预设支出分类（收束至 8 大「蜜记果园色系」）
const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "餐饮", icon: "category-food", iconPath: "/icons/category/category-food.svg", emoji: "🍚", family: "amber" },
  { name: "购物", icon: "category-shopping", iconPath: "/icons/category/category-shopping.svg", emoji: "🛍️", family: "coral" },
  { name: "日用", icon: "category-daily", iconPath: "/icons/category/category-daily.svg", emoji: "🧻", family: "stone" },
  { name: "交通", icon: "category-transport", iconPath: "/icons/category/category-transport.svg", emoji: "🚌", family: "azure" },
  { name: "蔬菜", icon: "category-vegetable", iconPath: "/icons/category/category-vegetable.svg", emoji: "🥬", family: "emerald" },
  { name: "水果", icon: "category-fruit", iconPath: "/icons/category/category-fruit.svg", emoji: "🍎", family: "emerald" },
  { name: "零食", icon: "category-snack", iconPath: "/icons/category/category-snack.svg", emoji: "🍿", family: "amber" },
  { name: "运动", icon: "category-sport", iconPath: "/icons/category/category-sport.svg", emoji: "🏃", family: "emerald" },
  { name: "娱乐", icon: "category-entertainment", iconPath: "/icons/category/category-entertainment.svg", emoji: "🎮", family: "indigo" },
  { name: "通讯", icon: "category-phone", iconPath: "/icons/category/category-phone.svg", emoji: "📱", family: "azure" },
  { name: "服饰", icon: "category-clothes", iconPath: "/icons/category/category-clothes.svg", emoji: "👕", family: "coral" },
  { name: "美容", icon: "category-beauty", iconPath: "/icons/category/category-beauty.svg", emoji: "💄", family: "coral" },
  { name: "住房", icon: "category-house", iconPath: "/icons/category/category-house.svg", emoji: "🏠", family: "stone" },
  { name: "居家", icon: "category-home", iconPath: "/icons/category/category-home.svg", emoji: "🛋️", family: "stone" },
  { name: "孩子", icon: "category-baby", iconPath: "/icons/category/category-baby.svg", emoji: "👶", family: "indigo" },
  { name: "长辈", icon: "category-elder", iconPath: "/icons/category/category-elder.svg", emoji: "👵", family: "rose" },
  { name: "社交", icon: "category-social", iconPath: "/icons/category/category-social.svg", emoji: "👥", family: "azure" },
  { name: "旅行", icon: "category-flight", iconPath: "/icons/category/category-flight.svg", emoji: "✈️", family: "azure" },
  { name: "烟酒", icon: "category-alcohol", iconPath: "/icons/category/category-alcohol.svg", emoji: "🍷", family: "coral" },
  { name: "数码", icon: "category-digital", iconPath: "/icons/category/category-digital.svg", emoji: "💻", family: "indigo" },
  { name: "汽车", icon: "category-car", iconPath: "/icons/category/category-car.svg", emoji: "🚗", family: "azure" },
  { name: "医疗", icon: "category-medical", iconPath: "/icons/category/category-medical.svg", emoji: "💊", family: "rose" },
  { name: "书籍", icon: "category-book", iconPath: "/icons/category/category-book.svg", emoji: "📖", family: "emerald" },
  { name: "学习", icon: "category-study", iconPath: "/icons/category/category-study.svg", emoji: "✏️", family: "emerald" },
  { name: "宠物", icon: "category-pet", iconPath: "/icons/category/category-pet.svg", emoji: "🐱", family: "amber" },
  { name: "礼金", icon: "category-giftmoney", iconPath: "/icons/category/category-giftmoney.svg", emoji: "🧧", family: "rose" },
  { name: "礼物", icon: "category-gift", iconPath: "/icons/category/category-gift.svg", emoji: "🎁", family: "rose" },
  { name: "办公", icon: "category-office", iconPath: "/icons/category/category-office.svg", emoji: "💼", family: "stone" },
  { name: "维修", icon: "category-repair", iconPath: "/icons/category/category-repair.svg", emoji: "🔧", family: "stone" },
  { name: "捐赠", icon: "category-donation", iconPath: "/icons/category/category-donation.svg", emoji: "🎗️", family: "rose" },
  { name: "彩票", icon: "category-lottery", iconPath: "/icons/category/category-lottery.svg", emoji: "🎫", family: "amber" },
  { name: "亲友", icon: "category-family", iconPath: "/icons/category/category-family.svg", emoji: "👨‍👩‍👧", family: "rose" },
  { name: "快递", icon: "category-delivery", iconPath: "/icons/category/category-delivery.svg", emoji: "📦", family: "amber" },
  { name: "还款", icon: "category-repayment", iconPath: "/icons/category/category-repayment.svg", emoji: "💳", family: "azure" },
  { name: "高铁动车", icon: "category-train", iconPath: "/icons/category/category-train.svg", emoji: "🚄", family: "azure" },
  { name: "其他", icon: "category-other", iconPath: "/icons/category/category-other.svg", emoji: "🔖", family: "stone" },
].map(withFamily);

// 预设收入分类
const DEFAULT_INCOME_CATEGORIES = [
  { name: "工资", icon: "category-salary", iconPath: "/icons/category/category-salary.svg", emoji: "💰", family: "gold" },
  { name: "兼职", icon: "category-parttime", iconPath: "/icons/category/category-parttime.svg", emoji: "🕒", family: "gold" },
  { name: "理财", icon: "category-investment", iconPath: "/icons/category/category-investment.svg", emoji: "📈", family: "gold" },
  { name: "礼金", icon: "category-giftmoney", iconPath: "/icons/category/category-giftmoney.svg", emoji: "🧧", family: "rose" },
  { name: "其它", icon: "category-income-other", iconPath: "/icons/category/category-income-other.svg", emoji: "🪙", family: "amber" },
].map(withFamily);

// 图标映射索引
const ICON_MAP = {};
[...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].forEach((item) => {
  ICON_MAP[item.icon] = item;
  ICON_MAP[item.name] = item;
  const shortKey = item.icon.replace(/^category-/, '');
  ICON_MAP[shortKey] = item;
});

// BeeCount line icon names and legacy identifiers resolve to local assets.
const BEE_LINE_ICONS = ["Accessibility", "AirVent", "Armchair", "ArrowDown", "ArrowDownLeft", "ArrowLeftRight", "ArrowUpRight", "Award", "Baby", "BadgeAlert", "BadgeCheck", "BadgeDollarSign", "BadgePercent", "Bandage", "Banknote", "Bath", "BedDouble", "Bike", "Biohazard", "BookOpen", "BookOpenText", "Bookmark", "Brain", "BrickWall", "BriefcaseBusiness", "Brush", "BrushCleaning", "Bug", "Building2", "Bus", "BusFront", "Cable", "CakeSlice", "Calculator", "Camera", "Car", "CarFront", "CarTaxiFront", "ChartColumn", "ChartNoAxesCombined", "Circle", "CircleDollarSign", "CircleDot", "CircleHelp", "Clapperboard", "ClipboardPlus", "Clock", "Code", "CodeXml", "Coffee", "Coins", "Compass", "CreditCard", "Croissant", "Cylinder", "Diamond", "Dices", "Drama", "Droplet", "Dumbbell", "Ellipsis", "Euro", "Factory", "FerrisWheel", "FileText", "Fish", "FlaskConical", "Flower", "Flower2", "Footprints", "Fuel", "Gamepad2", "Gavel", "Gift", "Globe", "Goal", "GraduationCap", "Hammer", "Hand", "HandHeart", "Handshake", "HardHat", "Headphones", "Headset", "Heart", "HeartPulse", "History", "Hospital", "House", "IceCreamBowl", "JapaneseYen", "Keyboard", "Landmark", "Languages", "Laptop", "Leaf", "LibraryBig", "Lightbulb", "LogIn", "Mail", "Map", "MapPin", "Martini", "Medal", "Microscope", "Monitor", "MonitorSmartphone", "Mouse", "Music", "Package", "Palette", "PartyPopper", "PawPrint", "Pencil", "PencilLine", "PencilRuler", "PersonStanding", "Phone", "PhoneCall", "Piano", "PiggyBank", "Pill", "Pizza", "Plane", "PlugZap", "Printer", "Rabbit", "ReceiptText", "RefreshCw", "Refrigerator", "RotateCw", "Route", "Router", "Sandwich", "Scale", "Scissors", "Shapes", "ShieldCheck", "ShieldPlus", "Ship", "Shirt", "ShoppingBag", "ShoppingBasket", "ShoppingCart", "Signal", "Smartphone", "Smile", "Soup", "Sparkles", "Sprout", "SquareParking", "Star", "Store", "Sun", "Syringe", "Table", "Tablet", "Tag", "Ticket", "Tractor", "TrafficCone", "TrainFront", "TreeDeciduous", "Trees", "TrendingDown", "TrendingUp", "Trophy", "Truck", "Umbrella", "Undo2", "Users", "UsersRound", "Utensils", "Video", "Wallet", "WashingMachine", "Watch", "Waves", "Wifi", "Wind", "Wine", "Wrench", "Zap"];
const BEE_ICON_ALIASES = {"access_time": "Clock", "accessible": "Accessibility", "account_balance": "Landmark", "account_balance_wallet": "Wallet", "add_shopping_cart": "ShoppingCart", "agriculture": "Tractor", "air": "Wind", "airport_shuttle": "BusFront", "alt_route": "Route", "analytics": "ChartColumn", "apartment": "Building2", "attach_money": "Banknote", "attractions": "FerrisWheel", "auto_awesome": "Sparkles", "auto_stories": "BookOpenText", "autorenew": "RotateCw", "bakery_dining": "Croissant", "balance": "Scale", "bathtub": "Bath", "beach_access": "Umbrella", "bed": "BedDouble", "biotech": "Microscope", "boat": "Ship", "book": "BookOpen", "bookmark": "Bookmark", "breakfast_dining": "Coffee", "brush": "Brush", "bug_report": "Bug", "build": "Wrench", "business": "Building2", "business_center": "BriefcaseBusiness", "cable": "Cable", "cake": "CakeSlice", "calculate": "Calculator", "call_made": "ArrowUpRight", "call_received": "ArrowDownLeft", "camera_alt": "Camera", "car_rental": "CarFront", "card_giftcard": "Gift", "card_travel": "BriefcaseBusiness", "casino": "Dices", "category": "Shapes", "celebration": "PartyPopper", "chair": "Armchair", "checkroom": "Shirt", "child_care": "Baby", "child_friendly": "Baby", "circle": "Circle", "cleaning_services": "BrushCleaning", "code": "Code", "coffee": "Coffee", "compare_arrows": "ArrowLeftRight", "compass": "Compass", "computer": "Monitor", "confirmation_number": "Ticket", "construction": "Hammer", "content_cut": "Scissors", "coronavirus": "Biohazard", "create": "PencilLine", "credit_card": "CreditCard", "cruelty_free": "Rabbit", "currency_exchange": "Coins", "delivery_dining": "Bike", "design_services": "PencilRuler", "desktop_windows": "Monitor", "developer_mode": "CodeXml", "devices_other": "MonitorSmartphone", "diamond": "Diamond", "dinner_dining": "Soup", "directions_bike": "Bike", "directions_bus": "Bus", "directions_car": "Car", "directions_railway": "TrainFront", "directions_subway": "TrainFront", "directions_transit": "TrainFront", "directions_walk": "Footprints", "dry_cleaning": "Shirt", "eco": "Leaf", "edit": "Pencil", "elderly": "PersonStanding", "electric_bolt": "Zap", "electric_scooter": "Bike", "electrical_services": "PlugZap", "emoji_events": "Trophy", "emoji_nature": "Flower", "energy_savings_leaf": "Leaf", "engineering": "HardHat", "euro": "Euro", "explore": "Compass", "face": "Smile", "face_retouching": "Sparkles", "factory": "Factory", "family_restroom": "UsersRound", "fastfood": "Sandwich", "favorite": "Heart", "fitness_center": "Dumbbell", "flash_on": "Zap", "flight": "Plane", "food_bank": "Utensils", "forest": "Trees", "foundation": "BrickWall", "free_breakfast": "Coffee", "games": "Gamepad2", "gavel": "Gavel", "gesture": "Hand", "grass": "Sprout", "group": "Users", "groups": "Users", "handshake": "Handshake", "handyman": "Wrench", "headphones": "Headphones", "headset": "Headset", "healing": "Bandage", "health_and_safety": "ShieldPlus", "home": "House", "home_repair_service": "Wrench", "home_work": "Building2", "hotel": "BedDouble", "house": "House", "hvac": "AirVent", "icecream": "IceCreamBowl", "input": "LogIn", "inventory": "Package", "iron": "Shirt", "keyboard": "Keyboard", "kitchen": "Refrigerator", "label": "Tag", "language": "Globe", "laptop": "Laptop", "library_books": "LibraryBig", "lightbulb": "Lightbulb", "liquor": "Wine", "local_activity": "Ticket", "local_bar": "Wine", "local_cafe": "Coffee", "local_dining": "Utensils", "local_florist": "Flower2", "local_gas_station": "Fuel", "local_grocery_store": "ShoppingBasket", "local_hospital": "Hospital", "local_laundry_service": "WashingMachine", "local_mall": "ShoppingBag", "local_offer": "Tag", "local_parking": "SquareParking", "local_pharmacy": "Pill", "local_pizza": "Pizza", "local_post_office": "Mail", "local_shipping": "Truck", "local_taxi": "CarTaxiFront", "location_on": "MapPin", "loyalty": "BadgePercent", "lunch_dining": "Utensils", "mail": "Mail", "map": "Map", "medical_information": "ClipboardPlus", "medical_services": "HeartPulse", "medication": "Pill", "menu_book": "BookOpen", "military_tech": "Medal", "monetization_on": "CircleDollarSign", "money": "Banknote", "monitor_heart": "HeartPulse", "more_horiz": "Ellipsis", "motorcycle": "Bike", "mouse": "Mouse", "move_down": "ArrowDown", "movie": "Clapperboard", "music_note": "Music", "music_video": "Music", "network_cell": "Signal", "new_releases": "BadgeAlert", "nightlife": "Martini", "oil_barrel": "Cylinder", "paid": "BadgeDollarSign", "palette": "Palette", "park": "TreeDeciduous", "party_mode": "PartyPopper", "payment": "CreditCard", "payments": "Banknote", "pedal_bike": "Bike", "pets": "PawPrint", "phone": "Phone", "phone_android": "Smartphone", "phone_iphone": "Smartphone", "photo_camera": "Camera", "piano": "Piano", "place": "MapPin", "plumbing": "Wrench", "pool": "Waves", "price_change": "BadgeDollarSign", "price_check": "BadgeDollarSign", "print": "Printer", "psychology": "Brain", "public": "Globe", "published_with_changes": "RefreshCw", "quiz": "CircleHelp", "ramen_dining": "Soup", "real_estate_agent": "House", "receipt": "ReceiptText", "receipt_long": "ReceiptText", "redeem": "Gift", "refresh": "RefreshCw", "request_quote": "FileText", "restaurant": "Utensils", "restaurant_menu": "Utensils", "ring_volume": "PhoneCall", "roofing": "House", "router": "Router", "savings": "PiggyBank", "schedule": "Clock", "school": "GraduationCap", "science": "FlaskConical", "security": "ShieldCheck", "self_improvement": "PersonStanding", "sell": "Tag", "set_meal": "Fish", "shopping_bag": "ShoppingBag", "shopping_basket": "ShoppingBasket", "shopping_cart": "ShoppingCart", "show_chart": "ChartNoAxesCombined", "smartphone": "Smartphone", "solar_power": "Sun", "south": "ArrowDown", "spa": "Flower2", "sports": "Trophy", "sports_basketball": "CircleDot", "sports_esports": "Gamepad2", "sports_soccer": "Goal", "sports_tennis": "CircleDot", "star": "Star", "store": "Store", "storefront": "Store", "subway": "TrainFront", "support_agent": "Headset", "swap_horiz": "ArrowLeftRight", "sync": "RefreshCw", "table_restaurant": "Table", "tablet": "Tablet", "theater_comedy": "Drama", "theaters": "Clapperboard", "toll": "Coins", "traffic": "TrafficCone", "train": "TrainFront", "translate": "Languages", "trending_down": "TrendingDown", "trending_up": "TrendingUp", "undo": "Undo2", "update": "History", "vaccines": "Syringe", "verified": "BadgeCheck", "videocam": "Video", "volunteer_activism": "HandHeart", "wallet": "Wallet", "watch": "Watch", "watch_later": "Clock", "water_drop": "Droplet", "wifi": "Wifi", "wine_bar": "Wine", "work": "BriefcaseBusiness", "work_outline": "BriefcaseBusiness", "workspace_premium": "Award", "yard": "Flower", "yen": "JapaneseYen"};
const LEGACY_EMOJI_ICONS = {};
[...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].forEach(item => {
  if (!LEGACY_EMOJI_ICONS[item.emoji]) LEGACY_EMOJI_ICONS[item.emoji] = item.icon;
});

function inferFamilyByIconName(name) {
  const lower = String(name || "").toLowerCase();
  if (/coffee|cake|croissant|pizza|soup|utensils|sandwich|fish|icecream|paw|rabbit/.test(lower)) return "amber";
  if (/shop|bag|shirt|heart|gift|pill|syringe|hospital|wine|martini|diamond/.test(lower)) return "coral";
  if (/bus|car|train|plane|ship|bike|fuel|map|compass|route|phone|wifi|signal|card/.test(lower)) return "azure";
  if (/leaf|sprout|tree|flower|book|graduation|dumbbell|bank|coin|piggy|dollar|yen|euro/.test(lower)) return "emerald";
  if (/game|music|camera|video|laptop|monitor|tablet|mouse|keyboard|baby|brain|palette|clapperboard/.test(lower)) return "indigo";
  return "stone";
}

/**
 * 根据图标标识或分类名获取分类元信息
 * @param {string} iconOrName
 * @param {string} [colorFamily] 可选语义色族 ID
 * @returns {{ name: string, icon: string, iconPath: string, emoji: string, family: string, ink: string, color: string, softBg: string, softBorder: string }}
 */
function getCategoryMeta(iconOrName, colorFamily) {
  const customFam = colorFamily && CATEGORY_COLOR_FAMILIES[colorFamily] ? CATEGORY_COLOR_FAMILIES[colorFamily] : null;
  if (!iconOrName) {
    const base = ICON_MAP["category-other"] || withFamily({
      name: "其他",
      icon: "category-other",
      iconPath: "/icons/category/category-other.svg",
      emoji: "🔖",
      family: "stone",
    });
    if (!customFam) return base;
    return { ...base, family: customFam.id, ink: customFam.ink, color: customFam.color, softBg: customFam.softBg, softBorder: customFam.softBorder, darkBg: customFam.darkBg, darkInk: customFam.darkInk, pebbleBg: customFam.pebbleBg };
  }

  const legacy = LEGACY_EMOJI_ICONS[iconOrName];
  const known = ICON_MAP[legacy || iconOrName];
  if (known) {
    if (!customFam) return known;
    return { ...known, family: customFam.id, ink: customFam.ink, color: customFam.color, softBg: customFam.softBg, softBorder: customFam.softBorder, darkBg: customFam.darkBg, darkInk: customFam.darkInk, pebbleBg: customFam.pebbleBg };
  }

  const lineName = BEE_ICON_ALIASES[iconOrName] || (BEE_LINE_ICONS.includes(iconOrName) ? iconOrName : 'Shapes');
  const fam = customFam || getCategoryFamily(inferFamilyByIconName(lineName));
  return {
    name: iconOrName,
    icon: iconOrName,
    iconPath: `/icons/category/${lineName}.svg`,
    emoji: '',
    family: fam.id,
    ink: fam.ink,
    color: fam.color,
    softBg: fam.softBg,
    softBorder: fam.softBorder,
    darkBg: fam.darkBg,
    darkInk: fam.darkInk,
    pebbleBg: fam.pebbleBg,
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
 * @param {string} [colorFamily]
 * @returns {string}
 */
function getCategoryColor(iconOrName, colorFamily) {
  return getCategoryMeta(iconOrName, colorFamily).color;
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
  BEE_LINE_ICONS,
  CATEGORY_COLOR_FAMILIES,
  CATEGORY_FAMILY_LIST: FAMILY_LIST,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getCategoryFamily,
  getCategoryMeta,
  getCategoryIconPath,
  getCategoryEmoji,
  getCategoryColor,
  getUiIcon,
};
