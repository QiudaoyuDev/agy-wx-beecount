/**
 * 悦记 - 我的/个人中心 (pages/mine/mine.js)
 * 1:1 对齐 Flutter BeeCount MinePage 视觉与功能架构
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

Page({
  data: {
    appVersion: "1.0.0",
    user: null,
    currentLedger: null,
    stats: {
      recordDays: 1,
      recordCount: 0,
      ledgerCount: 1,
    },
    loading: true,
    refreshing: false,

    // 修改昵称弹窗
    showEditNickModal: false,
    editingNickName: "",
    submitting: false,
  },

  onLoad() {
    app.whenLoginReady((loginData) => {
      this.initUserData(loginData);
      this.loadUserData();
    });
  },

  onShow() {
    if (app.globalData.isLoggedIn) {
      this.loadUserData(false);
    }
  },

  /**
   * 从登录初始数据恢复
   */
  initUserData(data) {
    if (!data) return;
    const user = data.user || null;
    const currentLedger = data.currentLedger || app.globalData.currentLedger;
    const stats = data.stats || {};

    let days = 1;
    if (user && user.createdAt) {
      const created = new Date(user.createdAt).getTime();
      const diff = Math.max(0, Date.now() - created);
      days = Math.max(1, Math.ceil(diff / (24 * 3600 * 1000)));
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
    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const data = await callCloud("auth/login", {}, { showError: false });
      if (data) {
        this.initUserData(data);
        if (data.currentLedger) {
          app.setCurrentLedger(data.currentLedger);
        }
      }
      this.setData({ loading: false, refreshing: false });
    } catch (err) {
      console.warn("loadUserData fail:", err);
      this.setData({ loading: false, refreshing: false });
    }
  },

  /**
   * 打开修改昵称对话框
   */
  openEditNickModal() {
    const currentNick = (this.data.user && this.data.user.nickName) || "";
    this.setData({
      showEditNickModal: true,
      editingNickName: currentNick,
    });
  },

  /**
   * 关闭修改昵称对话框
   */
  closeEditNickModal() {
    this.setData({ showEditNickModal: false });
  },

  /**
   * 昵称输入
   */
  onNickInput(e) {
    this.setData({ editingNickName: e.detail.value });
  },

  /**
   * 提交昵称变更
   */
  async submitEditNickName() {
    const { editingNickName, submitting, user } = this.data;
    if (submitting) return;

    const trimmed = (editingNickName || "").trim();
    if (!trimmed) {
      wx.showToast({ title: "昵称不能为空", icon: "none" });
      return;
    }
    if (trimmed.length > 16) {
      wx.showToast({ title: "昵称最多16个字符", icon: "none" });
      return;
    }

    this.setData({ submitting: true });
    try {
      wx.showLoading({ title: "保存中...", mask: true });
      const res = await callCloud("auth/profile/update", { nickName: trimmed });

      const updatedUser = (res && res.user) || { ...user, nickName: trimmed };
      app.globalData.user = updatedUser;

      wx.hideLoading();
      wx.showToast({ title: "昵称已修改", icon: "success" });

      this.setData({
        user: updatedUser,
        showEditNickModal: false,
        submitting: false,
      });
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
    }
  },

  /**
   * 页面导航跳转
   */
  navigateTo(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.vibrateShort && wx.vibrateShort({ type: "light" });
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
