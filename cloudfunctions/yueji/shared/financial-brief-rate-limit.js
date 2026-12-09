const BRIEF_RATE_LIMIT_PER_MINUTE = 5;
const BRIEF_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const BRIEF_RATE_LIMIT_PER_DAY = 100;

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

/**
 * 纯函数评估简报生成限流状态（1 分钟 5 次、1 天 100 次）
 */
function evaluateBriefRateLimit(doc, { nowMs = Date.now(), today = "" } = {}) {
  const safeNow = Number(nowMs) || Date.now();
  const prevTimestamps = Array.isArray(doc && doc.minuteTimestamps) ? doc.minuteTimestamps : [];
  const validMinuteTimestamps = prevTimestamps
    .map((ts) => Number(ts))
    .filter((ts) => Number.isFinite(ts) && ts <= safeNow && safeNow - ts < BRIEF_RATE_LIMIT_WINDOW_MS);

  if (validMinuteTimestamps.length >= BRIEF_RATE_LIMIT_PER_MINUTE) {
    throw createRateLimitError(
      "BRIEF_RATE_LIMITED_MINUTE",
      "1 分钟内最多可生成 5 次财务简报，请稍后再试"
    );
  }

  const prevDayCount = doc && doc.dayKey === today ? Number(doc.dayCount || 0) : 0;
  if (prevDayCount >= BRIEF_RATE_LIMIT_PER_DAY) {
    throw createRateLimitError(
      "BRIEF_RATE_LIMITED_DAY",
      "今日已达 100 次财务简报生成上限，请明天再来"
    );
  }

  return {
    minuteTimestamps: [...validMinuteTimestamps, safeNow],
    dayKey: today,
    dayCount: prevDayCount + 1,
    updatedAt: safeNow,
  };
}

/**
 * 在事务内原子校验并扣减用户的简报生成配额（复用 aiInsights 集合，不新增集合）
 */
async function consumeBriefRateLimit({ db, openid, today, nowMs = Date.now() }) {
  if (!db || !openid) return null;
  const docId = `rate_limit:brief:${openid}`;
  return db.runTransaction(async (tx) => {
    const ref = tx.collection("aiInsights").doc(docId);
    const existing = await readRateLimitDoc(ref);
    const nextState = evaluateBriefRateLimit(existing, { nowMs, today });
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

module.exports = {
  BRIEF_RATE_LIMIT_PER_MINUTE,
  BRIEF_RATE_LIMIT_WINDOW_MS,
  BRIEF_RATE_LIMIT_PER_DAY,
  evaluateBriefRateLimit,
  consumeBriefRateLimit,
};
