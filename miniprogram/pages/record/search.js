// miniprogram/pages/record/search.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatDate } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');

const ACCOUNT_OPTIONS = ['全部账户'];
const DATE_RANGE_OPTIONS = ['全部时间', '今天', '本周', '本月', '上月', '今年'];

Page({
  data: {
    ledgerId: '',

    // 搜索与过滤
    keyword: '',
    selectedType: 'all', // 'all' | 'expense' | 'income'
    accountOptions: ACCOUNT_OPTIONS,
    accountIndex: 0,
    selectedAccount: '全部账户',
    dateRangeOptions: DATE_RANGE_OPTIONS,
    dateRangeIndex: 0,
    selectedDateRange: '全部时间',
    isFiltered: false,

    // 记录列表与统计
    records: [],
    rawRecords: [],
    totalExpense: 0,
    totalIncome: 0,
    totalExpenseFormatted: '¥0.00',
    totalIncomeFormatted: '¥0.00',

    // 交互状态
    isLoading: false,
    isRefreshing: false,
    hasSearched: false,

    // 选中的记录操作弹窗
    showActionSheet: false,
    activeRecord: {},
  },

  searchTimer: null,

  onLoad(options) {
    console.log('[Search] onLoad options:', options);
    app.whenLoginReady(async (loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const returnState = app.globalData.pendingRecordSearchState;
      app.globalData.pendingRecordSearchState = null;
      this.setData({ ledgerId, ...(returnState || {}) });
      await this.fetchAccountOptions(ledgerId);
      this.fetchRecords();
    });
  },

  async fetchAccountOptions(ledgerId) {
    if (!ledgerId) return;
    try {
      const result = await callCloud('asset/accounts/get', {
        ledgerId, scope: 'ledger', forTransactions: true,
      }, { showError: false });
      if (this.data.ledgerId !== ledgerId) return;
      const accountOptions = ['全部账户', ...(result.accounts || []).map((account) => account.name)];
      const selectedAccount = accountOptions.includes(this.data.selectedAccount)
        ? this.data.selectedAccount
        : '全部账户';
      this.setData({ accountOptions, selectedAccount, accountIndex: accountOptions.indexOf(selectedAccount) });
    } catch (error) {
      console.warn('[Search] asset accounts unavailable:', error);
      this.setData({ accountOptions: ['全部账户'], accountIndex: 0, selectedAccount: '全部账户' });
    }
  },

  onShow() {
    // 若从编辑页返回，重新刷新当前数据
    if (this.data.ledgerId && this.data.hasSearched) {
      this.fetchRecords({ silent: true });
    }
  },

  /**
   * 计算当前日期范围的 start 与 end 字符串 (YYYY-MM-DD)
   */
  getDateRangeBoundaries(rangeType) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();

    if (rangeType === '今天') {
      const todayStr = formatDate(now, 'YYYY-MM-DD');
      const tomorrow = new Date(now.getTime() + 86400000);
      return {
        start: todayStr,
        end: formatDate(tomorrow, 'YYYY-MM-DD'),
      };
    }

    if (rangeType === '本周') {
      const day = now.getDay() || 7; // 1 (Mon) - 7 (Sun)
      const monday = new Date(y, m, d - day + 1);
      const nextMonday = new Date(y, m, d - day + 8);
      return {
        start: formatDate(monday, 'YYYY-MM-DD'),
        end: formatDate(nextMonday, 'YYYY-MM-DD'),
      };
    }

    if (rangeType === '本月') {
      const firstDay = new Date(y, m, 1);
      const nextMonthFirst = new Date(y, m + 1, 1);
      return {
        start: formatDate(firstDay, 'YYYY-MM-DD'),
        end: formatDate(nextMonthFirst, 'YYYY-MM-DD'),
      };
    }

    if (rangeType === '上月') {
      const lastMonthFirst = new Date(y, m - 1, 1);
      const thisMonthFirst = new Date(y, m, 1);
      return {
        start: formatDate(lastMonthFirst, 'YYYY-MM-DD'),
        end: formatDate(thisMonthFirst, 'YYYY-MM-DD'),
      };
    }

    if (rangeType === '今年') {
      const yearFirst = new Date(y, 0, 1);
      const nextYearFirst = new Date(y + 1, 0, 1);
      return {
        start: formatDate(yearFirst, 'YYYY-MM-DD'),
        end: formatDate(nextYearFirst, 'YYYY-MM-DD'),
      };
    }

    return { start: '', end: '' };
  },

  /**
   * 从服务端拉取记录并根据筛选条件做过滤
   */
  async fetchRecords({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    if (!ledgerId) return;

    if (!silent) {
      this.setData({ isLoading: true });
    }

    try {
      const { start, end } = this.getDateRangeBoundaries(this.data.selectedDateRange);
      const queryPayload = {
        ledgerId,
        pageSize: 50,
      };

      if (this.data.selectedType !== 'all') {
        queryPayload.type = this.data.selectedType;
      }
      if (start && end) {
        queryPayload.start = start;
        queryPayload.end = end;
      }

      const res = await callCloud('record/list', queryPayload, { showError: false });
      const rawList = res.records || [];

      this.setData({
        rawRecords: rawList,
        hasSearched: true,
        isLoading: false,
        isRefreshing: false,
      });

      this.applyFilterAndSearch();
    } catch (err) {
      console.warn('[Search] fetchRecords failed:', err);
      this.setData({
        isLoading: false,
        isRefreshing: false,
      });
    }
  },

  /**
   * 客户端组合多条件过滤（关键词、类型、账户）
   */
  applyFilterAndSearch() {
    const { rawRecords, keyword, selectedType, selectedAccount } = this.data;
    const kw = keyword.trim().toLowerCase();

    let filtered = rawRecords.filter((item) => {
      // 1. 类型过滤
      if (selectedType !== 'all' && item.type !== selectedType) {
        return false;
      }

      // 2. 账户过滤
      if (selectedAccount !== '全部账户' && item.account !== selectedAccount && item.toAccount !== selectedAccount) {
        return false;
      }

      // 3. 关键词过滤 (匹配备注、分类名、金额)
      if (kw) {
        const noteMatch = (item.note || '').toLowerCase().includes(kw);
        const catMatch = (item.categoryName || '').toLowerCase().includes(kw);
        const amountMatch = String(item.amount || '').includes(kw);
        if (!noteMatch && !catMatch && !amountMatch) {
          return false;
        }
      }

      return true;
    });

    // 格式化并计算总支出与总收入
    let expenseSum = 0;
    let incomeSum = 0;

    const mappedRecords = filtered.map((item) => {
      const meta = getCategoryMeta(item.categoryIcon || item.categoryName);
      const num = Number(item.amount) || 0;

      if (item.type === 'income') {
        incomeSum += num;
      } else {
        expenseSum += num;
      }

      return {
        ...item,
        id: item._id || item.id,
        iconPath: meta.iconPath || '/icons/category/category-other.svg',
        categoryColor: meta.color || '#FACB16',
        amountFormatted: formatAmount(num, { showSymbol: false }),
      };
    });

    const isFiltered =
      kw.length > 0 ||
      selectedType !== 'all' ||
      selectedAccount !== '全部账户' ||
      this.data.selectedDateRange !== '全部时间';

    this.setData({
      records: mappedRecords,
      totalExpense: expenseSum,
      totalIncome: incomeSum,
      totalExpenseFormatted: formatAmount(expenseSum),
      totalIncomeFormatted: formatAmount(incomeSum),
      isFiltered,
    });
  },

  /**
   * 搜索框输入防抖
   */
  onKeywordInput(e) {
    const val = e.detail.value;
    this.setData({ keyword: val });

    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }

    this.searchTimer = setTimeout(() => {
      this.applyFilterAndSearch();
    }, 280);
  },

  onKeywordConfirm() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.applyFilterAndSearch();
  },

  clearKeyword() {
    this.setData({ keyword: '' });
    this.applyFilterAndSearch();
  },

  /**
   * 切换类型
   */
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.selectedType) return;
    this.setData({ selectedType: type });
    this.fetchRecords();
  },

  /**
   * 切换账户筛选
   */
  onAccountChange(e) {
    const idx = Number(e.detail.value);
    const chosen = this.data.accountOptions[idx];
    this.setData({
      accountIndex: idx,
      selectedAccount: chosen,
    });
    this.applyFilterAndSearch();
  },

  /**
   * 切换时间范围筛选
   */
  onDateRangeChange(e) {
    const idx = Number(e.detail.value);
    const chosen = this.data.dateRangeOptions[idx];
    this.setData({
      dateRangeIndex: idx,
      selectedDateRange: chosen,
    });
    this.fetchRecords();
  },

  /**
   * 重置全部筛选条件
   */
  resetFilters() {
    this.setData({
      keyword: '',
      selectedType: 'all',
      accountIndex: 0,
      selectedAccount: '全部账户',
      dateRangeIndex: 0,
      selectedDateRange: '全部时间',
      isFiltered: false,
    });
    this.fetchRecords();
  },

  /**
   * 下拉刷新
   */
  onRefresh() {
    this.setData({ isRefreshing: true });
    this.fetchRecords({ silent: true });
  },

  /**
   * 点击单条记录触发操作菜单
   */
  onRecordTap(e) {
    const record = e.currentTarget.dataset.record;
    this.setData({
      activeRecord: record,
      showActionSheet: true,
    });
  },

  onRecordLongPress(e) {
    this.onRecordTap(e);
  },

  closeActionSheet() {
    this.setData({ showActionSheet: false });
  },

  stopPropagation() {
    // 阻止点击穿透
  },

  /**
   * 查看账单详情
   */
  viewActiveDetail() {
    const record = this.data.activeRecord;
    this.closeActionSheet();
    wx.navigateTo({
      url: `/pages/record/detail?id=${record.id}&ledgerId=${this.data.ledgerId}`,
    });
  },

  /**
   * 前往编辑
   */
  editActiveRecord() {
    const record = this.data.activeRecord;
    this.closeActionSheet();
    app.globalData.pendingRecordContext = {
      id: record.id, ledgerId: this.data.ledgerId,
      returnUrl: `/pages/record/search?ledgerId=${encodeURIComponent(this.data.ledgerId)}`,
      returnState: {
        keyword: this.data.keyword,
        selectedType: this.data.selectedType,
        accountIndex: this.data.accountIndex,
        selectedAccount: this.data.selectedAccount,
        dateRangeIndex: this.data.dateRangeIndex,
        selectedDateRange: this.data.selectedDateRange,
        isFiltered: this.data.isFiltered,
        hasSearched: this.data.hasSearched,
      },
    };
    wx.switchTab({ url: '/pages/record/editor' });
  },

  /**
   * 查看凭证原图
   */
  viewActiveReceipt() {
    const record = this.data.activeRecord;
    if (!record.attachmentUrl) return;
    this.closeActionSheet();
    wx.previewImage({
      current: record.attachmentUrl,
      urls: [record.attachmentUrl],
    });
  },

  /**
   * 删除账单
   */
  deleteActiveRecord() {
    const record = this.data.activeRecord;
    this.closeActionSheet();

    wx.showModal({
      title: '删除确认',
      content: `确定要删除这笔 ¥${record.amountFormatted} 的记录吗？删除后不可恢复。`,
      confirmText: '删除',
      confirmColor: '#F5222D',
      success: async (res) => {
        if (!res.confirm) return;

        wx.showLoading({ title: '正在删除...', mask: true });
        try {
          await callCloud('record/delete', {
            recordId: record.id,
            syncVersion: record.syncVersion,
          });

          wx.hideLoading();
          wx.showToast({ title: '已删除', icon: 'success' });

          // 从本地列表中移除
          const updatedRaw = this.data.rawRecords.filter((r) => (r._id || r.id) !== record.id);
          this.setData({ rawRecords: updatedRaw });
          this.applyFilterAndSearch();
        } catch (err) {
          wx.hideLoading();
          console.error('[Search] delete record error:', err);
          wx.showToast({
            title: err.message || '删除失败，请重试',
            icon: 'none',
          });
        }
      },
    });
  },
});
