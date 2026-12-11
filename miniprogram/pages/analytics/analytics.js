/**
 * 蜜记 - 洞察分析 (pages/analytics/analytics.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const {
  BEE_LINE_ICONS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getCategoryMeta,
} = require("../../utils/icons");
const { readMigratedStorage } = require("../../utils/storage-migration");
const { getPeriodStaleTimeMs } = require("../../utils/data-cache");
const { navigateToRecordDetail } = require("../../utils/record-detail-nav");
const {
  formatCompactYuan,
  maskMoney,
  buildComparisonBadge,
  buildBudgetPace,
  buildTrendSeries,
  getWeekRangeParts,
  buildCategoryDelta,
  buildSummaryTakeaway,
  findPeakMonthIndex,
} = require("../../utils/analytics-insights");
const {
  drawWeekDualBarChart,
  drawMonthRecentBarChart,
  drawYearMonthlyBarChart,
  drawDonutCalloutChart,
  hitTestDonutSlice,
} = require("../../utils/analytics-charts");

const PANEL_MODES = ["week", "month", "year"];
const ACCOUNT_PROGRESS_COLORS = ["#22C55E", "#3B82F6", "#F59E0B", "#8B5CF6", "#EC4899", "#64748B"];
const PLACEHOLDER_CATEGORY_ICONS = new Set(["price-tag-3-line", "more-2-line"]);
const MAX_PIE_SLICES = 6;
const MONTH_WATERMARKS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const LINE_ICON_BY_LOWER = new Map(
  (Array.isArray(BEE_LINE_ICONS) ? BEE_LINE_ICONS : []).map((icon) => [icon.toLowerCase(), icon])
);
const DEFAULT_ICON_BY_LOWER = new Map();
[...(DEFAULT_EXPENSE_CATEGORIES || []), ...(DEFAULT_INCOME_CATEGORIES || [])].forEach((item) => {
  if (!item || !item.icon) return;
  DEFAULT_ICON_BY_LOWER.set(item.icon.toLowerCase(), item.icon);
  DEFAULT_ICON_BY_LOWER.set(item.icon.replace(/^category-/, "").toLowerCase(), item.icon);
  if (item.name) DEFAULT_ICON_BY_LOWER.set(String(item.name).trim().toLowerCase(), item.icon);
});

function readPrivacySetting() {
  try {
    return !!readMigratedStorage("hideAmounts");
  } catch (_) {
    return false;
  }
}

function normalizeIconIdentifier(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_CATEGORY_ICONS.has(lower)) return "";
  if (DEFAULT_ICON_BY_LOWER.has(lower)) return DEFAULT_ICON_BY_LOWER.get(lower);
  if (LINE_ICON_BY_LOWER.has(lower)) return LINE_ICON_BY_LOWER.get(lower);
  const exactMeta = getCategoryMeta(trimmed);
  if (exactMeta && exactMeta.iconPath && exactMeta.iconPath !== "/icons/category/Shapes.svg") {
    return trimmed;
  }
  const lowerMeta = getCategoryMeta(lower);
  if (lowerMeta && lowerMeta.iconPath && lowerMeta.iconPath !== "/icons/category/Shapes.svg") {
    return lower;
  }
  return trimmed;
}

function resolveAnalyticsCategoryMeta(item) {
  const rawIcon = String((item && (item.categoryIcon || item.icon)) || "").trim();
  const rawName = String((item && (item.name || item.categoryName || item.parentCategory)) || "").trim();
  const explicitFamily = String((item && item.colorFamily) || "").trim();
  const normalizedIcon = normalizeIconIdentifier(rawIcon);
  const normalizedName = normalizeIconIdentifier(rawName);
  const iconKey = normalizedIcon || normalizedName || rawName || "category-other";
  const meta = getCategoryMeta(iconKey, explicitFamily || undefined);
  return {
    iconKey,
    colorFamily: explicitFamily || meta.family || "",
    meta,
  };
}

function getTypeIndex(type) {
  return type === "income" ? 1 : 0;
}

function shiftDateYmd(dateStr, deltaDays) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function getAnchorsFor(mode, type) {
  const catLabel = type === "income" ? "收入分类" : "支出分类";
  if (mode === "year") {
    return [
      { id: "sec-year-category", label: catLabel },
      { id: "sec-year-summary", label: "月度对比" },
      { id: "sec-year-rank", label: "排行与成员" },
    ];
  }
  return [
    { id: "sec-month-summary", label: "月度小结" },
    { id: "sec-month-category", label: catLabel },
    { id: "sec-month-rank", label: "排行与成员" },
  ];
}

function createEmptyPanelState(mode, year, month, weekInfo) {
  const displayPeriod =
    mode === "week"
      ? (weekInfo ? weekInfo.displayPeriod : "本周")
      : mode === "year"
        ? `${year}年`
        : `${year}年${month}月`;
  const watermark =
    mode === "week"
      ? (weekInfo ? weekInfo.watermark : "W01")
      : mode === "year"
        ? String(year)
        : MONTH_WATERMARKS[Math.max(0, Math.min(11, month - 1))];
  const pickerValue = mode === "year" ? String(year) : `${year}-${String(month).padStart(2, "0")}`;
  return {
    loaded: false,
    periodSwitching: false,
    currentYear: year,
    currentMonth: month,
    weekAnchor: weekInfo ? weekInfo.anchor : "",
    weekStart: weekInfo ? weekInfo.weekStart : "",
    displayPeriod,
    watermark,
    pickerValue,
    isCurrentPeriod: true,
    canGoNext: false,
    showBackToCurrent: false,
    backToCurrentLabel: mode === "week" ? "本周" : mode === "year" ? "今年" : "本月",
    anchors: getAnchorsFor(mode, "expense"),
    activeAnchor: mode === "year" ? "sec-year-category" : "sec-month-summary",
    activeAnchorIndex: 0,
    scrollIntoViewId: "",
    totalAmount: "0.00",
    totalCount: 0,
    averageAmount: "¥0.00",
    averageLabel: "日均支出",
    isNegativeBalance: false,
    balanceSign: "",
    comparisonBadge: { show: false, text: "", tone: "neutral" },
    budgetPace: { show: false },
    summaryTakeaway: null,
    activeDayCount: 0,
    maxSingleFormatted: "¥0",
    incomeTotal: "0.00",
    expenseTotal: "0.00",
    balanceTotal: "0.00",
    savingsRate: "0.0%",
    incomeRatioPct: 50,
    expenseRatioPct: 50,
    balanceTakeaway: "",
    categoriesList: [],
    visibleCategories: [],
    compareEnabled: false,
    expandedCatKey: "",
    expandAllCats: false,
    hasData: false,
    topRecordsList: [],
    visibleTopRecords: [],
    expandAllTop: false,
    membersList: [],
    familyPublicBanner: null,
    pieCategories: [],
    pieSelectedIndex: -1,
    selectedPieItem: null,
    hasPieData: false,
    weekDaysStrip: [],
    recent6Months: [],
    selectedMonthKey: "",
    recent6AvgFormatted: "¥0",
    trendBars: [],
    trendAverageVal: 0,
    trendAverageFormatted: "¥0.00",
    selectedYearMonthIdx: 0,
    selectedYearBubble: null,
    aiBriefLoading: false,
    aiBriefCanGenerate: false,
    aiBriefGenerating: false,
    aiBriefError: "",
    aiBrief: null,
    aiBriefTitle: "",
    aiBriefAdvice: "",
  };
}

const initNow = new Date();
const INIT_YEAR = initNow.getFullYear();
const INIT_MONTH = initNow.getMonth() + 1;
const INIT_TODAY_STR = `${INIT_YEAR}-${String(INIT_MONTH).padStart(2, "0")}-${String(initNow.getDate()).padStart(2, "0")}`;
const INIT_WEEK_INFO = getWeekRangeParts(INIT_TODAY_STR, INIT_TODAY_STR);

Page({
  data: {
    panelModes: PANEL_MODES,
    currentLedger: null,
    hideAmounts: false,
    mode: "month", // "week" | "month" | "year"
    modeIndex: 1,
    type: "expense", // "expense" | "income" | "balance"
    typeIndex: 0,
    currentYear: INIT_YEAR,
    currentMonth: INIT_MONTH,
    maxPickerDate: INIT_TODAY_STR,
    loading: true,
    refreshing: false,
    loadError: false,
    isSharedLedger: false,
    isOwner: false,
    rateLimitModal: {
      visible: false,
      title: "",
      content: "",
      confirmText: "知道了",
    },
    catSheet: {
      visible: false,
      animOpen: false,
      mode: "month",
      categoryName: "",
      categoryId: "",
      typeLabel: "支出",
      totalAmount: "0.00",
      totalCount: 0,
      sortBy: "amount",
      loading: false,
      records: [],
      rawRecords: [],
      hasMore: false,
    },
    panels: {
      week: createEmptyPanelState("week", INIT_YEAR, INIT_MONTH, INIT_WEEK_INFO),
      month: createEmptyPanelState("month", INIT_YEAR, INIT_MONTH),
      year: createEmptyPanelState("year", INIT_YEAR, INIT_MONTH),
    },
  },

  getAnalysisCache() {
    if (!this._analysisCache) {
      this._analysisCache = new Map();
    }
    return this._analysisCache;
  },

  getAiBriefCache() {
    if (!this._aiBriefCache) {
      this._aiBriefCache = new Map();
    }
    return this._aiBriefCache;
  },

  getTodayParts() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const day = now.getDate();
    return {
      year,
      month,
      day,
      dateText: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    };
  },

  getPanelPeriod(mode = this.data.mode) {
    if (!this._panelPeriods) {
      const today = this.getTodayParts();
      const weekInfo = getWeekRangeParts(today.dateText, today.dateText);
      this._panelPeriods = {
        week: { year: today.year, month: today.month, anchor: weekInfo.anchor, weekStart: weekInfo.weekStart },
        month: { year: today.year, month: today.month },
        year: { year: today.year, month: today.month },
      };
    }
    return this._panelPeriods[mode] || this._panelPeriods.month;
  },

  getInsightAnchorFor(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    if (mode === "week") {
      const today = this.getTodayParts();
      return period.anchor || today.dateText;
    }
    if (mode === "year") return String(period.year);
    return `${period.year}-${String(period.month).padStart(2, "0")}`;
  },

  getCurrentInsightAnchor(mode = this.data.mode) {
    return this.getInsightAnchorFor(mode, this.getPanelPeriod(mode));
  },

  getCacheKey(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    const openid = app.globalData.openid || "";
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const anchor = mode === "week" ? (period.weekStart || this.getInsightAnchorFor(mode, period)) : this.getInsightAnchorFor(mode, period);
    return `${openid}:${ledgerId}:${mode}:${anchor}`;
  },

  getAiBriefCacheKey(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    return this.getCacheKey(mode, period);
  },

  getCachedAnalysisEntry(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey(mode, period);
    const entry = cache.get(key);
    if (!entry || !entry.res) return null;
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    if (entry.dashboardRevision !== undefined && entry.dashboardRevision !== currentDashRev) {
      cache.delete(key);
      return null;
    }
    if (
      this.data.currentLedger &&
      this.data.currentLedger.syncRevision &&
      entry.syncRevision !== undefined &&
      entry.syncRevision !== this.data.currentLedger.syncRevision
    ) {
      cache.delete(key);
      return null;
    }
    const monthStr = `${period.year}-${String(period.month).padStart(2, "0")}`;
    const staleTimeMs = getPeriodStaleTimeMs({
      mode,
      month: monthStr,
      year: period.year,
      weekStart: period.weekStart || "",
    });
    const fresh = Boolean(entry.timestamp && Date.now() - entry.timestamp <= staleTimeMs);
    return { res: entry.res, fresh, entry };
  },

  setCachedAnalysis(res, mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey(mode, period);
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, {
      res,
      ledgerId,
      syncRevision: res.snapshotRevision || (this.data.currentLedger && this.data.currentLedger.syncRevision),
      dashboardRevision: currentDashRev,
      timestamp: Date.now(),
    });
    const MAX_ANALYSIS_CACHE_SIZE = 24;
    while (cache.size > MAX_ANALYSIS_CACHE_SIZE) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  },

  invalidateCache(ledgerId) {
    this._panelAnalysisRes = { week: null, month: null, year: null };
    this._loadedAiBriefKeys = {};
    this._latestAiBriefContexts = {};
    this._monthBarWindow = null;
    const cache = this.getAnalysisCache();
    if (!ledgerId) {
      cache.clear();
      if (this._aiBriefCache) this._aiBriefCache.clear();
      return;
    }
    for (const [key, value] of cache.entries()) {
      if (value.ledgerId === ledgerId) cache.delete(key);
    }
    if (this._aiBriefCache) {
      for (const key of this._aiBriefCache.keys()) {
        if (key.includes(`:${ledgerId}:`)) this._aiBriefCache.delete(key);
      }
    }
  },

  clampPeriodToToday(year, month) {
    const today = this.getTodayParts();
    const safeYear = Number(year) || today.year;
    const safeMonth = Math.max(1, Math.min(12, Number(month) || today.month));
    if (safeYear > today.year || (safeYear === today.year && safeMonth > today.month)) {
      return { year: today.year, month: today.month };
    }
    return { year: safeYear, month: safeMonth };
  },

  getPeriodMeta(mode, year, month, weekAnchor) {
    const today = this.getTodayParts();
    if (mode === "week") {
      const info = getWeekRangeParts(weekAnchor || today.dateText, today.dateText);
      return {
        currentYear: Number(info.weekStart.slice(0, 4)),
        currentMonth: Number(info.weekStart.slice(5, 7)),
        weekAnchor: info.anchor,
        weekStart: info.weekStart,
        displayPeriod: info.displayPeriod,
        watermark: info.watermark,
        pickerValue: info.anchor,
        isCurrentPeriod: info.isCurrentWeek,
        canGoNext: info.canGoNext,
        showBackToCurrent: !info.isCurrentWeek,
        backToCurrentLabel: "本周",
      };
    }

    const displayPeriod = mode === "year" ? `${year}年` : `${year}年${month}月`;
    const watermark = mode === "year" ? String(year) : MONTH_WATERMARKS[Math.max(0, Math.min(11, month - 1))];
    const pickerValue = mode === "year" ? String(year) : `${year}-${String(month).padStart(2, "0")}`;
    const isCurrentPeriod =
      mode === "month"
        ? year === today.year && month === today.month
        : year === today.year;
    const canGoNext =
      mode === "month"
        ? year < today.year || (year === today.year && month < today.month)
        : year < today.year;
    return {
      currentYear: year,
      currentMonth: month,
      displayPeriod,
      watermark,
      pickerValue,
      isCurrentPeriod,
      canGoNext,
      showBackToCurrent: !isCurrentPeriod,
      backToCurrentLabel: mode === "year" ? "今年" : "本月",
    };
  },

  onLoad() {
    this._skipNextOnShow = true;
    const today = this.getTodayParts();
    const weekInfo = getWeekRangeParts(today.dateText, today.dateText);
    this._savedYear = today.year;
    this._savedMonth = today.month;
    this._panelPeriods = {
      week: { year: today.year, month: today.month, anchor: weekInfo.anchor, weekStart: weekInfo.weekStart },
      month: { year: today.year, month: today.month },
      year: { year: today.year, month: today.month },
    };
    this._panelAnalysisRes = { week: null, month: null, year: null };
    this._panelRanges = { week: null, month: null, year: null };
    this._analysisSeqByMode = {};
    this._aiBriefRequestIds = {};
    this._loadedAiBriefKeys = {};
    this._latestAiBriefContexts = {};
    this._briefPollTimers = {};
    this._chartCanvasCache = {};
    this._donutGeomCache = {};
    this._monthBarHitBoxes = [];
    this._yearBarStep = 0;

    this.setData({
      currentYear: today.year,
      currentMonth: today.month,
      maxPickerDate: today.dateText,
      hideAmounts: readPrivacySetting(),
    });

    this._unsubscribeBriefPrivacy = app.subscribeHideAmounts((hidden) => {
      Object.values(this._briefPollTimers || {}).forEach((t) => clearTimeout(t));
      this._briefPollTimers = {};
      this._aiBriefRequestIds = { week: Date.now(), month: Date.now(), year: Date.now() };
      const patch = { hideAmounts: hidden };
      PANEL_MODES.forEach((m) => {
        patch[`panels.${m}.aiBriefLoading`] = false;
        patch[`panels.${m}.aiBriefGenerating`] = false;
      });
      this.setData(patch, () => {
        PANEL_MODES.forEach((m) => {
          const res = this._panelAnalysisRes && this._panelAnalysisRes[m];
          if (res) this.renderAnalysisData(res, this.data.type, m);
        });
      });
      if (!hidden && !this._hidden) {
        const activeMode = this.data.mode;
        if (activeMode !== "week") {
          const ctx = this._latestAiBriefContexts && this._latestAiBriefContexts[activeMode];
          if (ctx) {
            this.loadPersistedAiBrief({ ...ctx, cacheKey: this.getAiBriefCacheKey(activeMode) });
          }
        }
      }
    });

    this._cancelLoginWait = app.whenLoginReady((loginData) => {
      if (this._unloaded || this._hidden) return;
      if (loginData.currentLedger) {
        this.setData({ currentLedger: loginData.currentLedger });
      }
      this.loadAnalysisData({ mode: this.data.mode });
    });

    const appearanceUtil = require("../../utils/appearance");
    const initApp = appearanceUtil.getResolvedAppearance ? appearanceUtil.getResolvedAppearance() : null;
    this._lastChartAppearanceKey = `${Boolean(this.data.darkMode)}|${initApp ? initApp.primaryColor : ""}|${initApp ? initApp.incomeColor : ""}|${initApp ? initApp.expenseColor : ""}`;
    this._unsubscribeChartAppearance = appearanceUtil.subscribe((val) => {
      const nextDark = Boolean(val && val.darkMode);
      const nextKey = `${nextDark}|${val ? val.primaryColor : ""}|${val ? val.incomeColor : ""}|${val ? val.expenseColor : ""}`;
      if (this._lastChartAppearanceKey === nextKey) return;
      this._lastChartAppearanceKey = nextKey;
      const activeRes = this._panelAnalysisRes && this._panelAnalysisRes[this.data.mode];
      if (activeRes && !this.data.loading) {
        this.setData({ darkMode: nextDark }, () => {
          PANEL_MODES.forEach((m) => {
            const res = this._panelAnalysisRes[m];
            if (res) this.renderAnalysisData(res, this.data.type, m);
          });
        });
      }
    });
  },

  onShow() {
    this._hidden = false;
    const nextHideAmounts = readPrivacySetting();
    const hideAmountsChanged = this.data.hideAmounts !== nextHideAmounts;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }

    const skipFirst = Boolean(this._skipNextOnShow);
    this._skipNextOnShow = false;
    if (!app.globalData.isLoggedIn) {
      if (hideAmountsChanged) this.setData({ hideAmounts: nextHideAmounts });
      return;
    }

    const currentLedger = app.globalData.currentLedger || null;
    const ledgerId = currentLedger ? currentLedger._id : undefined;
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    const isDashRevChanged = this._lastDashboardRevision !== undefined && this._lastDashboardRevision !== currentDashRev;
    const isSyncRevChanged = this._lastSyncRevision !== undefined && currentLedger && currentLedger.syncRevision && this._lastSyncRevision !== currentLedger.syncRevision;
    const isLedgerChanged = (this._lastLedgerId !== undefined && this._lastLedgerId !== ledgerId) ||
      (this.data.currentLedger && this.data.currentLedger._id !== ledgerId);

    const patch = {};
    if (hideAmountsChanged) patch.hideAmounts = nextHideAmounts;
    if (this.data.currentLedger !== currentLedger) patch.currentLedger = currentLedger;

    if (isDashRevChanged || isSyncRevChanged || isLedgerChanged) {
      this.invalidateCache(ledgerId);
      PANEL_MODES.forEach((m) => {
        patch[`panels.${m}.loaded`] = false;
        patch[`panels.${m}.periodSwitching`] = true;
      });
    }

    this._lastDashboardRevision = currentDashRev;
    this._lastSyncRevision = currentLedger ? currentLedger.syncRevision : null;
    this._lastLedgerId = ledgerId;

    if (Object.keys(patch).length > 0) this.setData(patch);

    const updatedCtx = app.globalData && app.globalData.briefUpdatedContext;
    if (updatedCtx && updatedCtx.ledgerId === ledgerId) {
      app.globalData.briefUpdatedContext = null;
      const uMode = updatedCtx.mode;
      if (PANEL_MODES.includes(uMode)) {
        if (this._loadedAiBriefKeys) this._loadedAiBriefKeys[uMode] = "";
        const openid = app.globalData.openid || "anon";
        const uKey = updatedCtx.anchor
          ? `${openid}:${ledgerId}:${uMode}:${updatedCtx.anchor}`
          : this.getAiBriefCacheKey(uMode);
        this.getAiBriefCache().delete(uKey);
        const currentKey = this.getAiBriefCacheKey(uMode);
        if (currentKey !== uKey) {
          this.getAiBriefCache().delete(currentKey);
        }
      }
    }

    if (skipFirst && !isDashRevChanged && !isSyncRevChanged && !isLedgerChanged) {
      if (hideAmountsChanged && this._panelAnalysisRes[this.data.mode]) {
        this.renderAnalysisData(this._panelAnalysisRes[this.data.mode], this.data.type, this.data.mode);
      }
      return;
    }

    const activeMode = this.data.mode;
    const cachedEntry = this.getCachedAnalysisEntry(activeMode);
    if (cachedEntry && cachedEntry.res) {
      this._panelAnalysisRes[activeMode] = cachedEntry.res;
      this.renderAnalysisData(cachedEntry.res, this.data.type, activeMode);
      if (!cachedEntry.fresh) {
        this.loadAnalysisData({ mode: activeMode, silent: true });
      }
    } else {
      this.loadAnalysisData({ mode: activeMode });
    }
  },

  onHide() {
    this._hidden = true;
    Object.values(this._briefPollTimers || {}).forEach((t) => clearTimeout(t));
    this._briefPollTimers = {};
    if (this._catSheetCloseTimer) {
      clearTimeout(this._catSheetCloseTimer);
      this._catSheetCloseTimer = null;
    }
    this.cancelAdjacentPrefetch();
    this._analysisSeqByMode = { week: Date.now(), month: Date.now(), year: Date.now() };
    this._aiBriefRequestIds = { week: Date.now(), month: Date.now(), year: Date.now() };
    const patch = {};
    PANEL_MODES.forEach((m) => {
      if (this.data.panels[m].aiBriefLoading) patch[`panels.${m}.aiBriefLoading`] = false;
      if (this.data.panels[m].aiBriefGenerating) patch[`panels.${m}.aiBriefGenerating`] = false;
    });
    if (Object.keys(patch).length > 0) this.setData(patch);
  },

  onUnload() {
    this._unloaded = true;
    Object.values(this._briefPollTimers || {}).forEach((t) => clearTimeout(t));
    this._briefPollTimers = {};
    if (this._catSheetCloseTimer) {
      clearTimeout(this._catSheetCloseTimer);
      this._catSheetCloseTimer = null;
    }
    this.cancelAdjacentPrefetch();
    this._analysisSeqByMode = { week: Date.now(), month: Date.now(), year: Date.now() };
    if (this._cancelLoginWait) this._cancelLoginWait();
    if (this._unsubscribeBriefPrivacy) this._unsubscribeBriefPrivacy();
    if (this._unsubscribeChartAppearance) {
      this._unsubscribeChartAppearance();
      this._unsubscribeChartAppearance = null;
    }
  },

  cancelAdjacentPrefetch() {
    if (this._prefetchTimer) {
      clearTimeout(this._prefetchTimer);
      this._prefetchTimer = null;
    }
    if (this._prefetchYearTimer) {
      clearTimeout(this._prefetchYearTimer);
      this._prefetchYearTimer = null;
    }
  },

  scheduleAdjacentPrefetch() {
    this.cancelAdjacentPrefetch();
    if (this._unloaded || this._hidden || this.data.mode !== "month") return;
    const currentLedger = this.data.currentLedger;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const openid = (app.globalData && app.globalData.openid) || "";
    if (!ledgerId || !openid) return;

    const { year: curY, month: curM } = this.getPanelPeriod("month");
    let prevM = curM - 1;
    let prevY = curY;
    if (prevM < 1) {
      prevM = 12;
      prevY -= 1;
    }
    const prevAnchor = `${prevY}-${String(prevM).padStart(2, "0")}`;
    const prevPeriod = { year: prevY, month: prevM };
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    const prevEntry = this.getCachedAnalysisEntry("month", prevPeriod);

    if (!prevEntry || !prevEntry.fresh) {
      this._prefetchTimer = setTimeout(() => {
        this._prefetchTimer = null;
        if (this._unloaded || this._hidden || this.data.mode !== "month") return;
        if (!this.data.currentLedger || this.data.currentLedger._id !== ledgerId) return;
        callCloud(
          "ledger/analysis/get",
          { ledgerId, mode: "month", anchor: prevAnchor, analysisView: true, analysisType: "expense" },
          { showError: false }
        ).then((res) => {
          if (this._unloaded || !res || res.noLedger) return;
          const latestRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
          if (latestRev !== currentDashRev) return;
          this.setCachedAnalysis(res, "month", prevPeriod);
        }).catch(() => {});
      }, 1200);
    }

    const yearPeriod = { year: curY, month: curM };
    const yearEntry = this.getCachedAnalysisEntry("year", yearPeriod);
    if (!yearEntry || !yearEntry.fresh) {
      this._prefetchYearTimer = setTimeout(() => {
        this._prefetchYearTimer = null;
        if (this._unloaded || this._hidden || this.data.mode !== "month") return;
        if (!this.data.currentLedger || this.data.currentLedger._id !== ledgerId) return;
        callCloud(
          "ledger/analysis/get",
          { ledgerId, mode: "year", anchor: String(curY), analysisView: true, analysisType: "expense" },
          { showError: false }
        ).then((res) => {
          if (this._unloaded || !res || res.noLedger) return;
          const latestRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
          if (latestRev !== currentDashRev) return;
          this.setCachedAnalysis(res, "year", yearPeriod);
        }).catch(() => {});
      }, 1500);
    }
  },

  clearPanelCanvases(panelMode) {
    ["bar", "donut"].forEach((kind) => {
      const key = `${kind}:${panelMode}`;
      const cached = this._chartCanvasCache && this._chartCanvasCache[key];
      if (cached && cached.ctx && cached.width && cached.height) {
        cached.ctx.clearRect(0, 0, cached.width, cached.height);
      }
      if (this._chartCanvasCache) delete this._chartCanvasCache[key];
    });
  },

  switchPeriod(targetMode, nextYear, nextMonth, nextWeekAnchor = "", { keepStructure = false } = {}) {
    const period = this.getPanelPeriod(targetMode);
    const today = this.getTodayParts();
    if (targetMode === "week") {
      const info = getWeekRangeParts(nextWeekAnchor || today.dateText, today.dateText);
      period.anchor = info.anchor;
      period.weekStart = info.weekStart;
      period.year = Number(info.weekStart.slice(0, 4));
      period.month = Number(info.weekStart.slice(5, 7));
    } else {
      period.year = nextYear;
      period.month = nextMonth;
    }

    const meta = this.getPeriodMeta(targetMode, period.year, period.month, period.anchor);
    const cachedEntry = this.getCachedAnalysisEntry(targetMode, period);

    const patch = {
      ...(targetMode === this.data.mode ? { currentYear: meta.currentYear, currentMonth: meta.currentMonth } : {}),
      [`panels.${targetMode}.currentYear`]: meta.currentYear,
      [`panels.${targetMode}.currentMonth`]: meta.currentMonth,
      [`panels.${targetMode}.weekAnchor`]: meta.weekAnchor || "",
      [`panels.${targetMode}.weekStart`]: meta.weekStart || "",
      [`panels.${targetMode}.displayPeriod`]: meta.displayPeriod,
      [`panels.${targetMode}.watermark`]: meta.watermark,
      [`panels.${targetMode}.pickerValue`]: meta.pickerValue,
      [`panels.${targetMode}.isCurrentPeriod`]: meta.isCurrentPeriod,
      [`panels.${targetMode}.canGoNext`]: meta.canGoNext,
      [`panels.${targetMode}.showBackToCurrent`]: meta.showBackToCurrent,
      [`panels.${targetMode}.backToCurrentLabel`]: meta.backToCurrentLabel,
      [`panels.${targetMode}.pieSelectedIndex`]: -1,
      [`panels.${targetMode}.selectedPieItem`]: null,
      [`panels.${targetMode}.expandedCatKey`]: "",
      [`panels.${targetMode}.expandAllCats`]: false,
      [`panels.${targetMode}.expandAllTop`]: false,
    };

    if (targetMode === "month") {
      patch["panels.month.selectedMonthKey"] = `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
    }

    if (cachedEntry && cachedEntry.res) {
      this._panelAnalysisRes[targetMode] = cachedEntry.res;
      this.setData(patch, () => {
        this.renderAnalysisData(cachedEntry.res, this.data.type, targetMode);
        if (!cachedEntry.fresh) {
          this.loadAnalysisData({ mode: targetMode, silent: true });
        }
      });
    } else if (keepStructure) {
      this.setData(patch, () => {
        if (targetMode === "month") this.drawBarChart("month");
        this.loadAnalysisData({ mode: targetMode, silent: true });
      });
    } else {
      patch[`panels.${targetMode}.periodSwitching`] = true;
      this.clearPanelCanvases(targetMode);
      this.setData(patch, () => {
        this.loadAnalysisData({ mode: targetMode, silent: false });
      });
    }
  },

  switchToMode(mode, overridePeriod = null) {
    if (!PANEL_MODES.includes(mode) || (mode === this.data.mode && !overridePeriod)) return;
    const prevMode = this.data.mode;
    const prevPeriod = this.getPanelPeriod(prevMode);
    if (prevMode === "month") {
      this._savedYear = prevPeriod.year;
      this._savedMonth = prevPeriod.month;
    } else if (prevMode === "year") {
      this._savedYear = prevPeriod.year;
    }

    const today = this.getTodayParts();
    const targetPeriod = this.getPanelPeriod(mode);
    let nextYear = targetPeriod.year;
    let nextMonth = targetPeriod.month;
    let nextWeekAnchor = targetPeriod.anchor || today.dateText;

    if (overridePeriod) {
      nextYear = overridePeriod.year || nextYear;
      nextMonth = overridePeriod.month || nextMonth;
      if (overridePeriod.anchor) nextWeekAnchor = overridePeriod.anchor;
    } else if (mode === "month") {
      const clamped = this.clampPeriodToToday(
        this._savedYear !== undefined ? this._savedYear : targetPeriod.year,
        this._savedMonth !== undefined ? this._savedMonth : targetPeriod.month
      );
      nextYear = clamped.year;
      nextMonth = clamped.month;
    } else if (mode === "year") {
      nextYear = Math.min(this._savedYear !== undefined ? this._savedYear : targetPeriod.year, today.year);
    }

    const modeIndex = PANEL_MODES.indexOf(mode);
    this.setData({ mode, modeIndex, currentYear: nextYear, currentMonth: nextMonth }, () => {
      this.switchPeriod(mode, nextYear, nextMonth, nextWeekAnchor);
    });
  },

  onModeChange(e) {
    const mode = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode;
    this.switchToMode(mode);
  },

  onSwiperChange(e) {
    const current = Number(e && e.detail && e.detail.current);
    const nextMode = PANEL_MODES[current];
    if (nextMode && nextMode !== this.data.mode) {
      this.switchToMode(nextMode);
    }
  },

  applyTypeSwitch(type) {
    if (!["expense", "income"].includes(type) || type === this.data.type) return;
    const typeIndex = getTypeIndex(type);
    const patch = { type, typeIndex };
    PANEL_MODES.forEach((m) => {
      this.clearPanelCanvases(m);
      patch[`panels.${m}.pieSelectedIndex`] = -1;
      patch[`panels.${m}.selectedPieItem`] = null;
      patch[`panels.${m}.anchors`] = getAnchorsFor(m, type);
    });
    this.setData(patch, () => {
      const activeMode = this.data.mode;
      const activeRes = this._panelAnalysisRes[activeMode];
      if (activeRes) {
        this.renderAnalysisData(activeRes, type, activeMode);
        PANEL_MODES.forEach((m) => {
          if (m !== activeMode && this._panelAnalysisRes[m]) {
            this.renderAnalysisData(this._panelAnalysisRes[m], type, m);
          }
        });
      } else {
        this.loadAnalysisData({ mode: activeMode });
      }
    });
  },

  onTypeChange(e) {
    const type = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.type;
    this.applyTypeSwitch(type);
  },

  onPrevPeriod(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const period = this.getPanelPeriod(mode);
    if (mode === "week") {
      const prevAnchor = shiftDateYmd(period.weekStart || this.getTodayParts().dateText, -1);
      this.switchPeriod("week", period.year, period.month, prevAnchor);
      return;
    }
    const { year, month } = period;
    if (mode === "month") {
      let nextM = month - 1;
      let nextY = year;
      if (nextM < 1) {
        nextM = 12;
        nextY -= 1;
      }
      this._savedYear = nextY;
      this._savedMonth = nextM;
      this.switchPeriod(mode, nextY, nextM);
    } else if (mode === "year") {
      const nextY = year - 1;
      this._savedYear = nextY;
      this.switchPeriod(mode, nextY, month);
    }
  },

  onNextPeriod(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const period = this.getPanelPeriod(mode);
    const today = this.getTodayParts();
    if (mode === "week") {
      const info = getWeekRangeParts(period.anchor || today.dateText, today.dateText);
      if (!info.canGoNext) return;
      const nextAnchor = shiftDateYmd(info.weekEnd, 1);
      this.switchPeriod("week", period.year, period.month, nextAnchor);
      return;
    }
    const { year, month } = period;
    if (mode === "month") {
      if (year > today.year || (year === today.year && month >= today.month)) return;
      let nextM = month + 1;
      let nextY = year;
      if (nextM > 12) {
        nextM = 1;
        nextY += 1;
      }
      this._savedYear = nextY;
      this._savedMonth = nextM;
      this.switchPeriod(mode, nextY, nextM);
    } else if (mode === "year") {
      if (year >= today.year) return;
      const nextY = year + 1;
      this._savedYear = nextY;
      this.switchPeriod(mode, nextY, month);
    }
  },

  onPickerChange(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const value = String((e && e.detail && e.detail.value) || "").trim();
    if (!value || mode === "week") return;
    const today = this.getTodayParts();
    const period = this.getPanelPeriod(mode);

    if (mode === "year") {
      const match = /^(\d{4})/.exec(value);
      if (!match) return;
      const nextYear = Math.min(Number(match[1]), today.year);
      if (nextYear === period.year) return;
      this._savedYear = nextYear;
      this.switchPeriod(mode, nextYear, period.month);
      return;
    }

    const match = /^(\d{4})-(\d{1,2})/.exec(value);
    if (!match) return;
    const clamped = this.clampPeriodToToday(Number(match[1]), Number(match[2]));
    if (clamped.year === period.year && clamped.month === period.month) return;
    this._savedYear = clamped.year;
    this._savedMonth = clamped.month;
    this.switchPeriod(mode, clamped.year, clamped.month);
  },

  onBackToCurrentPeriod(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const today = this.getTodayParts();
    this._savedYear = today.year;
    this._savedMonth = today.month;
    this.switchPeriod(mode, today.year, today.month, today.dateText);
  },

  async loadAnalysisData({ mode: targetMode = this.data.mode, silent = false } = {}) {
    if (!this._analysisSeqByMode) this._analysisSeqByMode = {};
    const sequence = (this._analysisSeqByMode[targetMode] = (this._analysisSeqByMode[targetMode] || 0) + 1);
    const openid = app.globalData.openid;
    const { currentLedger } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : undefined;
    const period = { ...this.getPanelPeriod(targetMode) };
    const anchor = this.getInsightAnchorFor(targetMode, period);

    const isCurrent = () => {
      const curP = this.getPanelPeriod(targetMode);
      return (
        !this._unloaded &&
        !this._hidden &&
        sequence === this._analysisSeqByMode[targetMode] &&
        openid === app.globalData.openid &&
        ledgerId === (this.data.currentLedger ? this.data.currentLedger._id : undefined) &&
        (!app.globalData.currentLedger || ledgerId === app.globalData.currentLedger._id) &&
        (targetMode === "week"
          ? (curP.weekStart || "") === (period.weekStart || "")
          : curP.year === period.year && curP.month === period.month)
      );
    };

    const hasAnyPanel = PANEL_MODES.some((m) => Boolean(this._panelAnalysisRes && this._panelAnalysisRes[m]));
    if (!silent) {
      if (hasAnyPanel) {
        this.clearPanelCanvases(targetMode);
        this.setData({
          loadError: false,
          [`panels.${targetMode}.periodSwitching`]: true,
        });
      } else {
        this.setData({ loading: true, loadError: false });
      }
    }

    try {
      const res = await callCloud(
        "ledger/analysis/get",
        {
          ledgerId,
          mode: targetMode,
          anchor,
          analysisView: true,
          analysisType: "expense",
        },
        { showError: false }
      );

      if (!isCurrent()) return;

      if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
        throw new Error("统计数据不可用");
      }

      this.setCachedAnalysis(res, targetMode, period);
      this._panelAnalysisRes[targetMode] = res;
      this.renderAnalysisData(res, this.data.type, targetMode);
      if (targetMode === "month") {
        this.scheduleAdjacentPrefetch();
      }
    } catch (err) {
      if (!isCurrent()) return;
      console.error("loadAnalysisData error:", err);
      if (!silent) {
        const hasFallback = Boolean(this._panelAnalysisRes && this._panelAnalysisRes[targetMode]);
        this.setData({
          loading: false,
          refreshing: false,
          [`panels.${targetMode}.periodSwitching`]: false,
          loadError: !hasAnyPanel && !hasFallback,
        });
        if ((hasAnyPanel || hasFallback) && wx.showToast) {
          wx.showToast({ title: "刷新失败，请稍后重试", icon: "none" });
        }
      } else {
        this.setData({ refreshing: false });
      }
    }
  },

  renderAnalysisData(res, type, targetMode = this.data.mode) {
    if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
      throw new Error("统计数据不可用");
    }
    const overview = res.overview || {};
    const dashboard = (res && res.dashboard) || {};
    const period = this.getPanelPeriod(targetMode);
    const periodMeta = this.getPeriodMeta(targetMode, period.year, period.month, period.anchor);

    const rawExpenseCategories = (res && res.categories) || [];
    const rawIncomeCategories = (res && res.incomeCategories) || [];

    const expenseSum = Number(overview.expense !== undefined ? overview.expense : res.expense || 0);
    const expenseRecordCount = Number(overview.expenseCount !== undefined ? overview.expenseCount : res.expenseCount || 0);
    const incomeSum = Number(overview.income !== undefined ? overview.income : res.income || 0);
    const incomeRecordCount = Number(overview.incomeCount !== undefined ? overview.incomeCount : res.incomeCount || 0);

    const balanceNet = incomeSum - expenseSum;
    const isNegativeBalance = balanceNet < 0;
    const balanceSign = type === "balance" && isNegativeBalance ? "-" : "";

    let totalNum = 0;
    let totalCount = 0;
    if (type === "expense") {
      totalNum = expenseSum;
      totalCount = expenseRecordCount;
    } else if (type === "income") {
      totalNum = incomeSum;
      totalCount = incomeRecordCount;
    } else {
      totalNum = Math.abs(balanceNet);
      totalCount = expenseRecordCount + incomeRecordCount;
    }
    const totalAmount = totalNum.toFixed(2);

    const today = this.getTodayParts();
    let averageAmount = "0.00";
    let averageLabel = type === "expense" ? "日均支出" : type === "income" ? "日均收入" : "日均结余";
    if (targetMode === "week") {
      const days = Math.max(1, Number(overview.dayCount || 7));
      averageAmount = (totalNum / days).toFixed(2);
    } else if (targetMode === "month") {
      let days = 30;
      if (period.year === today.year && period.month === today.month) {
        days = Math.max(1, today.day);
      } else {
        days = new Date(period.year, period.month, 0).getDate();
      }
      averageAmount = (totalNum / days).toFixed(2);
    } else {
      averageLabel = type === "expense" ? "月均支出" : type === "income" ? "月均收入" : "月均结余";
      averageAmount = (totalNum / 12).toFixed(2);
    }

    const isNegativeAvg = type === "balance" && isNegativeBalance && Number(averageAmount) !== 0;
    const averageDisplay = (isNegativeAvg ? "-¥" : "¥") + Math.abs(Number(averageAmount || 0)).toFixed(2);

    const incomeTotal = incomeSum.toFixed(2);
    const expenseTotal = expenseSum.toFixed(2);
    const balanceTotal = (isNegativeBalance ? "-" : "") + Math.abs(balanceNet).toFixed(2);
    const savingsRate =
      incomeSum > 0
        ? (Math.round((balanceNet / incomeSum) * 1000) / 10).toFixed(1) + "%"
        : "不可计算";

    const rawCategories = type === "income" ? rawIncomeCategories : rawExpenseCategories;
    const hideAmounts = Boolean(this.data.hideAmounts);
    const isSharedLedger = Boolean(res.ledger && res.ledger.type === "shared");
    const isOwner = res.role === "owner";
    const isCurrentPeriod = Boolean(periodMeta.isCurrentPeriod);

    const catBudgetById = new Map();
    const catBudgetByName = new Map();
    if (
      type === "expense" &&
      targetMode === "month" &&
      isCurrentPeriod &&
      res.budget &&
      Array.isArray(res.budget.categoryBudgets)
    ) {
      res.budget.categoryBudgets.forEach((b) => {
        if (!b || Number(b.monthlyBudget || 0) <= 0) return;
        if (b.categoryId) catBudgetById.set(String(b.categoryId), Number(b.monthlyBudget));
        if (b.categoryName) catBudgetByName.set(String(b.categoryName).trim(), Number(b.monthlyBudget));
      });
    }

    let categoriesList = [];
    if (Array.isArray(rawCategories) && rawCategories.length > 0) {
      categoriesList = rawCategories
        .filter((item) => Number(item.amount || 0) > 0)
        .map((item, idx) => {
          const { iconKey, colorFamily, meta } = resolveAnalyticsCategoryMeta(item);
          const amt = Number(item.amount || 0);
          const previousAmount = Number(item.previousAmount || 0);
          const deltaObj = buildCategoryDelta(amt, previousAmount, type, hideAmounts);
          const targetTotal = type === "income" ? incomeSum : expenseSum;
          const percentVal =
            targetTotal > 0 ? Math.round((amt / targetTotal) * 1000) / 10 : Number(item.rate || 0);
          const count = Number(item.count !== undefined ? item.count : item.recordCount || 1);
          const displayName = item.name || item.categoryName || item.parentCategory || meta.name || "其他";
          const itemKey = String(item.key || (item.categoryId ? `id:${item.categoryId}` : `cat:${displayName}:${idx}`));

          const matchedBudget =
            (item.categoryId && catBudgetById.get(String(item.categoryId))) ||
            catBudgetByName.get(String(displayName).trim()) ||
            0;
          let budgetTag = "";
          let budgetOver = false;
          if (matchedBudget > 0) {
            const bRate = Math.round((amt * 100) / matchedBudget);
            budgetOver = bRate >= 100;
            budgetTag = budgetOver ? "超预算" : `预算${bRate}%`;
          }

          const topRecords = (Array.isArray(item.topRecords) ? item.topRecords : []).slice(0, 3).map((rec) => {
            const recAmt = Number(rec.amount || 0);
            const noteText = String(rec.note || "").trim();
            const dStr = String(rec.date || "");
            return {
              _id: rec._id || `${itemKey}-${dStr}-${recAmt}`,
              date: dStr,
              shortDate: dStr.length >= 10 ? dStr.slice(5) : dStr,
              amount: recAmt,
              amountFormatted: recAmt.toFixed(2),
              note: noteText,
              displayTitle: noteText || displayName,
              account: rec.account || "未设置账户",
            };
          });

          return {
            key: itemKey,
            rank: idx + 1,
            categoryId: item.categoryId || "",
            name: displayName,
            icon: iconKey,
            colorFamily,
            amount: amt.toFixed(2),
            amountFormatted: formatCompactYuan(amt),
            amountNum: amt,
            previousAmount,
            deltaCompactText: deltaObj.text,
            deltaTone: deltaObj.tone,
            budgetTag,
            budgetOver,
            count,
            rateVal: percentVal,
            rate: Math.min(100, Math.max(3, Math.round(percentVal))),
            percent: `${percentVal.toFixed(1)}%`,
            iconPath: meta.iconPath || `/icons/category/${meta.icon || "category-other"}.svg`,
            color: meta.color || (this.data.appearance && this.data.appearance.primaryColor) || "#F8C91C",
            topRecords,
          };
        });
    }

    // 饼图切片
    let pieCategories = [];
    let selectedPieItem = null;
    let pieSelectedIndex = 0;
    let hasPieData = false;
    const targetTotal = type === "income" ? incomeSum : expenseSum;

    if (categoriesList.length > 0 && targetTotal > 0) {
      hasPieData = true;
      const shouldCollapse = categoriesList.length > MAX_PIE_SLICES;
      const visiblePie = shouldCollapse ? categoriesList.slice(0, MAX_PIE_SLICES - 1) : categoriesList;
      let visibleSum = 0;
      visiblePie.forEach((cat) => {
        visibleSum += Number(cat.amountNum || 0);
      });
      const restCats = shouldCollapse ? categoriesList.slice(MAX_PIE_SLICES - 1) : [];
      const restSum = shouldCollapse ? restCats.reduce((s, c) => s + Number(c.amountNum || 0), 0) : 0;
      const otherSum = shouldCollapse ? Math.max(restSum, Math.max(0, targetTotal - visibleSum)) : 0;

      pieCategories = visiblePie.map((cat) => {
        const amt = Number(cat.amountNum || 0);
        const percentVal = Math.round((amt / targetTotal) * 1000) / 10;
        return {
          key: cat.key,
          name: cat.name,
          amount: cat.amount,
          amountNum: amt,
          percent: `${percentVal.toFixed(1)}%`,
          percentVal,
          color: cat.color,
        };
      });

      if (shouldCollapse && otherSum > 0.005) {
        const otherPercent = Math.round((otherSum / targetTotal) * 1000) / 10;
        pieCategories.push({
          key: "__collapsed_others__",
          name: `其余${restCats.length}类`,
          isCollapsedOther: true,
          amount: otherSum.toFixed(2),
          amountNum: otherSum,
          percent: `${otherPercent.toFixed(1)}%`,
          percentVal: otherPercent,
          color: "#94A3B8",
        });
      }

      const prevSel =
        this.data.panels[targetMode] && typeof this.data.panels[targetMode].pieSelectedIndex === "number"
          ? this.data.panels[targetMode].pieSelectedIndex
          : -1;
      pieSelectedIndex = prevSel >= 0 && prevSel < pieCategories.length ? prevSel : -1;
      selectedPieItem = pieSelectedIndex >= 0 ? pieCategories[pieSelectedIndex] : null;
    }

    const trendData = buildTrendSeries({ res, mode: targetMode, type });
    const trendBars = trendData.bars;
    const trendAverageVal = trendData.averageVal;
    const trendAverageFormatted = trendData.averageFormatted;

    if (!this._panelRanges) this._panelRanges = {};
    this._panelRanges[targetMode] = res.range || null;

    const comparisonBadge = buildComparisonBadge({
      comparison: res.comparison,
      mode: targetMode,
      type,
      hideAmounts,
    });
    const budgetPace = buildBudgetPace({
      budget: res.budget,
      recentMonths: res.recentMonths,
      mode: targetMode,
      type,
      isCurrentPeriod,
      currentYear: period.year,
      currentMonth: period.month,
      todayDay: today.day,
      isOwner,
      hideAmounts,
    });

    const ledgerId = (res.ledger && res.ledger._id) || (this.data.currentLedger && this.data.currentLedger._id) || "";
    const rawTopRecords =
      type === "income"
        ? (Array.isArray(res.topIncomeRecords) ? res.topIncomeRecords : [])
        : (Array.isArray(res.topExpenseRecords) ? res.topExpenseRecords : []);
    const periodBaseTotal = type === "income" ? incomeSum : expenseSum;
    const topRecordsList = rawTopRecords.slice(0, 10).map((rec, idx) => {
      const { iconKey, colorFamily, meta } = resolveAnalyticsCategoryMeta({
        name: rec.categoryName,
        categoryIcon: rec.categoryIcon,
      });
      const amt = Number(rec.amount || 0);
      const sharePct = periodBaseTotal > 0 ? Math.round((amt * 100) / periodBaseTotal) : 0;
      const noteText = String(rec.note || "").trim();
      const catName = rec.categoryName || meta.name || "其他";
      const dStr = String(rec.date || "");
      return {
        _id: rec._id,
        ledgerId,
        rank: idx + 1,
        date: dStr,
        shortDate: dStr.length >= 10 ? dStr.slice(5) : dStr,
        amount: amt,
        amountFormatted: amt.toFixed(2),
        sharePct,
        categoryName: catName,
        categoryIcon: rec.categoryIcon || "",
        icon: iconKey,
        colorFamily,
        iconPath: meta.iconPath || `/icons/category/${meta.icon || "category-other"}.svg`,
        account: rec.account || "未设置账户",
        note: noteText,
        displayTitle: noteText || catName,
      };
    });

    // 账本成员统计
    const primaryColor = (this.data.appearance && this.data.appearance.primaryColor) || "#F8C91C";
    const membersList = Array.isArray(res.members)
      ? res.members
          .filter((m) => Number(m.amount || 0) > 0)
          .map((m, idx) => {
            const amt = Number(m.amount || 0);
            const rateVal = expenseSum > 0 ? Math.round((amt * 1000) / expenseSum) / 10 : Number(m.rate || 0);
            return {
              openid: m.openid || "",
              name: m.name || "成员",
              count: Number(m.recordCount || 0),
              amount: amt,
              amountFormatted: formatCompactYuan(amt),
              percent: `${rateVal.toFixed(1)}%`,
              color: idx === 0 ? primaryColor : ACCOUNT_PROGRESS_COLORS[(idx + 1) % ACCOUNT_PROGRESS_COLORS.length],
            };
          })
      : [];

    let familyPublicBanner = null;
    if (isSharedLedger && res.family && Array.isArray(res.family.consumers) && expenseSum > 0) {
      const publicAmt = res.family.consumers.reduce(
        (sum, c) => sum + Number(c.publicAmount || 0) + Number(c.multipleAmount || 0),
        0
      );
      if (publicAmt > 0) {
        familyPublicBanner = {
          pct: Math.round((publicAmt * 100) / expenseSum),
          amountText: maskMoney(publicAmt, hideAmounts, { compact: true }),
        };
      }
    }

    const existingPanel = this.data.panels[targetMode] || {};
    const expandAllCats = Boolean(existingPanel.expandAllCats);
    const expandAllTop = Boolean(existingPanel.expandAllTop);
    const visibleCategories = expandAllCats ? categoriesList : categoriesList.slice(0, 5);
    const visibleTopRecords = expandAllTop ? topRecordsList : topRecordsList.slice(0, 3);

    // 周度 7 日卡片条
    let weekDaysStrip = [];
    if (targetMode === "week") {
      const wInfo = getWeekRangeParts(period.anchor || today.dateText, today.dateText);
      const trendByKey = new Map((Array.isArray(res.trend) ? res.trend : []).map((t) => [String(t.key), t]));
      weekDaysStrip = wInfo.days.map((dayObj) => {
        const t = trendByKey.get(dayObj.date);
        const val = t
          ? type === "income"
            ? Number(t.income || 0)
            : type === "balance"
              ? Number(t.income || 0) - Number(t.expense || 0)
              : Number(t.expense || 0)
          : 0;
        let amountText = "";
        if (!dayObj.isFuture) {
          amountText = hideAmounts ? "••" : val.toFixed(2);
        }
        return { ...dayObj, val, amountText };
      });
    }

    // 月度：稳定的近 6 月窗口（切到窗口内历史月时不丢失末月柱子）+ 活跃天数
    let recent6Months = [];
    let selectedMonthKey = "";
    let recent6AvgFormatted = "¥0";
    let activeDayCount = 0;
    if (targetMode === "month") {
      selectedMonthKey = `${period.year}-${String(period.month).padStart(2, "0")}`;
      const rawMonths = (Array.isArray(res.recentMonths) ? res.recentMonths : []).map((m) => ({
        key: m.key,
        label: m.label,
        val: type === "income" ? Number(m.income || 0) : Number(m.expense || 0),
      }));

      if (!this._monthBarWindow || this._monthBarWindow.ledgerId !== ledgerId) {
        this._monthBarWindow = { ledgerId, expense: [], income: [] };
      }
      const prevWindow = this._monthBarWindow[type] || [];
      const rawByKey = new Map(rawMonths.map((item) => [item.key, item]));
      const inPrevWindow = prevWindow.some((item) => item.key === selectedMonthKey);

      if (inPrevWindow && prevWindow.length > 0) {
        recent6Months = prevWindow.map((item) => {
          const freshItem = rawByKey.get(item.key);
          return freshItem ? { ...item, val: freshItem.val } : item;
        });
      } else {
        recent6Months = rawMonths;
      }
      this._monthBarWindow[type] = recent6Months;

      const r6Sum = recent6Months.reduce((s, m) => s + m.val, 0);
      const r6Avg = recent6Months.length ? r6Sum / recent6Months.length : 0;
      recent6AvgFormatted = maskMoney(r6Avg, hideAmounts, { compact: true });

      const trendArr = Array.isArray(res.trend) ? res.trend : [];
      activeDayCount = trendArr.filter((t) =>
        type === "income" ? Number(t.income || 0) > 0 : Number(t.expense || 0) > 0
      ).length;
    }

    // 年度：选中月份气泡
    let selectedYearMonthIdx = existingPanel.selectedYearMonthIdx;
    let selectedYearBubble = null;
    if (targetMode === "year") {
      const rawTrend = Array.isArray(res.trend) ? res.trend : [];
      const peakIdx = findPeakMonthIndex(rawTrend, type);
      if (selectedYearMonthIdx === undefined || selectedYearMonthIdx < 0 || selectedYearMonthIdx >= rawTrend.length || !existingPanel.loaded) {
        selectedYearMonthIdx = peakIdx;
      }
      if (rawTrend.length > 0) {
        selectedYearBubble = this.buildYearBubble(rawTrend, selectedYearMonthIdx, peakIdx, period.year, type);
      }
    }

    const maxSingle = topRecordsList.length > 0 ? topRecordsList[0].amount : 0;
    const maxSingleFormatted = maskMoney(maxSingle, hideAmounts, { compact: true });
    const summaryTakeaway = buildSummaryTakeaway({
      mode: targetMode,
      type,
      overview,
      comparison: res.comparison,
      categoriesList,
      hideAmounts,
    });

    const totalFlow = incomeSum + expenseSum;
    const incomeRatioPct = totalFlow > 0 ? Math.round((incomeSum * 100) / totalFlow) : 50;
    const expenseRatioPct = totalFlow > 0 ? 100 - incomeRatioPct : 50;
    const balanceTakeaway =
      incomeSum > 0
        ? balanceNet >= 0
          ? `本期存下收入的 ${hideAmounts ? "••••" : savingsRate}，继续保持`
          : "本期支出超出收入，建议关注消费节奏"
        : "本期暂无收入记录";

    const topRecordsSummary = null;

    const anchor = this.getInsightAnchorFor(targetMode, period);
    const currentSyncRevision = Number(
      res.snapshotRevision || (this.data.currentLedger && this.data.currentLedger.syncRevision) || 0
    );
    const aiBriefKey = this.getAiBriefCacheKey(targetMode, period);
    const rawCachedAiBrief = targetMode !== "week" ? this.getAiBriefCache().get(aiBriefKey) || null : null;
    const cachedAiBrief = rawCachedAiBrief
      ? {
          ...rawCachedAiBrief,
          isStale: Boolean(
            rawCachedAiBrief.isStale ||
              (currentSyncRevision > 0 && Number(rawCachedAiBrief.syncRevision || 0) !== currentSyncRevision)
          ),
        }
      : null;
    const nextHasData = type === "balance" ? incomeSum > 0 || expenseSum > 0 : categoriesList.length > 0;
    const alreadyLoadedBrief = this._loadedAiBriefKeys && this._loadedAiBriefKeys[targetMode] === aiBriefKey;
    if (!this._latestAiBriefContexts) this._latestAiBriefContexts = {};
    if (targetMode !== "week") {
      this._latestAiBriefContexts[targetMode] = { ledgerId, mode: targetMode, anchor, type: "all" };
    }

    const panelState = {
      ...periodMeta,
      loaded: true,
      periodSwitching: false,
      anchors: getAnchorsFor(targetMode, type),
      activeAnchor: existingPanel.activeAnchor || (targetMode === "year" ? "sec-year-category" : "sec-month-summary"),
      scrollIntoViewId: "",
      totalAmount,
      totalCount,
      averageAmount: averageDisplay,
      averageLabel,
      isNegativeBalance,
      balanceSign,
      comparisonBadge,
      budgetPace,
      summaryTakeaway,
      activeDayCount,
      maxSingleFormatted,
      incomeTotal,
      expenseTotal,
      balanceTotal,
      savingsRate,
      incomeRatioPct,
      expenseRatioPct,
      balanceTakeaway,
      categoriesList,
      visibleCategories,
      compareEnabled: Boolean(existingPanel.compareEnabled),
      expandedCatKey: existingPanel.expandedCatKey || "",
      expandAllCats,
      hasData: nextHasData,
      topRecordsList,
      visibleTopRecords,
      expandAllTop,
      membersList,
      familyPublicBanner,
      pieCategories,
      pieSelectedIndex,
      selectedPieItem,
      hasPieData,
      weekDaysStrip,
      recent6Months,
      selectedMonthKey,
      recent6AvgFormatted,
      trendBars,
      trendAverageVal,
      trendAverageFormatted,
      selectedYearMonthIdx: selectedYearMonthIdx || 0,
      selectedYearBubble,
      aiBriefLoading: targetMode !== "week" && !alreadyLoadedBrief && !hideAmounts && !cachedAiBrief,
      aiBriefCanGenerate: targetMode !== "week" && alreadyLoadedBrief && Boolean(existingPanel.aiBriefCanGenerate),
      aiBriefGenerating: false,
      aiBriefError: "",
      aiBrief: cachedAiBrief,
      aiBriefTitle: this.getBriefTitle(cachedAiBrief),
      aiBriefAdvice: this.getBriefAdvice(cachedAiBrief),
    };

    this.setData(
      {
        loading: false,
        refreshing: false,
        loadError: false,
        isSharedLedger,
        isOwner,
        [`panels.${targetMode}`]: panelState,
      },
      () => {
        if (targetMode !== "week" && ledgerId && !hideAmounts && !alreadyLoadedBrief) {
          this.loadPersistedAiBrief({
            ledgerId,
            mode: targetMode,
            anchor,
            type: "all",
            cacheKey: aiBriefKey,
          });
        }
        this.clearPanelCanvases(targetMode);
        this.drawAllPanelCharts(targetMode);
      }
    );
  },

  buildYearBubble(rawTrend, selIdx, peakIdx, yearNum, type) {
    const item = rawTrend[selIdx];
    if (!item) return null;
    const val =
      type === "income"
        ? Number(item.income || 0)
        : type === "balance"
          ? Number(item.income || 0) - Number(item.expense || 0)
          : Number(item.expense || 0);
    const monthNum = Number(String(item.key || "").slice(5, 7)) || selIdx + 1;
    const count = Math.max(1, rawTrend.length);
    const rawLeft = count === 1 ? 50 : 8 + (selIdx / (count - 1)) * 84;
    const leftPct = Math.max(18, Math.min(82, Math.round(rawLeft)));
    const sign = val < 0 ? "-" : "";
    return {
      monthNum,
      leftPct,
      label: `${yearNum}年${monthNum}月 ${selIdx === peakIdx && val > 0 ? "最多" : "当月"}`,
      amountText: `${sign}¥${Math.abs(val).toFixed(2)}`,
    };
  },

  getChartThemeColors() {
    const appState = this.data.appearance || {};
    const dark = Boolean(this.data.darkMode);
    const type = this.data.type;
    const accentColor =
      type === "income"
        ? (appState.incomeColor || "#EF4444")
        : type === "balance"
          ? (appState.primaryColor || "#F8C91C")
          : (appState.expenseColor || "#22C55E");
    return {
      accentColor,
      surfaceColor: dark ? "#181C23" : "#FFFFFF",
      textPrimary: dark ? "#F3F4F6" : "#111827",
      textSecondary: dark ? "#94A3B8" : "#6B7280",
      textMuted: dark ? "#64748B" : "#9CA3AF",
      dividerColor: dark ? "#2A313D" : "#ECEEEF",
      lineColor: dark ? "#64748B" : "#9CA3AF",
    };
  },

  resolveCanvas(canvasId, cacheKey, callback) {
    if (!this._chartCanvasCache) this._chartCanvasCache = {};
    const cached = this._chartCanvasCache[cacheKey];
    if (cached && cached.canvas && cached.ctx && cached.width && cached.height) {
      callback(cached);
      return;
    }
    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    const query = typeof this.createSelectorQuery === "function"
      ? this.createSelectorQuery()
      : wx.createSelectorQuery().in(this);
    if (!query || typeof query.select !== "function") return;
    query
      .select(`#${canvasId}`)
      .fields({ node: true, size: true, rect: true })
      .exec((res) => {
        const target = res && res[0];
        if (!target || !target.node || !target.width || !target.height) return;
        const canvas = target.node;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        let dpr = 2;
        try {
          const info = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
          if (info && info.pixelRatio) dpr = info.pixelRatio;
        } catch (_) {}
        const width = target.width;
        const height = target.height;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        const entry = { canvas, ctx, width, height, dpr, left: target.left || 0, top: target.top || 0 };
        this._chartCanvasCache[cacheKey] = entry;
        callback(entry);
      });
  },

  drawAllPanelCharts(panelMode = this.data.mode) {
    this.drawBarChart(panelMode);
    if (this.data.type !== "balance") {
      this.drawDonutChart(panelMode);
    }
  },

  drawBarChart(panelMode = this.data.mode) {
    const panel = this.data.panels[panelMode];
    const res = this._panelAnalysisRes && this._panelAnalysisRes[panelMode];
    if (!panel || !res) return;
    const colors = this.getChartThemeColors();
    const type = this.data.type;
    const hideAmounts = Boolean(this.data.hideAmounts);

    this.resolveCanvas(`barChartCanvas-${panelMode}`, `bar:${panelMode}`, (entry) => {
      const { ctx, width, height, dpr } = entry;
      if (panelMode === "week") {
        const pickVal = (item) =>
          type === "income"
            ? Number(item.income || 0)
            : type === "balance"
              ? Math.max(0, Number(item.income || 0) - Number(item.expense || 0))
              : Number(item.expense || 0);
        const prevValues = (Array.isArray(res.previousTrend) ? res.previousTrend : []).map(pickVal);
        const curValues = (Array.isArray(res.trend) ? res.trend : []).map(pickVal);
        drawWeekDualBarChart({
          ctx,
          width,
          height,
          dpr,
          prevValues,
          curValues,
          accentColor: colors.accentColor,
          textSecondary: colors.textSecondary,
          dividerColor: colors.dividerColor,
        });
        return;
      }

      if (panelMode === "month") {
        const items = panel.recent6Months || [];
        if (!items.length) return;
        const drawn = drawMonthRecentBarChart({
          ctx,
          width,
          height,
          dpr,
          items,
          selectedKey: panel.selectedMonthKey || "",
          accentColor: colors.accentColor,
          textPrimary: colors.textPrimary,
          textSecondary: colors.textSecondary,
          dividerColor: colors.dividerColor,
          hideAmounts,
        });
        this._monthBarHitBoxes = drawn.hitBoxes || [];
        return;
      }

      // year
      const values = (panel.trendBars || []).map((b) => Number(b.value || 0));
      if (!values.length) return;
      const drawn = drawYearMonthlyBarChart({
        ctx,
        width,
        height,
        dpr,
        values,
        selectedIndex: panel.selectedYearMonthIdx || 0,
        avgVal: panel.trendAverageVal || 0,
        accentColor: colors.accentColor,
        textPrimary: colors.textPrimary,
        textMuted: colors.textMuted,
        dividerColor: colors.dividerColor,
      });
      this._yearBarStep = drawn.step || 0;
    });
  },

  drawDonutChart(panelMode = this.data.mode, { animateHalo = false } = {}) {
    const panel = this.data.panels[panelMode];
    if (!panel || !panel.hasPieData || !panel.pieCategories.length) return;
    const colors = this.getChartThemeColors();
    const hideAmounts = Boolean(this.data.hideAmounts);
    const selIdx = typeof panel.pieSelectedIndex === "number" ? panel.pieSelectedIndex : -1;
    const animEnabled = Boolean(
      animateHalo &&
      selIdx >= 0 &&
      this.data.appearance &&
      this.data.appearance.animationEnabled
    );

    this.resolveCanvas(`donutChartCanvas-${panelMode}`, `donut:${panelMode}`, (entry) => {
      const { canvas, ctx, width, height, dpr } = entry;
      const paint = (haloProgress) => {
        const geom = drawDonutCalloutChart({
          ctx,
          width,
          height,
          dpr,
          slices: panel.pieCategories,
          selectedIndex: selIdx,
          haloProgress,
          surfaceColor: colors.surfaceColor,
          textPrimary: colors.textPrimary,
          textSecondary: colors.textSecondary,
          lineColor: colors.lineColor,
          hideAmounts,
        });
        if (!this._donutGeomCache) this._donutGeomCache = {};
        this._donutGeomCache[panelMode] = { geom, entry };
      };

      if (!animEnabled || typeof canvas.requestAnimationFrame !== "function") {
        paint(1);
        return;
      }

      const start = Date.now();
      const duration = 160;
      const step = () => {
        if (this._unloaded || this._hidden) return;
        const t = Math.min(1, (Date.now() - start) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        paint(ease);
        if (t < 1) canvas.requestAnimationFrame(step);
      };
      canvas.requestAnimationFrame(step);
    });
  },

  extractTapPoint(e) {
    const touch = (e && e.changedTouches && e.changedTouches[0]) || (e && e.touches && e.touches[0]) || null;
    const x = e && e.detail && typeof e.detail.x === "number" ? e.detail.x : (touch ? touch.clientX : null);
    const y = e && e.detail && typeof e.detail.y === "number" ? e.detail.y : (touch ? touch.clientY : null);
    return { x, y };
  },

  queryCanvasRect(canvasId, cb) {
    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    const query = typeof this.createSelectorQuery === "function"
      ? this.createSelectorQuery()
      : wx.createSelectorQuery().in(this);
    if (!query || typeof query.select !== "function") return;
    query.select(`#${canvasId}`).boundingClientRect((rect) => {
      if (rect && rect.width && rect.height) cb(rect);
    }).exec();
  },

  onBarChartTap(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const { x: tapX } = this.extractTapPoint(e);
    if (tapX === null) return;

    this.queryCanvasRect(`barChartCanvas-${mode}`, (rect) => {
      const localX = tapX - rect.left;
      if (localX < 0 || localX > rect.width) return;

      if (mode === "month") {
        const items = (this.data.panels.month && this.data.panels.month.recent6Months) || [];
        if (!items.length) return;
        const step = rect.width / items.length;
        const idx = Math.max(0, Math.min(items.length - 1, Math.floor(localX / step)));
        const hit = items[idx];
        if (!hit || !hit.key) return;
        const m = /^(\d{4})-(\d{2})$/.exec(hit.key);
        if (!m) return;
        const nextY = Number(m[1]);
        const nextM = Number(m[2]);
        const curP = this.getPanelPeriod("month");
        if (nextY === curP.year && nextM === curP.month) return;
        if (typeof wx.vibrateShort === "function") {
          try { wx.vibrateShort({ type: "light" }); } catch (_) {}
        }
        this._savedYear = nextY;
        this._savedMonth = nextM;
        this.switchPeriod("month", nextY, nextM, "", { keepStructure: true });
        return;
      }

      if (mode === "year") {
        const res = this._panelAnalysisRes && this._panelAnalysisRes.year;
        const rawTrend = res && Array.isArray(res.trend) ? res.trend : [];
        if (!rawTrend.length) return;
        const step = rect.width / rawTrend.length;
        const idx = Math.max(0, Math.min(rawTrend.length - 1, Math.floor(localX / step)));
        const panel = this.data.panels.year;
        if (idx === panel.selectedYearMonthIdx) return;
        if (typeof wx.vibrateShort === "function") {
          try { wx.vibrateShort({ type: "light" }); } catch (_) {}
        }
        const peakIdx = findPeakMonthIndex(rawTrend, this.data.type);
        const bubble = this.buildYearBubble(rawTrend, idx, peakIdx, panel.currentYear, this.data.type);
        this.setData(
          {
            "panels.year.selectedYearMonthIdx": idx,
            "panels.year.selectedYearBubble": bubble,
          },
          () => {
            this.drawBarChart("year");
          }
        );
      }
    });
  },

  onYearBubbleDrillTap(e) {
    const monthNum = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.month);
    if (!monthNum || monthNum < 1 || monthNum > 12) return;
    const yearNum = this.data.panels.year.currentYear || this.getTodayParts().year;
    const clamped = this.clampPeriodToToday(yearNum, monthNum);
    this._savedYear = clamped.year;
    this._savedMonth = clamped.month;
    this.switchToMode("month", { year: clamped.year, month: clamped.month });
  },

  onDonutCanvasTap(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const { x: tapX, y: tapY } = this.extractTapPoint(e);
    const pack = this._donutGeomCache && this._donutGeomCache[mode];
    if (tapX === null || tapY === null || !pack || !pack.geom) return;

    this.queryCanvasRect(`donutChartCanvas-${mode}`, (rect) => {
      const localX = tapX - rect.left;
      const localY = tapY - rect.top;
      const idx = hitTestDonutSlice(localX, localY, pack.geom);
      if (idx < 0) return;
      const panel = this.data.panels[mode];
      const pieCategories = (panel && panel.pieCategories) || [];
      if (!pieCategories[idx]) return;
      const nextIdx = panel.pieSelectedIndex === idx ? -1 : idx;
      this.setData(
        {
          [`panels.${mode}.pieSelectedIndex`]: nextIdx,
          [`panels.${mode}.selectedPieItem`]: nextIdx >= 0 ? pieCategories[nextIdx] : null,
        },
        () => {
          this.drawDonutChart(mode, { animateHalo: nextIdx >= 0 });
        }
      );
    });
  },

  onToggleCompare(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const panel = this.data.panels[mode];
    if (!panel) return;
    this.setData({
      [`panels.${mode}.compareEnabled`]: !panel.compareEnabled,
    });
  },

  noop() {},

  formatSheetRecords(list, sortBy, categoryName, type) {
    const isIncome = type === "income";
    const sign = isIncome ? "+" : "-";
    const mapped = (Array.isArray(list) ? list : []).map((rec) => {
      const amt = Number(rec.amount || 0);
      const { iconKey, colorFamily, meta } = resolveAnalyticsCategoryMeta({
        name: rec.categoryName || categoryName,
        categoryIcon: rec.categoryIcon,
      });
      const dateStr = String(rec.date || "");
      const noteText = String(rec.note || "").trim();
      const catName = rec.categoryName || categoryName || meta.name || "其他";
      const formattedAbs = amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return {
        _id: rec._id || rec.id || `${dateStr}-${amt}-${noteText}`,
        date: dateStr,
        shortDate: dateStr.length >= 10 ? dateStr.slice(5) : dateStr,
        amount: amt,
        signedAmount: `${sign}${formattedAbs}`,
        categoryName: catName,
        icon: iconKey,
        colorFamily,
        iconPath: meta.iconPath || `/icons/category/${meta.icon || "category-other"}.svg`,
        account: rec.account || "未设置账户",
        note: noteText,
        displayTitle: noteText || catName,
      };
    });
    mapped.sort((a, b) => {
      if (sortBy === "date") {
        return String(b.date).localeCompare(String(a.date)) || b.amount - a.amount;
      }
      return b.amount - a.amount || String(b.date).localeCompare(String(a.date));
    });
    return mapped;
  },

  async onOpenCategorySheet(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const categoryName = ds.name || "";
    const categoryId = ds.categoryId || "";
    const totalAmount = ds.amount || "0.00";
    const totalCount = Number(ds.count || 0);
    if (!categoryName) return;

    const panel = this.data.panels[mode];
    const catItem = ((panel && panel.categoriesList) || []).find((c) => c.key === ds.key) || null;
    const type = this.data.type === "income" ? "income" : "expense";
    const sortBy = "amount";
    const initialRaw = catItem && Array.isArray(catItem.topRecords) ? catItem.topRecords : [];
    const seq = (this._catSheetSeq = (this._catSheetSeq || 0) + 1);

    if (this._catSheetCloseTimer) {
      clearTimeout(this._catSheetCloseTimer);
      this._catSheetCloseTimer = null;
    }

    this.setData(
      {
        catSheet: {
          visible: true,
          animOpen: false,
          mode,
          categoryName,
          categoryId,
          typeLabel: type === "income" ? "收入" : "支出",
          totalAmount,
          totalCount,
          sortBy,
          loading: totalCount > initialRaw.length || initialRaw.length === 0,
          rawRecords: initialRaw,
          records: this.formatSheetRecords(initialRaw, sortBy, categoryName, type),
          hasMore: false,
        },
      },
      () => {
        const triggerOpen = () => this.setData({ "catSheet.animOpen": true });
        if (typeof wx !== "undefined" && typeof wx.nextTick === "function") {
          wx.nextTick(triggerOpen);
        } else {
          setTimeout(triggerOpen, 16);
        }
      }
    );

    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    if (!ledgerId) return;
    const range = this._panelRanges && this._panelRanges[mode];
    const { year, month } = this.getPanelPeriod(mode);
    let start = range && range.start ? range.start : "";
    let end = range && range.end ? range.end : "";
    if (!start || !end) {
      if (mode === "month") {
        const nextY = month === 12 ? year + 1 : year;
        const nextM = month === 12 ? 1 : month + 1;
        start = `${year}-${String(month).padStart(2, "0")}-01`;
        end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
      } else if (mode === "year") {
        start = `${year}-01-01`;
        end = `${year + 1}-01-01`;
      }
    }

    try {
      const payload = { ledgerId, type, pageSize: 50 };
      if (start && end) {
        payload.start = start;
        payload.end = end;
      }
      if (categoryId) payload.categoryId = categoryId;
      if (categoryName) payload.categoryName = categoryName;
      const res = await callCloud("record/search", payload, { showError: false, timeoutMs: 8000 });
      if (this._unloaded || seq !== this._catSheetSeq || !this.data.catSheet.visible) return;
      const rows = (res && Array.isArray(res.records) ? res.records : initialRaw);
      this.setData({
        "catSheet.loading": false,
        "catSheet.rawRecords": rows,
        "catSheet.records": this.formatSheetRecords(rows, this.data.catSheet.sortBy, categoryName, type),
        "catSheet.hasMore": Boolean(res && res.hasMore),
      });
    } catch (_) {
      if (this._unloaded || seq !== this._catSheetSeq || !this.data.catSheet.visible) return;
      this.setData({ "catSheet.loading": false });
    }
  },

  onCloseCategorySheet() {
    this._catSheetSeq = (this._catSheetSeq || 0) + 1;
    if (this._catSheetCloseTimer) {
      clearTimeout(this._catSheetCloseTimer);
      this._catSheetCloseTimer = null;
    }
    this.setData({ "catSheet.animOpen": false });
    const animEnabled = !(this.data.appearance && this.data.appearance.animationEnabled === false);
    if (!animEnabled) {
      this.setData({ "catSheet.visible": false });
      return;
    }
    this._catSheetCloseTimer = setTimeout(() => {
      this._catSheetCloseTimer = null;
      if (!this._unloaded) {
        this.setData({ "catSheet.visible": false });
      }
    }, 240);
  },

  onToggleCatSheetSort() {
    const sheet = this.data.catSheet;
    if (!sheet || !sheet.visible) return;
    const nextSort = sheet.sortBy === "amount" ? "date" : "amount";
    const type = this.data.type === "income" ? "income" : "expense";
    this.setData({
      "catSheet.sortBy": nextSort,
      "catSheet.records": this.formatSheetRecords(sheet.rawRecords, nextSort, sheet.categoryName, type),
    });
  },

  onCatSheetRecordTap(e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    const item = (this.data.catSheet && this.data.catSheet.records || [])[idx];
    if (!item || !item._id) return;
    const ledger = this.data.currentLedger || {};
    navigateToRecordDetail({
      app,
      item: {
        ...item,
        type: this.data.type === "income" ? "income" : "expense",
      },
      ledgerId: ledger._id || "",
      ledgerName: ledger.name || "",
      ledgerType: ledger.type || "",
    });
  },

  onToggleExpandCats(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const panel = this.data.panels[mode];
    if (!panel) return;
    const next = !panel.expandAllCats;
    const list = panel.categoriesList || [];
    this.setData({
      [`panels.${mode}.expandAllCats`]: next,
      [`panels.${mode}.visibleCategories`]: next ? list : list.slice(0, 5),
    });
  },

  onToggleExpandTop(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const panel = this.data.panels[mode];
    if (!panel) return;
    const next = !panel.expandAllTop;
    const list = panel.topRecordsList || [];
    this.setData({
      [`panels.${mode}.expandAllTop`]: next,
      [`panels.${mode}.visibleTopRecords`]: next ? list : list.slice(0, 3),
    });
  },

  onTapAnchor(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const id = ds.id || "";
    const panel = this.data.panels[mode];
    if (!id || !panel) return;
    const idx =
      ds.index !== undefined
        ? Number(ds.index)
        : Math.max(0, (panel.anchors || []).findIndex((a) => a.id === id));
    const resetFirst = panel.scrollIntoViewId === id;
    this.setData(
      {
        [`panels.${mode}.activeAnchor`]: id,
        [`panels.${mode}.activeAnchorIndex`]: idx,
        [`panels.${mode}.scrollIntoViewId`]: resetFirst ? "" : id,
      },
      () => {
        if (resetFirst) {
          this.setData({ [`panels.${mode}.scrollIntoViewId`]: id });
        }
      }
    );
  },

  onWeekDayTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const date = ds.date || "";
    if (!date || ds.future) return;
    const { currentLedger, type } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const end = shiftDateYmd(date, 1);
    const queryParts = [
      ledgerId ? `ledgerId=${encodeURIComponent(ledgerId)}` : "",
      `type=${encodeURIComponent(type === "balance" ? "all" : type)}`,
      `start=${encodeURIComponent(date)}`,
      `end=${encodeURIComponent(end)}`,
      "autoFocus=0",
    ].filter(Boolean);
    wx.navigateTo({ url: `/pkg-record/record/search?${queryParts.join("&")}` });
  },

  onCategoryTopRecordTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (!ds.id) return;
    const ledger = this.data.currentLedger || {};
    navigateToRecordDetail({
      app,
      item: {
        _id: ds.id,
        amount: Number(ds.amount || 0),
        date: ds.date || "",
        categoryName: ds.cat || "",
        note: ds.note || "",
        account: ds.account || "",
        type: this.data.type === "income" ? "income" : "expense",
      },
      ledgerId: ledger._id || "",
      ledgerName: ledger.name || "",
      ledgerType: ledger.type || "",
    });
  },

  onCategoryClick(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const categoryName = ds.category || "";
    if (!categoryName || categoryName === "其余分类" || /^其余\d+类$/.test(categoryName)) return;
    const { currentLedger, type } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const { year, month } = this.getPanelPeriod(mode);
    const range = this._panelRanges && this._panelRanges[mode];

    let start = "";
    let end = "";
    if (range && range.start && range.end) {
      start = range.start;
      end = range.end;
    } else if (mode === "month") {
      const nextY = month === 12 ? year + 1 : year;
      const nextM = month === 12 ? 1 : month + 1;
      start = `${year}-${String(month).padStart(2, "0")}-01`;
      end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
    } else if (mode === "year") {
      start = `${year}-01-01`;
      end = `${year + 1}-01-01`;
    }

    const queryParts = [
      ledgerId ? `ledgerId=${encodeURIComponent(ledgerId)}` : "",
      `categoryName=${encodeURIComponent(categoryName)}`,
      `type=${encodeURIComponent(type === "balance" ? "expense" : type)}`,
      start ? `start=${encodeURIComponent(start)}` : "",
      end ? `end=${encodeURIComponent(end)}` : "",
      "autoFocus=0",
    ].filter(Boolean);

    wx.navigateTo({
      url: `/pkg-record/record/search?${queryParts.join("&")}`,
    });
  },

  onTopRecordClick(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const idx = Number(ds.index);
    const panel = this.data.panels[mode];
    const item = ((panel && panel.topRecordsList) || [])[idx];
    if (!item || !item._id) return;
    const ledger = this.data.currentLedger || {};
    navigateToRecordDetail({
      app,
      item: {
        ...item,
        type: this.data.type === "income" ? "income" : "expense",
      },
      ledgerId: item.ledgerId || ledger._id || "",
      ledgerName: ledger.name || "",
      ledgerType: ledger.type || "",
    });
  },

  onMemberClick(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const { currentLedger, type } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const { year, month } = this.getPanelPeriod(mode);
    const range = this._panelRanges && this._panelRanges[mode];
    let start = "";
    let end = "";
    if (range && range.start && range.end) {
      start = range.start;
      end = range.end;
    } else if (mode === "month") {
      const nextY = month === 12 ? year + 1 : year;
      const nextM = month === 12 ? 1 : month + 1;
      start = `${year}-${String(month).padStart(2, "0")}-01`;
      end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
    } else if (mode === "year") {
      start = `${year}-01-01`;
      end = `${year + 1}-01-01`;
    }
    const queryParts = [
      ledgerId ? `ledgerId=${encodeURIComponent(ledgerId)}` : "",
      `type=${encodeURIComponent(type === "balance" ? "expense" : type)}`,
      start ? `start=${encodeURIComponent(start)}` : "",
      end ? `end=${encodeURIComponent(end)}` : "",
      "autoFocus=0",
    ].filter(Boolean);
    wx.navigateTo({
      url: `/pkg-record/record/search?${queryParts.join("&")}`,
    });
  },

  onOpenBudget() {
    if (!this.data.isOwner) return;
    wx.navigateTo({ url: "/pkg-ledger/budget/budget" });
  },

  onOpenCalendar() {
    wx.navigateTo({ url: "/pkg-record/calendar/calendar" });
  },

  retryAnalysis() {
    this.loadAnalysisData({ mode: this.data.mode });
  },

  async loadPersistedAiBrief({ ledgerId, mode, anchor, type, cacheKey }) {
    if (!ledgerId || !cacheKey || mode === "week" || this.data.hideAmounts || this._hidden) return;
    if (!this._briefPollTimers) this._briefPollTimers = {};
    if (!this._aiBriefRequestIds) this._aiBriefRequestIds = {};
    clearTimeout(this._briefPollTimers[mode]);
    const reqId = (this._aiBriefRequestIds[mode] = (this._aiBriefRequestIds[mode] || 0) + 1);
    const hasBrief = Boolean(this.data.panels[mode] && this.data.panels[mode].aiBrief);
    if (!hasBrief) {
      this.setData({ [`panels.${mode}.aiBriefLoading`]: true, [`panels.${mode}.aiBriefError`]: "" });
    }
    try {
      const res = await callCloud(
        "ai/analysis/insight/get",
        { ledgerId, mode, anchor, type, schemaVersion: 2 },
        { showError: false, timeoutMs: 8000 }
      );
      if (this._unloaded || this._hidden || this.data.hideAmounts || reqId !== this._aiBriefRequestIds[mode] || this.getAiBriefCacheKey(mode) !== cacheKey) {
        return;
      }
      const patch = {
        [`panels.${mode}.aiBriefCanGenerate`]: Boolean(res && res.canGenerate),
        [`panels.${mode}.aiBriefLoading`]: false,
        [`panels.${mode}.aiBriefGenerating`]: Boolean(res && res.generating),
        [`panels.${mode}.aiBriefError`]: "",
      };
      if (res && res.generating) {
        this._briefPollTimers[mode] = setTimeout(() => {
          if (!this._hidden && this.getAiBriefCacheKey(mode) === cacheKey && !this.data.hideAmounts) {
            this.loadPersistedAiBrief({ ledgerId, mode, anchor, type, cacheKey });
          }
        }, 2500);
      }
      const insight = res && res.insight ? res.insight : null;
      if (!this._loadedAiBriefKeys) this._loadedAiBriefKeys = {};
      this._loadedAiBriefKeys[mode] = cacheKey;
      if (insight) {
        this.getAiBriefCache().set(cacheKey, insight);
        if (this.getAiBriefCache().size > 24) this.getAiBriefCache().delete(this.getAiBriefCache().keys().next().value);
        patch[`panels.${mode}.aiBrief`] = insight;
        patch[`panels.${mode}.aiBriefTitle`] = this.getBriefTitle(insight);
        patch[`panels.${mode}.aiBriefAdvice`] = this.getBriefAdvice(insight);
      } else {
        this.getAiBriefCache().delete(cacheKey);
        patch[`panels.${mode}.aiBrief`] = null;
        patch[`panels.${mode}.aiBriefTitle`] = "";
        patch[`panels.${mode}.aiBriefAdvice`] = "";
      }
      this.setData(patch);
    } catch (error) {
      if (!this._unloaded && !this._hidden && !this.data.hideAmounts &&
        reqId === this._aiBriefRequestIds[mode] && this.getAiBriefCacheKey(mode) === cacheKey) {
        const denied = ["NO_LEDGER_ACCESS", "LEDGER_NOT_FOUND", "LEDGER_DELETION_IN_PROGRESS"];
        const patch = {
          [`panels.${mode}.aiBriefLoading`]: false,
          [`panels.${mode}.aiBriefError`]: "简报读取失败",
          [`panels.${mode}.aiBriefCanGenerate`]: false,
        };
        if (denied.includes(error.code) || denied.includes(error.message)) {
          this.getAiBriefCache().delete(cacheKey);
          patch[`panels.${mode}.aiBrief`] = null;
          patch[`panels.${mode}.aiBriefTitle`] = "";
        }
        if (this._loadedAiBriefKeys) this._loadedAiBriefKeys[mode] = "";
        this.setData(patch);
      }
    }
  },

  getBriefTitle(brief) {
    if (!brief) return "";
    const report = brief.topicReport;
    if (!report) return brief.headline || "";
    if (report.topics && report.topics.length) {
      return report.headline || brief.headline || report.topics[0].title || "";
    }
    return report.status === "quiet" ? "暂未发现值得处理的变化" : "本期记录较少，多记几笔后再来生成";
  },

  getBriefAdvice(brief) {
    if (!brief) return "";
    const report = brief.topicReport;
    if (report) {
      if (!Array.isArray(report.topics) || !report.topics.length) {
        return "";
      }
      if (report.cardSummary) return report.cardSummary;
      const first = report.topics[0];
      if (first && (first.advice || first.explanation)) {
        return first.advice || first.explanation;
      }
    }
    if (brief.summary) return brief.summary;
    if (Array.isArray(brief.suggestions) && brief.suggestions.length) {
      return brief.suggestions.slice(0, 2).join("；");
    }
    return "";
  },

  retryAiBriefRead(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const ctx = this._latestAiBriefContexts && this._latestAiBriefContexts[mode];
    if (ctx) {
      this.loadPersistedAiBrief({ ...ctx, cacheKey: this.getAiBriefCacheKey(mode) });
    }
  },

  showBriefRateLimitModal(code) {
    if (code === "BRIEF_RATE_LIMITED_DAY") {
      this.setData({
        rateLimitModal: {
          visible: true,
          title: "今日简报次数已采满",
          content: "今天已为你生成 100 次财务简报啦！蜜记小蜜蜂明天继续陪你一起精打细算～",
          confirmText: "明天再来",
        },
      });
      return;
    }
    this.setData({
      rateLimitModal: {
        visible: true,
        title: "小蜜蜂采蜜太勤快啦",
        content: "1 分钟内最多可生成 5 次财务简报，让小蜜蜂歇口气，稍等片刻再来整理账本吧～",
        confirmText: "知道了",
      },
    });
  },

  onCloseRateLimitModal() {
    this.setData({ "rateLimitModal.visible": false });
  },

  async onRegenerateAiBrief(e) {
    if (this.data.hideAmounts) return;
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    if (mode === "week") return;
    const panel = this.data.panels[mode];
    if (!panel || !panel.aiBriefCanGenerate || panel.aiBriefGenerating) return;
    const context = this._latestAiBriefContexts && this._latestAiBriefContexts[mode];
    const ledger = app.globalData.currentLedger;
    if (!context || !ledger || context.ledgerId !== ledger._id ||
      context.anchor !== this.getCurrentInsightAnchor(mode)) return;

    const cacheKey = this.getAiBriefCacheKey(mode);
    if (!this._aiBriefRequestIds) this._aiBriefRequestIds = {};
    const reqId = (this._aiBriefRequestIds[mode] = (this._aiBriefRequestIds[mode] || 0) + 1);
    this.setData({
      [`panels.${mode}.aiBriefGenerating`]: true,
      [`panels.${mode}.aiBriefError`]: "",
    });

    try {
      const tone = (this.data.appearance && this.data.appearance.briefTone) || "gentle";
      const insight = await callCloud(
        "ai/analysis/insight",
        {
          ledgerId: context.ledgerId,
          mode,
          anchor: context.anchor,
          type: "all",
          schemaVersion: 2,
          topicVersion: 1,
          force: true,
          tone,
        },
        { showError: false, timeoutMs: mode === "year" ? 28000 : 20000 }
      );
      if (this._unloaded || this._hidden || this.data.hideAmounts ||
        reqId !== this._aiBriefRequestIds[mode] || this.getAiBriefCacheKey(mode) !== cacheKey) {
        return;
      }
      if (!this._loadedAiBriefKeys) this._loadedAiBriefKeys = {};
      this._loadedAiBriefKeys[mode] = cacheKey;
      if (insight) {
        this.getAiBriefCache().set(cacheKey, insight);
        if (this.getAiBriefCache().size > 24) this.getAiBriefCache().delete(this.getAiBriefCache().keys().next().value);
        this.setData({
          [`panels.${mode}.aiBrief`]: insight,
          [`panels.${mode}.aiBriefTitle`]: this.getBriefTitle(insight),
          [`panels.${mode}.aiBriefAdvice`]: this.getBriefAdvice(insight),
          [`panels.${mode}.aiBriefGenerating`]: false,
          [`panels.${mode}.aiBriefError`]: "",
        });
      } else {
        this.setData({ [`panels.${mode}.aiBriefGenerating`]: false });
      }
    } catch (error) {
      if (this._unloaded || this._hidden || this.data.hideAmounts ||
        reqId !== this._aiBriefRequestIds[mode] || this.getAiBriefCacheKey(mode) !== cacheKey) {
        return;
      }
      this.setData({ [`panels.${mode}.aiBriefGenerating`]: false });
      const code = (error && error.code) || "";
      if (code === "BRIEF_RATE_LIMITED_MINUTE" || code === "BRIEF_RATE_LIMITED_DAY") {
        this.showBriefRateLimitModal(code);
        return;
      }
      if (code === "BRIEF_GENERATING") {
        this.loadPersistedAiBrief({ ...context, cacheKey });
        return;
      }
      if (wx.showToast) {
        wx.showToast({ title: "简报生成失败，请稍后重试", icon: "none" });
      }
    }
  },

  onOpenAiBrief(e) {
    if (this.data.hideAmounts || this._openingBrief) return;
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    if (mode === "week") return;
    const panel = this.data.panels[mode];
    if (!panel || (!panel.aiBrief && !panel.aiBriefCanGenerate)) return;
    const context = this._latestAiBriefContexts && this._latestAiBriefContexts[mode];
    const ledger = app.globalData.currentLedger;
    if (!context || !ledger || context.ledgerId !== ledger._id ||
      context.anchor !== this.getCurrentInsightAnchor(mode)) return;

    if (app.globalData) {
      app.globalData.pendingBriefSnapshot = {
        ledgerId: context.ledgerId,
        mode: context.mode,
        anchor: context.anchor,
        insight: panel.aiBrief || null,
        canGenerate: Boolean(panel.aiBriefCanGenerate),
        capturedAt: Date.now(),
      };
    }

    const queryParts = ["ledgerId", "mode", "anchor"].map((key) => `${key}=${encodeURIComponent(context[key])}`);
    if (!panel.aiBrief && panel.aiBriefCanGenerate) {
      queryParts.push("autoGenerate=1");
    }
    const query = queryParts.join("&");
    this._openingBrief = true;
    wx.navigateTo({
      url: `/pkg-report/report/financial_brief?${query}`,
      complete: () => { this._openingBrief = false; },
      fail: () => wx.showToast({ title: "暂时无法打开财务简报", icon: "none" }),
    });
  },

  async onPullDownRefresh() {
    const activeMode = this.data.mode;
    this.setData({ refreshing: true });
    this.invalidateCache(this.data.currentLedger ? this.data.currentLedger._id : undefined);
    await this.loadAnalysisData({ mode: activeMode, silent: false });
  },
});
