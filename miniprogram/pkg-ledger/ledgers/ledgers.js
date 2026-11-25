/**
 * 蜜记 - 账本管理 (pkg-ledger/ledgers/ledgers.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const appearance = require("../../utils/appearance");
const { dataCache, STALE_TIMES } = require("../../utils/data-cache");

// 后端按码点校验：Array.from(trimmed).length > 8 / 备注 80。
// 小程序 maxlength 按 UTF-16 计，故输入上限放宽到 2 倍，由 JS 按码点截断，保证 emoji 也能输入 8 个「字符」。
const MAX_NAME_POINTS = 8;
const MAX_REMARK_POINTS = 80;
function countPoints(value) { return Array.from(String(value || "")).length; }
function limitPoints(value, max) {
  const chars = Array.from(String(value || ""));
  return { value: chars.slice(0, max).join(""), truncated: chars.length > max };
}

function showOverlay(page, opts) {
  if (page && typeof page.$showLoading === "function") return page.$showLoading(opts);
  const title = typeof opts === "string" ? opts : (opts && opts.text) || "加载中…";
  if (typeof wx !== "undefined" && typeof wx.showLoading === "function") {
    wx.showLoading({ title, mask: true });
  }
  return null;
}

function hideOverlay(page, token) {
  if (page && typeof page.$hideLoading === "function") return page.$hideLoading(token);
  if (typeof wx !== "undefined" && typeof wx.hideLoading === "function") {
    wx.hideLoading();
  }
}

Page({
  data: {
    ledgers: [],
    currentLedgerId: "",
    loading: true,
    refreshing: false,
    // 列表加载失败标志：区分「加载失败」与「确实没有账本」，避免失败时渲染空列表。
    loadError: false,
    // 切换账本期间锁定重复提交，并记录正在切换的目标。
    switchingLedgerId: "",

    // 创建账本弹窗
    showCreateDialog: false,
    newLedgerName: "",
    newLedgerRemark: "",
    newLedgerType: "personal", // "personal" | "shared"
    nameLength: 0,
    remarkLength: 0,
    nameError: "",
    remarkError: "",
    createDialogDirty: false,
    creating: false,
    createPhase: "idle", // "idle" | "loading" | "success"
    createFocusedField: "",
    creatingLedgerName: "",
    createdLedgerSummary: null,

    // 编辑账本弹窗
    showEditDialog: false,
    editLedgerId: "",
    editLedgerName: "",
    editLedgerRemark: "",
    editLedgerTargetName: "",
    editNameLength: 0,
    editRemarkLength: 0,
    editNameError: "",
    editRemarkError: "",
    editDialogDirty: false,
    updating: false,
    appearance: {},
    appearanceVisible: false,
    darkMode: false,

    // 账本更多操作弹层
    showActionMenu: false,
    actionMenuItems: [],
    actionSheetSubtitle: "管理账本",
    activeLedgerItem: null,

    // 智能邀请账本选择弹层
    inviteEntryMuted: false,
    showInvitePicker: false,
    invitePickerTitle: "选择要发起邀请的账本",
    invitePickerSubtitle: "",
    invitePickerItems: [],

    // 统一二次确认弹层 (bee-confirm)
    showConfirmModal: false,
    confirmModalTitle: '',
    confirmModalContent: '',
    confirmModalConfirmText: '确认',
    confirmModalVariant: 'danger',
    confirmModalAction: '',
    confirmModalItem: null,
    // 弹层退出动画：关闭时保留节点播放退出，动画结束后再卸载
    overlayClosing: "",
    confirmBusy: false,
  },

  /** 统一弹层退出：wx:if 即时卸载会让退出动画没有播放窗口。 */
  scheduleOverlayExit(name, skipSetData = false) {
    if (!skipSetData) this.setData({ overlayClosing: name });
    if (this._overlayExitTimer) clearTimeout(this._overlayExitTimer);
    this._overlayExitTimer = setTimeout(() => {
      this._overlayExitTimer = null;
      if (this._pageUnloaded) return;
      this.setData({ overlayClosing: "" });
    }, 240);
  },

  onLoad() {
    this._skipNextOnShow = true;
    this._themeChangeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeChangeListener);
    this._unsubscribeAppearance = appearance.subscribe((resolved) => this.applyTheme(resolved));
    app.whenLoginReady(() => {
      this.loadLedgers(true, { allowCache: true });
    });
  },

  onShow() {
    this.setData({ appearanceVisible: true });
    this.applyTheme();
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (app.globalData.isLoggedIn) {
      this.loadLedgers(false, { allowCache: true });
    }
  },

  onHide() {
    this.setData({ appearanceVisible: false });
  },

  onUnload() {
    this._pageUnloaded = true;
    if (this._overlayExitTimer) { clearTimeout(this._overlayExitTimer); this._overlayExitTimer = null; }
    if (this._createSuccessTimer) { clearTimeout(this._createSuccessTimer); this._createSuccessTimer = null; }
    if (wx.offThemeChange && this._themeChangeListener) wx.offThemeChange(this._themeChangeListener);
    if (this._unsubscribeAppearance) this._unsubscribeAppearance();
  },

  applyTheme(resolved) {
    const current = resolved || appearance.getResolvedAppearance();
    let darkMode = false;
    try { darkMode = appearance.isDarkMode(); } catch (_) {}
    this.setData({ appearance: current, darkMode });
    appearance.applyThemeBackgrounds(current, undefined, true);
    const color = darkMode ? '#24292E' : (current.primaryColor || '#F8C91C');
    if (wx.setNavigationBarColor) wx.setNavigationBarColor({ frontColor: darkMode ? '#FFFFFF' : '#000000', backgroundColor: color, animation: { duration: 180, timingFunc: 'easeIn' } });
  },


  applyLedgersList(rawList) {
    const currentLedger = app.globalData.currentLedger;
    const currentLedgerId = currentLedger ? currentLedger._id : "";
    const openid = app.globalData.openid;

    const ledgers = (Array.isArray(rawList) ? rawList : []).map((item) => {
      const isActive = item._id === currentLedgerId;
      const isShared = item.type === "shared";
      const role = openid && item.ownerOpenid === openid ? "owner"
        : openid && (item.memberOpenids || []).includes(openid) ? "member"
        : openid && (item.viewerOpenids || []).includes(openid) ? "readonly" : "unknown";
      const memberCount = new Set([
        item.ownerOpenid,
        ...(item.memberOpenids || []),
        ...(item.members || []).map((member) => member.openid),
      ].filter(Boolean)).size;

      return {
        ...item,
        isActive,
        isShared,
        role,
        memberCount,
        typeLabel: isShared ? "共享账本" : "个人账本",
        roleTag: role === "owner" ? "所有者" : role === "member" ? "成员" : role === "readonly" ? "访客" : "角色未知",
      };
    });

    const activeItem = ledgers.find((item) => item._id === currentLedgerId);
    const inviteEntryMuted = !!(activeItem && activeItem.role && activeItem.role !== "owner");
    this.setData({
      ledgers,
      currentLedgerId,
      inviteEntryMuted,
      loading: false,
      refreshing: false,
      loadError: false,
    });
  },

  /**
   * 加载账本列表（与首页共享 meta/ledgers 缓存，命中新鲜缓存 0ms 秒开）
   */
  async loadLedgers(showLoading = true, options = {}) {
    const allowCache = Boolean(options && options.allowCache);
    const openid = (app.globalData && app.globalData.openid) || "";
    const ledgersRev = typeof app.getDomainRevision === "function" ? app.getDomainRevision("ledgers") : 0;

    if (allowCache && openid) {
      const cached = dataCache.get("meta", "ledgers", {
        openid,
        domainRevision: ledgersRev,
        staleTimeMs: STALE_TIMES.META_MS,
      });
      if (cached.hit && Array.isArray(cached.data)) {
        this.applyLedgersList(cached.data);
        if (cached.fresh) {
          return;
        }
        showLoading = false;
      }
    }

    // 竞态守卫：onLoad / onShow / 下拉刷新 / 切账本 / 弹窗提交都会触发本方法，
    // 慢请求后到不能用旧列表覆盖新结果。
    const seq = this._loadSeq = (this._loadSeq || 0) + 1;
    this.setData({ loadError: false });
    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const res = await dataCache.dedupe(`ledgers:${openid}:${ledgersRev}`, () =>
        callCloud("ledger/list", {}, { showError: false })
      );
      const rawList = (res && res.ledgers) || [];
      if (openid && Array.isArray(rawList)) {
        dataCache.set("meta", "ledgers", rawList, {
          openid,
          domainRevision: ledgersRev,
          tag: "ledgers",
        });
      }

      if (seq !== this._loadSeq) return;
      this.applyLedgersList(rawList);
    } catch (err) {
      console.error("loadLedgers error:", err);
      if (seq !== this._loadSeq) return;
      // 失败时保留已有列表（下拉刷新场景），并置 loadError 供模板展示错误态/重试。
      this.setData({ loading: false, refreshing: false, loadError: true });
    }
  },

  /** 错误态统一重试入口（bee-error 的 bind:retry）。 */
  retryLoadLedgers() {
    this.loadLedgers(true);
  },

  /**
   * 切换当前活跃账本
   */
  async onSelectLedger(e) {
    const item = e.currentTarget.dataset.ledger;
    if (!item) return;
    // 同步锁写在实例字段上：setData 异步，双击时 data 尚未更新会漏锁。
    if (this._switching) return;

    if (item._id === this.data.currentLedgerId) {
      wx.showToast({ title: "当前已在使用该账本", icon: "none" });
      return;
    }

    this._switching = true;
    const previousLedgerId = this.data.currentLedgerId;
    this.setData({ switchingLedgerId: item._id });
    const loadingToken = showOverlay(this, "正在切换…");
    try {
      await callCloud("ledger/current/set", { ledgerId: item._id }, { showError: false });
      app.setCurrentLedger(item);
      // 旧账本的首页缓存必须先失效，否则返回首页会短暂显示上一个账本的汇总。
      if (previousLedgerId && app.invalidateDashboardCache) app.invalidateDashboardCache(previousLedgerId);
      hideOverlay(this, loadingToken);

      this.loadLedgers(false);
    } catch (err) {
      hideOverlay(this, loadingToken);
      // 写操作超时不等于取消：不盲重试，提示失败并复核列表真实状态。
      wx.showToast({ title: (err && err.message) || "切换失败，请重试", icon: "none" });
      this.loadLedgers(false);
    } finally {
      this._switching = false;
      this.setData({ switchingLedgerId: "" });
    }
  },

  onJoinLedger() {
    wx.navigateTo({ url: "/pages/share/invite?tab=join" });
  },

  onInviteMembers() {
    const ledger = app.globalData.currentLedger;
    if (!ledger || !ledger._id) {
      wx.showToast({ title: "请先选择当前账本", icon: "none" });
      return;
    }
    const ledgers = this.data.ledgers || [];
    const current = ledgers.find((item) => item._id === ledger._id);
    if (!current || current.role === "unknown") {
      wx.showToast({ title: "账本信息未就绪，请稍后重试", icon: "none" });
      return;
    }
    if (current.role === "owner") {
      wx.navigateTo({
        url: `/pages/share/invite?ledgerId=${encodeURIComponent(ledger._id)}&ledgerName=${encodeURIComponent(current.name || ledger.name || "")}`,
      });
      return;
    }

    const ownedLedgers = ledgers.filter((item) => item && item._id && item.role === "owner");
    if (ownedLedgers.length > 0) {
      const invitePickerItems = ownedLedgers.map((item) => ({
        id: item._id,
        label: item.name || "未命名账本",
        description: item.isShared ? "共享账本 · 可邀请成员或访客" : "个人账本 · 仅支持只读访客",
        icon: item.isShared ? "/icons/ui/Users.svg" : "/icons/ui/BookOpen.svg",
        showArrow: true,
      }));
      this.setData({
        showInvitePicker: true,
        invitePickerTitle: "选择要发起邀请的账本",
        invitePickerSubtitle: `当前「${current.name || ledger.name || "当前账本"}」为${current.roleTag || "协作身份"}，可从名下账本发起邀请`,
        invitePickerItems,
      });
      return;
    }

    this.setData({
      showInvitePicker: true,
      invitePickerTitle: "暂无可邀请的自建账本",
      invitePickerSubtitle: "仅账本所有者可发起邀请，新建一本即可邀请他人",
      invitePickerItems: [
        {
          id: "__create__",
          label: "新建账本",
          description: "创建个人或共享账本后即可生成邀请码",
          icon: "/icons/ui/Plus.svg",
          showArrow: true,
        },
      ],
    });
  },

  onCloseInvitePicker() {
    this.setData({ showInvitePicker: false });
  },

  onSelectInviteLedger(e) {
    const targetId = e && e.detail && e.detail.id;
    this.setData({ showInvitePicker: false });
    if (!targetId) return;
    if (targetId === "__create__") {
      this.openCreateDialog();
      return;
    }
    const target = (this.data.ledgers || []).find((item) => item && item._id === targetId && item.role === "owner");
    if (!target) {
      wx.showToast({ title: "仅账本所有者可发起邀请", icon: "none" });
      return;
    }
    wx.navigateTo({
      url: `/pages/share/invite?ledgerId=${encodeURIComponent(target._id)}&ledgerName=${encodeURIComponent(target.name || "")}`,
    });
  },

  /**
   * 账本卡片更多操作菜单 (切换为自定义 bee-action-sheet)
   */
  onLedgerActionMenu(e) {
    const item = e.currentTarget.dataset.ledger;
    if (!item) return;

    const actionItems = [];
    const isOwner = item.role === "owner";

    // 1. 编辑账本信息
    if (isOwner) {
      actionItems.push({
        id: "edit",
        label: "编辑账本信息",
        icon: "/icons/ui/PencilLine.svg",
        showArrow: true,
      });
    }

    // 2. 邀请访问账本
    if (isOwner) {
      actionItems.push({
        id: "invite",
        label: "邀请访问账本",
        icon: "/icons/ui/UserPlus.svg",
        showArrow: true,
      });
    }

    // 3. 设为当前使用
    if (!item.isActive) {
      actionItems.push({
        id: "activate",
        label: "设为当前账本",
        icon: "/icons/ui/Check.svg",
        showArrow: true,
      });
    }

    // 4. 退出共享账本
    if (item.role === "member" || item.role === "readonly") {
      actionItems.push({
        id: "leave",
        label: "退出账本",
        icon: "/icons/ui/LogOut.svg",
        danger: true,
        showArrow: true,
      });
    }

    // 5. 删除账本
    if (isOwner && this.data.ledgers.length > 1) {
      actionItems.push({
        id: "delete",
        label: "删除账本",
        icon: "/icons/ui/Trash2.svg",
        danger: true,
        showArrow: true,
      });
    }

    if (actionItems.length === 0) return;

    this.setData({
      showActionMenu: true,
      actionMenuItems: actionItems,
      actionSheetSubtitle: "",
      activeLedgerItem: item,
    });
  },

  onCloseActionMenu() {
    this.setData({
      showActionMenu: false,
      activeLedgerItem: null,
    });
  },

  onActionMenuSelect(e) {
    const actionId = e.detail.id;
    const item = this.data.activeLedgerItem;
    this.setData({
      showActionMenu: false,
      activeLedgerItem: null,
    });
    if (!item) return;

    switch (actionId) {
      case "edit":
        this.openEditDialog(item);
        break;
      case "invite":
        wx.navigateTo({
          url: `/pages/share/invite?ledgerId=${item._id}&ledgerName=${encodeURIComponent(item.name)}`,
        });
        break;
      case "activate":
        this.onSelectLedger({ currentTarget: { dataset: { ledger: item } } });
        break;
      case "leave":
        this.confirmLeaveLedger(item);
        break;
      case "delete":
        this.confirmDeleteLedger(item);
        break;
    }
  },

  /**
   * 打开编辑账本弹窗
   */
  openEditDialog(item) {
    this._editInitialName = item.name || "";
    this._editInitialRemark = item.remark || "";
    this.setData({
      showEditDialog: true,
      overlayClosing: '',
      editLedgerId: item._id,
      editLedgerName: this._editInitialName,
      editLedgerRemark: this._editInitialRemark,
      editLedgerTargetName: this._editInitialName,
      editNameLength: countPoints(this._editInitialName),
      editRemarkLength: countPoints(this._editInitialRemark),
      editNameError: "",
      editRemarkError: "",
      editDialogDirty: false,
    });
  },

  /**
   * 关闭编辑弹窗：X 按钮与遮罩走同一路径，有未保存内容时先确认。
   */
  closeEditDialog() {
    if (this.data.updating) return;
    if (this.data.editDialogDirty) {
      this.setData({
        showConfirmModal: true,
        confirmModalTitle: "放弃本次修改？",
        confirmModalContent: "账本名称与描述已修改但尚未保存，关闭后会丢弃这些改动。",
        confirmModalConfirmText: "放弃修改",
        confirmModalVariant: "normal",
        confirmModalAction: "discard-edit",
        confirmModalItem: null,
        confirmBusy: false,
      });
      return;
    }
    this.setData({ showEditDialog: false, overlayClosing: "edit" });
    this.scheduleOverlayExit("edit", true);
  },

  onEditNameInput(e) {
    const limited = limitPoints(e.detail.value, MAX_NAME_POINTS);
    this.setData({
      editLedgerName: limited.value,
      editNameLength: countPoints(limited.value),
      editNameError: limited.truncated ? `最多 ${MAX_NAME_POINTS} 个字符，已自动截断` : "",
      editDialogDirty: true,
    });
  },

  onEditRemarkInput(e) {
    const limited = limitPoints(e.detail.value, MAX_REMARK_POINTS);
    this.setData({
      editLedgerRemark: limited.value,
      editRemarkLength: countPoints(limited.value),
      editRemarkError: limited.truncated ? `最多 ${MAX_REMARK_POINTS} 个字符，已自动截断` : "",
      editDialogDirty: true,
    });
  },

  /**
   * 提交账本信息更新
   */
  async submitEditLedger() {
    const { editLedgerId, editLedgerName, editLedgerRemark, updating } = this.data;
    if (updating) return;

    const trimmed = (editLedgerName || "").trim();
    if (!trimmed) {
      this.setData({ editNameError: "请输入账本名称" });
      wx.showToast({ title: "请输入账本名称", icon: "none" });
      return;
    }
    if (countPoints(trimmed) > MAX_NAME_POINTS) {
      this.setData({ editNameError: `账本名称最多 ${MAX_NAME_POINTS} 个字符` });
      wx.showToast({ title: `账本名称最多${MAX_NAME_POINTS}个字符`, icon: "none" });
      return;
    }
    if (countPoints(editLedgerRemark) > MAX_REMARK_POINTS) {
      this.setData({ editRemarkError: `账本描述最多 ${MAX_REMARK_POINTS} 个字符` });
      wx.showToast({ title: "账本描述过长", icon: "none" });
      return;
    }

    this.setData({ updating: true, editNameError: "", editRemarkError: "" });
    try {
      await callCloud("ledger/update", {
        ledgerId: editLedgerId,
        name: trimmed,
        remark: (editLedgerRemark || "").trim(),
      }, { showError: false });

      if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
      if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(editLedgerId);
      wx.showToast({ title: "已保存修改", icon: "success" });
      this.setData({ showEditDialog: false, updating: false, editDialogDirty: false });
      this.loadLedgers(false);
    } catch (err) {
      this.setData({ updating: false });
      wx.showToast({ title: (err && err.message) || "保存失败，请重试", icon: "none" });
    }
  },

  /**
   * 退出共享账本二次确认 (使用统一自定义 bee-confirm 弹窗)
   */
  confirmLeaveLedger(item) {
    if (!item) return;
    this.setData({
      showConfirmModal: true,
      confirmModalTitle: "退出账本确认",
      confirmModalContent: `确定要退出账本「${item.name}」吗？退出后您将无法查看此账本数据。`,
      confirmModalConfirmText: "确认退出",
      confirmModalVariant: "danger",
      confirmModalAction: "leave",
      confirmModalItem: item,
      confirmBusy: false,
    });
  },

  /**
   * 删除账本二次确认 (使用统一自定义 bee-confirm 弹窗)
   */
  confirmDeleteLedger(item) {
    if (!item) return;
    this.setData({
      showConfirmModal: true,
      confirmModalTitle: "删除账本确认",
      confirmModalContent: `确定要删除账本「${item.name}」吗？删除后该账本下的所有流水和统计将无法找回。`,
      confirmModalConfirmText: "确定删除",
      confirmModalVariant: "danger",
      confirmModalAction: "delete",
      confirmModalItem: item,
      confirmBusy: false,
    });
  },

  onCancelConfirmModal() {
    if (this.data.confirmBusy) return;
    this.setData({
      showConfirmModal: false,
      confirmModalItem: null,
    });
  },

  async onConfirmModal() {
    const { confirmModalAction, confirmModalItem, confirmBusy } = this.data;
    if (confirmBusy) return;

    // 草稿丢弃确认不走业务接口，也没有 confirmModalItem。
    if (confirmModalAction === "discard-create") {
      this.setData({ showConfirmModal: false, showCreateDialog: false, overlayClosing: "create", createDialogDirty: false, confirmModalAction: "" });
      this.scheduleOverlayExit("create", true);
      return;
    }
    if (confirmModalAction === "discard-edit") {
      this.setData({ showConfirmModal: false, showEditDialog: false, overlayClosing: "edit", editDialogDirty: false, confirmModalAction: "" });
      this.scheduleOverlayExit("edit", true);
      return;
    }
    if (!confirmModalItem) return;

    this.setData({ confirmBusy: true });
    try {
      if (confirmModalAction === "leave") {
        await callCloud("ledger/members/leave", { ledgerId: confirmModalItem._id }, { showError: false });
        if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
        if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(confirmModalItem._id);
        wx.showToast({ title: "已退出账本", icon: "success" });

        // 若退出的是当前账本，重新切换到第一本
        if (confirmModalItem.isActive) {
          const res = await callCloud("ledger/list", {}, { showError: false });
          if (res && res.ledgers && res.ledgers.length > 0) {
            app.setCurrentLedger(res.ledgers[0]);
            await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id }, { showError: false });
          }
        }
      } else if (confirmModalAction === "delete") {
        await callCloud("ledger/delete", { ledgerId: confirmModalItem._id }, { showError: false });
        if (typeof app.invalidateDomain === "function") app.invalidateDomain("ledgers");
        wx.showToast({ title: "已删除", icon: "success" });

        // 若删除的是当前账本，重新拉取并自动激活第一本
        const res = await callCloud("ledger/list", {}, { showError: false });
        if (confirmModalItem.isActive && res && res.ledgers && res.ledgers.length > 0) {
          await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id }, { showError: false });
          app.setCurrentLedger(res.ledgers[0]);
          // 自动切换后明确告知，避免用户回到明细页才发现当前账本变了。
          wx.showToast({ title: `已切换到：${res.ledgers[0].name || "其他账本"}`, icon: "none" });
          if (app.invalidateDashboardCache) app.invalidateDashboardCache(confirmModalItem._id);
        }
      }

      this.setData({
        showConfirmModal: false,
        confirmModalItem: null,
        confirmModalAction: "",
        confirmBusy: false,
      });
      this.loadLedgers(false);
    } catch (err) {
      console.error("[Ledgers] confirm action error:", err);
      this.setData({ confirmBusy: false });
      wx.showToast({
        title: (err && err.message) || "操作失败，请重试",
        icon: "none",
      });
    }
  },

  /**
   * 打开创建账本弹窗
   */
  openCreateDialog() {
    if (this._createSuccessTimer) {
      clearTimeout(this._createSuccessTimer);
      this._createSuccessTimer = null;
    }
    this.setData({
      showCreateDialog: true,
      overlayClosing: '',
      newLedgerName: "",
      newLedgerRemark: "",
      newLedgerType: "personal",
      nameLength: 0,
      remarkLength: 0,
      nameError: "",
      remarkError: "",
      createDialogDirty: false,
      creating: false,
      createPhase: "idle",
      createFocusedField: "",
      creatingLedgerName: "",
      createdLedgerSummary: null,
    });
  },

  /**
   * 关闭创建弹窗：X 按钮、取消按钮、遮罩统一走这里，有草稿时先确认。
   */
  closeCreateDialog() {
    if (this.data.creating || this.data.createPhase === "loading") return;
    if (this.data.createDialogDirty) {
      this.setData({
        showConfirmModal: true,
        confirmModalTitle: "放弃新建账本？",
        confirmModalContent: "已填写的账本名称与描述尚未创建，关闭后会清空这些内容。",
        confirmModalConfirmText: "放弃",
        confirmModalVariant: "normal",
        confirmModalAction: "discard-create",
        confirmModalItem: null,
        confirmBusy: false,
      });
      return;
    }
    this.setData({ showCreateDialog: false, overlayClosing: "create", createFocusedField: "" });
    this.scheduleOverlayExit("create", true);
  },

  onCreateFieldFocus(e) {
    const field = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.field;
    if (field) this.setData({ createFocusedField: field });
  },

  onCreateFieldBlur() {
    this.setData({ createFocusedField: "" });
  },

  /** 输入账本名称：按码点截断并实时计数，避免「提示 8 / 可输入 20 / 后端拒 9」的三方不一致。 */
  onNameInput(e) {
    const limited = limitPoints(e.detail.value, MAX_NAME_POINTS);
    this.setData({
      newLedgerName: limited.value,
      nameLength: countPoints(limited.value),
      nameError: limited.truncated ? `最多 ${MAX_NAME_POINTS} 字，超出已自动截断` : "",
      createDialogDirty: true,
    });
  },

  /** 一键清空新建账本名称 */
  clearCreateName() {
    if (this.data.creating) return;
    this.setData({
      newLedgerName: "",
      nameLength: 0,
      nameError: "",
      createDialogDirty: Boolean(this.data.newLedgerRemark || this.data.newLedgerType !== "personal"),
    });
  },

  /** 输入账本备注 */
  onRemarkInput(e) {
    const limited = limitPoints(e.detail.value, MAX_REMARK_POINTS);
    this.setData({
      newLedgerRemark: limited.value,
      remarkLength: countPoints(limited.value),
      remarkError: limited.truncated ? `最多 ${MAX_REMARK_POINTS} 字，超出已自动截断` : "",
      createDialogDirty: true,
    });
  },

  /** 一键清空新建用途描述 */
  clearCreateRemark() {
    if (this.data.creating) return;
    this.setData({
      newLedgerRemark: "",
      remarkLength: 0,
      remarkError: "",
      createDialogDirty: Boolean(this.data.newLedgerName || this.data.newLedgerType !== "personal"),
    });
  },

  /** 选择账本类型 */
  onSelectType(e) {
    if (this.data.creating) return;
    const type = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type;
    if (!type) return;
    this.setData({ newLedgerType: type, createDialogDirty: true });
  },

  /**
   * 提交创建新账本（方向 2：小蜜蜂装订 Loading + 蜜金印章落印成功确认）
   */
  async submitCreateLedger() {
    const { newLedgerName, newLedgerRemark, newLedgerType, creating, createPhase } = this.data;
    if (creating || createPhase === "loading" || createPhase === "success") return;

    const trimmed = (newLedgerName || "").trim();
    if (!trimmed) {
      this.setData({ nameError: "请输入账本名称" });
      return;
    }
    if (countPoints(trimmed) > MAX_NAME_POINTS) {
      this.setData({ nameError: `账本名称最多 ${MAX_NAME_POINTS} 个字符` });
      return;
    }
    if (countPoints(newLedgerRemark) > MAX_REMARK_POINTS) {
      this.setData({ remarkError: `用途描述最多 ${MAX_REMARK_POINTS} 个字符` });
      return;
    }

    const previousLedgerId = (app.globalData && app.globalData.currentLedger && app.globalData.currentLedger._id) || this.data.currentLedgerId;
    this.setData({
      creating: true,
      createPhase: "loading",
      creatingLedgerName: trimmed,
      createFocusedField: "",
      nameError: "",
      remarkError: "",
    });
    try {
      const created = await callCloud("ledger/create", {
        name: trimmed,
        remark: (newLedgerRemark || "").trim(),
        type: newLedgerType,
      }, { showError: false });

      // 切换至新建账本并同步失效旧账本首页缓存
      if (created && created.ledger && created.ledger._id) {
        app.setCurrentLedger(created.ledger);
        if (typeof app.invalidateDomain === "function") {
          app.invalidateDomain("ledgers");
        }
        if (previousLedgerId && app.invalidateDashboardCache) {
          app.invalidateDashboardCache(previousLedgerId);
        }
        if (app.invalidateDashboardCache) {
          app.invalidateDashboardCache(created.ledger._id);
        }
      }

      if (this._pageUnloaded) return;
      this.setData({
        showCreateDialog: false,
        overlayClosing: "create",
        creating: false,
        createPhase: "idle",
        createDialogDirty: false,
        creatingLedgerName: "",
        createdLedgerSummary: null,
      });
      this.scheduleOverlayExit("create", true);
      wx.showToast({ title: "已创建并切换", icon: "success" });
      this.loadLedgers(false);
    } catch (err) {
      if (this._pageUnloaded) return;
      this.setData({ creating: false, createPhase: "idle", creatingLedgerName: "" });
      wx.showToast({ title: (err && err.message) || "创建失败，请重试", icon: "none" });
    }
  },

  /**
   * 下拉刷新
   */
  async onPullDownRefresh() {
    this.setData({ refreshing: true });
    await this.loadLedgers(false);
    wx.stopPullDownRefresh();
  },

  preventBubble() {},
  preventTouchMove() {},
});
