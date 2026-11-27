/**
 * 顶部 Tab 跟手横滑切换公共配置、决策工具与过渡调度器
 */

const TAB_SWIPE_THRESHOLD_PX = 96;
const TAB_SWIPE_THRESHOLD_RATIO = 0.24;
const TAB_SWIPE_MIN_THRESHOLD_PX = 84;
const TAB_SWIPE_MAX_THRESHOLD_PX = 112;
const TAB_SWIPE_LOCK_MIN_DX_PX = 10;
const TAB_SWIPE_LOCK_AXIS_RATIO = 1.25;
const TAB_SWIPE_FLICK_MIN_DX_PX = 32;
const TAB_SWIPE_FLICK_MIN_VELOCITY = 0.28;
const TAB_SWIPE_FLICK_MAX_DURATION_MS = 320;
const TAB_SWIPE_EDGE_DAMPING = 0.25;
const TAB_SWIPE_MAX_EDGE_OFFSET_PX = 48;
const TAB_SWIPE_EXIT_MS = 140;
const TAB_SWIPE_ENTER_MS = 240;

function clamp(val, min, max) {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

/**
 * 按视口宽度计算跟手横滑切换阈值（约 24% 屏宽，钳位在 84px ~ 112px）
 */
function computeTabSwipeThreshold(windowWidth) {
  let width = Number(windowWidth);
  if (!Number.isFinite(width) || width <= 0) {
    try {
      if (typeof wx !== "undefined") {
        const info = typeof wx.getWindowInfo === "function"
          ? wx.getWindowInfo()
          : (typeof wx.getSystemInfoSync === "function" ? wx.getSystemInfoSync() : null);
        if (info && Number(info.windowWidth) > 0) {
          width = Number(info.windowWidth);
        }
      }
    } catch (_) {}
  }
  if (!Number.isFinite(width) || width <= 0) {
    return TAB_SWIPE_THRESHOLD_PX;
  }
  return clamp(
    Math.round(width * TAB_SWIPE_THRESHOLD_RATIO),
    TAB_SWIPE_MIN_THRESHOLD_PX,
    TAB_SWIPE_MAX_THRESHOLD_PX
  );
}

/**
 * 越过切换阈值时的轻微触感反馈
 */
function triggerTabSwipeThresholdHaptic() {
  try {
    if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
      wx.vibrateShort({ type: "light" });
    }
  } catch (_) {}
}

/**
 * 纯函数：根据位移、耗时与当前 Tab 索引判定锁定方向、阻尼偏移与是否触发切换
 * 支持“距离阈值 + 快速轻扫（flick）”双触发机制。
 */
function resolveTabSwipeDecision({
  dx = 0,
  dy = 0,
  durationMs = 0,
  currentIndex = 0,
  tabCount = 2,
  threshold = TAB_SWIPE_THRESHOLD_PX,
  lockMinDx = TAB_SWIPE_LOCK_MIN_DX_PX,
  lockAxisRatio = TAB_SWIPE_LOCK_AXIS_RATIO,
  flickMinDx = TAB_SWIPE_FLICK_MIN_DX_PX,
  flickMinVelocity = TAB_SWIPE_FLICK_MIN_VELOCITY,
  flickMaxDurationMs = TAB_SWIPE_FLICK_MAX_DURATION_MS,
  edgeDamping = TAB_SWIPE_EDGE_DAMPING,
  maxEdgeOffset = TAB_SWIPE_MAX_EDGE_OFFSET_PX,
  disabled = false,
  cancelled = false,
} = {}) {
  const safeIndex = Math.max(0, Number(currentIndex) || 0);
  const safeCount = Math.max(1, Number(tabCount) || 1);
  const safeThreshold = Math.max(1, Number(threshold) || TAB_SWIPE_THRESHOLD_PX);
  const numDx = Number(dx) || 0;
  const numDy = Number(dy) || 0;
  const safeDurationMs = Math.max(0, Number(durationMs) || 0);
  const absDx = Math.abs(numDx);
  const absDy = Math.abs(numDy);

  if (disabled || safeCount <= 1) {
    return {
      lockedAxis: "",
      shouldSwitch: false,
      direction: 0,
      targetIndex: safeIndex,
      isBoundary: false,
      visualOffsetX: 0,
      effectiveDx: 0,
      isFlick: false,
      velocity: 0,
    };
  }

  let lockedAxis = "";
  if (absDx > lockMinDx && absDx > absDy * lockAxisRatio) {
    lockedAxis = "horizontal";
  } else if (absDy > lockMinDx && absDy >= absDx) {
    lockedAxis = "vertical";
  }

  if (lockedAxis !== "horizontal") {
    return {
      lockedAxis,
      shouldSwitch: false,
      direction: 0,
      targetIndex: safeIndex,
      isBoundary: false,
      visualOffsetX: 0,
      effectiveDx: 0,
      isFlick: false,
      velocity: 0,
    };
  }

  const effectiveDx = numDx > 0
    ? Math.max(0, numDx - lockMinDx)
    : Math.min(0, numDx + lockMinDx);
  const atLeftEdge = effectiveDx > 0 && safeIndex <= 0;
  const atRightEdge = effectiveDx < 0 && safeIndex >= safeCount - 1;
  const isBoundary = atLeftEdge || atRightEdge;
  const visualOffsetX = isBoundary
    ? clamp(effectiveDx * edgeDamping, -maxEdgeOffset, maxEdgeOffset)
    : effectiveDx;

  const absEffective = Math.abs(effectiveDx);
  const velocity = safeDurationMs > 0 ? absEffective / safeDurationMs : 0;
  const isFlick =
    safeDurationMs > 0 &&
    safeDurationMs <= flickMaxDurationMs &&
    absEffective >= flickMinDx &&
    velocity >= flickMinVelocity;
  const isDistanceMet = absEffective >= safeThreshold;

  const direction = effectiveDx < 0 ? 1 : -1;
  const targetIndex = safeIndex + direction;
  const canSwitch =
    !cancelled &&
    !isBoundary &&
    (isDistanceMet || isFlick) &&
    targetIndex >= 0 &&
    targetIndex < safeCount;

  return {
    lockedAxis,
    shouldSwitch: canSwitch,
    direction: canSwitch ? direction : 0,
    targetIndex: canSwitch ? targetIndex : safeIndex,
    isBoundary,
    visualOffsetX,
    effectiveDx,
    isFlick,
    velocity,
  };
}

function clearTabSwipeTimers(page) {
  if (!page) return;
  page._tabSwipeSeq = (page._tabSwipeSeq || 0) + 1;
  if (page._tabSwipeExitTimer) {
    clearTimeout(page._tabSwipeExitTimer);
    page._tabSwipeExitTimer = null;
  }
  if (page._tabSwipeSettleTimer) {
    clearTimeout(page._tabSwipeSettleTimer);
    page._tabSwipeSettleTimer = null;
  }
}

/**
 * 协调 WXS 滑出/切入过渡与页面 Tab 数据切换
 */
function runTabSwipeTransition(page, { direction = 1, animated = true, applySwitch, onSettled } = {}) {
  if (!page || typeof applySwitch !== "function") return;

  clearTabSwipeTimers(page);
  const seq = page._tabSwipeSeq;
  const dir = Number(direction) < 0 ? -1 : 1;

  if (!animated) {
    applySwitch();
    if (typeof page.setData === "function") {
      page.setData({ tabSwipeSignal: `reset:${seq}` });
    }
    if (typeof onSettled === "function") {
      onSettled();
    }
    return;
  }

  page._tabSwipeExitTimer = setTimeout(() => {
    page._tabSwipeExitTimer = null;
    if (seq !== page._tabSwipeSeq || page._unloaded) return;

    applySwitch();
    if (typeof page.setData === "function") {
      page.setData({ tabSwipeSignal: `enter:${seq}:${dir}` });
    }

    page._tabSwipeSettleTimer = setTimeout(() => {
      page._tabSwipeSettleTimer = null;
      if (seq !== page._tabSwipeSeq || page._unloaded) return;
      if (typeof page.setData === "function") {
        page.setData({ tabSwipeSignal: `reset:${seq}` });
      }
      if (typeof onSettled === "function") {
        onSettled();
      }
    }, TAB_SWIPE_ENTER_MS + 30);
  }, TAB_SWIPE_EXIT_MS);
}

module.exports = {
  TAB_SWIPE_THRESHOLD_PX,
  TAB_SWIPE_THRESHOLD_RATIO,
  TAB_SWIPE_MIN_THRESHOLD_PX,
  TAB_SWIPE_MAX_THRESHOLD_PX,
  TAB_SWIPE_LOCK_MIN_DX_PX,
  TAB_SWIPE_LOCK_AXIS_RATIO,
  TAB_SWIPE_FLICK_MIN_DX_PX,
  TAB_SWIPE_FLICK_MIN_VELOCITY,
  TAB_SWIPE_FLICK_MAX_DURATION_MS,
  TAB_SWIPE_EDGE_DAMPING,
  TAB_SWIPE_MAX_EDGE_OFFSET_PX,
  TAB_SWIPE_EXIT_MS,
  TAB_SWIPE_ENTER_MS,
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  resolveTabSwipeDecision,
  clearTabSwipeTimers,
  runTabSwipeTransition,
};
