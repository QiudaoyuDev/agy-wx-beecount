/**
 * 蜜记 - 账户流水详情页面 (account/detail.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount, formatDate, formatRelativeDate } = require("../../utils/format");
const { getCategoryMeta } = require("../../utils/icons");
const { readMigratedStorage } = require("../../utils/storage-migration");
const { navigateToRecordDetail } = require("../../utils/record-detail-nav");

const ACCOUNT_RECORDS_PAGE_SIZE = 25;

function readHideAmounts() {
  try {
    return !!readMigratedStorage("hideAmounts");
  } catch (_) {
    return false;
  }
}

function toAmountCents(amount) {
  return Math.round((Number(amount) || 0) * 100);
}

function recordKey(record) {
  if (!record) return "";
  return String(record._id || record.id || "");
}

function deduplicateRecords(list) {
  const seen = new Set();
  const result = [];
  for (const item of list || []) {
    if (!item) continue;
    const key = recordKey(item);
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    result.push(item);
  }
  return result;
}

function summarizeLocalRecords(records) {
  let expenseCents = 0;
  let incomeCents = 0;
  for (const r of records || []) {
    const cents = toAmountCents(r.amount);
    if (r.type === "expense" || (r.type === "transfer" && r.accountDirection === "out")) {
      expenseCents += cents;
    } else if (r.type === "income" || (r.type === "transfer" && r.accountDirection === "in")) {
      incomeCents += cents;
    }
  }
  return {
    recordCount: (records || []).length,
    totalExpenseCents: expenseCents,
    totalIncomeCents: incomeCents,
  };
}

Page({
  data: {
    loading: true,
    loadError: false,
    accountGone: false,
    refreshBannerText: "",
    loadingMore: false,
    loadMoreError: false,
    hasMore: false,
    nextCursor: null,
    snapshotRevision: null,
    hideAmounts: false,

    accountId: "",
    accountName: "",
    accountScope: "owner", // 'owner' | 'ledger'
    accountLedgerId: "",
    canManageAccount: true,
    account: null,
    ledgerId: "",
    assetRevision: 0,

    // 统计数据（服务端全量汇总，与分页条数解耦）
    totalExpense: "0.00",
    totalIncome: "0.00",
    recordCount: 0,

    // 交易记录列表 (按日期分组)
    groupedRecords: [],
    records: [],

    // 安全区域
    safeBottom: 0,
  },

  onLoad(options) {
    this.captureAccountDetailReturnHandoff();
    this.initSafeArea();

    const accountId = (options && options.id) || "";
    const accountName = decodeURIComponent((options && options.name) || "");
    const accountScope = options && options.scope === "ledger" ? "ledger" : "owner";
    const accountLedgerId = options && options.ledgerId ? decodeURIComponent(options.ledgerId) : "";

    this._txRequestEpoch = (this._txRequestEpoch || 0) + 1;
    this._rawRecords = [];
    this._boundaryDaySummary = null;
    this._loadedTxRevision = null;
    this._skipNextOnShow = true;

    this.setData({
      accountId,
      accountName,
      accountScope,
      accountLedgerId,
      ...(accountLedgerId ? { ledgerId: accountLedgerId } : {}),
      hideAmounts: readHideAmounts(),
      loading: true,
      loadError: false,
      accountGone: false,
      refreshBannerText: "",
      loadingMore: false,
      loadMoreError: false,
      hasMore: false,
      nextCursor: null,
      snapshotRevision: null,
      records: [],
      groupedRecords: [],
      recordCount: 0,
      totalExpense: "0.00",
      totalIncome: "0.00",
    });

    this.initLedgerAndLoad();
  },

  onReady() {
    this.releaseAccountDetailReturnTransition();
  },

  async onShow() {
    const nextHideAmounts = readHideAmounts();
    if (this.data.hideAmounts !== nextHideAmounts) {
      this.setData({ hideAmounts: nextHideAmounts });
    }
    if (!this.data.accountId) return;
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }

    const info = await this.loadAccountInfo();
    if (!this.data.accountId) return;
    const latestRevision = info && info.ok ? info.revision : null;
    const needsRefresh = (
      this._loadedTxRevision === null ||
      (latestRevision !== null && latestRevision !== this._loadedTxRevision)
    );
    if (needsRefresh) {
      await this.loadAccountTransactions({ reset: true, showLoading: this._rawRecords.length === 0 });
    }
  },

  onUnload() {
    this._txRequestEpoch = (this._txRequestEpoch || 0) + 1;
    if (typeof this._cancelLoginReady === "function") {
      this._cancelLoginReady();
      this._cancelLoginReady = null;
    }
    this.releaseAccountDetailReturnTransition();
  },

  captureAccountDetailReturnHandoff() {
    const pending = app && app.globalData && app.globalData.pendingAccountDetailReturn;
    this._detailReturnToken = pending && pending.token ? pending.token : "";
    if (pending && app && app.globalData) {
      app.globalData.pendingAccountDetailReturn = null;
    }
  },

  releaseAccountDetailReturnTransition() {
    const token = this._detailReturnToken || "";
    this._detailReturnToken = "";
    const host = app && app.globalData && app.globalData._accountDetailReturnHost;
    if (host && typeof host.clearDetailReturnTransition === "function") {
      host.clearDetailReturnTransition(token ? { token } : {});
    }
  },

  onPullDownRefresh() {
    Promise.all([
      this.loadAccountInfo(),
      this.loadAccountTransactions({ reset: true, showLoading: false }),
    ]).finally(() => {
      if (typeof wx !== "undefined" && typeof wx.stopPullDownRefresh === "function") {
        wx.stopPullDownRefresh();
      }
    });
  },

  onReachBottom() {
    this.loadMoreTransactions();
  },

  loadMoreTransactions() {
    if (
      !this.data.accountId ||
      this.data.loading ||
      this.data.loadingMore ||
      !this.data.hasMore ||
      !this.data.nextCursor
    ) {
      return;
    }
    return this.loadAccountTransactions({ reset: false, showLoading: false });
  },

  onRetryLoadMore() {
    if (this.data.loadingMore || this.data.loading) return;
    this.setData({ loadMoreError: false });
    return this.loadMoreTransactions();
  },

  onRetryInitialLoad() {
    if (!this.data.accountId) return;
    this.loadAccountInfo();
    return this.loadAccountTransactions({ reset: true, showLoading: true });
  },

  initSafeArea() {
    const sys = (app && app.globalData && app.globalData.safeAreaInsets) || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initLedgerAndLoad() {
    if (typeof this._cancelLoginReady === "function") {
      this._cancelLoginReady();
      this._cancelLoginReady = null;
    }
    this._cancelLoginReady = app.whenLoginReady((loginData) => {
      const currentLedger = (loginData && loginData.currentLedger) || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ ledgerId: "" });
        this.loadAccountInfo();
        this.loadAccountTransactions({ reset: true, showLoading: true });
        return;
      }

      this.setData({
        ledgerId: this.data.accountLedgerId || currentLedger._id || "",
      });

      this.loadAccountInfo();
      this.loadAccountTransactions({ reset: true, showLoading: true });
    });
  },

  onAccountSettings() {
    if (!this.data.canManageAccount) {
      wx.showToast({ title: "只读成员无法编辑共享账本账户", icon: "none" });
      return;
    }
    const accountId = this.data.accountId;
    if (!accountId || !this.data.account || this._openingAccountSettings) return;
    this._openingAccountSettings = true;
    const openid = (app && app.globalData && app.globalData.openid) || "";
    const isLedgerScope = this.data.accountScope === "ledger" && this.data.accountLedgerId;
    const storageKey = isLedgerScope
      ? `bee_account_list_${openid || "anonymous"}_${this.data.accountLedgerId}`
      : `bee_account_list_${openid || "anonymous"}`;
    let accountsSnapshot = [];
    try {
      const cached = wx.getStorageSync(storageKey);
      if (Array.isArray(cached)) accountsSnapshot = cached;
    } catch (_) {}
    if (!accountsSnapshot.length && this.data.account) {
      accountsSnapshot = [this.data.account];
    }
    if (app && app.globalData) {
      app.globalData.pendingAccountEditSnapshot = {
        openid,
        accountId,
        account: this.data.account,
        accounts: accountsSnapshot,
        revision: Number(this.data.assetRevision || 0),
        createdAt: Date.now(),
      };
    }
    const scopeQuery = isLedgerScope
      ? `&scope=ledger&ledgerId=${encodeURIComponent(this.data.accountLedgerId)}`
      : "";
    wx.navigateTo({
      url: `/pkg-record/account/edit?id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(this.data.account.name || this.data.accountName || "")}${scopeQuery}`,
      fail: () => {
        if (app && app.globalData) app.globalData.pendingAccountEditSnapshot = null;
        wx.showToast({ title: "无法打开账户设置，请重试", icon: "none" });
      },
      complete: () => { this._openingAccountSettings = false; },
    });
  },

  // 读取账户元数据与最新资产版本
  async loadAccountInfo() {
    const { accountId, accountName, accountScope, accountLedgerId } = this.data;
    if (!accountId) return { ok: false, revision: null };

    const isLedgerScope = accountScope === "ledger" && accountLedgerId;
    const openid = (app && app.globalData && app.globalData.openid) || "anonymous";
    const accountStorageKey = isLedgerScope
      ? `bee_account_list_${openid}_${accountLedgerId}`
      : `bee_account_list_${openid}`;
    let localAccounts = [];
    try {
      localAccounts = wx.getStorageSync(accountStorageKey) || [];
    } catch (_) {}

    let cloudOk = false;
    let latestRevision = null;
    try {
      const queryPayload = isLedgerScope
        ? { scope: "ledger", ledgerId: accountLedgerId }
        : { scope: "owner" };
      const cloud = await callCloud("asset/accounts/get", queryPayload, { showError: false });
      localAccounts = (cloud && cloud.accounts) || [];
      latestRevision = Number((cloud && cloud.revision) || 0);
      cloudOk = true;
      if (this.data.accountId !== accountId) return { ok: false, revision: null };
      this.setData({
        assetRevision: latestRevision,
        canManageAccount: isLedgerScope ? cloud.canWrite !== false : true,
      });
      try {
        wx.setStorageSync(accountStorageKey, localAccounts);
      } catch (_) {}
    } catch (error) {
      console.warn("[AccountDetail] using cached account:", error);
    }
    if (this.data.accountId !== accountId) return { ok: false, revision: null };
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

    const displayAccount = {
      ...acc,
      balanceFormatted: formatAmount(acc.balance, { showSymbol: false }),
      isValuation: acc.category === "valuation" || ["real_estate", "vehicle", "investment", "insurance", "social_fund", "loan"].includes(acc.typeKey || acc.type),
    };

    this.setData({
      account: displayAccount,
      accountName: displayAccount.name,
    });

    if (typeof wx !== "undefined" && typeof wx.setNavigationBarTitle === "function") {
      wx.setNavigationBarTitle({
        title: "账户明细",
      });
    }
    return { ok: cloudOk, revision: latestRevision };
  },

  buildGroupedRecords(records, boundaryDaySummary) {
    const groupMap = new Map();
    for (const r of records || []) {
      const d = r.date || (r.createdAt ? formatDate(r.createdAt, "YYYY-MM-DD") : "其他");
      if (!groupMap.has(d)) {
        groupMap.set(d, {
          date: d,
          relativeDate: formatRelativeDate(d),
          dayExpenseCents: 0,
          dayIncomeCents: 0,
          items: [],
        });
      }

      const group = groupMap.get(d);
      const amt = Number(r.amount) || 0;
      const cents = toAmountCents(amt);
      if (r.type === "expense" || (r.type === "transfer" && r.accountDirection === "out")) {
        group.dayExpenseCents += cents;
      } else if (r.type === "income" || (r.type === "transfer" && r.accountDirection === "in")) {
        group.dayIncomeCents += cents;
      }

      const catMeta = getCategoryMeta(r.categoryIcon || r.categoryName, r.colorFamily);
      group.items.push({
        ...r,
        id: r._id || r.id || "",
        iconPath: catMeta.iconPath || "/icons/category/category-other.svg",
        colorFamily: r.colorFamily || catMeta.family || "",
        categoryColor: catMeta.color || "#FACB16",
        displayNote: r.note || r.remark || "",
        amountFormatted: formatAmount(amt, { showSymbol: false }),
      });
    }

    return Array.from(groupMap.values()).map((g) => {
      const useBoundary = Boolean(boundaryDaySummary && boundaryDaySummary.date === g.date);
      const dayExpenseCents = useBoundary ? Number(boundaryDaySummary.expenseCents || 0) : g.dayExpenseCents;
      const dayIncomeCents = useBoundary ? Number(boundaryDaySummary.incomeCents || 0) : g.dayIncomeCents;
      const dayExpense = dayExpenseCents / 100;
      const dayIncome = dayIncomeCents / 100;
      return {
        date: g.date,
        relativeDate: g.relativeDate,
        dayExpense,
        dayIncome,
        dayExpenseFormatted: formatAmount(dayExpense, { showSymbol: false }),
        dayIncomeFormatted: formatAmount(dayIncome, { showSymbol: false }),
        items: g.items,
      };
    });
  },

  // 分页拉取该账户关联的历史交易
  async loadAccountTransactions(options = {}) {
    const normalized = typeof options === "boolean"
      ? { reset: true, showLoading: options }
      : { reset: true, showLoading: false, ...(options || {}) };
    const { reset, showLoading } = normalized;
    const { accountId } = this.data;
    if (!accountId) return;

    if (!reset && (this.data.loadingMore || this.data.loading || !this.data.hasMore || !this.data.nextCursor)) {
      return;
    }

    let epoch;
    const isLedgerScope = this.data.accountScope === "ledger" && this.data.accountLedgerId;
    const payload = {
      accountId,
      scope: isLedgerScope ? "ledger" : "owner",
      ...(isLedgerScope ? { ledgerId: this.data.accountLedgerId } : {}),
      pageSize: ACCOUNT_RECORDS_PAGE_SIZE,
      includeSummary: reset,
    };

    if (reset) {
      epoch = (this._txRequestEpoch || 0) + 1;
      this._txRequestEpoch = epoch;
      if (showLoading) {
        this.setData({ loading: true, loadError: false, loadMoreError: false, loadingMore: false });
      } else {
        this.setData({ loadError: false, loadMoreError: false, loadingMore: false });
      }
    } else {
      epoch = this._txRequestEpoch || 0;
      payload.cursor = this.data.nextCursor;
      if (this.data.snapshotRevision !== null && this.data.snapshotRevision !== undefined) {
        payload.expectedRevision = this.data.snapshotRevision;
      }
      this.setData({ loadingMore: true, loadMoreError: false });
    }

    try {
      const res = await callCloud("asset/records/list", payload, { showError: false });
      if (epoch !== this._txRequestEpoch || this.data.accountId !== accountId) return;

      const pageRecords = (res && Array.isArray(res.records)) ? res.records : [];
      const mergedRecords = reset
        ? deduplicateRecords(pageRecords)
        : deduplicateRecords([...(this._rawRecords || []), ...pageRecords]);
      this._rawRecords = mergedRecords;

      const hasMore = Boolean(res && res.hasMore && res.nextCursor);
      const nextCursor = hasMore ? res.nextCursor : null;
      const boundaryDaySummary = hasMore && res && res.boundaryDaySummary ? res.boundaryDaySummary : null;
      this._boundaryDaySummary = boundaryDaySummary;

      const groupedRecords = this.buildGroupedRecords(mergedRecords, boundaryDaySummary);
      const snapshotRevision = (res && res.snapshotRevision !== undefined && res.snapshotRevision !== null)
        ? Number(res.snapshotRevision)
        : this.data.snapshotRevision;

      const patch = {
        loading: false,
        loadError: false,
        accountGone: false,
        refreshBannerText: "",
        loadingMore: false,
        loadMoreError: false,
        records: mergedRecords,
        groupedRecords,
        hasMore,
        nextCursor,
        snapshotRevision,
      };

      if (reset) {
        const summary = (res && res.summary) ? res.summary : summarizeLocalRecords(mergedRecords);
        const totalExpenseCents = Number(summary.totalExpenseCents || 0);
        const totalIncomeCents = Number(summary.totalIncomeCents || 0);
        patch.recordCount = Number(summary.recordCount || 0);
        patch.totalExpense = formatAmount(totalExpenseCents / 100, { showSymbol: false });
        patch.totalIncome = formatAmount(totalIncomeCents / 100, { showSymbol: false });
        this._loadedTxRevision = snapshotRevision !== null && snapshotRevision !== undefined
          ? snapshotRevision
          : this.data.assetRevision;
      }

      this.setData(patch);
    } catch (err) {
      if (epoch !== this._txRequestEpoch || this.data.accountId !== accountId) return;
      console.error("[AccountDetail] loadAccountTransactions error:", err);

      if (!reset && err && (err.code === "ASSET_RECORD_SNAPSHOT_CHANGED" || err.code === "INVALID_RECORD_CURSOR")) {
        this.setData({ loadingMore: false, loadMoreError: false });
        if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
          wx.showToast({ title: "流水已更新，已为你刷新最新明细", icon: "none" });
        }
        this.loadAccountInfo();
        await this.loadAccountTransactions({ reset: true, showLoading: false });
        return;
      }

      if (!reset) {
        this.setData({ loadingMore: false, loadMoreError: true });
        return;
      }

      if (err && err.code === "ACCOUNT_NOT_FOUND") {
        this._rawRecords = [];
        this.setData({
          loading: false,
          loadingMore: false,
          loadError: true,
          accountGone: true,
          refreshBannerText: "",
          records: [],
          groupedRecords: [],
        });
        return;
      }

      const hasExisting = (this._rawRecords || []).length > 0;
      this.setData({
        loading: false,
        loadingMore: false,
        loadError: !hasExisting,
        refreshBannerText: hasExisting ? "刷新失败，当前显示上次记录" : "",
      });
    }
  },

  onRetryRefreshBanner() {
    this.setData({ refreshBannerText: "" });
    this.loadAccountInfo();
    this.loadAccountTransactions({ reset: true, showLoading: false });
  },

  onBackToAssetList() {
    wx.navigateBack({
      fail: () => {
        if (typeof wx.switchTab === "function") {
          wx.switchTab({ url: "/pages/account/account" });
        }
      },
    });
  },

  // 点击单笔流水跳转详情
  onRecordTap(e) {
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    navigateToRecordDetail({
      app,
      item,
      ledgerId: item.ledgerId || this.data.ledgerId,
    });
  },

  // 快速记一笔并默认带入当前账户（使用分包栈页压栈打开，返回直接 navigateBack 零闪现）
  onAddTransaction() {
    const { accountName, accountId, ledgerId } = this.data;
    if (!accountId || this._openingRecordEditor) return;
    const context = {
      type: 'expense',
      ledgerId,
      defaultAccountId: accountId,
      defaultAccount: accountName,
      returnUrl: `/pkg-record/account/detail?id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(accountName)}`,
    };
    app.globalData.pendingRecordContext = context;
    this._openingRecordEditor = true;
    wx.navigateTo({
      url: '/pkg-record/record/editor',
      fail: () => {
        if (app.globalData.pendingRecordContext === context) app.globalData.pendingRecordContext = null;
        wx.showToast({ title: '无法打开记账页，请重试', icon: 'none' });
      },
      complete: () => { this._openingRecordEditor = false; },
    });
  },

  onAddRecordTap() {
    return this.onAddTransaction();
  },

  // 快速转账/还款操作 (对标 BeeCount，常规账户预填转出，信用卡预填还款转入)
  onTransferTransaction() {
    const { account, accountId, ledgerId, accountName } = this.data;
    if (!accountId || this._openingTransfer) return;
    const isCredit = account && (account.isLiability || account.typeKey === 'credit' || account.type === 'credit_card');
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
      returnUrl: `/pkg-record/account/detail?id=${encodeURIComponent(accountId)}&name=${encodeURIComponent(accountName)}`,
    };
    app.globalData.pendingRecordContext = context;
    this._openingTransfer = true;
    wx.navigateTo({
      url: '/pkg-record/record/editor',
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
