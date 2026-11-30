// miniprogram/utils/voice-record-parser.js
// 纯 JS 本地语音记账规则解析器 v2（无微信 API 依赖，支持 Node 单元测试）

const {
  QUANTITY_CLASSIFIERS,
  EXPLICIT_MEAL_WORDS,
  TIME_OF_DAY_WORDS,
  DINING_ACTION_SIGNALS,
  PACKAGED_FOOD_WORDS,
  EXPENSE_RULES,
  INCOME_RULES,
  INCOME_TRIGGER_KEYWORDS,
  EXPENSE_OVERRIDE_KEYWORDS,
  ACCOUNT_ALIAS_MAP,
  GENERIC_PURCHASE_VERBS,
} = require("./voice-parser-lexicon");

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

const CN_DIGIT_CLASS = "[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]";
const CN_CHAR_CLASS = "[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万]";

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CLASSIFIER_ALT = [...QUANTITY_CLASSIFIERS]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|");

// 数量 + 量词正则（中文数字/半/阿拉伯数字 + 量词，或“X两”重量）
const QUANTITY_EXPR_REGEX = new RegExp(
  `(?:(?:${CN_CHAR_CLASS}+|半|\\d+(?:\\.\\d+)?)\\s*(?:${CLASSIFIER_ALT})|(?:[一二三四五六七八九半]|\\d+)两(?![百千万十块元圆毛角]))`,
  "g"
);

// 非金额编号/时间/规格正则
const TIME_OR_SPEC_REGEX = /(?:\d{1,2}点(?:半|\d{1,2}分?)?|(?:[一二三四五六七八九十两]{1,3})点(?:半|[一二三四五六七八九十]{1,3}分?)?|12306|\d{2,3}号(?:油|汽油|线|楼)?|7-?11|4[sS]店?)/g;

// 支付/结算/收入动词（后接裸中文数字时可补“元”；不包含“买了”，避免把“买了三瓶”当金额）
const PAYMENT_VERBS_ALT =
  "花了|花费|消费了|消费|付了|支付了|支出了|支出|刷了|给了|一共|总共|合计|进账|收到|赚了|发了";

function normalizeFullWidth(text) {
  return String(text || "")
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, ".")
    .replace(/￥/g, "¥");
}

function parseChineseInteger(str) {
  if (!str) return null;
  if (/^[零〇一壹二两贰三叁四肆五伍六陆七柒八捌九玖]+$/.test(str)) {
    return Number([...str].map((c) => CN_DIGITS[c]).join(""));
  }
  let total = 0;
  let section = 0;
  let num = 0;
  let lastUnit = 0;
  let sawZeroAfterUnit = false;
  for (const ch of str) {
    if (CN_DIGITS[ch] !== undefined) {
      const d = CN_DIGITS[ch];
      if (d === 0 && lastUnit > 0) {
        sawZeroAfterUnit = true;
      }
      num = d;
    } else if (CN_UNITS[ch] !== undefined) {
      const u = CN_UNITS[ch];
      if (u === 10000) {
        section = (section + num) * u;
        total += section;
        section = 0;
      } else {
        if (num === 0 && u === 10 && section === 0 && total === 0) num = 1;
        section += num * u;
      }
      lastUnit = u;
      sawZeroAfterUnit = false;
      num = 0;
    } else {
      return null;
    }
  }
  // 处理口语省略单位进位：如“两百五”->250、“一千二”->1200、“三万五”->35000；“两百零五”->205
  if (num > 0 && lastUnit >= 100 && !sawZeroAfterUnit) {
    return total + section + num * (lastUnit / 10);
  }
  return total + section + num;
}

/**
 * Stage 1：将中文口语金额规范化为阿拉伯数字，同时严格保护日期、时间、数量+量词与规格编号
 */
function normalizeChineseNumbers(text) {
  if (!text || typeof text !== "string") return "";

  const placeholders = [];
  const protect = (str, regex) =>
    str.replace(regex, (m) => {
      const idx = placeholders.length;
      placeholders.push(m);
      return `__PH_${idx}__`;
    });

  let safe = normalizeFullWidth(text);

  // 保护 1：中文/阿拉伯日期（X月X日/号）
  safe = protect(safe, new RegExp(`(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})月(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})(?:日|号)`, "g"));
  // 保护 2：时间与特殊编号（8点半、12306、95号油、7-11、4S店）
  safe = protect(safe, TIME_OR_SPEC_REGEX);
  // 保护 3：数量 + 量词（三瓶、两斤、2杯、半斤、500ml）
  safe = protect(safe, QUANTITY_EXPR_REGEX);

  // 1. 阿拉伯数字 + 块/元/圆 + 半，如 15块半 -> 15.5元
  safe = safe.replace(/(\d+)(?:块|元|圆)半/g, (_, a) => `${a}.5元`);

  // 2. 阿拉伯数字 + 块/元/圆 + 角/毛 + 分，如 16块4毛5分 -> 16.45元
  safe = safe.replace(/(\d+)(?:块|元|圆)(\d)(?:毛|角)(\d)分?/g, (_, a, b, c) => `${a}.${b}${c}元`);

  // 3. 阿拉伯数字 + 块/元/圆 + 角/毛，如 33块9 / 12块5毛 -> 33.9元
  safe = safe.replace(/(\d+)(?:块|元|圆)(\d{1,2})(?:毛|角)?/g, (_, a, b) => `${a}.${b}元`);

  // 4. 中文数字 + 块/元/圆 + 半，如 十五块半 -> 15.5元
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)半`, "g"),
    (match, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : `${val}.5元`;
    }
  );

  // 5. 中文数字 + 块/元/圆 + 零 + 中文分，如 十六块零五 -> 16.05元
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)[零〇](${CN_DIGIT_CLASS})分?`, "g"),
    (match, intPart, fenPart) => {
      const val = parseChineseInteger(intPart);
      const fen = CN_DIGITS[fenPart];
      if (val === null || fen === undefined) return match;
      return `${val}.0${fen}元`;
    }
  );

  // 6. 中文数字 + 块/元/圆 + 中文角 + 中文分，如 十六块四毛五 -> 16.45元
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)(${CN_DIGIT_CLASS})(?:毛|角)(${CN_DIGIT_CLASS})分?`, "g"),
    (match, intPart, jiaoPart, fenPart) => {
      const val = parseChineseInteger(intPart);
      const jiao = CN_DIGITS[jiaoPart];
      const fen = CN_DIGITS[fenPart];
      if (val === null || jiao === undefined || fen === undefined) return match;
      return `${val}.${jiao}${fen}元`;
    }
  );

  // 7. 中文数字 + 块/元/圆 + 中文小数，如 二十八块五 / 十五块八毛
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)(${CN_DIGIT_CLASS})(?:毛|角)?`, "g"),
    (match, intPart, decPart) => {
      const val = parseChineseInteger(intPart);
      const dec = CN_DIGITS[decPart];
      if (val === null || dec === undefined) return match;
      return `${val}.${dec}元`;
    }
  );

  // 8. 纯中文数字 + 块/元/圆（无小数），如 两百零八元 / 两百五块 / 八千五百元
  safe = safe.replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?=\\s*(?:元|块钱|块|圆))`, "g"),
    (match, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : String(val);
    }
  );

  // 9. 独立中文角/毛，如 五毛 / 八角
  safe = safe.replace(
    new RegExp(`(?<![\\d${CN_CHAR_CLASS.slice(1, -1)}])(${CN_DIGIT_CLASS})(?:毛|角)`, "g"),
    (match, decPart) => {
      const dec = CN_DIGITS[decPart];
      return dec === undefined ? match : `0.${dec}元`;
    }
  );

  // 10. 支付/汇总/收入动词后紧跟裸中文数字（不含“买了”，避免误伤“买了三瓶”）
  safe = safe.replace(
    new RegExp(`(${PAYMENT_VERBS_ALT})(${CN_CHAR_CLASS}+)(?!\\s*(?:${CLASSIFIER_ALT}))`, "g"),
    (match, verb, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : `${verb}${val}元`;
    }
  );

  // 还原所有受保护片段
  return safe.replace(/__PH_(\d+)__/g, (_, i) => placeholders[Number(i)] || "");
}

function getExcludedSpans(text) {
  const spans = [];
  const collect = (regex) => {
    const r = new RegExp(regex.source, "g");
    let m;
    while ((m = r.exec(text)) !== null) {
      spans.push([m.index, m.index + m[0].length]);
    }
  };
  collect(new RegExp(`(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})月(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})(?:日|号)`, "g"));
  collect(TIME_OR_SPEC_REGEX);
  collect(QUANTITY_EXPR_REGEX);
  return spans;
}

function overlapsExcluded(start, end, spans) {
  return spans.some(([s, e]) => start < e && end > s);
}

/**
 * 扫描文本中所有有效（非数量/日期/编号）的金额候选
 */
function findAmountCandidates(text) {
  const excluded = getExcludedSpans(text);
  const candidates = [];
  const regex = /([¥￥])?\s*(\d+(?:\.\d{1,2})?)\s*(块钱|元|块|圆)?/g;
  const verbPrefixRegex = /(?:花了|花费|消费了|消费|付了|支付了|支出了|支出|刷了|给了|吃了|喝了|一共|总共|合计|进账|收到|赚了|发了|收了)\s*$/;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const fullMatch = m[0];
    const prefix = m[1] || "";
    const numStr = m[2];
    const suffix = m[3] || "";
    const fullStart = m.index;
    const fullEnd = fullStart + fullMatch.length;
    const numOffset = fullMatch.indexOf(numStr);
    const numStart = fullStart + numOffset;
    const numEnd = numStart + numStr.length;

    // 排除与数量/时间/编号重叠的数字
    if (overlapsExcluded(numStart, numEnd, excluded)) continue;

    const val = Number(numStr);
    if (!Number.isFinite(val) || val <= 0 || val > 99999999) continue;

    let score = 0;
    const hasCurrency = Boolean(prefix || suffix);
    if (hasCurrency) score += 100;

    const before = text.slice(Math.max(0, fullStart - 6), fullStart);
    if (verbPrefixRegex.test(before)) score += 60;

    const after = text.slice(fullEnd).replace(/[\s，,。；;！!？?]+$/, "");
    if (after.length === 0) score += 40;
    else if (after.length <= 2) score += 15;

    if (numStr.includes(".")) score += 25;

    // 句末优先微调，打破同分平局
    score += fullStart * 0.01;

    candidates.push({
      fullMatch,
      numStr,
      value: val,
      start: fullStart,
      end: fullEnd,
      hasCurrency,
      score,
    });
  }
  return candidates;
}

const ACCOUNT_STRIP_ALT = ACCOUNT_ALIAS_MAP
  .reduce((acc, g) => acc.concat(g.names, g.aliases), [])
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|");

const AMOUNT_CONTINUATION_NOISE_REGEX = new RegExp(
  `(?:花了|花费|消费了|消费|付了|支付了|支出了|支出|吃了|喝了|用了|给了|刷了|买了|收了|收到|扣了|要了|进账|赚了|发了|一共|总共|合计|总计|共|大概|大约|差不多|左右|整|才|只要|多|用|通过|从|刷卡|支付|付款|收款|${ACCOUNT_STRIP_ALT})`,
  "g"
);

/**
 * 判断片段是否为“纯金额/结算续句”（不含新商品、新分类或新时间，仅承接前一句补金额）
 * 例如：“吃了29”、“花了33.4”、“买了三瓶33.9”、“微信付了28.5元”、“大概29块多”
 */
function isAmountContinuationClause(str) {
  const s = String(str || "").trim();
  const cands = findAmountCandidates(s);
  if (!cands.length) return false;
  let residual = s;
  // 移除金额候选
  for (let i = cands.length - 1; i >= 0; i -= 1) {
    residual = `${residual.slice(0, cands[i].start)} ${residual.slice(cands[i].end)}`;
  }
  // 移除数量+量词（如“买了三瓶33.9”中的“三瓶”）
  residual = residual.replace(new RegExp(QUANTITY_EXPR_REGEX.source, "g"), " ");
  // 移除消费/支付动词、账户词与修饰副词
  residual = residual.replace(AMOUNT_CONTINUATION_NOISE_REGEX, " ");
  // 移除残余货币符号与标点空白
  residual = residual.replace(/[¥￥元块钱圆，,。；;：:！!？?\s]+/g, "");
  return residual.length === 0;
}

function hasTimeOrMealStarter(str) {
  return /^(?:今天|昨天|前天|大前天|今早|昨晚|早上|上午|中午|下午|晚上|早餐|早饭|午餐|午饭|晚餐|晚饭|夜宵|宵夜|\d{1,2}月\d{1,2}[日号])/.test(
    String(str || "").trim()
  );
}

function splitByCommaSmart(segment) {
  const parts = segment
    .split(/[，,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 1) return parts;

  const merged = [];
  for (const part of parts) {
    if (!merged.length) {
      merged.push(part);
      continue;
    }
    const prev = merged[merged.length - 1];
    const prevHasAmt = findAmountCandidates(prev).length > 0;
    const partHasAmt = findAmountCandidates(part).length > 0;

    // 情况 1：前半段尚无金额，后半段是纯金额/结算续句（如“晚上吃关东煮，吃了29”“买了三瓶牛奶，33.9元”“买牛奶，买了三瓶33.9”）-> 合并
    if (!prevHasAmt && isAmountContinuationClause(part)) {
      merged[merged.length - 1] = `${prev} ${part}`;
      continue;
    }
    // 情况 2：前半段无金额，后半段带“一共/总共/合计”（如“买了苹果，香蕉一共30元”）-> 合并
    if (!prevHasAmt && /(?:一共|总共|合计)/.test(part)) {
      merged[merged.length - 1] = `${prev}，${part}`;
      continue;
    }
    // 情况 3：后半段既没有金额也没有新时间/餐次引导（如“，微信支付”“，招行”）-> 合并
    if (!partHasAmt && !hasTimeOrMealStarter(part)) {
      merged[merged.length - 1] = `${prev}，${part}`;
      continue;
    }
    merged.push(part);
  }
  return merged;
}

function splitUnpunctuatedClause(clause) {
  const candidates = findAmountCandidates(clause);
  if (candidates.length < 2) return [clause];

  const pieces = [];
  let cursor = 0;
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    const isLast = i === candidates.length - 1;
    const end = isLast ? clause.length : cand.end;
    const chunk = clause.slice(cursor, end).trim();
    if (chunk) pieces.push(chunk);
    cursor = end;
  }
  // 只有每个分片都包含非数字描述时才确认拆分，避免误拆
  const allHaveDesc = pieces.every((p) => /[\u4e00-\u9fa5a-zA-Z]/.test(p.replace(/[¥￥元块钱圆]/g, "")));
  return pieces.length >= 2 && allHaveDesc ? pieces : [clause];
}

/**
 * Stage 2：切分单句或多句连续语音文本为独立消费/收入分句
 */
function splitVoiceClauses(rawText) {
  const normalized = normalizeChineseNumbers(String(rawText || "").trim());
  if (!normalized) return [];

  // 1. 先按显式口语连词切分（连词前后视为明确独立消费，不跨连词合并）
  const conjGroups = normalized
    .split(/(?:\s*(?:然后|还有|另外|顺便|再加|以及|接着|后来)\s*)/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 2. 组内按强标点切分，并对 ASR 停顿误加句号导致的“无金额前句 + 纯金额续句”（如“晚上吃关东煮。吃了29”）做智能回并
  let clauses = [];
  for (const group of conjGroups) {
    const punctParts = group
      .split(/[。；;\n！!？?]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedPunct = [];
    for (const part of punctParts) {
      if (
        mergedPunct.length > 0 &&
        findAmountCandidates(mergedPunct[mergedPunct.length - 1]).length === 0 &&
        isAmountContinuationClause(part)
      ) {
        mergedPunct[mergedPunct.length - 1] = `${mergedPunct[mergedPunct.length - 1]} ${part}`;
      } else {
        mergedPunct.push(part);
      }
    }
    for (const seg of mergedPunct) {
      clauses.push(...splitByCommaSmart(seg));
    }
  }

  // 3. “和/跟”连接两笔各自带金额的消费（如“买牛奶33.9和纸巾15”），保护“苹果和香蕉一共30元”
  const expanded = [];
  for (const clause of clauses) {
    if (/(?:一共|总共|合计)/.test(clause)) {
      expanded.push(clause);
      continue;
    }
    const conjParts = clause.split(/\s*(?:和|跟)\s*/).map((s) => s.trim()).filter(Boolean);
    if (conjParts.length >= 2 && conjParts.every((p) => findAmountCandidates(p).length >= 1)) {
      expanded.push(...conjParts);
    } else {
      expanded.push(clause);
    }
  }
  clauses = expanded;

  // 4. 无标点连续多笔（如“午饭25奶茶18打车12”“买三瓶牛奶33.9早餐饼干16.4”）
  const finalClauses = [];
  for (const clause of clauses) {
    finalClauses.push(...splitUnpunctuatedClause(clause));
  }

  return finalClauses.filter(Boolean);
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
  } else if (/昨天|昨晚|昨早/.test(working)) {
    date = shiftDateYMD(baseYmd, -1);
    working = working.replace(/昨天/g, "").replace(/昨晚/g, "晚上").replace(/昨早/g, "早上");
    matchedExplicit = true;
  } else if (/今天|今早|今晚/.test(working)) {
    date = shiftDateYMD(baseYmd, 0);
    working = working.replace(/今天/g, "").replace(/今早/g, "早上").replace(/今晚/g, "晚上");
    matchedExplicit = true;
  } else {
    // 支持中文/阿拉伯“X月X日/号”
    const mdMatch = working.match(new RegExp(`(${CN_CHAR_CLASS}{1,3}|\\d{1,2})月(${CN_CHAR_CLASS}{1,3}|\\d{1,2})[日号]`));
    if (mdMatch) {
      const [baseYear] = baseYmd.split("-").map(Number);
      const month = /^\d+$/.test(mdMatch[1]) ? Number(mdMatch[1]) : parseChineseInteger(mdMatch[1]);
      const day = /^\d+$/.test(mdMatch[2]) ? Number(mdMatch[2]) : parseChineseInteger(mdMatch[2]);
      if (month && day) {
        const candidate = new Date(baseYear, month - 1, day);
        if (candidate.getFullYear() === baseYear && candidate.getMonth() + 1 === month && candidate.getDate() === day) {
          date = formatDateYMD(candidate);
          working = working.replace(mdMatch[0], "");
          matchedExplicit = true;
        }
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
  const isRepayTarget = (text, token) => new RegExp(`还\\s*${escapeRegExp(token)}`).test(text);

  const sortedReal = [...usable].sort((a, b) => b.name.length - a.name.length);
  for (const acc of sortedReal) {
    if (working.includes(acc.name) && !isRepayTarget(working, acc.name)) {
      return {
        accountObj: acc,
        working: working.replace(new RegExp(`(?:用|通过|在|从)?${escapeRegExp(acc.name)}(?:支付|付款|收款)?`, "g"), ""),
      };
    }
  }
  for (const group of ACCOUNT_ALIAS_MAP) {
    const hitAlias = group.aliases.find((alias) => working.includes(alias) && !isRepayTarget(working, alias));
    if (!hitAlias) continue;
    const matchedReal = usable.find((a) => group.names.includes(a.name) || a.name.includes(hitAlias));
    return {
      accountObj: matchedReal || { id: "", name: group.names[0], scope: "", iconPath: "" },
      working: working.replace(new RegExp(`(?:用|通过|在|从)?${escapeRegExp(hitAlias)}(?:支付|付款|收款)?`, "g"), ""),
    };
  }
  return { accountObj: null, working };
}

function detectRecordType(working) {
  if (EXPENSE_OVERRIDE_KEYWORDS.some((kw) => working.includes(kw))) {
    return "expense";
  }
  if (INCOME_TRIGGER_KEYWORDS.some((kw) => working.includes(kw))) {
    return "income";
  }
  return "expense";
}

function resolveCategoryByChain(chain, pool) {
  for (const name of chain) {
    const found = pool.find((c) => c.name === name);
    if (found) return found;
  }
  return { name: chain[0] };
}

/**
 * Stage 4：语境感知加权分类引擎（支持用户修正记忆、真实分类名直命中、餐次门控、分类回退链与通用购买兜底）
 */
function matchCategory(working, type, categories = [], userCategoryMemory = null) {
  const pool = Array.isArray(categories) ? categories.filter((c) => c && c.name) : [];
  const scores = new Map(); // categoryKey -> { category, score, weak }

  const addScore = (catObj, points, weak = false) => {
    if (!catObj || !catObj.name) return;
    const key = catObj._id || catObj.id || catObj.name;
    const existing = scores.get(key);
    if (!existing) {
      scores.set(key, { category: catObj, score: points, weak });
    } else {
      existing.score += points;
      existing.weak = existing.weak && weak;
    }
  };

  // L1：本地历史修正记忆（按词长降序优先命中）
  if (userCategoryMemory && typeof userCategoryMemory === "object") {
    const memKeys = Object.keys(userCategoryMemory)
      .filter((k) => k && k.length >= 2)
      .sort((a, b) => b.length - a.length);
    for (const term of memKeys) {
      if (working.includes(term)) {
        const entry = userCategoryMemory[term];
        if (!entry || (entry.type && entry.type !== type)) continue;
        const matchedReal =
          pool.find((c) => (entry.categoryId && (c._id === entry.categoryId || c.id === entry.categoryId)) || c.name === entry.categoryName);
        if (matchedReal) {
          addScore(matchedReal, 80, false);
          break;
        }
      }
    }
  }

  // L2：账本真实分类名直命中（含自定义分类与二级分类）
  const sortedPool = [...pool].sort((a, b) => b.name.length - a.name.length);
  for (const cat of sortedPool) {
    if (cat.name !== "其他" && cat.name !== "其它" && working.includes(cat.name)) {
      addScore(cat, 45 + Math.min(cat.name.length * 2, 10), false);
    }
  }

  // L3：语境感知规则 + 高频场景词典打分
  if (type === "expense") {
    const hasExplicitMeal = EXPLICIT_MEAL_WORDS.some((kw) => working.includes(kw));
    const hasDiningAction = DINING_ACTION_SIGNALS.some((kw) => working.includes(kw));
    const hasPackagedFood = PACKAGED_FOOD_WORDS.some((kw) => working.includes(kw));
    const hasTimeOfDay = TIME_OF_DAY_WORDS.some((kw) => working.includes(kw));
    const hasEatingVerb = /(?:吃了|吃过|吃|喝了)/.test(working);

    const hasDiningContext =
      hasExplicitMeal ||
      hasDiningAction ||
      (hasTimeOfDay && (hasPackagedFood || hasEatingVerb));

    if (hasExplicitMeal) {
      addScore(resolveCategoryByChain(["餐饮"], pool), 28, false);
    } else if (hasTimeOfDay && (hasPackagedFood || hasEatingVerb)) {
      addScore(resolveCategoryByChain(["餐饮"], pool), 26, false);
    }

    // 未标记餐次/就餐语境的包装食品/饮品 -> 归入 购物（回退 日用）
    if (hasPackagedFood && !hasDiningContext) {
      addScore(resolveCategoryByChain(["购物", "日用"], pool), 20, false);
    }

    for (const rule of EXPENSE_RULES) {
      let bestLen = 0;
      for (const kw of rule.keywords) {
        if (working.includes(kw) && kw.length > bestLen) {
          bestLen = kw.length;
        }
      }
      if (bestLen > 0) {
        const target = resolveCategoryByChain(rule.categories, pool);
        addScore(target, rule.weight + Math.min(bestLen, 4), false);
      }
    }

    // L4：通用“买了/买 + 未知物品”兜底 -> 购物（回退 日用），避免轻易落入“其他”
    if (scores.size === 0 && GENERIC_PURCHASE_VERBS.some((v) => working.includes(v))) {
      addScore(resolveCategoryByChain(["购物", "日用"], pool), 10, true);
    }
  } else {
    for (const rule of INCOME_RULES) {
      let bestLen = 0;
      for (const kw of rule.keywords) {
        if (working.includes(kw) && kw.length > bestLen) {
          bestLen = kw.length;
        }
      }
      if (bestLen > 0) {
        const target = resolveCategoryByChain(rule.categories, pool);
        addScore(target, rule.weight + Math.min(bestLen, 4), false);
      }
    }
  }

  if (scores.size > 0) {
    let best = null;
    for (const entry of scores.values()) {
      if (!best || entry.score > best.score) {
        best = entry;
      }
    }
    if (best) {
      return { category: best.category, fallback: false, weakFallback: Boolean(best.weak) };
    }
  }

  const otherReal =
    pool.find((c) => c.name === "其他" || c.name === "其它") ||
    { name: type === "income" ? "其它" : "其他" };
  return { category: otherReal, fallback: true, weakFallback: false };
}

/**
 * Stage 5：口语备注精炼器（清符号、去结巴、去冗余动词、保留物品与数量）
 */
function refineNote(rawWorking, categoryName) {
  let note = String(rawWorking || "")
    .replace(/[¥￥]+/g, "")
    .replace(/[，,。；;：:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // 1. 折叠典型 ASR 餐次口语重复（如“晚上吃晚饭吃关东煮” -> “晚餐关东煮”）
  note = note
    .replace(/(?:晚上|今晚|昨晚)\s*(?:吃了?|去吃)?\s*(?:晚饭|晚餐)\s*(?:吃了?)?/g, "晚餐")
    .replace(/(?:早上|今早|早晨)\s*(?:吃了?|去吃)?\s*(?:早饭|早餐)\s*(?:吃了?)?/g, "早餐")
    .replace(/(?:中午)\s*(?:吃了?|去吃)?\s*(?:午饭|午餐)\s*(?:吃了?)?/g, "午餐")
    .replace(/(?:晚饭|晚餐)\s*吃\s*/g, "晚餐")
    .replace(/(?:早饭|早餐)\s*吃\s*/g, "早餐")
    .replace(/(?:午饭|午餐)\s*吃\s*/g, "午餐");

  // 2. 折叠“买X买了三瓶” / “买X 买了三瓶” -> “买三瓶X”
  note = note.replace(
    new RegExp(
      `买([^\\s，,]{1,8}?)\\s*买了\\s*((?:${CN_CHAR_CLASS}+|半|\\d+(?:\\.\\d+)?)\\s*(?:${CLASSIFIER_ALT}))`,
      "g"
    ),
    (_, item, qty) => `买${qty}${item}`
  );

  // 3. 清理句首口语连接词与结算动词
  note = note.replace(
    /^(?:然后|还有|另外|顺便|那个|就是|接着|后来|花了|花费|消费了|消费|付了|支付了|支出了|支出|收入|收到|进账|大约|大概)+/,
    ""
  );

  // 4. 循环清理句尾残留消费/结算动词与货币词
  let prev;
  do {
    prev = note;
    note = note
      .replace(/(?:花了|花费|消费了|付了|支付了|吃了|喝了|用了|给了|刷了|买了|左右|一共|总共|合计|大概|差不多|块钱|块|元|圆|\s)+$/, "")
      .trim();
  } while (note !== prev);

  // 5. 调整“买X早餐/晚餐” -> “早餐买X”
  note = note.replace(/^买([^\s，,]{1,6}?)(早餐|早饭|午餐|午饭|晚餐|晚饭)$/, "$2买$1");

  note = note.replace(/\s+/g, " ").trim();
  return note || categoryName;
}

/**
 * 解析语音转文字内容为结构化账单草稿数组
 * @param {string} rawText
 * @param {{ baseDate?: string, expenseCategories?: Array, incomeCategories?: Array, accounts?: Array, userCategoryMemory?: Object }} options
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

    // 2. 收支类型判定
    const type = detectRecordType(working);

    // 3. 账户提取
    const accResult = matchAccount(working, options.accounts || []);
    working = accResult.working;

    // 4. 金额候选评分与消歧（避开数量+量词、时间与规格编号）
    let amount = "";
    let ambiguousAmount = false;
    const candidates = findAmountCandidates(working).sort((a, b) => b.score - a.score);
    if (candidates.length > 0) {
      const top = candidates[0];
      amount = String(Number(top.value.toFixed(2)));
      if (candidates.length >= 2 && top.score < 100 && top.score - candidates[1].score <= 10) {
        ambiguousAmount = true;
      }
      working = `${working.slice(0, top.start)} ${working.slice(top.end)}`;
    }

    // 5. 语境感知加权分类
    const catPool = type === "income" ? options.incomeCategories : options.expenseCategories;
    const { category, fallback } = matchCategory(working, type, catPool, options.userCategoryMemory);

    // 6. 口语备注精炼
    const note = refineNote(working, category.name || (type === "income" ? "其它" : "其他"));

    const issues = [];
    const missingAmount = !amount;
    if (missingAmount) issues.push("MISSING_AMOUNT");
    if (ambiguousAmount) issues.push("AMBIGUOUS_AMOUNT");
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
  parseChineseInteger,
  normalizeChineseNumbers,
  splitVoiceClauses,
  parseVoiceRecords,
};
