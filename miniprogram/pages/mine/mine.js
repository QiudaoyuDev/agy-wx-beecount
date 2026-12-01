/**
 * 蜜记 - 我的/个人中心 (pages/mine/mine.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { dataCache, STALE_TIMES } = require("../../utils/data-cache");

Page({
  data: {
    appVersion: "0.0.31",
    user: null,
    cachedAvatarUrl: "",
    currentLedger: null,
    stats: {
      recordDays: 1,
      recordCount: 0,
      ledgerCount: 1,
    },
    loading: true,
    loadError: false,
    refreshing: false,
  },

  onLoad() {
    this._loadSeq = 0;
    this._skipNextOnShow = true;

    // 优先读取本地持久化头像，作为独立兜底字段保存，避免提前构造 user 跳过骨架屏
    const cachedAvatar = wx.getStorageSync("user_avatar");
    if (cachedAvatar) {
      this.setData({ cachedAvatarUrl: cachedAvatar });
    }

    const unsub = app.whenLoginReady((loginData) => {
      this.initUserData(loginData);
      this.loadUserData();
    });
    if (typeof unsub === "function") {
      this._unsubLoginReady = unsub;
    }
  },

  onShow() {
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 });
    }
    const skipFirst = Boolean(this._skipNextOnShow);
    this._skipNextOnShow = false;
    if (app.globalData && app.globalData.isLoggedIn) {
      const prevLedgerId = this.data.currentLedger && this.data.currentLedger._id;
      const nextLedgerId = app.globalData.currentLedger && app.globalData.currentLedger._id;
      const ledgerChanged = Boolean(prevLedgerId && nextLedgerId && prevLedgerId !== nextLedgerId);
      const patch = {};
      if (app.globalData.user) patch.user = app.globalData.user;
      if (app.globalData.currentLedger) patch.currentLedger = app.globalData.currentLedger;
      if (Object.keys(patch).length > 0) {
        this.setData(patch);
      }
      if (skipFirst && !ledgerChanged) {
        return;
      }
      const openid = app.globalData.openid || "";
      const userRev = typeof app.getDomainRevision === "function" ? app.getDomainRevision("user", openid) : 0;
      const cached = (!ledgerChanged && openid)
        ? dataCache.get("meta", "userProfile", {
            openid,
            domainRevision: userRev,
            staleTimeMs: STALE_TIMES.USER_MS,
          })
        : { hit: false, fresh: false };
      if (cached.hit && cached.fresh) {
        if (this.data.loading) this.setData({ loading: false });
        return;
      }
      this.loadUserData(false);
    }
  },

  onUnload() {
    if (typeof this._unsubLoginReady === "function") {
      this._unsubLoginReady();
      this._unsubLoginReady = null;
    }
  },

  /**
   * 从登录或服务端快照恢复用户资料与记账统计
   */
  initUserData(data) {
    if (!data) return;
    const rawUser = data.user || null;
    const user = rawUser ? { ...rawUser } : null;
    const currentLedger =
      data.currentLedger || (app.globalData && app.globalData.currentLedger) || null;
    const stats = data.stats || {};

    let days = 1;
    if (user && user.createdAt) {
      const created = new Date(user.createdAt).getTime();
      if (Number.isFinite(created)) {
        const diff = Math.max(0, Date.now() - created);
        days = Math.max(1, Math.ceil(diff / (24 * 3600 * 1000)));
      }
    }

    const cachedAvatar = wx.getStorageSync("user_avatar");
    if (user) {
      if (cachedAvatar && (!user.avatarUrl || user.avatarUrl.startsWith("/images/"))) {
        user.avatarUrl = cachedAvatar;
      } else if (user.avatarUrl) {
        wx.setStorageSync("user_avatar", user.avatarUrl);
      }
    }

    this.setData({
      user,
      currentLedger,
      stats: {
        recordDays: days,
        recordCount: stats.recordCount || 0,
        ledgerCount: stats.ledgerCount || 1,
      },
    });
  },

  /**
   * 刷新拉取最新用户资料与记账统计
   */
  async loadUserData(showLoading = true) {
    const seq = (this._loadSeq || 0) + 1;
    this._loadSeq = seq;
    const openid = (app.globalData && app.globalData.openid) || "";
    const userRev = typeof app.getDomainRevision === "function" ? app.getDomainRevision("user", openid) : 0;

    if (showLoading) {
      this.setData({ loading: true });
    }

    const userAtRequest = app.globalData && app.globalData.user;
    try {
      const data = await callCloud("user/stats/get", {}, { showError: false });
      if (seq !== this._loadSeq) return;
      if (data && app.globalData && userAtRequest !== app.globalData.user) {
        data.user = app.globalData.user;
      }
      if (data) {
        this.initUserData(data);
        if (data.currentLedger && typeof app.setCurrentLedger === "function") {
          app.setCurrentLedger(data.currentLedger);
        }
        if (openid) {
          dataCache.set("meta", "userProfile", data, {
            openid,
            domainRevision: userRev,
            tag: "user",
          });
        }
      }
      this.setData({ loading: false, loadError: false, refreshing: false });
    } catch (err) {
      if (seq !== this._loadSeq) return;
      console.warn("loadUserData fail:", err);
      this.setData({ loading: false, loadError: !this.data.user, refreshing: false });
    }
  },

  openProfileEdit() {
    wx.navigateTo({ url: "/pkg-settings/profile-edit/profile-edit" });
  },

  preventBubble() {},
  preventTouchMove() {},

  /**
   * 页面导航跳转
   */
  navigateTo(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.navigateTo({ url });
  },

  /**
   * 下拉刷新
   */
  async onPullDownRefresh() {
    this.setData({ refreshing: true });
    await this.loadUserData(false);
    wx.stopPullDownRefresh();
  },
});
