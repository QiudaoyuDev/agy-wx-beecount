/**
 * 悦记 - 资产账户管理页面 (account.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");
const { readMigratedStorage } = require("../../utils/storage-migration");

// 预设账户类型定义 (对标 BeeCount：日常账户走流水，估值账户只记市值/欠款不走流水)
const ACCOUNT_TYPES = [
  // 日常账户 (daily - 走流水)
  { key: "cash", label: "现金", category: "daily", group: "cash", icon: "/icons/account/cash.svg", color: "#52C41A", isLiability: false, desc: "走流水 · 现金零钱" },
  { key: "wechat", label: "微信支付", category: "daily", group: "cash", icon: "/icons/account/wechat.svg", color: "#07C160", isLiability: false, desc: "走流水 · 微信零钱/零钱通" },
  { key: "alipay", label: "支付宝", category: "daily", group: "cash", icon: "/icons/account/alipay.svg", color: "#1677FF", isLiability: false, desc: "走流水 · 支付宝余额/余额宝" },
  { key: "debit", label: "储蓄卡", category: "daily", group: "bank", icon: "/icons/account/bank_card.svg", color: "#722ED1", isLiability: false, desc: "走流水 · 银行借记卡/储蓄账户" },
  { key: "credit", label: "信用卡", category: "daily", group: "liability", icon: "/icons/account/credit_card.svg", color: "#EF4444", isLiability: true, desc: "走流水 · 信用卡透支/还款" },
  { key: "other", label: "其他账户", category: "daily", group: "cash", icon: "/icons/account/other_account.svg", color: "#8C8C8C", isLiability: false, desc: "走流水 · 购物卡/预付卡等" },

  // 估值账户 (valuation - 不走流水)
  { key: "real_estate", label: "房产", category: "valuation", group: "investment", icon: "/icons/account/real_estate.svg", color: "#795548", isLiability: false, desc: "不走流水 · 房产不动产估值" },
  { key: "vehicle", label: "车辆", category: "valuation", group: "investment", icon: "/icons/account/vehicle.svg", color: "#009688", isLiability: false, desc: "不走流水 · 机动车当前估值" },
  { key: "investment", label: "理财/基金股票", category: "valuation", group: "investment", icon: "/icons/account/investment.svg", color: "#3B82F6", isLiability: false, desc: "不走流水 · 证券理财及股票基金" },
  { key: "insurance", label: "保险", category: "valuation", group: "investment", icon: "/icons/account/insurance.svg", color: "#10B981", isLiability: false, desc: "不走流水 · 储蓄/年金险现金价值" },
  { key: "social_fund", label: "社保公积金", category: "valuation", group: "investment", icon: "/icons/account/social_fund.svg", color: "#6366F1", isLiability: false, desc: "不走流水 · 住房公积金与社保养老金" },
  { key: "loan", label: "借入借出欠款", category: "valuation", group: "liability", icon: "/icons/account/loan.svg", color: "#F59E0B", isLiability: true, desc: "不走流水 · 个人借贷及各类借款欠款" },
];

function buildAccountTypeSheetItems(activeCategory = "all") {
  return ACCOUNT_TYPES
    .filter((t) => activeCategory === "all" || t.category === activeCategory)
    .map((t) => ({
      id: t.key,
      label: t.label,
      icon: t.icon,
      badge: t.isLiability
        ? (t.category === "valuation" ? "估值 · 负债" : "日常 · 负债")
        : (t.category === "valuation" ? "估值账户" : "日常账户"),
      description: t.desc || "",
    }));
}

// 内存级净资产走势缓存，避免跨 Tab / 切回资产页时折线/柱状图重新加载闪烁
let _trendMemoryCache = {
  ledgerId: "",
  assetRevision: 0,
  month: "",
  points: [],
  selectedTrendIndex: 0,
};

Page({
  data: {
    loading: true,
    ledgerId: "",
    assetRevision: 0,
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
    hiddenAccounts: [],
    assetFilter: "all",
    sortDirection: "desc",
    accountSearch: "",
    selectedTrendIndex: 5,
    privacyHidden: false,
    collapsedGroups: {},

    // 模态弹窗与分类选择
    showModal: false,
    isEditing: false,
    editingAccount: null,
    modalCategory: "daily", // 'daily' | 'valuation'
    accountTypeOptions: ACCOUNT_TYPES,
    accountTypeSheetItems: buildAccountTypeSheetItems("all"),
    selectedTypeIndex: 0,
    showTypeSheet: false,
    showHideConfirm: false,
    hideBusy: false,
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
      this.getTabBar().setData({ selected: 3, modalHidden: this.data.showModal });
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
    } else {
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
        this.setData({ loading: false, ledgerId: "" });
        this.loadAccounts(true);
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
    const ledgerId = this.data.ledgerId;
    const accountStorageKey = `bee_account_list_${app.globalData.openid || "anonymous"}`;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const response = await callCloud("asset/accounts/get", {}, { showError: false });
      let localAccounts = response.accounts || [];
      this.setData({ assetRevision: Number(response.revision || 0) });
      wx.setStorageSync(accountStorageKey, localAccounts);

      const savedOrder = wx.getStorageSync(`bee_account_order_${app.globalData.openid || "anonymous"}`);
      if (Array.isArray(savedOrder) && savedOrder.length) {
        const rank = new Map(savedOrder.map((id, index) => [id, index]));
        localAccounts = [...localAccounts].sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
      }
      this.calculateAndSetAccounts(localAccounts);
      this.loadNetWorthTrend();
    } catch (err) {
      console.error("[AccountPage] loadAccounts error:", err);
      const cached = wx.getStorageSync(accountStorageKey);
      this.calculateAndSetAccounts(Array.isArray(cached) ? cached : []);
      if (wx.showToast) wx.showToast({ title: "云端账户加载失败，显示本地缓存", icon: "none" });
    }
  },

  async loadNetWorthTrend() {
    const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const { ledgerId, assetRevision } = this.data;

    // 内存缓存命中：避免切回页面时反复重绘走势图闪烁
    const cacheHit =
      _trendMemoryCache.points &&
      _trendMemoryCache.points.length > 0 &&
      _trendMemoryCache.ledgerId === ledgerId &&
      _trendMemoryCache.assetRevision === assetRevision &&
      _trendMemoryCache.month === currentMonth;

    if (cacheHit && (!this.data.trendPoints || !this.data.trendPoints.length)) {
      this.setData({
        trendPoints: _trendMemoryCache.points,
        selectedTrendIndex: _trendMemoryCache.selectedTrendIndex,
      });
    }

    try {
      const result = await callCloud("asset/net-worth/trend", {}, { showError: false });
      const source = (result && result.points ? result.points : []).slice(-6);
      if (!source.length) {
        if (!cacheHit) {
          this.setData({ trendPoints: [] });
        }
        return;
      }
      const values = source.map((point) => point.netCents);
      const min = Math.min(0, ...values);
      const max = Math.max(0, ...values);
      const points = source.map((point, index) => ({
        ...point,
        label: point.date.slice(5),
        amount: formatAmount(Math.abs(point.netCents) / 100, { showSymbol: false }),
        height: max === min ? 50 : Math.round(12 + ((point.netCents - min) / (max - min)) * 78),
        isActive: index === source.length - 1,
      }));
      const selectedIndex = points.length - 1;
      _trendMemoryCache = {
        ledgerId,
        assetRevision,
        month: currentMonth,
        points,
        selectedTrendIndex: selectedIndex,
      };
      this.setData({ trendPoints: points, selectedTrendIndex: selectedIndex });
    } catch (error) {
      console.warn("[AccountPage] net worth trend unavailable:", error);
    }
  },

  /**
   * 切换净资产卡片分段 (趋势 / 构成)
   */
  onCardTabChange(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.cardTab) return;
    this.setData({ cardTab: tab });
  },

  calculateAndSetAccounts(accounts) {
    let sumAssets = 0;
    let sumLiabilities = 0;

    const formattedAccounts = accounts.map((acc) => {
      const shownBalance = Number(acc.balance) || 0;
      const typeMeta = ACCOUNT_TYPES.find((t) => t.key === acc.typeKey || t.key === acc.type) || {};
      const signedBalance = Number.isFinite(Number(acc.balanceSigned))
        ? Number(acc.balanceSigned)
        : (acc.isLiability || typeMeta.isLiability ? -Math.abs(shownBalance) : shownBalance);
      const isCreditOverpayment = (acc.type === "credit_card" || acc.typeKey === "credit") && signedBalance > 0;
      const isLiability = (acc.isLiability !== undefined ? acc.isLiability : (typeMeta.isLiability || false)) && !isCreditOverpayment;
      const group = isCreditOverpayment ? "bank" : (acc.group || typeMeta.group || (isLiability ? "liability" : "bank"));
      const icon = acc.icon || typeMeta.icon || (isLiability ? "/icons/account/credit_card.svg" : "/icons/account/bank_card.svg");
      const category = acc.category || typeMeta.category || (typeMeta.group === "investment" ? "valuation" : (isLiability && (acc.typeKey === "loan" || acc.type === "loan") ? "valuation" : "daily"));
      const typeName = acc.typeName || typeMeta.label || "其他账户";

      if (isLiability) {
        sumLiabilities += Math.abs(signedBalance);
      } else {
        sumAssets += signedBalance;
      }

      return {
        ...acc,
        isLiability,
        isCreditOverpayment,
        category,
        group,
        icon,
        typeName,
        color: acc.color || typeMeta.color || "#FACB16",
        balanceFormatted: formatAmount(Math.abs(signedBalance), { showSymbol: false }),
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

    // 优先复用有效缓存的走势点，无快照数据时不伪造
    const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const canUseCachedTrend =
      _trendMemoryCache.points &&
      _trendMemoryCache.points.length > 0 &&
      _trendMemoryCache.ledgerId === this.data.ledgerId &&
      _trendMemoryCache.assetRevision === this.data.assetRevision &&
      _trendMemoryCache.month === currentMonth;

    const trendPoints = canUseCachedTrend
      ? _trendMemoryCache.points
      : (this.data.trendPoints && this.data.trendPoints.length > 0 ? this.data.trendPoints : []);
    const selectedTrendIndex = canUseCachedTrend
      ? _trendMemoryCache.selectedTrendIndex
      : (trendPoints.length ? trendPoints.length - 1 : 0);

    this.setData({
      loading: false,
      allAccounts: formattedAccounts,
      accountGroups,
      hiddenAccounts: formattedAccounts.filter((account) => account.hidden),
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
        if (account.hidden) return false;
        const matchesType = this.data.assetFilter === "all" || (this.data.assetFilter === "liabilities" ? account.isLiability : !account.isLiability);
        return matchesType && (!query || normalized(account.name).includes(query) || normalized(account.typeName).includes(query));
      });
      accounts.sort((a, b) => {
        const aBalance = a.isLiability ? Math.abs(Number(a.balance) || 0) : (Number(a.balance) || 0);
        const bBalance = b.isLiability ? Math.abs(Number(b.balance) || 0) : (Number(b.balance) || 0);
        return this.data.sortDirection === "asc" ? aBalance - bBalance : bBalance - aBalance;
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
    const sortDirection = assetFilter === this.data.assetFilter
      ? (this.data.sortDirection === "desc" ? "asc" : "desc")
      : this.data.sortDirection;
    this.setData({ assetFilter, sortDirection }, () => this.refreshVisibleGroups());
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

  // 打开添加账户弹窗
  stopModalTap() {},
  stopModalScroll() {},
  setModalTabBarHidden(hidden) {
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ modalHidden: hidden });
  },

  onOpenAddAccountModal() {
    this.setModalTabBarHidden(true);
    this.setData({
      showModal: true,
      isEditing: false,
      editingAccount: null,
      modalCategory: "daily",
      selectedTypeIndex: 0,
      accountTypeSheetItems: buildAccountTypeSheetItems("all"),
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

  // 快捷转账操作 (对标 BeeCount，常规账户预填转出，信用卡预填还款转入)
  onAccountTransfer(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;
    const isCredit = acc.isLiability || acc.typeKey === "credit" || acc.type === "credit_card";
    const ledgerId = this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || "";
    app.globalData.pendingRecordContext = {
      type: "transfer",
      ledgerId,
      sourceAccountId: isCredit ? "" : acc.id,
      targetAccountId: isCredit ? acc.id : "",
      toAccountId: isCredit ? acc.id : "",
      fromAccountId: isCredit ? "" : acc.id,
      defaultAccountId: acc.id,
    };
    wx.switchTab({ url: "/pages/record/editor" });
  },

  // 点击齿轮配置按钮打开编辑弹窗
  onEditAccountModal(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;

    this.setModalTabBarHidden(true);

    const typeIdx = ACCOUNT_TYPES.findIndex((t) => t.key === acc.typeKey || t.key === acc.type);
    const selectedIndex = typeIdx >= 0 ? typeIdx : 0;
    const typeObj = ACCOUNT_TYPES[selectedIndex];

    this.setData({
      showModal: true,
      isEditing: true,
      editingAccount: acc,
      modalCategory: typeObj.category || "daily",
      selectedTypeIndex: selectedIndex,
      accountTypeSheetItems: buildAccountTypeSheetItems("all"),
      inputName: acc.name,
      inputBalance: String(acc.balance),
    });
  },

  // 切换新建/编辑账户弹窗内大类 (日常账户 / 估值账户)
  onModalCategoryChange(e) {
    const category = e.currentTarget.dataset.category;
    if (!category || category === this.data.modalCategory) return;

    const currentType = ACCOUNT_TYPES[this.data.selectedTypeIndex];
    let nextIndex = this.data.selectedTypeIndex;
    if (!currentType || currentType.category !== category) {
      nextIndex = ACCOUNT_TYPES.findIndex((t) => t.category === category);
      if (nextIndex < 0) nextIndex = 0;
    }

    this.setData({
      modalCategory: category,
      selectedTypeIndex: nextIndex,
    });
  },

  openTypeSheet() {
    this.setData({
      showTypeSheet: true,
      accountTypeSheetItems: buildAccountTypeSheetItems("all"),
    });
  },

  onCloseTypeSheet() {
    this.setData({ showTypeSheet: false });
  },

  onTypeSheetSelect(e) {
    const key = e.detail.id;
    const idx = ACCOUNT_TYPES.findIndex((t) => t.key === key);
    if (idx >= 0) {
      const typeObj = ACCOUNT_TYPES[idx];
      this.setData({
        selectedTypeIndex: idx,
        modalCategory: typeObj.category || "daily",
        showTypeSheet: false,
      });
    } else {
      this.setData({ showTypeSheet: false });
    }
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
    this.setModalTabBarHidden(false);
    this.setData({
      showModal: false,
      editingAccount: null,
    });
  },

  // 保存账户并同步
  async onSaveAccount() {
    const { assetRevision, isEditing, editingAccount, allAccounts, selectedTypeIndex, inputName, inputBalance } = this.data;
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
              category: typeObj.category,
              group: typeObj.group,
              icon: typeObj.icon,
              color: typeObj.color,
              isLiability: typeObj.isLiability,
              balance: balanceNum,
              balanceAdjusted: Math.abs(balanceNum - Number(a.balance || 0)) > 0.000001 || typeObj.key !== a.typeKey,
              hidden: false,
            };
          }
          return a;
        });
      } else {
        if (updatedList.filter((account) => !account.hidden).length >= 16) {
          wx.hideLoading();
          wx.showToast({ title: "最多支持创建16个账户", icon: "none" });
          return;
        }

        updatedList.push({
          id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: trimmedName,
          typeKey: typeObj.key,
          typeName: typeObj.label,
          category: typeObj.category,
          group: typeObj.group,
          icon: typeObj.icon,
          color: typeObj.color,
          isLiability: typeObj.isLiability,
          balance: balanceNum,
          hidden: false,
        });
      }

      const saved = await callCloud("asset/accounts/update", { accounts: updatedList, expectedRevision: assetRevision });
      this.setData({ assetRevision: saved.revision });

      // 持久化到本地存储
      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, updatedList);
      await this.loadAccounts(false);

      wx.hideLoading();
      wx.showToast({ title: isEditing ? "修改成功" : "添加成功", icon: "success" });
      this.onCloseModal();
    } catch (err) {
      wx.hideLoading();
      console.error("[AccountPage] onSaveAccount error:", err);
      wx.showToast({ title: err.message || "保存失败", icon: "none" });
    }
  },

  // 隐藏账户 (统一使用 bee-confirm 并纠偏文案)
  onDeleteAccount() {
    const { editingAccount } = this.data;
    if (!editingAccount) return;

    this.setData({
      showHideConfirm: true,
      hideBusy: false,
    });
  },

  onCancelHideConfirm() {
    if (this.data.hideBusy) return;
    this.setData({
      showHideConfirm: false,
    });
  },

  async onConfirmHideAccount() {
    const { editingAccount, allAccounts, hideBusy } = this.data;
    if (!editingAccount || hideBusy) return;

    this.setData({ hideBusy: true });
    try {
      const updatedList = allAccounts.map((a) => (a.id === editingAccount.id ? { ...a, hidden: true } : a));

      const saved = await callCloud("asset/accounts/update", { accounts: updatedList, expectedRevision: this.data.assetRevision });
      this.setData({ assetRevision: saved.revision });

      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, updatedList);
      await this.loadAccounts(false);

      wx.showToast({ title: "已隐藏", icon: "success" });
      this.setData({
        showHideConfirm: false,
        hideBusy: false,
      });
      this.onCloseModal();
    } catch (err) {
      this.setData({ hideBusy: false });
      wx.showToast({ title: (err && err.message) || "隐藏失败", icon: "none" });
    }
  },
});
