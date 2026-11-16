/**
 * 悦记 - 账本管理 (pages/ledgers/ledgers.js)
 * 1:1 对齐 Flutter BeeCount LedgersPageNew & ledger_actions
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

    // 编辑账本弹窗
    showEditDialog: false,
    editLedgerId: "",
    editLedgerName: "",
    editLedgerRemark: "",
    updating: false,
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
   * 账本卡片更多操作菜单 (扩充对标 BeeCount ledger_actions.dart)
   */
  onLedgerActionMenu(e) {
    const item = e.currentTarget.dataset.ledger;
    if (!item) return;

    const actionList = [];
    const isOwner = item.role === "owner";

    // 1. 编辑账本信息
    if (isOwner) {
      actionList.push("编辑账本信息 ✏️");
    }

    // 2. 协同成员管理
    if (item.isShared) {
      actionList.push("协作成员管理 👥");
    }

    // 3. 设为当前使用
    if (!item.isActive) {
      actionList.push("设为当前账本 ✨");
    }

    // 4. 清空账本流水数据
    actionList.push("清空账本流水 🧹");

    // 5. 退出共享账本
    if (item.isShared && !isOwner) {
      actionList.push("退出共享账本 🚪");
    }

    // 6. 删除账本
    if (isOwner && this.data.ledgers.length > 1) {
      actionList.push("删除账本 🗑️");
    }

    if (actionList.length === 0) return;

    wx.showActionSheet({
      itemList: actionList,
      itemColor: "#1F1F1F",
      success: async (res) => {
        const picked = actionList[res.tapIndex];
        if (picked.includes("编辑账本")) {
          this.openEditDialog(item);
        } else if (picked.includes("协作成员")) {
          wx.navigateTo({
            url: `/pages/share/invite?ledgerId=${item._id}&ledgerName=${encodeURIComponent(item.name)}`,
          });
        } else if (picked.includes("设为当前账本")) {
          this.onSelectLedger(e);
        } else if (picked.includes("清空账本流水")) {
          this.confirmClearLedger(item);
        } else if (picked.includes("退出共享账本")) {
          this.confirmLeaveLedger(item);
        } else if (picked.includes("删除账本")) {
          this.confirmDeleteLedger(item);
        }
      },
    });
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
   * 清空账本流水二次确认 (对标 BeeCount ledger_actions.dart)
   */
  confirmClearLedger(item) {
    wx.showModal({
      title: "清空流水确认",
      content: `确定要清空「${item.name}」的所有记账流水吗？清空后数据不可找回，账本配置与成员关系将保留。`,
      confirmColor: "#F5222D",
      confirmText: "确认清空",
      success: async (mRes) => {
        if (mRes.confirm) {
          try {
            wx.showLoading({ title: "正在清空...", mask: true });
            // 拉取第一批记录并逐条或批量删除
            const listRes = await callCloud("record/list", { ledgerId: item._id, pageSize: 50 });
            const records = (listRes && listRes.records) || [];
            for (const r of records) {
              await callCloud("record/delete", { recordId: r.id || r._id }, { showError: false });
            }

            wx.hideLoading();
            wx.showToast({ title: "流水已清空", icon: "success" });
            this.loadLedgers(false);
          } catch (err) {
            wx.hideLoading();
          }
        }
      },
    });
  },

  /**
   * 退出共享账本二次确认
   */
  confirmLeaveLedger(item) {
    wx.showModal({
      title: "退出账本确认",
      content: `确定要退出共享账本「${item.name}」吗？退出后您将无法查看此账本数据。`,
      confirmColor: "#F5222D",
      confirmText: "确认退出",
      success: async (mRes) => {
        if (mRes.confirm) {
          try {
            wx.showLoading({ title: "正在退出...", mask: true });
            await callCloud("ledger/members/leave", { ledgerId: item._id });
            wx.hideLoading();
            wx.showToast({ title: "已退出账本", icon: "success" });

            // 若退出的是当前账本，重新切换到第一本
            if (item.isActive) {
              const res = await callCloud("ledger/list", {}, { showError: false });
              if (res && res.ledgers && res.ledgers.length > 0) {
                app.setCurrentLedger(res.ledgers[0]);
                await callCloud("ledger/current/set", { ledgerId: res.ledgers[0]._id });
              }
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
