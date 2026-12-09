/**
 * 蜜记 - 预算管理页面 (budget.js)
 * 支持月度总预算、年度总预算、分类预算（云端持久化 + 真实支出聚合）、
 * 全局金额隐私隐藏与首页展示联动。
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { DEFAULT_EXPENSE_CATEGORIES, getCategoryMeta } = require("../../utils/icons");
const { readMigratedStorage } = require("../../utils/storage-migration");
const { dataCache, getPeriodStaleTimeMs } = require("../../utils/data-cache");
const {
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  runTabSwipeTransition,
  clearTabSwipeTimers,
} = require("../../utils/tab-swipe-helper");

function getCurrentBeijingYM() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return {
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  };
}

function getStatusByPercent(rawPct) {
  if (rawPct >= 100) return "danger";
  if (rawPct >= 80) return "warning";
  return "normal";
}

function formatCurrency(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return "0.00";
  const fixed = Math.abs(num).toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${num < 0 ? "-" : ""}${grouped}.${decPart}`;
}

function readHideAmountsFlag() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageInfoSync === "function") {
      return Boolean(readMigratedStorage("hideAmounts"));
    }
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const current = wx.getStorageSync("yueji_hide_amounts");
      if (current !== "" && current !== undefined && current !== null) {
        return Boolean(current);
      }
      return Boolean(wx.getStorageSync("beecount_hide_amounts"));
    }
  } catch (_) {
    // 忽略本地存储读取异常，回退为不隐藏
  }
  return false;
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

Page({
  data: {
    loading: true,
    periodSwitching: false,
    loadError: false,
    hideAmounts: false,
    ledgerId: "",
    ledgerName: "",
    isOwner: true,
    isShared: false,

    // 周期与日期导航
    period: "month", // 'month' | 'year'
    selectedYear: 2026,
    selectedMonth: 1,
    isCurrentPeriod: true,
    periodLabel: "",
    timeProgressPercent: 0,

    // 月度 / 年度总预算状态
    budgetEnabled: false,
    monthlyBudget: 0,
    monthExpense: 0,
    annualBudgetEnabled: false,
    annualBudget: 0,
    yearExpense: 0,
    monthlyTrendBars: [],

    // 当前激活周期的展示汇总
    activeTotalEnabled: false,
    activeTotalBudget: 0,
    activeTotalBudgetText: "0.00",
    activeUsedAmount: 0,
    activeUsedAmountText: "0.00",
    activeRemainingAmount: 0,
    activeRemainingAbs: "0.00",
    activeRemainingText: "0.00",
    progressPercent: 0,
    rawProgressPercent: 0,
    progressStatus: "normal",
    statusLabel: "节奏健康",
    daysRemaining: 0,
    dailyAvailable: "0.00",
    dailyAvailableText: "0.00",
    monthsRemaining: 0,
    monthlyAvailable: "0.00",
    monthlyAvailableText: "0.00",

    // 分类预算列表与可选分类
    categoryBudgets: [],
    categoryBudgetSum: 0,
    categoryBudgetSumText: "0.00",
    categoryAllocationPercent: 0,
    categoryOverTotal: false,
    availableCategories: [],
    rawCategoryBudgets: [],

    // 首页展示开关
    showOnHome: true,

    // 编辑抽屉状态
    showEditModal: false,
    modalType: "total", // 'total' | 'category'
    modalTitle: "设置月度总预算",
    inputAmount: "",
    selectedCategoryIndex: 0,
    editingCategoryBudget: null,
    quickAmountChips: [],
    keyboardHeight: 0,
    saving: false,

    // 分类选择与删除确认弹层
    showCategorySheet: false,
    categorySheetItems: [],
    showDeleteConfirm: false,
    deleteConfirmContent: "",
    deleteBusy: false,

    // 安全区域
    navHeight: 64,
    safeBottom: 0,
    tabSwipeThreshold: computeTabSwipeThreshold(),
    tabSwipeSignal: "",
  },

  onLoad(options = {}) {
    this._loadSeq = 0;
    this._skipNextOnShow = true;
    const ym = getCurrentBeijingYM();
    const ledger = app && app.globalData && app.globalData.currentLedger;
    const requestedYear = options.mode === "year" && /^\d{4}$/.test(options.anchor);
    const requestedMonth = options.mode === "month" && /^\d{4}-(0[1-9]|1[0-2])$/.test(options.anchor);
    if (ledger && options.ledgerId === ledger._id && (requestedYear || requestedMonth)) {
      this._linkedLedgerId = ledger._id;
    }
    const selectedYear = this._linkedLedgerId ? Number(options.anchor.slice(0, 4)) : ym.year;
    const selectedMonth = this._linkedLedgerId && requestedMonth ? Number(options.anchor.slice(5)) : ym.month;
    const period = this._linkedLedgerId && requestedYear ? "year" : "month";
    this.setData({
      hideAmounts: readHideAmountsFlag(),
      period,
      selectedYear,
      selectedMonth,
      periodLabel: period === "year" ? `${selectedYear}年` : `${selectedYear}年${selectedMonth}月`,
    });
    this.initSafeArea();
    this.initLedgerAndLoad();
  },

  onShow() {
    const nextHideAmounts = readHideAmountsFlag();
    if (this.data.hideAmounts !== nextHideAmounts) {
      this.setData({ hideAmounts: nextHideAmounts });
    }
    const latestLedger = app && app.globalData && app.globalData.currentLedger;
    if (latestLedger && latestLedger._id && latestLedger._id !== this.data.ledgerId) {
      this._skipNextOnShow = false;
      this.applyCurrentLedger(latestLedger, true);
      return;
    }
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (this.data.ledgerId) {
      this.loadBudgetData(false, { allowCache: true });
    }
  },

  onHide() {
    clearTabSwipeTimers(this);
    if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
    if (this.data.periodSwitching) this.setData({ periodSwitching: false });
  },

  onUnload() {
    this._unloaded = true;
    clearTabSwipeTimers(this);
    if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
    if (typeof this._unsubLoginReady === "function") {
      this._unsubLoginReady();
      this._unsubLoginReady = null;
    }
  },

  onPullDownRefresh() {
    this.loadBudgetData(false).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  initSafeArea() {
    const sys = (app && app.globalData && app.globalData.safeAreaInsets) || {};
    this.setData({
      navHeight: (app && app.globalData && app.globalData.navHeight) || 64,
      safeBottom: sys.bottom || 0,
    });
  },

  applyCurrentLedger(currentLedger, showLoading) {
    const ledgerId = currentLedger._id || "";
    if (this._linkedLedgerId && this._linkedLedgerId !== ledgerId) {
      this.setData({ loading: false, hideAmounts: true, isOwner: false });
      wx.navigateBack();
      return;
    }
    const isOwner =
      currentLedger.role === "owner" || currentLedger.myRole === "owner" ||
      ((currentLedger.role || currentLedger.myRole) !== "readonly" &&
        (!currentLedger.type || currentLedger.type !== "shared"));
    const isShared = currentLedger.type === "shared";
    const showOnHome = wx.getStorageSync(`bee_show_budget_home_${ledgerId}`) !== false;

    this.setData({
      ledgerId,
      ledgerName: currentLedger.name || "我的账本",
      isOwner,
      isShared,
      showOnHome,
    });

    this.loadBudgetData(showLoading, { allowCache: true });
  },

  initLedgerAndLoad() {
    const unsub = app.whenLoginReady((loginData) => {
      const currentLedger =
        (loginData && loginData.currentLedger) ||
        (app && app.globalData && app.globalData.currentLedger);
      if (!currentLedger) {
        this.setData({ loading: false });
        return;
      }
      this.applyCurrentLedger(currentLedger, true);
    });
    if (typeof unsub === "function") {
      this._unsubLoginReady = unsub;
    }
  },

  onSwitchPeriod(e) {
    const nextPeriod = e.currentTarget.dataset.period;
    if (!nextPeriod || nextPeriod === this.data.period) return;
    this.setData({ period: nextPeriod }, () => {
      this.recomputePresentation();
    });
  },

  onTabSwipeThresholdReach() {
    triggerTabSwipeThresholdHaptic();
  },

  onTabSwipeSwitch(payload = {}) {
    if (
      this.data.loading ||
      this.data.showEditModal ||
      this.data.showCategorySheet ||
      this.data.showDeleteConfirm ||
      (this.data.globalLoading && this.data.globalLoading.show)
    ) {
      return;
    }
    const PERIODS = ["month", "year"];
    const nextPeriod = PERIODS[Number(payload.toIndex)];
    if (!nextPeriod || nextPeriod === this.data.period) return;
    const animated = Boolean(
      payload.animated && this.data.appearance && this.data.appearance.animationEnabled
    );
    runTabSwipeTransition(this, {
      direction: payload.direction,
      animated,
      applySwitch: () => {
        this.onSwitchPeriod({ currentTarget: { dataset: { period: nextPeriod } } });
      },
    });
  },

  onPrevPeriod() {
    const { period, selectedYear, selectedMonth } = this.data;
    if (period === "year") {
      this.setData({ selectedYear: selectedYear - 1 }, () => this.loadBudgetData(true, { allowCache: true }));
      return;
    }
    let y = selectedYear;
    let m = selectedMonth - 1;
    if (m < 1) {
      y -= 1;
      m = 12;
    }
    this.setData({ selectedYear: y, selectedMonth: m }, () => this.loadBudgetData(true, { allowCache: true }));
  },

  onNextPeriod() {
    const { period, selectedYear, selectedMonth } = this.data;
    if (period === "year") {
      this.setData({ selectedYear: selectedYear + 1 }, () => this.loadBudgetData(true, { allowCache: true }));
      return;
    }
    let y = selectedYear;
    let m = selectedMonth + 1;
    if (m > 12) {
      y += 1;
      m = 1;
    }
    this.setData({ selectedYear: y, selectedMonth: m }, () => this.loadBudgetData(true, { allowCache: true }));
  },

  applyBudgetOverview(overview, ledgerId) {
    let categories = Array.isArray(overview.categories) ? overview.categories : [];
    if (categories.length === 0) {
      categories = DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
        _id: "def_" + i,
        name: c.name,
        icon: c.icon,
        iconPath: c.iconPath,
        emoji: c.emoji,
        color: c.color,
        recentAvgExpense: 0,
      }));
    } else {
      categories = categories.map((c) => {
        const meta = getCategoryMeta(c.icon || c.name);
        return {
          ...c,
          iconPath: c.iconPath || (c.icon && `/icons/category/${c.icon}.svg`) || meta.iconPath || "",
          emoji: c.emoji || meta.emoji || "",
          color: c.color || meta.color || "#F8C91C",
        };
      });
    }

    const showOnHome = overview.showBudgetOnHome !== false;
    wx.setStorageSync(`bee_show_budget_home_${ledgerId}`, showOnHome);

    this.setData(
      {
        loading: false,
        isOwner: overview.isOwner !== undefined ? Boolean(overview.isOwner) : this.data.isOwner,
        isShared: overview.isShared !== undefined ? Boolean(overview.isShared) : this.data.isShared,
        ledgerName: overview.ledgerName || this.data.ledgerName,
        budgetEnabled: Boolean(overview.budgetEnabled),
        monthlyBudget: Number(overview.monthlyBudget || 0),
        monthExpense: Number(overview.monthExpense || 0),
        annualBudgetEnabled: Boolean(overview.annualBudgetEnabled),
        annualBudget: Number(overview.annualBudget || 0),
        yearExpense: Number(overview.yearExpense || 0),
        monthlyTrendBars: Array.isArray(overview.monthlyTrend) ? overview.monthlyTrend : [],
        rawCategoryBudgets: Array.isArray(overview.categoryBudgets) ? overview.categoryBudgets : [],
        availableCategories: categories,
        showOnHome,
      },
      () => {
        this.recomputePresentation();
      }
    );
  },

  async loadBudgetData(showLoading = false, options = {}) {
    const allowCache = Boolean(options && options.allowCache);
    const { ledgerId, selectedYear, selectedMonth } = this.data;
    if (!ledgerId) return;

    const openid = (app && app.globalData && app.globalData.openid) || "";
    const monthStr = `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`;
    const cacheKey = `${ledgerId}:${monthStr}`;
    const domainRevision = typeof app.getDomainRevision === "function"
      ? app.getDomainRevision("ledger", ledgerId)
      : (typeof app.getDashboardCacheRevision === "function" ? app.getDashboardCacheRevision(ledgerId) : 0);

    if (allowCache && openid) {
      const cached = dataCache.get("budgetPeriod", cacheKey, {
        openid,
        domainRevision,
        staleTimeMs: getPeriodStaleTimeMs({ mode: "month", month: monthStr }),
      });
      if (cached.hit && cached.data) {
        if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
        if (this.data.periodSwitching || this.data.loadError) {
          this.setData({ periodSwitching: false, loadError: false });
        }
        this.applyBudgetOverview(cached.data, ledgerId);
        if (cached.fresh) {
          return;
        }
        showLoading = false;
      }
    }

    const seq = (this._loadSeq || 0) + 1;
    this._loadSeq = seq;
    const hasExisting = Boolean(this.data.ledgerName || this.data.availableCategories.length);
    if (showLoading) {
      if (hasExisting) {
        if (this._periodSwitchTimer) clearTimeout(this._periodSwitchTimer);
        this.setData({ loadError: false });
        this._periodSwitchTimer = setTimeout(() => {
          if (seq === this._loadSeq) this.setData({ periodSwitching: true });
        }, 150);
      } else {
        this.setData({ loading: true, loadError: false });
      }
    }

    try {
      const overview = await dataCache.dedupe(`budget:${openid}:${cacheKey}:${domainRevision}`, () =>
        callCloud(
          "ledger/budget/overview/get",
          { ledgerId, year: selectedYear, month: selectedMonth },
          { showError: false }
        )
      );

      // 丢弃过期账本/过期周期的在途响应
      if (seq !== this._loadSeq || this.data.ledgerId !== ledgerId) return;

      if (openid && overview) {
        dataCache.set("budgetPeriod", cacheKey, overview, {
          openid,
          ledgerId,
          domainRevision,
        });
      }
      if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
      this.setData({ loadError: false, periodSwitching: false });
      this.applyBudgetOverview(overview, ledgerId);
    } catch (err) {
      if (seq !== this._loadSeq) return;
      console.error("[BudgetPage] loadBudgetData error:", err);
      if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
      const noData = !this.data.ledgerName && !this.data.availableCategories.length;
      this.setData({ loading: false, periodSwitching: false, loadError: noData });
      if (!noData && typeof wx !== "undefined" && wx && typeof wx.showToast === "function") {
        wx.showToast({ title: (err && err.message) || "加载预算失败", icon: "none" });
      }
    }
  },

  recomputePresentation() {
    const {
      period,
      selectedYear,
      selectedMonth,
      budgetEnabled,
      monthlyBudget,
      monthExpense,
      annualBudgetEnabled,
      annualBudget,
      yearExpense,
      monthlyTrendBars,
      rawCategoryBudgets,
      availableCategories,
    } = this.data;

    const isMonth = period === "month";
    const ym = getCurrentBeijingYM();
    const isCurrentPeriod = isMonth
      ? selectedYear === ym.year && selectedMonth === ym.month
      : selectedYear === ym.year;

    const periodLabel = isMonth ? `${selectedYear}年${selectedMonth}月` : `${selectedYear}年`;

    const activeTotalEnabled = isMonth
      ? Boolean(budgetEnabled && monthlyBudget > 0)
      : Boolean(annualBudgetEnabled && annualBudget > 0);
    const activeTotalBudget = isMonth ? Number(monthlyBudget || 0) : Number(annualBudget || 0);
    const activeUsedAmount = isMonth ? Number(monthExpense || 0) : Number(yearExpense || 0);
    const activeRemainingAmount = Number((activeTotalBudget - activeUsedAmount).toFixed(2));
    const rawProgressPercent =
      activeTotalBudget > 0 ? Math.round((activeUsedAmount / activeTotalBudget) * 100) : 0;
    const progressPercent = Math.min(100, Math.max(0, rawProgressPercent));
    const progressStatus = getStatusByPercent(rawProgressPercent);

    // 时间进度计算
    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    let timeProgressPercent = 0;
    let daysRemaining = 0;
    let monthsRemaining = 0;
    if (isMonth) {
      if (isCurrentPeriod) {
        timeProgressPercent = Math.min(100, Math.max(0, Math.round((ym.day / daysInMonth) * 100)));
        daysRemaining = Math.max(1, daysInMonth - ym.day + 1);
      } else {
        daysRemaining = daysInMonth;
      }
    } else {
      if (isCurrentPeriod) {
        timeProgressPercent = Math.min(100, Math.max(0, Math.round((ym.month / 12) * 100)));
        monthsRemaining = Math.max(1, 12 - ym.month + 1);
      } else {
        monthsRemaining = 12;
      }
    }

    let statusLabel = "节奏健康";
    if (progressStatus === "danger") {
      statusLabel = "已超支";
    } else if (progressStatus === "warning") {
      statusLabel = "接近上限";
    } else if (isCurrentPeriod && timeProgressPercent > 0 && rawProgressPercent > timeProgressPercent + 15) {
      statusLabel = "支出偏快";
    }

    const dailyAvailableNum =
      activeRemainingAmount > 0 && daysRemaining > 0
        ? activeRemainingAmount / daysRemaining
        : 0;
    const monthlyAvailableNum =
      activeRemainingAmount > 0 && monthsRemaining > 0
        ? activeRemainingAmount / monthsRemaining
        : 0;
    const dailyAvailable = dailyAvailableNum.toFixed(2);
    const monthlyAvailable = monthlyAvailableNum.toFixed(2);

    // 年度 12 个月执行趋势
    const monthlyRefBudget =
      monthlyBudget > 0 ? monthlyBudget : annualBudget > 0 ? annualBudget / 12 : 0;
    const maxTrendExpense = (monthlyTrendBars || []).reduce(
      (acc, item) => Math.max(acc, Number(item.expense || 0)),
      0
    );
    const computedTrendBars = (monthlyTrendBars || []).map((item) => {
      const exp = Number(item.expense || 0);
      let pct = 0;
      if (monthlyRefBudget > 0) {
        pct = Math.round((exp / monthlyRefBudget) * 100);
      } else if (maxTrendExpense > 0 && exp > 0) {
        pct = Math.round((exp / maxTrendExpense) * 100);
      }
      return {
        month: item.month,
        expense: exp,
        heightPct: Math.min(100, Math.max(exp > 0 ? 10 : 0, pct)),
        over: monthlyRefBudget > 0 && exp > monthlyRefBudget,
        isCurrentMonth: isCurrentPeriod && Number(item.month) === ym.month,
      };
    });

    // 分类预算列表（随月/年视图切换对应限额与真实支出）
    let categoryBudgetSum = 0;
    const budgetedIds = new Set();
    const budgetedNames = new Set();

    const categoryBudgets = (rawCategoryBudgets || []).map((item) => {
      const cat = availableCategories.find(
        (c) => c._id === item.categoryId || c.name === item.categoryName
      );
      const meta = cat ? {} : getCategoryMeta(item.icon || item.categoryName);
      const budget = isMonth
        ? Number(item.monthlyBudget || 0)
        : Number(item.annualBudget || Number(item.monthlyBudget || 0) * 12);
      const used = isMonth ? Number(item.monthUsed || 0) : Number(item.yearUsed || 0);
      const remaining = Number((budget - used).toFixed(2));
      const rawPct = budget > 0 ? Math.round((used / budget) * 100) : 0;
      const pct = Math.min(100, Math.max(0, rawPct));
      categoryBudgetSum += budget;

      if (item.categoryId) budgetedIds.add(item.categoryId);
      if (item.categoryName) budgetedNames.add(item.categoryName);

      return {
        ...item,
        iconPath:
          (cat && (cat.iconPath || (cat.icon && `/icons/category/${cat.icon}.svg`))) ||
          item.iconPath ||
          meta.iconPath ||
          "/icons/category/other.svg",
        emoji: (cat && cat.emoji) || item.emoji || meta.emoji || "",
        color: (cat && cat.color) || item.color || meta.color || "#F8C91C",
        budget,
        budgetText: formatCurrency(budget),
        used,
        usedText: formatCurrency(used),
        remaining,
        remainingAbs: Math.abs(remaining).toFixed(2),
        remainingText: formatCurrency(Math.abs(remaining)),
        percent: pct,
        rawPercent: rawPct,
        status: getStatusByPercent(rawPct),
      };
    });

    const normalizedCatSum = Number(categoryBudgetSum.toFixed(2));
    const categoryAllocationPercent =
      activeTotalEnabled && activeTotalBudget > 0
        ? Math.round((normalizedCatSum / activeTotalBudget) * 100)
        : 0;
    const categoryOverTotal = Boolean(
      activeTotalEnabled && activeTotalBudget > 0 && normalizedCatSum > activeTotalBudget
    );

    const enrichedCategories = (availableCategories || []).map((c) => ({
      ...c,
      alreadyBudgeted: budgetedIds.has(c._id) || budgetedNames.has(c.name),
    }));

    this.setData({
      isCurrentPeriod,
      periodLabel,
      timeProgressPercent,
      activeTotalEnabled,
      activeTotalBudget,
      activeTotalBudgetText: formatCurrency(activeTotalBudget),
      activeUsedAmount,
      activeUsedAmountText: formatCurrency(activeUsedAmount),
      activeRemainingAmount,
      activeRemainingAbs: Math.abs(activeRemainingAmount).toFixed(2),
      activeRemainingText: formatCurrency(Math.abs(activeRemainingAmount)),
      progressPercent,
      rawProgressPercent,
      progressStatus,
      statusLabel,
      daysRemaining,
      dailyAvailable,
      dailyAvailableText: formatCurrency(dailyAvailableNum),
      monthsRemaining,
      monthlyAvailable,
      monthlyAvailableText: formatCurrency(monthlyAvailableNum),
      monthlyTrendBars: computedTrendBars,
      categoryBudgets,
      categoryBudgetSum: normalizedCatSum,
      categoryBudgetSumText: formatCurrency(normalizedCatSum),
      categoryAllocationPercent,
      categoryOverTotal,
      availableCategories: enrichedCategories,
    });
  },

  // 切换在首页显示（同步本地与云端，立即失效首页缓存）
  async onToggleShowHome(e) {
    const value = Boolean(e.detail.value);
    const { ledgerId, isOwner } = this.data;
    this.setData({ showOnHome: value });
    wx.setStorageSync(`bee_show_budget_home_${ledgerId}`, value);

    if (isOwner && ledgerId) {
      try {
        await callCloud(
          "ledger/budget/settings/update",
          { ledgerId, showBudgetOnHome: value },
          { showError: false }
        );
        if (typeof app.invalidateDashboardCache === "function") {
          app.invalidateDashboardCache(ledgerId);
        }
      } catch (err) {
        console.warn("[BudgetPage] sync showBudgetOnHome failed:", err);
      }
    }
  },

  // 打开总预算编辑弹窗（月度或年度）
  onOpenTotalBudgetModal() {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可设置预算", icon: "none" });
      return;
    }
    const {
      period,
      budgetEnabled,
      monthlyBudget,
      annualBudgetEnabled,
      annualBudget,
      categoryBudgetSum,
      hideAmounts,
    } = this.data;
    const isMonth = period === "month";
    const currentAmt = isMonth ? monthlyBudget : annualBudget;
    const isEnabled = isMonth ? budgetEnabled : annualBudgetEnabled;

    const quickAmountChips = (
      isMonth
        ? [
            { label: "¥3,000", value: 3000 },
            { label: "¥5,000", value: 5000 },
            { label: "¥8,000", value: 8000 },
            ...(categoryBudgetSum > 0
              ? [
                  {
                    label: hideAmounts
                      ? "按分类汇总"
                      : `按分类汇总 ¥${formatCurrency(categoryBudgetSum)}`,
                    value: categoryBudgetSum,
                  },
                ]
              : []),
          ]
        : [
            { label: "¥60,000", value: 60000 },
            { label: "¥100,000", value: 100000 },
            ...(monthlyBudget > 0
              ? [
                  {
                    label: hideAmounts
                      ? "月预算×12"
                      : `月预算×12 ¥${formatCurrency(monthlyBudget * 12)}`,
                    value: monthlyBudget * 12,
                  },
                ]
              : []),
            ...(categoryBudgetSum > 0
              ? [
                  {
                    label: hideAmounts
                      ? "按分类汇总"
                      : `按分类汇总 ¥${formatCurrency(categoryBudgetSum)}`,
                    value: categoryBudgetSum,
                  },
                ]
              : []),
          ]
    ).map((chip) => ({ ...chip, valueStr: String(chip.value) }));

    this.setData({
      showEditModal: true,
      modalType: "total",
      modalTitle: isMonth
        ? isEnabled
          ? "编辑月度总预算"
          : "设置月度总预算"
        : isEnabled
          ? "编辑年度总预算"
          : "设置年度总预算",
      inputAmount: !hideAmounts && currentAmt > 0 ? String(currentAmt) : "",
      editingCategoryBudget: null,
      quickAmountChips,
      keyboardHeight: 0,
    });
  },

  // 打开添加分类预算弹窗
  onOpenAddCategoryBudgetModal() {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可设置分类预算", icon: "none" });
      return;
    }
    const cats = this.data.availableCategories || [];
    const firstAvailIdx = cats.findIndex((c) => !c.alreadyBudgeted);
    if (cats.length > 0 && firstAvailIdx === -1) {
      wx.showToast({ title: "所有支出分类均已设置预算，可直接点击编辑", icon: "none" });
      return;
    }
    const idx = firstAvailIdx >= 0 ? firstAvailIdx : 0;
    const picked = cats[idx] || {};

    this.setData({
      showEditModal: true,
      modalType: "category",
      modalTitle: "添加分类预算",
      inputAmount: "",
      selectedCategoryIndex: idx,
      editingCategoryBudget: null,
      quickAmountChips: this.buildCategoryQuickChips(picked),
      keyboardHeight: 0,
    });
  },

  // 编辑已有分类预算
  onEditCategoryBudget(e) {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可编辑分类预算", icon: "none" });
      return;
    }
    const index = e.currentTarget.dataset.index;
    const target = this.data.categoryBudgets[index];
    if (!target) return;

    const catIndex = this.data.availableCategories.findIndex(
      (c) => c._id === target.categoryId || c.name === target.categoryName
    );
    const cat = catIndex >= 0 ? this.data.availableCategories[catIndex] : target;

    this.setData({
      showEditModal: true,
      modalType: "category",
      modalTitle: `编辑「${target.categoryName}」预算`,
      inputAmount: !this.data.hideAmounts && target.budget > 0 ? String(target.budget) : "",
      selectedCategoryIndex: catIndex >= 0 ? catIndex : 0,
      editingCategoryBudget: target,
      quickAmountChips: this.buildCategoryQuickChips(cat),
      keyboardHeight: 0,
    });
  },

  buildCategoryQuickChips(cat) {
    const isMonth = this.data.period === "month";
    const hideAmounts = Boolean(this.data.hideAmounts);
    const avg = Number((cat && cat.recentAvgExpense) || 0);
    const chips = isMonth
      ? [
          { label: "¥500", value: 500 },
          { label: "¥1,000", value: 1000 },
          { label: "¥2,000", value: 2000 },
        ]
      : [
          { label: "¥6,000", value: 6000 },
          { label: "¥12,000", value: 12000 },
          { label: "¥24,000", value: 24000 },
        ];
    if (avg > 0) {
      const suggest = isMonth ? Math.ceil(avg / 10) * 10 : Math.ceil((avg * 12) / 100) * 100;
      chips.unshift({
        label: hideAmounts ? "近3月均值参考" : `近3月均值参考 ¥${formatCurrency(suggest)}`,
        value: suggest,
      });
    }
    return chips.map((chip) => ({ ...chip, valueStr: String(chip.value) }));
  },

  onPickCategoryGrid(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const cat = (this.data.availableCategories || [])[idx];
    if (!cat) return;
    if (cat.alreadyBudgeted) {
      wx.showToast({ title: "该分类已有预算，请点击列表编辑", icon: "none" });
      return;
    }
    this.setData({
      selectedCategoryIndex: idx,
      quickAmountChips: this.buildCategoryQuickChips(cat),
    });
  },

  onTapQuickChip(e) {
    if (this.data.hideAmounts) {
      wx.showToast({ title: '已开启金额隐藏，请先关闭后使用快捷参考', icon: 'none' });
      return;
    }
    const val = e.currentTarget.dataset.value;
    if (val !== undefined && val !== null) {
      this.setData({ inputAmount: String(val) });
    }
  },

  onAmountInput(e) {
    this.setData({ inputAmount: e.detail.value });
  },

  onAmountFocus(e) {
    const raw = e && e.detail && Number(e.detail.height);
    const nextHeight = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
    if (nextHeight !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: nextHeight });
    }
  },

  onKeyboardHeightChange(e) {
    const raw = e && e.detail && Number(e.detail.height);
    const nextHeight = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
    if (nextHeight !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: nextHeight });
    }
  },

  onAmountBlur() {
    if (this.data.keyboardHeight !== 0) {
      this.setData({ keyboardHeight: 0 });
    }
  },

  openCategorySheet() {
    const items = (this.data.availableCategories || []).map((c) => ({
      id: c._id || c.id || c.name,
      label: c.alreadyBudgeted ? `${c.name}（已设）` : c.name,
      icon: c.iconPath,
    }));
    this.setData({
      showCategorySheet: true,
      categorySheetItems: items,
      keyboardHeight: 0,
    });
  },

  onCloseCategorySheet() {
    this.setData({ showCategorySheet: false });
  },

  onCategorySheetSelect(e) {
    const chosenId = e.detail.id;
    const idx = (this.data.availableCategories || []).findIndex(
      (c) => c._id === chosenId || c.id === chosenId || c.name === chosenId
    );
    const cat = idx >= 0 ? this.data.availableCategories[idx] : null;
    if (cat && cat.alreadyBudgeted) {
      wx.showToast({ title: "该分类已有预算，请直接点击列表编辑", icon: "none" });
      return;
    }
    this.setData({
      selectedCategoryIndex: idx >= 0 ? idx : 0,
      showCategorySheet: false,
      quickAmountChips: cat ? this.buildCategoryQuickChips(cat) : this.data.quickAmountChips,
    });
  },

  onCloseModal() {
    if (this.data.saving) return;
    this.setData({
      showEditModal: false,
      editingCategoryBudget: null,
      keyboardHeight: 0,
    });
  },

  // 一键根据近3月支出均值智能填充未设预算的分类
  async onSmartSuggestCategories() {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可设置分类预算", icon: "none" });
      return;
    }
    const candidates = (this.data.availableCategories || []).filter(
      (c) => !c.alreadyBudgeted && Number(c.recentAvgExpense || 0) > 0
    );
    if (candidates.length === 0) {
      wx.showToast({ title: "暂无可智能建议的未设预算分类", icon: "none" });
      return;
    }

    const items = candidates.slice(0, 8).map((c) => {
      const m = Math.max(100, Math.ceil(Number(c.recentAvgExpense) / 50) * 50);
      return {
        categoryId: c._id,
        categoryName: c.name,
        icon: c.icon,
        iconPath: c.iconPath,
        emoji: c.emoji,
        color: c.color,
        monthlyBudget: m,
        annualBudget: m * 12,
      };
    });

    const loadingToken = showOverlay(this, "生成建议中…");
    try {
      await callCloud("ledger/budget/category/upsert", {
        ledgerId: this.data.ledgerId,
        items,
      });
      hideOverlay(this, loadingToken);
      wx.showToast({ title: `已智能生成 ${items.length} 项分类预算`, icon: "success" });
      if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
      this.loadBudgetData(false);
    } catch (err) {
      hideOverlay(this, loadingToken);
      wx.showToast({ title: (err && err.message) || "生成失败", icon: "none" });
    }
  },

  // 保存预算
  async onSaveBudget() {
    const {
      ledgerId,
      period,
      modalType,
      inputAmount,
      availableCategories,
      selectedCategoryIndex,
      editingCategoryBudget,
      saving,
    } = this.data;

    if (saving) return;
    const amount = Number(inputAmount);
    const isMonth = period === "month";
    const maxLimit = isMonth ? 999999 : 9999999;

    if (isNaN(amount) || amount <= 0) {
      wx.showToast({ title: "请输入大于0的有效预算金额", icon: "none" });
      return;
    }
    if (amount > maxLimit) {
      wx.showToast({ title: `预算金额最多不超过 ${maxLimit.toLocaleString()}`, icon: "none" });
      return;
    }

    this.setData({ saving: true });
    const loadingToken = showOverlay(this, "保存中…");

    try {
      if (modalType === "total") {
        const payload = isMonth
          ? { ledgerId, budgetEnabled: true, monthlyBudget: amount }
          : { ledgerId, annualBudgetEnabled: true, annualBudget: amount };
        await callCloud("ledger/budget/settings/update", payload);
      } else {
        const category = editingCategoryBudget || availableCategories[selectedCategoryIndex];
        if (!category) {
          hideOverlay(this, loadingToken);
          this.setData({ saving: false });
          wx.showToast({ title: "请选择分类", icon: "none" });
          return;
        }

        const catId = editingCategoryBudget ? editingCategoryBudget.categoryId : category._id;
        const catName = editingCategoryBudget ? editingCategoryBudget.categoryName : category.name;
        const monthlyBudget = isMonth
          ? amount
          : editingCategoryBudget
            ? Number(editingCategoryBudget.monthlyBudget || Math.round((amount / 12) * 100) / 100)
            : Math.round((amount / 12) * 100) / 100;
        const annualBudget = isMonth
          ? editingCategoryBudget
            ? Number(editingCategoryBudget.annualBudget || amount * 12)
            : Math.round(amount * 12 * 100) / 100
          : amount;

        await callCloud("ledger/budget/category/upsert", {
          ledgerId,
          categoryId: catId,
          categoryName: catName,
          icon: category.icon || "",
          iconPath: category.iconPath || "",
          emoji: category.emoji || "",
          color: category.color || "#F8C91C",
          monthlyBudget,
          annualBudget,
        });
      }

      if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(ledgerId);
      }
      hideOverlay(this, loadingToken);
      this.setData({ saving: false, showEditModal: false, editingCategoryBudget: null, keyboardHeight: 0 });
      wx.showToast({ title: "预算保存成功", icon: "success" });
      this.loadBudgetData(false);
    } catch (err) {
      hideOverlay(this, loadingToken);
      this.setData({ saving: false });
      console.error("[BudgetPage] onSaveBudget error:", err);
      wx.showToast({ title: (err && err.message) || "保存失败，请重试", icon: "none" });
    }
  },

  // 删除当前预算 (使用统一 bee-confirm 弹窗)
  onDeleteCurrentBudget() {
    const { modalType, period, editingCategoryBudget } = this.data;
    const isMonth = period === "month";
    const content =
      modalType === "total"
        ? isMonth
          ? "确定停用并清空月度总预算吗？"
          : "确定停用并清空年度总预算吗？"
        : `确定删除「${editingCategoryBudget ? editingCategoryBudget.categoryName : "该分类"}」的预算吗？`;

    this.setData({
      showDeleteConfirm: true,
      deleteConfirmContent: content,
      deleteBusy: false,
    });
  },

  onCancelDeleteBudget() {
    if (this.data.deleteBusy) return;
    this.setData({ showDeleteConfirm: false });
  },

  async onConfirmDeleteBudget() {
    const { modalType, period, editingCategoryBudget, ledgerId, deleteBusy } = this.data;
    if (deleteBusy) return;

    this.setData({ deleteBusy: true });
    try {
      if (modalType === "total") {
        const payload =
          period === "month"
            ? { ledgerId, budgetEnabled: false, monthlyBudget: 0 }
            : { ledgerId, annualBudgetEnabled: false, annualBudget: 0 };
        await callCloud("ledger/budget/settings/update", payload);
      } else if (editingCategoryBudget) {
        await callCloud("ledger/budget/category/delete", {
          ledgerId,
          categoryId: editingCategoryBudget.categoryId,
          categoryName: editingCategoryBudget.categoryName,
        }, { showError: false });
      }

      if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(ledgerId);
      }
      wx.showToast({ title: "已删除", icon: "success" });
      this.setData({
        showDeleteConfirm: false,
        deleteBusy: false,
        showEditModal: false,
        editingCategoryBudget: null,
      });
      this.loadBudgetData(false);
    } catch (err) {
      this.setData({ deleteBusy: false });
      wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" });
    }
  },

  preventBubble() {},
  preventTouchMove() {},
});
