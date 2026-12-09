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
  buildTopRecordsSummary,
  buildTrendSeries,
} = require("../../utils/analytics-insights");

const PANEL_MODES = ["month", "year", "all"];
const ACCOUNT_PROGRESS_COLORS = ["#22C55E", "#3B82F6", "#F59E0B", "#8B5CF6", "#EC4899", "#64748B"];
const PLACEHOLDER_CATEGORY_ICONS = new Set(["price-tag-3-line", "more-2-line"]);
const MAX_PIE_SLICES = 6;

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
  if (type === "income") return 1;
  if (type === "balance") return 2;
  return 0;
}

function createEmptyPanelState(mode, year, month) {
  const displayPeriod = mode === "year" ? `${year}年` : mode === "all" ? "全部历史" : `${year}年${month}月`;
  const pickerValue = mode === "year" ? String(year) : `${year}-${String(month).padStart(2, "0")}`;
  return {
    loaded: false,
    periodSwitching: false,
    currentYear: year,
    currentMonth: month,
    displayPeriod,
    pickerValue,
    isCurrentPeriod: mode !== "all",
    canGoNext: false,
    showBackToCurrent: false,
    backToCurrentLabel: mode === "year" ? "今年" : "本月",
    allRangeLabel: "全部历史",
    totalAmount: "0.00",
    totalCount: 0,
    averageAmount: "0.00",
    averageLabel: "日均支出",
    isNegativeBalance: false,
    balanceSign: "",
    comparisonBadge: { show: false, text: "", tone: "neutral" },
    budgetPace: { show: false },
    incomeTotal: "0.00",
    expenseTotal: "0.00",
    balanceTotal: "0.00",
    savingsRate: "0.0%",
    incomeRatioPct: 50,
    expenseRatioPct: 50,
    balanceTakeaway: "",
    topRecordsSummary: null,
    categoriesList: [],
    hasData: false,
    topRecordsList: [],
    accountsList: [],
    membersList: [],
    familyPublicBanner: null,
    pieCategories: [],
    pieSelectedIndex: 0,
    selectedPieItem: null,
    pieGradientStyle: "",
    hasPieData: false,
    trendXLabels: [],
    trendGranularityLabel: "",
    trendBars: [],
    trendSelectedIndex: 0,
    selectedTrendPoint: null,
    trendAverageVal: 0,
    trendAverageFormatted: "0.00",
    maxTrendVal: 1,
    aiBriefLoading: false,
    aiBriefCanGenerate: false,
    aiBriefGenerating: false,
    aiBriefError: "",
    aiBrief: null,
    aiBriefTitle: "",
  };
}

const initNow = new Date();
const INIT_YEAR = initNow.getFullYear();
const INIT_MONTH = initNow.getMonth() + 1;

Page({
  data: {
    panelModes: PANEL_MODES,
    currentLedger: null,
    hideAmounts: false,
    mode: "month", // "month" | "year" | "all"
    modeIndex: 0,
    type: "expense", // "expense" | "income" | "balance"
    typeIndex: 0,
    currentYear: INIT_YEAR,
    currentMonth: INIT_MONTH,
    maxPickerDate: `${INIT_YEAR}-${String(INIT_MONTH).padStart(2, "0")}-${String(initNow.getDate()).padStart(2, "0")}`,
    loading: true,
    refreshing: false,
    loadError: false,
    isSharedLedger: false,
    isOwner: false,
    dimTab: "category",
    dimIndex: 0,
    dimTabs: [
      { id: "category", label: "分类" },
      { id: "account", label: "账户" },
    ],
    rateLimitModal: {
      visible: false,
      title: "",
      content: "",
      confirmText: "知道了",
    },
    panels: {
      month: createEmptyPanelState("month", INIT_YEAR, INIT_MONTH),
      year: createEmptyPanelState("year", INIT_YEAR, INIT_MONTH),
      all: createEmptyPanelState("all", INIT_YEAR, INIT_MONTH),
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

  getPanelPeriod(mode = this.data.mode) {
    if (!this._panelPeriods) {
      const today = this.getTodayParts();
      this._panelPeriods = {
        month: { year: today.year, month: today.month },
        year: { year: today.year, month: today.month },
        all: { year: today.year, month: today.month },
      };
    }
    return this._panelPeriods[mode] || this._panelPeriods.month;
  },

  getInsightAnchorFor(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    if (mode === "year") return String(period.year);
    if (mode === "all") return "all";
    return `${period.year}-${String(period.month).padStart(2, "0")}`;
  },

  getCurrentInsightAnchor(mode = this.data.mode) {
    return this.getInsightAnchorFor(mode, this.getPanelPeriod(mode));
  },

  getCacheKey(mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    const openid = app.globalData.openid || "";
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const anchor = this.getInsightAnchorFor(mode, period);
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
    if (this.data.currentLedger && this.data.currentLedger.syncRevision && entry.syncRevision !== undefined && entry.syncRevision !== this.data.currentLedger.syncRevision) {
      cache.delete(key);
      return null;
    }
    const monthStr = `${period.year}-${String(period.month).padStart(2, "0")}`;
    const staleTimeMs = getPeriodStaleTimeMs({ mode, month: monthStr, year: period.year });
    const fresh = Boolean(entry.timestamp && Date.now() - entry.timestamp <= staleTimeMs);
    return { res: entry.res, fresh, entry };
  },

  setCachedAnalysis(res, mode = this.data.mode, period = this.getPanelPeriod(mode)) {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey(mode, period);
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    if (cache.has(key)) {
      cache.delete(key);
    }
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
    this._panelAnalysisRes = { month: null, year: null, all: null };
    this._loadedAiBriefKeys = {};
    this._latestAiBriefContexts = {};
    const cache = this.getAnalysisCache();
    if (!ledgerId) {
      cache.clear();
      if (this._aiBriefCache) this._aiBriefCache.clear();
      return;
    }
    for (const [key, value] of cache.entries()) {
      if (value.ledgerId === ledgerId) {
        cache.delete(key);
      }
    }
    if (this._aiBriefCache) {
      for (const key of this._aiBriefCache.keys()) {
        if (key.includes(`:${ledgerId}:`)) {
          this._aiBriefCache.delete(key);
        }
      }
    }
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

  clampPeriodToToday(year, month) {
    const today = this.getTodayParts();
    const safeYear = Number(year) || today.year;
    const safeMonth = Math.max(1, Math.min(12, Number(month) || today.month));
    if (safeYear > today.year || (safeYear === today.year && safeMonth > today.month)) {
      return { year: today.year, month: today.month };
    }
    return { year: safeYear, month: safeMonth };
  },

  formatAllRangeLabel(recordRange) {
    if (!recordRange || !recordRange.start || !recordRange.end) return "全部历史";
    const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(recordRange.start));
    const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(recordRange.end));
    if (!startMatch || !endMatch) return "全部历史";
    const startMs = Date.UTC(Number(startMatch[1]), Number(startMatch[2]) - 1, Number(startMatch[3]));
    const endExclusiveMs = Date.UTC(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
    const endInclusiveDate = new Date(endExclusiveMs > startMs ? endExclusiveMs - 86400000 : startMs);
    const startYM = `${startMatch[1]}.${startMatch[2]}`;
    const endYM = `${endInclusiveDate.getUTCFullYear()}.${String(endInclusiveDate.getUTCMonth() + 1).padStart(2, "0")}`;
    return startYM === endYM ? `全部 · ${startYM}` : `全部 · ${startYM}–${endYM}`;
  },

  getPeriodMeta(mode, year, month) {
    const today = this.getTodayParts();
    let displayPeriod = "全部历史";
    if (mode === "month") displayPeriod = `${year}年${month}月`;
    else if (mode === "year") displayPeriod = `${year}年`;

    const pickerValue = mode === "year" ? String(year) : `${year}-${String(month).padStart(2, "0")}`;
    const isCurrentPeriod =
      mode === "month"
        ? year === today.year && month === today.month
        : mode === "year"
          ? year === today.year
          : false;
    const canGoNext =
      mode === "month"
        ? year < today.year || (year === today.year && month < today.month)
        : mode === "year"
          ? year < today.year
          : false;
    return {
      currentYear: year,
      currentMonth: month,
      displayPeriod,
      pickerValue,
      isCurrentPeriod,
      canGoNext,
      showBackToCurrent: mode !== "all" && !isCurrentPeriod,
      backToCurrentLabel: mode === "year" ? "今年" : "本月",
    };
  },

  onLoad() {
    this._skipNextOnShow = true;
    const today = this.getTodayParts();
    this._savedYear = today.year;
    this._savedMonth = today.month;
    this._panelPeriods = {
      month: { year: today.year, month: today.month },
      year: { year: today.year, month: today.month },
      all: { year: today.year, month: today.month },
    };
    this._panelAnalysisRes = { month: null, year: null, all: null };
    this._panelRanges = { month: null, year: null, all: null };
    this._analysisSeqByMode = {};
    this._aiBriefRequestIds = {};
    this._loadedAiBriefKeys = {};
    this._latestAiBriefContexts = {};
    this._briefPollTimers = {};
    this._trendCanvasCache = {};
    this._prevTrendValues = {};
    this._trendAnimFrames = {};

    this.setData({
      currentYear: today.year,
      currentMonth: today.month,
      maxPickerDate: today.dateText,
      hideAmounts: readPrivacySetting(),
    });

    this._unsubscribeBriefPrivacy = app.subscribeHideAmounts((hidden) => {
      Object.values(this._briefPollTimers || {}).forEach((t) => clearTimeout(t));
      this._briefPollTimers = {};
      this._aiBriefRequestIds = { month: Date.now(), year: Date.now(), all: Date.now() };
      const patch = { hideAmounts: hidden };
      PANEL_MODES.forEach((m) => {
        patch[`panels.${m}.aiBriefLoading`] = false;
        patch[`panels.${m}.aiBriefGenerating`] = false;
      });
      this.setData(patch);
      if (!hidden && !this._hidden) {
        const activeMode = this.data.mode;
        const ctx = this._latestAiBriefContexts && this._latestAiBriefContexts[activeMode];
        if (ctx) {
          this.loadPersistedAiBrief({ ...ctx, cacheKey: this.getAiBriefCacheKey(activeMode) });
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
            if (res) {
              this.renderAnalysisData(res, this.data.type, m);
            }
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
        if (isLedgerChanged) patch[`panels.${m}.allRangeLabel`] = "全部历史";
      });
    }

    this._lastDashboardRevision = currentDashRev;
    this._lastSyncRevision = currentLedger ? currentLedger.syncRevision : null;
    this._lastLedgerId = ledgerId;

    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }

    // 仅当详情页实际触发过生成/更新时才在返回洞察页时刷新对应简报
    const updatedCtx = app.globalData && app.globalData.briefUpdatedContext;
    if (updatedCtx && updatedCtx.ledgerId === ledgerId) {
      app.globalData.briefUpdatedContext = null;
      const uMode = updatedCtx.mode;
      if (PANEL_MODES.includes(uMode)) {
        this._loadedAiBriefKeys[uMode] = "";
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
    Object.keys(this._trendAnimFrames || {}).forEach((m) => this.cancelTrendAnim(m));
    this.cancelAdjacentPrefetch();
    this._analysisSeqByMode = { month: Date.now(), year: Date.now(), all: Date.now() };
    this._aiBriefRequestIds = { month: Date.now(), year: Date.now(), all: Date.now() };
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
    Object.keys(this._trendAnimFrames || {}).forEach((m) => this.cancelTrendAnim(m));
    this.cancelAdjacentPrefetch();
    this._analysisSeqByMode = { month: Date.now(), year: Date.now(), all: Date.now() };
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

  /**
   * 静默预取：在月视图停留后预取「上一个月」及「当年」数据，让高频切换直接命中缓存 (L0)
   */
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
    const cache = this.getAnalysisCache();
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

  clearPanelCanvas(panelMode) {
    const cached = this._trendCanvasCache && this._trendCanvasCache[panelMode];
    if (cached && cached.ctx && cached.width && cached.height) {
      cached.ctx.clearRect(0, 0, cached.width, cached.height);
    }
  },

  cancelTrendAnim(panelMode) {
    const id = this._trendAnimFrames && this._trendAnimFrames[panelMode];
    const cached = this._trendCanvasCache && this._trendCanvasCache[panelMode];
    if (id && cached && cached.canvas && typeof cached.canvas.cancelAnimationFrame === "function") {
      cached.canvas.cancelAnimationFrame(id);
    }
    if (this._trendAnimFrames) this._trendAnimFrames[panelMode] = null;
  },

  /**
   * 切换指定面板的时间范围（点击 < / > / 日期选择器 / 回到当前期）
   */
  switchPeriod(targetMode, nextYear, nextMonth) {
    const period = this.getPanelPeriod(targetMode);
    period.year = nextYear;
    period.month = nextMonth;
    const meta = this.getPeriodMeta(targetMode, nextYear, nextMonth);
    const cachedEntry = this.getCachedAnalysisEntry(targetMode, period);

    const patch = {
      ...(targetMode === this.data.mode ? { currentYear: nextYear, currentMonth: nextMonth } : {}),
      [`panels.${targetMode}.currentYear`]: meta.currentYear,
      [`panels.${targetMode}.currentMonth`]: meta.currentMonth,
      [`panels.${targetMode}.displayPeriod`]: meta.displayPeriod,
      [`panels.${targetMode}.pickerValue`]: meta.pickerValue,
      [`panels.${targetMode}.isCurrentPeriod`]: meta.isCurrentPeriod,
      [`panels.${targetMode}.canGoNext`]: meta.canGoNext,
      [`panels.${targetMode}.showBackToCurrent`]: meta.showBackToCurrent,
      [`panels.${targetMode}.backToCurrentLabel`]: meta.backToCurrentLabel,
      [`panels.${targetMode}.pieSelectedIndex`]: 0,
    };

    if (cachedEntry && cachedEntry.res) {
      this._panelAnalysisRes[targetMode] = cachedEntry.res;
      this.setData(patch, () => {
        this.renderAnalysisData(cachedEntry.res, this.data.type, targetMode);
        if (!cachedEntry.fresh) {
          this.loadAnalysisData({ mode: targetMode, silent: true });
        }
      });
    } else {
      // 未命中缓存：立即切入局部骨架，绝不残留上一周期数据或旧 Canvas
      patch[`panels.${targetMode}.periodSwitching`] = true;
      this.clearPanelCanvas(targetMode);
      this.setData(patch, () => {
        this.loadAnalysisData({ mode: targetMode, silent: false });
      });
    }
  },

  /**
   * 切换顶部「月 / 年 / 全部」维度
   */
  switchToMode(mode) {
    if (!PANEL_MODES.includes(mode) || mode === this.data.mode) return;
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

    if (mode === "month") {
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
      this.switchPeriod(mode, nextYear, nextMonth);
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

  /**
   * 切换类型 (支出 / 收入 / 结余)
   */
  applyTypeSwitch(type) {
    if (!["expense", "income", "balance"].includes(type) || type === this.data.type) return;
    const typeIndex = getTypeIndex(type);
    const patch = { type, typeIndex };
    PANEL_MODES.forEach((m) => {
      patch[`panels.${m}.pieSelectedIndex`] = 0;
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

  onSelectIncome() {
    this.applyTypeSwitch("income");
  },

  onSelectExpense() {
    this.applyTypeSwitch("expense");
  },

  onPrevPeriod(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const { year, month } = this.getPanelPeriod(mode);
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
    const { year, month } = this.getPanelPeriod(mode);
    const today = this.getTodayParts();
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
    if (!value || mode === "all") return;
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
    if (mode === "all") return;
    const today = this.getTodayParts();
    this._savedYear = today.year;
    this._savedMonth = today.month;
    this.switchPeriod(mode, today.year, today.month);
  },

  onSelectPieSlice(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const index = Number(ds.index);
    const panel = this.data.panels[mode];
    const pieCategories = (panel && panel.pieCategories) || [];
    if (index >= 0 && index < pieCategories.length) {
      this.setData({
        [`panels.${mode}.pieSelectedIndex`]: index,
        [`panels.${mode}.selectedPieItem`]: pieCategories[index],
      });
    }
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

  /**
   * 加载分析数据 (按面板隔离请求序号，无延迟立即展示局部骨架防残存)
   */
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
        curP.year === period.year &&
        curP.month === period.month
      );
    };

    const hasAnyPanel = PANEL_MODES.some((m) => Boolean(this._panelAnalysisRes && this._panelAnalysisRes[m]));
    if (!silent) {
      if (hasAnyPanel) {
        this.clearPanelCanvas(targetMode);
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
          anchor: targetMode === "all" ? undefined : anchor,
          analysisView: true,
          analysisType: "expense",
          ...(targetMode === "all" ? { autoTrend: true } : {}),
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

  /**
   * 将分析响应渲染至指定面板状态
   */
  renderAnalysisData(res, type, targetMode = this.data.mode) {
    if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
      throw new Error("统计数据不可用");
    }
    const overview = res.overview || {};
    const dashboard = (res && res.dashboard) || {};
    const period = this.getPanelPeriod(targetMode);
    const periodMeta = this.getPeriodMeta(targetMode, period.year, period.month);

    const rawExpenseCategories = (res && res.categories) || (dashboard.type === "expense" ? dashboard.categories : []) || [];
    const rawIncomeCategories = (res && res.incomeCategories) || (dashboard.type === "income" ? dashboard.categories : []) || [];

    let expenseSum = 0;
    let expenseRecordCount = 0;
    if (overview.expense !== undefined && overview.expense !== null) {
      expenseSum = Number(overview.expense);
    } else if (res && res.expense !== undefined) {
      expenseSum = Number(res.expense);
    } else {
      rawExpenseCategories.forEach((item) => {
        expenseSum += Number(item.amount || 0);
        expenseRecordCount += Number(item.count || item.recordCount || 1);
      });
    }
    if (overview.expenseCount !== undefined) {
      expenseRecordCount = Number(overview.expenseCount);
    } else if (res && res.expenseCount !== undefined) {
      expenseRecordCount = Number(res.expenseCount);
    }

    let incomeSum = 0;
    let incomeRecordCount = 0;
    if (overview.income !== undefined && overview.income !== null) {
      incomeSum = Number(overview.income);
    } else if (res && res.income !== undefined) {
      incomeSum = Number(res.income);
    } else {
      rawIncomeCategories.forEach((item) => {
        incomeSum += Number(item.amount || 0);
        incomeRecordCount += Number(item.count || item.recordCount || 1);
      });
    }
    if (overview.incomeCount !== undefined) {
      incomeRecordCount = Number(overview.incomeCount);
    } else if (res && res.incomeCount !== undefined) {
      incomeRecordCount = Number(res.incomeCount);
    } else if (overview.recordCount !== undefined) {
      incomeRecordCount = Math.max(0, Number(overview.recordCount) - expenseRecordCount);
    }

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

    let averageAmount = "0.00";
    let averageLabel = "";
    if (type === "expense") {
      averageLabel = targetMode === "month" ? "日均支出" : targetMode === "year" ? "月均支出" : "笔均支出";
    } else if (type === "income") {
      averageLabel = targetMode === "month" ? "日均收入" : targetMode === "year" ? "月均收入" : "笔均收入";
    } else {
      averageLabel = targetMode === "month" ? "日均结余" : targetMode === "year" ? "月均结余" : "笔均结余";
    }

    if (targetMode === "month") {
      const now = new Date();
      let days = 30;
      if (period.year === now.getFullYear() && period.month === now.getMonth() + 1) {
        days = Math.max(1, now.getDate());
      } else {
        days = new Date(period.year, period.month, 0).getDate();
      }
      averageAmount = (totalNum / days).toFixed(2);
    } else if (targetMode === "year") {
      averageAmount = (totalNum / 12).toFixed(2);
    } else {
      averageAmount = totalCount > 0 ? (totalNum / totalCount).toFixed(2) : "0.00";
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

    const dashboardMetaById = new Map();
    const dashboardMetaByKey = new Map();
    if (dashboard && dashboard.type === type && Array.isArray(dashboard.categories)) {
      dashboard.categories.forEach((dItem) => {
        if (!dItem) return;
        if (dItem.categoryId) dashboardMetaById.set(String(dItem.categoryId), dItem);
        if (dItem.key) dashboardMetaByKey.set(String(dItem.key), dItem);
      });
    }
    const rawCategories = type === "income" ? rawIncomeCategories : rawExpenseCategories;
    const hideAmounts = Boolean(this.data.hideAmounts);
    const isSharedLedger = Boolean(res.ledger && res.ledger.type === "shared");
    const isOwner = res.role === "owner";
    const isCurrentPeriod = Boolean(periodMeta.isCurrentPeriod);
    const today = this.getTodayParts();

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
          const fallbackDashboardItem =
            (item.categoryId && dashboardMetaById.get(String(item.categoryId))) ||
            (item.key && dashboardMetaByKey.get(String(item.key))) ||
            null;
          const mergedItem = fallbackDashboardItem
            ? {
                ...item,
                categoryIcon:
                  normalizeIconIdentifier(item.categoryIcon || item.icon) ||
                  normalizeIconIdentifier(fallbackDashboardItem.categoryIcon || fallbackDashboardItem.icon) ||
                  item.categoryIcon ||
                  fallbackDashboardItem.categoryIcon ||
                  "",
                colorFamily: item.colorFamily || fallbackDashboardItem.colorFamily || "",
              }
            : item;
          const { iconKey, colorFamily, meta } = resolveAnalyticsCategoryMeta(mergedItem);
          const amt = Number(item.amount || 0);
          const previousAmount =
            item.previousAmount !== undefined
              ? Number(item.previousAmount || 0)
              : fallbackDashboardItem && fallbackDashboardItem.previousAmount !== undefined
                ? Number(fallbackDashboardItem.previousAmount || 0)
                : 0;
          let deltaPct = 0;
          let deltaText = "";
          let deltaTone = "";
          if (targetMode !== "all" && previousAmount > 0 && Math.abs(amt - previousAmount) >= 0.01) {
            deltaPct = Math.round(((amt - previousAmount) * 100) / previousAmount);
            if (deltaPct !== 0) {
              deltaTone = deltaPct > 0 ? "up" : "down";
              deltaText = `${deltaPct > 0 ? "↑" : "↓"}${Math.abs(deltaPct)}%`;
            }
          }

          const targetTotal = type === "income" ? incomeSum : expenseSum;
          const percentVal =
            targetTotal > 0
              ? Math.round((amt / targetTotal) * 1000) / 10
              : item.rate !== undefined
                ? Number(item.rate)
                : 0;
          const count =
            item.count !== undefined
              ? Number(item.count)
              : item.recordCount !== undefined
                ? Number(item.recordCount)
                : 1;
          const displayName = item.name || item.categoryName || item.parentCategory || meta.name || "其他";
          const itemKey = String(
            item.key || (item.categoryId ? `id:${item.categoryId}` : `cat:${displayName}:${idx}`)
          );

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
            deltaPct,
            deltaText,
            deltaTone,
            budgetTag,
            budgetOver,
            count,
            rateVal: percentVal,
            rate: Math.min(100, Math.max(3, Math.round(percentVal))),
            percent: `${percentVal.toFixed(1)}%`,
            iconPath: meta.iconPath || `/icons/category/${meta.icon || "category-other"}.svg`,
            color: meta.color || (this.data.appearance && this.data.appearance.primaryColor) || "#FACB16",
          };
        });
    }

    let pieCategories = [];
    let pieGradientStyle = "";
    let selectedPieItem = null;
    let pieSelectedIndex = 0;
    let hasPieData = false;
    const targetTotal = type === "income" ? incomeSum : expenseSum;

    if (categoriesList.length > 0 && targetTotal > 0) {
      hasPieData = true;
      const shouldCollapse = categoriesList.length > MAX_PIE_SLICES;
      const visibleCategories = shouldCollapse
        ? categoriesList.slice(0, MAX_PIE_SLICES - 1)
        : categoriesList;
      let visibleSum = 0;
      visibleCategories.forEach((cat) => {
        visibleSum += Number(cat.amountNum !== undefined ? cat.amountNum : cat.amount || 0);
      });

      const restCategories = shouldCollapse ? categoriesList.slice(MAX_PIE_SLICES - 1) : [];
      const restSum = shouldCollapse
        ? restCategories.reduce(
            (sum, cat) => sum + Number(cat.amountNum !== undefined ? cat.amountNum : cat.amount || 0),
            0
          )
        : 0;
      const otherSum = shouldCollapse ? Math.max(restSum, Math.max(0, targetTotal - visibleSum)) : 0;

      pieCategories = visibleCategories.map((cat) => {
        const amt = Number(cat.amountNum !== undefined ? cat.amountNum : cat.amount || 0);
        const percentVal = Math.round((amt / targetTotal) * 1000) / 10;
        return {
          key: cat.key,
          name: cat.name,
          amount: cat.amount,
          amountNum: amt,
          percent: `${percentVal.toFixed(1)}%`,
          percentVal,
          color: cat.color,
          icon: cat.icon,
          colorFamily: cat.colorFamily,
          iconPath: cat.iconPath,
        };
      });

      if (shouldCollapse && otherSum > 0.005) {
        const restCount = restCategories.length;
        const otherPercent = Math.round((otherSum / targetTotal) * 1000) / 10;
        pieCategories.push({
          key: "__collapsed_others__",
          name: `其余${restCount}类`,
          isCollapsedOther: true,
          collapsedCount: restCount,
          amount: otherSum.toFixed(2),
          amountNum: otherSum,
          percent: `${otherPercent.toFixed(1)}%`,
          percentVal: otherPercent,
          color: "#94A3B8",
          icon: "category-other",
          colorFamily: "stone",
          iconPath: "/icons/category/category-other.svg",
        });
      }

      let currentDeg = 0;
      const gradientStops = [];
      const coveredAmount = pieCategories.reduce((sum, cat) => sum + Number(cat.amountNum || 0), 0);
      pieCategories.forEach((cat, idx) => {
        const startDeg = currentDeg;
        const isLastFullSlice =
          idx === pieCategories.length - 1 && coveredAmount >= targetTotal - 0.005;
        const sweepDeg = targetTotal > 0 ? (Number(cat.amountNum || 0) / targetTotal) * 360 : 0;
        const endDeg = isLastFullSlice ? 360 : Math.min(360, currentDeg + sweepDeg);
        currentDeg = endDeg;
        gradientStops.push(`${cat.color} ${startDeg.toFixed(1)}deg ${endDeg.toFixed(1)}deg`);
      });
      if (currentDeg < 360) {
        const gapColor = this.data.darkMode ? "#222732" : "#F3F4F5";
        gradientStops.push(`${gapColor} ${currentDeg.toFixed(1)}deg 360deg`);
      }
      pieGradientStyle = `background: conic-gradient(${gradientStops.join(", ")});`;

      const prevSel = (this.data.panels[targetMode] && this.data.panels[targetMode].pieSelectedIndex) || 0;
      pieSelectedIndex = Math.min(prevSel, pieCategories.length - 1);
      selectedPieItem = pieCategories[pieSelectedIndex] || pieCategories[0];
    }

    const trendData = buildTrendSeries({ res, mode: targetMode, type });
    const trendBars = trendData.bars;
    const maxTrend = trendData.maxTrendVal;
    const trendSelectedIndex = trendData.selectedIndex;
    const trendAverageVal = trendData.averageVal;
    const trendAverageFormatted = trendData.averageFormatted;
    const selectedTrendPoint = trendBars[trendSelectedIndex] || null;

    if (!this._panelRanges) this._panelRanges = {};
    this._panelRanges[targetMode] = res.range || null;
    const allRangeLabel =
      targetMode === "all" ? this.formatAllRangeLabel(res.recordRange) : "全部历史";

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
        ? (Array.isArray(res.topIncomeRecords) ? res.topIncomeRecords : (dashboard.type === "income" && Array.isArray(dashboard.topRecords) ? dashboard.topRecords : []))
        : (Array.isArray(res.topExpenseRecords) ? res.topExpenseRecords : (dashboard.type === "expense" && Array.isArray(dashboard.topRecords) ? dashboard.topRecords : []));
    const periodBaseTotal = type === "income" ? incomeSum : expenseSum;
    const topRecordsList = rawTopRecords.slice(0, 5).map((rec, idx) => {
      const { iconKey, colorFamily, meta } = resolveAnalyticsCategoryMeta({
        name: rec.categoryName,
        categoryIcon: rec.categoryIcon,
      });
      const amt = Number(rec.amount || 0);
      const sharePct = periodBaseTotal > 0 ? Math.round((amt * 100) / periodBaseTotal) : 0;
      const noteText = String(rec.note || "").trim();
      const catName = rec.categoryName || meta.name || "其他";
      return {
        _id: rec._id,
        ledgerId,
        rank: idx + 1,
        date: rec.date || "",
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

    const rawAccounts =
      type === "income" && dashboard && dashboard.type === "income" && Array.isArray(dashboard.accounts)
        ? dashboard.accounts
        : Array.isArray(res.accounts)
          ? res.accounts
          : [];
    const accountsList = rawAccounts
      .filter((item) => Number(item.amount || 0) > 0)
      .map((item, idx) => {
        const amt = Number(item.amount || 0);
        const rateVal =
          periodBaseTotal > 0
            ? Math.round((amt * 1000) / periodBaseTotal) / 10
            : Number(item.rate || 0);
        return {
          name: item.name || "未设置账户",
          count: Number(item.recordCount || 0),
          amount: amt,
          amountFormatted: formatCompactYuan(amt),
          percent: `${rateVal.toFixed(1)}%`,
          barWidth: Math.min(100, Math.max(4, Math.round(rateVal))),
          color: ACCOUNT_PROGRESS_COLORS[idx % ACCOUNT_PROGRESS_COLORS.length],
        };
      });

    const primaryColor = (this.data.appearance && this.data.appearance.primaryColor) || "#F8C91C";
    const membersList = isSharedLedger && Array.isArray(res.members)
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
              barWidth: Math.min(100, Math.max(4, Math.round(rateVal))),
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
        const publicPct = Math.round((publicAmt * 100) / expenseSum);
        familyPublicBanner = {
          pct: publicPct,
          amountText: maskMoney(publicAmt, hideAmounts, { compact: true }),
        };
      }
    }

    let dimTab = this.data.dimTab || "category";
    if (dimTab === "top" || (!isSharedLedger && dimTab === "member")) {
      dimTab = "category";
    }
    const dimTabs = [
      { id: "category", label: "分类" },
      { id: "account", label: "账户" },
      ...(isSharedLedger ? [{ id: "member", label: "成员" }] : []),
    ];
    const dimIndex = Math.max(0, dimTabs.findIndex((t) => t.id === dimTab));

    const totalFlow = incomeSum + expenseSum;
    const incomeRatioPct = totalFlow > 0 ? Math.round((incomeSum * 100) / totalFlow) : 50;
    const expenseRatioPct = totalFlow > 0 ? 100 - incomeRatioPct : 50;
    const balanceTakeaway =
      incomeSum > 0
        ? balanceNet >= 0
          ? `本期存下收入的 ${hideAmounts ? "••••" : savingsRate}，继续保持`
          : "本期支出超出收入，建议关注消费节奏"
        : "本期暂无收入记录";

    const topRecordsSummary = buildTopRecordsSummary({
      topRecords: topRecordsList,
      periodTotal: periodBaseTotal,
      hideAmounts,
    });

    const anchor = this.getInsightAnchorFor(targetMode, period);
    const currentSyncRevision = Number(
      res.snapshotRevision || (this.data.currentLedger && this.data.currentLedger.syncRevision) || 0
    );
    const aiBriefKey = this.getAiBriefCacheKey(targetMode, period);
    const rawCachedAiBrief = this.getAiBriefCache().get(aiBriefKey) || null;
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
    this._latestAiBriefContexts[targetMode] = { ledgerId, mode: targetMode, anchor, type: "all" };

    const existingPanel = this.data.panels[targetMode] || {};
    const panelState = {
      ...periodMeta,
      loaded: true,
      periodSwitching: false,
      allRangeLabel,
      totalAmount,
      totalCount,
      averageAmount: averageDisplay,
      averageLabel,
      isNegativeBalance,
      balanceSign,
      comparisonBadge,
      budgetPace,
      incomeTotal,
      expenseTotal,
      balanceTotal,
      savingsRate,
      incomeRatioPct,
      expenseRatioPct,
      balanceTakeaway,
      topRecordsSummary,
      categoriesList,
      hasData: nextHasData,
      topRecordsList,
      accountsList,
      membersList,
      familyPublicBanner,
      trendXLabels: trendData.xLabels,
      trendGranularityLabel: trendData.granularityLabel,
      trendBars,
      trendSelectedIndex,
      selectedTrendPoint,
      trendAverageVal,
      trendAverageFormatted,
      maxTrendVal: maxTrend,
      pieCategories,
      pieSelectedIndex,
      selectedPieItem,
      pieGradientStyle,
      hasPieData,
      aiBriefLoading: !alreadyLoadedBrief && !hideAmounts && !cachedAiBrief,
      aiBriefCanGenerate: alreadyLoadedBrief && Boolean(existingPanel.aiBriefCanGenerate),
      aiBriefGenerating: false,
      aiBriefError: "",
      aiBrief: cachedAiBrief,
      aiBriefTitle: this.getBriefTitle(cachedAiBrief),
    };

    this.setData(
      {
        loading: false,
        refreshing: false,
        loadError: false,
        isSharedLedger,
        isOwner,
        dimTab,
        dimIndex,
        dimTabs,
        [`panels.${targetMode}`]: panelState,
      },
      () => {
        if (ledgerId && !hideAmounts && !alreadyLoadedBrief) {
          this.loadPersistedAiBrief({
            ledgerId,
            mode: targetMode,
            anchor,
            type: "all",
            cacheKey: aiBriefKey,
          });
        }
        this.drawTrendWaveChart(targetMode);
      }
    );
  },

  onSelectTrendPoint(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const idx = Number(ds.index);
    const panel = this.data.panels[mode];
    const bars = (panel && panel.trendBars) || [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= bars.length) return;
    if (idx === panel.trendSelectedIndex) return;
    this.setData(
      {
        [`panels.${mode}.trendSelectedIndex`]: idx,
        [`panels.${mode}.selectedTrendPoint`]: bars[idx],
      },
      () => {
        this.drawTrendWaveChart(mode, { animate: false });
      }
    );
  },

  resolveNearestTrendIndex(mode, clientX) {
    const cached = this._trendCanvasCache && this._trendCanvasCache[mode];
    if (!cached || !Array.isArray(cached.points) || cached.points.length === 0) return -1;
    if (typeof clientX !== "number" || typeof cached.left !== "number") return -1;
    const localX = clientX - cached.left;
    let bestIdx = 0;
    let bestDist = Infinity;
    cached.points.forEach((pt, idx) => {
      const dist = Math.abs(pt.x - localX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    return bestIdx;
  },

  applyScrubIndex(mode, bestIdx, { haptic = false } = {}) {
    if (bestIdx < 0) return;
    const panel = this.data.panels[mode];
    const bars = (panel && panel.trendBars) || [];
    if (!bars[bestIdx] || bestIdx === panel.trendSelectedIndex) return;
    if (haptic && typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
      try {
        wx.vibrateShort({ type: "light" });
      } catch (_) {}
    }
    this.setData(
      {
        [`panels.${mode}.trendSelectedIndex`]: bestIdx,
        [`panels.${mode}.selectedTrendPoint`]: bars[bestIdx],
      },
      () => {
        this.drawTrendWaveChart(mode, { animate: false });
      }
    );
  },

  onTrendCanvasTap(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const detailX = e && e.detail && typeof e.detail.x === "number" ? e.detail.x : null;
    if (detailX === null) return;
    const bestIdx = this.resolveNearestTrendIndex(mode, detailX);
    this.applyScrubIndex(mode, bestIdx, { haptic: false });
  },

  onTrendCanvasTouchStart(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    const bestIdx = this.resolveNearestTrendIndex(mode, touch.clientX);
    this.applyScrubIndex(mode, bestIdx, { haptic: false });
  },

  onTrendCanvasTouchMove(e) {
    const mode = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || this.data.mode;
    const touch = e && e.touches && e.touches[0];
    if (!touch) return;
    const bestIdx = this.resolveNearestTrendIndex(mode, touch.clientX);
    this.applyScrubIndex(mode, bestIdx, { haptic: true });
  },

  /**
   * Canvas 2D 绘制平滑波动趋势曲线（带实例缓存与 200ms 曲线插值过渡）
   */
  drawTrendWaveChart(panelMode = this.data.mode, { animate = true } = {}) {
    const panel = this.data.panels[panelMode];
    const bars = (panel && panel.trendBars) || [];
    if (bars.length === 0) return;
    if (!this._trendCanvasCache) this._trendCanvasCache = {};
    if (!this._prevTrendValues) this._prevTrendValues = {};
    if (!this._trendAnimFrames) this._trendAnimFrames = {};

    const paintWithCache = (cacheEntry) => {
      const { canvas, ctx, width, height, dpr } = cacheEntry;
      const targetValues = bars.map((b) => Number(b.value || 0));
      const prevValues = this._prevTrendValues[panelMode];
      const animEnabled = Boolean(
        animate &&
        this.data.appearance &&
        this.data.appearance.animationEnabled &&
        Array.isArray(prevValues) &&
        prevValues.length === targetValues.length &&
        typeof canvas.requestAnimationFrame === "function"
      );

      this.cancelTrendAnim(panelMode);
      if (!animEnabled) {
        this.paintTrendWave(cacheEntry, targetValues, panel.trendSelectedIndex || 0, panelMode);
        this._prevTrendValues[panelMode] = targetValues.slice();
        return;
      }

      const startTime = Date.now();
      const duration = 200;
      const step = () => {
        if (this._unloaded || this._hidden) return;
        const t = Math.min(1, (Date.now() - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        const curValues = targetValues.map((v, i) => prevValues[i] + (v - prevValues[i]) * ease);
        this.paintTrendWave(cacheEntry, curValues, panel.trendSelectedIndex || 0, panelMode);
        if (t < 1) {
          this._trendAnimFrames[panelMode] = canvas.requestAnimationFrame(step);
        } else {
          this._prevTrendValues[panelMode] = targetValues.slice();
          this._trendAnimFrames[panelMode] = null;
        }
      };
      this._trendAnimFrames[panelMode] = canvas.requestAnimationFrame(step);
    };

    const existing = this._trendCanvasCache[panelMode];
    if (existing && existing.canvas && existing.ctx && existing.width && existing.height) {
      paintWithCache(existing);
      return;
    }

    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    const query = typeof this.createSelectorQuery === "function"
      ? this.createSelectorQuery()
      : wx.createSelectorQuery().in(this);
    if (!query || typeof query.select !== "function") return;

    query
      .select(`#trendWaveCanvas-${panelMode}`)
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
        const cacheEntry = { canvas, ctx, width, height, dpr, left: target.left || 0, points: [] };
        this._trendCanvasCache[panelMode] = cacheEntry;
        paintWithCache(cacheEntry);
      });
  },

  paintTrendWave(cacheEntry, values, selectedIdx, panelMode) {
    const { ctx, width, height, dpr } = cacheEntry;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const appState = this.data.appearance || {};
    const type = this.data.type;
    const strokeColor =
      type === "income"
        ? (appState.incomeColor || "#EF4444")
        : type === "balance"
          ? (appState.primaryColor || "#F8C91C")
          : (appState.expenseColor || "#22C55E");

    const minVal = Math.min(0, ...values);
    const maxVal = Math.max(1, ...values);
    const span = Math.max(1, maxVal - minVal);
    const padL = 18;
    const padR = 18;
    const padT = 18;
    const padB = 14;
    const plotW = Math.max(1, width - padL - padR);
    const plotH = Math.max(1, height - padT - padB);

    const points = values.map((val, idx) => {
      const ratioX = values.length === 1 ? 0.5 : idx / (values.length - 1);
      const ratioY = (val - minVal) / (span * 1.12);
      return {
        x: padL + plotW * ratioX,
        y: padT + plotH * (1 - Math.max(0, Math.min(1, ratioY))),
      };
    });
    cacheEntry.points = points;

    const panel = this.data.panels[panelMode] || {};
    const avgVal = Number(panel.trendAverageVal || 0);
    const avgRatioY = (avgVal - minVal) / (span * 1.12);
    const avgY = padT + plotH * (1 - Math.max(0, Math.min(1, avgRatioY)));
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = this.data.darkMode ? "rgba(148, 163, 184, 0.35)" : "rgba(156, 163, 175, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, avgY);
    ctx.lineTo(width - padR, avgY);
    ctx.stroke();
    ctx.restore();

    const traceCurve = () => {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      if (points.length === 1) {
        ctx.lineTo(points[0].x + 0.1, points[0].y);
        return;
      }
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const midX = (p0.x + p1.x) / 2;
        ctx.bezierCurveTo(midX, p0.y, midX, p1.y, p1.x, p1.y);
      }
    };

    traceCurve();
    ctx.lineTo(points[points.length - 1].x, height - padB);
    ctx.lineTo(points[0].x, height - padB);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, padT, 0, height - padB);
    grad.addColorStop(0, `${strokeColor}40`);
    grad.addColorStop(1, `${strokeColor}03`);
    ctx.fillStyle = grad;
    ctx.fill();

    traceCurve();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    points.forEach((pt, idx) => {
      const isSel = idx === selectedIdx;
      if (isSel) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
        ctx.fillStyle = `${strokeColor}28`;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSel ? 4.8 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = isSel ? strokeColor : (this.data.darkMode ? "#181C23" : "#FFFFFF");
      ctx.fill();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    ctx.restore();
  },

  onSwitchDimTab(e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.dimTab) return;
    const dimIndex = Math.max(0, (this.data.dimTabs || []).findIndex((t) => t.id === tab));
    this.setData({ dimTab: tab, dimIndex });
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

  onAccountClick(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const mode = ds.mode || this.data.mode;
    const accountName = ds.account;
    if (!accountName) return;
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
      `accountName=${encodeURIComponent(accountName)}`,
      `type=${encodeURIComponent(type === "balance" ? "expense" : type)}`,
      start ? `start=${encodeURIComponent(start)}` : "",
      end ? `end=${encodeURIComponent(end)}` : "",
      "autoFocus=0",
    ].filter(Boolean);
    wx.navigateTo({
      url: `/pkg-record/record/search?${queryParts.join("&")}`,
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

  retryAnalysis() {
    this.loadAnalysisData({ mode: this.data.mode });
  },

  async loadPersistedAiBrief({ ledgerId, mode, anchor, type, cacheKey }) {
    if (!ledgerId || !cacheKey || this.data.hideAmounts || this._hidden) return;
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
      } else {
        this.getAiBriefCache().delete(cacheKey);
        patch[`panels.${mode}.aiBrief`] = null;
        patch[`panels.${mode}.aiBriefTitle`] = "";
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
    if (!report) return brief.headline;
    if (report.topics.length) return report.topics[0].title;
    return report.status === "quiet" ? "暂未发现值得处理的变化" : "记录不足，暂无法比较";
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
    if (mode === "all") return;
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
        { showError: false, timeoutMs: 20000 }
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
    const panel = this.data.panels[mode];
    if (!panel || (!panel.aiBrief && (!panel.aiBriefCanGenerate || mode === "all"))) return;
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

    const query = ["ledgerId", "mode", "anchor"].map((key) => `${key}=${encodeURIComponent(context[key])}`).join("&");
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
