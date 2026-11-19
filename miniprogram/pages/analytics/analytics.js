/**
 * 悦记 - 洞察分析 (pages/analytics/analytics.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { getCategoryMeta } = require("../../utils/icons");

Page({
  data: {
    currentLedger: null,
    mode: "month", // "month" | "year" | "all"
    type: "expense", // "expense" | "income" | "balance"
    currentYear: 2026,
    currentMonth: 11,
    displayPeriod: "2026年11月",
    loading: true,
    refreshing: false,
    loadError: false,

    // 统计总览卡片
    totalAmount: "0.00",
    totalCount: 0,
    averageAmount: "0.00",
    averageLabel: "日均支出",
    isNegativeBalance: false,
    balanceSign: "",

    // 结余构成方程专用字段
    incomeTotal: "0.00",
    expenseTotal: "0.00",
    balanceTotal: "0.00",
    savingsRate: "0.0%",

    // 分类排行榜
    categoriesList: [],
    hasData: false,

    // 分类占比环形图 (BeeAnalyticsProportion / Donut Chart)
    pieCategories: [],
    pieSelectedIndex: 0,
    selectedPieItem: null,
    pieGradientStyle: "",
    hasPieData: false,

    // 趋势迷你柱状图
    trendBars: [],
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

  getCachedAnalysis() {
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
    return entry.res;
  },

  setCachedAnalysis(res) {
    const cache = this.getAnalysisCache();
    const key = this.getCacheKey();
    const ledgerId = this.data.currentLedger ? this.data.currentLedger._id : "";
    const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
    cache.set(key, {
      res,
      ledgerId,
      syncRevision: res.snapshotRevision || (this.data.currentLedger && this.data.currentLedger.syncRevision),
      dashboardRevision: currentDashRev,
      timestamp: Date.now(),
    });
  },

  invalidateCache(ledgerId) {
    this._currentAnalysisRes = null;
    const cache = this.getAnalysisCache();
    if (!ledgerId) {
      cache.clear();
      return;
    }
    for (const [key, value] of cache.entries()) {
      if (value.ledgerId === ledgerId) {
        cache.delete(key);
      }
    }
  },

  onLoad() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    this.setData({
      currentYear,
      currentMonth,
    });
    this.updateDisplayPeriod();

    this._cancelLoginWait = app.whenLoginReady((loginData) => {
      if (this._unloaded || this._hidden) return;
      if (loginData.currentLedger) {
        this.setData({ currentLedger: loginData.currentLedger });
      }
      this.loadAnalysisData();
    });
  },

  onShow() {
    this._hidden = false;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    if (app.globalData.isLoggedIn) {
      const currentLedger = app.globalData.currentLedger || null;
      const ledgerId = currentLedger ? currentLedger._id : undefined;
      const currentDashRev = app.getDashboardCacheRevision ? app.getDashboardCacheRevision(ledgerId) : 0;
      const isDashRevChanged = this._lastDashboardRevision !== undefined && this._lastDashboardRevision !== currentDashRev;
      const isSyncRevChanged = this._lastSyncRevision !== undefined && currentLedger && currentLedger.syncRevision && this._lastSyncRevision !== currentLedger.syncRevision;
      const isLedgerChanged = this._lastLedgerId !== undefined && this._lastLedgerId !== ledgerId;

      if (isDashRevChanged || isSyncRevChanged || isLedgerChanged) {
        this.invalidateCache(ledgerId);
      }

      this._lastDashboardRevision = currentDashRev;
      this._lastSyncRevision = currentLedger ? currentLedger.syncRevision : null;
      this._lastLedgerId = ledgerId;

      this.setData({ currentLedger });
      const cached = this.getCachedAnalysis();
      if (cached) {
        this._currentAnalysisRes = cached;
        this.renderAnalysisData(cached, this.data.type);
        this.loadAnalysisData({ silent: true });
      } else {
        this.loadAnalysisData();
      }
    }
  },

  onHide() {
    this._hidden = true;
    this._analysisSequence = (this._analysisSequence || 0) + 1;
  },

  onUnload() {
    this._unloaded = true;
    this._analysisSequence = (this._analysisSequence || 0) + 1;
    if (this._cancelLoginWait) this._cancelLoginWait();
  },

  /**
   * 更新当前周期文本描述
   */
  updateDisplayPeriod() {
    const { mode, currentYear, currentMonth } = this.data;
    let display = "";
    if (mode === "month") {
      display = `${currentYear}年${currentMonth}月`;
    } else if (mode === "year") {
      display = `${currentYear}年`;
    } else {
      display = "全部历史";
    }
    this.setData({ displayPeriod: display });
  },

  /**
   * 周期切换核心调度 (stale-while-revalidate 机制)
   */
  switchPeriod(updateState) {
    this.setData(updateState, () => {
      this.updateDisplayPeriod();
      const cached = this.getCachedAnalysis();
      if (cached) {
        this._currentAnalysisRes = cached;
        this.renderAnalysisData(cached, this.data.type);
        this.loadAnalysisData({ silent: true });
      } else {
        this.loadAnalysisData({ silent: false });
      }
    });
  },

  /**
   * 切换时间维度 (月 / 年 / 全部)
   */
  onModeChange(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.mode) return;
    this.switchPeriod({ mode, pieSelectedIndex: 0 });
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
      this.switchPeriod({ currentYear: nextY, currentMonth: nextM, pieSelectedIndex: 0 });
    } else if (mode === "year") {
      this.switchPeriod({ currentYear: currentYear - 1, pieSelectedIndex: 0 });
    }
  },

  /**
   * 后一个周期 (>)
   */
  onNextPeriod() {
    const { mode, currentYear, currentMonth } = this.data;
    if (mode === "month") {
      let nextM = currentMonth + 1;
      let nextY = currentYear;
      if (nextM > 12) {
        nextM = 1;
        nextY += 1;
      }
      this.switchPeriod({ currentYear: nextY, currentMonth: nextM, pieSelectedIndex: 0 });
    } else if (mode === "year") {
      this.switchPeriod({ currentYear: currentYear + 1, pieSelectedIndex: 0 });
    }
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
    if (!categoryName || categoryName === "其余分类") return;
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
      url: `/pages/record/search?${queryParts.join("&")}`,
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

    if (!silent) {
      this.setData({ loading: true, loadError: false });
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
        },
        { showError: false }
      );

      if (!isCurrent()) return;

      if (!res || res.noLedger || (!res.overview && res.income === undefined && res.expense === undefined)) {
        throw new Error("统计数据不可用");
      }

      this.setCachedAnalysis(res);
      this._currentAnalysisRes = res;
      this.renderAnalysisData(res, this.data.type);
    } catch (err) {
      if (!isCurrent()) return;
      console.error("loadAnalysisData error:", err);
      if (!silent) {
        this.setData({ loading: false, refreshing: false, loadError: true });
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

    if (type === "balance" && isNegativeBalance && Number(averageAmount) !== 0) {
      averageAmount = `-${averageAmount}`;
    }

    // 结余构成
    const incomeTotal = incomeSum.toFixed(2);
    const expenseTotal = expenseSum.toFixed(2);
    const balanceTotal = (isNegativeBalance ? "-" : "") + Math.abs(balanceNet).toFixed(2);
    const savingsRate =
      incomeSum > 0
        ? Math.max(0, Math.round((balanceNet / incomeSum) * 1000) / 10).toFixed(1) + "%"
        : "0.0%";

    // 分类列表构建
    const rawCategories = type === "income" ? rawIncomeCategories : rawExpenseCategories;
    let categoriesList = [];
    if (Array.isArray(rawCategories) && rawCategories.length > 0) {
      categoriesList = rawCategories
        .filter((item) => Number(item.amount || 0) > 0)
        .map((item, idx) => {
          const meta = getCategoryMeta(item.name || item.categoryIcon || item.icon);
          const amt = Number(item.amount || 0);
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
          return {
            rank: idx + 1,
            name: item.name || meta.name,
            amount: amt.toFixed(2),
            count,
            rate: Math.min(100, Math.max(3, Math.round(percentVal))),
            percent: `${percentVal.toFixed(1)}%`,
            iconPath: meta.iconPath || `/icons/category/${meta.icon || "category-other"}.svg`,
            color: meta.color || (this.data.appearance && this.data.appearance.primaryColor) || "#FACB16",
          };
        });
    }

    // 分类占比环形图
    let pieCategories = [];
    let pieGradientStyle = "";
    let selectedPieItem = null;
    let hasPieData = false;
    const targetTotal = type === "income" ? incomeSum : expenseSum;

    if (categoriesList.length > 0 && targetTotal > 0) {
      hasPieData = true;
      const topCategories = categoriesList.slice(0, 4);
      let topSum = 0;
      topCategories.forEach((cat) => {
        topSum += Number(cat.amount || 0);
      });

      const otherSum = Math.max(0, targetTotal - topSum);
      pieCategories = topCategories.map((cat) => {
        const amt = Number(cat.amount || 0);
        const percentVal = Math.round((amt / targetTotal) * 1000) / 10;
        return {
          name: cat.name,
          amount: cat.amount,
          percent: `${percentVal.toFixed(1)}%`,
          percentVal,
          color: cat.color,
          iconPath: cat.iconPath,
        };
      });

      if (categoriesList.length > 4 && otherSum > 0.005) {
        const otherPercent = Math.round((otherSum / targetTotal) * 1000) / 10;
        pieCategories.push({
          name: "其他",
          amount: otherSum.toFixed(2),
          percent: `${otherPercent.toFixed(1)}%`,
          percentVal: otherPercent,
          color: "#94A3B8",
          iconPath: "/icons/category/category-other.svg",
        });
      }

      let currentDeg = 0;
      const gradientStops = [];
      pieCategories.forEach((cat) => {
        const startDeg = currentDeg;
        const sweepDeg = (cat.percentVal / 100) * 360;
        const endDeg = Math.min(360, currentDeg + sweepDeg);
        currentDeg = endDeg;
        gradientStops.push(`${cat.color} ${startDeg.toFixed(1)}deg ${endDeg.toFixed(1)}deg`);
      });
      if (currentDeg < 360) {
        gradientStops.push(`#F3F4F5 ${currentDeg.toFixed(1)}deg 360deg`);
      }
      pieGradientStyle = `background: conic-gradient(${gradientStops.join(", ")});`;

      const curIndex = Math.min(this.data.pieSelectedIndex || 0, pieCategories.length - 1);
      selectedPieItem = pieCategories[curIndex] || pieCategories[0];
    }

    // 趋势图数据 (最近6个月趋势)
    let trendBars = [];
    let maxTrend = 1;
    if (Array.isArray(res.recentMonths) && res.recentMonths.length > 0) {
      res.recentMonths.forEach((m) => {
        let val = 0;
        if (type === "expense") {
          val = Number(m.expense || 0);
        } else if (type === "income") {
          val = Number(m.income || 0);
        } else {
          val = Math.abs(Number(m.income || 0) - Number(m.expense || 0));
        }
        if (val > maxTrend) maxTrend = val;
      });

      const activeKey = `${this.data.currentYear}-${String(this.data.currentMonth).padStart(2, "0")}`;
      trendBars = res.recentMonths.map((m) => {
        let val = 0;
        let isNegative = false;
        if (type === "expense") {
          val = Number(m.expense || 0);
        } else if (type === "income") {
          val = Number(m.income || 0);
        } else {
          const net = Number(m.income || 0) - Number(m.expense || 0);
          val = Math.abs(net);
          isNegative = net < 0;
        }
        const heightPercent = maxTrend > 0 ? Math.max(10, Math.round((val / maxTrend) * 100)) : 10;
        return {
          label: m.label,
          amount: (isNegative ? "-" : "") + val.toFixed(0),
          height: heightPercent,
          isNegative,
          isActive: m.key === activeKey,
        };
      });
    }

    this._currentRange = res.range || null;

    this.setData({
      loading: false,
      refreshing: false,
      loadError: false,
      totalAmount,
      totalCount,
      averageAmount,
      averageLabel,
      isNegativeBalance,
      balanceSign,
      incomeTotal,
      expenseTotal,
      balanceTotal,
      savingsRate,
      categoriesList,
      hasData: type === "balance" ? incomeSum > 0 || expenseSum > 0 : categoriesList.length > 0,
      trendBars,
      maxTrendVal: maxTrend,
      pieCategories,
      selectedPieItem,
      pieGradientStyle,
      hasPieData,
    });
  },

  retryAnalysis() {
    this.loadAnalysisData();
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
