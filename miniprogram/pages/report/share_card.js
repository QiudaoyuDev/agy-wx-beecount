// miniprogram/pages/report/share_card.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatDate, getDaysInMonth } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');

Page({
  data: {
    ledgerId: '',
    ledgerName: '',
    userAvatar: '',
    userNickname: '',

    selectedMonth: '', // "YYYY-MM"
    displayYearMonth: '', // "2026年11月"
    cardStyle: 'gold', // 'gold' | 'clean'

    // 统计数据
    monthExpense: 0,
    monthIncome: 0,
    balanceNum: 0,
    monthExpenseFormatted: '0.00',
    monthIncomeFormatted: '0.00',
    balanceFormatted: '0.00',
    savingsRate: '0%',

    // 关键指标
    activeDays: 0,
    totalRecordsCount: 0,
    dailyAverageFormatted: '0.00',

    // 分类排行榜 Top 5
    topCategories: [],

    // 最大单笔支出
    largestExpense: null,

    loading: true,
  },

  onLoad(options) {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const defaultMonth = options.month || `${curYear}-${curMonth}`;

    const [y, m] = defaultMonth.split('-');
    this.setData({
      selectedMonth: defaultMonth,
      displayYearMonth: `${y}年${m}月`,
      cardStyle: options.style || 'gold',
    });

    app.whenLoginReady((loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const ledgerName = (current && current.name) || '日常账本';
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
   * 切换海报卡片风格
   */
  switchStyle(e) {
    const style = e.currentTarget.dataset.style;
    if (style === this.data.cardStyle) return;
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (_) {}
    this.setData({ cardStyle: style });
  },

  /**
   * 切换月份
   */
  onMonthChange(e) {
    const val = e.detail.value; // "YYYY-MM"
    if (!val || val === this.data.selectedMonth) return;
    const [y, m] = val.split('-');
    this.setData({
      selectedMonth: val,
      displayYearMonth: `${y}年${m}月`,
    });
    this.loadMonthReportData();
  },

  /**
   * 拉取月度报表数据
   */
  async loadMonthReportData({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    if (!silent) {
      this.setData({ loading: true });
    }

    const [yStr, mStr] = this.data.selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);

    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const nextY = month === 12 ? year + 1 : year;
    const nextM = month === 12 ? 1 : month + 1;
    const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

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

      let expSum = 0;
      let incSum = 0;
      const catMap = {};
      const daySet = new Set();
      let maxExpenseRecord = null;

      records.forEach((r) => {
        const amt = Number(r.amount) || 0;
        daySet.add(r.date);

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

      // 计算分类 Top 5
      const sortedCats = Object.values(catMap).sort((a, b) => b.amount - a.amount);
      const top5 = sortedCats.slice(0, 5).map((c) => {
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

      // 日均支出
      const daysCountInMonth = getDaysInMonth(year, month);
      const dailyAverage = expSum / daysCountInMonth;

      let largestExpenseData = null;
      if (maxExpenseRecord) {
        const meta = getCategoryMeta(maxExpenseRecord.categoryIcon || maxExpenseRecord.categoryName);
        largestExpenseData = {
          ...maxExpenseRecord,
          categoryEmoji: meta.emoji,
          amountFormatted: formatAmount(Number(maxExpenseRecord.amount), { showSymbol: false }),
        };
      }

      this.setData({
        loading: false,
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
      console.warn('[ShareCard] loadMonthReportData failed:', err);
      this.setData({ loading: false });
    }
  },

  /**
   * 复制格式化文本账单
   */
  copyTextSummary() {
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
    } = this.data;

    let text = `【悦记 · ${displayYearMonth} 财务账单】\n`;
    text += `📒 账本：${ledgerName}\n`;
    text += `💸 总支出：¥${monthExpenseFormatted}\n`;
    text += `💰 总收入：¥${monthIncomeFormatted}\n`;
    text += `🌟 本月结余：${balanceNum >= 0 ? '+' : '-'}¥${balanceFormatted}（储蓄率 ${savingsRate}）\n`;
    text += `🗓️ 记账 ${activeDays} 天，累计 ${totalRecordsCount} 笔，日均支出 ¥${dailyAverageFormatted}\n`;

    if (topCategories.length > 0) {
      text += `\n🏆 支出 Top 榜：\n`;
      topCategories.forEach((c, idx) => {
        text += `  ${idx + 1}. ${c.emoji} ${c.name}：¥${c.amountFormatted} (${c.percent}%)\n`;
      });
    }

    text += `\n— 悦记 · 每一笔都清晰 —`;

    wx.setClipboardData({
      data: text,
      success: () => {
        wx.showToast({
          title: '账单文本已复制！',
          icon: 'success',
        });
      },
    });
  },

  /**
   * 生成并保存海报图片到系统相册
   */
  generateAndSavePoster() {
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
          // 降级提示
          this.copyTextSummary();
          return;
        }

        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;

        const width = 750;
        const height = 1200;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.scale(dpr, dpr);

        try {
          this.drawPosterOnCanvas(ctx, width, height, () => {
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
                this.saveImageToAlbum(fileRes.tempFilePath);
              },
              fail: (err) => {
                wx.hideLoading();
                console.error('canvasToTempFilePath fail:', err);
                this.copyTextSummary();
              },
            });
          });
        } catch (e) {
          wx.hideLoading();
          console.error('drawPosterOnCanvas error:', e);
          this.copyTextSummary();
        }
      });
  },

  /**
   * 在 Canvas 上绘制精致的账单海报
   */
  drawPosterOnCanvas(ctx, w, h, callback) {
    const {
      displayYearMonth,
      userNickname,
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
      cardStyle,
    } = this.data;

    // 1. 背景绘制 (带圆角和暖色卡片底色)
    ctx.fillStyle = cardStyle === 'gold' ? '#FFFDF8' : '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // 顶部品牌条
    ctx.fillStyle = '#F8C91C';
    ctx.fillRect(0, 0, w, 24);

    // 2. 头部品牌徽标与月份
    ctx.font = 'bold 36px sans-serif';
    ctx.fillStyle = '#1F1F1F';
    ctx.fillText('🐝 悦记 · 财务月报', 50, 90);

    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = '#EF6C00';
    ctx.fillText(displayYearMonth, w - 210, 90);

    // 用户与账本名
    ctx.font = '28px sans-serif';
    ctx.fillStyle = '#595959';
    ctx.fillText(`${userNickname} · ${ledgerName}`, 50, 140);

    // 分隔虚线
    ctx.strokeStyle = '#E8E8E8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(50, 170);
    ctx.lineTo(w - 50, 170);
    ctx.stroke();

    // 3. 核心金额数字
    ctx.font = '26px sans-serif';
    ctx.fillStyle = '#8C8C8C';
    ctx.fillText('当月总支出', 50, 220);

    ctx.font = 'bold 64px sans-serif';
    ctx.fillStyle = '#F5222D';
    ctx.fillText(`-¥${monthExpenseFormatted}`, 50, 290);

    // 收入与结余并排盒子
    ctx.fillStyle = '#F7F8FA';
    ctx.fillRect(50, 320, w - 100, 100);

    ctx.font = '24px sans-serif';
    ctx.fillStyle = '#8C8C8C';
    ctx.fillText('总收入', 90, 360);
    ctx.fillText('本月结余', 310, 360);
    ctx.fillText('储蓄率', 530, 360);

    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#52C41A';
    ctx.fillText(`+¥${monthIncomeFormatted}`, 90, 400);

    ctx.fillStyle = balanceNum >= 0 ? '#1890FF' : '#F5222D';
    ctx.fillText(`${balanceNum >= 0 ? '+' : ''}¥${balanceFormatted}`, 310, 400);

    ctx.fillStyle = '#1F1F1F';
    ctx.fillText(savingsRate, 530, 400);

    // 4. 关键指标胶囊
    ctx.fillStyle = '#FFF8E1';
    ctx.fillRect(50, 450, 190, 80);
    ctx.fillRect(280, 450, 190, 80);
    ctx.fillRect(510, 450, 190, 80);

    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#1F1F1F';
    ctx.fillText(`${activeDays} 天`, 75, 495);
    ctx.fillText(`${totalRecordsCount} 笔`, 305, 495);
    ctx.fillText(`¥${dailyAverageFormatted}`, 525, 495);

    ctx.font = '18px sans-serif';
    ctx.fillStyle = '#8C8C8C';
    ctx.fillText('记账天数', 75, 520);
    ctx.fillText('累计笔数', 305, 520);
    ctx.fillText('日均消费', 525, 520);

    // 5. 分类排行榜
    ctx.font = 'bold 30px sans-serif';
    ctx.fillStyle = '#1F1F1F';
    ctx.fillText('支出分类排行 Top', 50, 580);

    let currentY = 630;
    topCategories.slice(0, 5).forEach((c, idx) => {
      ctx.font = 'bold 24px sans-serif';
      ctx.fillStyle = idx === 0 ? '#EF6C00' : '#595959';
      ctx.fillText(`${idx + 1}. ${c.emoji} ${c.name}`, 50, currentY);

      ctx.font = '24px sans-serif';
      ctx.fillStyle = '#1F1F1F';
      ctx.fillText(`¥${c.amountFormatted} (${c.percent}%)`, w - 240, currentY);

      // 进度条
      ctx.fillStyle = '#F0F2F5';
      ctx.fillRect(50, currentY + 12, w - 100, 10);
      ctx.fillStyle = c.color || '#F8C91C';
      ctx.fillRect(50, currentY + 12, Math.max(10, ((w - 100) * c.percent) / 100), 10);

      currentY += 70;
    });

    // 6. 底部 Slogan
    ctx.strokeStyle = '#EAEAEA';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(50, h - 140);
    ctx.lineTo(w - 50, h - 140);
    ctx.stroke();

    ctx.font = 'bold 28px sans-serif';
    ctx.fillStyle = '#1F1F1F';
    ctx.fillText('悦记 · 每一笔都清晰', 50, h - 90);

    ctx.font = '22px sans-serif';
    ctx.fillStyle = '#8C8C8C';
    ctx.fillText('简单温暖的个人与共享记账', 50, h - 55);

    if (callback) callback();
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
          content: '请开启相册权限以保存海报图片，或选择复制账单文本。',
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
      title: `我已生成 ${this.data.displayYearMonth} 财务账单，快来查看！`,
      path: `/pages/index/index`,
    };
  },
});
