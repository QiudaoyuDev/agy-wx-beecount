// miniprogram/pages/report/annual_report.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');

Page({
  data: {
    ledgerId: '',
    ledgerName: '',
    selectedYear: '2026',

    // 核心财务总览
    annualExpense: 0,
    annualIncome: 0,
    annualBalanceNum: 0,
    annualExpenseFormatted: '0.00',
    annualIncomeFormatted: '0.00',
    annualBalanceFormatted: '0.00',

    // 成就统计
    recordedDaysCount: 0,
    totalRecordsCount: 0,
    monthlyAverageExpenseFormatted: '0.00',

    // 12 个月趋势柱状图
    monthlyBars: [],
    peakMonthNum: 0,
    peakMonthExpenseFormatted: '0.00',

    // 年度之最
    largestExpenseRecord: null,
    largestExpenseFormatted: '0.00',
    largestIncomeRecord: null,
    largestIncomeFormatted: '0.00',
    firstRecord: null,

    // 年度分类排行榜
    annualCategories: [],

    loading: true,
  },

  onLoad(options) {
    const curYear = String(new Date().getFullYear());
    const year = options.year || curYear;

    this.setData({ selectedYear: year });

    app.whenLoginReady((loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const ledgerName = (current && current.name) || '日常账本';

      this.setData({
        ledgerId,
        ledgerName,
      });

      this.loadAnnualData();
    });
  },

  onShow() {
    if (this.data.ledgerId) {
      this.loadAnnualData({ silent: true });
    }
  },

  prevYear() {
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}

    const cur = Number(this.data.selectedYear) || 2026;
    this.setData({ selectedYear: String(cur - 1) });
    this.loadAnnualData();
  },

  nextYear() {
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}

    const cur = Number(this.data.selectedYear) || 2026;
    this.setData({ selectedYear: String(cur + 1) });
    this.loadAnnualData();
  },

  onYearChange(e) {
    const year = e.detail.value; // "YYYY"
    if (!year || year === this.data.selectedYear) return;
    this.setData({ selectedYear: year });
    this.loadAnnualData();
  },

  /**
   * 拉取整年账单数据并分析统计
   */
  async loadAnnualData({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    if (!silent) {
      this.setData({ loading: true });
    }

    const year = Number(this.data.selectedYear);
    const start = `${year}-01-01`;
    const end = `${year + 1}-01-01`;

    try {
      const res = await callCloud(
        'record/list',
        {
          ledgerId,
          start,
          end,
          pageSize: 50,
        },
        { showError: false }
      );

      const records = res.records || [];

      // 1. 初始化 12 个月的月度数据容器
      const monthExpenses = Array.from({ length: 12 }, () => 0);
      let expSum = 0;
      let incSum = 0;
      const uniqueDays = new Set();
      const catMap = {};

      let maxExpRecord = null;
      let maxIncRecord = null;
      let earliestRecord = null;

      // 按时间升序遍历以捕获第一笔
      const sortedRecords = [...records].sort((a, b) =>
        (a.date || '').localeCompare(b.date || '')
      );

      sortedRecords.forEach((r) => {
        const amt = Number(r.amount) || 0;
        uniqueDays.add(r.date);

        if (!earliestRecord) {
          earliestRecord = r;
        }

        const mMatch = r.date ? r.date.split('-')[1] : null;
        const mIdx = mMatch ? Number(mMatch) - 1 : 0;

        if (r.type === 'income') {
          incSum += amt;
          if (!maxIncRecord || amt > Number(maxIncRecord.amount)) {
            maxIncRecord = r;
          }
        } else {
          expSum += amt;
          if (mIdx >= 0 && mIdx < 12) {
            monthExpenses[mIdx] += amt;
          }

          const cName = r.categoryName || '其他';
          if (!catMap[cName]) {
            catMap[cName] = {
              name: cName,
              icon: r.categoryIcon,
              amount: 0,
            };
          }
          catMap[cName].amount += amt;

          if (!maxExpRecord || amt > Number(maxExpRecord.amount)) {
            maxExpRecord = r;
          }
        }
      });

      // 2. 计算 12 个月柱状图高度比例与峰值月份
      let maxMonthlyExp = 0;
      let peakMonth = 1;

      monthExpenses.forEach((val, idx) => {
        if (val > maxMonthlyExp) {
          maxMonthlyExp = val;
          peakMonth = idx + 1;
        }
      });

      const monthlyBars = monthExpenses.map((val, idx) => {
        const heightPercent =
          maxMonthlyExp > 0 ? Math.round((val / maxMonthlyExp) * 100) : 0;
        return {
          month: idx + 1,
          expense: val,
          heightPercent: Math.max(val > 0 ? 8 : 4, heightPercent),
          isPeak: val > 0 && idx + 1 === peakMonth,
        };
      });

      // 3. 计算分类榜单
      const sortedCats = Object.values(catMap).sort((a, b) => b.amount - a.amount);
      const annualCategories = sortedCats.map((c) => {
        const meta = getCategoryMeta(c.icon || c.name);
        const percent = expSum > 0 ? ((c.amount / expSum) * 100).toFixed(1) : 0;
        return {
          name: c.name,
          emoji: meta.emoji,
          color: meta.color,
          amount: c.amount,
          amountFormatted: formatAmount(c.amount, { showSymbol: false }),
          percent: Number(percent),
        };
      });

      // 4. 格式化高光记录
      let formattedMaxExp = null;
      if (maxExpRecord) {
        const meta = getCategoryMeta(maxExpRecord.categoryIcon || maxExpRecord.categoryName);
        formattedMaxExp = {
          ...maxExpRecord,
          categoryEmoji: meta.emoji,
        };
      }

      let formattedMaxInc = null;
      if (maxIncRecord) {
        const meta = getCategoryMeta(maxIncRecord.categoryIcon || maxIncRecord.categoryName);
        formattedMaxInc = {
          ...maxIncRecord,
          categoryEmoji: meta.emoji,
        };
      }

      let formattedFirst = null;
      if (earliestRecord) {
        const meta = getCategoryMeta(earliestRecord.categoryIcon || earliestRecord.categoryName);
        formattedFirst = {
          ...earliestRecord,
          categoryEmoji: meta.emoji,
          amountFormatted: formatAmount(Number(earliestRecord.amount), { showSymbol: false }),
        };
      }

      const balance = incSum - expSum;
      const monthlyAvg = expSum / 12;

      this.setData({
        loading: false,
        annualExpense: expSum,
        annualIncome: incSum,
        annualBalanceNum: balance,
        annualExpenseFormatted: formatAmount(expSum, { showSymbol: false }),
        annualIncomeFormatted: formatAmount(incSum, { showSymbol: false }),
        annualBalanceFormatted: formatAmount(Math.abs(balance), { showSymbol: false }),
        recordedDaysCount: uniqueDays.size,
        totalRecordsCount: records.length,
        monthlyAverageExpenseFormatted: formatAmount(monthlyAvg, { showSymbol: false }),
        monthlyBars,
        peakMonthNum: maxMonthlyExp > 0 ? peakMonth : 0,
        peakMonthExpenseFormatted: formatAmount(maxMonthlyExp, { showSymbol: false }),
        largestExpenseRecord: formattedMaxExp,
        largestExpenseFormatted: maxExpRecord
          ? formatAmount(Number(maxExpRecord.amount), { showSymbol: false })
          : '0.00',
        largestIncomeRecord: formattedMaxInc,
        largestIncomeFormatted: maxIncRecord
          ? formatAmount(Number(maxIncRecord.amount), { showSymbol: false })
          : '0.00',
        firstRecord: formattedFirst,
        annualCategories,
      });
    } catch (err) {
      console.warn('[AnnualReport] loadAnnualData failed:', err);
      this.setData({ loading: false });
    }
  },

  /**
   * 复制年度盘点文本
   */
  copyAnnualSummary() {
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}

    const {
      selectedYear,
      ledgerName,
      annualExpenseFormatted,
      annualIncomeFormatted,
      annualBalanceFormatted,
      annualBalanceNum,
      recordedDaysCount,
      totalRecordsCount,
      peakMonthNum,
      peakMonthExpenseFormatted,
      largestExpenseRecord,
      largestExpenseFormatted,
      annualCategories,
    } = this.data;

    let text = `【悦记 · ${selectedYear} 年度财务账单盘点】\n`;
    text += `📒 账本：${ledgerName}\n`;
    text += `💸 年度总支出：¥${annualExpenseFormatted}\n`;
    text += `💰 年度总收入：¥${annualIncomeFormatted}\n`;
    text += `🌟 年度净储蓄：${annualBalanceNum >= 0 ? '+' : '-'}¥${annualBalanceFormatted}\n`;
    text += `🗓️ 这一年共记账 ${recordedDaysCount} 天，累计记录 ${totalRecordsCount} 笔流水\n`;

    if (peakMonthNum > 0) {
      text += `👑 消费峰值月份：${peakMonthNum} 月（支出 ¥${peakMonthExpenseFormatted}）\n`;
    }

    if (largestExpenseRecord) {
      text += `💸 最大单笔消费：${largestExpenseRecord.categoryName} ¥${largestExpenseFormatted} (${largestExpenseRecord.date})\n`;
    }

    if (annualCategories.length > 0) {
      text += `\n🥇 年度消费 Top 3：\n`;
      annualCategories.slice(0, 3).forEach((c, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉';
        text += `  ${medal} ${c.emoji} ${c.name}：¥${c.amountFormatted} (${c.percent}%)\n`;
      });
    }

    text += `\n“每一笔收支，都见证着认真生活的你。”\n— 悦记 · 每一笔都清晰 —`;

    wx.setClipboardData({
      data: text,
      success: () => {
        wx.showToast({
          title: '年度盘点已复制！',
          icon: 'success',
        });
      },
    });
  },

  /**
   * 微信分享配置
   */
  onShareAppMessage() {
    return {
      title: `我的 ${this.data.selectedYear} 年度账单出炉啦！快来看看～`,
      path: `/pages/index/index`,
    };
  },
});
