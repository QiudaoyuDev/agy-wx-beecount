// miniprogram/pkg-record/calendar/calendar.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatDate, getDaysInMonth } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');

function validMonth(value) {
  return typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  return day >= 1 && day <= getDaysInMonth(year, month);
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

Page({
  data: {
    ledgerId: '',
    hideAmount: false,
    weekdays: WEEKDAYS,

    selectedMonth: '', // "YYYY-MM"
    displayYearMonth: '', // "2026年11月"
    selectedDate: '', // "YYYY-MM-DD"
    selectedDayTitle: '', // "11月16日"
    selectedDayWeekday: '', // "星期一"

    calendarDays: [],
    emptyLeadingDays: [],
    isCurrentMonthAndToday: true,

    // 月度统计
    monthExpense: 0,
    monthIncome: 0,
    monthExpenseFormatted: '¥0.00',
    monthIncomeFormatted: '¥0.00',
    activeDaysCount: 0,

    // 选中日期的明细
    selectedDayRecords: [],
    selectedDayExpense: 0,
    selectedDayIncome: 0,
    selectedDayExpenseFormatted: '0.00',
    selectedDayIncomeFormatted: '0.00',

    monthRecords: [],
    loading: true,
  },

  onLoad(options = {}) {
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const date = validDate(options.date) ? options.date : '';
    const initialMonth = validMonth(options.month) ? options.month : (date ? date.slice(0, 7) : todayStr.slice(0, 7));
    const initialDate = date && date.slice(0, 7) === initialMonth
      ? date : (todayStr.slice(0, 7) === initialMonth ? todayStr : `${initialMonth}-01`);
    const [initialYear, initialMonthNumber] = initialMonth.split('-');

    this.setData({
      selectedMonth: initialMonth,
      displayYearMonth: `${initialYear}年${Number(initialMonthNumber)}月`,
      selectedDate: initialDate,
      hideAmount: options.hideAmount === 'true' || options.hideAmount === true,
    });

    app.whenLoginReady((loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      this.setData({ ledgerId });
      this.loadMonthData();
    });
  },

  onShow() {
    if (this.data.ledgerId) {
      this.loadMonthData({ silent: true });
    }
  },

  onPullDownRefresh() {
    this.loadMonthData({ silent: true }).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  /**
   * 加载所选月份数据
   */
  async loadMonthData({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    if (!silent) {
      this.setData({ loading: true });
    }

    const selectedMonth = this.data.selectedMonth;
    const requestId = this._monthRequest = (this._monthRequest || 0) + 1;
    const isCurrent = () => this._monthRequest === requestId && this.data.selectedMonth === selectedMonth && this.data.ledgerId === ledgerId;
    const [yStr, mStr] = selectedMonth.split('-');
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
          pageSize: 200, // 月度记录最多 200 条，确保全月数据不被截断
        },
        { showError: false }
      );

      if (!isCurrent()) return;
      const rawList = res.records || [];
      const records = rawList.map((item) => {
        const meta = getCategoryMeta(item.categoryIcon || item.categoryName);
        const num = Number(item.amount) || 0;
        return {
          ...item,
          id: item._id || item.id,
          iconPath: meta.iconPath || '/icons/category/category-other.svg',
          categoryEmoji: meta.emoji,
          categoryColor: meta.color,
          amountFormatted: formatAmount(num, { showSymbol: false }),
        };
      });

      this.setData({
        monthRecords: records,
        loading: false,
      });

      // 渲染日历网格并更新选中日期的流水
      this.renderCalendarGrid(year, month, records);
    } catch (err) {
      if (!isCurrent()) return;
      console.warn('[Calendar] loadMonthData failed:', err);
      this.setData({ loading: false });
    }
  },

  /**
   * 构造日历月度格子数据
   */
  renderCalendarGrid(year, month, records) {
    const totalDays = getDaysInMonth(year, month);
    const firstDayDate = new Date(year, month - 1, 1);
    let firstDayWeek = firstDayDate.getDay(); // 0(周日)-6(周六)
    // 换算为周一为第0列: 周一=0, 周二=1, ..., 周日=6
    const leadingEmptyCount = (firstDayWeek + 6) % 7;
    const emptyLeadingDays = Array.from({ length: leadingEmptyCount }, (_, i) => i);

    const todayStr = formatDate(new Date(), 'YYYY-MM-DD');

    // 按日期归集流水
    const dayMap = {};
    let monthExp = 0;
    let monthInc = 0;

    records.forEach((r) => {
      const d = r.date;
      if (!dayMap[d]) {
        dayMap[d] = {
          expense: 0,
          income: 0,
          records: [],
        };
      }
      const val = Number(r.amount) || 0;
      if (r.type === 'income') {
        dayMap[d].income += val;
        monthInc += val;
      } else {
        dayMap[d].expense += val;
        monthExp += val;
      }
      dayMap[d].records.push(r);
    });

    const activeDaysCount = Object.keys(dayMap).length;

    const calendarDays = [];
    for (let day = 1; day <= totalDays; day++) {
      const dayPad = String(day).padStart(2, '0');
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${dayPad}`;
      const isToday = dateStr === todayStr;

      const dayData = dayMap[dateStr] || { expense: 0, income: 0, records: [] };
      const hasExpense = dayData.expense > 0;
      const hasIncome = dayData.income > 0;

      let expenseShort = '';
      if (hasExpense) {
        const v = dayData.expense;
        expenseShort = v >= 10000
          ? `${(v / 10000).toFixed(1)}w`
          : v >= 1000
            ? `${(v / 1000).toFixed(1)}k`
            : String(Math.round(v));
      }

      let incomeShort = '';
      if (hasIncome) {
        const v = dayData.income;
        incomeShort = v >= 10000
          ? `${(v / 10000).toFixed(1)}w`
          : v >= 1000
            ? `${(v / 1000).toFixed(1)}k`
            : String(Math.round(v));
      }

      // hasRecords: 有任意记录（用于控制空状态样式）
      const hasRecords = hasExpense || hasIncome;

      calendarDays.push({
        dayNum: day,
        dateStr,
        isToday,
        hasExpense,
        hasIncome,
        hasRecords,
        expenseTotal: dayData.expense,
        incomeTotal: dayData.income,
        expenseShort,
        incomeShort,
      });
    }

    // 判断所选日期是否在当前月份内，不在则默认指向月首日或今日
    let selectedDate = this.data.selectedDate;
    if (!selectedDate || !selectedDate.startsWith(`${year}-${String(month).padStart(2, '0')}`)) {
      selectedDate = calendarDays.find((d) => d.isToday)
        ? todayStr
        : `${year}-${String(month).padStart(2, '0')}-01`;
    }

    const curMonthStr = formatDate(new Date(), 'YYYY-MM');
    const isCurrentMonthAndToday =
      this.data.selectedMonth === curMonthStr && selectedDate === todayStr;

    this.setData({
      emptyLeadingDays,
      calendarDays,
      selectedDate,
      monthExpense: monthExp,
      monthIncome: monthInc,
      monthExpenseFormatted: formatAmount(monthExp),
      monthIncomeFormatted: formatAmount(monthInc),
      activeDaysCount,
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
      } else {
        dayExp += val;
      }
    });

    // 计算标题与星期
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

  /**
   * 点击日历单元格选择某天
   */
  onSelectDay(e) {
    const date = e.currentTarget.dataset.date;
    if (!date || date === this.data.selectedDate) return;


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
  prevMonth() {

    const [y, m] = this.data.selectedMonth.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const newY = prevDate.getFullYear();
    const newM = String(prevDate.getMonth() + 1).padStart(2, '0');
    const newMonthStr = `${newY}-${newM}`;

    this.setData({
      selectedMonth: newMonthStr,
      displayYearMonth: `${newY}年${newM}月`,
    });

    this.loadMonthData();
  },

  /**
   * 下一月
   */
  nextMonth() {

    const [y, m] = this.data.selectedMonth.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    const newY = nextDate.getFullYear();
    const newM = String(nextDate.getMonth() + 1).padStart(2, '0');
    const newMonthStr = `${newY}-${newM}`;

    this.setData({
      selectedMonth: newMonthStr,
      displayYearMonth: `${newY}年${newM}月`,
    });

    this.loadMonthData();
  },

  /**
   * Picker 月份切换
   */
  onMonthChange(e) {
    const val = e.detail.value; // "YYYY-MM"
    if (!validMonth(val) || val === this.data.selectedMonth) return;

    const [y, m] = val.split('-');
    this.setData({
      selectedMonth: val,
      displayYearMonth: `${y}年${m}月`,
    });

    this.loadMonthData();
  },

  /**
   * 回到今天
   */
  jumpToToday() {

    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const monthStr = `${curYear}-${curMonth}`;

    const monthChanged = monthStr !== this.data.selectedMonth;

    this.setData({
      selectedMonth: monthStr,
      displayYearMonth: `${curYear}年${curMonth}月`,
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
    wx.navigateTo({
      url: `/pkg-record/record/detail?id=${item.id}&ledgerId=${this.data.ledgerId}`,
    });
  },

  /**
   * 为选中日期直接新增一笔交易
   * editor 是 tabBar 页，不能用 navigateTo，改用 switchTab + 全局状态传参
   */
  addRecordForSelectedDate() {

    const date = this.data.selectedDate || formatDate(new Date(), 'YYYY-MM-DD');
    // 通过一次性上下文传递日期，并在记账完成后返回当前日期的日历视图
    app.globalData.pendingRecordContext = {
      type: 'expense', date, ledgerId: this.data.ledgerId,
      returnUrl: `/pkg-record/calendar/calendar?ledgerId=${encodeURIComponent(this.data.ledgerId)}&date=${encodeURIComponent(date)}&hideAmount=${this.data.hideAmount}`,
    };

    wx.switchTab({
      url: '/pages/record/editor',
    });
  },
});
