/**
 * 悦记 - 资产账户管理页面 (account.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");
const { readMigratedStorage } = require("../../utils/storage-migration");

// 预设账户类型定义 (包含四大分类映射及 SVG 图标)
const ACCOUNT_TYPES = [
  { key: "cash", label: "现金", group: "cash", icon: "/icons/account/cash.svg", color: "#52C41A", isLiability: false },
  { key: "wechat", label: "微信支付", group: "cash", icon: "/icons/account/wechat.svg", color: "#07C160", isLiability: false },
  { key: "alipay", label: "支付宝", group: "cash", icon: "/icons/account/alipay.svg", color: "#1677FF", isLiability: false },
  { key: "debit", label: "储蓄卡", group: "bank", icon: "/icons/account/bank_card.svg", color: "#722ED1", isLiability: false },
  { key: "credit", label: "信用卡", group: "liability", icon: "/icons/account/credit_card.svg", color: "#EF4444", isLiability: true },
  { key: "investment", label: "投资理财", group: "investment", icon: "/icons/account/investment.svg", color: "#3B82F6", isLiability: false },
  { key: "loan", label: "贷款负债", group: "liability", icon: "/icons/account/loan.svg", color: "#F59E0B", isLiability: true },
];

const DEFAULT_ACCOUNTS = [
  { id: "acc_1", name: "现金钱包", typeKey: "cash", typeName: "现金", group: "cash", icon: "/icons/account/cash.svg", color: "#52C41A", balance: 500.0, isLiability: false },
  { id: "acc_2", name: "微信零钱", typeKey: "wechat", typeName: "微信支付", group: "cash", icon: "/icons/account/wechat.svg", color: "#07C160", balance: 2680.5, isLiability: false },
  { id: "acc_3", name: "支付宝余额", typeKey: "alipay", typeName: "支付宝", group: "cash", icon: "/icons/account/alipay.svg", color: "#1677FF", balance: 5320.0, isLiability: false },
  { id: "acc_4", name: "招商银行储蓄卡", typeKey: "debit", typeName: "储蓄卡", group: "bank", icon: "/icons/account/bank_card.svg", color: "#722ED1", balance: 18500.0, isLiability: false },
  { id: "acc_5", name: "建设银行信用卡", typeKey: "credit", typeName: "信用卡", group: "liability", icon: "/icons/account/credit_card.svg", color: "#EF4444", balance: 2350.0, isLiability: true },
  { id: "acc_6", name: "稳健理财与基金", typeKey: "investment", typeName: "投资理财", group: "investment", icon: "/icons/account/investment.svg", color: "#3B82F6", balance: 12000.0, isLiability: false },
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
    isNegativeNet: false,

    // 净资产卡片分段切换: 'trend' (走势) | 'composition' (构成)
    cardTab: "trend",
    trendPoints: [],
    compositionList: [],

    // 分组、筛选与账户管理状态
    accountGroups: [],
    allAccounts: [],
    assetFilter: "all",
    accountSearch: "",
    selectedTrendIndex: 5,
    privacyHidden: false,
    collapsedGroups: {},
    showMoreSheet: false,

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
    this.setData({ privacyHidden: !!readMigratedStorage("hideAmounts") });
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }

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
      if (!Array.isArray(localAccounts)) {
        localAccounts = DEFAULT_ACCOUNTS;
        wx.setStorageSync(`bee_account_list_${ledgerId}`, localAccounts);
      }

      const savedOrder = wx.getStorageSync(`bee_account_order_${ledgerId}`);
      if (Array.isArray(savedOrder) && savedOrder.length) {
        const rank = new Map(savedOrder.map((id, index) => [id, index]));
        localAccounts = [...localAccounts].sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
      }
      this.calculateAndSetAccounts(localAccounts);
    } catch (err) {
      console.error("[AccountPage] loadAccounts error:", err);
      this.setData({ loading: false });
    }
  },

  /**
   * 切换净资产卡片分段 (趋势 / 构成)
   */
  onCardTabChange(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.cardTab) return;
    wx.vibrateShort && wx.vibrateShort({ type: "light" });
    this.setData({ cardTab: tab });
  },

  calculateAndSetAccounts(accounts) {
    let sumAssets = 0;
    let sumLiabilities = 0;

    const formattedAccounts = accounts.map((acc) => {
      const b = Number(acc.balance) || 0;
      const typeMeta = ACCOUNT_TYPES.find((t) => t.key === acc.typeKey) || {};
      const isLiability = acc.isLiability !== undefined ? acc.isLiability : (typeMeta.isLiability || false);
      const group = acc.group || typeMeta.group || (isLiability ? "liability" : "bank");
      const icon = acc.icon || typeMeta.icon || (isLiability ? "/icons/account/credit_card.svg" : "/icons/account/bank_card.svg");

      if (isLiability) {
        sumLiabilities += Math.abs(b);
      } else {
        sumAssets += b;
      }

      return {
        ...acc,
        isLiability,
        group,
        icon,
        color: acc.color || typeMeta.color || "#FACB16",
        balanceFormatted: formatAmount(Math.abs(b), { showSymbol: false }),
      };
    });

    const net = sumAssets - sumLiabilities;
    const isNegativeNet = net < 0;

    // 四大经典分组定义
    const groupDefinitions = [
      { key: "cash", name: "现金与电子钱包", icon: "/icons/account/cash.svg", isLiability: false },
      { key: "bank", name: "储蓄卡与银行账户", icon: "/icons/account/bank_card.svg", isLiability: false },
      { key: "investment", name: "投资理财", icon: "/icons/account/investment.svg", isLiability: false },
      { key: "liability", name: "信用卡与负债", icon: "/icons/account/credit_card.svg", isLiability: true },
    ];

    const accountGroups = groupDefinitions.map((def) => {
      const items = formattedAccounts.filter((a) => {
        if (def.key === "liability") return a.isLiability;
        return !a.isLiability && a.group === def.key;
      });

      const groupSum = items.reduce((sum, item) => sum + (def.isLiability ? Math.abs(Number(item.balance) || 0) : (Number(item.balance) || 0)), 0);
      return {
        key: def.key,
        name: def.name,
        icon: def.icon,
        isLiability: def.isLiability,
        accounts: items,
        count: items.length,
        subtotal: formatAmount(Math.abs(groupSum), { showSymbol: false }),
        subtotalNum: groupSum,
      };
    }).filter((g) => g.count > 0);

    // 计算资产构成比例
    const compositionList = [];
    if (sumAssets > 0) {
      groupDefinitions.filter((g) => !g.isLiability).forEach((g) => {
        const groupObj = accountGroups.find((ag) => ag.key === g.key);
        const groupAmt = groupObj ? groupObj.subtotalNum : 0;
        if (groupAmt > 0) {
          const percent = Math.round((groupAmt / sumAssets) * 1000) / 10;
          compositionList.push({
            name: g.name,
            icon: g.icon,
            amount: formatAmount(groupAmt, { showSymbol: false }),
            percent: `${percent.toFixed(1)}%`,
            rate: Math.min(100, Math.max(4, Math.round(percent))),
            color: g.key === "cash" ? "#22C55E" : (g.key === "bank" ? "#3B82F6" : "#FACB16"),
          });
        }
      });
    }

    // 当前账户数据没有历史净值快照，不能推算或伪造历史走势。
    const trendPoints = [];
    const selectedTrendIndex = 0;

    this.setData({
      loading: false,
      allAccounts: formattedAccounts,
      accountGroups,
      compositionList,
      trendPoints,
      totalAssets: formatAmount(sumAssets, { showSymbol: false }),
      totalLiabilities: formatAmount(sumLiabilities, { showSymbol: false }),
      netWorth: formatAmount(Math.abs(net), { showSymbol: false }),
      isNegativeNet,
      selectedTrendIndex,
      filteredAccountGroups: this.buildVisibleGroups(accountGroups),
    });
  },

  buildVisibleGroups(groups) {
    const query = String(this.data.accountSearch || "").trim().toLowerCase();
    const normalized = (value) => String(value || "").toLowerCase();
    return (groups || []).map((group) => {
      const accounts = group.accounts.filter((account) => {
        const matchesType = this.data.assetFilter === "all" || (this.data.assetFilter === "liabilities" ? account.isLiability : !account.isLiability);
        return matchesType && (!query || normalized(account.name).includes(query) || normalized(account.typeName).includes(query));
      });
      const subtotalNum = accounts.reduce((sum, account) => sum + (account.isLiability ? Math.abs(Number(account.balance) || 0) : (Number(account.balance) || 0)), 0);
      return {
        ...group,
        accounts,
        collapsed: !!this.data.collapsedGroups[group.key],
        isLiability: accounts.every((account) => account.isLiability),
        count: accounts.length,
        subtotalNum,
        subtotal: formatAmount(Math.abs(subtotalNum), { showSymbol: false }),
      };
    }).filter((group) => group.accounts.length > 0);
  },

  refreshVisibleGroups() {
    this.setData({ filteredAccountGroups: this.buildVisibleGroups(this.data.accountGroups) });
  },

  onAssetFilterChange(e) {
    const assetFilter = e.currentTarget.dataset.filter;
    this.setData({ assetFilter }, () => this.refreshVisibleGroups());
  },

  onAccountSearch(e) {
    this.setData({ accountSearch: e.detail.value }, () => this.refreshVisibleGroups());
  },

  onTrendPointTap(e) {
    const selectedTrendIndex = Number(e.currentTarget.dataset.index);
    const trendPoints = this.data.trendPoints.map((point, index) => ({ ...point, isActive: index === selectedTrendIndex }));
    this.setData({ selectedTrendIndex, trendPoints });
  },

  onTogglePrivacy() {
    const privacyHidden = !this.data.privacyHidden;
    this.setData({ privacyHidden });
    wx.setStorageSync("yueji_hide_amounts", privacyHidden);
  },

  onToggleGroup(e) {
    const key = e.currentTarget.dataset.key;
    const collapsedGroups = { ...this.data.collapsedGroups, [key]: !this.data.collapsedGroups[key] };
    this.setData({ collapsedGroups }, () => this.refreshVisibleGroups());
  },

  onOpenMore() { this.setData({ showMoreSheet: true }); },
  onCloseMore() { this.setData({ showMoreSheet: false }); },
  stopPropagation() {},
  onMoreAdd() { this.onCloseMore(); this.onOpenAddAccountModal(); },
  onMoreSort() {
    this.onCloseMore();
    wx.showActionSheet({
      itemList: ["组内按名称排列", "组内按余额从高到低", "组内按余额从低到高"],
      success: (result) => {
        const accounts = [...this.data.allAccounts];
        const order = result.tapIndex;
        accounts.sort((a, b) => order === 0 ? a.name.localeCompare(b.name, "zh-CN") : (order === 1 ? b.balance - a.balance : a.balance - b.balance));
        wx.setStorageSync(`bee_account_order_${this.data.ledgerId}`, accounts.map((account) => account.id));
        this.calculateAndSetAccounts(accounts);
      },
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

    const typeIdx = ACCOUNT_TYPES.findIndex((t) => t.key === acc.typeKey);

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
        updatedList = updatedList.map((a) => {
          if (a.id === editingAccount.id) {
            return {
              ...a,
              name: trimmedName,
              typeKey: typeObj.key,
              typeName: typeObj.label,
              group: typeObj.group,
              icon: typeObj.icon,
              color: typeObj.color,
              isLiability: typeObj.isLiability,
              balance: balanceNum,
            };
          }
          return a;
        });
      } else {
        if (updatedList.length >= 16) {
          wx.hideLoading();
          wx.showToast({ title: "最多支持创建16个账户", icon: "none" });
          return;
        }

        updatedList.push({
          id: "acc_" + Date.now(),
          name: trimmedName,
          typeKey: typeObj.key,
          typeName: typeObj.label,
          group: typeObj.group,
          icon: typeObj.icon,
          color: typeObj.color,
          isLiability: typeObj.isLiability,
          balance: balanceNum,
        });
      }

      // 同步到后端 ledger/accounts/update
      try {
        const accountNames = updatedList.map((a) => a.name);
        await callCloud(
          "ledger/accounts/update",
          {
            ledgerId,
            accounts: accountNames,
          },
          { showError: false }
        );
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
      confirmColor: "#EF4444",
      success: async (res) => {
        if (!res.confirm) return;

        wx.showLoading({ title: "删除中...", mask: true });
        try {
          const updatedList = allAccounts.filter((a) => a.id !== editingAccount.id);

          try {
            await callCloud(
              "ledger/accounts/update",
              {
                ledgerId,
                accounts: updatedList.map((a) => a.name),
              },
              { showError: false }
            );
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
