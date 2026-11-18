/**
 * 悦记 - 账户流水详情页面 (account/detail.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount, formatDate, formatRelativeDate } = require("../../utils/format");
const { getCategoryMeta } = require("../../utils/icons");

Page({
  data: {
    loading: true,
    accountId: "",
    accountName: "",
    account: null,
    ledgerId: "",
    assetRevision: 0,

    // 统计数据
    totalExpense: "0.00",
    totalIncome: "0.00",
    recordCount: 0,

    // 交易记录列表 (按日期分组)
    groupedRecords: [],
    records: [],

    // 快速修改余额弹窗
    showEditModal: false,
    inputBalance: "",

    // 安全区域
    safeBottom: 0,
  },

  onLoad(options) {
    this.initSafeArea();

    const accountId = (options && options.id) || "";
    const accountName = decodeURIComponent((options && options.name) || "");

    this.setData({
      accountId,
      accountName,
    });

    this.initLedgerAndLoad();
  },

  onShow() {
    if (this.data.accountId) {
      this.loadAccountInfo();
      this.loadAccountTransactions(false);
    }
  },

  onPullDownRefresh() {
    Promise.all([
      this.loadAccountInfo(),
      this.loadAccountTransactions(false),
    ]).then(() => {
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
        this.loadAccountInfo();
        this.loadAccountTransactions(true);
        return;
      }

      this.setData({
        ledgerId: currentLedger._id || "",
      });

      this.loadAccountInfo();
      this.loadAccountTransactions(true);
    });
  },

  // 读取账户元数据
  async loadAccountInfo() {
    const { ledgerId, accountId, accountName } = this.data;
    if (!accountId) return;

    const accountStorageKey = `bee_account_list_${app.globalData.openid || "anonymous"}`;
    let localAccounts = wx.getStorageSync(accountStorageKey) || [];
    try {
      const cloud = await callCloud("asset/accounts/get", { scope: "owner" }, { showError: false });
      localAccounts = cloud.accounts || [];
      this.setData({ assetRevision: Number(cloud.revision || 0) });
      wx.setStorageSync(accountStorageKey, localAccounts);
    } catch (error) {
      console.warn("[AccountDetail] using cached account:", error);
    }
    if (this.data.accountId !== accountId) return;
    let acc = localAccounts.find((a) => a.id === accountId || a.name === accountName);

    if (!acc) {
      acc = {
        id: accountId || "",
        name: accountName || "账户已不存在",
        typeName: "",
        icon: "/icons/account/bank_card.svg",
        color: "#FACB16",
        balance: 0,
        isLiability: false,
      };
    }

    acc.balanceFormatted = formatAmount(acc.balance, { showSymbol: false });
    acc.isValuation = acc.category === "valuation" || ["real_estate", "vehicle", "investment", "insurance", "social_fund", "loan"].includes(acc.typeKey || acc.type);

    this.setData({
      account: acc,
      accountName: acc.name,
      inputBalance: String(acc.balance),
    });

    wx.setNavigationBarTitle({
      title: `${acc.name} · 账户明细`,
    });
  },

  // 拉取该账户关联的历史交易
  async loadAccountTransactions(showLoading = false) {
    const { ledgerId, accountId, accountName } = this.data;
    if (!accountId) return;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 筛选该账户流水
      const res = await callCloud("asset/records/list", { accountId: this.data.accountId, scope: "owner" }, { showError: false });

      const allRecords = (res && res.records) || [];

      // 过滤属于该账户的流水 (account 或 toAccount)
      const accountRecords = allRecords;

      let sumExp = 0;
      let sumInc = 0;

      accountRecords.forEach((r) => {
        const amt = Number(r.amount) || 0;
        if (r.type === "expense" || (r.type === "transfer" && r.accountDirection === "out")) {
          sumExp += amt;
        } else if (r.type === "income" || (r.type === "transfer" && r.accountDirection === "in")) {
          sumInc += amt;
        }
      });

      // 按日期分组
      const groupMap = {};
      accountRecords.forEach((r) => {
        const d = r.date || (r.createdAt ? formatDate(r.createdAt, "YYYY-MM-DD") : "其他");
        if (!groupMap[d]) {
          groupMap[d] = {
            date: d,
            relativeDate: formatRelativeDate(d),
            dayExpense: 0,
            dayIncome: 0,
            items: [],
          };
        }

        const amt = Number(r.amount) || 0;
        if (r.type === "expense" || (r.type === "transfer" && r.accountDirection === "out")) groupMap[d].dayExpense += amt;
        else if (r.type === "income" || (r.type === "transfer" && r.accountDirection === "in")) groupMap[d].dayIncome += amt;

        const catMeta = getCategoryMeta(r.categoryName || r.categoryIcon);
        groupMap[d].items.push({
          ...r,
          iconPath: catMeta.iconPath || "/icons/category/category-other.svg",
          categoryColor: catMeta.color || "#FACB16",
          amountFormatted: formatAmount(amt, { showSymbol: false }),
        });
      });

      const groupedRecords = Object.values(groupMap).map((g) => ({
        ...g,
        dayExpenseFormatted: formatAmount(g.dayExpense, { showSymbol: false }),
        dayIncomeFormatted: formatAmount(g.dayIncome, { showSymbol: false }),
      }));

      this.setData({
        loading: false,
        records: accountRecords,
        groupedRecords,
        recordCount: accountRecords.length,
        totalExpense: formatAmount(sumExp, { showSymbol: false }),
        totalIncome: formatAmount(sumInc, { showSymbol: false }),
      });
    } catch (err) {
      console.error("[AccountDetail] loadAccountTransactions error:", err);
      this.setData({ loading: false });
    }
  },

  // 点击单笔流水跳转详情
  onRecordTap(e) {
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    wx.navigateTo({
      url: `/pages/record/detail?id=${item._id || item.id}&ledgerId=${this.data.ledgerId}`,
    });
  },

  // 快速修改余额弹窗
  onOpenEditModal() {
    this.setData({
      showEditModal: true,
      inputBalance: String(this.data.account ? this.data.account.balance : ""),
    });
  },

  onCloseEditModal() {
    this.setData({ showEditModal: false });
  },

  onBalanceInput(e) {
    this.setData({ inputBalance: e.detail.value });
  },

  // 保存新余额
  async onSaveBalance() {
    const { account, inputBalance } = this.data;
    const balanceNum = Number(inputBalance);

    if (isNaN(balanceNum)) {
      wx.showToast({ title: "请输入有效金额", icon: "none" });
      return;
    }

    wx.showLoading({ title: "保存中...", mask: true });

    try {
      const accountStorageKey = `bee_account_list_${app.globalData.openid || "anonymous"}`;
      const localAccounts = wx.getStorageSync(accountStorageKey) || [];
      const updatedAccounts = localAccounts.map((a) => {
        if (a.id === account.id || a.name === account.name) {
          return {
            ...a,
            balance: balanceNum,
            balanceAdjusted: Math.abs(balanceNum - Number(account.balance || 0)) > 0.000001,
          };
        }
        return a;
      });

      const saved = await callCloud("asset/accounts/update", { accounts: updatedAccounts, expectedRevision: this.data.assetRevision });
      this.setData({ assetRevision: saved.revision });
      wx.setStorageSync(accountStorageKey, updatedAccounts);

      this.setData({
        showEditModal: false,
      });

      this.loadAccountInfo();
      wx.hideLoading();
      wx.showToast({ title: "余额已校准更新", icon: "success" });
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: "修改失败", icon: "none" });
    }
  },

  // 快速记一笔并默认带入当前账户
  onAddTransaction() {
    const { accountName, accountId, ledgerId } = this.data;
    if (app && app.globalData) {
      app.globalData.previousTabPath = '/pages/account/account';
    }
    app.globalData.pendingRecordContext = {
      type: 'expense',
      ledgerId,
      defaultAccountId: accountId,
      defaultAccount: accountName,
      returnUrl: `/pages/account/detail?id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(accountName)}`,
    };
    wx.switchTab({ url: '/pages/record/editor' });
  },

  onAddRecordTap() {
    return this.onAddTransaction();
  },

  // 快速转账/还款操作 (对标 BeeCount，常规账户预填转出，信用卡预填还款转入)
  onTransferTransaction() {
    const { account, accountId, ledgerId, accountName } = this.data;
    if (!accountId || this._openingTransfer) return;
    const isCredit = account && (account.isLiability || account.typeKey === 'credit' || account.type === 'credit_card');
    if (app && app.globalData) {
      app.globalData.previousTabPath = '/pages/account/account';
    }
    const context = {
      type: 'transfer',
      ledgerId: ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '',
      sourceAccountId: isCredit ? '' : accountId,
      targetAccountId: isCredit ? accountId : '',
      toAccountId: isCredit ? accountId : '',
      fromAccountId: isCredit ? '' : accountId,
      defaultAccountId: accountId,
      defaultAccount: accountName,
      defaultAccountIcon: account && account.icon,
      returnUrl: `/pages/account/detail?id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(accountName)}`,
    };
    app.globalData.pendingRecordContext = context;
    this._openingTransfer = true;
    wx.switchTab({
      url: '/pages/record/editor',
      fail: () => {
        if (app.globalData.pendingRecordContext === context) app.globalData.pendingRecordContext = null;
        wx.showToast({ title: '无法打开转账，请重试', icon: 'none' });
      },
      complete: () => { this._openingTransfer = false; },
    });
  },

  onTransferTap() {
    return this.onTransferTransaction();
  },
});
