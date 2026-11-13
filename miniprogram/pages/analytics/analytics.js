/**
 * 蜜蜂记账 - 收支图表分析 (pages/analytics/analytics.js)
 * 1:1 对齐 Flutter BeeCount AnalyticsPage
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
        },
        { showError: false }
      );

      const isExpense = type === "expense";
      const totalNum = isExpense ? Number(res.expense || 0) : Number(res.income || 0);
      const totalAmount = totalNum.toFixed(2);
      const totalCount = Number(res.count || 0);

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

      // 获取对应分类列表
      const rawCategories = isExpense
        ? (res.categories || [])
        : (res.incomeCategories || []);

      let categoriesList = [];
      if (Array.isArray(rawCategories) && rawCategories.length > 0) {
        categoriesList = rawCategories.map((item, idx) => {
          const meta = getCategoryMeta(item.name || item.icon);
          const amt = Number(item.amount || 0);
          const percentVal = totalNum > 0 ? Math.round((amt / totalNum) * 1000) / 10 : 0;
          return {
            rank: idx + 1,
            name: item.name || meta.name,
            amount: amt.toFixed(2),
            count: item.count || 1,
            rate: Math.min(100, Math.max(2, percentVal)),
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
