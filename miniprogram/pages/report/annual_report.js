// miniprogram/pages/report/annual_report.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const appearance = require('../../utils/appearance');
const { readMigratedStorage } = require('../../utils/storage-migration');

/**
 * 辅助绘制圆角矩形
 */
function readPosterAmountPrivacy() {
  try {
    return !!readMigratedStorage('hideAmounts');
  } catch (_) {
    return true;
  }
}

function annualPosterLayout(data) {
  const categoryRows = Math.max(1, Math.min(5, (data.annualCategories || []).length));
  const momentRows = [data.largestExpenseRecord, data.largestIncomeRecord, data.firstRecord].filter(Boolean).length;
  const categoryShift = (categoryRows - 5) * 52;
  const momentShift = (momentRows - 3) * 76;
  return { categoryShift, momentShift, height: 2065 + categoryShift + momentShift };
}

function drawRoundRect(ctx, x, y, width, height, radius, fill, stroke) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.arcTo(x + width, y, x + width, y + radius, radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  ctx.lineTo(x + radius, y + height);
  ctx.arcTo(x, y + height, x, y + height - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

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

    // 成就统计与洞察
    recordedDaysCount: 0,
    totalRecordsCount: 0,
    monthlyAverageExpenseFormatted: '0.00',
    monthlyAverageIncomeFormatted: '0.00',
    maxConsecutiveDays: 0,
    avgExpensePerRecordFormatted: '0.00',
    dailyAverageExpenseFormatted: '0.00',
    savingsRate: '0%',
    busiestMonthNum: 0,

    // 12 个月趋势柱状图
    monthlyBars: [],
    peakMonthNum: 0,
    peakMonthExpenseFormatted: '0.00',
    lowestMonthNum: 0,
    lowestMonthExpenseFormatted: '0.00',

    // 年度瞬间与高光
    largestExpenseRecord: null,
    largestExpenseFormatted: '0.00',
    largestIncomeRecord: null,
    largestIncomeFormatted: '0.00',
    firstRecord: null,

    // 年度分类排行榜
    annualCategories: [],

    // 年度勋章成就
    achievements: [],

    loading: true,
    annualLoadError: '',

    // 海报生成与弹窗预览
    generatingPoster: false,
    showPosterModal: false,
    posterPreviewUrl: '',
    hidePosterAmount: false,
    hidePosterIncome: false,
    posterCanvasHeight: 2065,
  },

  onLoad(options) {
    const curYear = String(new Date().getFullYear());
    const year = options.year || curYear;

    this.setData({ selectedYear: year, hidePosterAmount: readPosterAmountPrivacy() });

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
    const hidePosterAmount = readPosterAmountPrivacy();
    if (hidePosterAmount !== this.data.hidePosterAmount) {
      this._posterGenerationId = (this._posterGenerationId || 0) + 1;
      if (this.data.generatingPoster) wx.hideLoading();
      this._posterPrivacyBeforeToggle = undefined;
      this.setData({ hidePosterAmount, posterPreviewUrl: '', showPosterModal: false, generatingPoster: false });
    }
    if (this.data.ledgerId) {
      this.loadAnnualData({ silent: true });
    }
  },

  prevYear() {

    const cur = Number(this.data.selectedYear) || 2026;
    this.setData({ selectedYear: String(cur - 1) });
    this.loadAnnualData();
  },

  nextYear() {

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

    const requestId = this._annualRequestId = (this._annualRequestId || 0) + 1;
    this._annualRequestPending = true;
    // 立即撤销旧预览和未完成的绘制，silent 刷新也不能例外。
    this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    if (this.data.generatingPoster) wx.hideLoading();
    const rollbackIncome = this._posterPrivacyBeforeToggle;
    this._posterPrivacyBeforeToggle = undefined;
    this.setData({
      ...(rollbackIncome !== undefined ? { hidePosterIncome: rollbackIncome } : {}),
      posterPreviewUrl: '', showPosterModal: false, generatingPoster: false,
      ...(!silent ? { loading: true, annualLoadError: '' } : {}),
    });
    const year = Number(this.data.selectedYear);
    const isCurrent = () => this._annualRequestId === requestId && this.data.ledgerId === ledgerId && Number(this.data.selectedYear) === year;
    const start = `${year}-01-01`;
    const end = `${year + 1}-01-01`;

    try {
      // 分页获取整年记录
      let allRecords = [];
      let cursor = null;
      let snapshotRevision;
      let hasMore = true;
      let pageCount = 0;
      const seenCursors = new Set();
      const MAX_PAGES = 1000; // 安全上限，达到时明确报错而不展示不完整统计

      while (hasMore) {
        if (pageCount >= MAX_PAGES) throw new Error('年度记录过多，请稍后重试');
        pageCount++;
        const payload = {
          ledgerId,
          start,
          end,
          pageSize: 50,
          metadataMode: 'none',
        };
        if (snapshotRevision !== undefined) payload.expectedRevision = snapshotRevision;
        if (cursor) {
          payload.cursor = cursor;
        }

        const res = await callCloud('record/list', payload, { showError: false });
        if (!isCurrent()) return;
        if (!res || !Array.isArray(res.records) || !Number.isInteger(res.snapshotRevision)) {
          throw new Error('年度记录响应无效');
        }
        if (snapshotRevision === undefined) snapshotRevision = res.snapshotRevision;
        else if (res.snapshotRevision !== snapshotRevision) throw new Error('年度记录快照已变化');
        const list = res.records;
        allRecords = allRecords.concat(list);

        if (typeof res.hasMore !== 'boolean' || res.hasMore !== Boolean(res.nextCursor)) {
          throw new Error('年度记录分页状态无效');
        }
        if (res.nextCursor) {
          const next = res.nextCursor;
          if (typeof next.date !== 'string' || !next.date || typeof next.id !== 'string' || !next.id || (cursor && next.date > cursor.date)) {
            throw new Error('年度记录分页游标无效');
          }
          const key = JSON.stringify([next.date, next.id]);
          if (seenCursors.has(key)) throw new Error('年度记录分页游标重复');
          seenCursors.add(key);
          cursor = next;
        } else {
          hasMore = false;
        }
      }

      const records = allRecords;

      // 1. 初始化 12 个月的月度数据容器
      const monthExpenses = Array.from({ length: 12 }, () => 0);
      const monthIncomes = Array.from({ length: 12 }, () => 0);
      let expSum = 0;
      let incSum = 0;
      const uniqueDays = new Set();
      const catMap = new Map();

      let maxExpRecord = null;
      let maxIncRecord = null;
      let earliestRecord = null;

      // 按时间升序遍历以捕获第一笔
      const sortedRecords = [...records].sort((a, b) =>
        (a.date || '').localeCompare(b.date || '')
      );

      sortedRecords.forEach((r) => {
        const amt = Number(r.amount) || 0;
        if (r.date) {
          uniqueDays.add(r.date);
        }

        if (!earliestRecord) {
          earliestRecord = r;
        }

        const mMatch = r.date ? r.date.split('-')[1] : null;
        const mIdx = mMatch ? Number(mMatch) - 1 : 0;

        if (r.type === 'income') {
          incSum += amt;
          if (mIdx >= 0 && mIdx < 12) {
            monthIncomes[mIdx] += amt;
          }
          if (!maxIncRecord || amt > Number(maxIncRecord.amount)) {
            maxIncRecord = r;
          }
        } else if (r.type === 'expense') {
          expSum += amt;
          if (mIdx >= 0 && mIdx < 12) {
            monthExpenses[mIdx] += amt;
          }

          const cName = r.categoryName || '其他';
          const categoryId = String(r.categoryId || '');
          const parentCategory = String(r.parentCategory || '');
          const categoryKey = categoryId
            ? JSON.stringify(['id', categoryId])
            : JSON.stringify(['legacy', parentCategory, cName]);
          const category = catMap.get(categoryKey) || {
            key: categoryKey,
            name: cName,
            icon: r.categoryIcon,
            amount: 0,
          };
          if (r.categoryIcon) category.icon = r.categoryIcon;
          category.amount += amt;
          catMap.set(categoryKey, category);

          if (!maxExpRecord || amt > Number(maxExpRecord.amount)) {
            maxExpRecord = r;
          }
        }
      });

      // 2. 计算 12 个月柱状图高度比例、最高月份与最低月份
      let maxMonthlyExp = 0;
      let peakMonth = 1;
      let minMonthlyExp = Infinity;
      let lowestMonth = 1;
      let maxMonthlyTurnover = 0;
      let busiestMonth = 0;

      monthExpenses.forEach((val, idx) => {
        if (val > maxMonthlyExp) {
          maxMonthlyExp = val;
          peakMonth = idx + 1;
        }
        if (val > 0 && val < minMonthlyExp) {
          minMonthlyExp = val;
          lowestMonth = idx + 1;
        }
        const turnover = val + (monthIncomes[idx] || 0);
        if (turnover > maxMonthlyTurnover) {
          maxMonthlyTurnover = turnover;
          busiestMonth = idx + 1;
        }
      });

      if (!Number.isFinite(minMonthlyExp)) {
        minMonthlyExp = 0;
      }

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
      const sortedCats = Array.from(catMap.values()).sort((a, b) => b.amount - a.amount);
      const annualCategories = sortedCats.map((c) => {
        const meta = getCategoryMeta(c.icon || c.name);
        const percent = expSum > 0 ? ((c.amount / expSum) * 100).toFixed(1) : 0;
        return {
          key: c.key,
          name: c.name,
          emoji: meta.emoji,
          color: meta.color,
          amount: c.amount,
          amountFormatted: formatAmount(c.amount, { showSymbol: false }),
          percent: Number(percent),
        };
      });

      // 4. 计算最长连续记账天数
      const sortedDays = Array.from(uniqueDays).sort();
      let maxConsecutive = sortedDays.length ? 1 : 0;
      let currentConsecutive = 1;
      for (let i = 1; i < sortedDays.length; i++) {
        const prev = new Date(sortedDays[i - 1].replace(/-/g, '/'));
        const curr = new Date(sortedDays[i].replace(/-/g, '/'));
        const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
        if (diffDays === 1) {
          currentConsecutive++;
          if (currentConsecutive > maxConsecutive) {
            maxConsecutive = currentConsecutive;
          }
        } else {
          currentConsecutive = 1;
        }
      }
      if (sortedDays.length === 1) maxConsecutive = 1;

      // 5. 格式化高光记录
      let formattedMaxExp = null;
      if (maxExpRecord) {
        const meta = getCategoryMeta(maxExpRecord.categoryIcon || maxExpRecord.categoryName);
        formattedMaxExp = {
          ...maxExpRecord,
          categoryEmoji: meta.emoji,
          amountFormatted: formatAmount(Number(maxExpRecord.amount), { showSymbol: false }),
        };
      }

      let formattedMaxInc = null;
      if (maxIncRecord) {
        const meta = getCategoryMeta(maxIncRecord.categoryIcon || maxIncRecord.categoryName);
        formattedMaxInc = {
          ...maxIncRecord,
          categoryEmoji: meta.emoji,
          amountFormatted: formatAmount(Number(maxIncRecord.amount), { showSymbol: false }),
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
      const dailyAvg = uniqueDays.size > 0 ? expSum / uniqueDays.size : 0;
      const avgPerRecord = records.length > 0 ? expSum / records.length : 0;
      const savingsRate =
        incSum > 0 ? `${((balance / incSum) * 100).toFixed(1)}%` : '0%';

      // 6. 年度记账成就
      const achievements = [
        {
          id: 'consistent',
          title: '坚持不懈',
          desc: `全年最长连续记账达 ${maxConsecutive} 天`,
          unlocked: maxConsecutive >= 7,
          icon: '🔥',
        },
        {
          id: 'saver',
          title: '理财达人',
          desc: balance > 0 ? '年度收入大于支出，实现财富结余' : '再接再厉，合理规划支出',
          unlocked: balance > 0,
          icon: '💰',
        },
        {
          id: 'detailed',
          title: '精细生活',
          desc: `全年累计认真记录了 ${records.length} 笔流水`,
          unlocked: records.length >= 100,
          icon: '✨',
        },
      ];

      this._annualRequestPending = false;
      this._annualDataVersion = (this._annualDataVersion || 0) + 1;
      this.setData({
        loading: false,
        annualLoadError: '',
        posterCanvasHeight: annualPosterLayout({ annualCategories, largestExpenseRecord: formattedMaxExp, largestIncomeRecord: formattedMaxInc, firstRecord: formattedFirst }).height,
        annualExpense: expSum,
        annualIncome: incSum,
        annualBalanceNum: balance,
        annualExpenseFormatted: formatAmount(expSum, { showSymbol: false }),
        annualIncomeFormatted: formatAmount(incSum, { showSymbol: false }),
        annualBalanceFormatted: formatAmount(Math.abs(balance), { showSymbol: false }),
        recordedDaysCount: uniqueDays.size,
        totalRecordsCount: records.length,
        monthlyAverageExpenseFormatted: formatAmount(monthlyAvg, { showSymbol: false }),
        monthlyAverageIncomeFormatted: formatAmount(incSum / 12, { showSymbol: false }),
        dailyAverageExpenseFormatted: formatAmount(dailyAvg, { showSymbol: false }),
        avgExpensePerRecordFormatted: formatAmount(avgPerRecord, { showSymbol: false }),
        savingsRate,
        maxConsecutiveDays: maxConsecutive,
        busiestMonthNum: busiestMonth,
        lowestMonthNum: minMonthlyExp > 0 ? lowestMonth : 0,
        lowestMonthExpenseFormatted: formatAmount(minMonthlyExp, { showSymbol: false }),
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
        achievements,
      });
    } catch (err) {
      if (!isCurrent()) return;
      this._annualRequestPending = false;
      console.warn('[AnnualReport] loadAnnualData failed:', err);
      this.setData({ loading: false, annualLoadError: '年度账单加载失败，请重试' });
    }
  },

  /**
   * 点击生成分享海报
   */
  generatePoster({ isRegen = false } = {}) {
    if (this.data.generatingPoster || this.data.loading || this.data.annualLoadError || this._annualRequestPending) return;

    const generationId = this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    const requestId = this._annualRequestId;
    const dataVersion = this._annualDataVersion;
    const ledgerId = this.data.ledgerId;
    const year = this.data.selectedYear;
    const isCurrent = () => this._posterGenerationId === generationId &&
      this._annualRequestId === requestId && this._annualDataVersion === dataVersion &&
      !this._annualRequestPending && this.data.ledgerId === ledgerId && this.data.selectedYear === year;


    const palette = appearance.getResolvedAppearance();
    const paletteKey = `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}`;
    const posterPrivacy = this.data.hidePosterAmount;
    const posterIncomePrivacy = this.data.hidePosterIncome;
    const previousIncomePrivacy = this._posterPrivacyBeforeToggle;
    const rollback = () => {
      const patch = { generatingPoster: false };
      if (previousIncomePrivacy !== undefined) patch.hidePosterIncome = previousIncomePrivacy;
      this._posterPrivacyBeforeToggle = undefined;
      this.setData(patch);
    };
    this.setData({ generatingPoster: true });
    if (!isRegen) wx.showLoading({ title: '正在绘制年度海报...', mask: true });

    const query = wx.createSelectorQuery();
    query
      .select('#annualPosterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!isCurrent()) return;
        if (!res || !res[0] || !res[0].node) {
          wx.hideLoading();
          rollback();
          wx.showToast({ title: '无法获取画布，请重试', icon: 'none' });
          return;
        }

        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;

        const width = 750;
        const height = annualPosterLayout(this.data).height;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.scale(dpr, dpr);

        try {
          this.drawPosterOnCanvas(ctx, canvas, width, height, () => {
            if (!isCurrent()) return;
            wx.canvasToTempFilePath({
              canvas,
              x: 0,
              y: 0,
              width,
              height,
              destWidth: width * 2,
              destHeight: height * 2,
              fileType: 'png',
              quality: 1,
              success: (fileRes) => {
                if (!isCurrent()) return;
                wx.hideLoading();
                const latest = appearance.getResolvedAppearance();
                if (`${latest.primaryColor}:${latest.incomeColor}:${latest.expenseColor}` !== paletteKey || posterPrivacy !== this.data.hidePosterAmount || posterIncomePrivacy !== this.data.hidePosterIncome) {
                  this.setData({ posterPreviewUrl: '' });
                  rollback();
                  wx.showToast({ title: '主题已变化，请重新生成海报', icon: 'none' });
                  return;
                }
                this._posterRequestId = requestId;
                this._posterDataVersion = dataVersion;
                this._posterLedgerId = ledgerId;
                this._posterYear = year;
                this._posterPaletteKey = paletteKey;
                this._posterPrivacy = posterPrivacy;
                this._posterIncomePrivacy = posterIncomePrivacy;
                this._posterPrivacyBeforeToggle = undefined;
                this.setData({
                  posterPreviewUrl: fileRes.tempFilePath,
                  showPosterModal: true,
                  generatingPoster: false,
                });
              },
              fail: (err) => {
                if (!isCurrent()) return;
                wx.hideLoading();
                rollback();
                console.error('[AnnualReport] canvasToTempFilePath fail:', err);
                wx.showToast({ title: '海报导出失败，请重试', icon: 'none' });
              },
            });
          }, isCurrent);
        } catch (e) {
          if (!isCurrent()) return;
          wx.hideLoading();
          rollback();
          console.error('[AnnualReport] drawPosterOnCanvas error:', e);
          wx.showToast({ title: '海报绘制异常', icon: 'none' });
        }
      });
  },

  /**
   * 切换海报隐私保护 (隐藏/显示敏感金额)
   */
  retryPoster() {
    this.generatePoster({ isRegen: true });
  },

  togglePosterPrivacy() {
    if (this.data.generatingPoster || !this.data.showPosterModal || !this.data.posterPreviewUrl) return;

    this._posterPrivacyBeforeToggle = this.data.hidePosterIncome;
    this.setData({ hidePosterIncome: !this.data.hidePosterIncome });
    this.generatePoster({ isRegen: true });
  },

  /**
   * 关闭海报预览弹窗
   */
  closePosterModal() {
    if (this.data.generatingPoster) return;
    this._posterPrivacyBeforeToggle = undefined;
    this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    if (this.data.generatingPoster) wx.hideLoading();
    this.setData({ showPosterModal: false, generatingPoster: false, posterPreviewUrl: '' });
  },

  /**
   * 阻止冒泡
   */
  preventDpt() {},

  isPosterCurrent() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.annualLoadError ||
        this._annualRequestPending || this._posterRequestId !== this._annualRequestId ||
        this._posterDataVersion !== this._annualDataVersion || this._posterLedgerId !== this.data.ledgerId ||
        this._posterYear !== this.data.selectedYear || this._posterPrivacy !== this.data.hidePosterAmount ||
        this._posterIncomePrivacy !== this.data.hidePosterIncome) return false;
    const palette = appearance.getResolvedAppearance();
    return `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}` === this._posterPaletteKey;
  },

  sharePosterImage() {
    if (!this.isPosterCurrent()) {
      wx.showToast({ title: '海报已失效，请重新生成', icon: 'none' });
      return;
    }
    if (typeof wx.showShareImageMenu !== 'function') {
      wx.showModal({ title: '暂不支持直接分享', content: '请先保存海报到相册，再从聊天中选择图片发送。', showCancel: false });
      return;
    }
    wx.showShareImageMenu({
      path: this.data.posterPreviewUrl,
      fail: (err) => {
        console.warn('showShareImageMenu fail:', err);
        wx.showModal({ title: '分享失败', content: '请保存海报到相册后，从聊天中选择图片发送。', showCancel: false });
      },
    });
  },

  /**
   * 保存海报图片到本地相册
   */
  savePosterImage() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.annualLoadError ||
        this._annualRequestPending || this._posterRequestId !== this._annualRequestId ||
        this._posterDataVersion !== this._annualDataVersion || this._posterLedgerId !== this.data.ledgerId ||
        this._posterYear !== this.data.selectedYear || this._posterPrivacy !== this.data.hidePosterAmount ||
        this._posterIncomePrivacy !== this.data.hidePosterIncome) return;
    const palette = appearance.getResolvedAppearance();
    if (`${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}` !== this._posterPaletteKey) {
      this.setData({ posterPreviewUrl: '' });
      wx.showToast({ title: '主题已变化，请重新生成海报', icon: 'none' });
      return;
    }
    this.saveImageToAlbum(this.data.posterPreviewUrl);
  },

  /**
   * 在 2D Canvas 上绘制纸质高规格年度海报
   */
  drawPosterOnCanvas(ctx, canvas, w, h, callback, isCurrent = () => true) {
    const palette = appearance.getResolvedAppearance();
    const {
      selectedYear,
      ledgerName,
      annualExpenseFormatted,
      annualIncomeFormatted,
      annualBalanceFormatted,
      annualBalanceNum,
      recordedDaysCount,
      totalRecordsCount,
      monthlyAverageExpenseFormatted,
      monthlyAverageIncomeFormatted,
      avgExpensePerRecordFormatted,
      dailyAverageExpenseFormatted,
      savingsRate,
      busiestMonthNum,
      maxConsecutiveDays,
      monthlyBars,
      peakMonthNum,
      peakMonthExpenseFormatted,
      lowestMonthNum,
      lowestMonthExpenseFormatted,
      annualCategories,
      largestExpenseRecord,
      largestIncomeRecord,
      firstRecord,
      achievements,
      hidePosterAmount,
      hidePosterIncome,
    } = this.data;

    const { categoryShift, momentShift } = annualPosterLayout(this.data);
    const momentOffset = 190 + categoryShift;
    const achievementOffset = momentOffset + momentShift;
    // 1. 全局暖调纸质底色 #FFFEFA 与精细内框
    ctx.fillStyle = '#FFFEFA';
    ctx.fillRect(0, 0, w, h);

    // 细致内衬边框
    ctx.strokeStyle = '#E8E7DD';
    ctx.lineWidth = 1;
    ctx.strokeRect(32, 32, w - 64, h - 64);

    const drawHeaderAndContent = (logoImg) => {
      if (!isCurrent()) return;
      // 2. 头部品牌徽标与账本
      if (logoImg) {
        ctx.drawImage(logoImg, 48, 48, 44, 44);
      } else {
        drawRoundRect(ctx, 48, 48, 44, 44, 10, palette.primaryColor, null);
      }

      ctx.textAlign = 'left';
      ctx.font = 'bold 28px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('悦记', 104, 78);

      ctx.font = 'bold 13px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`ANNUAL REPORT / ${selectedYear}`, 172, 76);

      // 右侧账本标签
      ctx.textAlign = 'right';
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(ledgerName || '日常账本', 702, 78);
      ctx.textAlign = 'left';

      // 顶部细线
      ctx.strokeStyle = '#E8E7DD';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(48, 114);
      ctx.lineTo(702, 114);
      ctx.stroke();

      // 3. 标题与副标
      ctx.font = 'bold 54px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText(`${selectedYear}`, 48, 175);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度财务账单报告 · 认真记录生活的每一笔', 48, 212);

      // 4. 核心年度总支出 Hero
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度总支出 · CNY', 48, 265);

      ctx.font = 'bold 64px -apple-system, sans-serif';
      ctx.fillStyle = palette.expenseColor;
      const expenseDisplay = hidePosterAmount ? '¥ ****' : `¥ ${annualExpenseFormatted}`;
      ctx.fillText(expenseDisplay, 48, 338);

      // 5. 成对核心指标卡片 (总收入 & 净储蓄)
      drawRoundRect(ctx, 48, 365, 654, 96, 16, '#F7F7F2', null);

      // 左列：总收入
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度总收入', 76, 402);

      ctx.font = 'bold 28px -apple-system, sans-serif';
      ctx.fillStyle = palette.incomeColor;
      const incomeDisplay = (hidePosterAmount || hidePosterIncome) ? '****' : `¥ ${annualIncomeFormatted}`;
      ctx.fillText(incomeDisplay, 76, 442);

      // 中间分割线
      ctx.strokeStyle = '#E8E7DD';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(375, 385);
      ctx.lineTo(375, 445);
      ctx.stroke();

      // 右列：年度净储蓄
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度净储蓄', 405, 402);

      ctx.font = 'bold 28px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      const balanceSign = annualBalanceNum >= 0 ? '+' : '-';
      const balanceDisplay = (hidePosterAmount || hidePosterIncome) ? '****' : `${balanceSign}¥ ${annualBalanceFormatted}`;
      ctx.fillText(balanceDisplay, 405, 442);

      // 01 · 年度记录
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('01 · 这一年的记录', 48, 482);
      drawRoundRect(ctx, 48, 494, 654, 52, 12, '#F7F7F2', null);

      ctx.font = '19px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('记账天数', 68, 526);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 19px -apple-system, sans-serif';
      ctx.fillText(`${recordedDaysCount}天`, 146, 526);

      ctx.fillStyle = '#C2C2BB';
      ctx.fillText('·', 205, 526);

      ctx.font = '19px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('累计记录', 225, 526);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 19px -apple-system, sans-serif';
      ctx.fillText(`${totalRecordsCount}笔`, 303, 526);

      ctx.fillStyle = '#C2C2BB';
      ctx.fillText('·', 362, 526);

      ctx.font = '19px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('月均', 382, 526);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 19px -apple-system, sans-serif';
      ctx.fillText(hidePosterAmount ? '****' : `¥${monthlyAverageExpenseFormatted}`, 424, 526);

      ctx.fillStyle = '#C2C2BB';
      ctx.fillText('·', 540, 526);

      ctx.font = '19px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('连续', 560, 526);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 19px -apple-system, sans-serif';
      ctx.fillText(`${maxConsecutiveDays}天`, 602, 526);

      // 7. 第一章：01 · 12 个月支出走势
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('02 · 月度支出走势', 48, 575);

      if (peakMonthNum > 0) {
        ctx.textAlign = 'right';
        ctx.font = '18px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(`峰值: ${peakMonthNum}月`, 702, 575);
        ctx.textAlign = 'left';
      }

      // 绘制 12 根柱子 (基准线 y=715, 高度最多 100px)
      const chartBaseY = 715;
      const barW = 26;
      const startX = 64;
      const gapX = 54;

      monthlyBars.forEach((b, idx) => {
        const bx = startX + idx * gapX;
        const bH = Math.max(6, Math.min(100, Math.round((b.heightPercent * 100) / 100)));
        const by = chartBaseY - bH;

        // 柱体底轨与填充
        drawRoundRect(ctx, bx, chartBaseY - 100, barW, 100, 6, '#F2F2EC', null);
        drawRoundRect(ctx, bx, by, barW, bH, 6, palette.primaryColor, null);

        // 月份文字
        ctx.textAlign = 'center';
        ctx.font = b.isPeak ? 'bold 16px -apple-system, sans-serif' : '15px -apple-system, sans-serif';
        ctx.fillStyle = b.isPeak ? palette.primaryColor : '#8C8D88';
        ctx.fillText(`${b.month}月`, bx + barW / 2, chartBaseY + 24);
        ctx.textAlign = 'left';
      });

      // 02 的极值摘要与 03 年度洞察
      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`最高 ${peakMonthNum ? peakMonthNum + '月' : '—'} · ${hidePosterAmount ? '****' : '¥' + peakMonthExpenseFormatted}`, 48, 772);
      ctx.textAlign = 'right';
      ctx.fillText(`最低 ${lowestMonthNum ? lowestMonthNum + '月' : '—'} · ${hidePosterAmount ? '****' : '¥' + lowestMonthExpenseFormatted}`, 702, 772);
      ctx.textAlign = 'left';
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('03 · 年度洞察', 48, 820);
      ctx.font = '20px -apple-system, sans-serif';
      const insights = [
        ['笔均支出', avgExpensePerRecordFormatted], ['日均支出', dailyAverageExpenseFormatted],
        ['月均支出', monthlyAverageExpenseFormatted], ['月均收入', monthlyAverageIncomeFormatted],
      ];
      insights.forEach(([label, value], i) => {
        const x = 48 + (i % 2) * 327, y = 855 + Math.floor(i / 2) * 42;
        ctx.fillStyle = '#8C8D88'; ctx.fillText(label, x, y);
        ctx.fillStyle = '#292D31';
        const hidden = hidePosterAmount || (label === '月均收入' && hidePosterIncome);
        ctx.fillText(hidden ? '****' : `¥${value}`, x + 100, y);
      });
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`最活跃 ${hidePosterIncome || hidePosterAmount ? '****' : (busiestMonthNum ? busiestMonthNum + '月' : '—')} · 储蓄率 ${hidePosterIncome || hidePosterAmount ? '****' : savingsRate} · ${annualCategories.length} 个支出品类`, 48, 940);

      // 04 · 支出分类排行
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('04 · 支出分类排行 Top 5', 48, 975);

      ctx.textAlign = 'right';
      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`共 ${annualCategories.length} 个品类`, 702, 975);
      ctx.textAlign = 'left';

      let catY = 1015;
      if (annualCategories.length === 0) {
        ctx.font = '20px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText('今年暂无支出分类记录', 48, catY);
        catY += 40;
      } else {
        annualCategories.slice(0, 5).forEach((c, idx) => {
          // 序号
          ctx.font = 'bold 20px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(String(idx + 1), 48, catY);

          // 名称
          ctx.fillStyle = '#292D31';
          ctx.fillText(c.name, 74, catY);

          // 金额与百分比
          ctx.textAlign = 'right';
          ctx.font = 'bold 20px -apple-system, sans-serif';
          ctx.fillStyle = '#292D31';
          ctx.fillText(hidePosterAmount ? '****' : `¥${c.amountFormatted}`, 630, catY);

          ctx.font = '17px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(`${c.percent}%`, 702, catY);
          ctx.textAlign = 'left';

          // 进度条
          const barY = catY + 8;
          drawRoundRect(ctx, 48, barY, 654, 5, 3, '#E8E7DD', null);
          const fillW = Math.max(6, Math.min(654, (654 * c.percent) / 100));
          drawRoundRect(ctx, 48, barY, fillW, 5, 3, palette.primaryColor, null);

          catY += 52;
        });
      }

      // 9. 第三章：03 · 消费与收入瞬间 (Moments)
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('05 · 消费与收入瞬间', 48, 1120 + momentOffset);

      let momentY = 1150 + momentOffset;
      const momentsList = [];
      if (largestExpenseRecord) {
        momentsList.push({
          label: '最大单笔支出',
          title: `${largestExpenseRecord.categoryName}${largestExpenseRecord.note ? ' · ' + largestExpenseRecord.note : ''}`,
          amount: `-¥${largestExpenseRecord.amountFormatted}`,
          date: largestExpenseRecord.date,
          color: palette.expenseColor,
        });
      }
      if (largestIncomeRecord) {
        momentsList.push({
          label: '最大单笔收入',
          title: `${largestIncomeRecord.categoryName}${largestIncomeRecord.note ? ' · ' + largestIncomeRecord.note : ''}`,
          amount: `+¥${largestIncomeRecord.amountFormatted}`,
          date: largestIncomeRecord.date,
          color: palette.incomeColor,
          income: true,
        });
      }
      if (firstRecord) {
        momentsList.push({
          label: '年度首笔记账',
          title: `${firstRecord.categoryName}${firstRecord.note ? ' · ' + firstRecord.note : ''}`,
          amount: `¥${firstRecord.amountFormatted}`,
          date: firstRecord.date,
          color: '#292D31',
          income: firstRecord.type === 'income',
        });
      }

      momentsList.forEach((m) => {
        drawRoundRect(ctx, 48, momentY, 654, 64, 12, '#F7F7F2', null);

        ctx.font = '17px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(m.label, 68, momentY + 26);

        ctx.textAlign = 'right';
        ctx.fillText(m.date || '', 682, momentY + 26);
        ctx.textAlign = 'left';

        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(m.title, 68, momentY + 50, 380);

        ctx.textAlign = 'right';
        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = m.color;
        ctx.fillText(hidePosterAmount || (hidePosterIncome && m.income) ? '****' : m.amount, 682, momentY + 50);
        ctx.textAlign = 'left';

        momentY += 76;
      });

      // 10. 第四章：04 · 记账成就 (Achievements)
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('06 · 年度成就', 48, 1405 + achievementOffset);

      drawRoundRect(ctx, 48, 1435 + achievementOffset, 654, 96, 14, '#F7F7F2', null);

      achievements.forEach((ach, aIdx) => {
        const colW = 654 / 3;
        const colX = 48 + aIdx * colW;

        if (aIdx > 0) {
          ctx.strokeStyle = '#E8E7DD';
          ctx.beginPath();
          ctx.moveTo(colX, 1450 + achievementOffset);
          ctx.lineTo(colX, 1515 + achievementOffset);
          ctx.stroke();
        }

        ctx.textAlign = 'center';
        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(`${ach.icon} ${ach.title}`, colX + colW / 2, 1472 + achievementOffset);

        ctx.font = '16px -apple-system, sans-serif';
        const sensitiveAchievement = ach.id === 'saver' && (hidePosterIncome || hidePosterAmount);
        ctx.fillStyle = ach.unlocked && !sensitiveAchievement ? '#23896D' : '#8C8D88';
        ctx.fillText(sensitiveAchievement ? '****' : (ach.unlocked ? '✓ 已解锁' : '未解锁'), colX + colW / 2, 1505 + achievementOffset);
        ctx.textAlign = 'left';
      });

      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('07 · 记录生活，记录美好', 48, 1570 + achievementOffset);
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('这一年，每一笔收支都见证着认真生活的你。', 48, 1605 + achievementOffset);

      // 海报底栏
      ctx.strokeStyle = '#E8E7DD';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(48, 1640 + achievementOffset);
      ctx.lineTo(702, 1640 + achievementOffset);
      ctx.stroke();

      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('悦记 · 每一笔都清晰', 48, 1687 + achievementOffset);

      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('简单温暖的个人与共享记账', 48, 1717 + achievementOffset);

      // 右下角小徽章
      drawRoundRect(ctx, 646, 1670 + achievementOffset, 56, 56, 14, '#F7F7F2', '#E8E7DD');
      if (logoImg) {
        ctx.drawImage(logoImg, 658, 1682 + achievementOffset, 32, 32);
      }

      if (callback) callback();
    };

    // 尝试加载本地 Logo 图片
    if (canvas && canvas.createImage) {
      const img = canvas.createImage();
      img.onload = () => {
        drawHeaderAndContent(img);
      };
      img.onerror = () => {
        drawHeaderAndContent(null);
      };
      img.src = '/images/logo2.png';
    } else {
      drawHeaderAndContent(null);
    }
  },

  /**
   * 保存临时图片到系统相册
   */
  saveImageToAlbum(filePath) {
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => {
        wx.showToast({
          title: '海报已保存到相册',
          icon: 'success',
          duration: 2500,
        });
      },
      fail: (err) => {
        console.warn('[AnnualReport] saveImageToPhotosAlbum fail:', err);
        wx.showModal({
          title: '提示',
          content: '请开启相册权限以保存海报图片。',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting();
            }
          },
        });
      },
    });
  },

  /**
   * 微信原生分享配置
   */
  onShareAppMessage() {
    return {
      title: `我的 ${this.data.selectedYear} 年度账单出炉啦！快来看看～`,
      path: `/pages/index/index`,
    };
  },
});
