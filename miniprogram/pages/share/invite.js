// miniprogram/pages/share/invite.js
// 账本协同邀请：发起邀请 / 加入账本 / 生成后的凭证管理。
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const appearance = require("../../utils/appearance");

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[\s-]/g, "");
}
function validCode(code) {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}
/** 8 位邀请码统一以 XXXX XXXX 分组展示，与成员管理页保持一致。 */
function formatGroupedCode(value) {
  const raw = normalizeCode(value).slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)} ${raw.slice(4)}` : raw;
}
/** 把后端返回的中文错误映射成「出了什么问题 + 下一步怎么做」。 */
function describeInviteError(err) {
  const message = String((err && err.message) || "网络异常，请稍后重试");
  if (/过期/.test(message)) return { title: "邀请码已过期", hint: "请让账本所有者重新生成一枚邀请码" };
  if (/已使用|已被使用|已领取/.test(message)) return { title: "邀请码已被使用", hint: "一枚邀请码仅供一位新成员使用，请重新获取" };
  if (/撤销|失效/.test(message)) return { title: "邀请码已撤销或失效", hint: "所有者已作废该邀请，请重新获取" };
  if (/次数过多|稍后/.test(message)) return { title: "尝试次数过多", hint: "请稍等一分钟后再试，不要连续重复提交" };
  if (/格式|无效|不正确/.test(message)) return { title: "邀请码无效", hint: "请核对 8 位邀请码，或让所有者重新发送" };
  if (/连接|超时|timeout|网络/.test(message)) return { title: "网络连接失败", hint: "请检查网络后点击「重试验证」" };
  return { title: "验证失败", hint: "请稍后重试，或联系账本所有者重新发送邀请" };
}
function formatExpiry(expiresAt) {
  const d = new Date(Number(expiresAt));
  if (Number.isNaN(d.getTime())) return "有效期限以服务端判定为准";
  const pad = (n) => String(n).padStart(2, "0");
  return `有效期至 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}（以服务端为准）`;
}
function safeToast(title) {
  if (wx && typeof wx.showToast === "function") wx.showToast({ title, icon: "none" });
}

Page({
  data: {
    loading: true, activeTab: "invite", ledgerId: "", ledgerName: "",
    isOwner: false, isShared: false, ledgerUnavailable: false,
    generatedToken: "", generatedInviteId: "", formattedCode: "", expiresAtText: "", generatedMode: "",
    selectedMode: "member", isGenerating: false,
    inputCode: "", inputCodeDisplay: "", isPreviewing: false, previewData: null,
    codeInputError: "", previewErrorTitle: "", previewErrorHint: "",
    isJoining: false, safeBottom: 0, appearance: {}, appearanceVisible: false, darkMode: false,
    showJoinSuccessModal: false, joinSuccessTitle: "", joinSuccessContent: "", joinConfirmText: "进入账本",
    showResetConfirm: false, resetBusy: false,
    showRevokeConfirm: false, revokeBusy: false,
    sharePreviewTitle: "", validityText: "生成后 24 小时内有效（以服务端判定为准）",
  },

  onLoad(options = {}) {
    const sys = app.globalData.safeAreaInsets || {};
    const code = normalizeCode(options.inviteCode);
    this._themeChangeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeChangeListener);
    this._unsubscribeAppearance = appearance.subscribe((resolved) => this.applyTheme(resolved));
    this.setData({
      safeBottom: sys.bottom || 0,
      activeTab: code || options.tab === "join" ? "join" : "invite",
      inputCode: code,
      inputCodeDisplay: formatGroupedCode(code),
    });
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
          sharePreviewTitle: `邀请你加入账本「${(ledger && ledger.name) || "共享账本"}」`,
        });
      } catch (err) {
        if (this._unloaded) return;
        this.setData({ loading: false, ledgerUnavailable: true });
        safeToast("无法获取指定账本，请重试");
      }
      if (code && !this._unloaded) this.onPreviewInvite();
    });
  },
  onShow() {
    this.setData({ appearanceVisible: true });
    this.applyTheme();
    try {
      const tabBar = this.getTabBar && this.getTabBar();
      if (tabBar) tabBar.setData({ modalHidden: false });
    } catch (_) {}
  },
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
    if (tab === this.data.activeTab) return;
    const busy = this.data.isGenerating || this.data.isPreviewing || this.data.isJoining ||
      this.data.resetBusy || this.data.revokeBusy;
    if (busy) { safeToast("当前操作进行中，请稍候"); return; }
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
      safeToast(ledgerId ? "仅账本所有者可发起邀请" : "账本不可用");
      return;
    }
    this.setData({ isGenerating: true });
    try {
      const res = await callCloud("invite/create", { ledgerId, mode: isShared ? selectedMode : "visitor" }, { showError: false });
      if (this._unloaded) return;
      if (!validCode(res.token)) throw new Error("邀请码生成结果无效");
      this.setData({
        generatedToken: res.token,
        generatedInviteId: res.inviteId || "",
        formattedCode: formatGroupedCode(res.token),
        expiresAtText: formatExpiry(res.expiresAt),
        generatedMode: res.mode,
        sharePreviewTitle: `邀请你加入账本「${this.data.ledgerName || "共享账本"}」`,
      });
    } catch (err) {
      if (!this._unloaded) safeToast(err.message || "生成邀请码失败");
    } finally { if (!this._unloaded) this.setData({ isGenerating: false }); }
  },

  onCopyCode() {
    if (!this.data.generatedToken || !wx.setClipboardData) return;
    const token = this.data.generatedToken;
    wx.setClipboardData({
      data: token,
      // 系统剪贴板 toast 内容不可控且部分基础库不提示，页面内补一条明确反馈。
      success: () => { if (!this._unloaded) safeToast("邀请码已复制"); },
      fail: () => { if (!this._unloaded) safeToast("复制失败，请长按邀请码手动复制"); },
    });
  },

  /**
   * 老版本云函数不返回 inviteId 时，用 token 去 invite/list 反查。
   * 无法定位邀请时返回空串，调用方必须阻止生成第二枚有效邀请。
   */
  async resolveInviteId() {
    const { generatedInviteId, generatedToken, ledgerId } = this.data;
    if (generatedInviteId) return generatedInviteId;
    if (!generatedToken || !ledgerId) return "";
    const res = await callCloud("invite/list", { ledgerId }, { showError: false });
    const found = (res.invites || []).find((item) => normalizeCode(item.token) === generatedToken);
    return found ? found.id : "";
  },

  /** 「生成新的邀请码」= 作废旧码 + 生成新码，需二次确认。 */
  onResetInvite() {
    if (this.data.resetBusy || this.data.revokeBusy) return;
    this.setData({ showResetConfirm: true });
  },
  onCancelResetInvite() {
    if (this.data.resetBusy) return;
    this.setData({ showResetConfirm: false });
  },
  async onConfirmResetInvite() {
    if (this.data.resetBusy) return;
    this.setData({ resetBusy: true });
    try {
      const inviteId = await this.resolveInviteId();
      if (this._unloaded) return;
      if (!inviteId) throw new Error("无法定位当前邀请，请到成员管理页撤销后再试");
      await callCloud("invite/revoke", { ledgerId: this.data.ledgerId, inviteId }, { showError: false });
      if (this._unloaded) return;
      this.setData({
        showResetConfirm: false, resetBusy: false,
        generatedToken: "", generatedInviteId: "", formattedCode: "", expiresAtText: "", generatedMode: "",
      });
      await this.onGenerateInvite();
    } catch (err) {
      if (!this._unloaded) this.setData({ resetBusy: false });
      if (!this._unloaded) safeToast(err.message || "作废旧邀请失败，未生成新邀请");
    }
  },

  /** 只作废、不再生成。 */
  onRevokeInvite() {
    if (this.data.resetBusy || this.data.revokeBusy) return;
    this.setData({ showRevokeConfirm: true });
  },
  onCancelRevokeInvite() {
    if (this.data.revokeBusy) return;
    this.setData({ showRevokeConfirm: false });
  },
  async onConfirmRevokeInvite() {
    if (this.data.revokeBusy) return;
    this.setData({ revokeBusy: true });
    try {
      const inviteId = await this.resolveInviteId();
      if (this._unloaded) return;
      if (!inviteId) throw new Error("无法定位当前邀请，请到成员管理页撤销");
      await callCloud("invite/revoke", { ledgerId: this.data.ledgerId, inviteId }, { showError: false });
      if (this._unloaded) return;
      this.setData({
        showRevokeConfirm: false, revokeBusy: false,
        generatedToken: "", generatedInviteId: "", formattedCode: "", expiresAtText: "", generatedMode: "",
      });
      safeToast("邀请已撤销");
    } catch (err) {
      if (!this._unloaded) this.setData({ revokeBusy: false });
      if (!this._unloaded) safeToast(err.message || "撤销失败，请重试");
    }
  },

  onViewInvites() {
    const { ledgerId } = this.data;
    if (ledgerId && wx.navigateTo) {
      wx.navigateTo({ url: `/pages/members/members?ledgerId=${encodeURIComponent(ledgerId)}` });
    }
  },
  onFinishInvite() {
    const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
    if (pages.length > 1 && wx.navigateBack) wx.navigateBack();
    else if (wx.switchTab) wx.switchTab({ url: "/pages/index/index" });
  },
  /** 账本不可用态的出口：重新拉取登录态中的当前账本，不再让用户卡在纯文字提示上。 */
  async onRetryLedger() {
    if (this._unloaded) return;
    this.setData({ loading: true, ledgerUnavailable: false });
    try {
      const list = await callCloud("ledger/list", {}, { showError: false });
      if (this._unloaded) return;
      const current = (list.ledgers || [])[0];
      const openid = app.globalData.openid;
      this.setData({
        loading: false,
        ledgerId: current && current._id || "",
        ledgerName: current && current.name || "",
        isOwner: !!(current && openid && current.ownerOpenid === openid),
        isShared: !!(current && current.type === "shared"),
        ledgerUnavailable: !current || !current._id,
        sharePreviewTitle: `邀请你加入账本「${(current && current.name) || "共享账本"}」`,
      });
      if ((!current || !current._id) && !this._unloaded) safeToast("仍无法获取账本，请返回后重试");
    } catch (err) {
      if (this._unloaded) return;
      this.setData({ loading: false, ledgerUnavailable: true });
      safeToast("账本信息加载失败，请检查网络后重试");
    }
  },

  onCodeInput(e) {
    const raw = normalizeCode(e.detail.value).slice(0, 8);
    this.setData({
      inputCode: raw,
      inputCodeDisplay: formatGroupedCode(raw),
      previewData: null,
      codeInputError: "",
      previewErrorTitle: "",
      previewErrorHint: "",
    });
  },
  onEditCode() {
    if (!this.data.isPreviewing && !this.data.isJoining) {
      this.setData({ previewData: null, previewErrorTitle: "", previewErrorHint: "", codeInputError: "" });
    }
  },
  onPasteCode() {
    if (this.data.isPreviewing || this.data.isJoining) return;
    if (!wx.getClipboardData) return;
    wx.getClipboardData({
      success: (result) => {
        if (this._unloaded || this.data.isPreviewing || this.data.isJoining) return;
        const raw = normalizeCode(result.data).slice(0, 8);
        if (!raw) { safeToast("剪贴板没有内容"); return; }
        this.setData({
          inputCode: raw,
          inputCodeDisplay: formatGroupedCode(raw),
          previewData: null,
          codeInputError: "",
          previewErrorTitle: "",
          previewErrorHint: "",
        });
      },
    });
  },
  async onPreviewInvite() {
    const { inputCode, isPreviewing, isJoining } = this.data;
    if (isPreviewing || isJoining) return;
    if (!validCode(inputCode)) {
      this.setData({ codeInputError: "请输入 8 位有效邀请码（不含易混淆字符）" });
      safeToast("请输入有效的8位邀请码");
      return;
    }
    if (wx.hideKeyboard) wx.hideKeyboard();
    this.setData({ isPreviewing: true, previewData: null, codeInputError: "", previewErrorTitle: "", previewErrorHint: "" });
    try {
      const preview = await callCloud("invite/preview", { inviteCode: inputCode }, { showError: false });
      if (this.data.inputCode === inputCode && !this._unloaded) this.setData({ previewData: preview });
    } catch (err) {
      if (this.data.inputCode === inputCode && !this._unloaded) {
        const described = describeInviteError(err);
        this.setData({ previewErrorTitle: described.title, previewErrorHint: described.hint, codeInputError: described.title });
        safeToast(described.title);
      }
    } finally { if (!this._unloaded) this.setData({ isPreviewing: false }); }
  },
  onRetryPreview() { this.onPreviewInvite(); },

  async onConfirmJoin() {
    const { inputCode, previewData, isJoining, isPreviewing } = this.data;
    if (isJoining || isPreviewing || !validCode(inputCode) || !previewData || previewData.already) return;
    this.setData({ isJoining: true });
    try {
      const result = await callCloud("invite/join-token", { inviteToken: inputCode }, { showError: false });
      const joinedId = (result && (result.ledgerId || (result.ledger && result.ledger._id))) || "";
      const ledgerLabel = (previewData && previewData.ledgerName) || "共享账本";
      let switched = false;
      if (joinedId) {
        try {
          // 写操作超时不等于取消：这里不重试，失败时明确提示用户手动切换。
          await callCloud("ledger/current/set", { ledgerId: joinedId }, { showError: false });
          const nextLedger = (result && result.ledger) || { _id: joinedId, name: ledgerLabel };
          if (typeof app.setCurrentLedger === "function") app.setCurrentLedger(nextLedger);
          if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(joinedId);
          switched = true;
        } catch (switchError) {
          console.warn("[Invite] set current ledger failed:", switchError && switchError.message);
        }
      }
      this.setData({
        previewData: { ...previewData, already: true },
        showJoinSuccessModal: true,
        joinSuccessTitle: result.already ? "已加入账本" : "加入成功",
        joinSuccessContent: switched
          ? `你已加入「${ledgerLabel}」，并已切换为该账本的当前账本。`
          : `你已加入「${ledgerLabel}」。请到「我的账本」切换后查看该账本数据。`,
        joinConfirmText: switched ? "进入账本" : "返回首页",
      });
    } catch (err) {
      safeToast(err.message || "加入失败，请重试");
    } finally { if (!this._unloaded) this.setData({ isJoining: false }); }
  },
  onCloseJoinSuccessModal() {
    this.setData({ showJoinSuccessModal: false });
    if (wx.switchTab) wx.switchTab({ url: "/pages/index/index" });
  },
  onShareAppMessage() {
    const { generatedToken, sharePreviewTitle } = this.data;
    return {
      title: generatedToken ? (sharePreviewTitle || "邀请你加入共享账本") : "蜜记账本",
      path: generatedToken ? `/pages/share/invite?inviteCode=${encodeURIComponent(generatedToken)}` : "/pages/index/index",
      imageUrl: "/images/launcher_legacy.png",
    };
  },
});
