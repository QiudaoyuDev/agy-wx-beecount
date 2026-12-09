/**
 * 蜜记 - 洞察分析 (pages/analytics/analytics.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { getAppearance } = require("../../utils/appearance");
const {
  BEE_LINE_ICONS,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getCategoryMeta,
} = require("../../utils/icons");
const { readMigratedStorage } = require("../../utils/storage-migration");
const { getPeriodStaleTimeMs } = require("../../utils/data-cache");
const {
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  runTabSwipeTransition,
  clearTabSwipeTimers,
} = require("../../utils/tab-swipe-helper");
const { navigateToRecordDetail } = require("../../utils/record-detail-nav");
const {
  formatCompactYuan,
  maskMoney,
  buildComparisonBadge,
  buildBudgetPace,
  buildSmartDiagnostics,
  buildDeepReport,
  buildTopRecordsSummary,
  buildTrendSeries,
} = require("../../utils/analytics-insights");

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

function formatAiBriefErrorMessage(error) {
  const code = String((error && error.code) || "").trim();
  if (code === "INVALID_INSIGHT_INPUT") {
    return "简报参数无效，请刷新页面重试";
  }
  if (code === "INVALID_ANALYSIS_RANGE") return "所选周期暂不支持生成简报";
  if (code === "INVALID_ANALYSIS_AMOUNT") return "账单金额数据异常，请核对后重试";
  if (code === "BRIEF_STATISTICS_TIMEOUT") return "账单数据较多，统计超时，请稍后重试或缩小周期";
  if (code === "BRIEF_GENERATION_EXPIRED") return "简报生成超时，请重新尝试";
  if (code === "BRIEF_SNAPSHOT_TOO_LARGE") return "当前周期账单过多，暂无法生成完整简报";
  if (code === "BRIEF_GENERATING") return "简报正在生成，请稍后刷新";
  if (code === "ANALYSIS_SNAPSHOT_CHANGED") return "账单已更新，请重新生成";
  if (code === "READONLY_LEDGER") return "当前账本仅可查看简报";
  if (code === "BRIEF_SAVE_FAILED") return "保存失败，已保留原简报";
  return "服务暂不可用，请联系管理员或稍后重试";
}

function splitInsightHighlightSegments(text) {
  const str = String(text || "");
  if (!str) return [];
  const pattern = /(¥\s?[\d,]+(?:\.\d+)?|[\d,]+(?:\.\d+)?\s?(?:元|%|笔))/g;
  const segments = [];
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(str)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: str.slice(lastIndex, match.index), hl: false });
    }
    segments.push({ text: match[0], hl: true });
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < str.length) {
    segments.push({ text: str.slice(lastIndex), hl: false });
  }
  return segments;
}

function formatInsightToneBadge(tone) {
  if (tone === "positive") return "健康";
  if (tone === "warning") return "关注";
  return "结构";
}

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

Page({
  data: {
    currentLedger: null,
    hideAmounts: false,
    mode: "month", // "month" | "year" | "all"
    type: "expense", // "expense" | "income" | "balance"
    currentYear: 2026,
    currentMonth: 11,
    displayPeriod: "2026年11月",
    pickerValue: "2026-11",
    maxPickerDate: "2026-11-30",
    isCurrentPeriod: true,
    canGoNext: false,
    showBackToCurrent: false,
    backToCurrentLabel: "本月",
    allRangeLabel: "全部历史",
    modeIndex: 0,
    tabSwipeThreshold: computeTabSwipeThreshold(),
    tabSwipeSignal: "",
    loading: true,
    periodSwitching: false,
    refreshing: false,
    loadError: false,

    // 统计总览卡片
    totalAmount: "0.00",
    totalCount: 0,
    averageAmount: "0.00",
    averageLabel: "日均支出",
    isNegativeBalance: false,
    balanceSign: "",
    isSharedLedger: false,
    isOwner: false,
    comparisonBadge: { show: false, text: "", tone: "neutral" },
    budgetPace: { show: false },

    // 结余构成专用字段
    incomeTotal: "0.00",
    expenseTotal: "0.00",
    balanceTotal: "0.00",
    savingsRate: "0.0%",
    incomeRatioPct: 50,
    expenseRatioPct: 50,
    balanceTakeaway: "",

    // 蜜记智能洞察与深度复盘抽屉
    diagnosticItems: [],
    showReportSheet: false,
    deepReport: null,
    showTopRecordsSheet: false,
    topRecordsSummary: null,

    // AI 周期财务简报（按需生成 + 半屏深度复盘抽屉）
    aiBriefLoading: false,
    aiBriefCanGenerate: false,
    aiBriefGenerating: false,
    aiBriefError: "",
    aiBrief: null,
    aiBriefView: null,
    showAiBriefSheet: false,
    expandedBriefSection: "",

    // 分类排行榜 & 环形图合并结构卡
    categoriesList: [],
    hasData: false,
    dimTab: "category",
    dimTabs: [
      { id: "category", label: "分类" },
      { id: "account", label: "账户" },
    ],
    topRecordsList: [],
    accountsList: [],
    membersList: [],
    familyPublicBanner: null,

    // 分类占比环形图 (Donut Chart)
    pieCategories: [],
    pieSelectedIndex: 0,
    selectedPieItem: null,
    pieGradientStyle: "",
    hasPieData: false,

    // 趋势波动曲线图
    trendXLabels: [],
    trendGranularityLabel: "",
    trendBars: [],
    trendSelectedIndex: 0,
    selectedTrendPoint: null,
    trendAverageVal: 0,
    trendAverageFormatted: "0.00",
    maxTrendVal: 1,
  },

  getAnalysisCache() {
    if (!this._analysisCache) {
      this._analysisCache = new Map();
    }
    return this._analysisCache;
  },

  getCacheKey() {
    const openid = app.globalData.openid || "";
    const { currentLedger, mode, currentYear, currentMonth } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const anchor = mode === "year" ? String(currentYear) : mode === "all" ? "all" : `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
    return `${openid}:${ledgerId}:${mode}:${anchor}`;
  },

  getCachedAnalysisEntry() {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey();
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
    const { mode, currentYear, currentMonth } = this.data;
    const monthStr = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
    const staleTimeMs = getPeriodStaleTimeMs({ mode, month: monthStr, year: currentYear });
    const fresh = Boolean(entry.timestamp && Date.now() - entry.timestamp <= staleTimeMs);
    return { res: entry.res, fresh, entry };
  },

  getCachedAnalysis() {
    const item = this.getCachedAnalysisEntry();
    return item ? item.res : null;
  },

  setCachedAnalysis(res) {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey();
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
    this._currentAnalysisRes = null;
    this._loadedAiBriefKey = "";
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

  getAiBriefCache() {
    if (!this._aiBriefCache) {
      this._aiBriefCache = new Map();
    }
    return this._aiBriefCache;
  },

  getAiBriefCacheKey() {
    return this.getCacheKey();
  },

  getCurrentInsightAnchor() {
    const { mode, currentYear, currentMonth } = this.data;
    if (mode === "year") return String(currentYear);
    if (mode === "all") return "all";
    return `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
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
    // 后端 analysis.handler.js 返回的 recordRange.end 为开区间（末笔日期 +1 天），展示需回退一天
    const endInclusiveDate = new Date(endExclusiveMs > startMs ? endExclusiveMs - 86400000 : startMs);
    const startYM = `${startMatch[1]}.${startMatch[2]}`;
    const endYM = `${endInclusiveDate.getUTCFullYear()}.${String(endInclusiveDate.getUTCMonth() + 1).padStart(2, "0")}`;
    return startYM === endYM ? `全部 · ${startYM}` : `全部 · ${startYM}–${endYM}`;
  },

  onLoad() {
    this._skipNextOnShow = true;
    const today = this.getTodayParts();
    this._savedYear = today.year;
    this._savedMonth = today.month;

    this.setData({
      currentYear: today.year,
      currentMonth: today.month,
      hideAmounts: readPrivacySetting(),
    });
    this.updateDisplayPeriod();
    this._unsubscribeBriefPrivacy = app.subscribeHideAmounts(hidden => {
      this._aiBriefRequestId = (this._aiBriefRequestId || 0) + 1;
      clearTimeout(this._briefPollTimer);
      this.setData({ hideAmounts: hidden, showAiBriefSheet: false, aiBriefLoading: false, aiBriefGenerating: false });
      if (!hidden && !this._hidden && this._latestAiBriefContext) {
        this.loadPersistedAiBrief({ ...this._latestAiBriefContext, cacheKey: this.getAiBriefCacheKey() });
      }
    });

    this._cancelLoginWait = app.whenLoginReady((loginData) => {
      if (this._unloaded || this._hidden) return;
      if (loginData.currentLedger) {
        this.setData({ currentLedger: loginData.currentLedger });
      }
      this.loadAnalysisData();
    });
    const appearanceUtil = require("../../utils/appearance");
    const initApp = appearanceUtil.getResolvedAppearance ? appearanceUtil.getResolvedAppearance() : null;
    this._lastChartAppearanceKey = `${Boolean(this.data.darkMode)}|${initApp ? initApp.primaryColor : ''}|${initApp ? initApp.incomeColor : ''}|${initApp ? initApp.expenseColor : ''}`;
    this._unsubscribeChartAppearance = appearanceUtil.subscribe((val) => {
      const nextDark = Boolean(val && val.darkMode);
      const nextKey = `${nextDark}|${val ? val.primaryColor : ''}|${val ? val.incomeColor : ''}|${val ? val.expenseColor : ''}`;
      if (this._lastChartAppearanceKey === nextKey) return;
      this._lastChartAppearanceKey = nextKey;
      if (this._currentAnalysisRes && !this.data.loading) {
        this.setData({ darkMode: nextDark }, () => {
          this.renderAnalysisData(this._currentAnalysisRes);
          this.drawTrendWaveChart();
        });
      }
    });
  },

  onShow() {
    this._hidden = false;
    const nextHideAmounts = readPrivacySetting();
    const hideAmountsChanged = this.data.hideAmounts !== nextHideAmounts;
    if (hideAmountsChanged) {
      this.setData({ hideAmounts: nextHideAmounts });
    }
    this.updateDisplayPeriod();
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    const skipFirst = Boolean(this._skipNextOnShow);
    this._skipNextOnShow = false;
    if (app.globalData.isLoggedIn) {
      const currentLedger = app.globalData.currentLedger || null;
      const ledgerId = currentLedger ? currentLedger._id : undefined;
      const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
      const isDashRevChanged = this._lastDashboardRevision !== undefined && this._lastDashboardRevision !== currentDashRev;
      const isSyncRevChanged = this._lastSyncRevision !== undefined && currentLedger && currentLedger.syncRevision && this._lastSyncRevision !== currentLedger.syncRevision;
      const isLedgerChanged = (this._lastLedgerId !== undefined && this._lastLedgerId !== ledgerId) ||
        (this.data.currentLedger && this.data.currentLedger._id !== ledgerId);

      if (isDashRevChanged || isSyncRevChanged || isLedgerChanged) {
        this.invalidateCache(ledgerId);
      }
      if (isLedgerChanged && this.data.allRangeLabel !== "全部历史") {
        this.setData({ allRangeLabel: "全部历史" });
      }

      this._lastDashboardRevision = currentDashRev;
      this._lastSyncRevision = currentLedger ? currentLedger.syncRevision : null;
      this._lastLedgerId = ledgerId;

      this.setData({ currentLedger });
      if (skipFirst && !isDashRevChanged && !isSyncRevChanged && !isLedgerChanged) {
        if (hideAmountsChanged && this._currentAnalysisRes) {
          this.renderAnalysisData(this._currentAnalysisRes, this.data.type);
        }
        return;
      }
      const cachedEntry = this.getCachedAnalysisEntry();
      if (cachedEntry && cachedEntry.res) {
        this._currentAnalysisRes = cachedEntry.res;
        this.renderAnalysisData(cachedEntry.res, this.data.type);
        if (!cachedEntry.fresh) {
          this.loadAnalysisData({ silent: true });
        }
      } else {
        this.loadAnalysisData();
      }
    }
  },

  onHide() {
    this._hidden = true;
    clearTimeout(this._briefPollTimer);
    this._aiBriefRequestId = (this._aiBriefRequestId || 0) + 1;
    this.setData({ aiBriefLoading: false, aiBriefGenerating: false, showAiBriefSheet: false });
    this.cancelPrevMonthPrefetch();
    this.clearPeriodSwitchLoading();
    clearTabSwipeTimers(this);
    this._analysisSequence = (this._analysisSequence || 0) + 1;
    if (this.data.showReportSheet || this.data.showTopRecordsSheet) {
      this.setData({ showReportSheet: false, showTopRecordsSheet: false });
    }
  },

  onUnload() {
    this._unloaded = true;
    clearTimeout(this._briefPollTimer);
    this.cancelPrevMonthPrefetch();
    this.clearPeriodSwitchLoading();
    clearTabSwipeTimers(this);
    this._analysisSequence = (this._analysisSequence || 0) + 1;
    if (this._cancelLoginWait) this._cancelLoginWait();
    if (this._unsubscribeBriefPrivacy) this._unsubscribeBriefPrivacy();
    if (this._unsubscribeChartAppearance) {
      this._unsubscribeChartAppearance();
      this._unsubscribeChartAppearance = null;
    }
  },

  clearPeriodSwitchLoading() {
    if (this._periodSwitchTimer) {
      clearTimeout(this._periodSwitchTimer);
      this._periodSwitchTimer = null;
    }
    if (this.data.periodSwitching) {
      this.setData({ periodSwitching: false });
    }
  },

  cancelPrevMonthPrefetch() {
    if (this._prefetchTimer) {
      clearTimeout(this._prefetchTimer);
      this._prefetchTimer = null;
    }
  },

  schedulePrevMonthPrefetch() {
    this.cancelPrevMonthPrefetch();
    if (this._unloaded || this._hidden || this.data.mode !== "month") return;
    const currentLedger = this.data.currentLedger;
    const ledgerId = currentLedger ? currentLedger._id : "";
    const openid = (app.globalData && app.globalData.openid) || "";
    if (!ledgerId || !openid) return;

    const { currentYear, currentMonth } = this.data;
    let prevM = currentMonth - 1;
    let prevY = currentYear;
    if (prevM < 1) {
      prevM = 12;
      prevY -= 1;
    }
    const prevAnchor = `${prevY}-${String(prevM).padStart(2, "0")}`;
    const prevKey = `${openid}:${ledgerId}:month:${prevAnchor}`;
    const cache = this.getAnalysisCache();
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    const existing = cache.get(prevKey);
    if (existing && existing.dashboardRevision === currentDashRev && existing.timestamp &&
        Date.now() - existing.timestamp <= getPeriodStaleTimeMs({ mode: "month", month: prevAnchor })) {
      return;
    }
    const loadedRecent = Array.isArray(this.data.recentMonths)
      ? this.data.recentMonths.find((item) => item && item.key === prevAnchor)
      : null;
    if (loadedRecent && Number(loadedRecent.income || 0) === 0 && Number(loadedRecent.expense || 0) === 0) {
      return;
    }

    this._prefetchTimer = setTimeout(() => {
      this._prefetchTimer = null;
      if (this._unloaded || this._hidden || this.data.mode !== "month") return;
      if (!this.data.currentLedger || this.data.currentLedger._id !== ledgerId) return;
      if (this.data.currentYear !== currentYear || this.data.currentMonth !== currentMonth) return;

      callCloud(
        "ledger/analysis/get",
        {
          ledgerId,
          mode: "month",
          anchor: prevAnchor,
          analysisView: true,
          analysisType: "expense",
        },
        { showError: false }
      ).then((res) => {
        if (this._unloaded || !res || res.noLedger) return;
        const latestRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
        if (latestRev !== currentDashRev) return;
        cache.set(prevKey, {
          res,
          ledgerId,
          syncRevision: res.snapshotRevision || (currentLedger && currentLedger.syncRevision),
          dashboardRevision: currentDashRev,
          timestamp: Date.now(),
        });
      }).catch(() => {});
    }, 1200);
  },

  /**
   * 更新当前周期文本描述与边界控制态
   */
  updateDisplayPeriod() {
    const { mode, currentYear, currentMonth } = this.data;
    const today = this.getTodayParts();
    let display = "";
    if (mode === "month") {
      display = `${currentYear}年${currentMonth}月`;
    } else if (mode === "year") {
      display = `${currentYear}年`;
    } else {
      display = "全部历史";
    }
    const pickerValue =
      mode === "year"
        ? String(currentYear)
        : `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
    const modeIndex = mode === "month" ? 0 : mode === "year" ? 1 : 2;
    const isCurrentPeriod =
      mode === "month"
        ? currentYear === today.year && currentMonth === today.month
        : mode === "year"
          ? currentYear === today.year
          : false;
    const canGoNext =
      mode === "month"
        ? currentYear < today.year || (currentYear === today.year && currentMonth < today.month)
        : mode === "year"
          ? currentYear < today.year
          : false;
    const showBackToCurrent = mode !== "all" && !isCurrentPeriod;
    const backToCurrentLabel = mode === "year" ? "今年" : "本月";

    this.setData({
      displayPeriod: display,
      pickerValue,
      maxPickerDate: today.dateText,
      modeIndex,
      isCurrentPeriod,
      canGoNext,
      showBackToCurrent,
      backToCurrentLabel,
    });
  },

  /**
   * 周期切换核心调度 (stale-while-revalidate 机制)
   */
  switchPeriod(updateState) {
    this.setData(updateState, () => {
      this.updateDisplayPeriod();
      const cachedEntry = this.getCachedAnalysisEntry();
      if (cachedEntry && cachedEntry.res) {
        this.clearPeriodSwitchLoading();
        this._currentAnalysisRes = cachedEntry.res;
        this.renderAnalysisData(cachedEntry.res, this.data.type);
        if (!cachedEntry.fresh) {
          this.loadAnalysisData({ silent: true });
        }
      } else {
        this.loadAnalysisData({ silent: false });
      }
    });
  },

  /**
   * 切换时间维度 (月 / 年 / 全部)，记忆跨粒度上下文并钳位未来账期
   */
  onModeChange(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!["month", "year", "all"].includes(mode) || mode === this.data.mode) return;
    const prevMode = this.data.mode;
    if (prevMode === "month") {
      this._savedYear = this.data.currentYear;
      this._savedMonth = this.data.currentMonth;
    } else if (prevMode === "year") {
      this._savedYear = this.data.currentYear;
    }

    const today = this.getTodayParts();
    let nextYear = this.data.currentYear;
    let nextMonth = this.data.currentMonth;

    if (mode === "month") {
      const targetYear = this._savedYear !== undefined ? this._savedYear : this.data.currentYear;
      const targetMonth = this._savedMonth !== undefined ? this._savedMonth : this.data.currentMonth;
      const clamped = this.clampPeriodToToday(targetYear, targetMonth);
      nextYear = clamped.year;
      nextMonth = clamped.month;
    } else if (mode === "year") {
      const targetYear = this._savedYear !== undefined ? this._savedYear : this.data.currentYear;
      nextYear = Math.min(targetYear, today.year);
    }

    this.switchPeriod({
      mode,
      currentYear: nextYear,
      currentMonth: nextMonth,
      pieSelectedIndex: 0,
    });
  },

  onTabSwipeThresholdReach() {
    triggerTabSwipeThresholdHaptic();
  },

  onTabSwipeSwitch(payload = {}) {
    const MODES = ["month", "year", "all"];
    const nextMode = MODES[Number(payload.toIndex)];
    if (!nextMode || nextMode === this.data.mode) return;
    const animated = Boolean(
      payload.animated && this.data.appearance && this.data.appearance.animationEnabled
    );
    runTabSwipeTransition(this, {
      direction: payload.direction,
      animated,
      applySwitch: () => {
        this.onModeChange({ currentTarget: { dataset: { mode: nextMode } } });
      },
      onSettled: () => {
        this.refreshTrendCanvasRect();
      },
    });
  },

  refreshTrendCanvasRect() {
    if (this._unloaded || this._hidden || this.data.loading) return;
    const bars = this.data.trendBars || [];
    if (bars.length === 0) return;
    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    const query = typeof this.createSelectorQuery === "function"
      ? this.createSelectorQuery()
      : wx.createSelectorQuery().in(this);
    if (!query || typeof query.select !== "function") return;
    query
      .select("#trendWaveCanvas")
      .fields({ rect: true })
      .exec((res) => {
        const target = res && res[0];
        if (target && typeof target.left === "number") {
          this._trendCanvasLeft = target.left;
        }
      });
  },

  /**
   * 切换类型 (支出 / 收入 / 结余)
   * 同一周期内在内存中即时 (0ms) 切换，不触发全屏 loading 与额外网络请求
   */
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.type) return;
    this.setData({ type, pieSelectedIndex: 0 });
    if (this._currentAnalysisRes) {
      this.renderAnalysisData(this._currentAnalysisRes, type);
    } else {
      this.loadAnalysisData();
    }
  },

  onSelectIncome() {
    if (this.data.type === "income") return;
    this.setData({ type: "income", pieSelectedIndex: 0 });
    if (this._currentAnalysisRes) {
      this.renderAnalysisData(this._currentAnalysisRes, "income");
    } else {
      this.loadAnalysisData();
    }
  },

  onSelectExpense() {
    if (this.data.type === "expense") return;
    this.setData({ type: "expense", pieSelectedIndex: 0 });
    if (this._currentAnalysisRes) {
      this.renderAnalysisData(this._currentAnalysisRes, "expense");
    } else {
      this.loadAnalysisData();
    }
  },

  /**
   * 前一个周期 (<)
   */
  onPrevPeriod() {
    const { mode, currentYear, currentMonth } = this.data;
    if (mode === "month") {
      let nextM = currentMonth - 1;
      let nextY = currentYear;
      if (nextM < 1) {
        nextM = 12;
        nextY -= 1;
      }
      this._savedYear = nextY;
      this._savedMonth = nextM;
      this.switchPeriod({ currentYear: nextY, currentMonth: nextM, pieSelectedIndex: 0 });
    } else if (mode === "year") {
      const nextY = currentYear - 1;
      this._savedYear = nextY;
      this.switchPeriod({ currentYear: nextY, pieSelectedIndex: 0 });
    }
  },

  /**
   * 后一个周期 (>) —— 到达自然当期时禁止继续向未来翻页
   */
  onNextPeriod() {
    const { mode, currentYear, currentMonth } = this.data;
    const today = this.getTodayParts();
    if (mode === "month") {
      if (currentYear > today.year || (currentYear === today.year && currentMonth >= today.month)) {
        return;
      }
      let nextM = currentMonth + 1;
      let nextY = currentYear;
      if (nextM > 12) {
        nextM = 1;
        nextY += 1;
      }
      this._savedYear = nextY;
      this._savedMonth = nextM;
      this.switchPeriod({ currentYear: nextY, currentMonth: nextM, pieSelectedIndex: 0 });
    } else if (mode === "year") {
      if (currentYear >= today.year) return;
      const nextY = currentYear + 1;
      this._savedYear = nextY;
      this.switchPeriod({ currentYear: nextY, pieSelectedIndex: 0 });
    }
  },

  /**
   * 原生日期选择器直达指定年月/年份
   */
  onPickerChange(e) {
    const value = String((e && e.detail && e.detail.value) || "").trim();
    if (!value || this.data.mode === "all") return;
    const today = this.getTodayParts();

    if (this.data.mode === "year") {
      const match = /^(\d{4})/.exec(value);
      if (!match) return;
      const nextYear = Math.min(Number(match[1]), today.year);
      if (nextYear === this.data.currentYear) return;
      this._savedYear = nextYear;
      this.switchPeriod({ currentYear: nextYear, pieSelectedIndex: 0 });
      return;
    }

    const match = /^(\d{4})-(\d{1,2})/.exec(value);
    if (!match) return;
    const clamped = this.clampPeriodToToday(Number(match[1]), Number(match[2]));
    if (clamped.year === this.data.currentYear && clamped.month === this.data.currentMonth) return;
    this._savedYear = clamped.year;
    this._savedMonth = clamped.month;
    this.switchPeriod({
      currentYear: clamped.year,
      currentMonth: clamped.month,
      pieSelectedIndex: 0,
    });
  },

  /**
   * 历史期一键回到本月 / 今年
   */
  onBackToCurrentPeriod() {
    if (this.data.mode === "all" || this.data.isCurrentPeriod) return;
    const today = this.getTodayParts();
    this._savedYear = today.year;
    this._savedMonth = today.month;
    this.switchPeriod({
      currentYear: today.year,
      currentMonth: today.month,
      pieSelectedIndex: 0,
    });
  },

  /**
   * 选中分类占比切片
   */
  onSelectPieSlice(e) {
    const index = Number(e.currentTarget.dataset.index);
    const { pieCategories } = this.data;
    if (index >= 0 && index < pieCategories.length) {
      this.setData({
        pieSelectedIndex: index,
        selectedPieItem: pieCategories[index],
      });
    }
  },

  /**
   * 点击分类排行榜单项，下钻跳转至账单搜索页
   */
  onCategoryClick(e) {
    const categoryName = e.currentTarget.dataset.category || "";
    if (!categoryName || categoryName === "其余分类" || /^其余\d+类$/.test(categoryName)) return;
    const { currentLedger, type, mode, currentYear, currentMonth } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";

    let start = "";
    let end = "";
    if (this._currentRange && this._currentRange.start && this._currentRange.end) {
      start = this._currentRange.start;
      end = this._currentRange.end;
    } else if (mode === "month") {
      const nextY = currentMonth === 12 ? currentYear + 1 : currentYear;
      const nextM = currentMonth === 12 ? 1 : currentMonth + 1;
      start = `${currentYear}-${String(currentMonth).padStart(2, "0")}-01`;
      end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
    } else if (mode === "year") {
      start = `${currentYear}-01-01`;
      end = `${currentYear + 1}-01-01`;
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
   * 加载分析数据 (支持 stale-while-revalidate 缓存策略)
   */
  async loadAnalysisData({ silent = false } = {}) {
    const sequence = (this._analysisSequence = (this._analysisSequence || 0) + 1);
    const openid = app.globalData.openid;
    const { currentLedger, mode, currentYear, currentMonth } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : undefined;
    const anchor = mode === "year" ? String(currentYear) : mode === "all" ? "all" : `${currentYear}-${String(currentMonth).padStart(2, "0")}`;

    const isCurrent = () =>
      !this._unloaded &&
      !this._hidden &&
      sequence === this._analysisSequence &&
      openid === app.globalData.openid &&
      ledgerId === (this.data.currentLedger ? this.data.currentLedger._id : undefined) &&
      (!app.globalData.currentLedger || ledgerId === app.globalData.currentLedger._id) &&
      mode === this.data.mode &&
      currentYear === this.data.currentYear &&
      currentMonth === this.data.currentMonth;

    const hasExistingData = Boolean(this._currentAnalysisRes);
    if (!silent) {
      if (hasExistingData) {
        if (this._periodSwitchTimer) clearTimeout(this._periodSwitchTimer);
        this.setData({ loadError: false });
        this._periodSwitchTimer = setTimeout(() => {
          if (isCurrent()) this.setData({ periodSwitching: true });
        }, 150);
      } else {
        this.setData({ loading: true, loadError: false });
      }
    }

    try {
      const res = await callCloud(
        "ledger/analysis/get",
        {
          ledgerId,
          mode,
          anchor: mode === "all" ? undefined : anchor,
          analysisView: true,
          analysisType: "expense",
          ...(mode === "all" ? { autoTrend: true } : {}),
        },
        { showError: false }
      );

      if (!isCurrent()) return;

      if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
        throw new Error("统计数据不可用");
      }

      this.setCachedAnalysis(res);
      this._currentAnalysisRes = res;
      if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
      this.renderAnalysisData(res, this.data.type);
      this.schedulePrevMonthPrefetch();
    } catch (err) {
      if (!isCurrent()) return;
      console.error("loadAnalysisData error:", err);
      if (!silent) {
        if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
        const hasFallback = Boolean(this._currentAnalysisRes);
        this.setData({
          loading: false,
          periodSwitching: false,
          refreshing: false,
          loadError: !hasFallback,
        });
        if (hasFallback && wx.showToast) {
          wx.showToast({ title: "刷新失败，请稍后重试", icon: "none" });
        }
      } else {
        this.setData({ refreshing: false });
      }
    }
  },

  /**
   * 将分析响应渲染至视图状态 (同步执行，0ms 响应)
   */
  renderAnalysisData(res, type) {
    if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
      throw new Error("统计数据不可用");
    }
    const overview = res.overview || {};
    const dashboard = (res && res.dashboard) || {};

    const rawExpenseCategories = (res && res.categories) || (dashboard.type === "expense" ? dashboard.categories : []) || [];
    const rawIncomeCategories = (res && res.incomeCategories) || (dashboard.type === "income" ? dashboard.categories : []) || [];

    // 提取支出与收入金额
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

    // 计算平均值
    let averageAmount = "0.00";
    let averageLabel = "";
    if (type === "expense") {
      averageLabel = this.data.mode === "month" ? "日均支出" : this.data.mode === "year" ? "月均支出" : "笔均支出";
    } else if (type === "income") {
      averageLabel = this.data.mode === "month" ? "日均收入" : this.data.mode === "year" ? "月均收入" : "笔均收入";
    } else {
      averageLabel = this.data.mode === "month" ? "日均结余" : this.data.mode === "year" ? "月均结余" : "笔均结余";
    }

    if (this.data.mode === "month") {
      const now = new Date();
      let days = 30;
      if (this.data.currentYear === now.getFullYear() && this.data.currentMonth === now.getMonth() + 1) {
        days = Math.max(1, now.getDate());
      } else {
        days = new Date(this.data.currentYear, this.data.currentMonth, 0).getDate();
      }
      averageAmount = (totalNum / days).toFixed(2);
    } else if (this.data.mode === "year") {
      averageAmount = (totalNum / 12).toFixed(2);
    } else {
      averageAmount = totalCount > 0 ? (totalNum / totalCount).toFixed(2) : "0.00";
    }

    const isNegativeAvg = type === "balance" && isNegativeBalance && Number(averageAmount) !== 0;
    const averageDisplay = (isNegativeAvg ? "-¥" : "¥") + Math.abs(Number(averageAmount || 0)).toFixed(2);

    // 结余构成
    const incomeTotal = incomeSum.toFixed(2);
    const expenseTotal = expenseSum.toFixed(2);
    const balanceTotal = (isNegativeBalance ? "-" : "") + Math.abs(balanceNet).toFixed(2);
    const savingsRate =
      incomeSum > 0
        ? (Math.round((balanceNet / incomeSum) * 1000) / 10).toFixed(1) + "%"
        : "不可计算";

    // 分类列表构建（图标标识优先于分类名，并与 dashboard.categories 互补兼容旧云函数）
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
    const isCurrentPeriod = Boolean(this.data.isCurrentPeriod);
    const today = this.getTodayParts();

    const catBudgetById = new Map();
    const catBudgetByName = new Map();
    if (
      type === "expense" &&
      this.data.mode === "month" &&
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
          if (this.data.mode !== "all" && previousAmount > 0 && Math.abs(amt - previousAmount) >= 0.01) {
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

    // 分类占比环形图：分类总数 <= MAX_PIE_SLICES 时全量展示真实分类，不把单个尾部分类强行归为“其他”；
    // 超过 MAX_PIE_SLICES 时保留前 (MAX_PIE_SLICES - 1) 项，其余多项归并为“其余N类”，避免与真实“其他”分类重名冲突。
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

      pieSelectedIndex = Math.min(this.data.pieSelectedIndex || 0, pieCategories.length - 1);
      selectedPieItem = pieCategories[pieSelectedIndex] || pieCategories[0];
    }

    // 趋势图数据 (月: 当月每日；年: 当年每月；全部: 全历史自动分桶)
    const trendData = buildTrendSeries({
      res,
      mode: this.data.mode,
      type,
    });
    const trendBars = trendData.bars;
    const maxTrend = trendData.maxTrendVal;
    const trendSelectedIndex = trendData.selectedIndex;
    const trendAverageVal = trendData.averageVal;
    const trendAverageFormatted = trendData.averageFormatted;
    const selectedTrendPoint = trendBars[trendSelectedIndex] || null;

    this._currentRange = res.range || null;
    const allRangeLabel =
      this.data.mode === "all" ? this.formatAllRangeLabel(res.recordRange) : this.data.allRangeLabel;

    const comparisonBadge = buildComparisonBadge({
      comparison: res.comparison,
      mode: this.data.mode,
      type,
      hideAmounts,
    });
    const budgetPace = buildBudgetPace({
      budget: res.budget,
      recentMonths: res.recentMonths,
      mode: this.data.mode,
      type,
      isCurrentPeriod,
      currentYear: this.data.currentYear,
      currentMonth: this.data.currentMonth,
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

    const totalFlow = incomeSum + expenseSum;
    const incomeRatioPct = totalFlow > 0 ? Math.round((incomeSum * 100) / totalFlow) : 50;
    const expenseRatioPct = totalFlow > 0 ? 100 - incomeRatioPct : 50;
    const balanceTakeaway =
      incomeSum > 0
        ? balanceNet >= 0
          ? `本期存下收入的 ${hideAmounts ? "••••" : savingsRate}，继续保持`
          : "本期支出超出收入，建议关注消费节奏"
        : "本期暂无收入记录";

    const diagnosticItems = buildSmartDiagnostics({
      mode: this.data.mode,
      type,
      overview: { ...overview, dayCount: overview.dayCount || 30 },
      comparison: res.comparison,
      categoriesList,
      topRecords: topRecordsList,
      budgetPace,
      isOwner,
      hideAmounts,
    });
    const deepReport = buildDeepReport({
      mode: this.data.mode,
      type,
      periodLabel: this.data.mode === "all" ? allRangeLabel : this.data.displayPeriod,
      overview,
      comparison: res.comparison,
      comparisonBadge,
      categoriesList,
      topRecords: topRecordsList,
      budgetPace,
      isOwner,
      hideAmounts,
    });
    const topRecordsSummary = buildTopRecordsSummary({
      topRecords: topRecordsList,
      periodTotal: periodBaseTotal,
      hideAmounts,
    });

    const anchor = this.getCurrentInsightAnchor();
    const currentSyncRevision = Number(
      res.snapshotRevision || (this.data.currentLedger && this.data.currentLedger.syncRevision) || 0
    );
    const aiBriefKey = this.getAiBriefCacheKey();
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
    const isBriefGeneratingHere = Boolean(this._loadingAiBriefKey === aiBriefKey && this.data.aiBriefLoading);
    const alreadyLoadedBrief = Boolean(this._loadedAiBriefKey === aiBriefKey && cachedAiBrief);
    this._latestAiBriefContext = { ledgerId, mode: this.data.mode, anchor, type: "all" };
    const cachedAiBriefView = cachedAiBrief ? this.buildAiBriefView(cachedAiBrief, membersList, type) : null;

    if (this._periodSwitchTimer) { clearTimeout(this._periodSwitchTimer); this._periodSwitchTimer = null; }
    this.setData({
      loading: false,
      periodSwitching: false,
      refreshing: false,
      loadError: false,
      aiBriefLoading: isBriefGeneratingHere,
      aiBriefCanGenerate: false,
      aiBriefGenerating: false,
      aiBriefError: "",
      aiBrief: cachedAiBrief,
      aiBriefView: cachedAiBriefView,
      showAiBriefSheet: false,
      expandedBriefSection: "",
      allRangeLabel,
      isSharedLedger,
      isOwner,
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
      diagnosticItems,
      deepReport,
      topRecordsSummary,
      categoriesList,
      hasData: nextHasData,
      dimTab,
      dimTabs,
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
    }, () => {
      if (ledgerId && !hideAmounts && !this.data.aiBriefLoading && !alreadyLoadedBrief) {
        this.loadPersistedAiBrief({
          ledgerId,
          mode: this.data.mode,
          anchor,
          type: "all",
          cacheKey: aiBriefKey,
        });
      }
      this.drawTrendWaveChart();
    });
  },

  /**
   * 选择趋势曲线节点
   */
  onSelectTrendPoint(e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    const bars = this.data.trendBars || [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= bars.length) return;
    if (idx === this.data.trendSelectedIndex) return;
    this.setData({
      trendSelectedIndex: idx,
      selectedTrendPoint: bars[idx],
    }, () => {
      this.drawTrendWaveChart();
    });
  },

  /**
   * 点击曲线画布自动吸附最近节点
   */
  onTrendCanvasTap(e) {
    const pts = this._trendCanvasPoints;
    if (!Array.isArray(pts) || pts.length === 0) return;
    const detailX = e && e.detail && typeof e.detail.x === "number" ? e.detail.x : null;
    if (detailX === null || typeof this._trendCanvasLeft !== 'number') return;
    const localX = detailX - this._trendCanvasLeft;
    let bestIdx = 0;
    let bestDist = Infinity;
    pts.forEach((pt, idx) => {
      const dist = Math.abs(pt.x - localX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    const bars = this.data.trendBars || [];
    if (bars[bestIdx]) {
      this.setData({
        trendSelectedIndex: bestIdx,
        selectedTrendPoint: bars[bestIdx],
      }, () => {
        this.drawTrendWaveChart();
      });
    }
  },

  /**
   * Canvas 2D 绘制平滑波动趋势曲线与柔和面积渐变
   */
  drawTrendWaveChart() {
    const bars = this.data.trendBars || [];
    if (bars.length === 0) return;
    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") return;
    const query = typeof this.createSelectorQuery === "function"
      ? this.createSelectorQuery()
      : wx.createSelectorQuery().in(this);
    if (!query || typeof query.select !== "function") return;

    query
      .select("#trendWaveCanvas")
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
        this._trendCanvasLeft = target.left || 0;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        const appState = this.data.appearance || {};
        const type = this.data.type;
        const strokeColor =
          type === "income"
            ? (appState.incomeColor || "#EF4444")
            : type === "balance"
              ? (appState.primaryColor || "#F8C91C")
              : (appState.expenseColor || "#22C55E");

        const values = bars.map((b) => Number(b.value || 0));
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
        this._trendCanvasPoints = points;

        // 1. 均值虚线参考线
        const avgVal = Number(this.data.trendAverageVal || 0);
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

        // 2. 平滑三次贝塞尔波动曲线路径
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

        // 3. 曲线下方柔和垂直渐变面积填充
        traceCurve();
        ctx.lineTo(points[points.length - 1].x, height - padB);
        ctx.lineTo(points[0].x, height - padB);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, padT, 0, height - padB);
        grad.addColorStop(0, `${strokeColor}40`);
        grad.addColorStop(1, `${strokeColor}03`);
        ctx.fillStyle = grad;
        ctx.fill();

        // 4. 绘制主曲线
        traceCurve();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();

        // 5. 绘制节点圆点与当前选中态光晕
        const selectedIdx = this.data.trendSelectedIndex || 0;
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
      });
  },

  onSwitchDimTab(e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.dimTab) return;
    this.setData({ dimTab: tab });
  },

  onDiagnosticTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const actionType = ds.actionType || "";
    const actionValue = ds.actionValue || "";
    if (actionType === "budget") {
      this.goToBudget();
    } else if (actionType === "category" && actionValue) {
      this.onCategoryClick({ currentTarget: { dataset: { category: actionValue } } });
    } else if (actionType === "top-sheet") {
      this.onOpenTopRecordsSheet();
    } else if (actionType === "dim" && actionValue) {
      this.setData({ dimTab: actionValue });
    } else if (actionType === "type" && actionValue) {
      this.onTypeChange({ currentTarget: { dataset: { type: actionValue } } });
    }
  },

  onOpenReportSheet() {
    if (!this.data.deepReport) return;
    this.setData({ showReportSheet: true, showTopRecordsSheet: false });
  },

  onCloseReportSheet() {
    this.setData({ showReportSheet: false });
  },

  onOpenTopRecordsSheet() {
    if (!this.data.topRecordsList || !this.data.topRecordsList.length) return;
    this.setData({ showTopRecordsSheet: true, showReportSheet: false });
  },

  onCloseTopRecordsSheet() {
    this.setData({ showTopRecordsSheet: false });
  },

  goToBudget() {
    if (this.data.showReportSheet || this.data.showTopRecordsSheet) {
      this.setData({ showReportSheet: false, showTopRecordsSheet: false });
    }
    wx.navigateTo({ url: "/pkg-ledger/budget/budget" });
  },

  onTopRecordClick(e) {
    const idx = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.index);
    const item = (this.data.topRecordsList || [])[idx];
    if (!item || !item._id) return;
    if (this.data.showTopRecordsSheet) {
      this.setData({ showTopRecordsSheet: false });
    }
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
    const accountName = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.account;
    if (!accountName) return;
    const { currentLedger, type, mode, currentYear, currentMonth } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    let start = "";
    let end = "";
    if (this._currentRange && this._currentRange.start && this._currentRange.end) {
      start = this._currentRange.start;
      end = this._currentRange.end;
    } else if (mode === "month") {
      const nextY = currentMonth === 12 ? currentYear + 1 : currentYear;
      const nextM = currentMonth === 12 ? 1 : currentMonth + 1;
      start = `${currentYear}-${String(currentMonth).padStart(2, "0")}-01`;
      end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
    } else if (mode === "year") {
      start = `${currentYear}-01-01`;
      end = `${currentYear + 1}-01-01`;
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

  onMemberClick() {
    const { currentLedger, type, mode, currentYear, currentMonth } = this.data;
    const ledgerId = currentLedger ? currentLedger._id : "";
    let start = "";
    let end = "";
    if (this._currentRange && this._currentRange.start && this._currentRange.end) {
      start = this._currentRange.start;
      end = this._currentRange.end;
    } else if (mode === "month") {
      const nextY = currentMonth === 12 ? currentYear + 1 : currentYear;
      const nextM = currentMonth === 12 ? 1 : currentMonth + 1;
      start = `${currentYear}-${String(currentMonth).padStart(2, "0")}-01`;
      end = `${nextY}-${String(nextM).padStart(2, "0")}-01`;
    } else if (mode === "year") {
      start = `${currentYear}-01-01`;
      end = `${currentYear + 1}-01-01`;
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
    this.loadAnalysisData();
  },

  buildAiBriefView(aiBrief, members = this.data.membersList, activeType = this.data.type) {
    if (!aiBrief || typeof aiBrief !== "object") return null;
    const {
      buildFinancialBriefSections,
      buildFinancialBriefSnapshotView,
    } = require("../../utils/financial-brief-view");
    const hasCashflowBalance = Boolean(
      aiBrief.evidenceSnapshot &&
      aiBrief.evidenceSnapshot.cashflow &&
      aiBrief.evidenceSnapshot.cashflow.balanceCents !== undefined
    );
    const snapshotView = hasCashflowBalance
      ? buildFinancialBriefSnapshotView(aiBrief)
      : { snapshot: [], meters: [] };
    const rawHighlights = Array.isArray(aiBrief.highlights) ? aiBrief.highlights : [];
    const orderedHighlights = activeType
      ? [
          ...rawHighlights.filter(item => item && item.dimension === activeType),
          ...rawHighlights.filter(item => !item || item.dimension !== activeType),
        ]
      : rawHighlights;
    return {
      snapshot: snapshotView.snapshot,
      snapshotMeters: snapshotView.meters,
      sections: buildFinancialBriefSections(aiBrief, members),
      summarySegments: splitInsightHighlightSegments(aiBrief.summary),
      highlights: orderedHighlights.map((item) => ({
        ...item,
        badgeText: formatInsightToneBadge(item.tone),
        detailSegments: splitInsightHighlightSegments(item.detail),
      })),
      suggestions: (Array.isArray(aiBrief.suggestions) ? aiBrief.suggestions : []).map((text, idx) => ({
        indexLabel: String(idx + 1).padStart(2, "0"),
        segments: splitInsightHighlightSegments(text),
      })),
    };
  },

  async loadPersistedAiBrief({ ledgerId, mode, anchor, type, cacheKey }) {
    if (!ledgerId || !cacheKey || this.data.hideAmounts || this._hidden) return;
    clearTimeout(this._briefPollTimer);
    const reqId = (this._aiBriefRequestId || 0) + 1;
    this._aiBriefRequestId = reqId;
    try {
      const res = await callCloud(
        "ai/analysis/insight/get",
        { ledgerId, mode, anchor, type, schemaVersion: 2 },
        { showError: false }
      );
      if (this._unloaded || this._hidden || this.data.hideAmounts || reqId !== this._aiBriefRequestId || this.getAiBriefCacheKey() !== cacheKey) {
        return;
      }
      this.setData({ aiBriefCanGenerate: Boolean(res && res.canGenerate),
        aiBriefGenerating: Boolean(res && res.generating), aiBriefError: "" });
      if (res && res.generating) {
        this._briefPollTimer = setTimeout(() => {
          if (!this._hidden && this.getAiBriefCacheKey() === cacheKey && !this.data.hideAmounts) {
            this.loadPersistedAiBrief({ ledgerId, mode, anchor, type, cacheKey });
          }
        }, 2500);
      }
      const insight = res && res.insight ? res.insight : null;
      this._loadedAiBriefKey = cacheKey;
      if (insight) {
        this.getAiBriefCache().set(cacheKey, insight);
        if (this.getAiBriefCache().size > 24) this.getAiBriefCache().delete(this.getAiBriefCache().keys().next().value);
        this.setData({
          aiBrief: insight,
          aiBriefView: this.buildAiBriefView(insight, this.data.membersList, this.data.type),
        });
      } else {
        this.getAiBriefCache().delete(cacheKey);
        this.setData({ aiBrief: null, aiBriefView: null });
      }
    } catch (_) {
      // 落库读取失败时保留当前已有的快照，不影响主统计图表展示
    }
  },

  noop() {},

  onOpenAiBriefSheet() {
    if (this.data.hideAmounts || this.data.aiBriefLoading || !this.data.aiBrief) return;
    this.setData({ showAiBriefSheet: true });
  },

  toggleBriefSection(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedBriefSection: this.data.expandedBriefSection === id ? "" : id });
  },

  onOpenBriefEvidence(e) {
    if (this.data.hideAmounts || !this.data.aiBrief || !this.data.aiBrief.evidenceSnapshot) return;
    const { section, index } = e.currentTarget.dataset;
    const item = this.data.aiBriefView.sections.find(entry => entry.id === section);
    const filter = item && item.rows[index] && item.rows[index].filter;
    const brief = this.data.aiBrief;
    if (!filter || !brief.periodRange || !brief.periodRange.start || !this.data.currentLedger || brief.ledgerId !== this.data.currentLedger._id) return;
    if (filter.budgetPage) {
      wx.navigateTo({ url: "/pkg-ledger/budget/budget" });
      return;
    }
    if (filter.recordId) {
      wx.navigateTo({ url: "/pkg-record/record/detail?id=" + encodeURIComponent(filter.recordId) + "&ledgerId=" + encodeURIComponent(brief.ledgerId) });
      return;
    }
    const params = { ledgerId: brief.ledgerId, start: brief.periodRange.start, end: brief.periodRange.end, ...filter };
    const query = Object.keys(params).map(key => key + "=" + encodeURIComponent(params[key])).join("&");
    wx.navigateTo({ url: "/pkg-record/record/search?" + query });
  },

  onCloseAiBriefSheet() {
    if (!this.data.showAiBriefSheet) return;
    this.setData({ showAiBriefSheet: false });
  },

  async onGenerateAiBrief() {
    if (this.data.aiBriefLoading || this.data.aiBriefGenerating || !this.data.aiBriefCanGenerate) return;
    if (this.data.hideAmounts) {
      wx.showToast({ title: "隐私模式下已隐藏 AI 简报", icon: "none" });
      return;
    }
    const ctx = this._latestAiBriefContext;
    if (!ctx || !ctx.ledgerId) return;

    const reqId = (this._aiBriefRequestId || 0) + 1;
    this._aiBriefRequestId = reqId;
    const cacheKey = this.getAiBriefCacheKey();
    this._loadingAiBriefKey = cacheKey;
    const briefTone = (getAppearance() && getAppearance().briefTone) || "gentle";

    this.setData({
      aiBriefLoading: true,
      aiBriefError: "",
      showAiBriefSheet: false,
      expandedBriefSection: "",
    });

    try {
      const res = await callCloud("ai/analysis/insight", {
        ledgerId: ctx.ledgerId,
        mode: ctx.mode,
        anchor: ctx.anchor,
        type: "all",
        tone: briefTone,
        schemaVersion: 2,
        force: Boolean(this.data.aiBrief),
      }, {
        showError: false,
        timeoutMs: 20000,
      });
      if (this._loadingAiBriefKey === cacheKey) this._loadingAiBriefKey = "";
      if (this._unloaded || this._hidden || this.data.hideAmounts || reqId !== this._aiBriefRequestId || this.getAiBriefCacheKey() !== cacheKey) {
        return;
      }
      this._loadedAiBriefKey = cacheKey;
      this.getAiBriefCache().set(cacheKey, res);
      if (this.getAiBriefCache().size > 24) this.getAiBriefCache().delete(this.getAiBriefCache().keys().next().value);
      this.setData({
        aiBriefLoading: false,
        aiBriefError: "",
        aiBrief: res,
        aiBriefView: this.buildAiBriefView(res, this.data.membersList, this.data.type),
        showAiBriefSheet: true,
      });
    } catch (error) {
      if (this._loadingAiBriefKey === cacheKey) this._loadingAiBriefKey = "";
      if (this._unloaded || this._hidden || this.data.hideAmounts || reqId !== this._aiBriefRequestId || this.getAiBriefCacheKey() !== cacheKey) {
        return;
      }
      this.setData({
        aiBriefLoading: false,
        aiBriefError: formatAiBriefErrorMessage(error),
      });
      if (error.code === "BRIEF_GENERATING") this.loadPersistedAiBrief({ ...ctx, cacheKey });
    }
  },

  /**
   * 下拉刷新
   */
  async onPullDownRefresh() {
    this.setData({ refreshing: true });
    this.invalidateCache(this.data.currentLedger ? this.data.currentLedger._id : undefined);
    await this.loadAnalysisData({ silent: false });
    wx.stopPullDownRefresh();
  },
});
