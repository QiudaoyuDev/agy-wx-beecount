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

function getBrandLoadingPage(options) {
  if (options && options.useNativeLoading) return null;
  if (typeof getCurrentPages !== "function") return null;
  try {
    const pages = getCurrentPages();
    const page = Array.isArray(pages) && pages.length > 0 ? pages[pages.length - 1] : null;
    if (!page || typeof page.$showLoading !== "function") return null;
    const supportsBrand = Boolean(
      page._brandLoadingMounted ||
      page.$supportsBrandLoading ||
      (page.data && page.data.hasGlobalLoadingOverlay === true) ||
      (options && options.useBrandOverlay === true)
    );
    return supportsBrand ? page : null;
  } catch (_) {
    return null;
  }
}

/**
 * 调用 yueji 统一云函数
 * @param {string} route 路由名称，如 "auth/login", "ledger/list"
 * @param {object} payload 负载数据
 * @param {object} options 附加选项
 *        { showError: true, loadingText: "", timeoutMs: 0 }
 *        - loadingText: 非空时显示加载态（页面已挂载品牌 overlay 时走 $showLoading，否则降级原生 wx.showLoading），成功/失败/超时都会隐藏
 *        - timeoutMs: >0 时启用客户端超时（Promise.race，不取消云端操作）
 * @returns {Promise<any>}
 */
function callCloud(route, payload = {}, options = {}) {
  const { showError = true, loadingText = "", timeoutMs = 0 } = options;

  const brandPage = loadingText ? getBrandLoadingPage(options) : null;
  let loadingToken = null;
  let loadingFinished = false;

  if (loadingText) {
    if (brandPage) {
      loadingToken = brandPage.$showLoading({
        text: loadingText,
        slowText: options.slowText || "",
        delayMs: options.loadingDelayMs,
        minDurationMs: options.loadingMinDurationMs,
      });
    } else if (typeof wx !== "undefined" && wx && typeof wx.showLoading === "function") {
      wx.showLoading({ title: loadingText, mask: true });
    }
  }

  function finishLoading() {
    if (!loadingText || loadingFinished) return;
    loadingFinished = true;
    if (brandPage && loadingToken !== null) {
      if (typeof brandPage.$hideLoading === "function") {
        brandPage.$hideLoading(loadingToken);
      }
    } else if (typeof wx !== "undefined" && wx && typeof wx.hideLoading === "function") {
      wx.hideLoading();
    }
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
        finishLoading();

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
        finishLoading();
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
  // 避免 loadingText 触发的遮罩在弱网下永久停留。finishLoading 幂等防重复隐藏。
  return Promise.race([request, timeout]).finally(() => {
    clearTimeout(timeoutId);
    finishLoading();
  });
}

module.exports = {
  callCloud,
  DEFAULT_READ_TIMEOUT_MS,
};
