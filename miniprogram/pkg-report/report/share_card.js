// miniprogram/pkg-report/report/share_card.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, getDaysInMonth } = require('../../utils/format');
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

function globalAmountsHidden() {
  try { return !!readMigratedStorage('hideAmounts'); }
  catch (_) { return true; } // 无法读取时按隐藏处理
}

// 把主题主色转成带透明度的派生色：海报跟随换肤，但不再写死暖蜜黄。
function tint(hex, alpha) {
  const raw = String(hex || '').trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(248, 201, 28, ${alpha})`;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function validMonth(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/**
 * 辅助绘制圆角矩形
 */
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
    userAvatar: '',
    userNickname: '',

    selectedMonth: '', // "YYYY-MM"
    displayYearMonth: '', // "2026年11月"
    hideAmount: false, // 首页全局隐藏所有金额
    hideIncome: false, // 海报单独隐藏收入
    incomeCategories: [],

    // 核心财务统计
    monthExpense: 0,
    monthIncome: 0,
    balanceNum: 0,
    monthExpenseFormatted: '0.00',
    monthIncomeFormatted: '0.00',
    balanceFormatted: '0.00',
    savingsRate: '0%',

    // 关键统计事实
    activeDays: 0,
    totalRecordsCount: 0,
    dailyAverageFormatted: '0.00',

    // 分类排行榜 Top 5
    topCategories: [],

    // 最大单笔支出
    largestExpense: null,

    loading: true,
    reportError: false,
    showPosterModal: false,
    activeShareTab: 'poster', // 'poster' (海报预览) | 'card' (卡片分享)
    posterPreviewUrl: '',
    generatingPoster: false,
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

  onLoad(options = {}) {
    this._skipNextOnShow = true;
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const defaultMonth = validMonth(options.month) ? options.month : `${curYear}-${curMonth}`;

    const [y, m] = defaultMonth.split('-');
    this.setData({
      selectedMonth: defaultMonth,
      displayYearMonth: `${y}年${m}月`,
      hideAmount: globalAmountsHidden() || options.hideAmount === 'true' || options.hideAmount === true,
    });

    app.whenLoginReady(() => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const ledgerName = (current && current._id === ledgerId && current.name) || '日常账本';
      const user = app.globalData.user || {};

      this.setData({
        ledgerId,
        ledgerName,
        userAvatar: user.avatarUrl || '/images/avatars/anon.svg',
        userNickname: user.nickName || '勤劳蜜友',
      });

      this.loadMonthReportData({ allowCache: true });
    });
  },

  onShow() {
    // 返回页面时收起自绘分享面板与引导层，避免遮罩残留。
    if (this.data.showShareSheet || this.data.showShareGuide) this.setData({ showShareSheet: false, showShareGuide: false });
    if (globalAmountsHidden() && !this.data.hideAmount) {
      this._posterGenerationId = (this._posterGenerationId || 0) + 1;
      if (this.data.generatingPoster) {
        hideOverlay(this, this._posterLoadingToken);
        this._posterLoadingToken = null;
      }
      this.setData({ hideAmount: true, posterPreviewUrl: '', showPosterModal: false, generatingPoster: false });
    }
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (this.data.ledgerId) {
      const currentRev = typeof app.getDashboardCacheRevision === 'function'
        ? app.getDashboardCacheRevision(this.data.ledgerId)
        : 0;
      if (this._loadedLedgerId === this.data.ledgerId &&
          this._loadedMonth === this.data.selectedMonth &&
          this._loadedRevision === currentRev &&
          !this.data.reportError &&
          !this.data.loading) {
        return;
      }
      this.loadMonthReportData({ silent: true });
    }
  },

  /**
   * 切换隐藏/显示金额隐私模式
   */
  togglePrivacy() {
    if (this.data.generatingPoster) return;
    const wasPreviewing = this.data.showPosterModal;
    const hideIncome = !this.data.hideIncome;
    const key = this.posterCacheKey(hideIncome);
    const cached = wasPreviewing && !this.data.loading && !this.data.reportError && this._posterCache && this._posterCache[key];
    if (cached) {
      this._posterKey = key;
      this.setData({ hideIncome, posterPreviewUrl: cached, generatingPoster: false });
      return;
    }
    this.setData({ hideIncome, posterPreviewUrl: '' }, () => { if (wasPreviewing) this.generatePoster(); });
  },

  posterCacheKey(hideIncome = this.data.hideIncome) {
    const palette = appearance.getResolvedAppearance();
    return `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}:${this.data.hideAmount}:${hideIncome}:${this.data.ledgerId}:${this.data.selectedMonth}:${this._reportVersion}`;
  },

  /**
   * 切换月份
   */
  onMonthChange(e) {
    const val = e.detail.value; // "YYYY-MM"
    if (!validMonth(val) || val === this.data.selectedMonth) return;
    const [y, m] = val.split('-');
    // 立即失效正在导出的海报和旧报表，避免新标题展示旧数据。
    // 同时作废旧分享卡片图，避免切换月份后转发上一期的账单概览。
    this._reportRequest = (this._reportRequest || 0) + 1;
    this._shareCardImage = '';
    this.setData({
      selectedMonth: val,
      displayYearMonth: `${y}年${m}月`,
      loading: true,
      reportError: false,
      posterPreviewUrl: '',
      shareCardPreviewUrl: '',
      showPosterModal: false,
    });
    this.loadMonthReportData({ allowCache: true });
  },

  /**
   * 拉取月度报表数据（支持多页加载完整月度记录与统一缓存复用）
   */
  async loadMonthReportData({ silent = false, allowCache = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) {
      this.setData({ loading: false, reportError: true });
      return;
    }
    const requestId = this._reportRequest = (this._reportRequest || 0) + 1;
    const selectedMonth = this.data.selectedMonth;
    const openid = (app.globalData && app.globalData.openid) || '';
    const loadRevision = typeof app.getDashboardCacheRevision === 'function'
      ? app.getDashboardCacheRevision(ledgerId)
      : 0;
    const isCurrent = () => this._reportRequest === requestId &&
      this.data.selectedMonth === selectedMonth && this.data.ledgerId === ledgerId;

    // 静默刷新或切换月份均先作废旧分享卡片图与海报预览，严守隐私与导出一致性。
    this._shareCardImage = '';
    if (allowCache && openid) {
      const cached = dataCache.get('report', `month:${ledgerId}:${selectedMonth}`, {
        openid,
        domainRevision: loadRevision,
        staleTimeMs: getPeriodStaleTimeMs({ mode: 'month', month: selectedMonth }),
      });
      if (cached.hit && cached.fresh && cached.data) {
        this._reportVersion = (this._reportVersion || 0) + 1;
        this._loadedLedgerId = ledgerId;
        this._loadedMonth = selectedMonth;
        this._loadedRevision = loadRevision;
        this._posterCache = {};
        this.setData({
          loading: false,
          reportError: false,
          posterPreviewUrl: '',
          shareCardPreviewUrl: '',
          showPosterModal: false,
          ...cached.data,
        });
        this.prepareShareCard();
        return;
      }
    }

    this.setData({ loading: true, reportError: false, posterPreviewUrl: '', shareCardPreviewUrl: '', showPosterModal: false });

    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);

    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const nextY = month === 12 ? year + 1 : year;
    const nextM = month === 12 ? 1 : month + 1;
    const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

    try {
      const records = [];
      let cursor = null;
      let hasMore = true;
      let pageCount = 0;
      let snapshotRevision;
      const seenCursors = new Set();

      // 只展示完整统计；异常游标或超过安全上限时直接报错。
      while (hasMore) {
        if (++pageCount > 1000) throw new Error('月度记录分页超过安全上限');
        const params = {
          ledgerId,
          start,
          end,
          pageSize: 50,
        };
        if (cursor) {
          params.cursor = cursor;
          params.expectedRevision = snapshotRevision;
        }

        const res = await callCloud('record/list', params, { showError: false });
        if (!isCurrent()) return;
        if (!Number.isInteger(res.snapshotRevision)) throw new Error('月度记录缺少快照版本');
        if (snapshotRevision === undefined) snapshotRevision = res.snapshotRevision;
        else if (snapshotRevision !== res.snapshotRevision) throw new Error('月度记录快照已变化');
        if (!Array.isArray(res.records) || typeof res.hasMore !== 'boolean') throw new Error('月度记录分页格式错误');
        const list = res.records;
        records.push(...list);

        hasMore = res.hasMore;
        if (hasMore) {
          if (!list.length || !res.nextCursor || typeof res.nextCursor.date !== 'string' || !res.nextCursor.date.trim() || typeof res.nextCursor.id !== 'string' || !res.nextCursor.id.trim()) throw new Error('月度记录分页缺少游标');
          if (cursor && res.nextCursor.date > cursor.date) throw new Error('月度记录分页日期倒退');
          const cursorKey = JSON.stringify([res.nextCursor.date, res.nextCursor.id]);
          if (seenCursors.has(cursorKey)) throw new Error('月度记录分页游标重复');
          seenCursors.add(cursorKey);
          cursor = res.nextCursor;
        } else if (res.nextCursor != null) {
          throw new Error('月度记录分页状态不一致');
        }
      }

      let expSum = 0;
      let incSum = 0;
      const catMap = new Map();
      const incomeMap = new Map();
      const addCategory = (map, record, amount) => {
        const key = record.categoryId
          ? JSON.stringify(['id', String(record.categoryId)])
          : JSON.stringify(['legacy', String(record.parentCategory || ''), String(record.categoryName || '')]);
        const category = map.get(key) || { key, name: record.categoryName || record.parentCategory || '其他', icon: record.categoryIcon, amount: 0 };
        category.amount += amount;
        map.set(key, category);
      };
      const daySet = new Set();
      let maxExpenseRecord = null;

      records.forEach((r) => {
        const amt = Number(r.amount) || 0;
        if (r.date) daySet.add(r.date);

        if (r.type === 'income') {
          incSum += amt;
          addCategory(incomeMap, r, amt);
        } else if (r.type === 'expense') {
          expSum += amt;
          addCategory(catMap, r, amt);

          if (!maxExpenseRecord || amt > Number(maxExpenseRecord.amount)) {
            maxExpenseRecord = r;
          }
        }
      });

      const balance = incSum - expSum;
      let savingsRate = '0%';
      if (incSum > 0) {
        const rate = Math.max(0, Math.min(100, (balance / incSum) * 100));
        savingsRate = `${rate.toFixed(1)}%`;
      }

      // 计算分类 Top 3
      const sortedCats = Array.from(catMap.values()).sort((a, b) => b.amount - a.amount);
      const top5 = sortedCats.slice(0, 3).map((c) => {
        const meta = getCategoryMeta(c.icon || c.name);
        const percent = expSum > 0 ? ((c.amount / expSum) * 100).toFixed(1) : '0';
        return {
          key: c.key,
          name: c.name,
          emoji: meta.emoji || '🔖',
          color: meta.color || appearance.getResolvedAppearance().primaryColor,
          amount: c.amount,
          amountFormatted: formatAmount(c.amount, { showSymbol: false }),
          percent: Number(percent),
        };
      });

      // 日均支出
      const daysCountInMonth = getDaysInMonth(year, month);
      const today = new Date();
      const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      const elapsedDays = selectedMonth < currentMonth ? daysCountInMonth : selectedMonth === currentMonth ? today.getDate() : 0;
      const dailyAverage = elapsedDays ? expSum / elapsedDays : 0;

      let largestExpenseData = null;
      if (maxExpenseRecord) {
        largestExpenseData = {
          ...maxExpenseRecord,
          amountFormatted: formatAmount(Number(maxExpenseRecord.amount), { showSymbol: false }),
        };
      }

      if (!isCurrent()) return;
      this._reportVersion = (this._reportVersion || 0) + 1;
      this._loadedLedgerId = ledgerId;
      this._loadedMonth = selectedMonth;
      this._loadedRevision = loadRevision;
      this._posterCache = {};
      const reportSnapshot = {
        monthExpense: expSum,
        monthIncome: incSum,
        balanceNum: balance,
        monthExpenseFormatted: formatAmount(expSum, { showSymbol: false }),
        monthIncomeFormatted: formatAmount(incSum, { showSymbol: false }),
        balanceFormatted: formatAmount(Math.abs(balance), { showSymbol: false }),
        savingsRate,
        activeDays: daySet.size,
        totalRecordsCount: records.length,
        dailyAverageFormatted: formatAmount(dailyAverage, { showSymbol: false }),
        topCategories: top5,
        incomeCategories: Array.from(incomeMap.values()).sort((a, b) => b.amount - a.amount).slice(0, 3).map(c => ({ ...c, amountFormatted: formatAmount(c.amount, { showSymbol: false }), percent: incSum > 0 ? Number((c.amount / incSum * 100).toFixed(1)) : 0 })),
        largestExpense: largestExpenseData,
      };
      if (openid) {
        dataCache.set('report', `month:${ledgerId}:${selectedMonth}`, reportSnapshot, {
          openid,
          ledgerId,
          domainRevision: loadRevision,
        });
      }
      this.setData({
        loading: false,
        reportError: false,
        posterPreviewUrl: '',
        showPosterModal: false,
        ...reportSnapshot,
      });
      // 账单数据就绪后预生成分享卡片图，避免用户立刻分享时卡片没有账单信息。
      this.prepareShareCard();
    } catch (err) {
      if (!isCurrent()) return;
      console.warn('[ShareCard] loadMonthReportData failed:', err);
      this.setData({ loading: false, reportError: true, posterPreviewUrl: '', showPosterModal: false });
      wx.showToast({ title: '月度报告加载失败，请重试', icon: 'none' });
    }
  },

  /**
   * 组装小程序分享卡片所需的账单概览。金额是否遮蔽只跟随全局金额隐私开关，
   * 不受海报「隐藏收入」这一局部开关影响。
   */
  buildShareCardSpec() {
    return {
      period: this.data.displayYearMonth,
      ledgerName: this.data.ledgerName,
      kind: 'month',
      expenseFormatted: this.data.monthExpenseFormatted,
      incomeFormatted: this.data.monthIncomeFormatted,
      recordDays: this.data.activeDays,
      recordCount: this.data.totalRecordsCount,
      categories: this.data.topCategories || [],
      hidden: globalAmountsHidden() || this.data.hideAmount,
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
   * 生成海报并打开预览
   */
  generatePoster() {
    if (this.data.generatingPoster || this.data.loading || this.data.reportError) return;
    // 重新生成/预览时收起分享面板与引导层，避免状态残留。
    if (this.data.showShareSheet || this.data.showShareGuide) this.setData({ showShareSheet: false, showShareGuide: false });
    const posterKey = this.posterCacheKey();
    this._posterCache = this._posterCache || {};
    if (this._posterCache[posterKey]) {
      this._posterKey = posterKey;
      this.setData({ posterPreviewUrl: this._posterCache[posterKey], generatingPoster: false, showPosterModal: true, activeShareTab: 'poster' });
      return;
    }
    const reportRequest = this._reportRequest;
    const generationId = this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    const isCurrent = () => this._posterGenerationId === generationId;
    this.setData({ generatingPoster: true, posterPreviewUrl: '' });

    const loadingToken = !this.data.showPosterModal
      ? showOverlay(this, { text: '正在生成海报…', slowText: '账单较多，正在仔细排版中…', delayMs: 150 })
      : null;
    this._posterLoadingToken = loadingToken;
    const clearPosterLoading = () => {
      if (this._posterLoadingToken === loadingToken) this._posterLoadingToken = null;
      hideOverlay(this, loadingToken);
    };

    const query = wx.createSelectorQuery();
    query
      .select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!isCurrent()) return;
        if (!res || !res[0] || !res[0].node) {
          clearPosterLoading();
          this.setData({ generatingPoster: false });
          wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
          return;
        }

        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;

        const width = 750;
        const height = 1334;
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
              success: (fileRes) => {
                if (!isCurrent()) return;
                clearPosterLoading();
                const current = appearance.getResolvedAppearance();
                const currentKey = `${current.primaryColor}:${current.incomeColor}:${current.expenseColor}:${this.data.hideAmount}:${this.data.hideIncome}:${this.data.ledgerId}:${this.data.selectedMonth}:${this._reportVersion}`;
                if (currentKey !== posterKey || reportRequest !== this._reportRequest || this.data.loading || this.data.reportError) {
                  this.setData({ generatingPoster: false, posterPreviewUrl: '' });
                  wx.showToast({ title: '设置已变化，请重新生成海报', icon: 'none' });
                  return;
                }
                this._posterKey = posterKey;
                this._posterCache[posterKey] = fileRes.tempFilePath;
                this.setData({ generatingPoster: false, posterPreviewUrl: fileRes.tempFilePath, showPosterModal: true, activeShareTab: 'poster' });
                // 用户即将分享，补一次生成机会，降低异步未就绪导致的回退概率。
                this.prepareShareCard();
              },
              fail: (err) => {
                if (!isCurrent()) return;
                clearPosterLoading();
                console.error('canvasToTempFilePath fail:', err);
                this.setData({ generatingPoster: false });
                wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
              },
            });
          }, isCurrent);
        } catch (e) {
          if (!isCurrent()) return;
          clearPosterLoading();
          console.error('drawPosterOnCanvas error:', e);
          this.setData({ generatingPoster: false });
          wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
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

  onPosterImageError(e) {
    const failedUrl = e.currentTarget.dataset.url;
    if (!failedUrl || failedUrl !== this.data.posterPreviewUrl) return;
    if (this._posterCache) {
      Object.keys(this._posterCache).forEach(key => {
        if (this._posterCache[key] === failedUrl) delete this._posterCache[key];
      });
    }
    this._posterKey = '';
    this.setData({ posterPreviewUrl: '', generatingPoster: false });
    wx.showToast({ title: '海报已失效，请重试', icon: 'none' });
  },

  closePosterModal() {
    this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    if (this.data.generatingPoster) {
      hideOverlay(this, this._posterLoadingToken);
      this._posterLoadingToken = null;
    }
    this.setData({ showPosterModal: false, generatingPoster: false, posterPreviewUrl: '', showShareSheet: false, showShareGuide: false, activeShareTab: 'poster' });
  },

  preventDpt() {},
  preventTouchMove() {},

  savePosterImage() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.reportError) return;
    const current = appearance.getResolvedAppearance();
    const currentKey = `${current.primaryColor}:${current.incomeColor}:${current.expenseColor}:${this.data.hideAmount}:${this.data.hideIncome}:${this.data.ledgerId}:${this.data.selectedMonth}:${this._reportVersion}`;
    if (currentKey !== this._posterKey) {
      this.setData({ posterPreviewUrl: '', showPosterModal: false });
      wx.showToast({ title: '设置已变化，请重新生成海报', icon: 'none' });
      return;
    }
    this.saveImageToAlbum(this.data.posterPreviewUrl);
  },

  /**
   * 在 2D Canvas 上绘制纸质出版物级海报
   */
  drawPosterOnCanvas(ctx, canvas, w, h, callback, isCurrent = () => true) {
    const palette = appearance.getResolvedAppearance();
    // 统一栅格：卡片外框 48..702，内容区统一内缩 28，避免文字贴边或被装饰竖条压住。
    const LEFT = 76;
    const RIGHT = 674;
    const CONTENT_W = RIGHT - LEFT;
    const {
      displayYearMonth,
      ledgerName,
      monthExpenseFormatted,
      monthIncomeFormatted,
      balanceFormatted,
      balanceNum,
      savingsRate,
      activeDays,
      totalRecordsCount,
      dailyAverageFormatted,
      topCategories,
      incomeCategories,
      largestExpense,
      hideIncome,
      hideAmount,
    } = this.data;

    // 1. 暖纸底色 + 主题化品牌顶带与内衬边框（跟随换肤，不再写死暖蜜黄）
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

    // 2. 头部品牌徽标与账本
    const drawHeaderContent = (logoImg) => {
      if (!isCurrent()) return;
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
      ctx.fillText('MONTH IN REVIEW', 172, 76);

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
      ctx.font = 'bold 48px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText(displayYearMonth, LEFT, 178, CONTENT_W);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('月度财务报告 · 记录本月的每一笔', LEFT, 216, CONTENT_W);

      // 4. 核心当月总支出 Hero：装饰竖条放在卡片内侧，文字统一从 LEFT 起排
      drawRoundRect(ctx, 48, 238, 654, 138, 22, tint(palette.primaryColor, 0.08), null);
      drawRoundRect(ctx, 60, 260, 6, 90, 3, palette.primaryColor, null);
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('当月总支出', LEFT, 276);

      ctx.font = 'bold 66px -apple-system, sans-serif';
      ctx.fillStyle = palette.expenseColor;
      const expenseDisplay = hideAmount ? '¥ ****' : `¥ ${monthExpenseFormatted}`;
      ctx.fillText(expenseDisplay, LEFT, 350, CONTENT_W);

      // 5. 成对核心指标卡片 (总收入 & 月度结余)
      drawRoundRect(ctx, 48, 388, 654, 112, 18, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.14));

      // 左列：总收入
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('总收入', 76, 426);

      ctx.font = 'bold 30px -apple-system, sans-serif';
      ctx.fillStyle = palette.incomeColor;
      const incomeDisplay = hideAmount || hideIncome ? '****' : `¥ ${monthIncomeFormatted}`;
      ctx.fillText(incomeDisplay, 76, 470);

      // 中间分割线
      ctx.strokeStyle = tint(palette.primaryColor, 0.20);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(375, 412);
      ctx.lineTo(375, 476);
      ctx.stroke();

      // 右列：月度结余
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('月度结余', 405, 426);

      ctx.font = 'bold 30px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      const balanceSign = balanceNum >= 0 ? '+' : '-';
      const balanceDisplay = hideAmount || hideIncome ? '****' : `${balanceSign}¥ ${balanceFormatted}`;
      ctx.fillText(balanceDisplay, 405, 470);

      if (!hideAmount && !hideIncome) {
        ctx.textAlign = 'right';
        ctx.font = '18px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(`储蓄率 ${savingsRate}`, 674, 470);
        ctx.textAlign = 'left';
      }

      // 6. 事实数据胶囊条 (Facts Strip)
      drawRoundRect(ctx, 48, 524, 654, 58, 12, tint(palette.primaryColor, 0.055), tint(palette.primaryColor, 0.12));

      // 事实条改为三等分列：标签左对齐、数值右对齐到列右边界，移除手写分隔符。
      const factColW = 654 / 3;
      [
        { label: '记账天数', value: `${activeDays} 天` },
        { label: '记账笔数', value: `${totalRecordsCount} 笔` },
        { label: '日均支出', value: hideAmount ? '****' : `¥${dailyAverageFormatted}` },
      ].forEach((fact, i) => {
        const colL = 48 + i * factColW + 20;
        const colR = 48 + (i + 1) * factColW - 20;
        ctx.textAlign = 'left';
        ctx.font = '20px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText(fact.label, colL, 560, colR - colL - 100);
        ctx.textAlign = 'right';
        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(fact.value, colR, 560, 96);
        ctx.textAlign = 'left';
      });

      // 双列排行卡片：把两栏收进浅色卡片，去掉报表式的裸文字排版。
      drawRoundRect(ctx, 40, 602, 318, 320, 20, tint(palette.primaryColor, 0.045), null);
      drawRoundRect(ctx, 389, 602, 313, 320, 20, tint(palette.primaryColor, 0.045), null);
      // 双列排行：x 与 barW 由各自卡片内边距确定，金额与占比右对齐到同一列边界。
      const drawRanking = (title, items, x, barW, hidden) => {
        ctx.font = 'bold 24px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(title, x, 630, barW);
        if (!items.length) { ctx.font = '20px -apple-system, sans-serif'; ctx.fillStyle = '#8C8D88'; ctx.fillText('暂无分类明细', x, 672, barW); }
        items.slice(0, 3).forEach((c, index) => {
          const y = 672 + index * 82;
          ctx.textAlign = 'left'; ctx.font = 'bold 21px -apple-system, sans-serif'; ctx.fillStyle = '#292D31';
          ctx.fillText(c.name, x, y, barW - 60);
          ctx.font = '20px -apple-system, sans-serif';
          ctx.fillText(hidden ? '****' : `¥${c.amountFormatted}`, x, y + 27, barW - 90);
          ctx.textAlign = 'right'; ctx.fillStyle = '#8C8D88'; ctx.fillText(`${c.percent}%`, x + barW, y + 27);
          ctx.textAlign = 'left';
          drawRoundRect(ctx, x, y + 38, barW, 6, 3, tint(palette.primaryColor, 0.12), null);
          drawRoundRect(ctx, x, y + 38, Math.max(6, Math.min(barW, barW * c.percent / 100)), 6, 3, palette.primaryColor, null);
        });
      };
      drawRanking('支出排行', topCategories, 60, 278, hideAmount);
      drawRanking('收入排行', incomeCategories, 409, 273, hideAmount || hideIncome);

      // 8. 单笔最大支出：与页面预览一致，同时填补原海报下半部的大片空白。
      const highlightY = 948;
      drawRoundRect(ctx, 48, highlightY, 654, 112, 20, tint(palette.primaryColor, 0.06), tint(palette.primaryColor, 0.16));
      drawRoundRect(ctx, 60, highlightY + 26, 6, 60, 3, palette.primaryColor, null);
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('本月单笔最大支出', 76, highlightY + 40);
      if (largestExpense) {
        ctx.font = 'bold 23px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(`${largestExpense.categoryName || '未分类'} · ${largestExpense.date || ''}`, 76, highlightY + 80, 380);
        ctx.textAlign = 'right';
        ctx.font = 'bold 30px -apple-system, sans-serif';
        ctx.fillStyle = palette.expenseColor;
        ctx.fillText(hideAmount ? '****' : `¥${largestExpense.amountFormatted}`, 674, highlightY + 80);
        ctx.textAlign = 'left';
      } else {
        ctx.font = '20px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText('本月还没有支出记录', 76, highlightY + 80);
      }

      // 9. 海报底栏 (BeePosterFooter)
      ctx.strokeStyle = tint(palette.primaryColor, 0.20);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LEFT, 1170);
      ctx.lineTo(RIGHT, 1170);
      ctx.stroke();

      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('蜜记 · 每一笔都清晰', LEFT, 1220, CONTENT_W);

      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('记录每一笔，看清每一天', LEFT, 1255, CONTENT_W);

      // 右下角小徽章
      drawRoundRect(ctx, 646, 1205, 56, 56, 14, tint(palette.primaryColor, 0.08), tint(palette.primaryColor, 0.16));
      if (logoImg) {
        ctx.drawImage(logoImg, 658, 1217, 32, 32);
      }

      if (callback) callback();
    };

    // 尝试异步加载本地 Logo 图片
    if (canvas && canvas.createImage) {
      const img = canvas.createImage();
      img.onload = () => {
        drawHeaderContent(img);
      };
      img.onerror = () => {
        drawHeaderContent(null);
      };
      img.src = '/images/logo2.png';
    } else {
      drawHeaderContent(null);
    }
  },

  isPosterCurrent() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.reportError) return false;
    const palette = appearance.getResolvedAppearance();
    const key = `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}:${this.data.hideAmount}:${this.data.hideIncome}:${this.data.ledgerId}:${this.data.selectedMonth}:${this._reportVersion}`;
    return key === this._posterKey;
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
    const hidden = this.data.hideIncome;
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
    else if (id === 'toggle-privacy') this.togglePrivacy();
  },

  /** 海报金额隐私开关：仅展示支出明细，隐藏收入与结余。 */
  onTogglePrivacySwitch(e) {
    const nextVal = !!(e && e.detail && e.detail.value);
    if (nextVal !== this.data.hideIncome) {
      this.togglePrivacy();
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
        console.warn('[ShareCard] saveImageToPhotosAlbum fail:', err);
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
      title: `蜜记 · ${this.data.displayYearMonth} 账单报告`,
      shareCardImage: this._shareCardImage,
      shareCardWithBill: this.data.shareCardWithBill,
    });
  },

  // 朋友圈分享复用同一配置，保证两个入口内容一致。
  onShareTimeline() {
    return buildShareConfig({
      title: `蜜记 · ${this.data.displayYearMonth} 账单报告`,
      shareCardImage: this._shareCardImage,
      shareCardWithBill: this.data.shareCardWithBill,
    });
  },
});
