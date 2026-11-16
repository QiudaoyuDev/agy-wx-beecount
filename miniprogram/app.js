/**
 * 悦记 - 主应用入口 (app.js)
 */
const { callCloud } = require("./utils/cloud");
const appearance = require("./utils/appearance");

// 所有原生 Page 共用外观状态；不改变页面自己的生命周期调用。
function applyPageAppearance(page, value) {
  page.setData({ appearance: value });
  const color = value.primaryColor;
  const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
  const white = value.onPrimary ? value.onPrimary.toUpperCase() === '#FFFFFF' : (r * 299 + g * 587 + b * 114) / 1000 < 150;
  if (wx.setNavigationBarColor) wx.setNavigationBarColor({ frontColor: white ? '#ffffff' : '#000000', backgroundColor: color, fail() {} });
  if (typeof page.applyTheme === 'function') {
    page.applyTheme(value);
  } else if (appearance.applyThemeBackgrounds) {
    const isCustom = page.route === 'pages/index/index';
    appearance.applyThemeBackgrounds(value, undefined, isCustom);
  }
}
const registerPage = Page;
Page = function (options) {
  const originalShow = options.onShow;
  const originalHide = options.onHide;
  const originalUnload = options.onUnload;
  options.data = { ...(options.data || {}), appearance: appearance.getResolvedAppearance(), appearanceVisible: false };
  options.onShow = function (...args) {
    if (this._appearanceUnsubscribe) this._appearanceUnsubscribe();
    this.setData({ appearanceVisible: true });
    applyPageAppearance(this, appearance.getResolvedAppearance());
    this._appearanceUnsubscribe = appearance.subscribe(value => applyPageAppearance(this, value));
    if (originalShow) return originalShow.apply(this, args);
  };
  function detach(page) {
    if (page._appearanceUnsubscribe) page._appearanceUnsubscribe();
    page._appearanceUnsubscribe = null;
    page.setData({ appearanceVisible: false });
  }
  options.onHide = function (...args) { detach(this); if (originalHide) return originalHide.apply(this, args); };
  options.onUnload = function (...args) { detach(this); if (originalUnload) return originalUnload.apply(this, args); };
  return registerPage(options);
};

App({
  globalData: {
    openid: "",
    user: null,
    currentLedger: null,
    stats: null,
    isLoggedIn: false,
    systemInfo: null,
    navHeight: 0,
    statusBarHeight: 0,
    safeAreaInsets: {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    },
  },

  // 登录就绪回调列表（供首次进入各页面按需等待）
  loginReadyCallbacks: [],

  onLaunch(options) {
    console.log("[悦记] App onLaunch:", options);

    // 1. 初始化云开发环境
    this.initCloud();

    // 2. 初始化屏幕尺寸与安全区域适配
    this.initSystemInfo();

    // 3. 网络恢复后重新验证身份，或补传已验证账号的待同步偏好。
    if (wx.onNetworkStatusChange) wx.onNetworkStatusChange(({ isConnected }) => {
      if (!isConnected) return;
      if (this.globalData.isLoggedIn) appearance.refreshAppearance();
      else if (this._loginPromise) this._retryLoginAfterPending = true;
      else this.autoLogin();
    });
    if (wx.onThemeChange) wx.onThemeChange(() => {
      appearance.refreshAppearance();
    });
    this.autoLogin();
  },

  onShow() {
    appearance.refreshAppearance();
    // 每次进入前台最多启动一次重试；进行中的请求由 autoLogin 去重。
    if (!this.globalData.isLoggedIn && this._loginFallback && !this._loginPromise) this.autoLogin();
  },

  /**
   * 初始化微信云开发
   */
  initCloud() {
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
      return;
    }
    wx.cloud.init({
      traceUser: true,
    });
  },

  /**
   * 获取系统信息与安全区域
   */
  initSystemInfo() {
    try {
      const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const statusBarHeight = windowInfo.statusBarHeight || 20;

      // 获取胶囊按钮位置以精确计算导航栏高度
      let capsule = { top: statusBarHeight + 6, height: 32, bottom: statusBarHeight + 38 };
      if (wx.getMenuButtonBoundingClientRect) {
        try {
          capsule = wx.getMenuButtonBoundingClientRect();
        } catch (e) {
          console.warn("Failed to getMenuButtonBoundingClientRect", e);
        }
      }

      const navBarContentHeight = (capsule.top - statusBarHeight) * 2 + capsule.height;
      const navHeight = statusBarHeight + navBarContentHeight;

      const safeArea = windowInfo.safeArea || {};
      const screenHeight = windowInfo.screenHeight || 800;
      const bottomInset = safeArea.bottom ? screenHeight - safeArea.bottom : 0;

      this.globalData.systemInfo = windowInfo;
      this.globalData.statusBarHeight = statusBarHeight;
      this.globalData.navHeight = navHeight;
      this.globalData.safeAreaInsets = {
        top: statusBarHeight,
        bottom: bottomInset,
        left: safeArea.left || 0,
        right: windowInfo.screenWidth ? windowInfo.screenWidth - (safeArea.right || 0) : 0,
      };

      console.log("[悦记] Insets computed:", {
        statusBarHeight,
        navHeight,
        bottomInset,
      });
    } catch (err) {
      console.warn("[悦记] initSystemInfo error:", err);
    }
  },

  /**
   * 自动登录逻辑
   */
  autoLogin() {
    if (this._loginPromise) return this._loginPromise;
    this._loginPromise = this.performAutoLogin().finally(() => {
      this._loginPromise = null;
      if (this._retryLoginAfterPending) {
        this._retryLoginAfterPending = false;
        if (!this.globalData.isLoggedIn) this.autoLogin();
      }
    });
    return this._loginPromise;
  },

  async performAutoLogin() {
    try {
      const data = await callCloud("auth/login", {}, { showError: false });
      console.log("[悦记] autoLogin success:", data);

      this.globalData.openid = data.openid || "";
      this.globalData.user = data.user || null;
      this.globalData.currentLedger = data.currentLedger || null;
      this.globalData.stats = data.stats || null;
      this.globalData.isLoggedIn = true;
      this._loginFallback = null;
      appearance.bindUser(this.globalData.openid, data.user && data.user.appearance);
      // 登录快照可能在响应返回前已过期；绑定后异步重新读取，不阻塞登录。
      appearance.refreshAppearance();

      // 触发所有已注册的回调
      while (this.loginReadyCallbacks.length > 0) {
        const cb = this.loginReadyCallbacks.shift();
        try {
          cb(data);
        } catch (e) {
          console.error("Login callback error:", e);
        }
      }
    } catch (err) {
      console.warn("[悦记] autoLogin failed or offline:", err);
      // 容错降级：触发已注册的回调，传入离线/默认兜底数据，防止页面永久卡在 loading
      this.globalData.isLoggedIn = false;
      const fallbackData = {
        openid: "",
        isOffline: true,
        user: { nickName: "悦记用户", userNo: "0001" },
        currentLedger: { name: "日常账本", _id: "" },
        stats: { recordCount: 0, ledgerCount: 1 },
      };
      this._loginFallback = fallbackData;
      while (this.loginReadyCallbacks.length > 0) {
        const cb = this.loginReadyCallbacks.shift();
        try {
          cb(fallbackData);
        } catch (e) {
          console.error("Login callback error:", e);
        }
      }
    }
  },

  /**
   * 注册登录就绪回调
   * @param {Function} callback
   */
  whenLoginReady(callback) {
    if (this.globalData.isLoggedIn) {
      callback({
        openid: this.globalData.openid,
        user: this.globalData.user,
        currentLedger: this.globalData.currentLedger,
        stats: this.globalData.stats,
      });
    } else if (this._loginFallback) {
      callback(this._loginFallback);
    } else {
      this.loginReadyCallbacks.push(callback);
    }
  },

  /**
   * 切换当前活跃账本
   */
  setCurrentLedger(ledger) {
    this.globalData.currentLedger = ledger;
    if (ledger && ledger._id && this.globalData.user) {
      this.globalData.user.currentLedgerId = ledger._id;
    }
  },
});
