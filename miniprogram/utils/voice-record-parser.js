// miniprogram/utils/voice-record-parser.js
// 纯 JS 本地语音记账规则解析器（无微信 API 依赖，支持 Node 单元测试）

const CN_DIGITS = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  两: 2,
  贰: 2,
  三: 3,
  叁: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陆: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
};

const CN_UNITS = {
  十: 10,
  拾: 10,
  百: 100,
  佰: 100,
  千: 1000,
  仟: 1000,
  万: 10000,
};

const CN_CHAR_CLASS = "[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万]";

// 覆盖 icons.js 中 36 支出 + 5 收入预设分类的高频口语关键词
const EXPENSE_KEYWORD_MAP = [
  { name: "餐饮", keywords: ["餐饮", "早饭", "早餐", "午饭", "午餐", "晚饭", "晚餐", "夜宵", "宵夜", "外卖", "牛肉面", "拉面", "米线", "麻辣烫", "火锅", "烧烤", "奶茶", "咖啡", "豆浆", "油条", "包子", "快餐", "肯德基", "麦当劳", "瑞幸", "星巴克", "餐厅", "吃饭", "聚餐", "食堂", "点餐", "喝茶"] },
  { name: "水果", keywords: ["水果", "苹果", "西瓜", "草莓", "香蕉", "车厘子", "葡萄", "橙子", "芒果", "榴莲"] },
  { name: "蔬菜", keywords: ["蔬菜", "买菜", "青菜", "生鲜", "菜市场", "猪肉", "牛肉", "鸡蛋"] },
  { name: "零食", keywords: ["零食", "薯片", "蛋糕", "甜品", "面包", "雪糕", "冰淇淋", "巧克力", "糖果"] },
  { name: "交通", keywords: ["交通", "打车", "滴滴", "网约车", "出租车", "地铁", "公交", "轮渡", "油费", "加油", "停车", "过路费", "高速费", "单车", "骑车"] },
  { name: "高铁动车", keywords: ["高铁", "动车", "火车", "火车票", "高铁票", "12306"] },
  { name: "旅行", keywords: ["旅行", "旅游", "机票", "酒店", "民宿", "门票", "景区", "景点"] },
  { name: "购物", keywords: ["购物", "超市", "淘宝", "京东", "拼多多", "网购", "商场", "百货", "便利店", "买东西"] },
  { name: "日用", keywords: ["日用", "纸巾", "洗衣液", "牙膏", "洗发水", "沐浴露", "生活用品", "垃圾袋"] },
  { name: "服饰", keywords: ["服饰", "衣服", "裤子", "鞋子", "外套", "羽绒服", "裙子", "袜子", "帽子"] },
  { name: "美容", keywords: ["美容", "护肤", "化妆品", "口红", "面膜", "理发", "剪头发", "美甲"] },
  { name: "娱乐", keywords: ["娱乐", "电影", "看电影", "电影票", "游戏", "充值", "会员", "剧本杀", "ktv", "密室"] },
  { name: "通讯", keywords: ["通讯", "话费", "充话费", "流量", "宽带", "手机费"] },
  { name: "住房", keywords: ["住房", "房租", "租金", "水电", "电费", "水费", "燃气", "物业", "取暖费"] },
  { name: "居家", keywords: ["居家", "家具", "家电", "床上用品", "锅碗"] },
  { name: "孩子", keywords: ["孩子", "奶粉", "尿不湿", "玩具", "学费", "兴趣班", "幼儿园"] },
  { name: "长辈", keywords: ["长辈", "爸妈", "父母", "老人", "孝敬"] },
  { name: "社交", keywords: ["社交", "请客", "聚会", "aa"] },
  { name: "烟酒", keywords: ["烟酒", "香烟", "抽烟", "白酒", "啤酒", "红酒"] },
  { name: "数码", keywords: ["数码", "手机", "电脑", "耳机", "键盘", "鼠标", "平板", "充电器"] },
  { name: "汽车", keywords: ["汽车", "洗车", "保养", "车险", "违章", "修车"] },
  { name: "医疗", keywords: ["医疗", "看病", "买药", "医院", "挂号", "体检", "药店", "牙科"] },
  { name: "书籍", keywords: ["书籍", "买书", "书店", "图书"] },
  { name: "学习", keywords: ["学习", "课程", "网课", "培训", "考试", "报名费"] },
  { name: "宠物", keywords: ["宠物", "猫粮", "狗粮", "猫砂", "宠物医院", "洗澡"] },
  { name: "礼金", keywords: ["礼金", "随份子", "份子钱", "结婚红包"] },
  { name: "礼物", keywords: ["礼物", "送礼", "鲜花", "生日礼物"] },
  { name: "办公", keywords: ["办公", "打印", "复印", "文具", "办公用品"] },
  { name: "维修", keywords: ["维修", "修电脑", "修手机", "修理", "开锁"] },
  { name: "捐赠", keywords: ["捐赠", "捐款", "公益"] },
  { name: "彩票", keywords: ["彩票", "双色球", "刮刮乐"] },
  { name: "亲友", keywords: ["亲友", "家人", "亲戚"] },
  { name: "快递", keywords: ["快递", "寄快递", "邮费", "顺丰"] },
  { name: "还款", keywords: ["还款", "还花呗", "还信用卡", "还贷"] },
  { name: "运动", keywords: ["运动", "健身", "羽毛球", "游泳", "瑜伽", "球馆"] },
];

const INCOME_KEYWORD_MAP = [
  { name: "工资", keywords: ["工资", "发薪", "薪水", "薪资", "奖金", "绩效", "年终奖", "补贴", "津贴"] },
  { name: "兼职", keywords: ["兼职", "外快", "副业", "稿费", "跑腿", "接单"] },
  { name: "理财", keywords: ["理财", "分红", "利息", "基金", "股票", "收益", "国债"] },
  { name: "礼金", keywords: ["礼金", "收红包", "红包收入", "压岁钱"] },
  { name: "其它", keywords: ["报销", "退款", "退税", "进账", "收到", "赚了", "转账收入"] },
];

const ACCOUNT_ALIAS_MAP = [
  { names: ["微信支付", "微信", "微信零钱"], aliases: ["微信支付", "微信", "零钱"] },
  { names: ["支付宝", "花呗"], aliases: ["支付宝", "花呗"] },
  { names: ["银行卡", "储蓄卡", "招商银行卡", "工商银行卡", "建设银行卡", "信用卡"], aliases: ["银行卡", "储蓄卡", "信用卡", "招行", "工行", "建行", "农行", "中行"] },
  { names: ["现金"], aliases: ["现金"] },
];

function parseChineseInteger(str) {
  if (!str) return null;
  if (/^[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]+$/.test(str)) {
    return Number([...str].map((c) => CN_DIGITS[c]).join(""));
  }
  let total = 0;
  let section = 0;
  let num = 0;
  for (const ch of str) {
    if (CN_DIGITS[ch] !== undefined) {
      num = CN_DIGITS[ch];
    } else if (CN_UNITS[ch] !== undefined) {
      const u = CN_UNITS[ch];
      if (u === 10000) {
        section = (section + num) * u;
        total += section;
        section = 0;
      } else {
        if (num === 0 && u === 10 && section === 0) num = 1;
        section += num * u;
      }
      num = 0;
    } else {
      return null;
    }
  }
  return total + section + num;
}

/**
 * 将中文口语金额（如“二十八块五”“两百零八元”“一千二”）规范化为阿拉伯数字，避开日期数字
 */
function normalizeChineseNumbers(text) {
  if (!text || typeof text !== "string") return "";

  // 先保护“X月X日/号”中的中文数字，避免被误转换为金额
  const placeholders = [];
  let safe = text.replace(
    new RegExp(`(${CN_CHAR_CLASS}{1,3})月(${CN_CHAR_CLASS}{1,3})(日|号)`, "g"),
    (m) => {
      const idx = placeholders.length;
      placeholders.push(m);
      return `__DATE_PH_${idx}__`;
    }
  );

  // 1. 阿拉伯数字 + 块/元/圆 + 角/毛，如 12块5 / 12块5毛
  safe = safe.replace(/(\d+)(?:块|元|圆)(\d{1,2})(?:毛|角)?/g, (_, a, b) => `${a}.${b}元`);

  // 2. 中文数字 + 块/元/圆 + 中文小数，如 二十八块五 / 十五块八毛
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)(${CN_CHAR_CLASS})(?:毛|角)?`, "g"),
    (match, intPart, decPart) => {
      const val = parseChineseInteger(intPart);
      const dec = CN_DIGITS[decPart];
      if (val === null || dec === undefined) return match;
      return `${val}.${dec}元`;
    }
  );

  // 3. 纯中文数字 + 块/元/圆（无小数），如 两百零八元 / 八千五百块
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?=\\s*(?:元|块|圆))`, "g"),
    (match, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : String(val);
    }
  );

  // 4. 消费动词后紧跟纯中文数字（未带“元/块”），如 “花了三十五”“进账八千五”
  safe = safe.replace(
    new RegExp(`(花了|消费了|消费|付了|买了|支出了|支出|进账|收到|赚了|一共|总共)(${CN_CHAR_CLASS}+)`, "g"),
    (match, verb, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : `${verb}${val}元`;
    }
  );

  return safe.replace(/__DATE_PH_(\d+)__/g, (_, i) => placeholders[Number(i)] || "");
}

function formatDateYMD(dateObj) {
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, "0");
  const dd = String(dateObj.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getDefaultBeijingToday() {
  const bj = new Date(Date.now() + 8 * 3600000);
  return `${bj.getUTCFullYear()}-${String(bj.getUTCMonth() + 1).padStart(2, "0")}-${String(bj.getUTCDate()).padStart(2, "0")}`;
}

function shiftDateYMD(baseYmd, offsetDays) {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + offsetDays);
  return formatDateYMD(dt);
}

/**
 * 切分单句或多句连续语音文本为独立消费/收入分句
 */
function splitVoiceClauses(rawText) {
  const normalized = normalizeChineseNumbers(String(rawText || "").trim());
  if (!normalized) return [];

  // 1. 强标点与连接词切分；逗号仅在后半段包含数字或时间词时才切分，避免误切“苹果、香蕉一共30块”
  let clauses = normalized
    .split(
      /[。；;\n！!？?]+|(?:\s*(?:还有|另外|然后|顺便|再加|以及)\s*)|[，,](?=\s*[^，,]*?(?:\d|今天|昨天|前天|大前天|早上|上午|中午|下午|晚上))/
    )
    .map((s) => s.trim())
    .filter(Boolean);

  // 2. 若无标点但连续出现多个“[非数字描述] + [数字金额]”片段（如“午饭25奶茶18打车12”）
  if (clauses.length === 1) {
    const multi = clauses[0].match(/[^\d\s.,，。]+?\s*\d+(?:\.\d{1,2})?\s*(?:元|块|圆)?/g);
    if (multi && multi.length >= 2) {
      clauses = multi.map((s) => s.trim()).filter(Boolean);
    }
  }

  return clauses;
}

function resolveDateInClause(clause, baseYmd, inheritedYmd) {
  let working = clause;
  let date = inheritedYmd || baseYmd;
  let matchedExplicit = false;

  if (/大前天/.test(working)) {
    date = shiftDateYMD(baseYmd, -3);
    working = working.replace(/大前天/g, "");
    matchedExplicit = true;
  } else if (/前天/.test(working)) {
    date = shiftDateYMD(baseYmd, -2);
    working = working.replace(/前天/g, "");
    matchedExplicit = true;
  } else if (/昨天/.test(working)) {
    date = shiftDateYMD(baseYmd, -1);
    working = working.replace(/昨天/g, "");
    matchedExplicit = true;
  } else if (/今天/.test(working)) {
    date = shiftDateYMD(baseYmd, 0);
    working = working.replace(/今天/g, "");
    matchedExplicit = true;
  } else {
    const mdMatch = working.match(/(\d{1,2})月(\d{1,2})[日号]/);
    if (mdMatch) {
      const [baseYear] = baseYmd.split("-").map(Number);
      const month = Number(mdMatch[1]);
      const day = Number(mdMatch[2]);
      const candidate = new Date(baseYear, month - 1, day);
      if (candidate.getFullYear() === baseYear && candidate.getMonth() + 1 === month && candidate.getDate() === day) {
        date = formatDateYMD(candidate);
        working = working.replace(mdMatch[0], "");
        matchedExplicit = true;
      }
    }
  }

  let dateLabel = date;
  if (date === baseYmd) dateLabel = "今天";
  else if (date === shiftDateYMD(baseYmd, -1)) dateLabel = "昨天";
  else if (date === shiftDateYMD(baseYmd, -2)) dateLabel = "前天";

  return { date, dateLabel, working, matchedExplicit };
}

function matchAccount(working, accounts = []) {
  const usable = Array.isArray(accounts) ? accounts.filter((a) => a && a.name) : [];
  // 1. 先按真实账户名长度降序匹配
  const sortedReal = [...usable].sort((a, b) => b.name.length - a.name.length);
  for (const acc of sortedReal) {
    if (working.includes(acc.name)) {
      return {
        accountObj: acc,
        working: working.replace(new RegExp(`(?:用|通过|在|从)?${escapeRegExp(acc.name)}(?:支付|付款|收款)?`, "g"), ""),
      };
    }
  }
  // 2. 再按常见口语别名匹配到真实账户或默认账户名
  for (const group of ACCOUNT_ALIAS_MAP) {
    const hitAlias = group.aliases.find((alias) => working.includes(alias));
    if (!hitAlias) continue;
    const matchedReal = usable.find((a) => group.names.includes(a.name) || a.name.includes(hitAlias));
    return {
      accountObj: matchedReal || { id: "", name: group.names[0], scope: "", iconPath: "" },
      working: working.replace(new RegExp(`(?:用|通过|在|从)?${escapeRegExp(hitAlias)}(?:支付|付款|收款)?`, "g"), ""),
    };
  }
  return { accountObj: null, working };
}

function matchCategory(working, type, categories = []) {
  const pool = Array.isArray(categories) ? categories.filter((c) => c && c.name) : [];
  const sortedPool = [...pool].sort((a, b) => b.name.length - a.name.length);

  // 1. 直接匹配账本真实分类名（含用户自定义分类与二级分类）
  for (const cat of sortedPool) {
    if (cat.name !== "其他" && cat.name !== "其它" && working.includes(cat.name)) {
      return { category: cat, fallback: false };
    }
  }

  // 2. 内置高频关键词映射
  const keywordTable = type === "income" ? INCOME_KEYWORD_MAP : EXPENSE_KEYWORD_MAP;
  for (const entry of keywordTable) {
    if (entry.keywords.some((kw) => working.includes(kw))) {
      const matchedReal = pool.find((c) => c.name === entry.name) || { name: entry.name };
      return { category: matchedReal, fallback: false };
    }
  }

  // 3. 回落到“其他 / 其它”
  const otherReal =
    pool.find((c) => c.name === "其他" || c.name === "其它") ||
    { name: type === "income" ? "其它" : "其他" };
  return { category: otherReal, fallback: true };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 解析语音转文字内容为结构化账单草稿数组
 * @param {string} rawText
 * @param {{ baseDate?: string, expenseCategories?: Array, incomeCategories?: Array, accounts?: Array }} options
 */
function parseVoiceRecords(rawText, options = {}) {
  const clauses = splitVoiceClauses(rawText);
  if (!clauses.length) return [];

  const baseDate = options.baseDate || getDefaultBeijingToday();
  let inheritedDate = baseDate;

  return clauses.map((clause, index) => {
    // 1. 日期（支持同批继承）
    const dateInfo = resolveDateInClause(clause, baseDate, inheritedDate);
    if (dateInfo.matchedExplicit) {
      inheritedDate = dateInfo.date;
    }
    let working = dateInfo.working;

    // 2. 类型（Beta 首版专注支出 / 收入）
    const isIncome = /(工资|发薪|薪水|薪资|奖金|兼职|外快|副业|理财|分红|利息|报销|退款|退税|进账|收到|赚了|收红包|红包收入)/.test(working);
    const type = isIncome ? "income" : "expense";

    // 3. 账户
    const accResult = matchAccount(working, options.accounts || []);
    working = accResult.working;

    // 4. 金额
    let amount = "";
    const amtMatch = working.match(/(\d+(?:\.\d{1,2})?)\s*(?:元|块|圆)?/);
    if (amtMatch) {
      const val = Number(amtMatch[1]);
      if (Number.isFinite(val) && val > 0 && val <= 99999999) {
        amount = String(Number(val.toFixed(2)));
      }
      working = working.replace(amtMatch[0], "");
    }

    // 5. 分类
    const catPool = type === "income" ? options.incomeCategories : options.expenseCategories;
    const { category, fallback } = matchCategory(working, type, catPool);

    // 6. 备注
    const note = working
      .replace(/^(?:早上|上午|中午|下午|晚上|今早|昨晚)?(?:花了|消费了|消费|买了|付了|花费|支出|收入|收到|进账|大约|大概)+/, "")
      .replace(/(?:花了|消费了|付了|左右|一共|总共)+$/, "")
      .replace(/\s+/g, " ")
      .trim() || category.name;

    const issues = [];
    const missingAmount = !amount;
    if (missingAmount) issues.push("MISSING_AMOUNT");
    if (fallback) issues.push("CATEGORY_FALLBACK");

    return {
      localId: `voice_${index}_${Date.now()}`,
      type,
      amount,
      categoryId: category._id || category.id || "",
      categoryName: category.name || (type === "income" ? "其它" : "其他"),
      categoryLabel: category.name || (type === "income" ? "其它" : "其他"),
      categoryIcon: category.icon || "price-tag-3-line",
      categoryIconPath: category.iconPath || "",
      categoryFamily: category.family || "stone",
      parentCategory: category.parentCategory || "",
      parentIcon: category.parentIcon || "",
      categoryFallback: fallback,
      account: accResult.accountObj ? accResult.accountObj.name : "",
      accountId: accResult.accountObj ? accResult.accountObj.id || "" : "",
      accountScope: accResult.accountObj ? accResult.accountObj.scope || "" : "",
      accountIcon: accResult.accountObj ? accResult.accountObj.iconPath || "" : "",
      date: dateInfo.date,
      dateLabel: dateInfo.dateLabel,
      note,
      missingAmount,
      issues,
    };
  });
}

module.exports = {
  normalizeChineseNumbers,
  splitVoiceClauses,
  parseVoiceRecords,
};
