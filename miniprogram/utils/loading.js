/**
 * 蜜记 - 页面级品牌加载控制器 (utils/loading.js)
 *
 * 防闪烁时序契约：
 * - delayMs（默认 200ms，传 0 立即展示）：请求在 delayMs 内结束则零闪烁不展示。
 * - minDurationMs（默认 350ms）：一旦展示至少保持 minDurationMs，避免一闪而过。
 * - slowMs（默认 3500ms）+ slowText：超过阈值仍未完成时展示安抚副文案。
 * - 并发安全：多请求共用同一浮层，按 token 管理，过期/重复 token 不会误关新请求。
 * - 生命周期清理：页面 onUnload 时调用 destroy() 清除所有定时器并重置状态。
 */

const DEFAULT_DELAY_MS = 200;
const DEFAULT_MIN_DURATION_MS = 350;
const DEFAULT_SLOW_MS = 3500;
const EMPTY_LOADING_STATE = Object.freeze({ show: false, text: '', subText: '' });

function normalizeOptions(optionsOrText) {
  if (typeof optionsOrText === 'string') {
    return {
      text: optionsOrText,
      subText: '',
      delayMs: DEFAULT_DELAY_MS,
      minDurationMs: DEFAULT_MIN_DURATION_MS,
      slowMs: DEFAULT_SLOW_MS,
      slowText: '',
    };
  }
  const opts = optionsOrText && typeof optionsOrText === 'object' ? optionsOrText : {};
  return {
    text: opts.text != null ? String(opts.text) : '',
    subText: opts.subText != null ? String(opts.subText) : '',
    delayMs: typeof opts.delayMs === 'number' && opts.delayMs >= 0 ? opts.delayMs : DEFAULT_DELAY_MS,
    minDurationMs: typeof opts.minDurationMs === 'number' && opts.minDurationMs >= 0
      ? opts.minDurationMs
      : DEFAULT_MIN_DURATION_MS,
    slowMs: typeof opts.slowMs === 'number' && opts.slowMs >= 0 ? opts.slowMs : DEFAULT_SLOW_MS,
    slowText: opts.slowText != null ? String(opts.slowText) : '',
  };
}

function createPageLoadingController(page) {
  const activeEntries = new Map();
  let nextId = 0;
  let visible = false;
  let shownAt = 0;
  let delayTimer = null;
  let hideTimer = null;
  let lastRendered = { show: false, text: '', subText: '' };

  function clearDelayTimer() {
    if (delayTimer !== null) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }
  }

  function clearHideTimer() {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function clearEntrySlowTimer(entry) {
    if (entry && entry.slowTimer !== null) {
      clearTimeout(entry.slowTimer);
      entry.slowTimer = null;
    }
  }

  function getLatestEntry() {
    let latest = null;
    for (const entry of activeEntries.values()) {
      latest = entry;
    }
    return latest;
  }

  function commitState(nextState) {
    if (
      lastRendered.show === nextState.show &&
      lastRendered.text === nextState.text &&
      lastRendered.subText === nextState.subText
    ) {
      return;
    }
    lastRendered = {
      show: nextState.show,
      text: nextState.text,
      subText: nextState.subText,
    };
    if (page && typeof page.setData === 'function') {
      page.setData({ globalLoading: { ...lastRendered } });
    }
  }

  function renderCurrentEntry() {
    const entry = getLatestEntry();
    if (!entry) return;
    if (!visible) {
      visible = true;
      shownAt = Date.now();
    }
    commitState({
      show: true,
      text: entry.text,
      subText: entry.subText,
    });
  }

  function performHideNow() {
    clearDelayTimer();
    clearHideTimer();
    visible = false;
    shownAt = 0;
    commitState(EMPTY_LOADING_STATE);
  }

  function show(optionsOrText) {
    const opts = normalizeOptions(optionsOrText);
    const token = `bee_loading_${++nextId}`;
    const entry = {
      token,
      text: opts.text,
      subText: opts.subText,
      delayMs: opts.delayMs,
      minDurationMs: opts.minDurationMs,
      slowMs: opts.slowMs,
      slowText: opts.slowText,
      slowTimer: null,
    };

    activeEntries.set(token, entry);
    clearHideTimer();

    if (entry.slowText) {
      entry.slowTimer = setTimeout(() => {
        entry.slowTimer = null;
        if (!activeEntries.has(token)) return;
        entry.subText = entry.slowText;
        if (visible && getLatestEntry() === entry) {
          commitState({
            show: true,
            text: entry.text,
            subText: entry.subText,
          });
        }
      }, entry.slowMs);
    }

    if (visible || entry.delayMs === 0) {
      clearDelayTimer();
      renderCurrentEntry();
    } else if (delayTimer === null) {
      delayTimer = setTimeout(() => {
        delayTimer = null;
        if (activeEntries.size === 0) return;
        renderCurrentEntry();
      }, entry.delayMs);
    }

    return token;
  }

  function hide(token, options) {
    if (!token || !activeEntries.has(token)) return;
    const entry = activeEntries.get(token);
    clearEntrySlowTimer(entry);
    activeEntries.delete(token);

    const immediate = Boolean(options && options.immediate);

    if (activeEntries.size > 0) {
      if (visible) {
        renderCurrentEntry();
      }
      return;
    }

    // 所有活跃请求已结束
    clearDelayTimer();

    if (!visible) {
      // 尚未达到 delayMs 就结束：零闪烁直接退出
      clearHideTimer();
      return;
    }

    if (immediate) {
      performHideNow();
      return;
    }

    const elapsed = Date.now() - shownAt;
    const remaining = Math.max(0, entry.minDurationMs - elapsed);
    if (remaining === 0) {
      performHideNow();
    } else {
      clearHideTimer();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (activeEntries.size > 0) return;
        performHideNow();
      }, remaining);
    }
  }

  function reset() {
    for (const entry of activeEntries.values()) {
      clearEntrySlowTimer(entry);
    }
    activeEntries.clear();
    performHideNow();
  }

  function destroy() {
    reset();
  }

  function getActiveCount() {
    return activeEntries.size;
  }

  return {
    show,
    hide,
    reset,
    destroy,
    getActiveCount,
  };
}

function showPageLoading(page, opts) {
  if (page && typeof page.$showLoading === 'function') {
    return page.$showLoading(opts);
  }
  const title = typeof opts === 'string'
    ? opts
    : ((opts && opts.text) || '加载中…');
  if (typeof wx !== 'undefined' && wx && typeof wx.showLoading === 'function') {
    wx.showLoading({ title, mask: true });
  }
  return { __fallbackWxLoading: true };
}

function hidePageLoading(page, token, opts) {
  if (token && typeof token === 'object' && token.__fallbackWxLoading) {
    if (typeof wx !== 'undefined' && wx && typeof wx.hideLoading === 'function') {
      wx.hideLoading();
    }
    return;
  }
  if (page && typeof page.$hideLoading === 'function') {
    page.$hideLoading(token, opts);
  }
}

module.exports = {
  DEFAULT_DELAY_MS,
  DEFAULT_MIN_DURATION_MS,
  DEFAULT_SLOW_MS,
  createPageLoadingController,
  showPageLoading,
  hidePageLoading,
};
