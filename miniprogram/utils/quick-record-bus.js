// miniprogram/utils/quick-record-bus.js
// 底部「+」多模态快捷入口与长按语音直录事件总线及纯手势工具函数

const LONG_PRESS_MS = 300;
const MIN_VOICE_HOLD_MS = 600;
const CANCEL_SWIPE_PX = 55;
const PENDING_VOICE_TTL_MS = 30000;

/**
 * 判断手势是否上滑进入取消发送区域
 * @param {number} startY
 * @param {number} currentY
 * @param {number} [threshold=CANCEL_SWIPE_PX]
 * @returns {boolean}
 */
function isCancelSwipe(startY, currentY, threshold = CANCEL_SWIPE_PX) {
  const sY = Number(startY);
  const cY = Number(currentY);
  const limit = Number(threshold);
  if (!Number.isFinite(sY) || !Number.isFinite(cY) || !Number.isFinite(limit)) {
    return false;
  }
  return (sY - cY) > limit;
}

/**
 * 一次性消费长按语音直录传入的识别文本；校验账号、账本与有效期。
 * @param {object} app
 * @param {string} openid
 * @param {string} ledgerId
 * @param {number} [now=Date.now()]
 * @returns {string}
 */
function consumePendingVoiceTranscript(app, openid, ledgerId, now = Date.now()) {
  if (!app || !app.globalData) return "";
  const pending = app.globalData.pendingVoiceTranscript;
  app.globalData.pendingVoiceTranscript = null;
  if (!pending || typeof pending !== "object") return "";

  const text = String(pending.text || "").trim();
  if (!text) return "";
  if (!openid || !ledgerId) return "";
  if (pending.openid !== openid || pending.ledgerId !== ledgerId) return "";

  const createdAt = Number(pending.createdAt);
  if (!Number.isFinite(createdAt) || now - createdAt > PENDING_VOICE_TTL_MS || now < createdAt - 5000) {
    return "";
  }
  return text.slice(0, 400);
}

const overlayListeners = new Set();
const tabBarListeners = new Set();
let menuOpenState = false;

const quickRecordBus = {
  subscribeOverlay(listener) {
    if (typeof listener !== "function") return () => {};
    overlayListeners.add(listener);
    return () => {
      overlayListeners.delete(listener);
    };
  },

  emitOverlay(type, payload = {}) {
    overlayListeners.forEach((listener) => {
      try {
        listener({ type, payload });
      } catch (err) {
        console.warn("[QuickRecordBus] overlay listener error:", err);
      }
    });
  },

  subscribeTabBar(listener) {
    if (typeof listener !== "function") return () => {};
    tabBarListeners.add(listener);
    try {
      listener({ menuOpen: menuOpenState });
    } catch (err) {
      console.warn("[QuickRecordBus] tabbar listener init error:", err);
    }
    return () => {
      tabBarListeners.delete(listener);
    };
  },

  setMenuOpen(open) {
    const next = Boolean(open);
    if (menuOpenState === next) return;
    menuOpenState = next;
    tabBarListeners.forEach((listener) => {
      try {
        listener({ menuOpen: menuOpenState });
      } catch (err) {
        console.warn("[QuickRecordBus] tabbar listener error:", err);
      }
    });
  },

  isMenuOpen() {
    return menuOpenState;
  },
};

module.exports = {
  LONG_PRESS_MS,
  MIN_VOICE_HOLD_MS,
  CANCEL_SWIPE_PX,
  PENDING_VOICE_TTL_MS,
  isCancelSwipe,
  consumePendingVoiceTranscript,
  quickRecordBus,
};
