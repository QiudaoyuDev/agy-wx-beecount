/**
 * 统一品牌 Toast 工具 (基于全局 <bee-toast> 组件)
 */

function clearToast(page) {
  if (!page) return;
  if (page._beeToastTimer) {
    clearTimeout(page._beeToastTimer);
    page._beeToastTimer = null;
  }
  if (typeof page.setData === 'function' && page.data && page.data.beeToast && page.data.beeToast.show) {
    page.setData({ 'beeToast.show': false });
  }
}

/**
 * 显示品牌 Toast
 * @param {object} page Page 或 Component 实例 (通常传 this)
 * @param {string} text 提示文案
 * @param {{ variant?: 'success'|'info'|'error', duration?: number }} [options]
 */
function showToast(page, text, options = {}) {
  const message = String(text || '');
  const variant = options.variant || 'info';
  const duration = typeof options.duration === 'number' && options.duration > 0 ? options.duration : 1800;

  if (!page || typeof page.setData !== 'function') {
    if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
      wx.showToast({
        title: message,
        icon: variant === 'success' ? 'success' : 'none',
        duration,
      });
    }
    return;
  }

  if (page._beeToastTimer) {
    clearTimeout(page._beeToastTimer);
    page._beeToastTimer = null;
  }

  page.setData({
    beeToast: {
      show: true,
      text: message,
      variant,
    },
  });

  page._beeToastTimer = setTimeout(() => {
    page._beeToastTimer = null;
    if (typeof page.setData === 'function') {
      page.setData({ 'beeToast.show': false });
    }
  }, duration);
}

module.exports = {
  showToast,
  clearToast,
};
