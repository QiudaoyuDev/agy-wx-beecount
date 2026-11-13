/**
 * 蜜蜂记账 - 云函数调用封装 (ourNest)
 */

/**
 * 调用 ourNest 统一云函数
 * @param {string} route 路由名称，如 "auth/login", "ledger/list"
 * @param {object} payload 负载数据
 * @param {object} options 附加选项 { showError: true, loadingText: "加载中..." }
 * @returns {Promise<any>}
 */
function callCloud(route, payload = {}, options = {}) {
  const { showError = true, loadingText = "" } = options;

  if (loadingText) {
    wx.showLoading({ title: loadingText, mask: true });
  }

  const requestId = "req_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: "ourNest",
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

        if (result.success) {
          resolve(result.data !== undefined ? result.data : {});
        } else {
          const code = result.code || "REQUEST_FAILED";
          const message = result.message || "请求处理失败";
          const err = new Error(message);
          err.code = code;
          console.warn(`[CloudError] ${route}:`, code, message);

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
}

module.exports = {
  callCloud,
};
