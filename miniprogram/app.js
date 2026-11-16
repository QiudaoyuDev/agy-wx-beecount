/**
 * 悦记 - 主应用入口 (app.js)
 */
const { callCloud } = require("./utils/cloud");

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

    // 3. 自动触发登录与小家账本同步
    this.autoLogin();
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
  async autoLogin() {
    try {
      const data = await callCloud("auth/login", {}, { showError: false });
      console.log("[悦记] autoLogin success:", data);

      this.globalData.openid = data.openid || "";
      this.globalData.user = data.user || null;
      this.globalData.currentLedger = data.currentLedger || null;
      this.globalData.stats = data.stats || null;
      this.globalData.isLoggedIn = true;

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
        user: { nickName: "记账小蜜蜂", userNo: "0001" },
        currentLedger: { name: "日常账本", _id: "" },
        stats: { recordCount: 0, ledgerCount: 1 },
      };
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
