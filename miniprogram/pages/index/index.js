/**
 * 蜜记 - 明细首页 (pages/index/index.js)
 * 支持单条流水直接跳转详情页 + 右滑/左滑快捷删除
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");
const { getCategoryMeta } = require("../../utils/icons");
const { readMigratedStorage } = require("../../utils/storage-migration");
const appearance = require("../../utils/appearance");
const { dataCache, STALE_TIMES, getPeriodStaleTimeMs } = require("../../utils/data-cache");
const { navigateToRecordDetail } = require("../../utils/record-detail-nav");
const { computeSwipeMetrics, removeRecordFromGroupedRecords } = require("../../utils/swipe-delete-helper");

const HOME_PAGE_SIZE = 25;

Page({
  data: {
    statusBarHeight: 20,
    navBarContentHeight: 44,
    capsuleRightOffset: 96,
    navTotalHeight: 64,
    capsuleTopInNav: 6,
    capsuleHeight: 32,
    navSearchRight: 106,
    navFrontLight: false,
    selectedMonth: "",
    displayYear: "",
    displayMonth: "",
    currentLedger: null,
    ledgers: [],
    showLedgerSheet: false,
    overlayClosing: "",
    ledgerListLoading: false,
    ledgerListError: false,
    switchingLedgerId: "",
    showReportSheet: false,
    hideAmounts: false,
    loading: true,
    monthSwitching: false,
    refreshing: false,
    refresherTriggered: false,
    loginRequired: true,
    ledgerRequired: false,
    pendingInviteCode: '',
    loginRestoring: true,
    loginLoading: false,
    loginError: '',
    loginErrorType: '',
    dashboardError: false,
    hasDashboardSnapshot: false,
    dashboardCacheUpdatedAt: '',

    // 月度统计
    monthExpense: "0.00",
    monthExpenseFormatted: "0.00",
    monthIncome: "0.00",
    monthIncomeFormatted: "0.00",
    balance: "0.00",
    balanceFormattedAbs: "0.00",
    dailyAverage: "0.00",
    dailyAverageFormatted: "0.00",
    budget: "0.00",
    budgetEnabled: false,
    budgetRate: 0,
    budgetDisplayRate: 0,
    budgetStatus: "normal",
    budgetLeft: "0.00",
    budgetLeftFormatted: "0.00",
    monthTimeProgress: 0,
    recordCount: 0,

    // 按日期分组的流水与游标分页状态
    groupedRecords: [],
    hasRecords: false,
    hasMore: false,
    loadingMore: false,
    loadMoreError: false,
    scrollTop: 0,

    // 滑动快捷删除状态（仅支持从右往左滑动展示右侧删除）
    openedRecordId: "",
    swipeActionWidth: 80,
    swipeRowWidth: 341,
    swipeCloseSeq: 0,
    removingRecordId: "",
    removingPhase: "",
    removingRecordHeight: 0,

    // 自定义删除二次确认弹窗（UI 适配小程序主体）
    showDeleteModal: false,
    deletingRecord: null,
    deletingLoading: false,
  },

  onLoad() {
    this.initLayoutMetrics();
    this.initCurrentDate();
    this.applyTheme();
    this.initThemeListener();

    // 读取本地金额隐私设置
    const savedHideAmounts = typeof app.getHideAmounts === "function" ? app.getHideAmounts() : (readMigratedStorage("hideAmounts") || false);
    this.setData({ hideAmounts: !!savedHideAmounts });

    const restoring = !app.globalData.isLoggedIn && !!app._loginPromise &&
      (app.globalData.loginStatus === 'restoring' || app.globalData.loginStatus === 'authorizing');
    this.setData({
      loginRequired: !app.globalData.isLoggedIn && !restoring && app.globalData.loginStatus !== 'ledger_required',
      ledgerRequired: app.globalData.loginStatus === 'ledger_required',
      pendingInviteCode: app.globalData.pendingInviteCode || '',
      loginRestoring: restoring,
    });

    // 等待登录与小家账本初始化完毕
    app.whenLoginReady((loginData) => {
      this.setData({ loginRequired: false, ledgerRequired: false, loginRestoring: false, loginLoading: false, loginError: '', loginErrorType: '' });
      if (loginData.currentLedger) {
        this.setData({ currentLedger: loginData.currentLedger });
      }
      this.loadLedgersList();
      this.loadDashboardData();
      const inviteCode = app.globalData.pendingInviteCode;
      if (inviteCode && !this.data.ledgerRequired && wx.navigateTo) {
        app.globalData.pendingInviteCode = '';
        wx.navigateTo({ url: '/pages/share/invite?inviteCode=' + encodeURIComponent(inviteCode) });
      }
    });

    // 启动静默登录失败时没有 ready 回调，需要把 loading 收敛为首次授权入口。
    if (app._loginPromise) {
      app._loginPromise.then((result) => {
        if (result && result.success) {
          if (!app.globalData.isLoggedIn) this.setData({ loginRestoring: false, loginRequired: false, ledgerRequired: true, pendingInviteCode: app.globalData.pendingInviteCode || '' });
          return;
        }
        const error = result && result.error;
        const timedOut = result && result.status === 'timeout';
        this.setData({
          loginRestoring: false,
          loginRequired: true,
          loginErrorType: timedOut ? 'timeout' : (error && error.code === 'PROFILE_AUTHORIZATION_REQUIRED' ? '' : 'failed'),
          loginError: timedOut ? '连接超时，账本状态还未确认。请重试。' : (error && error.code === 'PROFILE_AUTHORIZATION_REQUIRED' ? '' : ((error && error.message) || '登录失败，请重试。')),
        });
      }).catch(() => {
        this.setData({ loginRestoring: false, loginRequired: true, loginErrorType: 'failed', loginError: '登录失败，请重试。' });
      });
    }
  },

  async onLoginTap() {
    if (this.data.loginLoading) return;
    const previousLoginErrorType = this.data.loginErrorType;
    this.setData({ loginLoading: true, loginError: '', loginErrorType: '' });
    // 已完成过资料授权的用户只需静默重试，网络超时或账本同步失败时不再重复弹授权框。
    let hasSession = false;
    try {
      hasSession = wx.getStorageSync('profileAuthorizationAccepted') === true ||
        !!wx.getStorageSync('yueji_auth_session_v1') ||
        !!wx.getStorageSync('yueji_user_info') ||
        !!wx.getStorageSync('beecount_user_info');
    } catch (_) {}
    if (hasSession && (previousLoginErrorType === 'timeout' || previousLoginErrorType === 'failed')) {
      const loginResult = await app.login();
      if (loginResult && loginResult.success) {
        if (!app.globalData.isLoggedIn) this.setData({ loginLoading: false, loginRequired: false, ledgerRequired: true, pendingInviteCode: app.globalData.pendingInviteCode || '' });
        return;
      }
      const timedOut = loginResult && loginResult.status === 'timeout';
      this.setData({
        loginLoading: false,
        loginRequired: true,
        loginErrorType: timedOut ? 'timeout' : 'failed',
        loginError: timedOut ? '连接超时，账本状态还未确认。请重新检查。' : ((loginResult && loginResult.error && loginResult.error.message) || '登录或默认账本准备失败，请重试。'),
      });
      return;
    }
    if (typeof wx.getUserProfile !== 'function') {
      this.setData({ loginLoading: false, loginErrorType: 'failed', loginError: '当前微信版本暂不支持资料授权，请更新微信后重试。' });
      return;
    }
    try {
      const result = await new Promise((resolve, reject) => {
        wx.getUserProfile({
          desc: '用于设置蜜记账号昵称',
          success: resolve,
          fail: reject,
        });
      });
      const nickName = String(result && result.userInfo && result.userInfo.nickName || '').trim();
      if (!nickName) throw new Error('没有获取到微信昵称，请授权后重试。');
      if (nickName.length > 20) throw new Error('微信昵称超过蜜记允许的长度，请调整昵称后重试。');
      const loginResult = await app.login({ nickName });
      if (loginResult && loginResult.success) {
        if (!app.globalData.isLoggedIn) this.setData({ loginLoading: false, loginRequired: false, ledgerRequired: true, pendingInviteCode: app.globalData.pendingInviteCode || '' });
        const tabBar = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
        if (tabBar && typeof tabBar.syncAuthState === 'function') tabBar.syncAuthState();
        return;
      }
      const timedOut = loginResult && loginResult.status === 'timeout';
      this.setData({
        loginLoading: false,
        loginRequired: true,
        loginErrorType: timedOut ? 'timeout' : 'failed',
        loginError: timedOut ? '连接超时，账本状态还未确认。请重新检查。' : ((loginResult && loginResult.error && loginResult.error.message) || '登录或默认账本准备失败，请重试。'),
      });
    } catch (err) {
      const canceled = err && err.errMsg && /cancel|deny/i.test(err.errMsg);
      this.setData({
        loginLoading: false,
        loginErrorType: canceled ? '' : 'failed',
        loginError: canceled ? '你取消了资料授权，尚未登录。' : ((err && err.message) || '资料授权失败，请重试。'),
      });
    }
  },

  onShow() {
    // 避免与 app.js 全局 Page 包装重复调用 applyTheme（正常运行时 app.js 在 onShow 中已通过 applyPageAppearance 调用过 applyTheme）
    if (!this._appearanceUnsubscribe) {
      this.applyTheme();
    }
    const nextHideAmounts = typeof app.getHideAmounts === "function" ? app.getHideAmounts() : !!readMigratedStorage("hideAmounts");
    if (this.data.hideAmounts !== nextHideAmounts) {
      this.setData({ hideAmounts: nextHideAmounts });
    }
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0, modalHidden: this.data.showLedgerSheet });
    }
    if (!app.globalData.isLoggedIn) {
      const nextPendingCode = app.globalData.pendingInviteCode || '';
      if (this.data.pendingInviteCode !== nextPendingCode) {
        this.setData({ pendingInviteCode: nextPendingCode });
      }
    }
    // 每次前台展示，同步刷新最新流水与账本状态
    if (app.globalData.isLoggedIn) {
      if (app.globalData.currentLedger) {
        const cur = this.data.currentLedger;
        const next = app.globalData.currentLedger;
        if (!cur || cur._id !== next._id || cur.name !== next.name || cur.currency !== next.currency) {
          this.setData({ currentLedger: next });
        }
      }
      // 账本管理页可能刚创建或加入了账本；返回明细页时同步切换菜单数据。
      this.loadLedgersList();
      this.loadDashboardData(false, { allowCache: true });
    }
  },

  onUnload() {
    this._pageUnloaded = true;
    if (this._overlayExitTimer) { clearTimeout(this._overlayExitTimer); this._overlayExitTimer = null; }
    if (this._removeLockTimer) { clearTimeout(this._removeLockTimer); this._removeLockTimer = null; }
    if (this._removeAnimTimer) { clearTimeout(this._removeAnimTimer); this._removeAnimTimer = null; }
    if (typeof wx !== 'undefined' && wx.offThemeChange && this._themeChangeListener) {
      wx.offThemeChange(this._themeChangeListener);
      this._themeChangeListener = null;
    }
  },

  /**
   * 应用主题并动态同步窗口背景色与滚动回弹区域色彩
   */
  applyTheme(themeValue, systemTheme) {
    let darkMode = systemTheme === 'dark';
    if (!systemTheme) {
      try {
        if (appearance && appearance.isDarkMode) {
          darkMode = appearance.isDarkMode();
        } else {
          const sys = wx.getAppBaseInfo ? wx.getAppBaseInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
          darkMode = !!(sys && sys.theme === 'dark');
        }
      } catch (_) {}
    }
    if (this.data.reportSheetDark !== darkMode) this.setData({ reportSheetDark: darkMode });
    const currentAppearance = themeValue || (this.data && this.data.appearance) || (appearance && appearance.getResolvedAppearance ? appearance.getResolvedAppearance() : null);
    if (!currentAppearance) return;

    const primaryColor = currentAppearance.primaryColor || '#F8C91C';
    const onPrimary = currentAppearance.onPrimary || '#111827';
    const navFrontLight = darkMode || onPrimary.toUpperCase() === '#FFFFFF';
    if (this.data.navFrontLight !== navFrontLight) this.setData({ navFrontLight });

    // 检查当前系统深浅色以及 appearance 是否有实际变化，没有变化时严禁重复触发底层 wx 接口
    const lastTheme = this._lastAppliedTheme;
    const isUnchanged = (
      lastTheme &&
      lastTheme.darkMode === darkMode &&
      lastTheme.primaryColor === primaryColor &&
      lastTheme.onPrimary === onPrimary
    );

    if (isUnchanged) {
      return;
    }
    this._lastAppliedTheme = { darkMode, primaryColor, onPrimary };

    const frontColor = darkMode ? '#ffffff' : (onPrimary.toUpperCase() === '#FFFFFF' ? '#ffffff' : '#000000');
    const navBgColor = darkMode ? '#181C23' : primaryColor;
    if (typeof wx !== 'undefined' && wx.setNavigationBarColor) {
      wx.setNavigationBarColor({
        frontColor,
        backgroundColor: navBgColor,
        fail() {},
      });
    }

    if (appearance && appearance.applyThemeBackgrounds) {
      appearance.applyThemeBackgrounds(currentAppearance, darkMode, true, true);
    } else {
      let isDark = darkMode;
      if (!isDark) {
        try {
          const sys = wx.getAppBaseInfo ? wx.getAppBaseInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
          if (sys && sys.theme === 'dark') isDark = true;
        } catch (_) {}
      }

      const backgroundColor = isDark ? '#0E1116' : primaryColor;
      const backgroundColorTop = isDark ? '#181C23' : primaryColor;
      const backgroundColorBottom = isDark ? '#0E1116' : '#F5F6F7';

      if (wx.setBackgroundColor) {
        wx.setBackgroundColor({
          backgroundColor,
          backgroundColorTop,
          backgroundColorBottom,
          fail() {}
        });
      }
      const white = isDark || (currentAppearance.onPrimary ? currentAppearance.onPrimary.toUpperCase() === '#FFFFFF' : false);
      if (wx.setBackgroundTextStyle) {
        wx.setBackgroundTextStyle({
          textStyle: white ? 'light' : 'dark',
          fail() {}
        });
      }
    }
  },

  /**
   * 监听系统深浅色主题切换
   */
  initThemeListener() {
    if (typeof wx !== 'undefined' && wx.onThemeChange && !this._themeChangeListener) {
      this._themeChangeListener = (event) => {
        this.applyTheme(undefined, event && event.theme);
      };
      wx.onThemeChange(this._themeChangeListener);
    }
  },

  /**
   * 初始化状态栏与胶囊安全距离
   */
  initLayoutMetrics() {
    const sys = app.globalData.systemInfo || (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
    const statusBarHeight = sys.statusBarHeight || 20;

    const screenWidth = sys.windowWidth || sys.screenWidth || 375;
    let capsule = { top: statusBarHeight + 6, height: 32, left: screenWidth - 98 };
    if (wx.getMenuButtonBoundingClientRect) {
      try {
        const measured = wx.getMenuButtonBoundingClientRect();
        if (measured && Number.isFinite(measured.left) && measured.left > 0 && measured.left < screenWidth &&
            Number.isFinite(measured.top) && measured.top >= statusBarHeight && measured.top < statusBarHeight + 40 &&
            Number.isFinite(measured.height) && measured.height > 0 && measured.height <= 60) {
          capsule = measured;
        }
      } catch (e) {
        console.warn("getMenuButtonBoundingClientRect fail", e);
      }
    }

    const navBarContentHeight = (capsule.top - statusBarHeight) * 2 + capsule.height;
    const capsuleRightOffset = screenWidth - capsule.left + 10;

    const finalNavBarHeight = Math.max(navBarContentHeight, 44);
    const finalCapsuleOffset = Math.max(capsuleRightOffset, 96);
    const capsuleTopInNav = Math.max(0, capsule.top - statusBarHeight);
    const capsuleHeight = capsule.height;
    const navSearchRight = screenWidth - capsule.left + 8;
    const navTotalHeight = statusBarHeight + finalNavBarHeight;
    const swipeMetrics = computeSwipeMetrics(screenWidth, 68);

    const patch = {};
    if (this.data.statusBarHeight !== statusBarHeight) patch.statusBarHeight = statusBarHeight;
    if (this.data.navBarContentHeight !== finalNavBarHeight) patch.navBarContentHeight = finalNavBarHeight;
    if (this.data.capsuleRightOffset !== finalCapsuleOffset) patch.capsuleRightOffset = finalCapsuleOffset;
    if (this.data.capsuleTopInNav !== capsuleTopInNav) patch.capsuleTopInNav = capsuleTopInNav;
    if (this.data.capsuleHeight !== capsuleHeight) patch.capsuleHeight = capsuleHeight;
    if (this.data.navSearchRight !== navSearchRight) patch.navSearchRight = navSearchRight;
    if (this.data.navTotalHeight !== navTotalHeight) patch.navTotalHeight = navTotalHeight;
    if (this.data.swipeActionWidth !== swipeMetrics.actionWidthPx) patch.swipeActionWidth = swipeMetrics.actionWidthPx;
    if (this.data.swipeRowWidth !== swipeMetrics.rowWidthPx) patch.swipeRowWidth = swipeMetrics.rowWidthPx;

    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }
  },

  /**
   * 默认设定为当月
   */
  initCurrentDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const selectedMonth = `${year}-${month}`;

    this.setData({
      selectedMonth,
      displayYear: `${year}年`,
      displayMonth: `${month}月`,
    });
  },

  /**
   * 重置分页上下文并作废所有在途翻页请求
   */
  resetPaginationState({ clearScroll = false } = {}) {
    this._paginationEpoch = (this._paginationEpoch || 0) + 1;
    this._loadMoreInFlight = false;
    this._loadMoreToken = 0;
    this._nextCursor = null;
    this._snapshotRevision = null;
    this._boundaryDaySummary = null;
    this._rawRecords = [];
    this._groupedRecords = [];
    this._loadedRecordIds = new Set();
    this._loadedPageCount = 0;
    this._loadedMonthBounds = null;
    const patch = {};
    if (this.data.hasMore) patch.hasMore = false;
    if (this.data.loadingMore) patch.loadingMore = false;
    if (this.data.loadMoreError) patch.loadMoreError = false;
    if (clearScroll) {
      this._scrollResetToggle = !this._scrollResetToggle;
      patch.scrollTop = this._scrollResetToggle ? 0 : 0.001;
    }
    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }
  },

  /**
   * 应用首页月度缓存快照（支持内存多月 LRU 与本地 Storage 冷启动快照）
   */
  applyCachedDashboardSnapshot(cached, { viewKey, ledgerId, start, end, selectedMonth, refreshing = false } = {}) {
    if (!cached || !cached.snapshot) return false;
    this._dashboardDisplayCacheKey = viewKey;
    const cachedPage = cached.pagination || {};
    const cachedHasMore = Boolean(cachedPage.hasMore && cachedPage.nextCursor);
    const cachedRawRecords = Array.isArray(cachedPage.rawRecords) ? cachedPage.rawRecords : [];
    this._paginationEpoch = (this._paginationEpoch || 0) + 1;
    this._loadMoreInFlight = false;
    this._nextCursor = cachedHasMore ? cachedPage.nextCursor : null;
    this._snapshotRevision = cachedPage.snapshotRevision !== undefined ? cachedPage.snapshotRevision : null;
    this._boundaryDaySummary = cachedHasMore ? (cachedPage.boundaryDaySummary || null) : null;
    this._rawRecords = cachedRawRecords.slice();
    this._groupedRecords = Array.isArray(cached.snapshot.groupedRecords) ? cached.snapshot.groupedRecords : [];
    this._loadedRecordIds = new Set(cachedRawRecords.map((item) => item && (item._id || item.id)).filter(Boolean));
    this._loadedPageCount = 1;
    this._loadedMonthBounds = { ledgerId, start, end, selectedMonth, viewKey };
    this.setData({
      ...cached.snapshot,
      hasMore: cachedHasMore,
      loadingMore: false,
      loadMoreError: false,
      loading: false,
      monthSwitching: false,
      refreshing,
      dashboardError: false,
      hasDashboardSnapshot: true,
      dashboardCacheUpdatedAt: this.formatCacheTime(cached.savedAt),
    });
    return true;
  },

  /**
   * 月份切换事件响应（优先命中多月内存缓存；未命中时保留顶栏与卡片框架，不弹全屏大遮罩）
   */
  onMonthChange(e) {
    const val = e.detail.value; // "YYYY-MM"
    if (!val || val === this.data.selectedMonth) return;
    const [year, month] = val.split("-");
    this.resetPaginationState({ clearScroll: true });
    this.setData({
      selectedMonth: val,
      displayYear: `${year}年`,
      displayMonth: `${month}月`,
      monthSwitching: true,
      loading: true,
      openedRecordId: "",
      swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
    });
    this.loadDashboardData(true, { isMonthSwitch: true, allowCache: true });
  },

  /**
   * 加载用户账本列表（用于账本快速切换，接入 5 分钟内存缓存与领域版本失效）
   */
  async loadLedgersList(options = {}) {
    const force = Boolean(options && options.force);
    const openid = (app.globalData && app.globalData.openid) || "";
    const ledgersRev = typeof app.getDomainRevision === "function" ? app.getDomainRevision("ledgers") : 0;
    if (!force && openid) {
      const cached = dataCache.get("meta", "ledgers", {
        openid,
        domainRevision: ledgersRev,
        staleTimeMs: STALE_TIMES.META_MS,
      });
      if (cached.hit && Array.isArray(cached.data)) {
        const curLedgers = this.data.ledgers || [];
        const changed = curLedgers.length !== cached.data.length ||
          curLedgers.some((l, idx) => !cached.data[idx] || l._id !== cached.data[idx]._id || l.name !== cached.data[idx].name);
        const patch = {};
        if (changed) patch.ledgers = cached.data;
        if (this.data.ledgerListLoading) patch.ledgerListLoading = false;
        if (this.data.ledgerListError) patch.ledgerListError = false;
        if (!this.data.currentLedger && cached.data.length > 0) {
          patch.currentLedger = cached.data[0];
          app.setCurrentLedger(cached.data[0]);
        }
        if (Object.keys(patch).length > 0) {
          this.setData(patch);
        }
        if (cached.fresh) return;
      }
    }

    const requestId = (this._ledgerListRequestId || 0) + 1;
    this._ledgerListRequestId = requestId;
    // 仅在抽屉已展开或本地尚无账本列表时设置 loading，避免切 Tab 时无谓触发界面重绘
    if (this.data.showLedgerSheet || !this.data.ledgers || !this.data.ledgers.length) {
      if (!this.data.ledgerListLoading || this.data.ledgerListError) {
        this.setData({ ledgerListLoading: true, ledgerListError: false });
      }
    }
    try {
      const res = await dataCache.dedupe(`ledgers:${openid}:${ledgersRev}`, () =>
        callCloud("ledger/list", {}, { showError: false })
      );
      if (!res || !Array.isArray(res.ledgers)) throw new Error("Invalid ledger list");
      if (openid) {
        dataCache.set("meta", "ledgers", res.ledgers, {
          openid,
          domainRevision: ledgersRev,
          tag: "ledgers",
        });
      }
      if (requestId !== this._ledgerListRequestId) return;
      const curLedgers = this.data.ledgers || [];
      const changed = curLedgers.length !== res.ledgers.length ||
        curLedgers.some((l, idx) => !res.ledgers[idx] || l._id !== res.ledgers[idx]._id || l.name !== res.ledgers[idx].name);
      const patch = {};
      if (changed) patch.ledgers = res.ledgers;
      if (this.data.ledgerListLoading) patch.ledgerListLoading = false;
      if (this.data.ledgerListError) patch.ledgerListError = false;
      if (!this.data.currentLedger && res.ledgers.length > 0) {
        patch.currentLedger = res.ledgers[0];
        app.setCurrentLedger(res.ledgers[0]);
      }
      if (Object.keys(patch).length > 0) {
        this.setData(patch);
      }
    } catch (err) {
      if (requestId !== this._ledgerListRequestId) return;
      this.setData({ ledgerListLoading: false, ledgerListError: true });
      console.warn("loadLedgersList fail:", err);
    }
  },

  /**
   * 获取月度流水与汇总数据（首屏第 1 页 pageSize=25 + 服务端独立区间汇总）
   */
  async loadDashboardData(showLoading = true, options = {}) {
    const forceResetPagination = Boolean(options && options.forceResetPagination);
    const forceRefresh = Boolean(options && options.force);
    const isMonthSwitch = Boolean(options && options.isMonthSwitch);
    const allowCache = Boolean(options && options.allowCache);
    const { selectedMonth, currentLedger } = this.data;
    const ledgerId = currentLedger && currentLedger._id;
    if (!ledgerId || !app.globalData.openid) {
      this.setData({ loading: false, monthSwitching: false, refreshing: false, loadingMore: false, dashboardError: false });
      return;
    }
    const openid = app.globalData.openid;
    const cacheKey = `yueji_dashboard_v1:${openid}:${ledgerId}`;
    const viewKey = `${cacheKey}:${selectedMonth}`;
    const cacheRevision = app.getDashboardCacheRevision(ledgerId);
    if (this._dashboardInFlightKey === viewKey && this._dashboardInFlight && this._dashboardInFlightRevision === cacheRevision) return this._dashboardInFlight;

    // 计算所选月份的日期边界 [start, end)
    const [yearStr, monthStr] = selectedMonth.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);

    const start = `${year}-${String(month).padStart(2, "0")}-01`;
    let nextYear = year;
    let nextMonth = month + 1;
    if (nextMonth > 12) {
      nextYear += 1;
      nextMonth = 1;
    }
    const end = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;

    // 优先检查多月内存 LRU 缓存（解决切上月再切回本月被单月 Storage 覆盖及无变化切 Tab 盲刷问题）
    const memCached = (forceRefresh || !allowCache)
      ? { hit: false, fresh: false, stale: false, data: null }
      : dataCache.get("dashboardMonth", `${ledgerId}:${selectedMonth}`, {
          openid,
          domainRevision: cacheRevision,
          staleTimeMs: getPeriodStaleTimeMs({ mode: "month", month: selectedMonth }),
        });

    if (allowCache && memCached.hit && memCached.fresh && !this._dashboardCacheInvalidated) {
      if (this._dashboardDisplayCacheKey !== viewKey || !this.data.hasDashboardSnapshot) {
        this.applyCachedDashboardSnapshot(memCached.data, {
          viewKey, ledgerId, start, end, selectedMonth, refreshing: false,
        });
      } else if (this.data.loading || this.data.monthSwitching || this.data.refreshing || this.data.dashboardError) {
        this.setData({ loading: false, monthSwitching: false, refreshing: false, dashboardError: false });
      }
      return;
    }

    if (this._dashboardDisplayCacheKey && this._dashboardDisplayCacheKey !== viewKey) {
      this.resetPaginationState({ clearScroll: true });
      this.setData({
        hasDashboardSnapshot: false, groupedRecords: [], hasRecords: false,
        hasMore: false, loadingMore: false, loadMoreError: false,
        monthExpense: '0.00', monthExpenseFormatted: '0.00', monthIncome: '0.00',
        monthIncomeFormatted: '0.00', balance: '0.00', balanceFormattedAbs: '0.00', recordCount: 0,
        dailyAverage: '0.00', dailyAverageFormatted: '0.00',
        budget: '0.00', budgetEnabled: false, budgetRate: 0, budgetDisplayRate: 0,
        budgetStatus: 'normal', budgetLeft: '0.00', budgetLeftFormatted: '0.00', monthTimeProgress: 0,
      });
      this._dashboardDisplayCacheKey = viewKey;
    }

    if (showLoading) {
      let cached = memCached.hit ? memCached.data : null;
      if (!cached && !forceRefresh) {
        try {
          const value = wx.getStorageSync(cacheKey);
          if (value && value.version === 1 && value.month === selectedMonth && value.savedAt && Date.now() - value.savedAt <= 10 * 60 * 1000) cached = value;
          else if (value && value.savedAt && Date.now() - value.savedAt > 10 * 60 * 1000) wx.removeStorageSync(cacheKey);
        } catch (err) { console.warn('[Dashboard] cache read failed:', err); }
      }
      if (cached && cached.snapshot) {
        this.applyCachedDashboardSnapshot(cached, {
          viewKey, ledgerId, start, end, selectedMonth, refreshing: true,
        });
      } else {
        this.setData({
          loading: true,
          monthSwitching: isMonthSwitch,
          refreshing: false,
          loadingMore: false,
          loadMoreError: false,
          dashboardError: false,
          dashboardCacheUpdatedAt: '',
        });
      }
    } else {
      if (memCached.hit && !this.data.hasDashboardSnapshot) {
        this.applyCachedDashboardSnapshot(memCached.data, {
          viewKey, ledgerId, start, end, selectedMonth, refreshing: true,
        });
      } else if (this.data.hasDashboardSnapshot) {
        if (this.data.dashboardError) this.setData({ dashboardError: false });
      } else {
        this.setData({ loading: true, monthSwitching: isMonthSwitch, refreshing: false, loadingMore: false, loadMoreError: false, dashboardError: false });
      }
    }

    const requestId = (this._dashboardRequestId || 0) + 1;
    this._dashboardRequestId = requestId;
    this._dashboardInFlightKey = viewKey;
    this._dashboardInFlightRevision = cacheRevision;
    const request = (async () => {
      try {
      // 调用当前月份第 1 页记录与区间完整汇总（metadataMode: "range"），同时复用其返回的 ledger 预算信息
      const recordsRes = await callCloud(
        "record/list",
        {
          ledgerId,
          start,
          end,
          pageSize: HOME_PAGE_SIZE,
          metadataMode: "range",
        },
        { showError: false, timeoutMs: 10000 }
      );
      if (requestId !== this._dashboardRequestId || cacheRevision !== app.getDashboardCacheRevision(ledgerId)) return;

      // 处理第 1 页明细列表并按日期分组（消费边界日完整小计，避免跨页同日小计跳变）
      const rawRecords = (recordsRes && recordsRes.records) || [];
      const page1HasMore = Boolean(recordsRes && recordsRes.hasMore && recordsRes.nextCursor);
      const page1NextCursor = page1HasMore ? recordsRes.nextCursor : null;
      const page1SnapshotRevision = recordsRes && recordsRes.snapshotRevision !== undefined && recordsRes.snapshotRevision !== null
        ? recordsRes.snapshotRevision
        : null;
      const page1BoundaryDaySummary = page1HasMore ? (recordsRes.boundaryDaySummary || null) : null;
      const page1Grouped = this.groupRecordsByDate(rawRecords, page1BoundaryDaySummary);

      // 月度收支汇总与总笔数：优先使用服务端 rangeSummary / rangeRecordCount，与分页条数彻底解耦
      const hasServerRangeSummary = !!(
        recordsRes &&
        recordsRes.rangeSummary &&
        Number.isFinite(Number(recordsRes.rangeSummary.expense)) &&
        Number.isFinite(Number(recordsRes.rangeSummary.income))
      );
      let totalExpense = 0;
      let totalIncome = 0;
      if (hasServerRangeSummary) {
        totalExpense = Number(recordsRes.rangeSummary.expense);
        totalIncome = Number(recordsRes.rangeSummary.income);
      } else {
        rawRecords.forEach((item) => {
          const amt = Number(item.amount) || 0;
          if (item.type === "expense") totalExpense += amt;
          if (item.type === "income") totalIncome += amt;
        });
      }
      const totalRecordCount = (
        recordsRes &&
        recordsRes.rangeRecordCount !== null &&
        recordsRes.rangeRecordCount !== undefined &&
        Number.isFinite(Number(recordsRes.rangeRecordCount))
      )
        ? Number(recordsRes.rangeRecordCount)
        : rawRecords.length;

      // 计算日均支出与本月时间进度
      const now = new Date();
      const totalDaysInMonth = new Date(year, month, 0).getDate();
      const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1;
      const daysCount = isCurrentMonth ? Math.max(1, now.getDate()) : totalDaysInMonth;
      const dailyAvgNum = totalExpense / daysCount;
      const dailyAvg = dailyAvgNum.toFixed(2);
      const dailyAverageFormatted = formatAmount(dailyAvgNum, { showSymbol: false });
      const monthTimeProgress = isCurrentMonth
        ? Math.min(100, Math.max(0, Math.round((now.getDate() / totalDaysInMonth) * 100)))
        : 0;

      // 预算处理（直接消费 record/list 返回的 ledger 预算配置，避免首屏双发云函数）
      const ledgerMeta = (recordsRes && recordsRes.ledger) || currentLedger || {};
      const budget = Number(ledgerMeta.monthlyBudget || 0);
      const localShowBudget = wx.getStorageSync(`bee_show_budget_home_${currentLedger._id}`);
      const showBudgetOnHome = !(ledgerMeta.showBudgetOnHome === false) && localShowBudget !== false;
      const budgetEnabled = !!(ledgerMeta.budgetEnabled && budget > 0 && showBudgetOnHome);
      const rawBudgetRate = budgetEnabled ? Math.round((totalExpense / budget) * 100) : 0;
      const budgetRate = budgetEnabled ? Math.min(100, Math.max(0, rawBudgetRate)) : 0;
      const budgetDisplayRate = budgetEnabled ? Math.max(0, rawBudgetRate) : 0;
      const budgetOverflow = budgetEnabled && totalExpense > budget;
      const budgetStatus = !budgetEnabled ? "normal" : (budgetOverflow ? "overflow" : (rawBudgetRate >= 80 ? "warning" : "normal"));
      const budgetDiff = budgetEnabled ? Math.abs(budget - totalExpense) : 0;
      const budgetLeft = budgetEnabled ? Math.max(0, budget - totalExpense).toFixed(2) : "0.00";
      const budgetLeftFormatted = budgetEnabled ? formatAmount(budgetDiff, { showSymbol: false }) : "0.00";

      const balanceNum = totalIncome - totalExpense;

      const summarySnapshot = {
        loading: false,
        monthSwitching: false,
        refreshing: false,
        dashboardError: false,
        hasDashboardSnapshot: true,
        monthExpense: totalExpense.toFixed(2),
        monthExpenseFormatted: formatAmount(totalExpense, { showSymbol: false }),
        monthIncome: totalIncome.toFixed(2),
        monthIncomeFormatted: formatAmount(totalIncome, { showSymbol: false }),
        balance: balanceNum.toFixed(2),
        balanceFormattedAbs: formatAmount(Math.abs(balanceNum), { showSymbol: false }),
        dailyAverage: dailyAvg,
        dailyAverageFormatted,
        budget: budget.toFixed(2),
        budgetEnabled,
        budgetRate,
        budgetDisplayRate,
        budgetStatus,
        budgetLeft,
        budgetLeftFormatted,
        monthTimeProgress,
        recordCount: totalRecordCount,
      };

      const page1Snapshot = {
        ...summarySnapshot,
        hasRecords: rawRecords.length > 0,
        hasMore: page1HasMore,
        loadingMore: false,
        loadMoreError: false,
        groupedRecords: page1Grouped,
      };

      // 若用户已翻看至第 2+ 页且未发生缓存失效且快照版本未变，保留当前已展开列表与滚动位置
      const preserveExpandedPages = (
        !showLoading &&
        !forceResetPagination &&
        !this._dashboardCacheInvalidated &&
        (this._loadedPageCount || 0) > 1 &&
        this._loadedMonthBounds &&
        this._loadedMonthBounds.viewKey === viewKey &&
        page1SnapshotRevision !== null &&
        this._snapshotRevision !== null &&
        page1SnapshotRevision === this._snapshotRevision
      );

      const snapshotToApply = preserveExpandedPages ? summarySnapshot : page1Snapshot;
      if (!preserveExpandedPages) {
        this._paginationEpoch = (this._paginationEpoch || 0) + 1;
        this._loadMoreInFlight = false;
        this._nextCursor = page1NextCursor;
        this._snapshotRevision = page1SnapshotRevision;
        this._boundaryDaySummary = page1BoundaryDaySummary;
        this._rawRecords = rawRecords.slice();
        this._groupedRecords = page1Grouped;
        this._loadedRecordIds = new Set(rawRecords.map((item) => item && (item._id || item.id)).filter(Boolean));
        this._loadedPageCount = 1;
        this._loadedMonthBounds = { ledgerId, start, end, selectedMonth, viewKey };
      }
      this._dashboardCacheInvalidated = false;
      this._dashboardDisplayCacheKey = viewKey;

      // 仅提交有变化的字段，明细变化时保留相同的汇总卡片绑定。
      const patch = {};
      for (const [key, value] of Object.entries(snapshotToApply)) {
        const changed = key === 'groupedRecords'
          ? JSON.stringify(this.data.groupedRecords) !== JSON.stringify(value)
          : this.data[key] !== value;
        if (changed) patch[key] = value;
      }
      if (Object.keys(patch).length) {
        this.setData({ ...patch, dashboardCacheUpdatedAt: this.formatCacheTime(Date.now()) });
      }
      // 写入内存多月 LRU 缓存（最多 12 个月）与 Storage 首屏快照
      const cacheRecord = {
        version: 1,
        month: selectedMonth,
        savedAt: Date.now(),
        snapshot: page1Snapshot,
        pagination: {
          hasMore: page1HasMore,
          nextCursor: page1NextCursor,
          snapshotRevision: page1SnapshotRevision,
          boundaryDaySummary: page1BoundaryDaySummary,
          rawRecords,
        },
      };
      dataCache.set("dashboardMonth", `${ledgerId}:${selectedMonth}`, cacheRecord, {
        openid,
        ledgerId,
        domainRevision: cacheRevision,
        syncRevision: page1SnapshotRevision,
      });
      try {
        wx.setStorageSync(cacheKey, cacheRecord);
      }
      catch (err) { console.warn('[Dashboard] cache write failed:', err); }
      } catch (err) {
        console.error("loadDashboardData error:", err);
        if (requestId === this._dashboardRequestId && cacheRevision === app.getDashboardCacheRevision(ledgerId)) {
          this.setData({ loading: false, monthSwitching: false, refreshing: false, loadingMore: false, dashboardError: true });
        }
      } finally {
        if (this._dashboardInFlightKey === viewKey && requestId === this._dashboardRequestId) {
          this._dashboardInFlightKey = '';
          this._dashboardInFlight = null;
          this._dashboardInFlightRevision = null;
        }
      }
    })();
    this._dashboardInFlight = request;
    return request;
  },

  /**
   * 上拉触底加载更多本月明细（游标分页 + expectedRevision 校验 + 同日无缝合并）
   */
  async onLoadMoreRecords() {
    if (
      !this.data.hasMore ||
      this.data.loadingMore ||
      this.data.loading ||
      this.data.refresherTriggered ||
      this._loadMoreInFlight
    ) return;
    const cursor = this._nextCursor;
    const bounds = this._loadedMonthBounds;
    const ledgerId = this.data.currentLedger && this.data.currentLedger._id;
    if (!cursor || !bounds || !ledgerId) return;
    if (bounds.ledgerId !== ledgerId || bounds.selectedMonth !== this.data.selectedMonth) return;

    const epoch = this._paginationEpoch || 0;
    const requestId = this._dashboardRequestId || 0;
    const cacheRevision = app.getDashboardCacheRevision(ledgerId);
    const token = (this._loadMoreToken || 0) + 1;
    this._loadMoreToken = token;
    this._loadMoreInFlight = true;
    this.setData({ loadingMore: true, loadMoreError: false });

    try {
      const payload = {
        ledgerId,
        start: bounds.start,
        end: bounds.end,
        pageSize: HOME_PAGE_SIZE,
        cursor,
        metadataMode: "none",
      };
      if (this._snapshotRevision !== null && this._snapshotRevision !== undefined) {
        payload.expectedRevision = this._snapshotRevision;
      }

      const recordsRes = await callCloud("record/list", payload, { showError: false, timeoutMs: 10000 });
      if (
        epoch !== (this._paginationEpoch || 0) ||
        requestId !== this._dashboardRequestId ||
        cacheRevision !== app.getDashboardCacheRevision(ledgerId)
      ) return;

      const incoming = (recordsRes && recordsRes.records) || [];
      if (!this._loadedRecordIds) {
        this._loadedRecordIds = new Set((this._rawRecords || []).map((item) => item && (item._id || item.id)).filter(Boolean));
      }
      const uniqueIncoming = incoming.filter((item) => {
        const id = item && (item._id || item.id);
        if (!id) return true;
        if (this._loadedRecordIds.has(id)) return false;
        this._loadedRecordIds.add(id);
        return true;
      });

      const nextHasMore = Boolean(recordsRes && recordsRes.hasMore && recordsRes.nextCursor);
      const nextCursor = nextHasMore ? recordsRes.nextCursor : null;
      const nextBoundaryDaySummary = nextHasMore ? (recordsRes.boundaryDaySummary || null) : null;

      this._rawRecords = (this._rawRecords || []).concat(uniqueIncoming);
      this._nextCursor = nextCursor;
      this._boundaryDaySummary = nextBoundaryDaySummary;
      this._loadedPageCount = (this._loadedPageCount || 1) + 1;

      const prevGroups = Array.isArray(this._groupedRecords)
        ? this._groupedRecords
        : (Array.isArray(this.data.groupedRecords) ? this.data.groupedRecords : []);
      const patch = {
        hasMore: nextHasMore,
        loadingMore: false,
        loadMoreError: false,
      };

      if (uniqueIncoming.length > 0) {
        const appendedGroups = this.groupRecordsByDate(uniqueIncoming, nextBoundaryDaySummary);
        if (prevGroups.length === 0) {
          this._groupedRecords = appendedGroups;
          patch.groupedRecords = appendedGroups;
        } else if (appendedGroups.length > 0) {
          const nextGroups = prevGroups.slice();
          const lastIdx = prevGroups.length - 1;
          const lastGroup = prevGroups[lastIdx];
          let startAppendIdx = 0;

          if (appendedGroups[0].date === lastGroup.date) {
            const mergedItems = (lastGroup.items || []).concat(appendedGroups[0].items || []);
            let dayExpenseCents = 0;
            let dayIncomeCents = 0;
            if (nextBoundaryDaySummary && String(nextBoundaryDaySummary.date || "").slice(0, 10) === lastGroup.date) {
              dayExpenseCents = Math.round((Number(nextBoundaryDaySummary.expense) || 0) * 100);
              dayIncomeCents = Math.round((Number(nextBoundaryDaySummary.income) || 0) * 100);
            } else {
              mergedItems.forEach((item) => {
                const cents = Math.round((Number(item.amount) || 0) * 100);
                if (item.isExpense) dayExpenseCents += cents;
                if (item.isIncome) dayIncomeCents += cents;
              });
            }
            const dayExpense = dayExpenseCents / 100;
            const dayIncome = dayIncomeCents / 100;
            const mergedLastGroup = {
              ...lastGroup,
              items: mergedItems,
              dayExpense,
              dayIncome,
              dayExpenseFormatted: dayExpense.toFixed(2),
              dayIncomeFormatted: dayIncome.toFixed(2),
            };
            nextGroups[lastIdx] = mergedLastGroup;
            patch[`groupedRecords[${lastIdx}]`] = mergedLastGroup;
            startAppendIdx = 1;
          }

          for (let i = startAppendIdx; i < appendedGroups.length; i++) {
            const targetIdx = nextGroups.length;
            nextGroups.push(appendedGroups[i]);
            patch[`groupedRecords[${targetIdx}]`] = appendedGroups[i];
          }
          this._groupedRecords = nextGroups;
        }
      }

      this.setData(patch);
    } catch (err) {
      if (
        epoch !== (this._paginationEpoch || 0) ||
        requestId !== this._dashboardRequestId ||
        cacheRevision !== app.getDashboardCacheRevision(ledgerId)
      ) return;
      const isSnapshotChanged = err && (err.code === "RECORD_SNAPSHOT_CHANGED" || err.message === "RECORD_SNAPSHOT_CHANGED");
      if (isSnapshotChanged) {
        this._loadMoreInFlight = false;
        this.setData({ loadingMore: false, loadMoreError: false });
        if (wx.showToast) {
          wx.showToast({ title: "账单已更新，已为你刷新最新明细", icon: "none", duration: 1800 });
        }
        await this.loadDashboardData(false, { forceResetPagination: true });
        return;
      }
      console.error("onLoadMoreRecords error:", err);
      this.setData({ loadingMore: false, loadMoreError: true });
    } finally {
      if (this._loadMoreToken === token) {
        this._loadMoreInFlight = false;
      }
    }
  },

  /**
   * 翻页失败后点击重试
   */
  retryLoadMore() {
    return this.onLoadMoreRecords();
  },

  formatCacheTime(timestamp) {
    const date = new Date(timestamp);
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  },

  retryDashboardLoad() {
    this.loadDashboardData(true, { forceResetPagination: true, force: true });
  },

  onDashboardCacheInvalidated(ledgerId) {
    if (!this.data.currentLedger || this.data.currentLedger._id !== ledgerId) return;
    this._dashboardRequestId = (this._dashboardRequestId || 0) + 1;
    this._dashboardInFlightKey = '';
    this._dashboardInFlight = null;
    this._dashboardCacheInvalidated = true;
    this._paginationEpoch = (this._paginationEpoch || 0) + 1;
    this._loadMoreInFlight = false;
    this._nextCursor = null;
    this.setData({ dashboardError: false, refreshing: true, loadingMore: false, loadMoreError: false });
  },

  /**
   * 将记录数组按日期归组并计算每日收支小计（支持边界日完整小计覆盖防跨页跳变）
   */
  groupRecordsByDate(records, boundaryDaySummary = null) {
    if (!Array.isArray(records) || records.length === 0) return [];

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const yesterdayDate = new Date(now.getTime() - 86400000);
    const yesterdayStr = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, "0")}-${String(yesterdayDate.getDate()).padStart(2, "0")}`;

    const weekDays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    const groupsMap = {};
    const seenIds = new Set();

    records.forEach((record) => {
      const recId = record && (record._id || record.id);
      if (recId) {
        if (seenIds.has(recId)) return;
        seenIds.add(recId);
      }
      const dateStr = (record.date || "").slice(0, 10);
      if (!groupsMap[dateStr]) {
        const d = new Date(dateStr.replace(/-/g, "/"));
        let dateLabel = `${d.getMonth() + 1}月${d.getDate()}日`;
        let tag = "";
        if (dateStr === todayStr) {
          tag = "今天";
        } else if (dateStr === yesterdayStr) {
          tag = "昨天";
        }
        const weekday = weekDays[d.getDay()] || "";
        const dateSectionTitle = `${d.getMonth() + 1}月${d.getDate()}日 ${weekday}`;

        groupsMap[dateStr] = {
          date: dateStr,
          dateLabel,
          dateSectionTitle,
          tag,
          weekday,
          dayExpense: 0,
          dayIncome: 0,
          items: [],
        };
      }

      const meta = getCategoryMeta(record.categoryIcon || record.categoryName);
      const amt = Number(record.amount) || 0;
      const isExpense = record.type === "expense";
      const isIncome = record.type === "income";
      const isTransfer = record.type === "transfer" || record.categoryName === "转账";

      if (isExpense) groupsMap[dateStr].dayExpense += amt;
      if (isIncome) groupsMap[dateStr].dayIncome += amt;

      // 提取时间显示 (如 "14:20")
      let displayTime = "";
      if (record.time) {
        displayTime = String(record.time).slice(0, 5);
      } else if (record.createdAt) {
        const cd = new Date(record.createdAt);
        if (!isNaN(cd.getTime())) {
          displayTime = `${String(cd.getHours()).padStart(2, "0")}:${String(cd.getMinutes()).padStart(2, "0")}`;
        }
      } else if (record.date && (record.date.includes("T") || record.date.includes(" "))) {
        const parts = record.date.split(/[T ]/);
        if (parts[1]) {
          displayTime = parts[1].slice(0, 5);
        }
      }

      let formattedAmount = "";
      if (isExpense) {
        formattedAmount = `-${amt.toFixed(2)}`;
      } else if (isIncome) {
        formattedAmount = `+${amt.toFixed(2)}`;
      } else {
        formattedAmount = `${amt.toFixed(2)}`;
      }

      groupsMap[dateStr].items.push({
        ...record,
        id: record._id || record.id,
        iconPath: meta.iconPath || "/icons/category/category-other.svg",
        color: meta.color || "#FACB16",
        categoryName: record.categoryName || record.parentCategory || meta.name || "其他",
        isExpense,
        isIncome,
        isTransfer,
        formattedAmount,
        displayFormattedAmount: formattedAmount,
        // 账户缺失时不虚构支付工具名：历史/导入记录可能没有 account 字段，
        // 显示「微信支付」会让用户误以为这笔钱出自真实账户（数据信任）。
        // 模板的 wx:if="{{record.displayAccount}}" 会在空串时自动隐藏账户胶囊。
        displayAccount: record.account || "",
        displayTime,
      });
    });

    // 若存在跨页边界日完整小计，覆盖对应分组小计避免翻页时数字跳变
    if (boundaryDaySummary && boundaryDaySummary.date) {
      const boundaryDate = String(boundaryDaySummary.date).slice(0, 10);
      if (groupsMap[boundaryDate]) {
        if (Number.isFinite(Number(boundaryDaySummary.expense))) {
          groupsMap[boundaryDate].dayExpense = Number(boundaryDaySummary.expense);
        }
        if (Number.isFinite(Number(boundaryDaySummary.income))) {
          groupsMap[boundaryDate].dayIncome = Number(boundaryDaySummary.income);
        }
      }
    }

    // 日期倒序排序
    return Object.keys(groupsMap)
      .sort((a, b) => b.localeCompare(a))
      .map((k) => ({
        ...groupsMap[k],
        dayExpenseFormatted: groupsMap[k].dayExpense.toFixed(2),
        dayIncomeFormatted: groupsMap[k].dayIncome.toFixed(2),
      }));
  },

  /**
   * 切换金额敏感隐私显示
   */
  toggleHideAmounts() {
    const nextVal = !this.data.hideAmounts;
    this.setData({ hideAmounts: nextVal });
    if (typeof app.setHideAmounts === "function") app.setHideAmounts(nextVal); else wx.setStorageSync("yueji_hide_amounts", nextVal);
  },

  /**
   * 账单工具与报告：唤起全新精美卡片式半屏抽屉
   */
  /**
   * 弹层退出动画：wx:if 直接卸载会让退出动画没有播放窗口。
   * 关闭时先置 overlayClosing 保留节点播放退出，动画结束后再真正卸载。
   */
  scheduleOverlayExit(name) {
    this.setData({ overlayClosing: name });
    if (this._overlayExitTimer) clearTimeout(this._overlayExitTimer);
    this._overlayExitTimer = setTimeout(() => {
      this._overlayExitTimer = null;
      if (this._pageUnloaded) return;
      this.setData({ overlayClosing: "" });
    }, 240);
  },

  openHomeMoreMenu() {
    this.setData({ showReportSheet: true, overlayClosing: "" });
  },

  closeHomeMoreMenu() {
    this.setData({ showReportSheet: false });
    this.scheduleOverlayExit("report");
  },

  onSelectReportItem(e) {
    const type = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type) || '';
    this.closeHomeMoreMenu();
    const selectedMonth = this.data.selectedMonth || "";
    const currentYear = selectedMonth ? selectedMonth.slice(0, 4) : String(new Date().getFullYear());
    const ledgerId = (this.data.currentLedger && this.data.currentLedger._id) || "";
    const hideAmount = this.data.hideAmounts;

    if (type === 'monthly') {
      wx.navigateTo({ url: `/pkg-report/report/share_card?month=${encodeURIComponent(selectedMonth)}&ledgerId=${encodeURIComponent(ledgerId)}&hideAmount=${hideAmount}` });
    } else if (type === 'annual') {
      wx.navigateTo({ url: `/pkg-report/report/annual_report?year=${encodeURIComponent(currentYear)}&ledgerId=${encodeURIComponent(ledgerId)}` });
    } else if (type === 'ledger') {
      wx.navigateTo({ url: "/pkg-ledger/ledgers/ledgers" });
    }
  },

  goToCalendar() {
    const ledgerId = (this.data.currentLedger && this.data.currentLedger._id) || "";
    const selectedMonth = this.data.selectedMonth || "";
    wx.navigateTo({ url: `/pkg-record/calendar/calendar?month=${encodeURIComponent(selectedMonth)}&ledgerId=${encodeURIComponent(ledgerId)}&hideAmount=${this.data.hideAmounts}` });
  },

  /**
   * 打开账本切换菜单
   */
  setLedgerSheetTabBarHidden(hidden) {
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ modalHidden: hidden });
  },

  onTapLedgerSelector() {
    this.setData({ showLedgerSheet: true, overlayClosing: "" });
    this.setLedgerSheetTabBarHidden(true);
  },

  closeLedgerSheet() {
    if (this.data.switchingLedgerId) return;
    this.setData({ showLedgerSheet: false });
    this.setLedgerSheetTabBarHidden(false);
    this.scheduleOverlayExit("ledger");
  },

  goToLedgerManagement() {
    if (this.data.switchingLedgerId) return;
    this.setData({ showLedgerSheet: false });
    this.setLedgerSheetTabBarHidden(false);
    wx.navigateTo({ url: "/pkg-ledger/ledgers/ledgers" });
  },

  async onSelectLedger(e) {
    if (this.data.switchingLedgerId) return;
    const ledgerId = e.currentTarget.dataset.id;
    const selected = this.data.ledgers.find((ledger) => ledger._id === ledgerId);
    if (!selected) return;
    if (this.data.currentLedger && this.data.currentLedger._id === ledgerId) {
      this.closeLedgerSheet();
      return;
    }
    this.setData({ switchingLedgerId: ledgerId });
    try {
      await callCloud("ledger/current/set", { ledgerId }, { showError: false });
      this.resetPaginationState({ clearScroll: true });
      this.setData({ currentLedger: selected, showLedgerSheet: false });
      this.setLedgerSheetTabBarHidden(false);
      app.setCurrentLedger(selected);
      this.loadDashboardData(true, { forceResetPagination: true });
    } catch (err) {
      wx.showToast({ title: "切换失败，请重试", icon: "none" });
      this.loadLedgersList({ force: true });
    } finally {
      this.setData({ switchingLedgerId: "" });
    }
  },

  /**
   * 统一收起当前已展开的左滑删除项
   */
  closeActiveSwipe() {
    if (!this.data.openedRecordId) return;
    this.setData({
      openedRecordId: "",
      swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
    });
  },

  /**
   * 从 groupedRecords 中查找指定 ID 的账单记录
   */
  findRecordById(recordId) {
    if (!recordId || !Array.isArray(this.data.groupedRecords)) return null;
    for (let i = 0; i < this.data.groupedRecords.length; i++) {
      const group = this.data.groupedRecords[i];
      const items = group && group.items;
      if (!Array.isArray(items)) continue;
      const found = items.find((item) => item && (item.id === recordId || item._id === recordId));
      if (found) return found;
    }
    return null;
  },

  /**
   * WXS 回调：拖动越过半宽阈值时触发轻微震动
   */
  onSwipeHalfThreshold() {
    if (typeof wx !== "undefined" && wx.vibrateShort) {
      wx.vibrateShort({ type: "light", fail() {} });
    }
  },

  /**
   * WXS 回调：左滑吸附展开删除按钮
   */
  onSwipeOpen(payload = {}) {
    const id = payload.id || "";
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    if (id && this.data.openedRecordId !== id) {
      this.setData({ openedRecordId: id });
    }
  },

  /**
   * WXS 回调：弹回或手动右滑收起
   */
  onSwipeClose(payload = {}) {
    const id = payload.id || "";
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    if (!id || this.data.openedRecordId === id) {
      if (this.data.openedRecordId) {
        this.setData({ openedRecordId: "" });
      }
    }
  },

  /**
   * WXS 回调：左滑超过一半宽度松手，直接唤起删除二次确认弹窗
   */
  onSwipeDirectDelete(payload = {}) {
    const id = payload.id || "";
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    const record = this.findRecordById(id);
    if (!record) {
      this.closeActiveSwipe();
      return;
    }
    this.setLedgerSheetTabBarHidden(true);
    this.setData({
      openedRecordId: id,
      showDeleteModal: true,
      overlayClosing: "",
      deletingRecord: record,
      deletingLoading: false,
    });
  },

  /**
   * 点击页面空白区域时自动收起已展开的删除项
   */
  onPageTap() {
    this.closeActiveSwipe();
  },

  /**
   * 单击流水项：直接跳转至明细详情页
   * 若当前已有展开的删除项，则优先收起展开项
   */
  onRecordTap(e) {
    if (Date.now() < (this._suppressNextTapUntil || 0)) {
      return;
    }
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    // 若当前或其它项处于滑开状态，点击收起而不跳转
    if (this.data.openedRecordId) {
      this.closeActiveSwipe();
      return;
    }

    // 直接跳转至明细详情页（附带预填充快照，实现零等待首屏）
    const currentLedger = this.data.currentLedger;
    const itemLedgerId = item.ledgerId || (currentLedger && currentLedger._id) || "";
    const matchesCurrentLedger = Boolean(currentLedger && currentLedger._id === itemLedgerId);
    navigateToRecordDetail({
      app,
      item,
      ledgerId: itemLedgerId,
      ledgerName: matchesCurrentLedger ? (currentLedger.name || "") : "",
      ledgerType: matchesCurrentLedger ? (currentLedger.type || "") : "",
    });
  },

  /**
   * 滑动快捷删除：唤起蜜记主题风自定义二次确认弹窗
   */
  onDeleteRecord(e) {
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    // 唤起自定义确认弹窗
    this.setLedgerSheetTabBarHidden(true);
    this.setData({
      showDeleteModal: true,
      overlayClosing: "",
      deletingRecord: item,
      deletingLoading: false,
    });
  },

  /**
   * 关闭自定义删除确认弹窗（同步弹回未删除的滑开行）
   */
  closeDeleteModal() {
    if (this.data.deletingLoading) return;
    this.setLedgerSheetTabBarHidden(false);
    this.setData({
      showDeleteModal: false,
      deletingRecord: null,
      deletingLoading: false,
    });
    this.closeActiveSwipe();
    this.scheduleOverlayExit("delete");
  },

  /**
   * 量取行高并播放左滑淡出 + 高度收缩补位动画（300ms ease-out）
   */
  animateAndRemoveRecord(recordId) {
    if (!recordId) return Promise.resolve();
    const animEnabled = !(this.data.appearance && this.data.appearance.animationEnabled === false);
    const applyLocalRemove = () => {
      const { groupedRecords: nextGroups } = removeRecordFromGroupedRecords(this.data.groupedRecords, recordId);
      const nextRaw = Array.isArray(this._rawRecords)
        ? this._rawRecords.filter((item) => item && (item._id || item.id) !== recordId)
        : [];
      this._rawRecords = nextRaw;
      this._groupedRecords = nextGroups;
      this.setData({
        groupedRecords: nextGroups,
        hasRecords: nextGroups.length > 0,
        removingRecordId: "",
        removingPhase: "",
        removingRecordHeight: 0,
        openedRecordId: "",
        swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
      });
    };

    if (!animEnabled) {
      applyLocalRemove();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const measureHeight = () => new Promise((resHeight) => {
        if (typeof wx === "undefined" || !wx.createSelectorQuery) {
          resHeight(64);
          return;
        }
        try {
          const query = wx.createSelectorQuery().in(this);
          query.select(`#swipe-cell-${recordId}`).boundingClientRect((rect) => {
            resHeight(rect && rect.height > 0 ? rect.height : 64);
          }).exec();
        } catch (_) {
          resHeight(64);
        }
      });

      measureHeight().then((height) => {
        if (this._pageUnloaded) {
          resolve();
          return;
        }
        this.setData({
          removingRecordId: recordId,
          removingRecordHeight: height,
          removingPhase: "lock",
        });

        if (this._removeLockTimer) clearTimeout(this._removeLockTimer);
        if (this._removeAnimTimer) clearTimeout(this._removeAnimTimer);

        this._removeLockTimer = setTimeout(() => {
          this._removeLockTimer = null;
          if (this._pageUnloaded) {
            resolve();
            return;
          }
          this.setData({ removingPhase: "collapse" });

          this._removeAnimTimer = setTimeout(() => {
            this._removeAnimTimer = null;
            if (!this._pageUnloaded) {
              applyLocalRemove();
            }
            resolve();
          }, 310);
        }, 20);
      });
    });
  },

  /**
   * 确认执行删除账单
   */
  async confirmDeleteRecord() {
    const record = this.data.deletingRecord;
    if (!record || this.data.deletingLoading) return;

    this.setData({ deletingLoading: true });

    try {
      await callCloud("record/delete", { recordId: record.id, syncVersion: record.syncVersion }, { showError: false });
      app.invalidateDashboardCache(this.data.currentLedger && this.data.currentLedger._id);

      // 重置弹窗状态
      this.setData({
        showDeleteModal: false,
        deletingRecord: null,
        deletingLoading: false,
        openedRecordId: "",
      });

      wx.showToast({
        title: "已删除",
        icon: "success",
        duration: 1500,
      });

      // 播放左滑淡出 + 高度收缩补位动画后，再静默刷新月度汇总与流水
      await this.animateAndRemoveRecord(record.id);
      await this.loadDashboardData(false, { forceResetPagination: true });
    } catch (err) {
      console.error("confirmDeleteRecord error:", err);
      this.setData({ deletingLoading: false });
      wx.showToast({
        title: (err && err.message) || "删除失败，请重试",
        icon: "none",
      });
    }
  },

  /**
   * 阻止弹窗蒙层穿透
   */
  preventTouchMove() {},
  preventBubble() {},

  /**
   * 跳转预算管理页
   */
  goToBudget() {
    wx.navigateTo({ url: "/pkg-ledger/budget/budget" });
  },

  /**
   * 跳转搜索页
   */
  goToSearch() {
    wx.navigateTo({ url: "/pkg-record/record/search" });
  },

  /**
   * 跳转记账页
   */
  goToAddRecord() {
    app.globalData.pendingRecordContext = { type: 'expense' };
    wx.navigateTo({
      url: "/pkg-record/record/editor",
      fail: () => wx.switchTab({ url: "/pages/record/editor" }),
    });
  },

  /**
   * 下拉刷新
   */
  async onRefreshRecords() {
    if (this.data.refresherTriggered) return;
    this._paginationEpoch = (this._paginationEpoch || 0) + 1;
    this._loadMoreInFlight = false;
    this.setData({
      refreshing: true,
      refresherTriggered: true,
      loadingMore: false,
      loadMoreError: false,
      openedRecordId: "",
      swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
    });
    try {
      await this.loadDashboardData(false, { forceResetPagination: true, force: true });
    } finally {
      this.setData({ refresherTriggered: false });
    }
  },
});
