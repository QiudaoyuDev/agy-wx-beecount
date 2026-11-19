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

    // 自定义删除确认弹窗
    showDeleteConfirm: false,
    pendingDeleteRecord: null,
    deleteBusy: false,

    // 自定义账户和时间范围筛选弹层
    showAccountSheet: false,
    accountSheetItems: ACCOUNT_OPTIONS.map((name) => ({ id: name, label: name })),
    showDateRangeSheet: false,
    dateRangeSheetItems: DATE_RANGE_OPTIONS.map((item) => ({ id: item, label: item })),
    categoryName: '',
    customStart: '',
    customEnd: '',
    inputFocus: false,
  },

  searchTimer: null,

  onLoad(options = {}) {
    console.log('[Search] onLoad options:', options);
    app.whenLoginReady(async (loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const returnState = app.globalData.pendingRecordSearchState;
      app.globalData.pendingRecordSearchState = null;

      const hasPrefill = Boolean(options.categoryName || options.keyword || options.start || options.end);
      const shouldFocus = options.autoFocus !== undefined
        ? (options.autoFocus === 'true' || options.autoFocus === '1' || options.autoFocus === true)
        : !hasPrefill;

      const initialData = { ledgerId, inputFocus: shouldFocus, ...(returnState || {}) };

      if (options.categoryName) {
        const cat = decodeURIComponent(options.categoryName);
        initialData.categoryName = cat;
        initialData.keyword = cat;
      }
      if (options.type && ['all', 'expense', 'income'].includes(options.type)) {
        initialData.selectedType = options.type;
      }
      if (options.start && options.end) {
        const start = decodeURIComponent(options.start);
        const end = decodeURIComponent(options.end);
        initialData.customStart = start;
        initialData.customEnd = end;
        if (start.slice(0, 4) === end.slice(0, 4) && start.slice(5) === '01-01' && end.slice(5) === '01-01') {
          initialData.selectedDateRange = `${start.slice(0, 4)}年`;
        } else if (start.slice(0, 7) === end.slice(0, 7) || (end.slice(8, 10) === '01')) {
          initialData.selectedDateRange = start.slice(0, 7);
        } else {
          initialData.selectedDateRange = `${start} 至 ${end}`;
        }
      }

      this.setData(initialData);
      await this.fetchAccountOptions(ledgerId);
      await this.fetchRecords();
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
      const accountSheetItems = accountOptions.map((name) => ({ id: name, label: name }));
      this.setData({
        accountOptions,
        accountSheetItems,
        selectedAccount,
        accountIndex: accountOptions.indexOf(selectedAccount),
      });
    } catch (error) {
      console.warn('[Search] asset accounts unavailable:', error);
      this.setData({
        accountOptions: ['全部账户'],
        accountSheetItems: [{ id: '全部账户', label: '全部账户' }],
        accountIndex: 0,
        selectedAccount: '全部账户',
      });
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
      let { start, end } = this.getDateRangeBoundaries(this.data.selectedDateRange);
      if (this.data.customStart && this.data.customEnd) {
        start = this.data.customStart;
        end = this.data.customEnd;
      }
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
    const { rawRecords, keyword, categoryName, selectedType, selectedAccount, customStart, customEnd } = this.data;
    const kw = (keyword || '').trim().toLowerCase();

    let filtered = rawRecords.filter((item) => {
      // 1. 类型过滤
      if (selectedType !== 'all' && item.type !== selectedType) {
        return false;
      }

      // 2. 账户过滤
      if (selectedAccount !== '全部账户' && item.account !== selectedAccount && item.toAccount !== selectedAccount) {
        return false;
      }

      // 3. 分类过滤
      if (categoryName) {
        const itemCat = String(item.categoryName || item.parentCategory || '');
        if (itemCat !== categoryName) {
          return false;
        }
      }

      // 4. 关键词过滤 (匹配备注、分类名、金额)
      if (kw && !categoryName) {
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
      Boolean(categoryName) ||
      Boolean(customStart && customEnd) ||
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
    this.setData({ keyword: val, categoryName: '' });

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
    this.setData({ keyword: '', categoryName: '' });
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
  openAccountSheet() {
    const items = (this.data.accountOptions || []).map((name) => ({ id: name, label: name }));
    this.setData({
      showAccountSheet: true,
      accountSheetItems: items,
    });
  },

  onCloseAccountSheet() {
    this.setData({ showAccountSheet: false });
  },

  onAccountSheetSelect(e) {
    const chosen = e.detail.id;
    const idx = this.data.accountOptions.indexOf(chosen);
    this.setData({
      showAccountSheet: false,
      accountIndex: idx >= 0 ? idx : 0,
      selectedAccount: chosen,
    });
    this.applyFilterAndSearch();
  },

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
  openDateRangeSheet() {
    const items = (this.data.dateRangeOptions || []).map((item) => ({ id: item, label: item }));
    this.setData({
      showDateRangeSheet: true,
      dateRangeSheetItems: items,
    });
  },

  onCloseDateRangeSheet() {
    this.setData({ showDateRangeSheet: false });
  },

  onDateRangeSheetSelect(e) {
    const chosen = e.detail.id;
    const idx = this.data.dateRangeOptions.indexOf(chosen);
    this.setData({
      showDateRangeSheet: false,
      dateRangeIndex: idx >= 0 ? idx : 0,
      selectedDateRange: chosen,
      customStart: '',
      customEnd: '',
    });
    this.fetchRecords();
  },

  onDateRangeChange(e) {
    const idx = Number(e.detail.value);
    const chosen = this.data.dateRangeOptions[idx];
    this.setData({
      dateRangeIndex: idx,
      selectedDateRange: chosen,
      customStart: '',
      customEnd: '',
    });
    this.fetchRecords();
  },

  /**
   * 重置全部筛选条件
   */
  resetFilters() {
    this.setData({
      keyword: '',
      categoryName: '',
      customStart: '',
      customEnd: '',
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
    if (!record) return;
    this.closeActionSheet();

    this.setData({
      showDeleteConfirm: true,
      pendingDeleteRecord: record,
    });
  },

  cancelDeleteRecord() {
    if (this.data.deleteBusy) return;
    this.setData({
      showDeleteConfirm: false,
      pendingDeleteRecord: null,
    });
  },

  async confirmDeleteRecord() {
    const record = this.data.pendingDeleteRecord;
    if (!record || this.data.deleteBusy) return;

    this.setData({ deleteBusy: true });
    try {
      await callCloud('record/delete', {
        recordId: record.id,
        syncVersion: record.syncVersion,
      });

      wx.showToast({ title: '已删除', icon: 'success' });

      // 从本地列表中移除
      const updatedRaw = this.data.rawRecords.filter((r) => (r._id || r.id) !== record.id);
      this.setData({
        rawRecords: updatedRaw,
        showDeleteConfirm: false,
        pendingDeleteRecord: null,
        deleteBusy: false,
      });
      this.applyFilterAndSearch();
    } catch (err) {
      console.error('[Search] delete record error:', err);
      wx.showToast({
        title: err.message || '删除失败，请重试',
        icon: 'none',
      });
      this.setData({ deleteBusy: false });
    }
  },
});
