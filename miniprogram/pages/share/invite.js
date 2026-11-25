// miniprogram/pages/share/invite.js
// 账本协同邀请：发起邀请（蜜记账本邀请函/通行证） / 加入账本（4+4 等宽码槽 + 收到邀请函拆封卡）。
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const appearance = require("../../utils/appearance");

const SMART_CODE_REGEX = /([2-9A-HJ-NP-Z]{4})[\s\-]*([2-9A-HJ-NP-Z]{4})/i;
const VALID_CHAR_REGEX = /[2-9A-HJ-NP-Z]/g;
const EXCLUDED_CHAR_REGEX = /[01IO]/i;

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[\s-]/g, "");
}

function validCode(code) {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}

/**
 * 智能提取 8 位邀请码：
 * 1. 优先用 /([2-9A-HJ-NP-Z]{4})[\s\-]*([2-9A-HJ-NP-Z]{4})/i 从整段分享文本（如 "邀请码：BEE8-K2M9"）提取；
 * 2. 否则按合法字符集过滤（自动剔除 0/1/I/O 与中文标点），并记录是否触发了易混淆字符过滤提示。
 */
function extractInviteCode(rawText) {
  const str = String(rawText || "");
  const upper = str.toUpperCase();
  const matched = upper.match(SMART_CODE_REGEX);
  if (matched) {
    const code = `${matched[1]}${matched[2]}`.toUpperCase();
    return { code, hadExcluded: false };
  }
  const hadExcluded = EXCLUDED_CHAR_REGEX.test(upper);
  const chars = upper.match(VALID_CHAR_REGEX) || [];
  return {
    code: chars.join("").slice(0, 8),
    hadExcluded,
  };
}

function buildCodeSlots(code) {
  const clean = String(code || "").slice(0, 8);
  const slots = [];
  for (let i = 0; i < 8; i += 1) {
    slots.push(clean[i] || "");
  }
  return slots;
}

/** 8 位邀请码统一以 XXXX XXXX 分组展示，与成员管理页保持一致。 */
function formatGroupedCode(value) {
  const raw = normalizeCode(value).slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)} ${raw.slice(4)}` : raw;
}

function formatSpacedAria(value) {
  return normalizeCode(value).slice(0, 8).split("").join(" ");
}

/** 把后端返回的错误映射成「出了什么问题 + 下一步怎么做 + 是否允许重试」。 */
function describeInviteError(err) {
  const message = String((err && err.message) || "网络异常，请稍后重试");
  if (/过期|EXPIRED/i.test(message)) return { title: "邀请码已过期", hint: "请让账本所有者重新生成一枚邀请码", canRetry: false };
  if (/已使用|已被使用|已领取|INVITE_ALREADY_CLAIMED/i.test(message)) return { title: "邀请码已被使用", hint: "一枚邀请码仅供一位新成员使用，请重新获取", canRetry: false };
  if (/撤销|失效|INVITE_REVOKED/i.test(message)) return { title: "邀请码已撤销或失效", hint: "所有者已作废该邀请，请重新获取", canRetry: false };
  if (/删除|LEDGER_DELETION_IN_PROGRESS/i.test(message)) return { title: "账本正在删除中", hint: "该账本暂不可加入，请联系账本创建者确认", canRetry: false };
  if (/次数过多|稍后|RATE_LIMIT/i.test(message)) return { title: "尝试次数过多", hint: "请稍等一分钟后再试，不要连续重复提交", canRetry: false };
  if (/格式|无效|不正确|不存在|INVITE_NOT_FOUND|LEDGER_NOT_FOUND/i.test(message)) return { title: "邀请码无效", hint: "请核对 8 位邀请码，或让所有者重新发送", canRetry: false };
  if (/连接|超时|timeout|网络/i.test(message)) return { title: "网络连接失败", hint: "请检查网络后点击「重试验证」", canRetry: true };
  return { title: "验证失败", hint: "请稍后重试，或联系账本所有者重新发送邀请", canRetry: false };
}

function formatActionError(err, fallback) {
  const msg = String((err && err.message) || "");
  if (!msg) return fallback;
  if (/ONLY_OWNER_CAN_INVITE/i.test(msg)) return "仅账本所有者可发起邀请";
  if (/LEDGER_DELETION_IN_PROGRESS/i.test(msg)) return "账本正在删除中，暂不可操作";
  if (/INVITE_ALREADY_CLAIMED/i.test(msg)) return "该邀请码已被使用";
  if (/INVITE_NOT_FOUND/i.test(msg)) return "未找到该邀请码，请刷新后重试";
  if (/LEDGER_NOT_FOUND/i.test(msg)) return "账本不存在或已删除";
  return msg;
}

function formatExpiry(expiresAt) {
  const d = new Date(Number(expiresAt));
  if (Number.isNaN(d.getTime())) return "24 小时内有效";
  const pad = (n) => String(n).padStart(2, "0");
  return `有效期至 ${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function safeToast(title) {
  if (wx && typeof wx.showToast === "function") wx.showToast({ title, icon: "none" });
}

Page({
  data: {
    loading: true,
    activeTab: "invite",
    isDeepLinkMode: false,
    ledgerId: "",
    ledgerName: "",
    isOwner: false,
    isShared: false,
    ledgerUnavailable: false,
    generatedToken: "",
    generatedInviteId: "",
    formattedCode: "",
    inviteDisplayCode: "",
    inviteSpacedAria: "",
    expiresAt: 0,
    expiresAtText: "",
    isExpired: false,
    codeCopied: false,
    generatedMode: "",
    selectedMode: "member",
    isGenerating: false,
    inputCode: "",
    hasInputCode: false,
    inputCodeDisplay: "",
    codeSlots: ["", "", "", "", "", "", "", ""],
    codeFocused: false,
    codeFilterHint: "",
    isPreviewing: false,
    previewData: null,
    alreadyJoinedNotice: null,
    codeInputError: "",
    previewErrorTitle: "",
    previewErrorHint: "",
    previewErrorCanRetry: false,
    retryCooldown: 0,
    isInvalidCodeLocked: false,
    isJoining: false,
    safeBottom: 0,
    appearance: {},
    appearanceVisible: false,
    darkMode: false,
    showJoinSuccessModal: false,
    joinSuccessTitle: "",
    joinSuccessContent: "",
    joinConfirmText: "进入账本",
    showResetConfirm: false,
    resetBusy: false,
    showRevokeConfirm: false,
    revokeBusy: false,
    sharePreviewTitle: "",
    validityText: "24 小时内有效 · 限 1 人使用",
  },

  onLoad(options = {}) {
    const sys = app.globalData.safeAreaInsets || {};
    const extracted = options.inviteCode ? extractInviteCode(options.inviteCode) : { code: "" };
    const code = extracted.code || normalizeCode(options.inviteCode).slice(0, 8);
    const isDeepLink = Boolean(code);
    this._requestedLedgerId = options.ledgerId ? String(options.ledgerId) : "";
    this._themeChangeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeChangeListener);
    this._unsubscribeAppearance = appearance.subscribe((resolved) => this.applyTheme(resolved));
    this.setData({
      safeBottom: sys.bottom || 0,
      activeTab: isDeepLink || options.tab === "join" ? "join" : "invite",
      isDeepLinkMode: isDeepLink,
      inputCode: code,
      hasInputCode: Boolean(String(code || "").trim()),
      inputCodeDisplay: formatGroupedCode(code),
      codeSlots: buildCodeSlots(code),
    });
    this._unsubscribeLogin = app.whenLoginReady(async (loginData = {}) => {
      if (this._unloaded) return;
      const requestedId = this._requestedLedgerId;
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
          ledgerId: (ledger && ledger._id) || "",
          ledgerName: (ledger && ledger.name) || "",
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
    if (this.data.expiresAt && Date.now() >= Number(this.data.expiresAt) && !this.data.isExpired) {
      this.setData({ isExpired: true });
    }
    try {
      const tabBar = this.getTabBar && this.getTabBar();
      if (tabBar) tabBar.setData({ modalHidden: false });
    } catch (_) {}
  },

  onHide() {
    this.setData({ appearanceVisible: false });
  },

  onUnload() {
    this._unloaded = true;
    if (this._retryCooldownTimer) {
      clearInterval(this._retryCooldownTimer);
      this._retryCooldownTimer = null;
    }
    if (this._copyResetTimer) {
      clearTimeout(this._copyResetTimer);
      this._copyResetTimer = null;
    }
    if (typeof this._unsubscribeLogin === "function") {
      this._unsubscribeLogin();
      this._unsubscribeLogin = null;
    }
    if (wx.offThemeChange && this._themeChangeListener) wx.offThemeChange(this._themeChangeListener);
    if (this._unsubscribeAppearance) this._unsubscribeAppearance();
  },

  applyTheme(resolved) {
    const current = resolved || appearance.getResolvedAppearance();
    let darkMode = false;
    try {
      darkMode = appearance.isDarkMode();
    } catch (_) {}
    this.setData({ appearance: current, darkMode });
    appearance.applyThemeBackgrounds(current, undefined, true);
    const color = darkMode ? "#24292E" : (current.primaryColor || "#F8C91C");
    const frontColor = darkMode || current.onPrimary === "#FFFFFF" ? "#ffffff" : "#000000";
    if (wx.setNavigationBarColor) {
      wx.setNavigationBarColor({
        frontColor,
        backgroundColor: color,
        animation: { duration: 180, timingFunc: "easeIn" },
      });
    }
  },

  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    const busy =
      this.data.isGenerating ||
      this.data.isPreviewing ||
      this.data.isJoining ||
      this.data.resetBusy ||
      this.data.revokeBusy;
    if (busy) {
      safeToast("当前操作进行中，请稍候");
      return;
    }
    if (tab === "invite" || tab === "join") {
      this.setData({ activeTab: tab, isDeepLinkMode: false });
    }
  },

  onSelectMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!this.data.isShared || !this.data.isOwner || this.data.isGenerating || this.data.generatedToken) return;
    if (mode === "member" || mode === "visitor") this.setData({ selectedMode: mode });
  },

  async onGenerateInvite() {
    const { ledgerId, isOwner, isShared, isGenerating, generatedToken, selectedMode } = this.data;
    if (isGenerating || (generatedToken && !this.data.isExpired)) return;
    if (!ledgerId || !isOwner) {
      safeToast(ledgerId ? "仅账本所有者可发起邀请" : "账本不可用");
      return;
    }
    this.setData({ isGenerating: true });
    try {
      const res = await callCloud(
        "invite/create",
        { ledgerId, mode: isShared ? selectedMode : "visitor" },
        { showError: false }
      );
      if (this._unloaded) return;
      if (!validCode(res.token)) throw new Error("邀请码生成结果无效");
      if (app && app.globalData) app.globalData.membersDirtyLedgerId = ledgerId;
      const grouped = formatGroupedCode(res.token);
      this.setData({
        generatedToken: res.token,
        generatedInviteId: res.inviteId || "",
        formattedCode: grouped,
        inviteDisplayCode: grouped,
        inviteSpacedAria: formatSpacedAria(res.token),
        expiresAt: Number(res.expiresAt) || 0,
        expiresAtText: formatExpiry(res.expiresAt),
        isExpired: false,
        codeCopied: false,
        generatedMode: res.mode,
        sharePreviewTitle: `邀请你加入账本「${this.data.ledgerName || "共享账本"}」`,
      });
    } catch (err) {
      if (!this._unloaded) safeToast(formatActionError(err, "生成邀请码失败"));
    } finally {
      if (!this._unloaded) this.setData({ isGenerating: false });
    }
  },

  onCopyCode() {
    if (!this.data.generatedToken || this.data.isExpired || !wx.setClipboardData) return;
    wx.setClipboardData({
      data: this.data.generatedToken,
      success: () => {
        if (this._unloaded) return;
        if (this._copyResetTimer) clearTimeout(this._copyResetTimer);
        this.setData({ codeCopied: true });
        this._copyResetTimer = setTimeout(() => {
          this._copyResetTimer = null;
          if (!this._unloaded) this.setData({ codeCopied: false });
        }, 2000);
      },
      fail: () => {
        if (!this._unloaded) safeToast("复制失败，请长按邀请码手动复制");
      },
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

  /** 「重新生成」= 作废旧码 + 生成新码，需二次确认。 */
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
      if (app && app.globalData) app.globalData.membersDirtyLedgerId = this.data.ledgerId;
      if (this._copyResetTimer) {
        clearTimeout(this._copyResetTimer);
        this._copyResetTimer = null;
      }
      this.setData({
        showResetConfirm: false,
        resetBusy: false,
        generatedToken: "",
        generatedInviteId: "",
        formattedCode: "",
        inviteDisplayCode: "",
        inviteSpacedAria: "",
        expiresAt: 0,
        expiresAtText: "",
        isExpired: false,
        codeCopied: false,
        generatedMode: "",
      });
      await this.onGenerateInvite();
    } catch (err) {
      if (!this._unloaded) this.setData({ resetBusy: false });
      if (!this._unloaded) safeToast(formatActionError(err, "作废旧邀请失败，未生成新邀请"));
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
      if (app && app.globalData) app.globalData.membersDirtyLedgerId = this.data.ledgerId;
      if (this._copyResetTimer) {
        clearTimeout(this._copyResetTimer);
        this._copyResetTimer = null;
      }
      this.setData({
        showRevokeConfirm: false,
        revokeBusy: false,
        generatedToken: "",
        generatedInviteId: "",
        formattedCode: "",
        inviteDisplayCode: "",
        inviteSpacedAria: "",
        expiresAt: 0,
        expiresAtText: "",
        isExpired: false,
        codeCopied: false,
        generatedMode: "",
      });
      safeToast("邀请已撤销");
    } catch (err) {
      if (!this._unloaded) this.setData({ revokeBusy: false });
      if (!this._unloaded) safeToast(formatActionError(err, "撤销失败，请重试"));
    }
  },

  onViewInvites() {
    const { ledgerId } = this.data;
    if (ledgerId && wx.navigateTo) {
      wx.navigateTo({ url: `/pkg-ledger/members/members?ledgerId=${encodeURIComponent(ledgerId)}` });
    }
  },

  onSwitchMyLedgers() {
    if (wx.navigateTo) {
      wx.navigateTo({ url: "/pkg-ledger/ledgers/ledgers" });
    }
  },

  onFinishInvite() {
    const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
    if (pages.length > 1 && wx.navigateBack) wx.navigateBack();
    else if (wx.switchTab) wx.switchTab({ url: "/pages/index/index" });
  },

  /** 账本不可用态的出口：优先按初始请求的 ledgerId 重新匹配，避免串台到首本账本。 */
  async onRetryLedger() {
    if (this._unloaded) return;
    this.setData({ loading: true, ledgerUnavailable: false });
    try {
      const list = await callCloud("ledger/list", {}, { showError: false });
      if (this._unloaded) return;
      const ledgers = list.ledgers || [];
      const requestedId = this._requestedLedgerId;
      const current = requestedId
        ? ledgers.find((item) => item._id === requestedId) || null
        : ledgers[0] || null;
      const openid = app.globalData.openid;
      this.setData({
        loading: false,
        ledgerId: (current && current._id) || "",
        ledgerName: (current && current.name) || "",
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

  onCodeFocus() {
    this.setData({ codeFocused: true });
  },

  onCodeBlur() {
    this.setData({ codeFocused: false });
  },

  onCodeInput(e) {
    const rawValue = (e && e.detail && e.detail.value) || "";
    const { code, hadExcluded } = extractInviteCode(rawValue);
    this.setData({
      inputCode: code,
      hasInputCode: Boolean(String(code || "").trim()),
      inputCodeDisplay: formatGroupedCode(code),
      codeSlots: buildCodeSlots(code),
      codeFilterHint: hadExcluded ? "已自动过滤 0、1、I、O 等易混淆字符" : "",
      previewData: null,
      alreadyJoinedNotice: null,
      codeInputError: "",
      previewErrorTitle: "",
      previewErrorHint: "",
      previewErrorCanRetry: false,
      isInvalidCodeLocked: false,
    });
  },

  onClearCode() {
    if (this.data.isPreviewing || this.data.isJoining) return;
    this.setData({
      inputCode: "",
      hasInputCode: false,
      inputCodeDisplay: "",
      codeSlots: buildCodeSlots(""),
      codeFilterHint: "",
      previewData: null,
      alreadyJoinedNotice: null,
      codeInputError: "",
      previewErrorTitle: "",
      previewErrorHint: "",
      previewErrorCanRetry: false,
      isInvalidCodeLocked: false,
    });
  },

  onEditCode() {
    if (!this.data.isPreviewing && !this.data.isJoining) {
      this.setData({
        previewData: null,
        alreadyJoinedNotice: null,
        isDeepLinkMode: false,
        previewErrorTitle: "",
        previewErrorHint: "",
        codeInputError: "",
        previewErrorCanRetry: false,
        isInvalidCodeLocked: false,
      });
    }
  },

  onPasteCode() {
    if (this.data.isPreviewing || this.data.isJoining) return;
    if (!wx.getClipboardData) return;
    wx.getClipboardData({
      success: (result) => {
        if (this._unloaded || this.data.isPreviewing || this.data.isJoining) return;
        const clipText = String((result && result.data) || "");
        if (!clipText.trim()) {
          safeToast("剪贴板没有内容");
          return;
        }
        const { code, hadExcluded } = extractInviteCode(clipText);
        if (!code) {
          safeToast("剪贴板未识别到有效邀请码");
          return;
        }
        this.setData({
          inputCode: code,
          hasInputCode: Boolean(String(code || "").trim()),
          inputCodeDisplay: formatGroupedCode(code),
          codeSlots: buildCodeSlots(code),
          codeFilterHint: hadExcluded ? "已自动过滤 0、1、I、O 等易混淆字符" : "",
          previewData: null,
          alreadyJoinedNotice: null,
          codeInputError: "",
          previewErrorTitle: "",
          previewErrorHint: "",
          previewErrorCanRetry: false,
          isInvalidCodeLocked: false,
        });
      },
      fail: () => {
        if (!this._unloaded) safeToast("无法读取剪贴板，请长按输入框直接粘贴");
      },
    });
  },

  async onPreviewInvite() {
    const { inputCode, isPreviewing, isJoining, isInvalidCodeLocked } = this.data;
    if (isPreviewing || isJoining) return;
    if (!String(inputCode || "").trim()) return;
    if (isInvalidCodeLocked) {
      safeToast("邀请码无效，请修改后重试");
      return;
    }
    if (!validCode(inputCode)) {
      this.setData({ codeInputError: "请输入 8 位有效邀请码（不含易混淆字符）" });
      return;
    }
    if (wx.hideKeyboard) wx.hideKeyboard();
    this.setData({
      isPreviewing: true,
      previewData: null,
      alreadyJoinedNotice: null,
      codeInputError: "",
      previewErrorTitle: "",
      previewErrorHint: "",
      previewErrorCanRetry: false,
    });
    try {
      const preview = await callCloud("invite/preview", { inviteCode: inputCode }, { showError: false });
      if (this.data.inputCode === inputCode && !this._unloaded) {
        if (
          preview &&
          (preview.already ||
            preview.currentRole === "owner" ||
            preview.currentRole === "member" ||
            preview.currentRole === "readonly")
        ) {
          const targetId = preview.ledgerId || (preview.ledger && preview.ledger._id) || "";
          const ledgerName = preview.ledgerName || "共享账本";
          const notice = {
            title: "你已加入该账本，无需重复加入",
            ledgerName,
            currentRole: preview.currentRole || "member",
            ledgerId: targetId,
          };

          // 微信邀请深链进入且已是该账本成员：静默切换至目标账本并直达首页（明细），无需手动点击跳转
          if (this.data.isDeepLinkMode && wx && typeof wx.switchTab === "function") {
            let resolvedId = targetId;
            if (!resolvedId) {
              try {
                const list = await callCloud("ledger/list", {}, { showError: false });
                const found = (list && list.ledgers || []).find((item) => item.name === ledgerName);
                if (found) resolvedId = found._id;
              } catch (_) {}
            }
            if (resolvedId) {
              const currentId = app && app.globalData && app.globalData.currentLedger && app.globalData.currentLedger._id;
              if (currentId !== resolvedId) {
                try {
                  await callCloud("ledger/current/set", { ledgerId: resolvedId }, { showError: false });
                  const nextLedger = (preview && preview.ledger) || { _id: resolvedId, name: ledgerName };
                  if (typeof app.setCurrentLedger === "function") app.setCurrentLedger(nextLedger);
                  if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
                  if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(resolvedId);
                } catch (switchErr) {
                  console.warn("[Invite] deep-link switch joined ledger failed:", switchErr && switchErr.message);
                }
              }
            }
            if (this._unloaded) return;
            wx.switchTab({
              url: "/pages/index/index",
              fail: () => {
                if (!this._unloaded) {
                  this.setData({
                    alreadyJoinedNotice: notice,
                    previewData: null,
                    isDeepLinkMode: false,
                    isInvalidCodeLocked: false,
                  });
                }
              },
            });
            return;
          }

          // 手动输入邀请码场景：在邀请码下方提示“你已加入该账本，无需重复加入”，而不是新出一个完整的界面
          this.setData({
            alreadyJoinedNotice: notice,
            previewData: null,
            isDeepLinkMode: false,
            isInvalidCodeLocked: false,
          });
        } else {
          this.setData({
            previewData: preview,
            alreadyJoinedNotice: null,
            isInvalidCodeLocked: false,
          });
        }
      }
    } catch (err) {
      if (this.data.inputCode === inputCode && !this._unloaded) {
        const described = describeInviteError(err);
        this.setData({
          previewErrorTitle: described.title,
          previewErrorHint: described.hint,
          codeInputError: described.title,
          previewErrorCanRetry: Boolean(described.canRetry),
          isInvalidCodeLocked: !described.canRetry, // 业务错误（如邀请码无效）直接锁定，禁止重复请求
        });
      }
    } finally {
      if (!this._unloaded) this.setData({ isPreviewing: false });
    }
  },

  onRetryPreview() {
    if (!this.data.previewErrorCanRetry || this.data.retryCooldown > 0) return;
    this.setData({ retryCooldown: 3 });
    if (this._retryCooldownTimer) clearInterval(this._retryCooldownTimer);
    this._retryCooldownTimer = setInterval(() => {
      if (this._unloaded) {
        clearInterval(this._retryCooldownTimer);
        this._retryCooldownTimer = null;
        return;
      }
      const next = (this.data.retryCooldown || 0) - 1;
      this.setData({ retryCooldown: Math.max(0, next) });
      if (next <= 0) {
        clearInterval(this._retryCooldownTimer);
        this._retryCooldownTimer = null;
      }
    }, 1000);
    this.onPreviewInvite();
  },

  /**
   * 已是成员态快捷「进入该账本」出口（来自输入卡片下方提示条或底部主按钮）：
   * 切换当前账本为该受邀账本并返回首页。
   */
  async onEnterJoinedLedgerFromNotice() {
    const { alreadyJoinedNotice, isJoining, isPreviewing } = this.data;
    if (isJoining || isPreviewing || !alreadyJoinedNotice) return;
    this.setData({ isJoining: true });
    try {
      let targetId = alreadyJoinedNotice.ledgerId || "";
      const ledgerName = alreadyJoinedNotice.ledgerName || "共享账本";
      if (!targetId) {
        try {
          const list = await callCloud("ledger/list", {}, { showError: false });
          const found = (list && list.ledgers || []).find((item) => item.name === ledgerName);
          if (found) targetId = found._id;
        } catch (_) {}
      }
      if (targetId) {
        try {
          await callCloud("ledger/current/set", { ledgerId: targetId }, { showError: false });
          const nextLedger = { _id: targetId, name: ledgerName };
          if (typeof app.setCurrentLedger === "function") app.setCurrentLedger(nextLedger);
          if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
          if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(targetId);
        } catch (switchErr) {
          console.warn("[Invite] switch joined ledger failed:", switchErr && switchErr.message);
        }
      }
      if (!this._unloaded && wx.switchTab) {
        wx.switchTab({ url: "/pages/index/index" });
      }
    } finally {
      if (!this._unloaded) this.setData({ isJoining: false });
    }
  },

  /**
   * 已是成员态（previewData.already === true）主按钮出口：
   * 切换当前账本为该受邀账本并返回首页，消除旧版只剩「修改邀请码」的死胡同。
   */
  async onEnterJoinedLedger() {
    const { inputCode, previewData, isJoining, isPreviewing } = this.data;
    if (isJoining || isPreviewing || !previewData) return;
    this.setData({ isJoining: true });
    try {
      let targetId = previewData.ledgerId || (previewData.ledger && previewData.ledger._id) || "";
      let targetLedger = previewData.ledger || null;
      if (!targetId && validCode(inputCode)) {
        try {
          const joined = await callCloud("invite/join-token", { inviteToken: inputCode }, { showError: false });
          targetId = (joined && (joined.ledgerId || (joined.ledger && joined.ledger._id))) || "";
          targetLedger = (joined && joined.ledger) || null;
        } catch (_) {}
      }
      if (targetId) {
        try {
          await callCloud("ledger/current/set", { ledgerId: targetId }, { showError: false });
          const nextLedger = targetLedger || { _id: targetId, name: previewData.ledgerName || "共享账本" };
          if (typeof app.setCurrentLedger === "function") app.setCurrentLedger(nextLedger);
          if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
          if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(targetId);
        } catch (switchErr) {
          console.warn("[Invite] switch joined ledger failed:", switchErr && switchErr.message);
        }
      }
      if (!this._unloaded && wx.switchTab) {
        wx.switchTab({ url: "/pages/index/index" });
      }
    } finally {
      if (!this._unloaded) this.setData({ isJoining: false });
    }
  },

  async onConfirmJoin() {
    const { inputCode, previewData, isJoining, isPreviewing } = this.data;
    if (isJoining || isPreviewing || !validCode(inputCode) || !previewData || previewData.already) return;
    this.setData({ isJoining: true });
    try {
      const result = await callCloud("invite/join-token", { inviteToken: inputCode }, { showError: false });
      if (this._unloaded) return;
      const joinedId = (result && (result.ledgerId || (result.ledger && result.ledger._id))) || "";
      const ledgerLabel = (previewData && previewData.ledgerName) || "共享账本";
      let switched = false;
      if (joinedId) {
        try {
          // 写操作超时不等于取消：这里不重试，失败时明确提示用户手动切换。
          await callCloud("ledger/current/set", { ledgerId: joinedId }, { showError: false });
          const nextLedger = (result && result.ledger) || { _id: joinedId, name: ledgerLabel };
          if (typeof app.setCurrentLedger === "function") app.setCurrentLedger(nextLedger);
          if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
          if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(joinedId);
          switched = true;
        } catch (switchError) {
          console.warn("[Invite] set current ledger failed:", switchError && switchError.message);
        }
      }
      if (this._unloaded) return;
      this.setData({
        previewData: { ...previewData, ledgerId: joinedId || previewData.ledgerId || "", already: true },
        showJoinSuccessModal: true,
        joinSuccessTitle: result.already ? "已加入账本" : "加入成功",
        joinSuccessContent: switched
          ? `已加入「${ledgerLabel}」，并已切换为当前账本`
          : `已加入「${ledgerLabel}」，请前往「我的账本」切换查看`,
        joinConfirmText: switched ? "进入账本" : "返回首页",
      });
    } catch (err) {
      if (!this._unloaded) safeToast(formatActionError(err, "加入失败，请重试"));
    } finally {
      if (!this._unloaded) this.setData({ isJoining: false });
    }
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
