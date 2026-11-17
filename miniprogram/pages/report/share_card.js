// miniprogram/pages/report/share_card.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, getDaysInMonth } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const appearance = require('../../utils/appearance');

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
    hideAmount: false, // 隐私保护开关：隐藏金额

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
      hideAmount: options.hideAmount === 'true' || options.hideAmount === true,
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
    this.setData({
      hideAmount: !this.data.hideAmount,
      posterPreviewUrl: '',
      showPosterModal: false,
    }, () => { if (wasPreviewing) this.generatePoster(); });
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
      const catMap = {};
      const daySet = new Set();
      let maxExpenseRecord = null;

      records.forEach((r) => {
        const amt = Number(r.amount) || 0;
        if (r.date) daySet.add(r.date);

        if (r.type === 'income') {
          incSum += amt;
        } else {
          expSum += amt;
          const cName = r.categoryName || '其他';
          if (!catMap[cName]) {
            catMap[cName] = {
              name: cName,
              icon: r.categoryIcon,
              amount: 0,
            };
          }
          catMap[cName].amount += amt;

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

      // 计算分类 Top 5 (排名前五项)
      const sortedCats = Object.values(catMap).sort((a, b) => b.amount - a.amount);
      const top5 = sortedCats.slice(0, 5).map((c) => {
        const meta = getCategoryMeta(c.icon || c.name);
        const percent = expSum > 0 ? ((c.amount / expSum) * 100).toFixed(1) : '0';
        return {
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
      const dailyAverage = expSum / daysCountInMonth;

      let largestExpenseData = null;
      if (maxExpenseRecord) {
        largestExpenseData = {
          ...maxExpenseRecord,
          amountFormatted: formatAmount(Number(maxExpenseRecord.amount), { showSymbol: false }),
        };
      }

      if (!isCurrent()) return;
      this._reportVersion = (this._reportVersion || 0) + 1;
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
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}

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
      hideAmount,
    } = this.data;

    let text = `【悦记 · ${displayYearMonth} 财务账单】\n`;
    text += `📒 账本：${ledgerName || '日常账本'}\n`;
    text += `💸 当月总支出：${hideAmount ? '****' : '¥' + monthExpenseFormatted}\n`;
    text += `💰 总收入：${hideAmount ? '****' : '¥' + monthIncomeFormatted}\n`;
    text += `🌟 月度结余：${hideAmount ? '****' : (balanceNum >= 0 ? '+' : '-') + '¥' + balanceFormatted + '（储蓄率 ' + savingsRate + '）'}\n`;
    text += `🗓️ 记账 ${activeDays} 天 · 累计 ${totalRecordsCount} 笔 · 日均支出 ${hideAmount ? '****' : '¥' + dailyAverageFormatted}\n`;

    if (topCategories.length > 0) {
      text += `\n🏆 支出分类排行 Top 5：\n`;
      topCategories.forEach((c, idx) => {
        text += `  ${idx + 1}. ${c.name}：${hideAmount ? '****' : '¥' + c.amountFormatted} (${c.percent}%)\n`;
      });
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
    const palette = appearance.getResolvedAppearance();
    const posterKey = `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}:${this.data.hideAmount}:${this.data.selectedMonth}:${this._reportVersion}`;
    const reportRequest = this._reportRequest;
    this.setData({ generatingPoster: true, posterPreviewUrl: '' });
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}

    wx.showLoading({ title: '正在生成海报...', mask: true });

    const query = wx.createSelectorQuery();
    query
      .select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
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
            wx.canvasToTempFilePath({
              canvas,
              x: 0,
              y: 0,
              width,
              height,
              destWidth: width * 2,
              destHeight: height * 2,
              success: (fileRes) => {
                wx.hideLoading();
                const current = appearance.getResolvedAppearance();
                const currentKey = `${current.primaryColor}:${current.incomeColor}:${current.expenseColor}:${this.data.hideAmount}:${this.data.selectedMonth}:${this._reportVersion}`;
                if (currentKey !== posterKey || reportRequest !== this._reportRequest || this.data.loading || this.data.reportError) {
                  this.setData({ generatingPoster: false, posterPreviewUrl: '' });
                  wx.showToast({ title: '设置已变化，请重新生成海报', icon: 'none' });
                  return;
                }
                this._posterKey = posterKey;
                this.setData({ generatingPoster: false, posterPreviewUrl: fileRes.tempFilePath, showPosterModal: true });
              },
              fail: (err) => {
                wx.hideLoading();
                console.error('canvasToTempFilePath fail:', err);
                this.setData({ generatingPoster: false });
                wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
              },
            });
          });
        } catch (e) {
          wx.hideLoading();
          console.error('drawPosterOnCanvas error:', e);
          this.setData({ generatingPoster: false });
          wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
        }
      });
  },

  closePosterModal() {
    this.setData({ showPosterModal: false });
  },

  preventDpt() {},

  savePosterImage() {
    if (!this.data.posterPreviewUrl || this.data.generatingPoster || this.data.loading || this.data.reportError) return;
    const current = appearance.getResolvedAppearance();
    const currentKey = `${current.primaryColor}:${current.incomeColor}:${current.expenseColor}:${this.data.hideAmount}:${this.data.selectedMonth}:${this._reportVersion}`;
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
  drawPosterOnCanvas(ctx, canvas, w, h, callback) {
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
      largestExpense,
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
      const incomeDisplay = hideAmount ? '****' : `¥ ${monthIncomeFormatted}`;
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
      const balanceDisplay = hideAmount ? '****' : `${balanceSign}¥ ${balanceFormatted}`;
      ctx.fillText(balanceDisplay, 405, 470);

      if (!hideAmount) {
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

      // 7. 分类排行 TOP 5 (精简克制条目)
      ctx.font = 'bold 26px -apple-system, sans-serif';
      ctx.fillStyle = '#292D31';
      ctx.fillText('支出分类排行 Top 5', 48, 630);

      ctx.textAlign = 'right';
      ctx.font = '18px -apple-system, sans-serif';
      ctx.fillStyle = '#8C8D88';
      ctx.fillText(`共 ${topCategories.length} 个分类`, 702, 630);
      ctx.textAlign = 'left';

      let currentY = 675;
      if (topCategories.length === 0) {
        ctx.font = '22px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText('当月暂无支出分类明细', 48, currentY);
        currentY += 40;
      } else {
        topCategories.slice(0, 5).forEach((c, idx) => {
          // 序号与名称
          ctx.font = 'bold 22px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(String(idx + 1), 48, currentY);

          ctx.fillStyle = '#292D31';
          ctx.fillText(c.name, 74, currentY);

          // 金额与占比
          ctx.textAlign = 'right';
          ctx.font = 'bold 22px -apple-system, sans-serif';
          ctx.fillStyle = '#292D31';
          ctx.fillText(hideAmount ? '****' : `¥${c.amountFormatted}`, 630, currentY);

          ctx.font = '18px -apple-system, sans-serif';
          ctx.fillStyle = '#8C8D88';
          ctx.fillText(`${c.percent}%`, 702, currentY);
          ctx.textAlign = 'left';

          // 统一进度条（品牌暖金点缀）
          const barY = currentY + 10;
          drawRoundRect(ctx, 48, barY, 654, 6, 3, '#E8E7DD', null);
          const fillW = Math.max(8, Math.min(654, (654 * c.percent) / 100));
          drawRoundRect(ctx, 48, barY, fillW, 6, 3, palette.primaryColor, null);

          currentY += 60;
        });
      }

      // 8. 单笔最大支出高光卡片 (若有)
      if (largestExpense && currentY <= 1040) {
        const maxBoxY = Math.max(currentY + 16, 1000);
        drawRoundRect(ctx, 48, maxBoxY, 654, 76, 14, '#F7F7F2', '#E8E7DD');

        ctx.font = '18px -apple-system, sans-serif';
        ctx.fillStyle = '#8C8D88';
        ctx.fillText('本月单笔最大支出', 68, maxBoxY + 30);

        ctx.textAlign = 'right';
        ctx.fillText(largestExpense.date || '', 682, maxBoxY + 30);
        ctx.textAlign = 'left';

        ctx.font = 'bold 22px -apple-system, sans-serif';
        ctx.fillStyle = '#292D31';
        const noteStr = largestExpense.note ? ` · ${largestExpense.note}` : '';
        ctx.fillText(`${largestExpense.categoryName}${noteStr}`, 68, maxBoxY + 58);

        ctx.textAlign = 'right';
        ctx.font = 'bold 24px -apple-system, sans-serif';
        ctx.fillStyle = palette.expenseColor;
        ctx.fillText(hideAmount ? '****' : `-¥${largestExpense.amountFormatted}`, 682, maxBoxY + 58);
        ctx.textAlign = 'left';
      }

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
