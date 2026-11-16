/**
 * 悦记 - 资产账户管理页面 (account.js)
 * 1:1 匹配 BeeCount Flutter AccountsPage
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");

// 预设账户类型定义
const ACCOUNT_TYPES = [
  { key: "cash", label: "现金", emoji: "💵", color: "#52C41A", isLiability: false },
  { key: "wechat", label: "微信支付", emoji: "💚", color: "#07C160", isLiability: false },
  { key: "alipay", label: "支付宝", emoji: "💙", color: "#1677FF", isLiability: false },
  { key: "debit", label: "储蓄卡", emoji: "💳", color: "#722ED1", isLiability: false },
  { key: "credit", label: "信用卡", emoji: "💳", color: "#F5222D", isLiability: true },
];

const DEFAULT_ACCOUNTS = [
  { id: "acc_1", name: "现金", typeKey: "cash", typeName: "现金", emoji: "💵", color: "#52C41A", balance: 500.0, isLiability: false },
  { id: "acc_2", name: "微信钱包", typeKey: "wechat", typeName: "微信支付", emoji: "💚", color: "#07C160", balance: 2680.5, isLiability: false },
  { id: "acc_3", name: "支付宝余额", typeKey: "alipay", typeName: "支付宝", emoji: "💙", color: "#1677FF", balance: 5320.0, isLiability: false },
  { id: "acc_4", name: "招商银行储蓄卡", typeKey: "debit", typeName: "储蓄卡", emoji: "💳", color: "#722ED1", balance: 18500.0, isLiability: false },
  { id: "acc_5", name: "建设银行信用卡", typeKey: "credit", typeName: "信用卡", emoji: "💳", color: "#F5222D", balance: 2350.0, isLiability: true },
];

Page({
  data: {
    loading: true,
    ledgerId: "",
    isOwner: true,

    // 资产总览
    totalAssets: "0.00",
    totalLiabilities: "0.00",
    netWorth: "0.00",

    // 账户列表
    assetAccounts: [],
    liabilityAccounts: [],
    allAccounts: [],

    // 模态弹窗
    showModal: false,
    isEditing: false,
    editingAccount: null,
    accountTypeOptions: ACCOUNT_TYPES,
    selectedTypeIndex: 0,
    inputName: "",
    inputBalance: "",

    // 安全区域
    safeBottom: 0,
  },

  onLoad() {
    this.initSafeArea();
    this.initLedgerAndLoad();
  },

  onShow() {
    const currentLedger = app.globalData.currentLedger;
    if (currentLedger && currentLedger._id && currentLedger._id !== this.data.ledgerId) {
      const isOwner = !currentLedger.type || currentLedger.type !== "shared" || currentLedger.role === "owner" || currentLedger.myRole === "owner";
      this.setData({
        ledgerId: currentLedger._id,
        isOwner,
      });
      this.loadAccounts(false);
    } else if (this.data.ledgerId) {
      this.loadAccounts(false);
    }
  },

  onPullDownRefresh() {
    this.loadAccounts(false).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initLedgerAndLoad() {
    app.whenLoginReady((loginData) => {
      const currentLedger = loginData.currentLedger || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ loading: false });
        return;
      }

      const ledgerId = currentLedger._id || "";
      const isOwner = !currentLedger.type || currentLedger.type !== "shared" || currentLedger.role === "owner" || currentLedger.myRole === "owner";

      this.setData({
        ledgerId,
        isOwner,
      });

      this.loadAccounts(true);
    });
  },

  async loadAccounts(showLoading = false) {
    const { ledgerId } = this.data;
    if (!ledgerId) return;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 1. 读取本地持久化账户资产信息
      let localAccounts = wx.getStorageSync(`bee_account_list_${ledgerId}`);
      if (!localAccounts || !Array.isArray(localAccounts) || localAccounts.length === 0) {
        localAccounts = DEFAULT_ACCOUNTS;
        wx.setStorageSync(`bee_account_list_${ledgerId}`, localAccounts);
      }

      this.calculateAndSetAccounts(localAccounts);
    } catch (err) {
      console.error("[AccountPage] loadAccounts error:", err);
      this.setData({ loading: false });
    }
  },

  calculateAndSetAccounts(accounts) {
    let sumAssets = 0;
    let sumLiabilities = 0;

    const formattedAccounts = accounts.map(acc => {
      const b = Number(acc.balance) || 0;
      if (acc.isLiability) {
        sumLiabilities += Math.abs(b);
      } else {
        sumAssets += b;
      }

      return {
        ...acc,
        balanceFormatted: formatAmount(acc.balance, { showSymbol: false }),
      };
    });

    const net = sumAssets - sumLiabilities;
    const assetAccounts = formattedAccounts.filter(a => !a.isLiability);
    const liabilityAccounts = formattedAccounts.filter(a => a.isLiability);

    this.setData({
      loading: false,
      allAccounts: formattedAccounts,
      assetAccounts,
      liabilityAccounts,
      totalAssets: formatAmount(sumAssets, { showSymbol: false }),
      totalLiabilities: formatAmount(sumLiabilities, { showSymbol: false }),
      netWorth: formatAmount(net, { showSymbol: false }),
    });
  },

  // 打开添加账户弹窗
  onOpenAddAccountModal() {
    this.setData({
      showModal: true,
      isEditing: false,
      editingAccount: null,
      selectedTypeIndex: 0,
      inputName: "",
      inputBalance: "",
    });
  },

  // 点击账户卡片跳转流水明细页
  onAccountTap(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;

    wx.navigateTo({
      url: `/pages/account/detail?id=${acc.id}&name=${encodeURIComponent(acc.name)}`,
    });
  },

  // 点击齿轮配置按钮打开编辑弹窗
  onEditAccountModal(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;

    const typeIdx = ACCOUNT_TYPES.findIndex(t => t.key === acc.typeKey);

    this.setData({
      showModal: true,
      isEditing: true,
      editingAccount: acc,
      selectedTypeIndex: typeIdx >= 0 ? typeIdx : 0,
      inputName: acc.name,
      inputBalance: String(acc.balance),
    });
  },

  onTypeChange(e) {
    this.setData({ selectedTypeIndex: Number(e.detail.value) });
  },

  onNameInput(e) {
    this.setData({ inputName: e.detail.value });
  },

  onBalanceInput(e) {
    this.setData({ inputBalance: e.detail.value });
  },

  onCloseModal() {
    this.setData({
      showModal: false,
      editingAccount: null,
    });
  },

  // 保存账户并同步
  async onSaveAccount() {
    const { ledgerId, isEditing, editingAccount, allAccounts, selectedTypeIndex, inputName, inputBalance } = this.data;
    const trimmedName = String(inputName || "").trim();
    const typeObj = ACCOUNT_TYPES[selectedTypeIndex];

    if (!trimmedName) {
      wx.showToast({ title: "请输入账户名称", icon: "none" });
      return;
    }

    if (trimmedName.length > 12) {
      wx.showToast({ title: "账户名称最多12个字", icon: "none" });
      return;
    }

    const balanceNum = Number(inputBalance);
    if (isNaN(balanceNum)) {
      wx.showToast({ title: "请输入有效金额", icon: "none" });
      return;
    }

    wx.showLoading({ title: "保存中...", mask: true });

    try {
      let updatedList = [...allAccounts];

      if (isEditing && editingAccount) {
        updatedList = updatedList.map(a => {
          if (a.id === editingAccount.id) {
            return {
              ...a,
              name: trimmedName,
              typeKey: typeObj.key,
              typeName: typeObj.label,
              emoji: typeObj.emoji,
              color: typeObj.color,
              isLiability: typeObj.isLiability,
              balance: balanceNum,
            };
          }
          return a;
        });
      } else {
        if (updatedList.length >= 12) {
          wx.hideLoading();
          wx.showToast({ title: "最多支持创建12个账户", icon: "none" });
          return;
        }

        updatedList.push({
          id: "acc_" + Date.now(),
          name: trimmedName,
          typeKey: typeObj.key,
          typeName: typeObj.label,
          emoji: typeObj.emoji,
          color: typeObj.color,
          isLiability: typeObj.isLiability,
          balance: balanceNum,
        });
      }

      // 同步到后端 ledger/accounts/update
      try {
        const accountNames = updatedList.map(a => a.name);
        await callCloud("ledger/accounts/update", {
          ledgerId,
          accounts: accountNames,
        }, { showError: false });
      } catch (err) {
        console.warn("[AccountPage] ledger/accounts/update optional sync:", err);
      }

      // 持久化到本地存储
      wx.setStorageSync(`bee_account_list_${ledgerId}`, updatedList);
      this.calculateAndSetAccounts(updatedList);

      wx.hideLoading();
      wx.showToast({ title: isEditing ? "修改成功" : "添加成功", icon: "success" });
      this.onCloseModal();
    } catch (err) {
      wx.hideLoading();
      console.error("[AccountPage] onSaveAccount error:", err);
      wx.showToast({ title: err.message || "保存失败", icon: "none" });
    }
  },

  // 删除账户
  onDeleteAccount() {
    const { ledgerId, editingAccount, allAccounts } = this.data;
    if (!editingAccount) return;

    if (allAccounts.length <= 1) {
      wx.showToast({ title: "至少需保留一个账户", icon: "none" });
      return;
    }

    wx.showModal({
      title: "确认删除账户",
      content: `确定删除账户「${editingAccount.name}」吗？历史记账记录保留。`,
      confirmColor: "#F5222D",
      success: async (res) => {
        if (!res.confirm) return;

        wx.showLoading({ title: "删除中...", mask: true });
        try {
          const updatedList = allAccounts.filter(a => a.id !== editingAccount.id);

          try {
            await callCloud("ledger/accounts/update", {
              ledgerId,
              accounts: updatedList.map(a => a.name),
            }, { showError: false });
          } catch (e) {
            console.warn("[AccountPage] ledger/accounts/update sync:", e);
          }

          wx.setStorageSync(`bee_account_list_${ledgerId}`, updatedList);
          this.calculateAndSetAccounts(updatedList);

          wx.hideLoading();
          wx.showToast({ title: "已删除", icon: "success" });
          this.onCloseModal();
        } catch (err) {
          wx.hideLoading();
          wx.showToast({ title: err.message || "删除失败", icon: "none" });
        }
      },
    });
  },
});
