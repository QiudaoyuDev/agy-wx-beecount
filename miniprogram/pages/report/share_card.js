// miniprogram/pages/report/share_card.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, getDaysInMonth } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const appearance = require('../../utils/appearance');
const { readMigratedStorage } = require('../../utils/storage-migration');

function globalAmountsHidden() {
  try { return !!readMigratedStorage('hideAmounts'); }
  catch (_) { return true; } // 无法读取时按隐藏处理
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
    posterPreviewUrl: '',
    generatingPoster: false,
  },

  onLoad(options = {}) {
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
        userNickname: user.nickName || '悦记达人',
      });

      this.loadMonthReportData();
    });
  },

  onShow() {
    if (globalAmountsHidden() && !this.data.hideAmount) {
      this._posterGenerationId = (this._posterGenerationId || 0) + 1;
      if (this.data.generatingPoster) wx.hideLoading();
      this.setData({ hideAmount: true, posterPreviewUrl: '', showPosterModal: false, generatingPoster: false });
    }
    if (this.data.ledgerId) {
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
    this._reportRequest = (this._reportRequest || 0) + 1;
    this.setData({
      selectedMonth: val,
      displayYearMonth: `${y}年${m}月`,
      loading: true,
      reportError: false,
      posterPreviewUrl: '',
      showPosterModal: false,
    });
    this.loadMonthReportData();
  },

  /**
   * 拉取月度报表数据（支持多页加载完整月度记录）
   */
  async loadMonthReportData({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) {
      this.setData({ loading: false, reportError: true });
      return;
    }
    const requestId = this._reportRequest = (this._reportRequest || 0) + 1;
    const selectedMonth = this.data.selectedMonth;
    const isCurrent = () => this._reportRequest === requestId &&
      this.data.selectedMonth === selectedMonth && this.data.ledgerId === ledgerId;

    // 静默刷新同样使旧报表失效，直到本代请求完成才能导出或复制。
    this.setData({ loading: true, reportError: false, posterPreviewUrl: '', showPosterModal: false });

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
      this._posterCache = {};
      this.setData({
        loading: false,
        reportError: false,
        posterPreviewUrl: '',
        showPosterModal: false,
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
      });
    } catch (err) {
      if (!isCurrent()) return;
      console.warn('[ShareCard] loadMonthReportData failed:', err);
      this.setData({ loading: false, reportError: true, posterPreviewUrl: '', showPosterModal: false });
      wx.showToast({ title: '月度报告加载失败，请重试', icon: 'none' });
    }
  },

  /**
   * 复制格式化文本账单（支持隐私保护状态）
   */
  copyTextSummary() {
    if (this.data.loading || this.data.reportError) return;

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
      hideIncome,
      hideAmount,
    } = this.data;

    let text = `【悦记 · ${displayYearMonth} 财务账单】\n`;
    text += `📒 账本：${ledgerName || '日常账本'}\n`;
    text += `💸 当月总支出：${hideAmount ? '****' : '¥' + monthExpenseFormatted}\n`;
    text += `💰 总收入：${hideAmount || hideIncome ? '****' : '¥' + monthIncomeFormatted}\n`;
    text += `🌟 月度结余：${hideAmount || hideIncome ? '****' : (balanceNum >= 0 ? '+' : '-') + '¥' + balanceFormatted + '（储蓄率 ' + savingsRate + '）'}\n`;
    text += `🗓️ 记账 ${activeDays} 天 · 累计 ${totalRecordsCount} 笔 · 日均支出 ${hideAmount ? '****' : '¥' + dailyAverageFormatted}\n`;

    if (topCategories.length > 0) {
      text += `\n🏆 支出分类排行 Top 3：\n`;
      topCategories.forEach((c, idx) => {
        text += `  ${idx + 1}. ${c.name}：${hideAmount ? '****' : '¥' + c.amountFormatted} (${c.percent}%)\n`;
      });
    }

    if (incomeCategories.length) {
      text += `\n🏆 收入分类排行 Top 3：\n`;
      incomeCategories.forEach((c, idx) => { text += `  ${idx + 1}. ${c.name}：${hideAmount || hideIncome ? '****' : '¥' + c.amountFormatted} (${c.percent}%)\n`; });
    }
    text += `\n— 悦记 · 每一笔都清晰 —`;

    wx.setClipboardData({
      data: text,
      success: () => {
        wx.showToast({
          title: '账单文本已复制',
          icon: 'success',
        });
      },
    });
  },

  /**
   * 生成海报并打开预览
   */
  generatePoster() {
    if (this.data.generatingPoster || this.data.loading || this.data.reportError) return;
    const posterKey = this.posterCacheKey();
    this._posterCache = this._posterCache || {};
    if (this._posterCache[posterKey]) {
      this._posterKey = posterKey;
      this.setData({ posterPreviewUrl: this._posterCache[posterKey], generatingPoster: false, showPosterModal: true });
      return;
    }
    const reportRequest = this._reportRequest;
    const generationId = this._posterGenerationId = (this._posterGenerationId || 0) + 1;
    const isCurrent = () => this._posterGenerationId === generationId;
    this.setData({ generatingPoster: true, posterPreviewUrl: '' });

    if (!this.data.showPosterModal) wx.showLoading({ title: '正在生成海报...', mask: true });

    const query = wx.createSelectorQuery();
    query
      .select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!isCurrent()) return;
        if (!res || !res[0] || !res[0].node) {
          wx.hideLoading();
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
                wx.hideLoading();
                const current = appearance.getResolvedAppearance();
                const currentKey = `${current.primaryColor}:${current.incomeColor}:${current.expenseColor}:${this.data.hideAmount}:${this.data.hideIncome}:${this.data.ledgerId}:${this.data.selectedMonth}:${this._reportVersion}`;
                if (currentKey !== posterKey || reportRequest !== this._reportRequest || this.data.loading || this.data.reportError) {
                  this.setData({ generatingPoster: false, posterPreviewUrl: '' });
                  wx.showToast({ title: '设置已变化，请重新生成海报', icon: 'none' });
                  return;
                }
                this._posterKey = posterKey;
                this._posterCache[posterKey] = fileRes.tempFilePath;
                this.setData({ generatingPoster: false, posterPreviewUrl: fileRes.tempFilePath, showPosterModal: true });
              },
              fail: (err) => {
                if (!isCurrent()) return;
                wx.hideLoading();
                console.error('canvasToTempFilePath fail:', err);
                this.setData({ generatingPoster: false });
                wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
              },
            });
          }, isCurrent);
        } catch (e) {
          if (!isCurrent()) return;
          wx.hideLoading();
          console.error('drawPosterOnCanvas error:', e);
          this.setData({ generatingPoster: false });
          wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
        }
      });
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
    if (this.data.generatingPoster) wx.hideLoading();
    this.setData({ showPosterModal: false, generatingPoster: false, posterPreviewUrl: '' });
  },

  preventDpt() {},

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

    // 1. 全局温润纸质底色 #FFFEFA 与边框
    ctx.fillStyle = '#FFFEFA';
    ctx.fillRect(0, 0, w, h);

    // 细致内衬边框
    ctx.strokeStyle = '#E8E7DD';
    ctx.lineWidth = 1;
    ctx.strokeRect(32, 32, w - 64, h - 64);

    // 2. 头部品牌徽标与账本
    const drawHeaderContent = (logoImg) => {
      if (!isCurrent()) return;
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
      ctx.fillText('MONTH IN REVIEW', 172, 76);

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
      ctx.font = 'bold 48px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText(displayYearMonth, 48, 178);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('月度财务报告 · 精打细算 理性消费', 48, 216);

      // 4. 核心当月总支出 Hero
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('当月总支出 · CNY', 48, 276);

      ctx.font = 'bold 66px -apple-system, sans-serif';
      ctx.fillStyle = palette.expenseColor;
      const expenseDisplay = hideAmount ? '¥ ****' : `¥ ${monthExpenseFormatted}`;
      ctx.fillText(expenseDisplay, 48, 350);

      // 5. 成对核心指标卡片 (总收入 & 月度结余)
      drawRoundRect(ctx, 48, 388, 654, 112, 18, '#F7F7F2', null);

      // 左列：总收入
      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('总收入', 76, 426);

      ctx.font = 'bold 30px -apple-system, sans-serif';
      ctx.fillStyle = palette.incomeColor;
      const incomeDisplay = hideAmount || hideIncome ? '****' : `¥ ${monthIncomeFormatted}`;
      ctx.fillText(incomeDisplay, 76, 470);

      // 中间分割线
      ctx.strokeStyle = '#E8E7DD';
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
      drawRoundRect(ctx, 48, 524, 654, 58, 12, '#F7F7F2', null);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('记账天数', 76, 560);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 20px -apple-system, sans-serif';
      ctx.fillText(`${activeDays} 天`, 160, 560);

      ctx.fillStyle = '#C2C2BB';
      ctx.fillText('·', 270, 560);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('记账笔数', 305, 560);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 20px -apple-system, sans-serif';
      ctx.fillText(`${totalRecordsCount} 笔`, 389, 560);

      ctx.fillStyle = '#C2C2BB';
      ctx.fillText('·', 490, 560);

      ctx.font = '20px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('日均支出', 525, 560);
      ctx.fillStyle = '#292D31';
      ctx.font = 'bold 20px -apple-system, sans-serif';
      ctx.fillText(hideAmount ? '****' : `¥${dailyAverageFormatted}`, 609, 560);

      // 双列排行：收入隐藏时保留分类和占比。
      const drawRanking = (title, items, x, hidden) => {
        ctx.font = 'bold 24px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        ctx.fillText(title, x, 630);
        if (!items.length) { ctx.font = '20px -apple-system, sans-serif'; ctx.fillStyle = '#8C8D88'; ctx.fillText('暂无分类明细', x, 672); }
        items.slice(0, 5).forEach((c, index) => {
          const y = 672 + index * 82;
          ctx.textAlign = 'left'; ctx.font = 'bold 21px -apple-system, sans-serif'; ctx.fillStyle = '#292D31';
          ctx.fillText(c.name, x, y, 190);
          ctx.font = '20px -apple-system, sans-serif';
          ctx.fillText(hidden ? '****' : `¥${c.amountFormatted}`, x, y + 27, 190);
          ctx.textAlign = 'right'; ctx.fillStyle = '#8C8D88'; ctx.fillText(`${c.percent}%`, x + 305, y + 27);
          ctx.textAlign = 'left';
          drawRoundRect(ctx, x, y + 38, 305, 6, 3, '#E8E7DD', null);
          drawRoundRect(ctx, x, y + 38, Math.max  (6, Math.min(305, 305 * c.percent / 100)), 6, 3, palette.primaryColor, null);
        });
      };
      drawRanking('支出排行', topCategories, 48, hideAmount);
      drawRanking('收入排行', incomeCategories, 397, hideAmount || hideIncome);

      // 9. 海报底栏 (BeePosterFooter)
      ctx.strokeStyle = '#E8E7DD';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(48, 1170);
      ctx.lineTo(702, 1170);
      ctx.stroke();

      ctx.font = 'bold 24px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('悦记 · 每一笔都清晰', 48, 1220);

      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText('简单温暖的个人与共享记账', 48, 1255);

      // 右下角小徽章
      drawRoundRect(ctx, 646, 1205, 56, 56, 14, '#F7F7F2', '#E8E7DD');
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
        console.warn('saveImageToPhotosAlbum fail:', err);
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
      title: `悦记 · ${this.data.displayYearMonth} 财务账单报告`,
      path: `/pages/index/index`,
    };
  },
});
