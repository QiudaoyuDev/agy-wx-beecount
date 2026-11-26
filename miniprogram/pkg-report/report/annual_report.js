// miniprogram/pkg-report/report/annual_report.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const appearance = require('../../utils/appearance');
const { readMigratedStorage } = require('../../utils/storage-migration');
const { dataCache, getPeriodStaleTimeMs } = require('../../utils/data-cache');
const { SHARE_W, SHARE_H, drawShareCard, persistShareCard, buildShareConfig } = require('../utils/share-card-image');

function showOverlay(page, opts) {
  if (page && typeof page.$showLoading === 'function') {
    return page.$showLoading(opts);
  }
  const title = typeof opts === 'string' ? opts : (opts && opts.text) || '加载中…';
  if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
    wx.showLoading({ title, mask: true });
  }
  return '__wx_fallback__';
}

function hideOverlay(page, token) {
  if (token === undefined || token === null) return;
  if (page && typeof page.$hideLoading === 'function') {
    page.$hideLoading(token);
  } else if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
    wx.hideLoading();
  }
}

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

// 主题主色派生透明色：海报跟随换肤，避免把暖蜜黄写死在 Canvas 上。
function tint(hex, alpha) {
  const raw = String(hex || '').trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(248, 201, 28, ${alpha})`;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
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
    expandedAchievementId: '',

    loading: true,
    annualLoadError: '',

    // 海报生成与弹窗预览
    generatingPoster: false,
    showPosterModal: false,
    activeShareTab: 'poster', // 'poster' (海报预览) | 'card' (卡片分享)
    posterPreviewUrl: '',
    hidePosterAmount: false,
    hidePosterIncome: false,
    posterCanvasHeight: 2065,
    // 统一分享中心：自绘 bee-action-sheet + bee-confirm，全程不拉起微信原生面板。
    showShareSheet: false,
    shareSheetItems: [],
    showShareGuide: false,
    shareGuideTitle: '',
    shareGuideContent: '',
    shareGuideConfirmText: '知道了',
    shareGuideShowCancel: false,
    shareGuideAction: '',
    // 小程序分享卡片：转发前可在预览区查看并关闭账单概览，避免「直接分享账单」。
    shareCardWithBill: true,
    shareCardPreviewUrl: '',
  },

  onLoad(options) {
    this._skipNextOnShow = true;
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

      this.loadAnnualData({ allowCache: true });
    });
  },

  onShow() {
    // 返回页面时收起自绘分享面板与引导层，避免遮罩残留。
    if (this.data.showShareSheet || this.data.showShareGuide) this.setData({ showShareSheet: false, showShareGuide: false });
    const hidePosterAmount = readPosterAmountPrivacy();
    if (hidePosterAmount !== this.data.hidePosterAmount) {
      this._posterGenerationId = (this._posterGenerationId || 0) + 1;
      if (this.data.generatingPoster) {
        hideOverlay(this, this._posterLoadingToken);
        this._posterLoadingToken = null;
      }
      this._posterPrivacyBeforeToggle = undefined;
      this.setData({ hidePosterAmount, posterPreviewUrl: '', showPosterModal: false, generatingPoster: false });
    }
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (this.data.ledgerId) {
      const currentRev = typeof app.getDashboardCacheRevision === 'function'
        ? app.getDashboardCacheRevision(this.data.ledgerId)
        : 0;
      if (this._loadedAnnualLedgerId === this.data.ledgerId &&
          this._loadedAnnualYear === this.data.selectedYear &&
          this._loadedAnnualRevision === currentRev &&
          !this.data.annualLoadError &&
          !this.data.loading) {
        return;
      }
      this.loadAnnualData({ silent: true });
    }
  },

  onToggleAchievementHint(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const id = String(dataset.id || '');
    const unlocked = !!dataset.unlocked;
    if (!id || unlocked) return;
    this.setData({
      expandedAchievementId: this.data.expandedAchievementId === id ? '' : id,
    });
  },

  prevYear() {

    const cur = Number(this.data.selectedYear) || 2026;
    this.setData({ selectedYear: String(cur - 1) });
    this.loadAnnualData({ allowCache: true });
  },

  nextYear() {

    const cur = Number(this.data.selectedYear) || 2026;
    this.setData({ selectedYear: String(cur + 1) });
    this.loadAnnualData({ allowCache: true });
  },

  onYearChange(e) {
    const year = e.detail.value; // "YYYY"
    if (!year || year === this.data.selectedYear) return;
    this.setData({ selectedYear: year });
    this.loadAnnualData({ allowCache: true });
  },

  /**
   * 拉取整年账单数据并分析统计（支持统一年度缓存复用，切年先作废旧海报）
   */
  async loadAnnualData({ silent = false, allowCache = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    const requestId = this._annualRequestId = (this._annualRequestId || 0) + 1;
    const year = Number(this.data.selectedYear);
    const openid = (app.globalData && app.globalData.openid) || '';
    const loadRevision = typeof app.getDashboardCacheRevision === 'function'
      ? app.getDashboardCacheRevision(ledgerId)
      : 0;

    // 立即撤销旧预览和未完成的绘制，silent 刷新与切年缓存命中也不能例外。
    // 同时作废旧分享卡片图，避免切换年份后分享出上一年的账单概览。
    this._shareCardImage = '';
    this.setData({ shareCardPreviewUrl: '' });
    this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    if (this.data.generatingPoster) {
      hideOverlay(this, this._posterLoadingToken);
      this._posterLoadingToken = null;
    }
    const rollbackIncome = this._posterPrivacyBeforeToggle;
    this._posterPrivacyBeforeToggle = undefined;

    if (allowCache && openid) {
      const cached = dataCache.get('report', `year:${ledgerId}:${year}`, {
        openid,
        domainRevision: loadRevision,
        staleTimeMs: getPeriodStaleTimeMs({ mode: 'year', year }),
      });
      if (cached.hit && cached.fresh && cached.data) {
        this._annualRequestPending = false;
        this._annualDataVersion = (this._annualDataVersion || 0) + 1;
        this._loadedAnnualLedgerId = ledgerId;
        this._loadedAnnualYear = String(year);
        this._loadedAnnualRevision = loadRevision;
        this.setData({
          ...(rollbackIncome !== undefined ? { hidePosterIncome: rollbackIncome } : {}),
          posterPreviewUrl: '',
          showPosterModal: false,
          generatingPoster: false,
          loading: false,
          annualLoadError: '',
          expandedAchievementId: '',
          ...cached.data,
        });
        this.prepareShareCard();
        return;
      }
    }

    this._annualRequestPending = true;
    this.setData({
      ...(rollbackIncome !== undefined ? { hidePosterIncome: rollbackIncome } : {}),
      posterPreviewUrl: '', showPosterModal: false, generatingPoster: false,
      ...(!silent ? { loading: true, annualLoadError: '' } : {}),
    });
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
          icon: c.icon || c.name,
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
      const consistentProgress = Math.min(maxConsecutive, 7);
      const detailedProgress = Math.min(records.length, 100);
      const saverPercent = balance > 0
        ? 100
        : (incSum > 0 ? Math.min(90, Math.max(15, Math.round((incSum / Math.max(expSum, 1)) * 100))) : 0);
      const achievements = [
        {
          id: 'consistent',
          title: '坚持不懈',
          desc: `全年最长连续记账达 ${maxConsecutive} 天`,
          unlocked: maxConsecutive >= 7,
          icon: '🔥',
          unlockRule: '解锁条件：全年最长连续记账 ≥ 7 天',
          progressText: `${consistentProgress} / 7 天`,
          progressPercent: Math.min(100, Math.round((consistentProgress / 7) * 100)),
          unlockTip: maxConsecutive >= 7 ? '已达成连续记账目标' : `再连续记账 ${Math.max(1, 7 - maxConsecutive)} 天即可点亮勋章`,
        },
        {
          id: 'saver',
          title: '理财达人',
          desc: balance > 0 ? '年度收入大于支出，实现财富结余' : '再接再厉，合理规划支出',
          unlocked: balance > 0,
          icon: '💰',
          unlockRule: '解锁条件：年度总收入大于总支出',
          progressText: balance > 0 ? '已结余' : '待结余',
          progressPercent: saverPercent,
          unlockTip: '记入年度收入或控制支出，实现正结余即可解锁',
        },
        {
          id: 'detailed',
          title: '精细生活',
          desc: `全年累计认真记录了 ${records.length} 笔流水`,
          unlocked: records.length >= 100,
          icon: '✨',
          unlockRule: '解锁条件：全年累计记账 ≥ 100 笔',
          progressText: `${detailedProgress} / 100 笔`,
          progressPercent: Math.min(100, Math.round((detailedProgress / 100) * 100)),
          unlockTip: records.length >= 100 ? '已达成百笔记账目标' : `再记录 ${Math.max(1, 100 - records.length)} 笔流水即可点亮勋章`,
        },
      ];

      this._annualRequestPending = false;
      this._annualDataVersion = (this._annualDataVersion || 0) + 1;
      this._loadedAnnualLedgerId = ledgerId;
      this._loadedAnnualYear = String(year);
      this._loadedAnnualRevision = typeof app.getDashboardCacheRevision === 'function'
        ? app.getDashboardCacheRevision(ledgerId)
        : 0;
      const annualSnapshot = {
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
      };
      if (openid) {
        dataCache.set('report', `year:${ledgerId}:${year}`, annualSnapshot, {
          openid,
          ledgerId,
          domainRevision: loadRevision,
        });
      }
      this.setData({
        loading: false,
        annualLoadError: '',
        expandedAchievementId: '',
        ...annualSnapshot,
      });
      // 账单数据就绪后预生成分享卡片图，避免用户立刻分享时卡片没有账单信息。
      this.prepareShareCard();
    } catch (err) {
      if (!isCurrent()) return;
      this._annualRequestPending = false;
      console.warn('[AnnualReport] loadAnnualData failed:', err);
      this.setData({ loading: false, annualLoadError: '年度账单加载失败，请重试' });
    }
  },

  /**
   * 组装小程序分享卡片所需的年度账单概览。金额遮蔽只跟随全局金额隐私开关。
   */
  buildShareCardSpec() {
    return {
      period: `${this.data.selectedYear} 年`,
      ledgerName: this.data.ledgerName,
      kind: 'year',
      expenseFormatted: this.data.annualExpenseFormatted,
      incomeFormatted: this.data.annualIncomeFormatted,
      recordDays: this.data.recordedDaysCount,
      recordCount: this.data.totalRecordsCount,
      categories: this.data.annualCategories || [],
      hidden: readPosterAmountPrivacy() || this.data.hidePosterAmount,
      primaryColor: appearance.getResolvedAppearance().primaryColor,
    };
  },

  /**
   * 预生成 5:4 分享卡片图。onShareAppMessage 是同步返回，必须提前就绪；
   * 生成失败或基础库缺能力时保留空值，由分享配置回退到项目已有品牌图。
   */
  prepareShareCard() {
    if (typeof wx.createSelectorQuery !== 'function' || typeof wx.canvasToTempFilePath !== 'function') return;
    wx.createSelectorQuery()
      .select('#shareCardCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        const node = res && res[0] && res[0].node;
        if (!node || typeof node.getContext !== 'function') return;
        const ctx = node.getContext('2d');
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
        node.width = SHARE_W * dpr;
        node.height = SHARE_H * dpr;
        ctx.scale(dpr, dpr);
        drawShareCard(ctx, this.buildShareCardSpec());
        wx.canvasToTempFilePath({
          canvas: node,
          x: 0, y: 0,
          width: SHARE_W, height: SHARE_H,
          destWidth: SHARE_W * 2, destHeight: SHARE_H * 2,
          success: (result) => {
            const temp = (result && result.tempFilePath) || '';
            // wxfile:// 临时路径在真机分享卡片上可能被回收，优先持久化到用户目录。
            this._shareCardImage = persistShareCard(temp) || temp;
            this.setData({ shareCardPreviewUrl: this._shareCardImage });
          },
          fail: () => { this._shareCardImage = ''; this.setData({ shareCardPreviewUrl: '' }); },
        });
      });
  },

  /**
   * 点击生成分享海报
   */
  generatePoster({ isRegen = false } = {}) {
    if (this.data.generatingPoster || this.data.loading || this.data.annualLoadError || this._annualRequestPending) return;
    // 重新生成/预览时收起分享面板与引导层，避免状态残留。
    if (this.data.showShareSheet || this.data.showShareGuide) this.setData({ showShareSheet: false, showShareGuide: false });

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
    const loadingToken = !isRegen
      ? showOverlay(this, { text: '正在绘制年度海报…', slowText: '账单较多，正在仔细排版中…', delayMs: 150 })
      : null;
    this._posterLoadingToken = loadingToken;
    const clearPosterLoading = () => {
      if (this._posterLoadingToken === loadingToken) this._posterLoadingToken = null;
      hideOverlay(this, loadingToken);
    };

    const query = wx.createSelectorQuery();
    query
      .select('#annualPosterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!isCurrent()) return;
        if (!res || !res[0] || !res[0].node) {
          clearPosterLoading();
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
                clearPosterLoading();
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
                  activeShareTab: 'poster',
                });
                // 用户即将分享，补一次生成机会，降低异步未就绪导致的回退概率。
                this.prepareShareCard();
              },
              fail: (err) => {
                if (!isCurrent()) return;
                clearPosterLoading();
                rollback();
                console.error('[AnnualReport] canvasToTempFilePath fail:', err);
                wx.showToast({ title: '海报导出失败，请重试', icon: 'none' });
              },
            });
          }, isCurrent);
        } catch (e) {
          if (!isCurrent()) return;
          clearPosterLoading();
          rollback();
          console.error('[AnnualReport] drawPosterOnCanvas error:', e);
          wx.showToast({ title: '海报绘制异常', icon: 'none' });
        }
      });
  },

  onSwitchShareTab(e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (tab && (tab === 'poster' || tab === 'card') && tab !== this.data.activeShareTab) {
      if (typeof wx.vibrateShort === 'function') wx.vibrateShort({ type: 'light' });
      this.setData({ activeShareTab: tab });
    }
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
    if (this.data.generatingPoster) {
      hideOverlay(this, this._posterLoadingToken);
      this._posterLoadingToken = null;
    }
    this.setData({ showPosterModal: false, generatingPoster: false, posterPreviewUrl: '', showShareSheet: false, showShareGuide: false, activeShareTab: 'poster' });
  },

  /**
   * 阻止冒泡
   */
  preventDpt() {},
  preventTouchMove() {},

  isPosterCurrent() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.annualLoadError ||
        this._annualRequestPending || this._posterRequestId !== this._annualRequestId ||
        this._posterDataVersion !== this._annualDataVersion || this._posterLedgerId !== this.data.ledgerId ||
        this._posterYear !== this.data.selectedYear || this._posterPrivacy !== this.data.hidePosterAmount ||
        this._posterIncomePrivacy !== this.data.hidePosterIncome) return false;
    const palette = appearance.getResolvedAppearance();
    return `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}` === this._posterPaletteKey;
  },

  /**
   * 发送海报图片：微信不提供「自绘 UI 把本地图片直接发给好友」的能力，
   * 因此统一为「保存到相册 + 自绘 bee-confirm 引导」，不再调用 wx.showShareImageMenu。
   */
  sharePosterImage() {
    if (!this.isPosterCurrent()) {
      wx.showToast({ title: '海报已失效，请重新生成', icon: 'none' });
      return;
    }
    this.saveImageToAlbum(this.data.posterPreviewUrl, { guideAfterSave: true });
  },

  /** 统一分享入口：所有分享/保存动作收敛到项目自绘操作面板。 */
  openShareSheet() {
    const hidden = this.data.hidePosterIncome;
    this.setData({
      showShareSheet: true,
      shareSheetItems: [
        { id: 'save-image', label: '保存海报到相册', description: '把当前预览的海报图片保存到手机相册', icon: '/icons/ui/Download.svg' },
        { id: 'send-image', label: '发送海报图片给好友', description: '先保存到相册并给出引导，再从微信聊天中选择图片发送', icon: '/icons/ui/Share2.svg' },
        { id: 'toggle-privacy', label: hidden ? '显示收入金额' : '隐藏收入金额', description: '仅影响海报与文本，不改变账本数据', icon: '/icons/ui/Eye.svg' },
      ],
    });
  },
  closeShareSheet() { this.setData({ showShareSheet: false }); },
  onShareSheetSelect(e) {
    const id = e && e.detail && e.detail.id;
    this.setData({ showShareSheet: false });
    if (id === 'save-image') this.savePosterImage();
    else if (id === 'send-image') this.sharePosterImage();
    else if (id === 'toggle-privacy') this.togglePosterPrivacy();
  },

  /** 海报金额隐私开关：仅展示支出明细，隐藏年度收入与结余。 */
  onTogglePrivacySwitch(e) {
    const nextVal = !!(e && e.detail && e.detail.value);
    if (nextVal !== this.data.hidePosterIncome) {
      this.togglePosterPrivacy();
    }
  },

  /** 所见即所得：转发前控制小程序卡片是否携带账单概览。 */
  onToggleShareCardWithBill(e) {
    this.setData({ shareCardWithBill: !!(e && e.detail && e.detail.value) });
  },

  /** 统一自绘反馈层（替代 wx.showModal）。 */
  closeShareGuide() { this.setData({ showShareGuide: false }); },
  onShareGuideConfirm() {
    const action = this.data.shareGuideAction;
    this.setData({ showShareGuide: false });
    if (action === 'openSetting' && typeof wx.openSetting === 'function') wx.openSetting();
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
    // 统一栅格：卡片外框 48..702，文字统一内缩 28，装饰竖条不再压住文字。
    const LEFT = 76;
    const RIGHT = 674;
    const CONTENT_W = RIGHT - LEFT;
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
    // 1. 暖纸底色 + 主题化品牌顶带与内衬边框（跟随换肤）
    ctx.fillStyle = '#FFFCF2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = tint(palette.primaryColor, 0.92);
    ctx.fillRect(0, 0, w, 12);
    ctx.fillStyle = tint(palette.primaryColor, 0.07);
    ctx.beginPath();
    ctx.arc(690, 88, 96, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = tint(palette.primaryColor, 0.20);
    ctx.lineWidth = 1;
    ctx.strokeRect(32, 32, w - 64, h - 64);

    const drawHeaderAndContent = (logoImg) => {
      if (!isCurrent()) return;
      // 章节引导竖条：把论文式编号变成主题化的章节层级，坐标覆盖动态偏移。
      [
        482, 575, 820, 975,
        1120 + momentOffset,
        1405 + achievementOffset,
        1570 + achievementOffset,
      ].forEach((y) => drawRoundRect(ctx, 52, y - 21, 5, 26, 2.5, palette.primaryColor, null));
      // 2. 头部品牌徽标与账本
      drawRoundRect(ctx, 44, 44, 52, 52, 14, tint(palette.primaryColor, 0.12), null);
      if (logoImg) {
        ctx.drawImage(logoImg, 48, 48, 44, 44);
      } else {
        drawRoundRect(ctx, 48, 48, 44, 44, 10, palette.primaryColor, null);
      }

      ctx.textAlign = 'left';
      ctx.font = 'bold 28px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('蜜记', 104, 78);

      ctx.font = 'bold 13px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`ANNUAL REPORT / ${selectedYear}`, 172, 76);

      // 右侧账本标签
      ctx.textAlign = 'right';
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(ledgerName || '日常账本', RIGHT, 78);
      ctx.textAlign = 'left';

      // 顶部细线
      ctx.strokeStyle = tint(palette.primaryColor, 0.22);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LEFT, 114);
      ctx.lineTo(RIGHT, 114);
      ctx.stroke();

      // 3. 标题与副标
      ctx.font = 'bold 54px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText(`${selectedYear}`, LEFT, 175);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度财务账单报告 · 记录这一年的每一笔', LEFT, 212);

      // 4. 核心年度总支出 Hero：装饰竖条内移，文字统一从 LEFT 起排
      drawRoundRect(ctx, 48, 228, 654, 128, 22, tint(palette.primaryColor, 0.08), null);
      drawRoundRect(ctx, 60, 250, 6, 82, 3, palette.primaryColor, null);
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度总支出', LEFT, 265);

      ctx.font = 'bold 64px -apple-system, sans-serif';
      ctx.fillStyle = palette.expenseColor;
      const expenseDisplay = hidePosterAmount ? '¥ ****' : `¥ ${annualExpenseFormatted}`;
      ctx.fillText(expenseDisplay, LEFT, 338);

      // 5. 成对核心指标卡片 (总收入 & 净储蓄)
      drawRoundRect(ctx, 48, 365, 654, 96, 16, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.14));

      // 左列：总收入
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('年度总收入', 76, 402);

      ctx.font = 'bold 28px -apple-system, sans-serif';
      ctx.fillStyle = palette.incomeColor;
      const incomeDisplay = (hidePosterAmount || hidePosterIncome) ? '****' : `¥ ${annualIncomeFormatted}`;
      ctx.fillText(incomeDisplay, 76, 442);

      // 中间分割线
      ctx.strokeStyle = tint(palette.primaryColor, 0.20);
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
      ctx.fillText('01 · 这一年的记录', LEFT, 482);
      // 01 事实条：2×2 等分网格，标签左对齐、数值右对齐；两行避免中文标签与金额互相挤压。
      drawRoundRect(ctx, 48, 494, 654, 64, 12, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.14));
      const factColW = 654 / 2;
      [
        { label: '记账天数', value: `${recordedDaysCount}天` },
        { label: '累计记录', value: `${totalRecordsCount}笔` },
        { label: '月均支出', value: hidePosterAmount ? '****' : `¥${monthlyAverageExpenseFormatted}` },
        { label: '最长连续', value: `${maxConsecutiveDays}天` },
      ].forEach((fact, i) => {
        const colL = 48 + (i % 2) * factColW + 20;
        const colR = 48 + ((i % 2) + 1) * factColW - 20;
        const y = 516 + Math.floor(i / 2) * 26;
        ctx.textAlign = 'left';
        ctx.font = '17px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(fact.label, colL, y, colR - colL - 110);
        ctx.textAlign = 'right';
        ctx.font = 'bold 17px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(fact.value, colR, y, 100);
        ctx.textAlign = 'left';
      });

      // 7. 第一章：01 · 12 个月支出走势
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('02 · 月度支出走势', LEFT, 575);

      if (peakMonthNum > 0) {
        ctx.textAlign = 'right';
        ctx.font = '18px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(`峰值: ${peakMonthNum}月`, RIGHT, 575);
        ctx.textAlign = 'left';
      }

      // 绘制 12 根柱子 (基准线 y=715, 高度最多 100px)
      const chartBaseY = 715;
      const barW = 26;
      // 12 根柱子在 LEFT..RIGHT 内等距分布，月份标签不会贴边或越界。
      const startX = LEFT;
      const gapX = (RIGHT - LEFT - barW) / 11;

      monthlyBars.forEach((b, idx) => {
        const bx = startX + idx * gapX;
        const bH = Math.max(6, Math.min(100, Math.round((b.heightPercent * 100) / 100)));
        const by = chartBaseY - bH;

        // 柱体底轨与填充
        drawRoundRect(ctx, bx, chartBaseY - 100, barW, 100, 6, tint(palette.primaryColor, 0.07), null);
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
      ctx.fillText(`最高 ${peakMonthNum ? peakMonthNum + '月' : '—'} · ${hidePosterAmount ? '****' : '¥' + peakMonthExpenseFormatted}`, LEFT, 772);
      ctx.textAlign = 'right';
      ctx.fillText(`最低 ${lowestMonthNum ? lowestMonthNum + '月' : '—'} · ${hidePosterAmount ? '****' : '¥' + lowestMonthExpenseFormatted}`, RIGHT, 772);
      ctx.textAlign = 'left';
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('03 · 年度洞察', LEFT, 820);
      ctx.font = '20px -apple-system, sans-serif';
      const insights = [
        ['笔均支出', avgExpensePerRecordFormatted], ['日均支出', dailyAverageExpenseFormatted],
        ['月均支出', monthlyAverageExpenseFormatted], ['月均收入', monthlyAverageIncomeFormatted],
      ];
      // 03 洞察：两列等分，标签左对齐，数值右对齐到列右边界。
      const insightColW = CONTENT_W / 2;
      insights.forEach(([label, value], i) => {
        const colL = LEFT + (i % 2) * insightColW;
        const colR = colL + insightColW - 14;
        const y = 855 + Math.floor(i / 2) * 42;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(label, colL, y, insightColW - 110);
        ctx.fillStyle = '#292D31';
        const hidden = hidePosterAmount || (label === '月均收入' && hidePosterIncome);
        ctx.textAlign = 'right';
        ctx.fillText(hidden ? '****' : `¥${value}`, colR, y, 100);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`最活跃 ${hidePosterIncome || hidePosterAmount ? '****' : (busiestMonthNum ? busiestMonthNum + '月' : '—')} · 储蓄率 ${hidePosterIncome || hidePosterAmount ? '****' : savingsRate} · ${annualCategories.length} 个支出品类`, LEFT, 940);

      // 04 · 支出分类排行
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('04 · 支出分类排行 Top 5', LEFT, 975);

      ctx.textAlign = 'right';
      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`共 ${annualCategories.length} 个品类`, RIGHT, 975);
      ctx.textAlign = 'left';

      let catY = 1015;
      if (annualCategories.length === 0) {
        ctx.font = '20px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText('今年暂无支出分类记录', LEFT, catY);
        catY += 40;
      } else {
        annualCategories.slice(0, 5).forEach((c, idx) => {
          // 序号
          ctx.font = 'bold 20px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(String(idx + 1), LEFT, catY);

          // 名称：固定列起点，不与序号或右侧金额重叠
          ctx.fillStyle = '#292D31';
          ctx.fillText(c.name, LEFT + 24, catY, 340);

          // 金额与百分比：右对齐到各自列边界
          ctx.textAlign = 'right';
          ctx.font = 'bold 20px -apple-system, sans-serif';
          ctx.fillStyle = '#292D31';
          ctx.fillText(hidePosterAmount ? '****' : `¥${c.amountFormatted}`, RIGHT - 60, catY);

          ctx.font = '17px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(`${c.percent}%`, RIGHT, catY);
          ctx.textAlign = 'left';

          // 进度条与内容区同宽
          const barY = catY + 8;
          drawRoundRect(ctx, LEFT, barY, CONTENT_W, 5, 3, tint(palette.primaryColor, 0.12), null);
          const fillW = Math.max(6, Math.min(CONTENT_W, (CONTENT_W * c.percent) / 100));
          drawRoundRect(ctx, LEFT, barY, fillW, 5, 3, palette.primaryColor, null);

          catY += 52;
        });
      }

      // 9. 第三章：03 · 消费与收入瞬间 (Moments)
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('05 · 消费与收入瞬间', LEFT, 1120 + momentOffset);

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
        drawRoundRect(ctx, 48, momentY, 654, 64, 12, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.14));

        ctx.font = '17px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(m.label, LEFT, momentY + 26);

        ctx.textAlign = 'right';
        ctx.fillText(m.date || '', RIGHT, momentY + 26);
        ctx.textAlign = 'left';

        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(m.title, LEFT, momentY + 50, 380);

        ctx.textAlign = 'right';
        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = m.color;
        ctx.fillText(hidePosterAmount || (hidePosterIncome && m.income) ? '****' : m.amount, RIGHT, momentY + 50);
        ctx.textAlign = 'left';

        momentY += 76;
      });

      // 10. 第四章：04 · 记账成就 (Achievements)
      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('06 · 年度成就', LEFT, 1405 + achievementOffset);

      drawRoundRect(ctx, 48, 1435 + achievementOffset, 654, 96, 14, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.14));

      achievements.forEach((ach, aIdx) => {
        const colW = CONTENT_W / 3;
        const colX = LEFT + aIdx * colW;

        if (aIdx > 0) {
          ctx.strokeStyle = tint(palette.primaryColor, 0.20);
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
      ctx.fillText('07 · 记录生活，记录美好', LEFT, 1570 + achievementOffset);
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('这一年，每一笔收支都见证着认真生活的你。', LEFT, 1605 + achievementOffset);

      // 海报底栏
      ctx.strokeStyle = tint(palette.primaryColor, 0.20);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LEFT, 1640 + achievementOffset);
      ctx.lineTo(RIGHT, 1640 + achievementOffset);
      ctx.stroke();

      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('蜜记 · 每一笔都清晰', LEFT, 1687 + achievementOffset);

      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('记录每一笔，看清每一天', LEFT, 1717 + achievementOffset);

      // 右下角小徽章
      drawRoundRect(ctx, 646, 1670 + achievementOffset, 56, 56, 14, tint(palette.primaryColor, 0.08), tint(palette.primaryColor, 0.16));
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
   * 保存临时图片到系统相册。
   * 不再调用 wx.showModal / wx.showShareImageMenu：成功与权限失败统一由自绘
   * bee-confirm 反馈，权限引导走 wx.openSetting，保证与小程序整体 UI 一致。
   * 低版本基础库缺少能力时静默降级为 toast，不抛异常。
   */
  saveImageToAlbum(filePath, { guideAfterSave = false } = {}) {
    if (!filePath || typeof wx.saveImageToPhotosAlbum !== 'function') {
      wx.showToast({ title: '当前版本暂不支持保存图片', icon: 'none' });
      return;
    }
    const showGuide = (title, content, confirmText, showCancel, action) => {
      this.setData({
        showShareGuide: true,
        shareGuideTitle: title,
        shareGuideContent: content,
        shareGuideConfirmText: confirmText,
        shareGuideShowCancel: showCancel,
        shareGuideAction: action,
      });
    };
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => {
        if (guideAfterSave) {
          showGuide(
            '海报已保存到相册',
            '打开微信聊天，点「+」→「相册」选择刚保存的海报即可发送；也可点右上角「···」转发账单卡片。',
            '知道了',
            false,
            '',
          );
        } else {
          wx.showToast({ title: '海报已保存到相册', icon: 'success', duration: 2500 });
        }
      },
      fail: (err) => {
        console.warn('[AnnualReport] saveImageToPhotosAlbum fail:', err);
        showGuide('需要相册权限', '请开启相册权限后，再保存海报图片。', '去设置', true, 'openSetting');
      },
    });
  },

  /**
   * 小程序卡片分享：内容由预览区「包含账单概览」开关决定，统一走 buildShareConfig。
   * 关闭开关或概览图未就绪时使用项目已有品牌封面，不把账单直接发给好友。
   */
  onShareAppMessage() {
    return buildShareConfig({
      title: `蜜记 · ${this.data.selectedYear} 年度账单报告`,
      shareCardImage: this._shareCardImage,
      shareCardWithBill: this.data.shareCardWithBill,
    });
  },

  // 朋友圈分享复用同一配置，保证两个入口内容一致。
  onShareTimeline() {
    return buildShareConfig({
      title: `蜜记 · ${this.data.selectedYear} 年度账单报告`,
      shareCardImage: this._shareCardImage,
      shareCardWithBill: this.data.shareCardWithBill,
    });
  },
});
