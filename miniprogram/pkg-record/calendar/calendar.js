// miniprogram/pkg-record/calendar/calendar.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { fetchAllRecords } = require('../../utils/record-pager');
const { formatAmount, formatDate, getDaysInMonth } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const { dataCache, getPeriodStaleTimeMs, createDeferredLoading } = require('../../utils/data-cache');
const { navigateToRecordDetail } = require('../../utils/record-detail-nav');
const {
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  runTabSwipeTransition,
  clearTabSwipeTimers,
} = require('../../utils/tab-swipe-helper');

function validMonth(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return day >= 1 && day <= getDaysInMonth(year, month);
}

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatCompactAmount(val) {
  const v = Number(val) || 0;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}w`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

function getOffsetMonthStr(monthStr, offset) {
  const [y, m] = String(monthStr || '').split('-').map(Number);
  if (!y || !m) return '';
  const d = new Date(y, m - 1 + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getPrevMonthStr(monthStr) {
  return getOffsetMonthStr(monthStr, -1);
}

function getNextMonthStr(monthStr) {
  return getOffsetMonthStr(monthStr, 1);
}

function formatCalendarRecords(rawList) {
  return (Array.isArray(rawList) ? rawList : []).map((item) => {
    const meta = getCategoryMeta(item.categoryIcon || item.categoryName);
    const num = Number(item.amount) || 0;
    const isTransfer = item.type === 'transfer';
    const isIncome = item.type === 'income';
    const isExpense = !isTransfer && !isIncome;
    const amountFormatted = formatAmount(num, { showSymbol: false });
    const displayTitle = isTransfer
      ? '转账'
      : (item.note ? item.note : (item.categoryName || '其他'));
    let displaySubtitle = '';
    if (isTransfer) {
      const fromName = item.account || '';
      const toName = item.toAccount || '';
      displaySubtitle = fromName && toName ? `${fromName} → ${toName}` : (fromName || toName || '账户划拨');
    } else {
      const parts = [];
      if (item.note && item.categoryName) parts.push(item.categoryName);
      if (item.account) parts.push(item.account);
      displaySubtitle = parts.join(' · ');
    }
    const displayAmount = isTransfer
      ? amountFormatted
      : `${isIncome ? '+' : '−'}${amountFormatted}`;

    return {
      ...item,
      id: item._id || item.id,
      isTransfer,
      isIncome,
      isExpense,
      iconPath: meta.iconPath || '/icons/category/category-other.svg',
      categoryEmoji: meta.emoji,
      categoryColor: meta.color,
      amountFormatted,
      displayTitle,
      displaySubtitle,
      displayAmount,
    };
  });
}

Page({
  data: {
    ledgerId: '',
    hideAmount: false,
    weekdays: WEEKDAYS,

    selectedMonth: '', // "YYYY-MM"
    displayYearMonth: '', // "2026年11月"
    selectedDate: '', // "YYYY-MM-DD"
    selectedDayTitle: '', // "11月16日"
    selectedDayWeekday: '', // "周一"

    calendarDays: [],
    isCurrentMonthAndToday: true,
    monthExpense: 0,
    monthIncome: 0,

    // 选中日期的明细
    selectedDayRecords: [],
    selectedDayExpense: 0,
    selectedDayIncome: 0,
    selectedDayExpenseFormatted: '0.00',
    selectedDayIncomeFormatted: '0.00',

    monthRecords: [],
    loading: false,
    monthLoading: false,
    tabSwipeThreshold: computeTabSwipeThreshold(),
    tabSwipeSignal: '',
  },

  onLoad(options = {}) {
    this._skipNextOnShow = true;
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const date = validDate(options.date) ? options.date : '';
    const initialMonth = validMonth(options.month) ? options.month : (date ? date.slice(0, 7) : todayStr.slice(0, 7));
    const initialDate = date && date.slice(0, 7) === initialMonth
      ? date : (todayStr.slice(0, 7) === initialMonth ? todayStr : `${initialMonth}-01`);
    const [initialYear, initialMonthNumber] = initialMonth.split('-');

    const globalHide = typeof app.getHideAmounts === 'function' ? app.getHideAmounts() : false;
    this.setData({
      selectedMonth: initialMonth,
      displayYearMonth: `${initialYear}年${Number(initialMonthNumber)}月`,
      selectedDate: initialDate,
      hideAmount: options.hideAmount !== undefined ? (options.hideAmount === 'true' || options.hideAmount === true) : globalHide,
    });
    // 日历日期网格纯前端可算，首帧即刻就位，不等待网络请求
    this.renderCalendarGrid(Number(initialYear), Number(initialMonthNumber), []);

    this._unsubLoginReady = app.whenLoginReady(() => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      this.setData({ ledgerId });
      this.loadMonthData();
    });
  },

  onShow() {
    this._hidden = false;
    if (typeof app.getHideAmounts === 'function') {
      const nextHide = app.getHideAmounts();
      if (nextHide !== this.data.hideAmount) {
        this.setData({ hideAmount: nextHide });
      }
    }
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (this.data.ledgerId) {
      const cached = this.getCachedMonthRecords(this.data.ledgerId, this.data.selectedMonth);
      if (cached.hit && cached.fresh) {
        return;
      }
      this.loadMonthData({ silent: true, force: true });
    }
  },

  onHide() {
    this._hidden = true;
    this.cancelAdjacentMonthPrefetch();
    this.cancelMonthSwipeTransition();
  },

  onUnload() {
    this._unloaded = true;
    this.cancelAdjacentMonthPrefetch();
    clearTabSwipeTimers(this);
    if (this._deferredLoading) {
      this._deferredLoading.cancel();
      this._deferredLoading = null;
    }
    if (typeof this._unsubLoginReady === 'function') {
      this._unsubLoginReady();
      this._unsubLoginReady = null;
    }
  },

  cancelAdjacentMonthPrefetch() {
    if (this._prefetchTimer) {
      clearTimeout(this._prefetchTimer);
      this._prefetchTimer = null;
    }
  },

  prefetchSingleMonth(ledgerId, targetMonth, domainRevision, openid) {
    if (!ledgerId || !targetMonth || this._unloaded || this._hidden) return;
    const recheck = this.getCachedMonthRecords(ledgerId, targetMonth);
    if (recheck.hit && recheck.fresh) return;

    const [yStr, mStr] = targetMonth.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

    dataCache.dedupe(`calendar:${openid}:${ledgerId}:${targetMonth}:${domainRevision}`, () =>
      fetchAllRecords(
        { ledgerId, start, end, pageSize: 50, metadataMode: 'none' },
        { showError: false, callCloud }
      )
    ).then((res) => {
      if (this._unloaded || this._hidden) return;
      const latestRev = typeof app.getDomainRevision === 'function'
        ? app.getDomainRevision('ledger', ledgerId)
        : (typeof app.getDashboardCacheRevision === 'function' ? app.getDashboardCacheRevision(ledgerId) : 0);
      if (latestRev !== domainRevision) return;
      const records = formatCalendarRecords((res && res.records) || []);
      this.setCachedMonthRecords(ledgerId, targetMonth, records, domainRevision);
    }).catch(() => {});
  },

  scheduleAdjacentMonthPrefetch(ledgerId, selectedMonth) {
    this.cancelAdjacentMonthPrefetch();
    if (!ledgerId || !selectedMonth || this._unloaded || this._hidden) return;

    const curMonthStr = formatDate(new Date(), 'YYYY-MM');
    const prevMonth = getPrevMonthStr(selectedMonth);
    const nextMonth = getNextMonthStr(selectedMonth);
    const candidates = [];
    if (prevMonth) candidates.push(prevMonth);
    if (nextMonth && nextMonth <= curMonthStr) candidates.push(nextMonth);

    const targets = candidates.filter((m) => {
      const existing = this.getCachedMonthRecords(ledgerId, m);
      return !(existing.hit && existing.fresh);
    });
    if (targets.length === 0) return;

    this._prefetchTimer = setTimeout(() => {
      this._prefetchTimer = null;
      if (this._unloaded || this._hidden || this.data.ledgerId !== ledgerId || this.data.selectedMonth !== selectedMonth) return;
      const openid = (app.globalData && app.globalData.openid) || '';
      const domainRevision = typeof app.getDomainRevision === 'function'
        ? app.getDomainRevision('ledger', ledgerId)
        : (typeof app.getDashboardCacheRevision === 'function' ? app.getDashboardCacheRevision(ledgerId) : 0);
      targets.forEach((targetMonth) => {
        this.prefetchSingleMonth(ledgerId, targetMonth, domainRevision, openid);
      });
    }, 400);
  },

  onPullDownRefresh() {
    this.loadMonthData({ silent: true, force: true }).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  getCachedMonthRecords(ledgerId, monthStr) {
    const openid = (app.globalData && app.globalData.openid) || '';
    const domainRevision = typeof app.getDomainRevision === 'function'
      ? app.getDomainRevision('ledger', ledgerId)
      : (typeof app.getDashboardCacheRevision === 'function' ? app.getDashboardCacheRevision(ledgerId) : 0);
    return dataCache.get('calendarMonth', `${ledgerId}:${monthStr}`, {
      openid,
      domainRevision,
      staleTimeMs: getPeriodStaleTimeMs({ mode: 'month', month: monthStr }),
    });
  },

  setCachedMonthRecords(ledgerId, monthStr, records, domainRevision) {
    const openid = (app.globalData && app.globalData.openid) || '';
    dataCache.set('calendarMonth', `${ledgerId}:${monthStr}`, records, {
      openid,
      ledgerId,
      domainRevision,
    });
  },

  cancelMonthDeferredLoading() {
    if (this._deferredLoading) {
      this._deferredLoading.cancel();
    }
  },

  /**
   * 加载所选月份数据（支持 LRU 缓存 + Fresh 零请求 + Stale 后台静默更新 + 150ms 防闪烁局部 loading）
   */
  async loadMonthData({ silent = false, force = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    const selectedMonth = this.data.selectedMonth;
    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const openid = (app.globalData && app.globalData.openid) || '';
    const domainRevision = typeof app.getDomainRevision === 'function'
      ? app.getDomainRevision('ledger', ledgerId)
      : (typeof app.getDashboardCacheRevision === 'function' ? app.getDashboardCacheRevision(ledgerId) : 0);

    const cached = force ? { hit: false, fresh: false, stale: false, data: null } : this.getCachedMonthRecords(ledgerId, selectedMonth);
    if (cached.hit) {
      this.cancelMonthDeferredLoading();
      this.setData({
        monthRecords: cached.data,
        loading: false,
        monthLoading: false,
      });
      this.renderCalendarGrid(year, month, cached.data);
      if (cached.fresh) {
        this.scheduleAdjacentMonthPrefetch(ledgerId, selectedMonth);
        return;
      }
      // Stale 命中：先渲染旧数据，后台静默 revalidate
      silent = true;
    } else if (!silent) {
      // 未命中缓存：先 0ms 渲染目标月日历格子，仅明细区延迟 150ms 显示轻量 loading
      this.renderCalendarGrid(year, month, []);
      this.setData({ monthRecords: [] });
      if (!this._deferredLoading) {
        this._deferredLoading = createDeferredLoading(() => {
          this.setData({ monthLoading: true });
        }, 150);
      }
      this._deferredLoading.start();
    }

    const requestId = this._monthRequest = (this._monthRequest || 0) + 1;
    const isCurrent = () => this._monthRequest === requestId && this.data.selectedMonth === selectedMonth && this.data.ledgerId === ledgerId;

    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const nextY = month === 12 ? year + 1 : year;
    const nextM = month === 12 ? 1 : month + 1;
    const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`;

    try {
      const res = await dataCache.dedupe(`calendar:${openid}:${ledgerId}:${selectedMonth}:${domainRevision}`, () =>
        fetchAllRecords(
          {
            ledgerId,
            start,
            end,
            pageSize: 50,
            metadataMode: 'none',
          },
          { showError: false, callCloud }
        )
      );

      if (!isCurrent()) return;
      this.cancelMonthDeferredLoading();
      const rawList = (res && res.records) || [];
      const records = formatCalendarRecords(rawList);

      this.setCachedMonthRecords(ledgerId, selectedMonth, records, domainRevision);

      this.setData({
        monthRecords: records,
        loading: false,
        monthLoading: false,
        loadError: false,
      });

      this.renderCalendarGrid(year, month, records);
      this.scheduleAdjacentMonthPrefetch(ledgerId, selectedMonth);
    } catch (err) {
      if (!isCurrent()) return;
      this.cancelMonthDeferredLoading();
      console.warn('[Calendar] loadMonthData failed:', err);
      this.setData({ loading: false, monthLoading: false, loadError: true });
    }
  },

  /**
   * 构造完整月历格子（含跨月灰格、同日双收支简标、排除转账）
   */
  renderCalendarGrid(year, month, records) {
    const totalDays = getDaysInMonth(year, month);
    const firstDayDate = new Date(year, month - 1, 1);
    const leadingCount = (firstDayDate.getDay() + 6) % 7; // 周一为第 0 列
    const todayStr = formatDate(new Date(), 'YYYY-MM-DD');

    // 按日期归集收支（严格排除转账）
    const dayMap = {};
    let monthExp = 0;
    let monthInc = 0;
    records.forEach((r) => {
      const d = r.date;
      if (!dayMap[d]) {
        dayMap[d] = { expense: 0, income: 0, records: [] };
      }
      const val = Number(r.amount) || 0;
      if (r.type === 'income') {
        dayMap[d].income += val;
        monthInc += val;
      } else if (r.type !== 'transfer') {
        dayMap[d].expense += val;
        monthExp += val;
      }
      dayMap[d].records.push(r);
    });

    const calendarDays = [];

    // 1. 上月补齐灰格
    const prevMonthDate = new Date(year, month - 2, 1);
    const prevY = prevMonthDate.getFullYear();
    const prevM = prevMonthDate.getMonth() + 1;
    const prevTotalDays = getDaysInMonth(prevY, prevM);
    for (let i = leadingCount - 1; i >= 0; i--) {
      const d = prevTotalDays - i;
      const dateStr = `${prevY}-${String(prevM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      calendarDays.push({
        dayNum: d,
        dateStr,
        isOutside: true,
        isToday: dateStr === todayStr,
        hasExpense: false,
        hasIncome: false,
        hasRecords: false,
        expenseShort: '',
        incomeShort: '',
      });
    }

    // 2. 本月有效日期格
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isToday = dateStr === todayStr;
      const dayData = dayMap[dateStr] || { expense: 0, income: 0, records: [] };
      const hasExpense = dayData.expense > 0;
      const hasIncome = dayData.income > 0;

      calendarDays.push({
        dayNum: day,
        dateStr,
        isOutside: false,
        isToday,
        hasExpense,
        hasIncome,
        hasRecords: dayData.records.length > 0,
        expenseTotal: dayData.expense,
        incomeTotal: dayData.income,
        expenseShort: hasExpense ? formatCompactAmount(dayData.expense) : '',
        incomeShort: hasIncome ? formatCompactAmount(dayData.income) : '',
      });
    }

    // 3. 下月补齐灰格（凑满整周，至少 6 行或 5 行完整周）
    const remainder = calendarDays.length % 7;
    const trailingCount = remainder === 0 ? 0 : 7 - remainder;
    const nextMonthDate = new Date(year, month, 1);
    const nextY = nextMonthDate.getFullYear();
    const nextM = nextMonthDate.getMonth() + 1;
    for (let d = 1; d <= trailingCount; d++) {
      const dateStr = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      calendarDays.push({
        dayNum: d,
        dateStr,
        isOutside: true,
        isToday: dateStr === todayStr,
        hasExpense: false,
        hasIncome: false,
        hasRecords: false,
        expenseShort: '',
        incomeShort: '',
      });
    }

    // 校验当前选中日是否仍在当月
    let selectedDate = this.data.selectedDate;
    const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
    if (!selectedDate || !selectedDate.startsWith(monthPrefix)) {
      selectedDate = calendarDays.find((d) => !d.isOutside && d.isToday)
        ? todayStr
        : `${monthPrefix}-01`;
    }

    const curMonthStr = formatDate(new Date(), 'YYYY-MM');
    const isCurrentMonthAndToday =
      this.data.selectedMonth === curMonthStr && selectedDate === todayStr;

    this.setData({
      calendarDays,
      selectedDate,
      monthExpense: monthExp,
      monthIncome: monthInc,
      isCurrentMonthAndToday,
    });

    this.updateSelectedDayRecords(selectedDate, records);
  },

  /**
   * 更新选中日的记录列表与统计
   */
  updateSelectedDayRecords(selectedDate, allRecords = this.data.monthRecords) {
    const list = allRecords.filter((r) => r.date === selectedDate);
    let dayExp = 0;
    let dayInc = 0;

    list.forEach((r) => {
      const val = Number(r.amount) || 0;
      if (r.type === 'income') {
        dayInc += val;
      } else if (r.type !== 'transfer') {
        dayExp += val;
      }
    });

    const [y, m, d] = selectedDate.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const weekdayName = WEEKDAY_NAMES[dateObj.getDay()] || '';
    const dayTitle = `${m}月${d}日`;

    this.setData({
      selectedDayRecords: list,
      selectedDayExpense: dayExp,
      selectedDayIncome: dayInc,
      selectedDayExpenseFormatted: formatAmount(dayExp, { showSymbol: false }),
      selectedDayIncomeFormatted: formatAmount(dayInc, { showSymbol: false }),
      selectedDayTitle: dayTitle,
      selectedDayWeekday: weekdayName,
    });
  },

  cancelMonthSwipeTransition() {
    const hadPending = Boolean(this._tabSwipeExitTimer || this._tabSwipeSettleTimer);
    clearTabSwipeTimers(this);
    if (hadPending && typeof this.setData === 'function') {
      this.setData({ tabSwipeSignal: `reset:${this._tabSwipeSeq || 0}` });
    }
  },

  onTabSwipeThresholdReach() {
    triggerTabSwipeThresholdHaptic();
  },

  onTabSwipeSwitch(payload = {}) {
    const direction = Number(payload.direction);
    if (!direction) return;
    const animated = Boolean(
      payload.animated && this.data.appearance && this.data.appearance.animationEnabled
    );
    runTabSwipeTransition(this, {
      direction,
      animated,
      applySwitch: () => {
        if (direction > 0) {
          this.nextMonth({ fromSwipe: true });
        } else {
          this.prevMonth({ fromSwipe: true });
        }
      },
    });
  },

  /**
   * 点击日历单元格选择某天（支持点击跨月灰格直接切换月份）
   */
  onSelectDay(e) {
    const date = e.currentTarget.dataset.date;
    const isOutside = e.currentTarget.dataset.outside;
    if (!date) return;

    if (isOutside) {
      this.cancelMonthSwipeTransition();
      const targetMonth = date.slice(0, 7);
      const [y, m] = targetMonth.split('-');
      this.setData({
        selectedMonth: targetMonth,
        displayYearMonth: `${y}年${Number(m)}月`,
        selectedDate: date,
      });
      this.loadMonthData();
      return;
    }

    if (date === this.data.selectedDate) return;

    const todayStr = formatDate(new Date(), 'YYYY-MM-DD');
    const curMonthStr = formatDate(new Date(), 'YYYY-MM');
    const isCurrentMonthAndToday =
      this.data.selectedMonth === curMonthStr && date === todayStr;

    this.setData({
      selectedDate: date,
      isCurrentMonthAndToday,
    });

    this.updateSelectedDayRecords(date);
  },

  /**
   * 上一月
   */
  prevMonth(options = {}) {
    if (!options || options.fromSwipe !== true) {
      this.cancelMonthSwipeTransition();
    }
    const [y, m] = this.data.selectedMonth.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const newY = prevDate.getFullYear();
    const newM = prevDate.getMonth() + 1;
    const newMonthStr = `${newY}-${String(newM).padStart(2, '0')}`;

    this.setData({
      selectedMonth: newMonthStr,
      displayYearMonth: `${newY}年${newM}月`,
    });

    this.loadMonthData();
  },

  /**
   * 下一月
   */
  nextMonth(options = {}) {
    if (!options || options.fromSwipe !== true) {
      this.cancelMonthSwipeTransition();
    }
    const [y, m] = this.data.selectedMonth.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    const newY = nextDate.getFullYear();
    const newM = nextDate.getMonth() + 1;
    const newMonthStr = `${newY}-${String(newM).padStart(2, '0')}`;

    this.setData({
      selectedMonth: newMonthStr,
      displayYearMonth: `${newY}年${newM}月`,
    });

    this.loadMonthData();
  },

  /**
   * 原生日期选择器切换月份（与首页保持一致）
   */
  onMonthChange(e) {
    const val = e && e.detail && e.detail.value;
    if (!validMonth(val) || val === this.data.selectedMonth) return;

    this.cancelMonthSwipeTransition();
    const [y, m] = val.split('-');
    this.setData({
      selectedMonth: val,
      displayYearMonth: `${y}年${Number(m)}月`,
    });

    this.loadMonthData();
  },

  /**
   * 回到今天
   */
  jumpToToday() {
    this.cancelMonthSwipeTransition();
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonthNum = now.getMonth() + 1;
    const curMonth = String(curMonthNum).padStart(2, '0');
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const monthStr = `${curYear}-${curMonth}`;

    const monthChanged = monthStr !== this.data.selectedMonth;

    this.setData({
      selectedMonth: monthStr,
      displayYearMonth: `${curYear}年${curMonthNum}月`,
      selectedDate: todayStr,
      isCurrentMonthAndToday: true,
    });

    if (monthChanged) {
      this.loadMonthData();
    } else {
      this.updateSelectedDayRecords(todayStr);
    }
  },

  /**
   * 点击单条流水跳转到详情页
   */
  onRecordTap(e) {
    const item = e.currentTarget.dataset.record;
    if (!item) return;
    navigateToRecordDetail({
      app,
      item,
      ledgerId: item.ledgerId || this.data.ledgerId,
    });
  },

  /**
   * 为选中日期直接新增一笔交易
   */
  addRecordForSelectedDate() {
    const date = this.data.selectedDate || formatDate(new Date(), 'YYYY-MM-DD');
    app.globalData.pendingRecordContext = {
      type: 'expense',
      date,
      ledgerId: this.data.ledgerId,
      returnUrl: `/pkg-record/calendar/calendar?ledgerId=${encodeURIComponent(this.data.ledgerId)}&date=${encodeURIComponent(date)}&hideAmount=${this.data.hideAmount}`,
    };

    wx.navigateTo({
      url: '/pkg-record/record/editor',
      fail: () => wx.switchTab({ url: '/pages/record/editor' }),
    });
  },
});
