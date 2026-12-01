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
  .map((word) => word === "晚" ? "晚(?!餐|饭)" : escapeRegExp(word))
  .join("|");

// 数量 + 量词正则（中文数字/半/阿拉伯数字 + 量词，或“X两”重量）
const QUANTITY_EXPR_REGEX = new RegExp(
  `(?:(?:${CN_CHAR_CLASS}+|半|\\d+(?:\\.\\d+)?)\\s*(?:${CLASSIFIER_ALT})|(?:[一二三四五六七八九半]|\\d+)两(?![百千万十块元圆毛角]))`,
  "g"
);

// 非金额编号/时间/规格正则
const TIME_OR_SPEC_REGEX = /(?:\d{1,2}点(?:半|\d{1,2}分?)?|(?:[一二三四五六七八九十两]{1,3})点(?:半|[一二三四五六七八九十]{1,3}分?)?|12306|\d{2,3}号(?:油|汽油|线|楼)?|7-?11|4[sS]店?)/g;

const DATE_TOKEN_SOURCE = `(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|(?:(?:\\d{4}|${CN_CHAR_CLASS}{4})年)?(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})月(?:${CN_CHAR_CLASS}{1,3}|\\d{1,2})(?:日|号)|(?:上上|上|本|这|下|下下)?(?:周|星期|礼拜)[一二三四五六日天])`;
const AMOUNT_ROLE_REGEX = /不对(?:是|改成)?|应该是|更正为|改成|实付|实际支付|实际花了|实收|实际收到|到手|原价|标价|优惠|立减|折扣|满减|单价|每[份件个斤公斤杯瓶张盒袋]|一共|总共|共计|总计|合计|共[花付]了?/g;
const ADJUSTMENT_START = /^(?:不对|应该是|更正为|改成|实付|实际支付|实际花了|实收|实际收到|到手|原价|标价|优惠|立减|折扣|满减|单价|每[份件个斤公斤杯瓶张盒袋])/;
const TOTAL_START = /^(?:一共|总共|共计|总计|合计|共[花付])/;
const NEW_TRADE_START = /^(?:买|打车|坐车|付|交|收到|赚|发工资|退款|转账|还款|充值|看病|点外卖|取消)/;
const APPROXIMATE = /大约|大概|左右|差不多|将近|可能是|可能有|约[¥￥\d]|\d多(?:元|块)|[元块]多/;
const SETTLEMENT_REPEAT = /(?:支付|付|扣了|花了|刷了)/;

// “买了三瓶”只包含数量，不能按结算动词补单位。
const PAYMENT_VERBS_ALT =
  "花了|花费|消费了|消费|付了|支付了|支出了|支出|刷了|给了|一共|总共|合计|进账|收到|赚了|发了";

function normalizeFullWidth(text) {
  return String(text || "")
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, ".")
    .replace(/[－−]/g, "-")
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
function normalizeChineseNumbers(text, trace) {
  if (!text || typeof text !== "string") return "";

  let safe = normalizeFullWidth(text);
  let offsets = trace ? Array.from({ length: text.length }, (_, i) => [i, i + 1]) : null;
  const replace = (regex, convert) => {
    if (!offsets) {
      safe = safe.replace(regex, convert);
      return;
    }
    const next = [];
    let cursor = 0;
    safe = safe.replace(regex, (...args) => {
      const match = args[0];
      const start = args[args.length - 2];
      const end = start + match.length;
      const replacement = convert(...args);
      next.push(...offsets.slice(cursor, start));
      if (replacement === match) next.push(...offsets.slice(start, end));
      else {
        const span = [offsets[start][0], offsets[end - 1][1]];
        for (let n = 0; n < String(replacement).length; n += 1) next.push(span);
      }
      cursor = end;
      return replacement;
    });
    next.push(...offsets.slice(cursor));
    offsets = next;
  };
  const placeholders = [];
  const protect = (regex) => replace(regex, (match) => {
    placeholders.push(match);
    return `__PH_${placeholders.length - 1}__`;
  });

  replace(/\d{1,3}(?:[,，]\d{3})+(?![\d])/g, (match) => match.replace(/[,，]/g, ""));
  protect(new RegExp(DATE_TOKEN_SOURCE, "g"));
  protect(TIME_OR_SPEC_REGEX);
  protect(QUANTITY_EXPR_REGEX);

  // 1. 阿拉伯数字 + 块/元/圆 + 半，如 15块半 -> 15.5元
  replace(/(\d+)(?:块|元|圆)半/g, (_, a) => `${a}.5元`);

  // 2. 阿拉伯数字 + 块/元/圆 + 角/毛 + 分，如 16块4毛5分 -> 16.45元
  replace(/(\d+)(?:块|元|圆)(\d)(?:毛|角)(\d)分?/g, (_, a, b, c) => `${a}.${b}${c}元`);

  replace(new RegExp(`(\\d+)(?:块|元|圆)[零〇](${CN_DIGIT_CLASS})分?`, "g"),
    (_, yuan, fen) => `${yuan}.0${CN_DIGITS[fen]}元`);

  // 3. 阿拉伯数字 + 块/元/圆 + 角/毛，如 33块9 / 12块5毛 -> 33.9元
  replace(/(\d+)(?:块|元|圆)(\d{1,2})(?:毛|角)?/g, (_, a, b) => `${a}.${b}元`);

  // 4. 中文数字 + 块/元/圆 + 半，如 十五块半 -> 15.5元
  replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)半`, "g"),
    (match, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : `${val}.5元`;
    }
  );

  // 5. 中文数字 + 块/元/圆 + 零 + 中文分，如 十六块零五 -> 16.05元
  replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)[零〇](${CN_DIGIT_CLASS})分?`, "g"),
    (match, intPart, fenPart) => {
      const val = parseChineseInteger(intPart);
      const fen = CN_DIGITS[fenPart];
      if (val === null || fen === undefined) return match;
      return `${val}.0${fen}元`;
    }
  );

  // 6. 中文数字 + 块/元/圆 + 中文角 + 中文分，如 十六块四毛五 -> 16.45元
  replace(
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
  replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?:块|元|圆)(${CN_DIGIT_CLASS})(?:毛|角)?`, "g"),
    (match, intPart, decPart) => {
      const val = parseChineseInteger(intPart);
      const dec = CN_DIGITS[decPart];
      if (val === null || dec === undefined) return match;
      return `${val}.${dec}元`;
    }
  );

  // 8. 纯中文数字 + 块/元/圆（无小数），如 两百零八元 / 两百五块 / 八千五百元
  replace(
    new RegExp(`(${CN_CHAR_CLASS}+)(?=\\s*(?:元|块钱|块|圆))`, "g"),
    (match, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : String(val);
    }
  );

  // 独立的角/毛与分，合并后只留一个金额。
  replace(
    new RegExp(`(?<![\\d${CN_CHAR_CLASS.slice(1, -1)}])(\\d|${CN_DIGIT_CLASS})(?:毛|角)(?:(\\d|${CN_DIGIT_CLASS})分?)?`, "g"),
    (_, jiaoPart, fenPart) => `0.${CN_DIGITS[jiaoPart] ?? Number(jiaoPart)}${fenPart ? (CN_DIGITS[fenPart] ?? Number(fenPart)) : ""}元`
  );
  replace(
    new RegExp(`(?<![\\d${CN_CHAR_CLASS.slice(1, -1)}])(\\d|${CN_DIGIT_CLASS})分(?!钟)`, "g"),
    (_, fenPart) => `0.0${CN_DIGITS[fenPart] ?? Number(fenPart)}元`
  );

  // 10. 支付/汇总/收入动词后紧跟裸中文数字（不含“买了”，避免误伤“买了三瓶”）
  replace(
    new RegExp(`(${PAYMENT_VERBS_ALT})(${CN_CHAR_CLASS}+)(?!\\s*(?:${CLASSIFIER_ALT}))`, "g"),
    (match, verb, intPart) => {
      const val = parseChineseInteger(intPart);
      return val === null ? match : `${verb}${val}元`;
    }
  );

  // 还原所有受保护片段
  replace(/__PH_(\d+)__/g, (_, i) => placeholders[Number(i)] || "");
  if (trace) trace.offsets = offsets;
  return safe;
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
  collect(new RegExp(DATE_TOKEN_SOURCE, "g"));
  collect(/\d{4}年/g);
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
  const regex = /([¥￥$＄€£-])?\s*((?:\d+(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d+)?)\s*(美元|美金|港元|港币|欧元|日元|日圆|英镑|澳元|加元|泰铢|块钱|元|块|圆)?/g;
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
    const cents = Math.round(val * 100);
    const invalid = /[^¥￥]/.test(prefix) || Boolean(suffix && !/^(?:块钱|元|块|圆)$/.test(suffix))
      || /[Ee]/.test(numStr) || /^\.\s*(?:元|块)/.test(text.slice(numEnd))
      || !Number.isFinite(val) || val <= 0 || val > 99999999 || /\.\d{3}/.test(numStr);
    const roles = [...text.slice(0, fullStart).matchAll(AMOUNT_ROLE_REGEX)];
    const lastRole = roles[roles.length - 1];
    const role = lastRole && text.slice(lastRole.index + lastRole[0].length, fullStart).length <= 8
      && !/[0-9，,。；;\n]/.test(text.slice(lastRole.index + lastRole[0].length, fullStart))
      ? lastRole[0]
      : "";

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
      cents,
      invalid,
      role,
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
  `(?:花了|花费|消费了|消费|付了|支付了|支出了|支出|吃了|喝了|用了|给了|刷了|买了|收了|收到|扣了|要了|进账|赚了|发了|一共|总共|合计|总计|共|大概|大约|差不多|左右|整|才|只要|多|用|通过|从|刷卡|支付|付款|收款|付|${ACCOUNT_STRIP_ALT})`,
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
    if (ADJUSTMENT_START.test(part) || (!prevHasAmt && isAmountContinuationClause(part)) ||
        (prevHasAmt && !TOTAL_START.test(part) && SETTLEMENT_REPEAT.test(part) && isAmountContinuationClause(part))) {
      merged[merged.length - 1] = prevHasAmt ? `${prev}，${part}` : `${prev} ${part}`;
      continue;
    }
    // 情况 2：前半段无金额，后半段带“一共/总共/合计”（如“买了苹果，香蕉一共30元”）-> 合并
    if (!prevHasAmt && /(?:一共|总共|共计|总计|合计|共[花付])/.test(part)) {
      merged[merged.length - 1] = `${prev}，${part}`;
      continue;
    }
    // 情况 3：后半段既没有金额也没有新时间/餐次引导（如“，微信支付”“，招行”）-> 合并
    if (!partHasAmt && !hasTimeOrMealStarter(part) && !NEW_TRADE_START.test(part)) {
      merged[merged.length - 1] = `${prev}，${part}`;
      continue;
    }
    merged.push(part);
  }
  return merged;
}

function splitUnpunctuatedClause(clause) {
  const candidates = findAmountCandidates(clause);
  const total = candidates.find((candidate) => TOTAL_START.test(candidate.role));
  if (total && candidates.filter((candidate) => candidate.end <= total.start && !candidate.role).length >= 2) {
    const totalOffset = clause.lastIndexOf(total.role, total.start);
    if (totalOffset > 0) {
      return [...splitUnpunctuatedClause(clause.slice(0, totalOffset).trim()), clause.slice(totalOffset)];
    }
  }
  if (candidates.length < 2 || candidates.some((candidate) => candidate.role || candidate.invalid)
      || /(?:或|还是|二选一|不确定)\s*[¥￥\d]/.test(clause)
      || /亿/.test(clause)
      || /[，,]/.test(clause)) return [clause];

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
function splitVoiceClauses(rawText, withSources = false) {
  const raw = String(rawText || "").trim();
  const trace = withSources ? {} : null;
  const normalized = normalizeChineseNumbers(raw, trace);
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
        (ADJUSTMENT_START.test(part) ||
          (findAmountCandidates(mergedPunct[mergedPunct.length - 1]).length === 0 &&
          isAmountContinuationClause(part)))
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
    if (new RegExp(AMOUNT_ROLE_REGEX.source).test(clause)) {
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
    if (finalClauses.length && ADJUSTMENT_START.test(clause)) {
      finalClauses[finalClauses.length - 1] += `，${clause}`;
    } else {
      finalClauses.push(...splitUnpunctuatedClause(clause));
    }
  }

  if (!withSources) return finalClauses;
  let cursor = 0;
  return finalClauses.map((clause) => {
    let sourceStart = null;
    let sourceEnd = null;
    for (const part of clause.split(/[，,。；;\s]+/).filter(Boolean)) {
      const index = normalized.indexOf(part, cursor);
      if (index < 0) continue;
      cursor = index + part.length;
      sourceStart ??= trace.offsets[index][0];
      sourceEnd = trace.offsets[cursor - 1][1];
    }
    return { clause, sourceText: sourceStart === null ? clause : raw.slice(sourceStart, sourceEnd) };
  });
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
  let date = inheritedYmd;
  let working = clause;
  const relativeOffsets = {
    大前天: -3, 前天: -2, 昨天: -1, 昨晚: -1, 昨早: -1,
    今天: 0, 今早: 0, 今晚: 0, 明天: 1, 明早: 1, 明晚: 1, 后天: 2, 大后天: 3,
  };
  const dateMatcher = new RegExp(
    `(?:大前天|前天|昨天|昨晚|昨早|今天|今早|今晚|明天|明早|明晚|大后天|后天|${DATE_TOKEN_SOURCE})`, "g"
  );
  const matches = [...clause.matchAll(dateMatcher)];
  if (matches.length > 1 || /(?:之前|以后|前后|前几天|几天前|记不得哪天)/.test(clause)) {
    date = "";
  } else if (matches.length) {
    const token = matches[0][0];
    const convert = (value) => /^\d+$/.test(value) ? Number(value) : parseChineseInteger(value);
    const weekday = token.match(/^(上上|上|本|这|下下|下)?(?:周|星期|礼拜)([一二三四五六日天])$/);
    const numeric = token.match(new RegExp(
      `^(?:(\\d{4}|${CN_CHAR_CLASS}{4})年)?(${CN_CHAR_CLASS}{1,3}|\\d{1,2})月(${CN_CHAR_CLASS}{1,3}|\\d{1,2})[日号]$`
    )) || token.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (relativeOffsets[token] !== undefined) {
      date = shiftDateYMD(baseYmd, relativeOffsets[token]);
    } else if (weekday) {
      const currentDay = (new Date(`${baseYmd}T00:00:00Z`).getUTCDay() + 6) % 7;
      const targetDay = "一二三四五六日".indexOf(weekday[2] === "天" ? "日" : weekday[2]);
      const week = { 上上: -2, 上: -1, 本: 0, 这: 0, 下: 1, 下下: 2 }[weekday[1]] || 0;
      date = shiftDateYMD(baseYmd, week * 7 + targetDay - currentDay);
    } else if (numeric) {
      const yearHint = clause.slice(0, matches[0].index).match(/(今年|去年|前年)\s*$/);
      const yearOffset = yearHint ? { 今年: 0, 去年: -1, 前年: -2 }[yearHint[1]] : 0;
      const year = numeric[1] ? convert(numeric[1]) : Number(baseYmd.slice(0, 4)) + yearOffset;
      const month = convert(numeric[2]);
      const day = convert(numeric[3]);
      const candidate = new Date(Date.UTC(year, month - 1, day));
      date = candidate.getUTCFullYear() === year && candidate.getUTCMonth() + 1 === month
        && candidate.getUTCDate() === day
        ? candidate.toISOString().slice(0, 10)
        : "";
    } else {
      date = "";
    }
    working = working.replace(token, ({ 昨晚: "晚上", 昨早: "早上", 今早: "早上", 今晚: "晚上" })[token] || "");
  } else if (/去年|前年|今年|上个?月|这个?月|下个?月|周末|上周|上星期|下周|\d{4}年/.test(clause)) {
    date = "";
  }
  if (date > baseYmd) date = "";
  let dateLabel = date;
  if (date === baseYmd) dateLabel = "今天";
  else if (date === shiftDateYMD(baseYmd, -1)) dateLabel = "昨天";
  else if (date === shiftDateYMD(baseYmd, -2)) dateLabel = "前天";
  return { date, dateLabel, working };
}

const BANK_NAMES = {
  招行: "招商", 工行: "工商", 建行: "建设", 农行: "农业", 中行: "中国银行",
  交行: "交通银行", 邮储: "邮储", 平安银行: "平安", 浦发: "浦发",
};
const ACCOUNT_ALIASES = [...new Set(ACCOUNT_ALIAS_MAP.flatMap((group) => group.aliases))]
  .sort((a, b) => b.length - a.length);

function matchAccount(working, accounts = []) {
  const usable = Array.isArray(accounts) ? accounts.filter((a) => a && a.id && a.name) : [];
  const tokens = [...new Set([...usable.map((acc) => acc.name), ...ACCOUNT_ALIASES])]
    .filter((name) => name && name.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (!tokens.length) return { accountObj: null, working };
  const regex = new RegExp(tokens.map(escapeRegExp).join("|"), "g");
  let unresolved = false;
  const selected = new Map();
  let mentioned = false;
  const remaining = working.replace(regex, (token, index) => {
    const before = working.slice(0, index);
    const after = working.slice(index + token.length);
    // “微信读书会员”等商品名称和还款的目标账户不是付款账户。
    if (/还(?:自己的)?\s*$/.test(before) || /^(?:读书|会员|好友|群|小程序)/.test(after)) return token;
    mentioned = true;
    const bank = BANK_NAMES[token];
    let candidates = usable.filter((acc) => acc.name === token);
    if (!candidates.length) {
      if (bank) candidates = usable.filter((acc) => acc.name.includes(bank) || acc.name.includes(token));
      else if (token === "银行卡") candidates = usable.filter((acc) => /银行|储蓄卡|借记卡/.test(acc.name) && !/信用卡/.test(acc.name));
      else if (/^微信|^零钱$/.test(token)) candidates = usable.filter((acc) => /微信|微信零钱/.test(acc.name));
      else candidates = usable.filter((acc) => acc.name.includes(token));
    }
    if (candidates.length === 1) {
      const account = candidates[0];
      selected.set(`${account.scope || ""}:${account.id}`, account);
    } else {
      unresolved = true;
    }
    return "";
  });
  const accountObj = mentioned && !unresolved && selected.size === 1 ? selected.values().next().value : null;
  return { accountObj, working: remaining.replace(/(?:用|通过|从)\s*(?=支付|付款|付了|付的|收款|$)/g, "").trim(),
    unresolved: mentioned && !accountObj };
}

function getTransactionNotice(text) {
  const transfer = /(?:自己|本人|我的).{0,14}(?:转到|转入|转出)|(?:转回|转给|转到|转入)(?:我)?(?:自己|本人|我的)|(?:从|用).{1,18}(?:转到|转入|转至|转给自己|还自己的?信用卡|还信用卡|还花呗)|账户间(?:转账|划转)|(?:微信|支付宝|银行卡|信用卡|零钱|储蓄卡).{0,8}(?:转到|转入|转至|转出)/;
  if (transfer.test(text)) return "TRANSFER_UNSUPPORTED";
  if (/(?:没|未)(?:有)?(?:花钱|花费|花了?[\d¥]|付了?[\d¥]|扣款|支付|付款|到账|收到|退款)|(?:已|被)?取消(?:了)?|退款中|(?:准备|打算|预计)(?:要)?(?:买|付|花)|(?:计划|预计).{0,10}(?:收入|支出)|(?:等|待|未)(?:待?退款.{0,20})?到账/.test(text)) return "NOT_COMPLETED";
  return "";
}

function detectRecordType(working) {
  if (EXPENSE_OVERRIDE_KEYWORDS.some((kw) => working.includes(kw)) ||
      /垫付|等报销|待报销|需要报销/.test(working)) {
    return { type: "expense", ambiguous: false };
  }
  const wantsIncome = INCOME_TRIGGER_KEYWORDS.some((kw) => working.includes(kw));
  const ambiguous = /收到(?:了)?[^，,。；;\d¥]{0,8}(?:发票|账单|短信|通知|订单)|发工资给|(?:转账|转了|转出|转入)(?!收入)|借钱|(?:预付|应收|应付)/.test(working)
    || (/退款|报销/.test(working) && !/到账|进账|收到|退回|报销款|退款收入/.test(working))
    || (wantsIncome && /购买|买了|实付|实际支付|支出|花了/.test(working));
  return { type: wantsIncome ? "income" : "expense", ambiguous };
}

function amountChoices(working) {
  const candidates = findAmountCandidates(working);
  const correction = candidates.filter((c) => /不对|应该是|更正为|改成/.test(c.role));
  const paid = candidates.filter((c) => /实付|实际支付|实际花了|实收|实际收到|到手/.test(c.role));
  const plain = candidates.filter((c) => !c.role);
  const totals = candidates.filter((c) => TOTAL_START.test(c.role));
  const explicit = correction.length ? correction.slice(-1) : paid;
  const eligible = explicit.length ? explicit : plain.length ? plain : totals;
  const top = [...eligible].sort((a, b) => b.score - a.score)[0];
  const issues = [];
  const repeatedSettlement = eligible.length === 2 && !explicit.length &&
    eligible.every((candidate) => !candidate.invalid && candidate.cents === top.cents) &&
    SETTLEMENT_REPEAT.test(working.slice(eligible[0].end, eligible[1].start)) &&
    /[，,]/.test(working.slice(eligible[0].end, eligible[1].start));
  if ((top && top.invalid) || /[亿億](?:[元块圆\d一二两三四五六七八九十百千万]|$)/.test(working)) {
    issues.push("INVALID_AMOUNT");
  }
  if ((eligible.length > 1 && !repeatedSettlement) || (top && APPROXIMATE.test(working))) issues.push("AMBIGUOUS_AMOUNT");
  if (!top && candidates.some((c) => /单价|^每/.test(c.role))) issues.push("UNIT_PRICE_ONLY");
  if (!explicit.length && plain.length && totals.some((c) => c.invalid || c.cents !== top.cents)) {
    issues.push("TOTAL_MISMATCH");
  }
  return { candidates, top, issues };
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
function parseVoiceTranscript(rawText, options = {}) {
  const raw = String(rawText || "").trim();
  if (raw.length > 400) return { drafts: [], notices: [{ code: "TRANSCRIPT_LIMIT" }] };
  const baseDate = options.baseDate || getDefaultBeijingToday();
  let inheritedDate = baseDate;
  const drafts = [];
  const notices = [];
  let totalStart = 0;
  let totalScopeIncomplete = false;

  for (const { clause, sourceText } of splitVoiceClauses(raw, true)) {
    if (TOTAL_START.test(clause) && drafts.length > totalStart) {
      const total = amountChoices(clause).top;
      const group = drafts.slice(totalStart);
      const comparable = !totalScopeIncomplete && group.every((row) => row.amountCents > 0 && row.type === group[0].type);
      const sum = group.reduce((cents, row) => cents + row.amountCents, 0);
      if (!total || total.invalid || !comparable || total.cents !== sum) {
        group.forEach((row) => {
          if (!row.issues.includes("TOTAL_MISMATCH")) row.issues.push("TOTAL_MISMATCH");
          row.totalSourceText = sourceText;
        });
      }
      totalStart = drafts.length;
      totalScopeIncomplete = false;
      continue;
    }
    const dateInfo = resolveDateInClause(clause, baseDate, inheritedDate);
    inheritedDate = dateInfo.date;
    const notice = getTransactionNotice(dateInfo.working);
    if (notice) {
      notices.push({ code: notice, sourceText });
      totalScopeIncomplete = true;
      continue;
    }
    const { type, ambiguous } = detectRecordType(dateInfo.working);
    const account = matchAccount(dateInfo.working, options.accounts || []);
    let working = account.working;
    const { top, candidates, issues } = amountChoices(working);
    if (TOTAL_START.test(clause)) issues.push("AMBIGUOUS_AMOUNT");
    const amountCents = top && !issues.includes("INVALID_AMOUNT") ? top.cents : 0;
    for (const candidate of [...candidates].reverse()) {
      working = `${working.slice(0, candidate.start)} ${working.slice(candidate.end)}`;
    }
    working = working.replace(AMOUNT_ROLE_REGEX, "");
    const catPool = type === "income" ? options.incomeCategories : options.expenseCategories;
    const { category, fallback, weakFallback } = matchCategory(working, type, catPool, options.userCategoryMemory);
    const categoryName = category.name || (type === "income" ? "其它" : "其他");
    const note = refineNote(working, categoryName);

    if (!amountCents && !issues.includes("INVALID_AMOUNT")) issues.push("MISSING_AMOUNT");
    if (ambiguous) issues.push("AMBIGUOUS_TYPE");
    if (!dateInfo.date) issues.push("INVALID_DATE");
    if (account.unresolved) issues.push("ACCOUNT_UNRESOLVED");
    if (fallback || weakFallback) issues.push("CATEGORY_FALLBACK");

    const accountObj = account.accountObj;
    drafts.push({
      localId: `voice_${drafts.length}_${Date.now()}`,
      type,
      amount: amountCents ? String(amountCents / 100) : "",
      amountCents,
      categoryId: category._id || category.id || "",
      categoryName,
      categoryLabel: categoryName,
      categoryIcon: category.icon || "price-tag-3-line",
      categoryIconPath: category.iconPath || "",
      categoryFamily: category.family || "stone",
      parentCategory: category.parentCategory || "",
      parentIcon: category.parentIcon || "",
      categoryFallback: fallback || weakFallback,
      account: accountObj ? accountObj.name : "",
      accountId: accountObj ? accountObj.id : "",
      accountScope: accountObj ? accountObj.scope || "personal" : "",
      accountIcon: accountObj ? accountObj.iconPath || "" : "",
      date: dateInfo.date,
      dateLabel: dateInfo.dateLabel,
      note,
      missingAmount: !amountCents,
      sourceText,
      issues,
    });
  }
  return { drafts, notices };
}

function parseVoiceRecords(rawText, options) {
  return parseVoiceTranscript(rawText, options).drafts;
}

module.exports = {
  parseChineseInteger,
  normalizeChineseNumbers,
  splitVoiceClauses,
  parseVoiceRecords,
  parseVoiceTranscript,
};
