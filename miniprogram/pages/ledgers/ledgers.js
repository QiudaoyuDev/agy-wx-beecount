/**
 * 蜜蜂记账 - 账本管理 (pages/ledgers/ledgers.js)
 * 1:1 对齐 Flutter BeeCount LedgersPageNew
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");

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
  },

  onLoad() {
    app.whenLoginReady(() => {
      this.loadLedgers();
    });
  },

  onShow() {
    if (app.globalData.isLoggedIn) {
      this.loadLedgers(false);
    }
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
        const memberCount = Array.isArray(item.memberOpenids)
          ? item.memberOpenids.length + 1
          : 1;

        return {
          ...item,
          isActive,
          isShared,
          memberCount,
          typeLabel: isShared ? "多人协同账本" : "个人专属账本",
          roleTag: item.role === "owner" ? "所有者" : "成员",
          recordCount: item.recordCount || 0,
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

      wx.vibrateShort && wx.vibrateShort({ type: "light" });
      wx.hideLoading();
      wx.showToast({ title: `已切换至：${item.name}`, icon: "success" });

      this.loadLedgers(false);
    } catch (err) {
      wx.hideLoading();
    }
  },

  /**
   * 账本卡片更多操作菜单
   */
  onLedgerActionMenu(e) {
    const item = e.currentTarget.dataset.ledger;
    if (!item) return;

    const actionList = [];
    if (item.isShared) {
      actionList.push("邀请成员加入 🤝");
    }
    if (!item.isActive) {
      actionList.push("设为当前账本 ✨");
    }
    if (item.role === "owner" && this.data.ledgers.length > 1) {
      actionList.push("删除账本 🗑️");
    }

    if (actionList.length === 0) return;

    wx.showActionSheet({
      itemList: actionList,
      itemColor: "#1F1F1F",
      success: async (res) => {
        const picked = actionList[res.tapIndex];
        if (picked.includes("邀请成员")) {
          wx.navigateTo({
            url: `/pages/share/invite?ledgerId=${item._id}&ledgerName=${encodeURIComponent(item.name)}`,
          });
        } else if (picked.includes("设为当前账本")) {
          this.onSelectLedger(e);
        } else if (picked.includes("删除账本")) {
          this.confirmDeleteLedger(item);
        }
      },
    });
  },

  /**
   * 删除账本二次确认
   */
  confirmDeleteLedger(item) {
    wx.showModal({
      title: "删除账本确认",
      content: `确定要删除账本「${item.name}」吗？删除后该账本下的所有流水和统计将无法找回。`,
      confirmColor: "#F5222D",
      confirmText: "确定删除",
      success: async (mRes) => {
        if (mRes.confirm) {
          try {
            wx.showLoading({ title: "正在删除...", mask: true });
            await callCloud("ledger/delete", { ledgerId: item._id });
            wx.hideLoading();
            wx.showToast({ title: "已删除", icon: "success" });

            // 若删除的是当前账本，重新拉取并自动激活第一本
            const res = await callCloud("ledger/list", {}, { showError: false });
            if (res && res.ledgers && res.ledgers.length > 0) {
              app.setCurrentLedger(res.ledgers[0]);
              await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id });
            }
            this.loadLedgers(false);
          } catch (err) {
            wx.hideLoading();
          }
        }
      },
    });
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
    if (trimmed.length > 20) {
      wx.showToast({ title: "账本名称最多20个字符", icon: "none" });
      return;
    }

    this.setData({ creating: true });
    try {
      wx.showLoading({ title: "正在创建...", mask: true });
      const created = await callCloud("ledger/create", {
        name: trimmed,
        remark: (newLedgerRemark || "").trim(),
        type: newLedgerType,
      });

      // 切换至新建账本
      if (created && created._id) {
        await callCloud("ledger/current/set", { ledgerId: created._id });
        app.setCurrentLedger(created);
      }

      wx.hideLoading();
      wx.showToast({ title: "创建成功", icon: "success" });

      this.setData({ showCreateDialog: false, creating: false });
      this.loadLedgers(false);
    } catch (err) {
      wx.hideLoading();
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
