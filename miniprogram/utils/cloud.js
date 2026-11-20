/**
 * 蜜记 - 云函数调用封装 (yueji)
 *
 * 统一加载策略说明（与 bee-* 状态组件族配合）：
 * - 读数据首屏：页面用 bee-skeleton，请求不传 loadingText（不遮罩）。
 * - 区块/刷新：页面用 bee-loading(inline)，请求不传 loadingText。
 * - 写操作阻断：优先用 bee-loading(overlay)；若沿用原生，传 loadingText。
 * - 超时：显式传 timeoutMs；超时后本封装保证隐藏 loading，避免永久转圈。
 */

/** 建议的读请求超时（毫秒）。页面可显式传入 timeoutMs: DEFAULT_READ_TIMEOUT_MS。 */
const DEFAULT_READ_TIMEOUT_MS = 8000;

/**
 * 调用 yueji 统一云函数
 * @param {string} route 路由名称，如 "auth/login", "ledger/list"
 * @param {object} payload 负载数据
 * @param {object} options 附加选项
 *        { showError: true, loadingText: "", timeoutMs: 0 }
 *        - loadingText: 非空时显示原生 wx.showLoading(mask)，成功/失败/超时都会隐藏
 *        - timeoutMs: >0 时启用客户端超时（Promise.race，不取消云端操作）
 * @returns {Promise<any>}
 */
function callCloud(route, payload = {}, options = {}) {
  const { showError = true, loadingText = "", timeoutMs = 0 } = options;

  if (loadingText) {
    wx.showLoading({ title: loadingText, mask: true });
  }

  const requestId = "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

  let timeoutId;
  const request = new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: "yueji",
      data: {
        route,
        payload,
        requestId,
      },
      success: (res) => {
        if (loadingText) {
          wx.hideLoading();
        }

        const result = res.result;
        if (!result) {
          const err = new Error("云函数返回为空");
          if (showError) {
            wx.showToast({ title: "网络异常，请重试", icon: "none" });
          }
          reject(err);
          return;
        }

        const isSuccess = Boolean(
          result && (result.success === true || result.ok === true)
        );

        if (isSuccess) {
          resolve(result.data !== undefined ? result.data : {});
        } else {
          const code =
            (result && (result.code || (result.error && result.error.code))) ||
            "REQUEST_FAILED";
          const message =
            (result && (result.message || (result.error && result.error.message))) ||
            "请求处理失败";
          const err = new Error(message);
          err.code = code;
          console.warn(`[CloudError] ${route}:`, code, message, result);

          if (showError) {
            wx.showToast({ title: message, icon: "none", duration: 2500 });
          }
          reject(err);
        }
      },
      fail: (err) => {
        if (loadingText) {
          wx.hideLoading();
        }
        console.error(`[CloudNetworkError] ${route}:`, err);
        if (showError) {
          wx.showToast({ title: "云服务连接失败", icon: "none" });
        }
        reject(err);
      },
    });
  });
  if (!timeoutMs) return request;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new Error(`云请求超过 ${timeoutMs}ms`);
      error.code = 'CLOUD_TIMEOUT';
      reject(error);
    }, timeoutMs);
  });
  // 超时路径不经过 callFunction 的 success/fail 回调，需在此补一次隐藏，
  // 避免 loadingText 触发的原生转圈在弱网下永久停留。请求迟到时其回调内的
  // hideLoading 可能再次触达；重复 hideLoading 无副作用。
  return Promise.race([request, timeout]).finally(() => {
    clearTimeout(timeoutId);
    if (loadingText) wx.hideLoading();
  });
}

module.exports = {
  callCloud,
  DEFAULT_READ_TIMEOUT_MS,
};
