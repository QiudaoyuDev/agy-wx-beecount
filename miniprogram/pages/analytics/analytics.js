/**
 * 悦记 - 洞察分析 (pages/analytics/analytics.js)
 * 1:1 对齐 Flutter BeeCount AnalyticsPage (tabInsights)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { getCategoryMeta } = require("../../utils/icons");

Page({
  data: {
    currentLedger: null,
    mode: "month", // "month" | "year" | "all"
    type: "expense", // "expense" | "income"
    currentYear: 2026,
    currentMonth: 11,
    displayPeriod: "2026年11月",
    loading: true,
    refreshing: false,

    // 统计总览卡片
    totalAmount: "0.00",
    totalCount: 0,
    averageAmount: "0.00",
    averageLabel: "日均支出",

    // 分类排行榜
    categoriesList: [],
    hasData: false,

    // 趋势迷你柱状图
    trendBars: [],
    maxTrendVal: 1,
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

    app.whenLoginReady((loginData) => {
      if (loginData.currentLedger) {
        this.setData({ currentLedger: loginData.currentLedger });
      }
      this.loadAnalysisData();
    });
  },

  onShow() {
    if (app.globalData.isLoggedIn) {
      if (app.globalData.currentLedger) {
        this.setData({ currentLedger: app.globalData.currentLedger });
      }
      this.loadAnalysisData(false);
    }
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
   * 切换时间维度 (月 / 年 / 全部)
   */
  onModeChange(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.mode) return;
    this.setData({ mode, loading: true }, () => {
      this.updateDisplayPeriod();
      this.loadAnalysisData();
    });
  },

  /**
   * 切换类型 (支出 / 收入)
   */
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.type) return;
    this.setData({ type, loading: true }, () => {
      this.loadAnalysisData();
    });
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
      this.setData({ currentYear: nextY, currentMonth: nextM, loading: true }, () => {
        this.updateDisplayPeriod();
        this.loadAnalysisData();
      });
    } else if (mode === "year") {
      this.setData({ currentYear: currentYear - 1, loading: true }, () => {
        this.updateDisplayPeriod();
        this.loadAnalysisData();
      });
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
      this.setData({ currentYear: nextY, currentMonth: nextM, loading: true }, () => {
        this.updateDisplayPeriod();
        this.loadAnalysisData();
      });
    } else if (mode === "year") {
      this.setData({ currentYear: currentYear + 1, loading: true }, () => {
        this.updateDisplayPeriod();
        this.loadAnalysisData();
      });
    }
  },

  /**
   * 加载分析数据
   */
  async loadAnalysisData(showLoading = true) {
    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      const { currentLedger, mode, type, currentYear, currentMonth } = this.data;
      const ledgerId = currentLedger ? currentLedger._id : undefined;

      const anchor = `${currentYear}-${String(currentMonth).padStart(2, "0")}-01`;

      const res = await callCloud(
        "ledger/analysis/get",
        {
          ledgerId,
          mode,
          anchor,
          analysisView: true,
          analysisType: type,
        },
        { showError: false }
      );

      const isExpense = type === "expense";
      const overview = (res && res.overview) || {};
      const dashboard = (res && res.dashboard) || {};

      // 获取对应分类列表 (兼容 res.categories / incomeCategories 及 dashboard)
      const rawCategories = isExpense
        ? (res && res.categories) || (dashboard.type === "expense" ? dashboard.categories : [])
        : (res && res.incomeCategories) || (dashboard.type === "income" ? dashboard.categories : []);

      // 提取分类金额与笔数兜底
      let categoriesSum = 0;
      let categoriesCount = 0;
      if (Array.isArray(rawCategories)) {
        rawCategories.forEach((item) => {
          categoriesSum += Number(item.amount || 0);
          categoriesCount += Number(item.count || item.recordCount || 1);
        });
      }

      // 计算当前类型总金额（优先从 overview 取，次选 dashboard，再次降级到分类聚合求和）
      let totalNum = 0;
      if (isExpense) {
        if (overview.expense !== undefined && overview.expense !== null) {
          totalNum = Number(overview.expense);
        } else if (dashboard.type === "expense" && dashboard.total !== undefined) {
          totalNum = Number(dashboard.total);
        } else if (res && res.expense !== undefined) {
          totalNum = Number(res.expense);
        } else {
          totalNum = categoriesSum;
        }
      } else {
        if (overview.income !== undefined && overview.income !== null) {
          totalNum = Number(overview.income);
        } else if (dashboard.type === "income" && dashboard.total !== undefined) {
          totalNum = Number(dashboard.total);
        } else if (res && res.income !== undefined) {
          totalNum = Number(res.income);
        } else {
          totalNum = categoriesSum;
        }
      }
      const totalAmount = totalNum.toFixed(2);

      // 计算记账笔数
      let totalCount = 0;
      if (isExpense) {
        if (overview.expenseCount !== undefined) {
          totalCount = Number(overview.expenseCount);
        } else if (dashboard.type === "expense" && dashboard.recordCount !== undefined) {
          totalCount = Number(dashboard.recordCount);
        } else if (res && res.expenseCount !== undefined) {
          totalCount = Number(res.expenseCount);
        } else if (res && res.count !== undefined) {
          totalCount = Number(res.count);
        } else {
          totalCount = categoriesCount;
        }
      } else {
        if (overview.recordCount !== undefined && overview.expenseCount !== undefined) {
          totalCount = Math.max(0, Number(overview.recordCount) - Number(overview.expenseCount));
        } else if (dashboard.type === "income" && dashboard.recordCount !== undefined) {
          totalCount = Number(dashboard.recordCount);
        } else if (res && res.incomeCount !== undefined) {
          totalCount = Number(res.incomeCount);
        } else {
          totalCount = categoriesCount;
        }
      }

      // 计算平均值
      let averageAmount = "0.00";
      let averageLabel = isExpense ? "日均支出" : "日均收入";
      if (mode === "month") {
        const now = new Date();
        let days = 30;
        if (currentYear === now.getFullYear() && currentMonth === now.getMonth() + 1) {
          days = Math.max(1, now.getDate());
        } else {
          days = new Date(currentYear, currentMonth, 0).getDate();
        }
        averageAmount = (totalNum / days).toFixed(2);
      } else if (mode === "year") {
        averageLabel = isExpense ? "月均支出" : "月均收入";
        averageAmount = (totalNum / 12).toFixed(2);
      } else {
        averageLabel = isExpense ? "笔均支出" : "笔均收入";
        averageAmount = totalCount > 0 ? (totalNum / totalCount).toFixed(2) : "0.00";
      }

      let categoriesList = [];
      if (Array.isArray(rawCategories) && rawCategories.length > 0) {
        categoriesList = rawCategories.map((item, idx) => {
          const meta = getCategoryMeta(item.name || item.icon);
          const amt = Number(item.amount || 0);
          const percentVal = totalNum > 0
            ? Math.round((amt / totalNum) * 1000) / 10
            : (item.rate !== undefined ? Number(item.rate) : 0);
          return {
            rank: idx + 1,
            name: item.name || meta.name,
            amount: amt.toFixed(2),
            count: item.count || item.recordCount || 1,
            rate: Math.min(100, Math.max(2, Math.round(percentVal))),
            percent: `${percentVal.toFixed(1)}%`,
            emoji: meta.emoji,
            color: meta.color,
          };
        });
      }

      // 趋势柱状图数据处理 (最近6个月趋势)
      let trendBars = [];
      let maxTrend = 1;
      if (Array.isArray(res.recentMonths) && res.recentMonths.length > 0) {
        res.recentMonths.forEach((m) => {
          const val = isExpense ? Number(m.expense || 0) : Number(m.income || 0);
          if (val > maxTrend) maxTrend = val;
        });

        const activeKey = `${currentYear}-${String(currentMonth).padStart(2, "0")}`;
        trendBars = res.recentMonths.map((m) => {
          const val = isExpense ? Number(m.expense || 0) : Number(m.income || 0);
          const heightPercent = maxTrend > 0 ? Math.max(8, Math.round((val / maxTrend) * 100)) : 8;
          return {
            label: m.label,
            amount: val.toFixed(0),
            height: heightPercent,
            isActive: m.key === activeKey,
          };
        });
      }

      this.setData({
        loading: false,
        refreshing: false,
        totalAmount,
        totalCount,
        averageAmount,
        averageLabel,
        categoriesList,
        hasData: categoriesList.length > 0,
        trendBars,
        maxTrendVal: maxTrend,
      });
    } catch (err) {
      console.error("loadAnalysisData error:", err);
      this.setData({ loading: false, refreshing: false });
    }
  },

  /**
   * 下拉刷新
   */
  async onPullDownRefresh() {
    this.setData({ refreshing: true });
    await this.loadAnalysisData(false);
    wx.stopPullDownRefresh();
  },
});
