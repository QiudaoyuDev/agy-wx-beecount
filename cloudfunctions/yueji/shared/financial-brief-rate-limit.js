const BRIEF_RATE_LIMIT_PER_MINUTE = 5;
const BRIEF_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const BRIEF_RATE_LIMIT_PER_DAY = 100;

const AI_RECORD_RATE_LIMIT_PER_MINUTE = 5;
const AI_RECORD_RATE_LIMIT_PER_DAY = 50;

function createRateLimitError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isNotFoundError(err) {
  const text = (err && (err.errMsg || err.message)) || "";
  return /document[^\n]*(?:does not exist|not found|not exist)/i.test(text);
}

async function readRateLimitDoc(ref) {
  try {
    return (await ref.get()).data || null;
  } catch (err) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

function evaluateRateLimit(doc, {
  nowMs = Date.now(),
  today = "",
  perMinute = BRIEF_RATE_LIMIT_PER_MINUTE,
  windowMs = BRIEF_RATE_LIMIT_WINDOW_MS,
  perDay = BRIEF_RATE_LIMIT_PER_DAY,
  minuteCode = "BRIEF_RATE_LIMITED_MINUTE",
  minuteMessage = "1 分钟内最多可生成 5 次财务简报，请稍后再试",
  dayCode = "BRIEF_RATE_LIMITED_DAY",
  dayMessage = "今日已达 100 次财务简报生成上限，请明天再来",
} = {}) {
  const safeNow = Number(nowMs) || Date.now();
  const prevTimestamps = Array.isArray(doc && doc.minuteTimestamps) ? doc.minuteTimestamps : [];
  const validMinuteTimestamps = prevTimestamps
    .map((ts) => Number(ts))
    .filter((ts) => Number.isFinite(ts) && ts <= safeNow && safeNow - ts < windowMs);

  if (validMinuteTimestamps.length >= perMinute) {
    throw createRateLimitError(minuteCode, minuteMessage);
  }

  const prevDayCount = doc && doc.dayKey === today ? Number(doc.dayCount || 0) : 0;
  if (prevDayCount >= perDay) {
    throw createRateLimitError(dayCode, dayMessage);
  }

  return {
    minuteTimestamps: [...validMinuteTimestamps, safeNow],
    dayKey: today,
    dayCount: prevDayCount + 1,
    updatedAt: safeNow,
  };
}

/**
 * 纯函数评估简报生成限流状态（1 分钟 5 次、1 天 100 次）
 */
function evaluateBriefRateLimit(doc, { nowMs = Date.now(), today = "" } = {}) {
  return evaluateRateLimit(doc, {
    nowMs,
    today,
    perMinute: BRIEF_RATE_LIMIT_PER_MINUTE,
    windowMs: BRIEF_RATE_LIMIT_WINDOW_MS,
    perDay: BRIEF_RATE_LIMIT_PER_DAY,
    minuteCode: "BRIEF_RATE_LIMITED_MINUTE",
    minuteMessage: "1 分钟内最多可生成 5 次财务简报，请稍后再试",
    dayCode: "BRIEF_RATE_LIMITED_DAY",
    dayMessage: "今日已达 100 次财务简报生成上限，请明天再来",
  });
}

function evaluateReceiptRateLimit(doc, { nowMs = Date.now(), today = "" } = {}) {
  return evaluateRateLimit(doc, {
    nowMs,
    today,
    perMinute: AI_RECORD_RATE_LIMIT_PER_MINUTE,
    windowMs: BRIEF_RATE_LIMIT_WINDOW_MS,
    perDay: AI_RECORD_RATE_LIMIT_PER_DAY,
    minuteCode: "RECEIPT_RATE_LIMITED_MINUTE",
    minuteMessage: "1 分钟内最多可智能识图 5 次，请稍后再试",
    dayCode: "RECEIPT_RATE_LIMITED_DAY",
    dayMessage: "今日已达 50 次智能识图上限，请明天再来",
  });
}

function evaluateVoiceRateLimit(doc, { nowMs = Date.now(), today = "" } = {}) {
  return evaluateRateLimit(doc, {
    nowMs,
    today,
    perMinute: AI_RECORD_RATE_LIMIT_PER_MINUTE,
    windowMs: BRIEF_RATE_LIMIT_WINDOW_MS,
    perDay: AI_RECORD_RATE_LIMIT_PER_DAY,
    minuteCode: "VOICE_RATE_LIMITED_MINUTE",
    minuteMessage: "1 分钟内最多可使用 5 次 AI 语音解析，请稍后再试",
    dayCode: "VOICE_RATE_LIMITED_DAY",
    dayMessage: "今日已达 50 次 AI 语音解析上限，请明天再来",
  });
}

async function consumeRateLimit({ db, openid, docPrefix, evaluateFn, today, nowMs = Date.now() }) {
  if (!db || !openid) return null;
  const docId = `rate_limit:${docPrefix}:${openid}`;
  return db.runTransaction(async (tx) => {
    const ref = tx.collection("aiInsights").doc(docId);
    const existing = await readRateLimitDoc(ref);
    const nextState = evaluateFn(existing, { nowMs, today });
    const payload = {
      type: "rate_limit",
      openid,
      ...nextState,
    };
    if (existing) {
      await ref.update({ data: payload });
    } else {
      await ref.set({ data: payload });
    }
    return nextState;
  });
}

/**
 * 在事务内原子校验并扣减用户的简报生成配额（复用 aiInsights 集合，不新增集合）
 */
async function consumeBriefRateLimit({ db, openid, today, nowMs = Date.now() }) {
  return consumeRateLimit({
    db,
    openid,
    docPrefix: "brief",
    evaluateFn: evaluateBriefRateLimit,
    today,
    nowMs,
  });
}

async function consumeReceiptRateLimit({ db, openid, today, nowMs = Date.now() }) {
  return consumeRateLimit({
    db,
    openid,
    docPrefix: "receipt",
    evaluateFn: evaluateReceiptRateLimit,
    today,
    nowMs,
  });
}

async function consumeVoiceRateLimit({ db, openid, today, nowMs = Date.now() }) {
  return consumeRateLimit({
    db,
    openid,
    docPrefix: "voice",
    evaluateFn: evaluateVoiceRateLimit,
    today,
    nowMs,
  });
}

module.exports = {
  BRIEF_RATE_LIMIT_PER_MINUTE,
  BRIEF_RATE_LIMIT_WINDOW_MS,
  BRIEF_RATE_LIMIT_PER_DAY,
  AI_RECORD_RATE_LIMIT_PER_MINUTE,
  AI_RECORD_RATE_LIMIT_PER_DAY,
  evaluateRateLimit,
  evaluateBriefRateLimit,
  evaluateReceiptRateLimit,
  evaluateVoiceRateLimit,
  consumeBriefRateLimit,
  consumeReceiptRateLimit,
  consumeVoiceRateLimit,
};
