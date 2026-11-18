/**
 * 悦记 - 我的/个人中心 (pages/mine/mine.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

Page({
  data: {
    appVersion: "1.0.0",
    user: null,
    currentLedger: null,
    greeting: {
      text: "早安",
      icon: "/icons/ui/Sun.svg",
    },
    stats: {
      recordDays: 1,
      recordCount: 0,
      ledgerCount: 1,
    },
    loading: true,
    refreshing: false,
    canChooseAvatar: true,

    // 修改昵称弹窗
    showEditNickModal: false,
    editingNickName: "",
    submitting: false,
  },

  onLoad() {
    this.updateGreeting();
    const canChooseAvatar =
      typeof wx.canIUse === "function"
        ? wx.canIUse("button.open-type.chooseAvatar")
        : true;
    this.setData({ canChooseAvatar });

    // 优先读取本地持久化头像，提升初次加载体验
    const cachedAvatar = wx.getStorageSync("user_avatar");
    if (cachedAvatar) {
      const currentUser = this.data.user || {};
      this.setData({
        user: { ...currentUser, avatarUrl: cachedAvatar },
      });
    }

    app.whenLoginReady((loginData) => {
      this.initUserData(loginData);
      this.loadUserData();
    });
  },

  onShow() {
    this.updateGreeting();
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 });
    }
    if (app.globalData.isLoggedIn) {
      if (app.globalData.user) this.setData({ user: app.globalData.user });
      this.loadUserData(false);
    }
  },

  /**
   * 动态计算问候语 (早安 🌅 / 午安 ☀️ / 晚安 🌙)
   */
  updateGreeting() {
    const h = new Date().getHours();
    let text = "早安";
    let icon = "/icons/ui/Sun.svg";

    if (h >= 5 && h < 11) {
      text = "早安";
      icon = "/icons/ui/Sun.svg";
    } else if (h >= 11 && h < 13) {
      text = "午安";
      icon = "/icons/ui/Sun.svg";
    } else if (h >= 13 && h < 18) {
      text = "下午好";
      icon = "/icons/ui/Sun.svg";
    } else if (h >= 18 && h < 23) {
      text = "晚上好";
      icon = "/icons/ui/Moon.svg";
    } else {
      text = "晚安";
      icon = "/icons/ui/Moon.svg";
    }

    this.setData({
      greeting: { text, icon },
    });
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
   * 微信开放能力头像选择回调 (open-type="chooseAvatar")
   */
  onChooseAvatar(e) {
    const avatarUrl = e && e.detail && e.detail.avatarUrl;
    if (avatarUrl) {
      this.handleAvatarUpdate(avatarUrl);
    } else {
      console.warn("onChooseAvatar returned empty avatarUrl, fallback to chooseMedia");
      this.chooseMediaFallback();
    }
  },

  /**
   * 点击头像备用触发逻辑（当 open-type="chooseAvatar" 在某些端不可用时兜底）
   */
  onAvatarTap() {
    if (!this.data.canChooseAvatar) {
      this.chooseMediaFallback();
    }
  },

  /**
   * 降级使用 wx.chooseMedia / wx.chooseImage 选择头像
   */
  chooseMediaFallback() {
    if (typeof wx.chooseMedia === "function") {
      wx.chooseMedia({
        count: 1,
        mediaType: ["image"],
        sizeType: ["compressed"],
        sourceType: ["album", "camera"],
        success: (res) => {
          const tempFilePath =
            res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
          if (tempFilePath) {
            this.handleAvatarUpdate(tempFilePath);
          }
        },
        fail: (err) => {
          if (err && err.errMsg && !err.errMsg.includes("cancel")) {
            console.warn("chooseMedia fallback failed:", err);
          }
        },
      });
    } else if (typeof wx.chooseImage === "function") {
      wx.chooseImage({
        count: 1,
        sizeType: ["compressed"],
        sourceType: ["album", "camera"],
        success: (res) => {
          const tempFilePath = res.tempFilePaths && res.tempFilePaths[0];
          if (tempFilePath) {
            this.handleAvatarUpdate(tempFilePath);
          }
        },
        fail: (err) => {
          if (err && err.errMsg && !err.errMsg.includes("cancel")) {
            console.warn("chooseImage fallback failed:", err);
          }
        },
      });
    }
  },

  /**
   * 处理头像更新：立即乐观更新 UI、本地持久化存储并异步同步至云端
   */
  async handleAvatarUpdate(avatarUrl) {
    if (!avatarUrl) return;

    // 1. 本地持久化缓存，确保存储 user_avatar
    try {
      wx.setStorageSync("user_avatar", avatarUrl);
    } catch (e) {
      console.warn("setStorageSync user_avatar failed:", e);
    }

    // 2. 立即更新界面与全局用户数据，零延迟响应用户交互
    const currentUser = this.data.user || {};
    const updatedUser = {
      ...currentUser,
      avatarUrl,
    };
    this.setData({
      user: updatedUser,
    });
    if (app && app.globalData) {
      app.globalData.user = updatedUser;
    }
    wx.showToast({ title: "头像已更新", icon: "success" });

    // 3. 异步尝试同步至云端
    if (wx.cloud && typeof wx.cloud.uploadFile === "function") {
      try {
        const ext = avatarUrl.split(".").pop() || "jpg";
        const userIdentifier = updatedUser._id || updatedUser.userNo || "user";
        const cloudPath = `avatars/${userIdentifier}_${Date.now()}.${ext}`;

        const uploadRes = await wx.cloud.uploadFile({
          cloudPath,
          filePath: avatarUrl,
        });

        if (uploadRes && uploadRes.fileID) {
          const cloudAvatarUrl = uploadRes.fileID;
          wx.setStorageSync("user_avatar", cloudAvatarUrl);

          const res = await callCloud(
            "auth/profile/update",
            {
              avatarUrl: cloudAvatarUrl,
              nickName: updatedUser.nickName || "小家成员",
            },
            { showError: false }
          );

          if (res && res.user) {
            const syncedUser = { ...updatedUser, ...res.user };
            this.setData({ user: syncedUser });
            if (app && app.globalData) {
              app.globalData.user = syncedUser;
            }
          }
        }
      } catch (cloudErr) {
        // 失败仅记日志，不阻塞用户使用本地已选头像
        console.warn("[Mine] Sync avatar to cloud failed (non-blocking):", cloudErr);
      }
    }
  },

  /**
   * 刷新拉取最新用户资料与记账统计
   */
  async loadUserData(showLoading = true) {
    if (showLoading) {
      this.setData({ loading: true });
    }

    const userAtRequest = app.globalData.user;
    try {
      const data = await callCloud("auth/login", {}, { showError: false });
      if (data && userAtRequest !== app.globalData.user) {
        data.user = app.globalData.user;
      }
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
      wx.showToast({ title: err.message || "更新失败", icon: "none" });
    }
  },

  openProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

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
    this.updateGreeting();
    await this.loadUserData(false);
    wx.stopPullDownRefresh();
  },
});
