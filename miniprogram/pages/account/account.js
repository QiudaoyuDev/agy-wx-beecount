/**
 * 蜜记 - 资产账户管理页面 (account.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");
const { readMigratedStorage } = require("../../utils/storage-migration");
const { dataCache, STALE_TIMES } = require("../../utils/data-cache");

const { ACCOUNT_TYPES, ACCOUNT_TYPE_ORDER, accountTypeKey } = require("../../utils/account-types");

const DETAIL_RETURN_HANDOFF_MAX_AGE_MS = 5000;
const DETAIL_RETURN_PREPARE_FALLBACK_MS = 200;
const DETAIL_RETURN_SLOW_HINT_MS = 1500;
const DETAIL_RETURN_WATCHDOG_MS = 3500;

function accountTypeChoices(category) {
  return ACCOUNT_TYPES.map((type, index) => ({ ...type, index }))
    .filter((type) => type.category === category);
}

/** 解析账户创建时间戳（毫秒）；无 createdAt 时回退到 acc_<ms>_ 标识。 */
function accountCreatedTimeMs(account) {
  if (!account) return NaN;
  const raw = account.createdAt;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (raw instanceof Date && Number.isFinite(raw.getTime())) return raw.getTime();
  if (typeof raw === "string" && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (raw && typeof raw === "object" && raw.$date != null) {
    const nested = typeof raw.$date === "number" ? raw.$date : Date.parse(String(raw.$date));
    if (Number.isFinite(nested)) return nested;
  }
  const idMatch = typeof account.id === "string" ? /^acc_(\d{13})_/.exec(account.id) : null;
  return idMatch ? Number(idMatch[1]) : NaN;
}

function compareAccountsByCreatedAt(a, b) {
  const aTime = accountCreatedTimeMs(a);
  const bTime = accountCreatedTimeMs(b);
  if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
    return aTime - bTime;
  }
  return (a._originalIndex || 0) - (b._originalIndex || 0);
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

// 内存级净资产走势缓存，避免跨 Tab / 切回资产页时折线/柱状图重新加载闪烁
let _trendMemoryCache = {
  openid: "",
  ledgerId: "",
  assetScope: "personal",
  assetRevision: 0,
  month: "",
  points: [],
  selectedTrendIndex: 0,
  savedAt: 0,
};

function resolveLedgerMeta(currentLedger) {
  if (!currentLedger || !currentLedger._id) {
    return {
      ledgerId: "",
      currentLedgerName: "",
      currentLedgerIsShared: false,
      currentLedgerRole: "owner",
      isOwner: true,
    };
  }
  const isShared = currentLedger.type === "shared";
  const role = currentLedger.role || currentLedger.myRole || (isShared ? "member" : "owner");
  return {
    ledgerId: currentLedger._id,
    currentLedgerName: currentLedger.name || "共享账本",
    currentLedgerIsShared: isShared,
    currentLedgerRole: role,
    isOwner: !isShared || role === "owner",
  };
}

Page({
  data: {
    loading: true,
    ledgerId: "",
    currentLedgerName: "",
    currentLedgerIsShared: false,
    currentLedgerRole: "owner",
    assetScope: "personal", // 兼容保留；共享账本下主列表采用 combined 合并视图
    canManageAssets: true,
    canWriteLedger: true,
    showAssetScopeHelp: false,
    personalRevision: 0,
    ledgerRevision: 0,
    assetRevision: 0,
    isOwner: true,

    // 资产总览
    totalAssets: "0.00",
    totalLiabilities: "0.00",
    netWorth: "0.00",
    isNegativeNet: false,
    isNegativeAssets: false,

    // 净资产卡片分段切换: 'trend' (走势) | 'composition' (构成)
    cardTab: "trend",
    trendPoints: [],
    compositionList: [],
    compositionNote: "",
    compositionEmptyHint: "",

    // 分类区块与分组 (日常账户 vs 估值账户 彻底分离，对标 BeeCount)
    classificationSections: [],
    filteredClassifications: [],
    accountGroups: [],
    allAccounts: [],
    hiddenAccounts: [],
    hiddenAccountsCollapsed: true,
    deletedAccounts: [],
    deletedAccountsCollapsed: true,
    showAccountPurgeConfirm: false,
    showAccountDeleteConfirm: false,
    showAccountRestoreConfirm: false,
    accountStateBusy: false,
    accountStateTarget: null,
    toastState: { show: false, text: "", variant: "success" },
    assetFilter: "all",
    sortBy: "createdAt",
    sortDirection: "desc",
    accountSearch: "",
    selectedTrendIndex: 5,
    privacyHidden: false,
    collapsedClassifications: {},

    // 模态弹窗与分类选择
    showModal: false,
    isEditing: false,
    editingAccount: null,
    editingAssetRevision: null,
    modalCategory: "daily", // 'daily' | 'valuation'
    accountTypeOptions: ACCOUNT_TYPES,
    accountTypeChoices: accountTypeChoices("daily"),
    selectedTypeIndex: 0,
    showHideConfirm: false,
    hideBusy: false,
    inputName: "",
    inputBalance: "",
    isNegative: false,

    // 安全区域
    safeBottom: 0,

    // 从记账页经资产 Tab 返回账户明细/账单详情时的无缝过渡态（防止切 Tab 瞬间闪现资产列表）
    returningToAccountDetail: false,
    returningToAccountDetailSlow: false,
    returningAccountName: "",
    returningDetailText: "",
  },

  onLoad() {
    this._skipNextOnShow = true;
    if (app && app.globalData) {
      app.globalData._accountDetailReturnHost = this;
    }
    this.initSafeArea();
    const activeHandoff = this.getActiveDetailReturnHandoff();
    if (activeHandoff) {
      this._skipNextOnShow = false;
      this.prepareDetailReturnTransition(activeHandoff);
      return;
    }
    this.initLedgerAndLoad();
  },

  onShow() {
    if (app && app.globalData) {
      app.globalData._accountDetailReturnHost = this;
    }
    const activeHandoff = this.getActiveDetailReturnHandoff();
    if (activeHandoff) {
      this._skipNextOnShow = false;
      this.prepareDetailReturnTransition(activeHandoff);
      if (typeof wx !== "undefined" && typeof wx.setNavigationBarTitle === "function") {
        this._detailReturnTitleApplied = true;
        wx.setNavigationBarTitle({
          title: activeHandoff.navTitle || "账户明细",
        });
      }
      return;
    }
    if (this.data.returningToAccountDetail || this._detailReturnToken || this._detailReturnTitleApplied) {
      this.clearDetailReturnTransition({ restoreTitle: true });
    }
    this.setData({ privacyHidden: !!readMigratedStorage("hideAmounts") });
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3, modalHidden: this.data.showModal });
    }

    this.syncCurrentLedgerFromApp();
    if (app && app.globalData && app.globalData.pendingAssetScopeSwitch) {
      app.globalData.pendingAssetScopeSwitch = null;
    }
    if (app && app.globalData && app.globalData.pendingAssetToast) {
      const pendingToast = String(app.globalData.pendingAssetToast);
      app.globalData.pendingAssetToast = null;
      this.showBrandToast(pendingToast, "success");
    }
    const pending = app.globalData.pendingAccountSettings;
    const sameOwner = pending && pending.openid && pending.openid === app.globalData.openid;
    const cachedAccount = sameOwner && this._loadedAccountsOwner === pending.openid &&
      this.data.allAccounts.find(item => item.id === pending.accountId);
    if (cachedAccount) {
      app.globalData.pendingAccountSettings = null;
      this.onEditAccountModal({ currentTarget: { dataset: { account: cachedAccount } } });
    }
    if (this._skipNextOnShow && !pending) {
      this._skipNextOnShow = false;
      return;
    }
    this._skipNextOnShow = false;
    this.loadAccounts(false, { allowCache: !pending }).then((loaded) => {
      if (!pending || app.globalData.pendingAccountSettings !== pending) return;
      app.globalData.pendingAccountSettings = null;
      if (!loaded || pending.openid !== app.globalData.openid) return;
      const account = this.data.allAccounts.find(item => item.id === pending.accountId);
      if (!account) {
        wx.showToast({ title: "账户已不可用，请刷新后重试", icon: "none" });
        return;
      }
      this.onEditAccountModal({ currentTarget: { dataset: { account } } });
    });
  },

  onUnload() {
    this.clearDetailReturnTimers();
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (app && app.globalData && app.globalData._accountDetailReturnHost === this) {
      app.globalData._accountDetailReturnHost = null;
    }
  },

  showBrandToast(text, variant = "success", duration = 2000) {
    if (!text) return;
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    this.setData({
      toastState: { show: true, text: String(text), variant: variant || "success" },
    });
    this._toastTimer = setTimeout(() => {
      this._toastTimer = null;
      this.setData({ "toastState.show": false });
    }, duration);
  },

  getActiveDetailReturnHandoff() {
    const handoff = app && app.globalData && app.globalData.pendingAccountDetailReturn;
    if (!handoff || !handoff.targetUrl) return null;
    const createdAt = Number(handoff.createdAt || 0);
    if (createdAt > 0 && Date.now() - createdAt > DETAIL_RETURN_HANDOFF_MAX_AGE_MS) {
      app.globalData.pendingAccountDetailReturn = null;
      return null;
    }
    return handoff;
  },

  clearDetailReturnTimers() {
    if (this._detailReturnPrepareTimer) {
      clearTimeout(this._detailReturnPrepareTimer);
      this._detailReturnPrepareTimer = null;
    }
    if (this._detailReturnSlowTimer) {
      clearTimeout(this._detailReturnSlowTimer);
      this._detailReturnSlowTimer = null;
    }
    if (this._detailReturnWatchdogTimer) {
      clearTimeout(this._detailReturnWatchdogTimer);
      this._detailReturnWatchdogTimer = null;
    }
  },

  prepareDetailReturnTransition(handoff = {}, onReady) {
    const token = String(handoff.token || `acc_ret_${Date.now()}`);
    const accountName = String(handoff.accountName || "");
    const loadingText = String(handoff.loadingText || "");
    const alreadyPrepared = this._detailReturnToken === token && this.data.returningToAccountDetail;
    this.setModalTabBarHidden(true);
    if (typeof wx !== "undefined" && typeof wx.hideTabBar === "function") {
      this._hidNativeTabBar = true;
      try { wx.hideTabBar({ animation: false }); } catch (_) {}
    }

    if (alreadyPrepared) {
      if (typeof onReady === "function") onReady();
      return;
    }

    this.clearDetailReturnTimers();
    this._detailReturnToken = token;

    this._detailReturnSlowTimer = setTimeout(() => {
      this._detailReturnSlowTimer = null;
      if (this._detailReturnToken === token && this.data.returningToAccountDetail) {
        this.setData({ returningToAccountDetailSlow: true });
      }
    }, DETAIL_RETURN_SLOW_HINT_MS);

    this._detailReturnWatchdogTimer = setTimeout(() => {
      this._detailReturnWatchdogTimer = null;
      if (this._detailReturnToken !== token) return;
      if (app && app.globalData && app.globalData.pendingAccountDetailReturn &&
          app.globalData.pendingAccountDetailReturn.token === token) {
        app.globalData.pendingAccountDetailReturn = null;
      }
      this.clearDetailReturnTransition({ token, restoreTitle: true, reload: true });
    }, DETAIL_RETURN_WATCHDOG_MS);

    let notified = false;
    const finish = () => {
      if (notified) return;
      notified = true;
      if (this._detailReturnPrepareTimer) {
        clearTimeout(this._detailReturnPrepareTimer);
        this._detailReturnPrepareTimer = null;
      }
      if (typeof onReady === "function") onReady();
    };

    this.setData({
      returningToAccountDetail: true,
      returningToAccountDetailSlow: false,
      returningAccountName: accountName,
      returningDetailText: loadingText,
    }, () => {
      if (typeof wx !== "undefined" && typeof wx.nextTick === "function") {
        wx.nextTick(finish);
      } else {
        finish();
      }
    });

    if (!notified && typeof onReady === "function") {
      this._detailReturnPrepareTimer = setTimeout(finish, DETAIL_RETURN_PREPARE_FALLBACK_MS);
    }
  },

  syncCurrentLedgerFromApp() {
    const currentLedger = app && app.globalData && app.globalData.currentLedger;
    const meta = resolveLedgerMeta(currentLedger);
    if (meta.ledgerId !== this.data.ledgerId ||
        meta.currentLedgerName !== this.data.currentLedgerName ||
        meta.currentLedgerIsShared !== this.data.currentLedgerIsShared ||
        meta.currentLedgerRole !== this.data.currentLedgerRole) {
      const canWriteLedger = !meta.currentLedgerIsShared || meta.currentLedgerRole === "owner" || meta.currentLedgerRole === "member";
      this.setData({
        ...meta,
        assetScope: "personal",
        canManageAssets: true,
        canWriteLedger,
      });
    }
  },

  onOpenAssetScopeHelp() {
    this.setModalTabBarHidden(true);
    this.setData({ showAssetScopeHelp: true });
  },

  onCloseAssetScopeHelp() {
    this.setData({ showAssetScopeHelp: false });
    this.setModalTabBarHidden(false);
  },

  getAccountScopeContext(account) {
    const openid = (app && app.globalData && app.globalData.openid) || "anonymous";
    const isLedger = Boolean(account && account.scope === "ledger");
    const targetLedgerId = (account && account.ledgerId) || this.data.ledgerId || "";
    if (isLedger && targetLedgerId) {
      return {
        scope: "ledger",
        ledgerId: targetLedgerId,
        payload: { scope: "ledger", ledgerId: targetLedgerId },
        revision: Number(this.data.ledgerRevision || 0),
        storageKey: `bee_account_list_${openid}_${targetLedgerId}`,
        canWrite: this.data.canWriteLedger !== false,
      };
    }
    const personalRev = Number(this.data.personalRevision || this.data.assetRevision || 0);
    return {
      scope: "personal",
      ledgerId: "",
      payload: {},
      revision: personalRev,
      storageKey: this.getAccountStorageKey(openid),
      canWrite: true,
    };
  },

  accountsForScope(accounts, scope, ledgerId = "") {
    return (accounts || []).filter((item) => {
      const itemScope = item && item.scope === "ledger" ? "ledger" : "personal";
      if (itemScope !== scope) return false;
      if (scope === "ledger" && ledgerId) {
        return !item.ledgerId || item.ledgerId === ledgerId;
      }
      return true;
    });
  },

  getScopePayload(account = null) {
    if (account) return this.getAccountScopeContext(account).payload;
    return this.data.assetScope === "ledger" && this.data.ledgerId
      ? { scope: "ledger", ledgerId: this.data.ledgerId }
      : {};
  },

  getAccountStorageKey(openid) {
    const id = openid || "anonymous";
    if (this.data.currentLedgerIsShared && this.data.ledgerId) {
      return `bee_account_list_${id}_combined_${this.data.ledgerId}`;
    }
    return this.data.assetScope === "ledger" && this.data.ledgerId
      ? `bee_account_list_${id}_${this.data.ledgerId}`
      : `bee_account_list_${id}`;
  },

  clearDetailReturnTransition({ token, restoreTitle = false, reload = false } = {}) {
    if (token && this._detailReturnToken && token !== this._detailReturnToken) return;
    const wasActive = Boolean(
      this.data.returningToAccountDetail ||
      this.data.returningToAccountDetailSlow ||
      this.data.returningAccountName ||
      this._detailReturnToken
    );
    this.clearDetailReturnTimers();
    this._detailReturnToken = "";
    if (app && app.globalData && app.globalData.pendingAccountDetailReturn &&
        (!token || app.globalData.pendingAccountDetailReturn.token === token)) {
      app.globalData.pendingAccountDetailReturn = null;
    }
    if (this.data.returningToAccountDetail || this.data.returningToAccountDetailSlow || this.data.returningAccountName || this.data.returningDetailText) {
      this.setData({
        returningToAccountDetail: false,
        returningToAccountDetailSlow: false,
        returningAccountName: "",
        returningDetailText: "",
      });
    }
    if (wasActive) {
      const keepHidden = Boolean(
        this.data.showModal ||
        this.data.showAccountRestoreConfirm ||
        this.data.showAccountPurgeConfirm
      );
      this.setModalTabBarHidden(keepHidden);
      if (this._hidNativeTabBar) {
        this._hidNativeTabBar = false;
        if (typeof wx !== "undefined" && typeof wx.showTabBar === "function") {
          try { wx.showTabBar({ animation: false }); } catch (_) {}
        }
      }
    }
    if ((restoreTitle || reload) && this._detailReturnTitleApplied) {
      this._detailReturnTitleApplied = false;
      if (typeof wx !== "undefined" && typeof wx.setNavigationBarTitle === "function") {
        wx.setNavigationBarTitle({ title: "资产" });
      }
    }
    if (reload) {
      this.syncCurrentLedgerFromApp();
      this.loadAccounts(false);
    }
  },

  onCancelDetailReturnTransition() {
    this.clearDetailReturnTransition({ restoreTitle: true, reload: true });
  },

  onPullDownRefresh() {
    this.loadAccounts(false, { forceTrend: true }).then(() => {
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
      const meta = resolveLedgerMeta(currentLedger);
      if (!meta.ledgerId) {
        this.setData({ loading: false, ...meta, assetScope: "personal", canManageAssets: true });
        this.loadAccounts(true);
        return;
      }

      const canWriteLedger = !meta.currentLedgerIsShared || meta.currentLedgerRole === "owner" || meta.currentLedgerRole === "member";

      this.setData({
        ...meta,
        assetScope: "personal",
        canManageAssets: true,
        canWriteLedger,
      });

      this.loadAccounts(true);
    });
  },

  async loadAccounts(showLoading = false, options = {}) {
    const allowCache = Boolean(options && options.allowCache);
    const forceTrend = Boolean(options && options.forceTrend);
    const ledgerId = this.data.ledgerId;
    const isCombined = Boolean(this.data.currentLedgerIsShared && ledgerId);
    const assetScope = isCombined ? "combined" : "personal";
    const openid = app.globalData.openid;
    const cacheDomainKey = isCombined ? `accounts_combined_${ledgerId}` : "accounts";
    const personalRev = typeof app.getDomainRevision === "function"
      ? app.getDomainRevision("asset", openid)
      : 0;
    const ledgerRev = isCombined && typeof app.getDomainRevision === "function"
      ? app.getDomainRevision("asset", ledgerId)
      : 0;
    const assetDomainRev = isCombined ? `${personalRev}:${ledgerRev}` : personalRev;

    if (allowCache && openid) {
      const cached = dataCache.get("asset", cacheDomainKey, {
        openid,
        domainRevision: assetDomainRev,
        staleTimeMs: STALE_TIMES.ASSET_MS,
      });
      if (cached.hit && cached.fresh && cached.data) {
        const loadedKey = `${openid}:${assetScope}:${isCombined ? ledgerId : ""}`;
        if (this._loadedAccountsOwner === loadedKey && !this.data.loading) {
          return true;
        }
        const cachedPayload = cached.data;
        let localAccounts = Array.isArray(cachedPayload.accounts) ? cachedPayload.accounts.slice() : [];
        const deletedAccounts = Array.isArray(cachedPayload.deletedAccounts) ? cachedPayload.deletedAccounts : [];
        const cachedPersonalRev = Number(cachedPayload.personalRevision ?? cachedPayload.revision ?? 0);
        const cachedLedgerRev = Number(cachedPayload.ledgerRevision ?? 0);
        this.setData({
          personalRevision: cachedPersonalRev,
          ledgerRevision: cachedLedgerRev,
          assetRevision: cachedPersonalRev,
          deletedAccounts,
          canManageAssets: true,
          ...(cachedPayload.canWriteLedger !== undefined ? { canWriteLedger: cachedPayload.canWriteLedger } : {}),
        });
        const savedOrder = wx.getStorageSync(`bee_account_order_${openid || "anonymous"}`);
        if (Array.isArray(savedOrder) && savedOrder.length) {
          const rank = new Map(savedOrder.map((id, index) => [id, index]));
          localAccounts = [...localAccounts].sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
        }
        this.calculateAndSetAccounts(localAccounts);
        this._loadedAccountsOwner = loadedKey;
        this.loadNetWorthTrend({ force: false });
        return true;
      }
    }

    const requestId = this._accountLoadRequestId = (this._accountLoadRequestId || 0) + 1;
    if (this._localDeletionOwner !== openid) {
      this._localDeletionOwner = openid;
      this._locallyDeletedAccountIds = new Set();
    }
    const accountStorageKey = this.getAccountStorageKey(app.globalData.openid);

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const queryPayload = isCombined
        ? { scope: "combined", ledgerId, includeDeleted: true }
        : { includeDeleted: true };
      const response = await callCloud("asset/accounts/get", queryPayload, { showError: false });
      const currentScope = (this.data.currentLedgerIsShared && this.data.ledgerId) ? "combined" : "personal";
      if (requestId !== this._accountLoadRequestId || openid !== app.globalData.openid ||
          ledgerId !== this.data.ledgerId || assetScope !== currentScope) return;
      let localAccounts = response.accounts || [];
      this._locallyDeletedAccountIds = new Set();
      const rawDeleted = response.deletedAccounts || [];
      const deletedAccounts = rawDeleted.map(account => {
        const typeKey = accountTypeKey(account);
        const typeMeta = ACCOUNT_TYPES.find(t => t.key === typeKey) || {};
        const scope = account.scope === "ledger" ? "ledger" : "personal";
        return {
          ...account,
          scope,
          isSharedAccount: scope === "ledger",
          uid: `${scope}:${account.id}`,
          icon: account.icon || typeMeta.icon || "/icons/account/other_account.svg",
          color: account.color || typeMeta.color || "#FACB16",
        };
      });
      const nextPersonalRev = Number(response.personalRevision ?? response.revision ?? 0);
      const nextLedgerRev = Number(response.ledgerRevision ?? 0);
      const canWriteLedger = isCombined ? response.canWriteLedger !== false : true;
      this.setData({
        personalRevision: nextPersonalRev,
        ledgerRevision: nextLedgerRev,
        assetRevision: nextPersonalRev,
        deletedAccounts,
        canManageAssets: true,
        canWriteLedger,
      });
      wx.setStorageSync(accountStorageKey, localAccounts);
      if (openid) {
        dataCache.set("asset", cacheDomainKey, {
          accounts: localAccounts,
          deletedAccounts,
          personalRevision: nextPersonalRev,
          ledgerRevision: nextLedgerRev,
          revision: nextPersonalRev,
          canWriteLedger,
        }, {
          openid,
          domainRevision: assetDomainRev,
        });
      }

      const savedOrder = wx.getStorageSync(`bee_account_order_${app.globalData.openid || "anonymous"}`);
      if (Array.isArray(savedOrder) && savedOrder.length) {
        const rank = new Map(savedOrder.map((id, index) => [id, index]));
        localAccounts = [...localAccounts].sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
      }
      this.calculateAndSetAccounts(localAccounts);
      this._loadedAccountsOwner = `${openid}:${assetScope}:${isCombined ? ledgerId : ""}`;
      this.loadNetWorthTrend({ force: forceTrend });
      return true;
    } catch (err) {
      if (requestId !== this._accountLoadRequestId || openid !== app.globalData.openid || ledgerId !== this.data.ledgerId) return;
      this._loadedAccountsOwner = null;
      console.error("[AccountPage] loadAccounts error:", err);
      const cached = wx.getStorageSync(accountStorageKey);
      const locallyDeleted = this._locallyDeletedAccountIds || new Set();
      this.calculateAndSetAccounts(Array.isArray(cached) ? cached.filter(account => !locallyDeleted.has(account.id)) : []);
      if (wx.showToast) wx.showToast({ title: "云端账户加载失败，显示本地缓存", icon: "none" });
      return false;
    }
  },

  async loadNetWorthTrend({ force = false } = {}) {
    const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const { ledgerId, personalRevision, ledgerRevision } = this.data;
    const isCombined = Boolean(this.data.currentLedgerIsShared && ledgerId);
    const assetScope = isCombined ? "combined" : "personal";
    const trendRevisionKey = isCombined ? `${personalRevision}:${ledgerRevision}` : personalRevision;
    const openid = app.globalData.openid;
    const requestId = this._trendRequestId = (this._trendRequestId || 0) + 1;

    // 内存缓存命中：避免切回页面时反复重绘走势图闪烁；在新鲜期内直接跳过重复云函数请求
    const cacheHit =
      !force &&
      _trendMemoryCache.points &&
      _trendMemoryCache.points.length > 0 &&
      _trendMemoryCache.openid === openid &&
      _trendMemoryCache.ledgerId === ledgerId &&
      _trendMemoryCache.assetScope === assetScope &&
      _trendMemoryCache.assetRevision === trendRevisionKey &&
      _trendMemoryCache.month === currentMonth;

    if (cacheHit) {
      if (!this.data.trendPoints || !this.data.trendPoints.length) {
        this.setData({
          trendPoints: _trendMemoryCache.points,
          selectedTrendIndex: _trendMemoryCache.selectedTrendIndex,
        });
      }
      if (_trendMemoryCache.savedAt && Date.now() - _trendMemoryCache.savedAt <= STALE_TIMES.ASSET_MS) {
        return;
      }
    }

    try {
      const payload = isCombined ? { scope: "combined", ledgerId } : {};
      const result = await callCloud("asset/net-worth/trend", payload, { showError: false });
      const currentScope = (this.data.currentLedgerIsShared && this.data.ledgerId) ? "combined" : "personal";
      const currentTrendRevKey = currentScope === "combined"
        ? `${this.data.personalRevision}:${this.data.ledgerRevision}`
        : this.data.personalRevision;
      if (requestId !== this._trendRequestId || openid !== app.globalData.openid ||
          ledgerId !== this.data.ledgerId || trendRevisionKey !== currentTrendRevKey ||
          assetScope !== currentScope) return;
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
        openid,
        ledgerId,
        assetScope,
        assetRevision: trendRevisionKey,
        month: currentMonth,
        points,
        selectedTrendIndex: selectedIndex,
        savedAt: Date.now(),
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

    const formattedAccounts = accounts.map((acc, index) => {
      const shownBalance = Number(acc.balance) || 0;
      const typeKey = accountTypeKey(acc);
      const typeMeta = ACCOUNT_TYPES.find((t) => t.key === typeKey) || {};
      const signedBalance = Number.isFinite(Number(acc.balanceSigned))
        ? Number(acc.balanceSigned)
        : (acc.isLiability || typeMeta.isLiability ? -Math.abs(shownBalance) : shownBalance);
      const isCreditOverpayment = (acc.type === "credit_card" || acc.typeKey === "credit") && signedBalance > 0;
      const isLiability = (acc.isLiability !== undefined ? acc.isLiability : (typeMeta.isLiability || false)) && !isCreditOverpayment;
      const isNegativeBalance = !isLiability && signedBalance < 0;
      const group = isCreditOverpayment ? "bank" : (acc.group || typeMeta.group || (isLiability ? "liability" : "bank"));
      const icon = acc.icon || typeMeta.icon || (isLiability ? "/icons/account/credit_card.svg" : "/icons/account/bank_card.svg");
      const category = acc.category || typeMeta.category || (typeMeta.group === "investment" ? "valuation" : (isLiability && (acc.typeKey === "loan" || acc.type === "loan") ? "valuation" : "daily"));
      const typeName = acc.typeName || typeMeta.label || "其他账户";

      if (isLiability) {
        sumLiabilities += Math.abs(signedBalance);
      } else {
        sumAssets += signedBalance;
      }

      const scope = acc.scope === "ledger" ? "ledger" : "personal";
      const isSharedAccount = scope === "ledger";

      return {
        ...acc,
        scope,
        isSharedAccount,
        uid: `${scope}:${acc.id}`,
        _originalIndex: index,
        displayTypeKey: typeKey,
        displayTypeName: typeMeta.label || acc.typeName || "其他账户",
        isLiability,
        isCreditOverpayment,
        isNegativeBalance,
        signedBalance,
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
    const isNegativeAssets = sumAssets < 0;

    // 按具体账户类型分组，旧数据中的未知类型独立保留。
    const groupedByType = new Map();
    for (const account of formattedAccounts) {
      const key = account.displayTypeKey;
      if (!groupedByType.has(key)) {
        groupedByType.set(key, { key, name: account.displayTypeName, accounts: [] });
      }
      groupedByType.get(key).accounts.push(account);
    }
    const classificationSections = [
      ...ACCOUNT_TYPE_ORDER.filter(key => groupedByType.has(key)).map(key => groupedByType.get(key)),
      ...Array.from(groupedByType.values()).filter(section => !ACCOUNT_TYPE_ORDER.includes(section.key)),
    ];

    // 2. 四大经典分组定义 (向后兼容保留)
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

    // 计算资产构成比例（仅统计正余额资产仓位，参考 BeeCount 正资产构成口径，不因存在负余额资产而整卡空白）
    const hasNegativeAssets = formattedAccounts.some((a) => !a.isLiability && a.signedBalance < 0);
    const positiveAssetsTotal = formattedAccounts.reduce(
      (sum, a) => (!a.isLiability && a.signedBalance > 0 ? sum + a.signedBalance : sum),
      0
    );
    const compositionList = [];
    if (positiveAssetsTotal > 0) {
      groupDefinitions.filter((g) => !g.isLiability).forEach((g) => {
        const groupObj = accountGroups.find((ag) => ag.key === g.key);
        const groupAmt = groupObj
          ? groupObj.accounts.reduce((sum, a) => (a.signedBalance > 0 ? sum + a.signedBalance : sum), 0)
          : 0;
        if (groupAmt > 0) {
          const percent = Math.round((groupAmt / positiveAssetsTotal) * 1000) / 10;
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
    const compositionNote = hasNegativeAssets
      ? "账户负余额已从总资产扣减"
      : (compositionList.length === 0 && sumLiabilities > 0 ? "当前仅包含负债账户，未计入资产构成" : "");
    const compositionEmptyHint = compositionList.length === 0
      ? (hasNegativeAssets || sumLiabilities > 0 ? "暂无正余额资产" : "暂无资产构成数据")
      : "";

    // 优先复用有效缓存的走势点，无快照数据时不伪造
    const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    const canUseCachedTrend =
      _trendMemoryCache.points &&
      _trendMemoryCache.points.length > 0 &&
      _trendMemoryCache.openid === app.globalData.openid &&
      _trendMemoryCache.ledgerId === this.data.ledgerId &&
      _trendMemoryCache.assetRevision === this.data.assetRevision &&
      _trendMemoryCache.month === currentMonth;

    const trendPoints = canUseCachedTrend
      ? _trendMemoryCache.points
      : (this.data.trendPoints && this.data.trendPoints.length > 0 ? this.data.trendPoints : []);
    const selectedTrendIndex = canUseCachedTrend
      ? _trendMemoryCache.selectedTrendIndex
      : (trendPoints.length ? trendPoints.length - 1 : 0);

    const filteredClassifications = this.buildVisibleClassifications(classificationSections);

    this.setData({
      loading: false,
      allAccounts: formattedAccounts,
      classificationSections,
      filteredClassifications,
      accountGroups,
      hiddenAccounts: formattedAccounts.filter((account) => account.hidden).sort(compareAccountsByCreatedAt),
      compositionList,
      compositionNote,
      compositionEmptyHint,
      trendPoints,
      totalAssets: formatAmount(Math.abs(sumAssets), { showSymbol: false }),
      totalLiabilities: formatAmount(Math.abs(sumLiabilities), { showSymbol: false }),
      netWorth: formatAmount(Math.abs(net), { showSymbol: false }),
      isNegativeNet,
      isNegativeAssets,
      selectedTrendIndex,
    });
  },

  buildVisibleClassifications(sections) {
    const query = String(this.data.accountSearch || "").trim().toLowerCase();
    const normalized = (value) => String(value || "").toLowerCase();
    return (sections || []).map((section) => {
      const accounts = section.accounts.filter((account) => {
        if (account.hidden) return false;
        const matchesType = this.data.assetFilter === "all" || (this.data.assetFilter === "liabilities" ? account.isLiability : !account.isLiability);
        return matchesType && (!query || normalized(account.name).includes(query) || normalized(account.displayTypeName).includes(query));
      });
      accounts.sort((a, b) => {
        if (this.data.sortBy === "balance") {
          const aBalance = a.isLiability ? Math.abs(Number(a.balance) || 0) : (Number(a.balance) || 0);
          const bBalance = b.isLiability ? Math.abs(Number(b.balance) || 0) : (Number(b.balance) || 0);
          return this.data.sortDirection === "asc" ? aBalance - bBalance : bBalance - aBalance;
        }
        return compareAccountsByCreatedAt(a, b);
      });
      return {
        ...section,
        accounts,
        collapsed: !!this.data.collapsedClassifications[section.key],
      };
    }).filter((section) => section.accounts.length > 0);
  },

  refreshVisibleClassifications() {
    this.setData({
      filteredClassifications: this.buildVisibleClassifications(this.data.classificationSections),
    });
  },

  onAssetFilterChange(e) {
    const assetFilter = e.currentTarget.dataset.filter;
    if (assetFilter === this.data.assetFilter) return;
    this.setData({ assetFilter }, () => this.refreshVisibleClassifications());
  },

  onToggleAssetSort() {
    let sortBy = this.data.sortBy || "createdAt";
    let sortDirection = this.data.sortDirection || "desc";
    if (sortBy !== "balance") {
      sortBy = "balance";
      sortDirection = "desc";
    } else if (sortDirection === "desc") {
      sortDirection = "asc";
    } else {
      sortBy = "createdAt";
      sortDirection = "desc";
    }
    this.setData({ sortBy, sortDirection }, () => this.refreshVisibleClassifications());
  },

  onAccountSearch(e) {
    this.setData({ accountSearch: e.detail.value }, () => this.refreshVisibleClassifications());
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

  onToggleClassification(e) {
    const key = e.currentTarget.dataset.key;
    const collapsedClassifications = { ...this.data.collapsedClassifications, [key]: !this.data.collapsedClassifications[key] };
    this.setData({ collapsedClassifications }, () => this.refreshVisibleClassifications());
  },

  // 打开添加账户弹窗
  stopModalTap() {},
  stopModalScroll() {},
  setModalTabBarHidden(hidden) {
    const tabBar = typeof this.getTabBar === "function" && this.getTabBar();
    if (tabBar) tabBar.setData({ modalHidden: hidden });
  },

  // 新增/编辑使用独立二级页面，保留原有弹窗方法供历史调用方兼容。
  onOpenAddAccountPage() {
    wx.navigateTo({
      url: "/pkg-record/account/edit?mode=create",
      fail: () => wx.showToast({ title: "无法打开新增账户，请重试", icon: "none" }),
    });
  },

  onEditAccountPage(e) {
    const account = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.account;
    if (!account || !account.id) return;
    const scopeCtx = this.getAccountScopeContext(account);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法编辑共享账本账户", icon: "none" });
      return;
    }
    const scopeQuery = scopeCtx.scope === "ledger" && scopeCtx.ledgerId
      ? `&scope=ledger&ledgerId=${encodeURIComponent(scopeCtx.ledgerId)}`
      : "";
    wx.navigateTo({
      url: `/pkg-record/account/edit?id=${encodeURIComponent(account.id)}&name=${encodeURIComponent(account.name || "")}${scopeQuery}`,
      fail: () => wx.showToast({ title: "无法打开账户设置，请重试", icon: "none" }),
    });
  },

  onOpenAddAccountModal() {
    this.setModalTabBarHidden(true);
    if (wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: "新增账户" });
    this.setData({
      showModal: true,
      isEditing: false,
      editingAccount: null,
      modalCategory: "daily",
      selectedTypeIndex: 0,
      accountTypeChoices: accountTypeChoices("daily"),
      inputName: "",
      inputBalance: "",
      isNegative: false,
    });
  },

  // 点击账户卡片跳转流水明细页
  onAccountTap(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;
    const scopeCtx = this.getAccountScopeContext(acc);
    const scopeQuery = scopeCtx.scope === "ledger" && scopeCtx.ledgerId
      ? `&scope=ledger&ledgerId=${encodeURIComponent(scopeCtx.ledgerId)}`
      : "";
    wx.navigateTo({
      url: `/pkg-record/account/detail?id=${acc.id}&name=${encodeURIComponent(acc.name)}${scopeQuery}`,
    });
  },

  // 快捷转账操作 (对标 BeeCount，常规账户预填转出，信用卡预填还款转入)
  onAccountTransfer(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc || this._openingTransfer) return;
    const isCredit = acc.isLiability || acc.typeKey === "credit" || acc.type === "credit_card";
    const ledgerId = this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || "";
    if (app && app.globalData) {
      app.globalData.previousTabPath = "/pages/account/account";
    }
    const context = {
      type: "transfer",
      ledgerId,
      sourceAccountId: isCredit ? "" : acc.id,
      targetAccountId: isCredit ? acc.id : "",
      toAccountId: isCredit ? acc.id : "",
      fromAccountId: isCredit ? "" : acc.id,
      defaultAccountId: acc.id,
      defaultAccount: acc.name,
      defaultAccountIcon: acc.icon,
      returnUrl: "/pages/account/account",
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

  // 点击齿轮配置按钮打开编辑弹窗
  onEditAccountModal(e) {
    const acc = e.currentTarget.dataset.account;
    if (!acc) return;

    this.setModalTabBarHidden(true);
    if (wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: "编辑账户" });

    const typeIdx = ACCOUNT_TYPES.findIndex((t) => t.key === accountTypeKey(acc));
    const selectedIndex = typeIdx >= 0 ? typeIdx : 0;
    const typeObj = ACCOUNT_TYPES[selectedIndex];
    const category = typeObj.category || acc.category || "daily";

    const rawBal = Number(acc.balance);
    const cleanBal = Number.isFinite(rawBal) ? (Math.round(rawBal * 100) / 100 || 0) : NaN;
    const isNegative = Number.isFinite(cleanBal) && cleanBal < 0;
    const inputBalance = Number.isFinite(cleanBal) ? String(Math.abs(cleanBal)) : (acc.balance == null ? "" : String(acc.balance));

    const scopeCtx = this.getAccountScopeContext(acc);
    this.setData({
      showModal: true,
      isEditing: true,
      editingAccount: acc,
      editingAssetRevision: scopeCtx.revision,
      modalCategory: category,
      selectedTypeIndex: selectedIndex,
      accountTypeChoices: accountTypeChoices(category),
      inputName: acc.name,
      inputBalance,
      isNegative,
    });
  },

  onToggleSign() {
    this.setData({ isNegative: !this.data.isNegative });
  },

  onModalCategoryChange(e) {
    const category = e.currentTarget.dataset.category;
    if ((category !== "daily" && category !== "valuation") || category === this.data.modalCategory) return;
    this.setData({ modalCategory: category, accountTypeChoices: accountTypeChoices(category) });
  },

  onSelectAccountType(e) {
    const index = Number(e.currentTarget.dataset.index);
    const type = ACCOUNT_TYPES[index];
    if (!type || type.category !== this.data.modalCategory) return;
    this.setData({ selectedTypeIndex: index });
  },

  onNameInput(e) {
    this.setData({ inputName: e.detail.value });
  },

  onBalanceInput(e) {
    const value = e.detail.value;
    if (typeof value === "string" && value.startsWith("-")) {
      this.setData({ isNegative: true, inputBalance: value.replace(/^-/, "") });
    } else {
      this.setData({ inputBalance: value });
    }
  },

  onCloseModal() {
    this.setModalTabBarHidden(false);
    if (wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: "资产" });
    this.setData({
      showModal: false,
      editingAccount: null,
      editingAssetRevision: null,
      isNegative: false,
    });
  },

  // 保存账户并同步
  async onSaveAccount() {
    const { assetRevision, editingAssetRevision, isEditing, editingAccount, allAccounts, selectedTypeIndex, inputName, inputBalance, isNegative } = this.data;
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

    const rawBalance = Number(inputBalance);
    if (isNaN(rawBalance)) {
      wx.showToast({ title: "请输入有效金额", icon: "none" });
      return;
    }

    const balanceNum = isNegative ? -Math.abs(rawBalance) : (rawBalance < 0 ? rawBalance : Math.abs(rawBalance));

    const scopeCtx = this.getAccountScopeContext(isEditing ? editingAccount : null);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法修改共享账本账户", icon: "none" });
      return;
    }

    const loadingToken = showOverlay(this, "保存中…");

    try {
      const scopedList = this.accountsForScope(allAccounts, scopeCtx.scope, scopeCtx.ledgerId);
      let updatedScopedList = [...scopedList];

      if (isEditing && editingAccount) {
        updatedScopedList = updatedScopedList.map((a) => {
          if (a.id === editingAccount.id) {
            return {
              ...a,
              name: trimmedName,
              type: typeObj.key === accountTypeKey(a) ? (a.type || typeObj.key) : typeObj.key,
              typeKey: typeObj.key,
              typeName: typeObj.label,
              category: typeObj.category,
              group: typeObj.group,
              icon: typeObj.icon,
              color: typeObj.color,
              isLiability: typeObj.isLiability,
              balance: balanceNum,
              balanceAdjusted: Math.abs(balanceNum - Number(a.balance || 0)) > 0.000001 || typeObj.key !== accountTypeKey(a),
              hidden: false,
            };
          }
          return a;
        });
      } else {
        if (updatedScopedList.filter((account) => !account.hidden).length >= 16) {
          hideOverlay(this, loadingToken);
          wx.showToast({ title: "最多支持创建16个账户", icon: "none" });
          return;
        }

        updatedScopedList.push({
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

      const saved = await callCloud("asset/accounts/update", {
        ...scopeCtx.payload,
        accounts: updatedScopedList,
        expectedRevision: isEditing ? editingAssetRevision : scopeCtx.revision,
      });
      if (scopeCtx.scope === "ledger") {
        this.setData({ ledgerRevision: Number(saved.revision || 0) });
      } else {
        this.setData({
          personalRevision: Number(saved.revision || 0),
          assetRevision: Number(saved.revision || 0),
        });
      }

      const otherScoped = allAccounts.filter((item) => (item.scope === "ledger" ? "ledger" : "personal") !== scopeCtx.scope);
      wx.setStorageSync(this.getAccountStorageKey(app.globalData.openid), [...otherScoped, ...updatedScopedList]);
      await this.loadAccounts(false);

      hideOverlay(this, loadingToken);
      wx.showToast({ title: isEditing ? "修改成功" : "添加成功", icon: "success" });
      this.onCloseModal();
    } catch (err) {
      hideOverlay(this, loadingToken);
      console.error("[AccountPage] onSaveAccount error:", err);
      wx.showToast({ title: err.message || "保存失败", icon: "none" });
    }
  },

  onOpenDeleteAccount() {
    if (!this.data.editingAccount || this.data.accountStateBusy) return;
    this.setData({ accountStateTarget: this.data.editingAccount, showAccountDeleteConfirm: true });
  },

  onCancelDeleteAccount() {
    if (!this.data.accountStateBusy) this.setData({ showAccountDeleteConfirm: false });
  },

  onOpenRestoreAccount(e) {
    if (this.data.accountStateBusy) return;
    const account = e.currentTarget.dataset.account;
    if (!account) return;
    this.setModalTabBarHidden(true);
    this.setData({ accountStateTarget: account, showAccountRestoreConfirm: true });
  },

  onCancelRestoreAccount() {
    if (this.data.accountStateBusy) return;
    this.setData({ showAccountRestoreConfirm: false });
    this.setModalTabBarHidden(false);
  },

  onToggleDeletedAccounts() {
    this.setData({ deletedAccountsCollapsed: !this.data.deletedAccountsCollapsed });
  },

  onToggleHiddenAccounts() {
    this.setData({ hiddenAccountsCollapsed: !this.data.hiddenAccountsCollapsed });
  },

  async onUnhideAccount(e) {
    const account = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.account;
    if (!account || !account.id || this._unhidingAccount) return;
    const scopeCtx = this.getAccountScopeContext(account);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法管理共享账本账户", icon: "none" });
      return;
    }
    this._unhidingAccount = true;
    const openid = app.globalData.openid;
    const loadingToken = showOverlay(this, "取消隐藏中…");
    try {
      const scopedList = this.accountsForScope(this.data.allAccounts, scopeCtx.scope, scopeCtx.ledgerId);
      const updatedScopedList = scopedList.map((item) => (
        item.id === account.id ? { ...item, hidden: false } : item
      ));
      const saved = await callCloud("asset/accounts/update", {
        ...scopeCtx.payload,
        accounts: updatedScopedList,
        expectedRevision: scopeCtx.revision,
      }, { showError: false });
      if (openid !== app.globalData.openid) return;
      if (scopeCtx.scope === "ledger") {
        this.setData({ ledgerRevision: Number(saved.revision || 0) });
      } else {
        this.setData({
          personalRevision: Number(saved.revision || 0),
          assetRevision: Number(saved.revision || 0),
        });
      }
      try {
        const merged = (this.data.allAccounts || []).map((item) => (
          item.id === account.id && (item.scope === "ledger" ? "ledger" : "personal") === scopeCtx.scope
            ? { ...item, hidden: false }
            : item
        ));
        wx.setStorageSync(this.getAccountStorageKey(openid), merged);
      } catch (storageErr) {
        console.warn("[AccountPage] account cache update failed:", storageErr);
      }
      await this.loadAccounts(false);
      this.showBrandToast("已取消隐藏", "success");
    } catch (err) {
      if (openid !== app.globalData.openid) return;
      wx.showToast({ title: (err && err.message) || "取消隐藏失败", icon: "none" });
      if (err && err.code === "ASSET_ACCOUNT_CONFLICT") {
        this.loadAccounts(false);
      }
    } finally {
      hideOverlay(this, loadingToken);
      this._unhidingAccount = false;
    }
  },

  onOpenPurgeAccount(e) {
    if (this.data.accountStateBusy) return;
    const requested = e.currentTarget.dataset.account;
    const account = requested && this.data.deletedAccounts.find(item => item.id === requested.id);
    if (!account) return;
    this.setModalTabBarHidden(true);
    this.setData({ accountStateTarget: account, showAccountPurgeConfirm: true });
  },

  onCancelPurgeAccount() {
    if (this.data.accountStateBusy) return;
    this.setData({ showAccountPurgeConfirm: false, accountStateTarget: null });
    this.setModalTabBarHidden(false);
  },

  async onConfirmPurgeAccount() {
    const target = this.data.accountStateTarget;
    if (!target || this.data.accountStateBusy || !this.data.showAccountPurgeConfirm) return;
    const scopeCtx = this.getAccountScopeContext(target);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法删除共享账本账户", icon: "none" });
      return;
    }
    const openid = app.globalData.openid;
    this.setData({ accountStateBusy: true });
    try {
      const result = await callCloud("asset/accounts/purge", {
        ...scopeCtx.payload,
        accountId: target.id, expectedRevision: scopeCtx.revision,
      }, { showError: false, timeoutMs: 10000 });
      if (openid !== app.globalData.openid) return;
      if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0) {
        throw new Error("操作结果尚未确认，请稍后刷新查看");
      }
      this._accountLoadRequestId = (this._accountLoadRequestId || 0) + 1;
      this._trendRequestId = (this._trendRequestId || 0) + 1;
      _trendMemoryCache = { openid: "", ledgerId: "", assetRevision: 0, month: "", points: [], selectedTrendIndex: 0 };
      const revPatch = scopeCtx.scope === "ledger"
        ? { ledgerRevision: Number(result.revision) }
        : { personalRevision: Number(result.revision), assetRevision: Number(result.revision) };
      this.setData({
        ...revPatch,
        deletedAccounts: this.data.deletedAccounts.filter(item => !(item.id === target.id && (item.scope === "ledger" ? "ledger" : "personal") === scopeCtx.scope)),
        trendPoints: [], accountStateBusy: false, showAccountPurgeConfirm: false, accountStateTarget: null,
      });
      this.setModalTabBarHidden(false);
      const refreshed = await this.loadAccounts(false);
      if (refreshed) this.showBrandToast("账户已彻底删除", "success");
    } catch (error) {
      if (openid !== app.globalData.openid) return;
      this.setData({ accountStateBusy: false, showAccountPurgeConfirm: false, accountStateTarget: null });
      this.setModalTabBarHidden(false);
      if (error.code === "ASSET_ACCOUNT_HAS_RECORDS") {
        wx.showModal({ title: "无法彻底删除", content: "该账户存在关联账单（包括转账记录），请先处理关联账单后再操作。", showCancel: false });
      } else if (!error.code || error.code === "CLOUD_TIMEOUT") {
        wx.showModal({ title: "操作结果待确认", content: "网络连接异常，删除可能仍在处理中。请稍后刷新账户列表核对结果。", showCancel: false });
      } else {
        wx.showToast({ title: error.message || "操作失败，请重试", icon: "none" });
        if (error.code === "ASSET_ACCOUNT_CONFLICT" || error.code === "ASSET_ACCOUNT_NOT_FOUND" || error.code === "ASSET_ACCOUNT_NOT_DELETED") this.loadAccounts(false);
      }
    }
  },

  async onConfirmAccountStateChange(deleted) {
    const target = this.data.accountStateTarget;
    if (!target || this.data.accountStateBusy) return;
    const scopeCtx = this.getAccountScopeContext(target);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法管理共享账本账户", icon: "none" });
      return;
    }
    this.setData({ accountStateBusy: true });
    const openid = app.globalData.openid;
    const route = deleted ? "asset/accounts/delete" : "asset/accounts/restore";
    try {
      let result;
      try {
        result = await callCloud(route, {
          ...scopeCtx.payload,
          accountId: target.id,
          expectedRevision: deleted && this.data.editingAccount ? this.data.editingAssetRevision : scopeCtx.revision,
        }, { showError: false, timeoutMs: 10000 });
      } catch (error) {
        if (error.code && error.code !== "CLOUD_TIMEOUT") throw error;
        let state;
        try {
          state = await callCloud("asset/accounts/get", { ...scopeCtx.payload, includeDeleted: true }, { showError: false, timeoutMs: 10000 });
        } catch (_) {
          const uncertain = new Error("操作结果尚未确认，请刷新后查看");
          uncertain.code = "ASSET_ACCOUNT_RESULT_UNKNOWN";
          throw uncertain;
        }
        const isDeleted = (state.deletedAccounts || []).some(account => account.id === target.id);
        const isActive = (state.accounts || []).some(account => account.id === target.id);
        if ((deleted && !isDeleted) || (!deleted && !isActive)) {
          const uncertain = new Error("操作结果尚未确认，请刷新后查看");
          uncertain.code = "ASSET_ACCOUNT_RESULT_UNKNOWN";
          throw uncertain;
        }
        result = { revision: state.revision };
      }
      if (openid !== app.globalData.openid) return;
      this._accountLoadRequestId = (this._accountLoadRequestId || 0) + 1;
      this._trendRequestId = (this._trendRequestId || 0) + 1;
      _trendMemoryCache = { openid: "", ledgerId: "", assetRevision: 0, month: "", points: [], selectedTrendIndex: 0 };
      const revPatch = scopeCtx.scope === "ledger"
        ? { ledgerRevision: Number(result.revision || 0) }
        : { personalRevision: Number(result.revision || 0), assetRevision: Number(result.revision || 0) };
      this.setData({
        ...revPatch,
        trendPoints: [],
        showAccountDeleteConfirm: false,
        showAccountRestoreConfirm: false,
        accountStateTarget: null,
        accountStateBusy: false,
      });
      if (deleted) {
        if (!this._locallyDeletedAccountIds) this._locallyDeletedAccountIds = new Set();
        this._locallyDeletedAccountIds.add(target.id);
        const remaining = this.data.allAccounts.filter(account => account.id !== target.id);
        try {
          wx.setStorageSync(`bee_account_list_${openid || "anonymous"}`, remaining);
        } catch (error) {
          console.warn("[AccountPage] account cache update failed:", error);
        }
        this.calculateAndSetAccounts(remaining);
        this.onCloseModal();
      } else {
        if (this._locallyDeletedAccountIds) this._locallyDeletedAccountIds.delete(target.id);
        this.setModalTabBarHidden(false);
      }
      const refreshed = await this.loadAccounts(false);
      if (refreshed) this.showBrandToast(deleted ? "账户已删除" : "账户已恢复", "success");
    } catch (error) {
      if (openid !== app.globalData.openid) return;
      this.setData({ accountStateBusy: false });
      wx.showToast({ title: error.message || "操作失败，请重试", icon: "none" });
      if (error.code === "ASSET_ACCOUNT_CONFLICT" || error.code === "ASSET_ACCOUNT_RESULT_UNKNOWN") {
        this.setData({ showAccountDeleteConfirm: false, showAccountRestoreConfirm: false });
        if (deleted) this.onCloseModal();
        else this.setModalTabBarHidden(false);
        this.loadAccounts(false);
      }
    }
  },

  onConfirmDeleteAccount() {
    return this.onConfirmAccountStateChange(true);
  },

  onConfirmRestoreAccount() {
    return this.onConfirmAccountStateChange(false);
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
    const scopeCtx = this.getAccountScopeContext(editingAccount);
    if (!scopeCtx.canWrite) {
      wx.showToast({ title: "只读成员无法管理共享账本账户", icon: "none" });
      return;
    }

    this.setData({ hideBusy: true });
    try {
      const scopedList = this.accountsForScope(allAccounts, scopeCtx.scope, scopeCtx.ledgerId);
      const updatedScopedList = scopedList.map((a) => (a.id === editingAccount.id ? { ...a, hidden: true } : a));

      const saved = await callCloud("asset/accounts/update", {
        ...scopeCtx.payload,
        accounts: updatedScopedList,
        expectedRevision: this.data.editingAssetRevision,
      });
      if (scopeCtx.scope === "ledger") {
        this.setData({ ledgerRevision: Number(saved.revision || 0) });
      } else {
        this.setData({
          personalRevision: Number(saved.revision || 0),
          assetRevision: Number(saved.revision || 0),
        });
      }

      const merged = allAccounts.map((a) => (
        a.id === editingAccount.id && (a.scope === "ledger" ? "ledger" : "personal") === scopeCtx.scope
          ? { ...a, hidden: true }
          : a
      ));
      wx.setStorageSync(this.getAccountStorageKey(app.globalData.openid), merged);
      await this.loadAccounts(false);

      this.showBrandToast("已隐藏", "success");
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
