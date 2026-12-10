/**
 * 蜜记 - 统一客户端内存 LRU 缓存、在途请求去重与读加载防闪烁工具 (utils/data-cache.js)
 *
 * 设计原则：
 * - 账号强隔离：所有缓存键强制包含 openid，避免切换账号串数据。
 * - 版本优先：与 app.js 的 Domain Revision Bus 联动，发生写操作后立即判脏。
 * - 个人/共享一致的新鲜期（staleTime）：当月 2 分钟、历史周期 10 分钟、元数据 5 分钟、资产 2 分钟。
 * - 内存有界：按命名空间做 LRU 淘汰，防止长会话内存膨胀。
 * - 纯 CommonJS、零外部依赖，便于 node:test 全量单测。
 */

const STALE_TIMES = Object.freeze({
  CURRENT_MONTH_MS: 2 * 60 * 1000,
  HISTORY_PERIOD_MS: 10 * 60 * 1000,
  META_MS: 5 * 60 * 1000,
  ASSET_MS: 2 * 60 * 1000,
  USER_MS: 2 * 60 * 1000,
});

const DEFAULT_NAMESPACE_CAPS = Object.freeze({
  dashboardMonth: 12,
  calendarMonth: 12,
  analysis: 24,
  meta: 32,
  asset: 16,
  report: 12,
});

const DEFAULT_CAP = 16;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getCurrentMonthStr(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function getCurrentYearNum(now = Date.now()) {
  return new Date(now).getFullYear();
}

function isHistoryMonth(monthStr, now = Date.now()) {
  if (typeof monthStr !== 'string' || !/^\d{4}-\d{2}$/.test(monthStr)) return false;
  return monthStr < getCurrentMonthStr(now);
}

function isHistoryYear(yearNum, now = Date.now()) {
  const num = Number(yearNum);
  if (!Number.isFinite(num)) return false;
  return num < getCurrentYearNum(now);
}

function getCurrentWeekStartStr(now = Date.now()) {
  const d = new Date(now);
  const local = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const weekday = local.getUTCDay();
  local.setUTCDate(local.getUTCDate() - ((weekday + 6) % 7));
  return local.toISOString().slice(0, 10);
}

function getPeriodStaleTimeMs({ mode = 'month', month = '', year = 0, weekStart = '', now = Date.now() } = {}) {
  if (mode === 'week') {
    const currentWeekStart = getCurrentWeekStartStr(now);
    return !weekStart || weekStart >= currentWeekStart
      ? STALE_TIMES.CURRENT_MONTH_MS
      : STALE_TIMES.HISTORY_PERIOD_MS;
  }
  if (mode === 'year') {
    return isHistoryYear(year, now) ? STALE_TIMES.HISTORY_PERIOD_MS : STALE_TIMES.CURRENT_MONTH_MS;
  }
  if (mode === 'all') {
    return STALE_TIMES.CURRENT_MONTH_MS;
  }
  return isHistoryMonth(month, now) ? STALE_TIMES.HISTORY_PERIOD_MS : STALE_TIMES.CURRENT_MONTH_MS;
}

function createDataCache(customCaps = {}) {
  const caps = { ...DEFAULT_NAMESPACE_CAPS, ...(customCaps || {}) };
  const stores = new Map();
  const inFlight = new Map();

  function getStore(namespace) {
    let store = stores.get(namespace);
    if (!store) {
      store = new Map();
      stores.set(namespace, store);
    }
    return store;
  }

  function buildFullKey(openid, key) {
    const owner = openid ? String(openid) : 'anonymous';
    return `${owner}::${String(key || '')}`;
  }

  function get(namespace, key, options = {}) {
    const {
      openid = '',
      domainRevision,
      syncRevision,
      staleTimeMs = STALE_TIMES.CURRENT_MONTH_MS,
      now = Date.now(),
    } = options;

    const store = stores.get(namespace);
    if (!store) {
      return { hit: false, fresh: false, stale: false, data: null, entry: null };
    }
    const fullKey = buildFullKey(openid, key);
    const entry = store.get(fullKey);
    if (!entry) {
      return { hit: false, fresh: false, stale: false, data: null, entry: null };
    }

    if (
      domainRevision !== undefined &&
      domainRevision !== null &&
      entry.domainRevision !== undefined &&
      entry.domainRevision !== null &&
      entry.domainRevision !== domainRevision
    ) {
      store.delete(fullKey);
      return { hit: false, fresh: false, stale: false, data: null, entry: null };
    }

    if (
      syncRevision !== undefined &&
      syncRevision !== null &&
      entry.syncRevision !== undefined &&
      entry.syncRevision !== null &&
      entry.syncRevision !== syncRevision
    ) {
      store.delete(fullKey);
      return { hit: false, fresh: false, stale: false, data: null, entry: null };
    }

    // LRU 续期：移至 Map 尾部
    store.delete(fullKey);
    store.set(fullKey, entry);

    const age = Math.max(0, now - entry.savedAt);
    const fresh = staleTimeMs > 0 && age <= staleTimeMs;
    return {
      hit: true,
      fresh,
      stale: !fresh,
      data: entry.data,
      entry,
    };
  }

  function set(namespace, key, data, options = {}) {
    const {
      openid = '',
      domainRevision = null,
      syncRevision = null,
      ledgerId = '',
      tag = '',
      now = Date.now(),
    } = options;

    const store = getStore(namespace);
    const fullKey = buildFullKey(openid, key);
    const entry = {
      key: String(key || ''),
      fullKey,
      openid: openid ? String(openid) : 'anonymous',
      ledgerId: ledgerId ? String(ledgerId) : '',
      tag: tag ? String(tag) : '',
      domainRevision,
      syncRevision,
      savedAt: now,
      data,
    };

    if (store.has(fullKey)) {
      store.delete(fullKey);
    }
    store.set(fullKey, entry);

    const cap = caps[namespace] || DEFAULT_CAP;
    while (store.size > cap) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      store.delete(oldestKey);
    }

    return entry;
  }

  function remove(namespace, key, openid = '') {
    const store = stores.get(namespace);
    if (!store) return;
    store.delete(buildFullKey(openid, key));
  }

  function invalidateNamespace(namespace, predicate) {
    const store = stores.get(namespace);
    if (!store) return;
    if (typeof predicate !== 'function') {
      store.clear();
      return;
    }
    for (const [fullKey, entry] of store.entries()) {
      if (predicate(entry)) {
        store.delete(fullKey);
      }
    }
  }

  function invalidateByLedger(ledgerId) {
    if (!ledgerId) return;
    const target = String(ledgerId);
    for (const store of stores.values()) {
      for (const [fullKey, entry] of store.entries()) {
        if (entry.ledgerId === target) {
          store.delete(fullKey);
        }
      }
    }
  }

  function invalidateByOpenid(openid) {
    if (!openid) return;
    const target = String(openid);
    for (const store of stores.values()) {
      for (const [fullKey, entry] of store.entries()) {
        if (entry.openid === target) {
          store.delete(fullKey);
        }
      }
    }
  }

  function clearAll() {
    for (const store of stores.values()) {
      store.clear();
    }
    inFlight.clear();
  }

  function dedupe(dedupeKey, fetcher) {
    const key = String(dedupeKey || '');
    if (!key || typeof fetcher !== 'function') {
      if (typeof fetcher !== 'function') return Promise.resolve(undefined);
      try {
        return Promise.resolve(fetcher());
      } catch (err) {
        return Promise.reject(err);
      }
    }
    if (inFlight.has(key)) {
      return inFlight.get(key);
    }
    let raw;
    try {
      raw = fetcher();
    } catch (err) {
      return Promise.reject(err);
    }
    const promise = (raw && typeof raw.then === 'function') ? raw : Promise.resolve(raw);
    inFlight.set(key, promise);
    const cleanup = () => {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    };
    promise.then(cleanup, cleanup);
    return promise;
  }

  function size(namespace) {
    const store = stores.get(namespace);
    return store ? store.size : 0;
  }

  return {
    get,
    set,
    remove,
    invalidateNamespace,
    invalidateByLedger,
    invalidateByOpenid,
    clearAll,
    dedupe,
    size,
  };
}

/**
 * 读请求防闪烁延迟控制器：
 * 请求若在 delayMs（默认 150ms）内完成，则跳过展示 loading/skeleton，避免一闪而过。
 */
function createDeferredLoading(onShow, delayMs = 150) {
  let timer = null;
  let shown = false;
  let active = false;

  function start() {
    cancel();
    active = true;
    shown = false;
    if (delayMs <= 0) {
      shown = true;
      if (typeof onShow === 'function') onShow();
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (!active) return;
      shown = true;
      if (typeof onShow === 'function') onShow();
    }, delayMs);
  }

  function cancel() {
    active = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function isShown() {
    return shown;
  }

  function isPending() {
    return active && timer !== null;
  }

  return {
    start,
    cancel,
    isShown,
    isPending,
  };
}

const defaultCache = createDataCache();

module.exports = {
  STALE_TIMES,
  DEFAULT_NAMESPACE_CAPS,
  isHistoryMonth,
  isHistoryYear,
  getPeriodStaleTimeMs,
  createDataCache,
  createDeferredLoading,
  dataCache: defaultCache,
};
