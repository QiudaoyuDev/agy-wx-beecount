const app = getApp();
const { callCloud } = require("../../utils/cloud");
const appearance = require("../../utils/appearance");

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[\s-]/g, "");
}
function validCode(code) {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}

Page({
  data: {
    loading: true, activeTab: "invite", ledgerId: "", ledgerName: "",
    isOwner: false, isShared: false, ledgerUnavailable: false,
    generatedToken: "", formattedCode: "", expiresAtText: "", generatedMode: "", selectedMode: "member",
    isGenerating: false, inputCode: "", isPreviewing: false, previewData: null,
    isJoining: false, safeBottom: 0, appearance: {}, appearanceVisible: false, darkMode: false,
    showJoinSuccessModal: false, joinSuccessTitle: "", joinSuccessContent: "",
  },

  onLoad(options = {}) {
    const sys = app.globalData.safeAreaInsets || {};
    const code = normalizeCode(options.inviteCode);
    this._themeChangeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeChangeListener);
    this._unsubscribeAppearance = appearance.subscribe((resolved) => this.applyTheme(resolved));
    this.setData({ safeBottom: sys.bottom || 0, activeTab: code || options.tab === "join" ? "join" : "invite", inputCode: code });
    app.whenLoginReady(async (loginData) => {
      if (this._unloaded) return;
      const requestedId = options.ledgerId ? String(options.ledgerId) : "";
      let ledger = loginData.currentLedger || app.globalData.currentLedger;
      try {
        if (requestedId) {
          const result = await callCloud("ledger/list", {}, { showError: false });
          ledger = (result.ledgers || []).find((item) => item._id === requestedId) || null;
        }
        if (this._unloaded) return;
        const openid = loginData.openid || app.globalData.openid;
        this.setData({
          loading: false,
          ledgerId: ledger && ledger._id || "",
          ledgerName: ledger && ledger.name || "",
          isOwner: !!(ledger && openid && ledger.ownerOpenid === openid),
          isShared: !!(ledger && ledger.type === "shared"),
          ledgerUnavailable: !ledger || !ledger._id,
        });
      } catch (err) {
        if (this._unloaded) return;
        this.setData({ loading: false, ledgerUnavailable: true });
        wx.showToast({ title: "无法获取指定账本，请重试", icon: "none" });
      }
      if (code && !this._unloaded) this.onPreviewInvite();
    });
  },
  onShow() { this.setData({ appearanceVisible: true }); this.applyTheme(); },
  onHide() { this.setData({ appearanceVisible: false }); },
  onUnload() {
    this._unloaded = true;
    if (wx.offThemeChange && this._themeChangeListener) wx.offThemeChange(this._themeChangeListener);
    if (this._unsubscribeAppearance) this._unsubscribeAppearance();
  },
  applyTheme(resolved) {
    const current = resolved || appearance.getResolvedAppearance();
    let darkMode = false;
    try { darkMode = (wx.getSystemInfoSync && wx.getSystemInfoSync().theme === "dark"); } catch (_) {}
    this.setData({ appearance: current, darkMode });
    appearance.applyThemeBackgrounds(current, undefined, true);
    const color = darkMode ? '#24292E' : (current.primaryColor || '#F8C91C');
    if (wx.setNavigationBarColor) wx.setNavigationBarColor({ frontColor: darkMode ? '#FFFFFF' : '#000000', backgroundColor: color, animation: { duration: 180, timingFunc: 'easeIn' } });
  },
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab || this.data.isGenerating || this.data.isPreviewing || this.data.isJoining) return;
    if (tab === "invite" || tab === "join") this.setData({ activeTab: tab });
  },
  onSelectMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!this.data.isShared || !this.data.isOwner || this.data.isGenerating || this.data.generatedToken) return;
    if (mode === "member" || mode === "visitor") this.setData({ selectedMode: mode });
  },
  async onGenerateInvite() {
    const { ledgerId, isOwner, isShared, isGenerating, generatedToken, selectedMode } = this.data;
    if (isGenerating || generatedToken) return;
    if (!ledgerId || !isOwner) {
      wx.showToast({ title: ledgerId ? "仅账本所有者可发起邀请" : "账本不可用", icon: "none" });
      return;
    }
    this.setData({ isGenerating: true });
    try {
      const res = await callCloud("invite/create", { ledgerId, mode: isShared ? selectedMode : "visitor" }, { showError: false });
      if (!validCode(res.token)) throw new Error("邀请码生成结果无效");
      const d = new Date(Number(res.expiresAt));
      const expiry = Number.isNaN(d.getTime()) ? "有效期限以服务端为准" : `有效期至 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      this.setData({ generatedToken: res.token, formattedCode: `${res.token.slice(0, 4)} ${res.token.slice(4)}`, expiresAtText: expiry, generatedMode: res.mode });
    } catch (err) {
      wx.showToast({ title: err.message || "生成邀请码失败", icon: "none" });
    } finally { this.setData({ isGenerating: false }); }
  },
  onCopyCode() {
    if (this.data.generatedToken) wx.setClipboardData({ data: this.data.generatedToken });
  },
  onResetInvite() {
    this.setData({ generatedToken: "", formattedCode: "", expiresAtText: "", generatedMode: "" });
  },
  onCodeInput(e) {
    this.setData({ inputCode: normalizeCode(e.detail.value), previewData: null });
  },
  onEditCode() {
    if (!this.data.isPreviewing && !this.data.isJoining) this.setData({ previewData: null });
  },
  onPasteCode() {
    if (this.data.isPreviewing || this.data.isJoining) return;
    wx.getClipboardData({
      success: (result) => {
        if (this._unloaded || this.data.isPreviewing || this.data.isJoining) return;
        const code = normalizeCode(result.data);
        if (!code) {
          wx.showToast({ title: "剪贴板没有内容", icon: "none" });
          return;
        }
        this.setData({ inputCode: code, previewData: null });
      },
    });
  },
  async onPreviewInvite() {
    const { inputCode, isPreviewing, isJoining } = this.data;
    if (isPreviewing || isJoining) return;
    if (!validCode(inputCode)) {
      wx.showToast({ title: "请输入有效的8位邀请码", icon: "none" });
      return;
    }
    if (wx.hideKeyboard) wx.hideKeyboard();
    this.setData({ isPreviewing: true, previewData: null });
    try {
      const preview = await callCloud("invite/preview", { inviteCode: inputCode }, { showError: false });
      if (this.data.inputCode === inputCode && !this._unloaded) this.setData({ previewData: preview });
    } catch (err) {
      if (this.data.inputCode === inputCode && !this._unloaded) wx.showToast({ title: err.message || "查询失败，请重试", icon: "none" });
    } finally { if (!this._unloaded) this.setData({ isPreviewing: false }); }
  },
  async onConfirmJoin() {
    const { inputCode, previewData, isJoining, isPreviewing } = this.data;
    if (isJoining || isPreviewing || !validCode(inputCode) || !previewData || previewData.already) return;
    this.setData({ isJoining: true });
    try {
      const result = await callCloud("invite/join-token", { inviteToken: inputCode }, { showError: false });
      this.setData({
        previewData: { ...previewData, already: true },
        showJoinSuccessModal: true,
        joinSuccessTitle: result.already ? "已加入账本" : "加入成功",
        joinSuccessContent: `你已加入「${previewData.ledgerName || "共享账本"}」。可在账本管理中切换使用。`,
      });
    } catch (err) {
      wx.showToast({ title: err.message || "加入失败，请重试", icon: "none" });
    } finally { if (!this._unloaded) this.setData({ isJoining: false }); }
  },
  onCloseJoinSuccessModal() {
    this.setData({ showJoinSuccessModal: false });
    wx.switchTab({ url: "/pages/index/index" });
  },
  onShareAppMessage() {
    const { ledgerName, generatedToken } = this.data;
    return {
      title: generatedToken ? `邀请你加入账本「${ledgerName || "小家账本"}」` : "悦记账本",
      path: generatedToken ? `/pages/share/invite?inviteCode=${encodeURIComponent(generatedToken)}` : "/pages/index/index",
      imageUrl: "/images/launcher_legacy.png",
    };
  },
});
