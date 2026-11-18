/**
 * 悦记 - 账本管理 (pages/ledgers/ledgers.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const appearance = require("../../utils/appearance");

Page({
  data: {
    ledgers: [],
    currentLedgerId: "",
    loading: true,
    refreshing: false,

    // 创建账本弹窗
    showCreateDialog: false,
    newLedgerName: "",
    newLedgerRemark: "",
    newLedgerType: "personal", // "personal" | "shared"
    creating: false,

    // 编辑账本弹窗
    showEditDialog: false,
    editLedgerId: "",
    editLedgerName: "",
    editLedgerRemark: "",
    updating: false,
    appearance: {},
    appearanceVisible: false,
    darkMode: false,

    // 账本更多操作弹层
    showActionMenu: false,
    actionMenuItems: [],
    activeLedgerItem: null,

    // 统一二次确认弹层 (bee-confirm)
    showConfirmModal: false,
    confirmModalTitle: '',
    confirmModalContent: '',
    confirmModalConfirmText: '确认',
    confirmModalVariant: 'danger',
    confirmModalAction: '',
    confirmModalItem: null,
    confirmBusy: false,
  },

  onLoad() {
    this._themeChangeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeChangeListener);
    this._unsubscribeAppearance = appearance.subscribe((resolved) => this.applyTheme(resolved));
    app.whenLoginReady(() => {
      this.loadLedgers();
    });
  },

  onShow() {
    this.setData({ appearanceVisible: true });
    this.applyTheme();
    if (app.globalData.isLoggedIn) {
      this.loadLedgers(false);
    }
  },

  onHide() {
    this.setData({ appearanceVisible: false });
  },

  onUnload() {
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


  /**
   * 加载账本列表
   */
  async loadLedgers(showLoading = true) {
    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const currentLedger = app.globalData.currentLedger;
      const currentLedgerId = currentLedger ? currentLedger._id : "";

      const res = await callCloud("ledger/list", {}, { showError: false });
      const rawList = (res && res.ledgers) || [];

      const ledgers = rawList.map((item) => {
        const isActive = item._id === currentLedgerId;
        const isShared = item.type === "shared";
        const openid = app.globalData.openid;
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
          typeLabel: isShared ? "多人协同账本" : "个人专属账本",
          roleTag: role === "owner" ? "所有者" : role === "member" ? "成员" : role === "readonly" ? "访客" : "角色未知",
        };
      });

      this.setData({
        ledgers,
        currentLedgerId,
        loading: false,
        refreshing: false,
      });
    } catch (err) {
      console.error("loadLedgers error:", err);
      this.setData({ loading: false, refreshing: false });
    }
  },

  /**
   * 切换当前活跃账本
   */
  async onSelectLedger(e) {
    const item = e.currentTarget.dataset.ledger;
    if (!item) return;

    if (item._id === this.data.currentLedgerId) {
      wx.showToast({ title: "当前已在使用该账本", icon: "none" });
      return;
    }

    try {
      wx.showLoading({ title: "正在切换...", mask: true });
      await callCloud("ledger/current/set", { ledgerId: item._id });
      app.setCurrentLedger(item);
      wx.hideLoading();
      wx.showToast({ title: `已切换至：${item.name}`, icon: "success" });

      this.loadLedgers(false);
    } catch (err) {
      wx.hideLoading();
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
    const current = this.data.ledgers.find((item) => item._id === ledger._id);
    if (!current || current.role === "unknown") {
      wx.showToast({ title: "账本信息未就绪，请稍后重试", icon: "none" });
      return;
    }
    if (current.role !== "owner") {
      wx.showToast({ title: "仅账本所有者可发起邀请", icon: "none" });
      return;
    }
    wx.navigateTo({
      url: `/pages/share/invite?ledgerId=${encodeURIComponent(ledger._id)}&ledgerName=${encodeURIComponent(ledger.name || "")}`,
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
      });
    }

    // 2. 邀请访问账本
    if (isOwner) {
      actionItems.push({
        id: "invite",
        label: "邀请访问账本",
        icon: "/icons/ui/UserPlus.svg",
      });
    }

    // 3. 设为当前使用
    if (!item.isActive) {
      actionItems.push({
        id: "activate",
        label: "设为当前账本",
        icon: "/icons/ui/Check.svg",
      });
    }

    // 4. 退出共享账本
    if (item.role === "member" || item.role === "readonly") {
      actionItems.push({
        id: "leave",
        label: "退出账本",
        icon: "/icons/ui/LogOut.svg",
        danger: true,
      });
    }

    // 5. 删除账本
    if (isOwner && this.data.ledgers.length > 1) {
      actionItems.push({
        id: "delete",
        label: "删除账本",
        icon: "/icons/ui/Trash2.svg",
        danger: true,
      });
    }

    if (actionItems.length === 0) return;

    this.setData({
      showActionMenu: true,
      actionMenuItems: actionItems,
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
    this.setData({
      showEditDialog: true,
      editLedgerId: item._id,
      editLedgerName: item.name || "",
      editLedgerRemark: item.remark || "",
    });
  },

  /**
   * 关闭编辑弹窗
   */
  closeEditDialog() {
    this.setData({ showEditDialog: false });
  },

  onEditNameInput(e) {
    this.setData({ editLedgerName: e.detail.value });
  },

  onEditRemarkInput(e) {
    this.setData({ editLedgerRemark: e.detail.value });
  },

  /**
   * 提交账本信息更新
   */
  async submitEditLedger() {
    const { editLedgerId, editLedgerName, editLedgerRemark, updating } = this.data;
    if (updating) return;

    const trimmed = (editLedgerName || "").trim();
    if (!trimmed) {
      wx.showToast({ title: "请输入账本名称", icon: "none" });
      return;
    }

    if (Array.from(trimmed).length > 8) {
      wx.showToast({ title: "账本名称最多8个字符", icon: "none" });
      return;
    }

    this.setData({ updating: true });
    try {
      wx.showLoading({ title: "正在保存...", mask: true });
      await callCloud("ledger/update", {
        ledgerId: editLedgerId,
        name: trimmed,
        remark: (editLedgerRemark || "").trim(),
      });

      wx.hideLoading();
      wx.showToast({ title: "保存成功", icon: "success" });

      this.setData({ showEditDialog: false, updating: false });
      this.loadLedgers(false);
    } catch (err) {
      wx.hideLoading();
      this.setData({ updating: false });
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
    if (confirmBusy || !confirmModalItem) return;

    this.setData({ confirmBusy: true });
    try {
      if (confirmModalAction === "leave") {
        await callCloud("ledger/members/leave", { ledgerId: confirmModalItem._id });
        wx.showToast({ title: "已退出账本", icon: "success" });

        // 若退出的是当前账本，重新切换到第一本
        if (confirmModalItem.isActive) {
          const res = await callCloud("ledger/list", {}, { showError: false });
          if (res && res.ledgers && res.ledgers.length > 0) {
            app.setCurrentLedger(res.ledgers[0]);
            await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id });
          }
        }
      } else if (confirmModalAction === "delete") {
        await callCloud("ledger/delete", { ledgerId: confirmModalItem._id });
        wx.showToast({ title: "已删除", icon: "success" });

        // 若删除的是当前账本，重新拉取并自动激活第一本
        const res = await callCloud("ledger/list", {}, { showError: false });
        if (confirmModalItem.isActive && res && res.ledgers && res.ledgers.length > 0) {
          await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id });
          app.setCurrentLedger(res.ledgers[0]);
        }
      }

      this.setData({
        showConfirmModal: false,
        confirmModalItem: null,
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
    this.setData({
      showCreateDialog: true,
      newLedgerName: "",
      newLedgerRemark: "",
      newLedgerType: "personal",
    });
  },

  /**
   * 关闭创建弹窗
   */
  closeCreateDialog() {
    this.setData({ showCreateDialog: false });
  },

  /**
   * 输入账本名称
   */
  onNameInput(e) {
    this.setData({ newLedgerName: e.detail.value });
  },

  /**
   * 输入账本备注
   */
  onRemarkInput(e) {
    this.setData({ newLedgerRemark: e.detail.value });
  },

  /**
   * 选择账本类型
   */
  onSelectType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ newLedgerType: type });
  },

  /**
   * 提交创建新账本
   */
  async submitCreateLedger() {
    const { newLedgerName, newLedgerRemark, newLedgerType, creating } = this.data;
    if (creating) return;

    const trimmed = (newLedgerName || "").trim();
    if (!trimmed) {
      wx.showToast({ title: "请输入账本名称", icon: "none" });
      return;
    }
    if (Array.from(trimmed).length > 8) {
      wx.showToast({ title: "账本名称最多8个字符", icon: "none" });
      return;
    }

    this.setData({ creating: true });
    try {
      const created = await callCloud("ledger/create", {
        name: trimmed,
        remark: (newLedgerRemark || "").trim(),
        type: newLedgerType,
      });

      // 切换至新建账本
      if (created && created.ledger && created.ledger._id) {
        app.setCurrentLedger(created.ledger);
      }

      this.setData({ showCreateDialog: false, creating: false });
      this.loadLedgers(false);
    } catch (err) {
      this.setData({ creating: false });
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
});
