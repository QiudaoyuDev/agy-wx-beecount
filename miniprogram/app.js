/**
 * 蜜记 - 主应用入口 (app.js)
 */
const { callCloud } = require("./utils/cloud");
const appearance = require("./utils/appearance");
const { createPageLoadingController } = require("./utils/loading");
const { dataCache } = require("./utils/data-cache");
const { buildAppShareConfig } = require("./utils/share");
const { readHideAmounts, writeHideAmounts } = require("./utils/storage-migration");

// 所有原生 Page 共用外观状态；不改变页面自己的生命周期调用。
function applyPageAppearance(page, value) {
  const current = page.data.appearance;
  const nextDark = typeof value.darkMode === 'boolean' ? value.darkMode : Boolean(page.data.darkMode);
  const patch = {};
  if (!current || Object.keys(value).some(key => current[key] !== value[key])) {
    patch.appearance = value;
  }
  if (typeof value.darkMode === 'boolean' && page.data.darkMode !== nextDark) {
    patch.darkMode = nextDark;
  }
  if (Object.keys(patch).length > 0) {
    page.setData(patch);
  }
  const color = value.primaryColor;
  const r = parseInt(color.slice(1, 3), 16), g = parseInt(color.slice(3, 5), 16), b = parseInt(color.slice(5, 7), 16);
  const white = value.onPrimary ? value.onPrimary.toUpperCase() === '#FFFFFF' : (r * 299 + g * 587 + b * 114) / 1000 < 150;
  if (page.data.primaryInkLight !== white) {
    page.setData({ primaryInkLight: white });
  }
  const isHome = page.route === 'pages/index/index';
  if (typeof page.applyTheme === 'function') {
    page.applyTheme(value);
    return;
  }
  const useDarkNav = value.darkMode === true;
  const frontColor = useDarkNav ? '#ffffff' : (white ? '#ffffff' : '#000000');
  const navBgColor = useDarkNav ? '#181C23' : color;
  const navigationColors = `${frontColor}:${navBgColor}`;
  if (wx.setNavigationBarColor && (!isHome || page._navigationColors !== navigationColors)) {
    page._navigationColors = navigationColors;
    wx.setNavigationBarColor({
      frontColor,
      backgroundColor: navBgColor,
      fail() {
        if (page._navigationColors === navigationColors) page._navigationColors = '';
      },
    });
  }
  if (appearance.applyThemeBackgrounds) {
    appearance.applyThemeBackgrounds(value, value.darkMode, isHome);
  }
}
const registerPage = Page;
Page = function (options) {
  const originalLoad = options.onLoad;
  const originalShow = options.onShow;
  const originalHide = options.onHide;
  const originalUnload = options.onUnload;
  options.data = {
    ...(options.data || {}),
    appearance: appearance.getResolvedAppearance(),
    darkMode: typeof appearance.isDarkMode === 'function' ? appearance.isDarkMode() : false,
    primaryInkLight: false,
    appearanceVisible: false,
    globalLoading: { show: false, text: '', subText: '' },
  };
  function ensureLoadingController(page) {
    if (!page._loadingController) {
      page._loadingController = createPageLoadingController(page);
    }
    return page._loadingController;
  }
  if (typeof options.$showLoading !== 'function') {
    options.$showLoading = function (loadingOptions) {
      return ensureLoadingController(this).show(loadingOptions);
    };
  }
  if (typeof options.$hideLoading !== 'function') {
    options.$hideLoading = function (token, hideOptions) {
      if (!this._loadingController) return;
      return this._loadingController.hide(token, hideOptions);
    };
  }
  function requireLogin(page) {
    const app = getApp();
    if (page.route === 'pages/index/index' || (app && app.globalData && app.globalData.isLoggedIn)) return false;
    // 邀请深链或启动恢复态静默回首页由品牌引导页承接，不弹出原生 toast 打断体验
    const isSilentRedirect = page.route === 'pages/share/invite' ||
      (app && app.globalData && app.globalData.loginStatus === 'restoring');
    if (!isSilentRedirect && !page._loginRedirectNotified) {
      page._loginRedirectNotified = true;
      if (wx.showToast) wx.showToast({ title: '请先登录后再使用', icon: 'none', duration: 1800 });
    }
    wx.switchTab({ url: '/pages/index/index' });
    return true;
  }
  options.onLoad = function (...args) {
    const app = getApp();
    if (this.route === 'pages/share/invite' && !app.globalData.isLoggedIn && args[0] && args[0].inviteCode) {
      app.globalData.pendingInviteCode = String(args[0].inviteCode);
    }
    if (requireLogin(this)) return;
    if (originalLoad) return originalLoad.apply(this, args);
  };
  options.onShow = function (...args) {
    if (this._appearanceUnsubscribe) this._appearanceUnsubscribe();
    this.setData({ appearanceVisible: true });
    applyPageAppearance(this, appearance.getResolvedAppearance());
    this._appearanceUnsubscribe = appearance.subscribe(value => applyPageAppearance(this, value));
    if (requireLogin(this)) return;
    if (originalShow) return originalShow.apply(this, args);
  };
  function detach(page) {
    if (page._appearanceUnsubscribe) page._appearanceUnsubscribe();
    page._appearanceUnsubscribe = null;
    page.setData({ appearanceVisible: false });
  }
  options.onHide = function (...args) { detach(this); if (originalHide) return originalHide.apply(this, args); };
  options.onUnload = function (...args) {
    detach(this);
    if (this._loadingController) {
      this._loadingController.destroy();
      this._loadingController = null;
    }
    if (originalUnload) return originalUnload.apply(this, args);
  };
  if (typeof options.onShareAppMessage !== 'function') {
    options.onShareAppMessage = function () {
      return buildAppShareConfig();
    };
  }
  return registerPage(options);
};

App({
  globalData: {
    openid: "",
    user: null,
    currentLedger: null,
    stats: null,
    isLoggedIn: false,
    loginStatus: 'restoring',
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
  hideAmountsListeners: [],
  dashboardCacheRevisions: {},

  getHideAmounts() {
    const openid = (this.globalData && this.globalData.openid) || "";
    return readHideAmounts(openid);
  },

  setHideAmounts(hidden) {
    const openid = (this.globalData && this.globalData.openid) || "";
    const next = writeHideAmounts(hidden, openid);
    (this.hideAmountsListeners || []).slice().forEach((fn) => {
      try { fn(next); } catch (_) {}
    });
    return next;
  },

  subscribeHideAmounts(fn) {
    if (typeof fn !== 'function') return () => {};
    if (!this.hideAmountsListeners) this.hideAmountsListeners = [];
    this.hideAmountsListeners.push(fn);
    return () => {
      this.hideAmountsListeners = (this.hideAmountsListeners || []).filter((item) => item !== fn);
    };
  },
  domainRevisions: {
    ledger: {},
    ledgers: 0,
    asset: {},
    user: {},
  },

  onLaunch(options) {
    console.log("[蜜记] App onLaunch:", options);

    // 1. 初始化云开发环境
    this.initCloud();

    // 2. 初始化屏幕尺寸与安全区域适配
    this.initSystemInfo();

    // 3. 仅对本地已有登录凭据的用户静默校验身份。首次使用不访问业务云函数，
    // 由首页明确发起资料授权；已有账号不会再次拉起授权弹窗。
    if (wx.onNetworkStatusChange) wx.onNetworkStatusChange(({ isConnected }) => {
      if (!isConnected) return;
      if (this.globalData.isLoggedIn) appearance.refreshAppearance();
    });
    if (wx.onThemeChange) wx.onThemeChange((res) => {
      if (typeof appearance.notifyThemeChange === 'function') {
        appearance.notifyThemeChange(res && res.theme);
      }
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        const page = pages[pages.length - 1];
        const tabBar = page && typeof page.getTabBar === 'function' ? page.getTabBar() : null;
        if (tabBar && typeof tabBar.syncAppearance === 'function') tabBar.syncAppearance();
      } catch (_) {}
    });
    let canRestore = false;
    try {
      canRestore = wx.getStorageSync('profileAuthorizationAccepted') === true ||
        !!wx.getStorageSync('yueji_auth_session_v1') ||
        !!wx.getStorageSync('yueji_user_info') ||
        !!wx.getStorageSync('beecount_user_info');
    } catch (_) {}
    if (canRestore) this.login();
    else this.globalData.loginStatus = 'required';
  },

  onShow() {
    if (this.globalData.isLoggedIn) appearance.refreshAppearance();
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
          const rect = wx.getMenuButtonBoundingClientRect();
          if (rect && rect.height > 0 && rect.top > 0) {
            capsule = rect;
          }
        } catch (e) {
          console.warn("Failed to getMenuButtonBoundingClientRect", e);
        }
      }

      const navBarContentHeight = Math.max(40, (capsule.top - statusBarHeight) * 2 + capsule.height);
      const navHeight = statusBarHeight + navBarContentHeight;

      const safeArea = windowInfo.safeArea || {};
      const screenHeight = windowInfo.screenHeight || 800;
      const bottomInset = safeArea.bottom ? Math.max(0, screenHeight - safeArea.bottom) : 0;

      this.globalData.systemInfo = windowInfo;
      this.globalData.statusBarHeight = statusBarHeight;
      this.globalData.navHeight = navHeight;
      this.globalData.safeAreaInsets = {
        top: statusBarHeight,
        bottom: bottomInset,
        left: safeArea.left || 0,
        right: windowInfo.screenWidth ? windowInfo.screenWidth - (safeArea.right || 0) : 0,
      };

      console.log("[蜜记] Insets computed:", {
        statusBarHeight,
        navHeight,
        bottomInset,
      });
    } catch (err) {
      console.warn("[蜜记] initSystemInfo error:", err);
    }
  },

  /**
   * 用户主动发起登录
   */
  login(profile) {
    if (this._loginPromise) return this._loginPromise;
    this.globalData.loginStatus = 'authorizing';
    this._loginPromise = this.performLogin(profile).finally(() => { this._loginPromise = null; });
    return this._loginPromise;
  },

  async performLogin(profile) {
    try {
      const payload = {};
      if (profile && profile.nickName) payload.profile = { nickName: profile.nickName };
      const data = await callCloud("auth/login", payload, { showError: false, timeoutMs: 10000 });
      if (!data || !data.openid || !data.user || !Object.prototype.hasOwnProperty.call(data, 'currentLedger') || (data.currentLedger && !data.currentLedger._id)) {
        const error = new Error('默认账本尚未确认');
        error.code = 'LEDGER_NOT_READY';
        throw error;
      }
      const ledgerReady = !!data.currentLedger;
      console.log("[蜜记] login success:", { isNewUser: !!data.isNewUser, hasLedger: ledgerReady });

      this.globalData.openid = data.openid || "";
      this.globalData.user = data.user || null;
      this.globalData.currentLedger = data.currentLedger || null;
      this.globalData.stats = data.stats || null;
      this.globalData.isLoggedIn = ledgerReady;
      this.globalData.loginStatus = ledgerReady ? 'ready' : 'ledger_required';
      try { wx.setStorageSync('profileAuthorizationAccepted', true); } catch (_) {}
      try {
        wx.setStorageSync('yueji_auth_session_v1', {
          openid: this.globalData.openid,
          user: this.globalData.user,
          currentLedger: this.globalData.currentLedger,
          savedAt: Date.now(),
        });
      } catch (_) {}
      try {
        const pages = getCurrentPages();
        const page = pages[pages.length - 1];
        const tabBar = page && typeof page.getTabBar === 'function' ? page.getTabBar() : null;
        if (tabBar && typeof tabBar.syncAuthState === 'function') tabBar.syncAuthState();
      } catch (_) {}
      appearance.bindUser(this.globalData.openid, data.user && data.user.appearance);
      // 登录快照可能在响应返回前已过期；绑定后异步重新读取，不阻塞登录。
      appearance.refreshAppearance();

      // 身份确认不代表业务就绪；只有账本确认后才通知业务页面。
      while (ledgerReady && this.loginReadyCallbacks.length > 0) {
        const cb = this.loginReadyCallbacks.shift();
        try {
          cb(data);
        } catch (e) {
          console.error("Login callback error:", e);
        }
      }
      return { success: true, data };
    } catch (err) {
      console.warn("[蜜记] login failed or timed out:", err);
      this.globalData.isLoggedIn = false;
      this.globalData.loginStatus = err && err.code === 'PROFILE_AUTHORIZATION_REQUIRED'
        ? 'required'
        : (err && err.code === 'CLOUD_TIMEOUT' ? 'timeout' : 'failed');
      return { success: false, error: err, status: this.globalData.loginStatus };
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
      return () => {};
    }
    this.loginReadyCallbacks.push(callback);
    return () => {
      const index = this.loginReadyCallbacks.indexOf(callback);
      if (index !== -1) this.loginReadyCallbacks.splice(index, 1);
    };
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

  invalidateDomain(domain, id) {
    const openid = (this.globalData && this.globalData.openid) || "";
    if (!this.domainRevisions) {
      this.domainRevisions = { ledger: {}, ledgers: 0, asset: {}, user: {} };
    }
    if (domain === "ledger") {
      if (!id || !openid) return;
      const nextRev = (this.dashboardCacheRevisions[id] || 0) + 1;
      this.dashboardCacheRevisions[id] = nextRev;
      this.domainRevisions.ledger[id] = nextRev;
      // 记账/删账/预算变更同样会影响「我的」统计与本人资产余额
      this.domainRevisions.user[openid] = (this.domainRevisions.user[openid] || 0) + 1;
      this.domainRevisions.asset[openid] = (this.domainRevisions.asset[openid] || 0) + 1;
      dataCache.invalidateByLedger(id);
      dataCache.invalidateNamespace("asset", (entry) => entry.openid === openid);
      dataCache.invalidateNamespace("meta", (entry) => entry.openid === openid && entry.tag === "user");
      const key = `yueji_dashboard_v1:${openid}:${id}`;
      try { wx.removeStorageSync(key); } catch (err) { console.warn('[Dashboard] cache invalidation failed:', err); }
      try {
        const pages = getCurrentPages();
        const page = pages.find(item => item && item.route === 'pages/index/index');
        if (page && typeof page.onDashboardCacheInvalidated === 'function') page.onDashboardCacheInvalidated(id);
      } catch (_) {}
      return;
    }
    if (domain === "ledgers") {
      this.domainRevisions.ledgers = (this.domainRevisions.ledgers || 0) + 1;
      if (openid) {
        this.domainRevisions.user[openid] = (this.domainRevisions.user[openid] || 0) + 1;
      }
      dataCache.invalidateNamespace("meta", (entry) => entry.tag === "ledgers" || entry.tag === "user");
      return;
    }
    if (domain === "asset") {
      const owner = id || openid;
      if (!owner) return;
      this.domainRevisions.asset[owner] = (this.domainRevisions.asset[owner] || 0) + 1;
      dataCache.invalidateNamespace("asset", (entry) => entry.openid === owner);
      return;
    }
    if (domain === "user") {
      const owner = id || openid;
      if (!owner) return;
      this.domainRevisions.user[owner] = (this.domainRevisions.user[owner] || 0) + 1;
      dataCache.invalidateNamespace("meta", (entry) => entry.openid === owner && entry.tag === "user");
    }
  },

  getDomainRevision(domain, id) {
    const rev = this.domainRevisions || {};
    if (domain === "ledger") {
      return (this.dashboardCacheRevisions && this.dashboardCacheRevisions[id]) || 0;
    }
    if (domain === "ledgers") {
      return rev.ledgers || 0;
    }
    if (domain === "asset") {
      const owner = id || (this.globalData && this.globalData.openid) || "";
      return (rev.asset && rev.asset[owner]) || 0;
    }
    if (domain === "user") {
      const owner = id || (this.globalData && this.globalData.openid) || "";
      return (rev.user && rev.user[owner]) || 0;
    }
    return 0;
  },

  invalidateDashboardCache(ledgerId) {
    this.invalidateDomain("ledger", ledgerId);
  },

  getDashboardCacheRevision(ledgerId) {
    return this.dashboardCacheRevisions[ledgerId] || 0;
  },
});
