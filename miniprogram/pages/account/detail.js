/**
 * 悦记 - 账户流水详情页面 (account/detail.js)
 * 1:1 对标 BeeCount AccountDetailPage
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
    if (this.data.ledgerId && this.data.accountName) {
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
        this.setData({ loading: false });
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
  loadAccountInfo() {
    const { ledgerId, accountId, accountName } = this.data;
    if (!ledgerId) return;

    const localAccounts = wx.getStorageSync(`bee_account_list_${ledgerId}`) || [];
    let acc = localAccounts.find((a) => a.id === accountId || a.name === accountName);

    if (!acc) {
      acc = {
        id: accountId || "acc_default",
        name: accountName || "账户",
        typeName: "资产账户",
        icon: "/icons/account/bank_card.svg",
        color: "#FACB16",
        balance: 0,
        isLiability: false,
      };
    }

    acc.balanceFormatted = formatAmount(acc.balance, { showSymbol: false });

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
    const { ledgerId, accountName } = this.data;
    if (!ledgerId) return;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 筛选该账户流水
      const res = await callCloud(
        "record/list",
        {
          ledgerId,
          pageSize: 100,
        },
        { showError: false }
      );

      const allRecords = (res && res.records) || [];

      // 过滤属于该账户的流水 (account 或 toAccount)
      const accountRecords = allRecords.filter(
        (r) => (r.account && r.account === accountName) || (r.toAccount && r.toAccount === accountName)
      );

      let sumExp = 0;
      let sumInc = 0;

      accountRecords.forEach((r) => {
        const amt = Number(r.amount) || 0;
        if (r.type === "expense") {
          sumExp += amt;
        } else if (r.type === "income") {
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
        if (r.type === "expense") groupMap[d].dayExpense += amt;
        else if (r.type === "income") groupMap[d].dayIncome += amt;

        const catMeta = getCategoryMeta(r.categoryName || r.categoryIcon);
        groupMap[d].items.push({
          ...r,
          iconPath: catMeta.iconPath || "/icons/category/category-other.svg",
          categoryColor: catMeta.color || "#FACB16",
          amountFormatted: formatAmount(amt, { showSymbol: false }),
          typeColor: r.type === "expense" ? "#EF4444" : r.type === "income" ? "#22C55E" : "#3B82F6",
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
    const { ledgerId, account, inputBalance } = this.data;
    const balanceNum = Number(inputBalance);

    if (isNaN(balanceNum)) {
      wx.showToast({ title: "请输入有效金额", icon: "none" });
      return;
    }

    wx.showLoading({ title: "保存中...", mask: true });

    try {
      const localAccounts = wx.getStorageSync(`bee_account_list_${ledgerId}`) || [];
      const updatedAccounts = localAccounts.map((a) => {
        if (a.id === account.id || a.name === account.name) {
          return {
            ...a,
            balance: balanceNum,
          };
        }
        return a;
      });

      wx.setStorageSync(`bee_account_list_${ledgerId}`, updatedAccounts);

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
    const { accountName } = this.data;
    wx.navigateTo({
      url: `/pages/record/editor?defaultAccount=${encodeURIComponent(accountName)}`,
    });
  },
});
