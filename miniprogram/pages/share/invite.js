/**
 * 蜜蜂记账 - 小家账本邀请与加入 (invite.js)
 * 1:1 匹配 BeeCount Flutter InvitePage & JoinSharedLedgerPage
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

Page({
  data: {
    loading: true,
    activeTab: "invite", // 'invite' | 'join'
    ledgerId: "",
    ledgerName: "",
    isOwner: true,
    isShared: false,

    // 邀请生成状态
    inviteRole: "member", // 'member' | 'visitor'
    expiresOption: 24, // 24 | 72 | 168 (小时)
    generatedToken: "",
    formattedCode: "",
    expiresAtText: "",
    isGenerating: false,

    // 加入账本状态
    inputCode: "",
    isPreviewing: false,
    previewData: null,
    isJoining: false,

    // 安全区域
    safeBottom: 0,
  },

  onLoad(options) {
    this.initSafeArea();

    // 如果携带了 inviteCode 参数（例如通过微信卡片分享进入）
    if (options && options.inviteCode) {
      const code = String(options.inviteCode).toUpperCase().replace(/[\s-]/g, "");
      this.setData({
        activeTab: "join",
        inputCode: code,
      });
      this.initLedgerAndLoad(() => {
        this.onPreviewInvite();
      });
    } else {
      this.initLedgerAndLoad();
    }
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initLedgerAndLoad(callback) {
    app.whenLoginReady((loginData) => {
      const currentLedger = loginData.currentLedger || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ loading: false });
        if (callback) callback();
        return;
      }

      const ledgerId = currentLedger._id || "";
      const isOwner = !currentLedger.type || currentLedger.type !== "shared" || currentLedger.role === "owner" || currentLedger.myRole === "owner";
      const isShared = currentLedger.type === "shared";

      this.setData({
        loading: false,
        ledgerId,
        ledgerName: currentLedger.name || "我的小家账本",
        isOwner,
        isShared,
      });

      if (callback) callback();
    });
  },

  // 切换邀请/加入 Tab
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
  },

  // 切换邀请过期时长
  onSelectExpiry(e) {
    const hours = Number(e.currentTarget.dataset.hours);
    this.setData({ expiresOption: hours });
  },

  // 生成邀请码
  async onGenerateInvite() {
    const { ledgerId, inviteRole, isOwner } = this.data;

    if (!isOwner) {
      wx.showToast({ title: "仅账本所有者可发起邀请", icon: "none" });
      return;
    }

    this.setData({ isGenerating: true });
    wx.showLoading({ title: "正在生成邀请码...", mask: true });

    try {
      const res = await callCloud("invite/create", {
        ledgerId,
        mode: inviteRole,
      });

      const token = res.token || "";
      let formatted = token;
      if (token.length === 8) {
        formatted = `${token.slice(0, 4)} ${token.slice(4)}`;
      }

      let expiresText = "24小时内有效";
      if (res.expiresAt) {
        const d = new Date(res.expiresAt);
        expiresText = `有效期至 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      }

      this.setData({
        isGenerating: false,
        generatedToken: token,
        formattedCode: formatted,
        expiresAtText: expiresText,
      });

      wx.hideLoading();
      wx.showToast({ title: "邀请码已生成", icon: "success" });
    } catch (err) {
      this.setData({ isGenerating: false });
      wx.hideLoading();
      console.error("[InvitePage] onGenerateInvite error:", err);
      wx.showToast({ title: err.message || "生成邀请码失败", icon: "none" });
    }
  },

  // 复制邀请码
  onCopyCode() {
    const { generatedToken } = this.data;
    if (!generatedToken) return;

    wx.setClipboardData({
      data: generatedToken,
      success: () => {
        wx.showToast({ title: "邀请码已复制", icon: "success" });
      },
    });
  },

  // 重新生成
  onResetInvite() {
    this.setData({
      generatedToken: "",
      formattedCode: "",
      expiresAtText: "",
    });
  },

  // 输入邀请码
  onCodeInput(e) {
    const val = String(e.detail.value || "").toUpperCase().replace(/[\s-]/g, "");
    this.setData({
      inputCode: val,
      previewData: null,
    });
  },

  // 预览待加入账本
  async onPreviewInvite() {
    const { inputCode } = this.data;
    if (!inputCode || inputCode.length < 6) {
      wx.showToast({ title: "请输入完整8位邀请码", icon: "none" });
      return;
    }

    this.setData({ isPreviewing: true });
    wx.showLoading({ title: "正在查询账本...", mask: true });

    try {
      const preview = await callCloud("invite/preview", {
        inviteCode: inputCode,
      });

      this.setData({
        isPreviewing: false,
        previewData: preview,
      });

      wx.hideLoading();
    } catch (err) {
      this.setData({ isPreviewing: false });
      wx.hideLoading();
      console.error("[InvitePage] onPreviewInvite error:", err);
      wx.showToast({ title: err.message || "无效或已过期的邀请码", icon: "none" });
    }
  },

  // 确认加入账本
  async onConfirmJoin() {
    const { inputCode, previewData } = this.data;
    if (!inputCode) return;

    if (previewData && previewData.already) {
      wx.showToast({ title: "你已经是该账本成员", icon: "none" });
      return;
    }

    this.setData({ isJoining: true });
    wx.showLoading({ title: "正在加入账本...", mask: true });

    try {
      const result = await callCloud("invite/join-token", {
        inviteToken: inputCode,
      });

      // 更新全局账本
      if (result && result.ledger) {
        app.globalData.currentLedger = result.ledger;
      }

      wx.hideLoading();
      this.setData({ isJoining: false });

      wx.showModal({
        title: "加入成功",
        content: `恭喜加入小家账本「${(previewData && previewData.ledgerName) || "共享账本"}」，快去开启记账吧！`,
        showCancel: false,
        confirmColor: "#F8C91C",
        success: () => {
          wx.switchTab({ url: "/pages/index/index" });
        },
      });
    } catch (err) {
      this.setData({ isJoining: false });
      wx.hideLoading();
      console.error("[InvitePage] onConfirmJoin error:", err);
      wx.showToast({ title: err.message || "加入账本失败", icon: "none" });
    }
  },

  // 微信分享配置
  onShareAppMessage() {
    const { ledgerName, generatedToken } = this.data;
    const title = `【蜜蜂记账】邀请你加入小家账本「${ledgerName || "小家"}」共同协作`;
    const path = `/pages/share/invite?inviteCode=${generatedToken}`;

    return {
      title,
      path,
      imageUrl: "/images/launcher_legacy.png",
    };
  },
});
