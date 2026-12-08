// miniprogram/pkg-record/record/search.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { addOneDayYMD } = require('../../utils/record-pager');
const { formatAmount, formatDate } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const { navigateToRecordDetail } = require('../../utils/record-detail-nav');
const { computeSwipeMetrics } = require('../../utils/swipe-delete-helper');

const ACCOUNT_OPTIONS = ['全部账户'];
const DATE_RANGE_OPTIONS = ['全部时间', '今天', '本周', '本月', '上月', '今年'];

function getAccountIcon(name = '') {
  if (name === '全部账户') return '/icons/account/other_account.svg';
  if (name.includes('微信')) return '/icons/account/wechat.svg';
  if (name.includes('支付宝')) return '/icons/account/alipay.svg';
  if (name.includes('信用卡') || name.includes('花呗')) return '/icons/account/credit_card.svg';
  if (name.includes('现金') || name.includes('钱包')) return '/icons/account/cash.svg';
  if (name.includes('投资') || name.includes('理财') || name.includes('证券')) return '/icons/account/investment.svg';
  if (name.includes('银行') || name.includes('卡')) return '/icons/account/bank_card.svg';
  return '/icons/account/other_account.svg';
}

function getAccountTag(name = '') {
  if (name === '全部账户') return '查看全部';
  if (name.includes('微信') || name.includes('支付宝')) return '电子钱包';
  if (name.includes('信用卡') || name.includes('花呗')) return '信用账户';
  if (name.includes('现金') || name.includes('钱包')) return '日常现金';
  if (name.includes('银行') || name.includes('卡')) return '储蓄/借记卡';
  if (name.includes('投资') || name.includes('证券')) return '投资账户';
  return '资金账户';
}

function getTodayString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function checkResetBtnVisible(type, account, dateRange) {
  const typeChanged = type !== 'all';
  const accountChanged = account !== '全部账户';
  const timeChanged = dateRange !== '全部时间';
  return Boolean(typeChanged || accountChanged || timeChanged);
}

function validateSearchPage(res, previous) {
  if (!res || !Array.isArray(res.records) || typeof res.hasMore !== 'boolean' ||
      !Number.isInteger(res.snapshotRevision) || res.records.length > 50) {
    throw new Error('INVALID_SEARCH_RESPONSE');
  }
  if (previous && res.snapshotRevision !== previous.revision) {
    const error = new Error('RECORD_SNAPSHOT_CHANGED');
    error.code = 'RECORD_SNAPSHOT_CHANGED';
    throw error;
  }
  if (!previous && (!Number.isInteger(res.totalCount) || res.totalCount < 0 || !res.summary ||
      !Number.isFinite(res.summary.income) || !Number.isFinite(res.summary.expense))) {
    throw new Error('INVALID_SEARCH_RESPONSE');
  }
  const oldRecords = previous ? previous.records : [];
  const ids = oldRecords.concat(res.records).map(item => item && (item._id || item.id));
  const totalCount = previous ? previous.totalCount : res.totalCount;
  if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length ||
      ids.length > totalCount || (!res.hasMore && ids.length !== totalCount)) {
    throw new Error('INVALID_SEARCH_RESPONSE');
  }
  if (res.hasMore && (!res.records.length || !res.nextCursor ||
      typeof res.nextCursor.id !== 'string' || !res.nextCursor.id ||
      typeof res.nextCursor.date !== 'string' || !res.nextCursor.date ||
      (previous && res.nextCursor.id === previous.cursor.id && res.nextCursor.date === previous.cursor.date))) {
    throw new Error('INVALID_SEARCH_RESPONSE');
  }
}

Page({
  data: {
    ledgerId: '',

    // 搜索与过滤
    keyword: '',
    appliedKeyword: '',
    isSearchFocused: false,
    selectedType: 'all', // 'all' | 'expense' | 'income'
    accountOptions: ACCOUNT_OPTIONS,
    accountIndex: 0,
    selectedAccount: '全部账户',
    dateRangeOptions: DATE_RANGE_OPTIONS,
    dateRangeIndex: 0,
    selectedDateRange: '全部时间',
    isFiltered: false,
    showResetBtn: false,
    todayDate: getTodayString(),

    // 记录列表与统计
    records: [],
    rawRecords: [],
    totalCount: 0,
    hasMore: false,
    isLoadingMore: false,
    loadMoreError: false,
    searchError: false,
    totalExpense: 0,
    totalIncome: 0,
    totalExpenseFormatted: '¥0.00',
    totalIncomeFormatted: '¥0.00',
    hideAmounts: false,

    // 交互状态（进入搜索页首帧直接展示 loading，避免先闪现空态文案）
    isLoading: true,
    isRefreshing: false,
    hasSearched: false,
    openedRecordId: '',
    swipeActionWidth: 80,
    swipeRowWidth: 351,
    swipeCloseSeq: 0,
    removingRecordId: '',
    removingPhase: '',
    removingRecordHeight: 0,

    // 兼容历史字段
    showActionSheet: false,
    activeRecord: {},

    // 自定义删除确认弹窗
    showDeleteConfirm: false,
    pendingDeleteRecord: null,
    deleteBusy: false,

    // 自定义账户和时间范围筛选弹层 (方向 A)
    showAccountSheet: false,
    accountSheetAnim: false,
    accountSheetItems: ACCOUNT_OPTIONS.map((name) => ({ id: name, label: name })),
    accountSheetCards: [{ name: '全部账户', iconPath: getAccountIcon('全部账户'), tag: '查看全部' }],
    showDateRangeSheet: false,
    dateRangeSheetAnim: false,
    dateRangeSheetItems: DATE_RANGE_OPTIONS.map((item) => ({ id: item, label: item })),
    categoryName: '',
    categoryId: '',
    accountIdentity: null,
    customStart: '',
    customEnd: '',
    customEndInclusive: false,
    inputFocus: false,
  },

  _blurTimer: null,

  onLoad(options = {}) {
    this.initSwipeMetrics();
    const initialHide = typeof app.getHideAmounts === 'function' ? app.getHideAmounts() : false;
    this.setData({ hideAmounts: initialHide });
    app.whenLoginReady(async (loginData) => {
      const current = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (current ? current._id : '');
      const returnState = app.globalData.pendingRecordSearchState;
      app.globalData.pendingRecordSearchState = null;

      const shouldFocus = options.autoFocus === 'true' || options.autoFocus === '1' || options.autoFocus === true;

      const initialData = {
        ledgerId,
        inputFocus: shouldFocus,
        isSearchFocused: shouldFocus,
        ...(returnState || {}),
      };
      if (returnState && returnState.appliedKeyword === undefined && returnState.keyword) {
        initialData.appliedKeyword = returnState.keyword;
      }

      if (options.categoryName) {
        const cat = decodeURIComponent(options.categoryName);
        initialData.categoryName = cat;
        initialData.keyword = cat;
        initialData.appliedKeyword = cat;
      }
      if (options.categoryId) initialData.categoryId = decodeURIComponent(options.categoryId);
      if (options.accountId && options.accountScope) {
        initialData.accountIdentity = { id: decodeURIComponent(options.accountId), scope: options.accountScope, ownerOpenid: decodeURIComponent(options.accountOwnerOpenid || '') };
      }
      if (options.accountName) {
        const accountName = decodeURIComponent(options.accountName);
        if (accountName && accountName !== '全部账户') {
          initialData.selectedAccount = accountName;
          initialData.isFiltered = true;
          initialData.showResetBtn = true;
        }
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

      this.setData({ ...initialData, isLoading: true });
      await this.fetchAccountOptions(ledgerId);
      if (!this._pageUnloaded && this.data.ledgerId === ledgerId) this.fetchRecords();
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
      if (
        this.data.selectedAccount &&
        this.data.selectedAccount !== '全部账户' &&
        !accountOptions.includes(this.data.selectedAccount)
      ) {
        accountOptions.push(this.data.selectedAccount);
      }
      const selectedAccount = accountOptions.includes(this.data.selectedAccount)
        ? this.data.selectedAccount
        : '全部账户';
      const accountSheetItems = accountOptions.map((name) => ({ id: name, label: name }));
      const accountSheetCards = accountOptions.map((name) => ({
        name,
        iconPath: getAccountIcon(name),
        tag: getAccountTag(name),
      }));
      this.setData({
        accountOptions,
        accountSheetItems,
        accountSheetCards,
        selectedAccount,
        accountIndex: accountOptions.indexOf(selectedAccount),
      });
    } catch (error) {
      console.warn('[Search] asset accounts unavailable:', error);
      this.setData({
        accountOptions: ['全部账户'],
        accountSheetItems: [{ id: '全部账户', label: '全部账户' }],
        accountSheetCards: [{ name: '全部账户', iconPath: getAccountIcon('全部账户'), tag: '查看全部' }],
        accountIndex: 0,
        selectedAccount: this.data.accountIdentity ? this.data.selectedAccount : '全部账户',
      });
    }
  },

  onShow() {
    if (typeof app.getHideAmounts === 'function') {
      const nextHide = app.getHideAmounts();
      if (nextHide !== this.data.hideAmounts) {
        this.setData({ hideAmounts: nextHide });
      }
    }
    // 若从编辑页返回且缓存修订号已变化，静默刷新当前数据；未变更则避免盲刷网络
    if (this.data.ledgerId && this.data.hasSearched) {
      const currentRev = typeof app.getDashboardCacheRevision === 'function'
        ? app.getDashboardCacheRevision(this.data.ledgerId)
        : 0;
      if (currentRev !== this._loadedDashboardRevision) {
        this.fetchRecords({ silent: true });
      }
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
   * 搜索条件与后端分页快照保持一致
   */
  buildSearchPayload() {
    let { start, end } = this.getDateRangeBoundaries(this.data.selectedDateRange);
    if (this.data.customStart && this.data.customEnd) {
      start = this.data.customStart;
      end = this.data.customEndInclusive
        ? (addOneDayYMD(this.data.customEnd) || this.data.customEnd)
        : this.data.customEnd;
    }
    const payload = { ledgerId: this.data.ledgerId, pageSize: 50 };
    if (this.data.selectedType !== 'all') payload.type = this.data.selectedType;
    if (start && end) { payload.start = start; payload.end = end; }
    if (this.data.categoryId) payload.categoryId = this.data.categoryId;
    if (this.data.accountIdentity) payload.accountIdentity = this.data.accountIdentity;
    if (this.data.categoryName) payload.categoryName = this.data.categoryName;
    else if (this.data.appliedKeyword.trim()) payload.keyword = this.data.appliedKeyword.trim();
    if (this.data.selectedAccount !== '全部账户') payload.accountName = this.data.selectedAccount;
    return payload;
  },

  async fetchRecords({ silent = false } = {}) {
    const ledgerId = this.data.ledgerId;
    const seq = this._fetchSeq = (this._fetchSeq || 0) + 1;
    this._searchPayload = null;
    this._searchCursor = null;
    this._searchRevision = null;
    this.setData({ isLoading: !silent, isLoadingMore: false, loadMoreError: false,
      searchError: false, hasMore: false, ...(silent ? {} : { hasSearched: false }), openedRecordId: '',
      removingRecordId: '', removingPhase: '', removingRecordHeight: 0 });
    if (!ledgerId) {
      this.setData({ isLoading: false, isRefreshing: false, searchError: true });
      return;
    }
    const payload = this.buildSearchPayload();
    const localRevision = typeof app.getDashboardCacheRevision === 'function'
      ? app.getDashboardCacheRevision(ledgerId) : 0;
    try {
      const res = await callCloud('record/search', payload, { showError: false, timeoutMs: 10000 });
      if (seq !== this._fetchSeq || this._pageUnloaded || ledgerId !== this.data.ledgerId) return;
      if (typeof app.getDashboardCacheRevision === 'function' && app.getDashboardCacheRevision(ledgerId) !== localRevision) {
        return this.fetchRecords({ silent });
      }
      validateSearchPage(res, null);
      this._searchPayload = payload;
      this._searchCursor = res.nextCursor || null;
      this._searchRevision = res.snapshotRevision;
      this._loadedDashboardRevision = localRevision;
      this.renderSearchRecords(res.records, {
        totalCount: res.totalCount,
        totalExpense: res.summary.expense,
        totalIncome: res.summary.income,
        totalExpenseFormatted: formatAmount(res.summary.expense),
        totalIncomeFormatted: formatAmount(res.summary.income),
        hasMore: res.hasMore, hasSearched: true, isLoading: false, isRefreshing: false,
      });
    } catch (err) {
      console.warn('[Search] search failed:', err);
      if (seq !== this._fetchSeq || this._pageUnloaded) return;
      this.setData({ isLoading: false, isRefreshing: false, hasSearched: false, searchError: true, hasMore: false });
    }
  },

  async loadMoreRecords() {
    if (this.data.isLoading || this.data.isLoadingMore || this.data.loadMoreError ||
        !this.data.hasMore || !this._searchCursor || !this._searchPayload) return;
    const seq = this._fetchSeq;
    const cursor = this._searchCursor;
    const payload = { ...this._searchPayload, cursor, expectedRevision: this._searchRevision };
    this.setData({ isLoadingMore: true, loadMoreError: false });
    try {
      const res = await callCloud('record/search', payload, { showError: false, timeoutMs: 10000 });
      if (seq !== this._fetchSeq || this._pageUnloaded) return;
      if (typeof app.getDashboardCacheRevision === 'function' &&
          app.getDashboardCacheRevision(payload.ledgerId) !== this._loadedDashboardRevision) {
        return this.fetchRecords();
      }
      validateSearchPage(res, { revision: this._searchRevision, cursor, records: this.data.rawRecords, totalCount: this.data.totalCount });
      this._searchCursor = res.nextCursor || null;
      this.renderSearchRecords(this.data.rawRecords.concat(res.records), {
        hasMore: res.hasMore, isLoadingMore: false, loadMoreError: false,
      });
    } catch (err) {
      console.warn('[Search] load more failed:', err);
      if (seq !== this._fetchSeq || this._pageUnloaded) return;
      if (err && err.code === 'RECORD_SNAPSHOT_CHANGED') return this.fetchRecords();
      this.setData({ isLoadingMore: false, loadMoreError: true });
    }
  },

  retrySearch() { return this.fetchRecords(); },

  retryLoadMore() {
    if (this.data.isLoadingMore) return;
    this.setData({ loadMoreError: false });
    return this.loadMoreRecords();
  },

  renderSearchRecords(rawRecords, extraPatch = {}) {
    const { appliedKeyword, categoryName, selectedType, selectedAccount, customStart, customEnd } = this.data;
    const records = rawRecords.map((item) => {
      const meta = getCategoryMeta(item.categoryIcon || item.categoryName);
      return { ...item, id: item._id || item.id,
        iconPath: meta.iconPath || '/icons/category/category-other.svg',
        categoryColor: meta.color || '#FACB16',
        amountFormatted: formatAmount(Number(item.amount) || 0, { showSymbol: false }) };
    });
    const isFiltered = Boolean((appliedKeyword || '').trim() || categoryName ||
      (customStart && customEnd) || selectedType !== 'all' ||
      selectedAccount !== '全部账户' || this.data.selectedDateRange !== '全部时间');
    this.setData({ ...extraPatch, rawRecords, records, isFiltered,
      showResetBtn: checkResetBtnVisible(selectedType, selectedAccount, this.data.selectedDateRange) });
  },

  /**
   * 搜索框输入（仅更新草稿，不触发实时搜索，需用户确认后执行）
   */
  onKeywordInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  onKeywordFocus() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    if (!this.data.isSearchFocused) {
      this.setData({ isSearchFocused: true });
    }
  },

  onKeywordBlur() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
    }
    this._blurTimer = setTimeout(() => {
      this._blurTimer = null;
      if (!this._pageUnloaded && (this.data.isSearchFocused || this.data.inputFocus)) {
        this.setData({ isSearchFocused: false, inputFocus: false });
      }
    }, 120);
  },

  onResultsScroll() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    if (this.data.isSearchFocused || this.data.inputFocus) {
      this.setData({ isSearchFocused: false, inputFocus: false });
    }
  },

  onKeywordConfirm() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    const nextKw = (this.data.keyword || '').trim();
    const nextCategory = (this.data.categoryName && nextKw === this.data.categoryName)
      ? this.data.categoryName
      : '';
    this.setData({
      appliedKeyword: nextKw,
      categoryName: nextCategory,
      categoryId: nextCategory ? this.data.categoryId : '',
      isSearchFocused: false,
      inputFocus: false,
    });
    this.fetchRecords();
  },

  clearKeyword() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    const hadApplied = Boolean(this.data.appliedKeyword || this.data.categoryName);
    this.setData({
      keyword: '',
      appliedKeyword: '',
      categoryName: '',
      categoryId: '',
      inputFocus: true,
      isSearchFocused: true,
    });
    if (hadApplied) {
      this.fetchRecords();
    }
  },

  /**
   * 切换类型
   */
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.selectedType) return;
    const showResetBtn = checkResetBtnVisible(type, this.data.selectedAccount, this.data.selectedDateRange);
    this.setData({ selectedType: type, showResetBtn, categoryId: '', accountIdentity: null });
    this.fetchRecords();
  },

  /**
   * 切换账户筛选 (方向 A 双列网格)
   */
  openAccountSheet() {
    const items = (this.data.accountOptions || []).map((name) => ({ id: name, label: name }));
    const cards = (this.data.accountOptions || []).map((name) => ({
      name,
      iconPath: getAccountIcon(name),
      tag: getAccountTag(name),
    }));
    this.setData({
      showAccountSheet: true,
      accountSheetAnim: true,
      accountSheetItems: items,
      accountSheetCards: cards,
    });
  },

  onCloseAccountSheet() {
    this.setData({
      showAccountSheet: false,
      accountSheetAnim: false,
    });
  },

  onSelectAccountCard(e) {
    const name = e.currentTarget.dataset.name;
    if (!name) return;
    this.onAccountSheetSelect({ detail: { id: name } });
  },

  onAccountSheetSelect(e) {
    const chosen = e.detail.id;
    const idx = this.data.accountOptions.indexOf(chosen);
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, chosen, this.data.selectedDateRange);
    this.setData({
      showAccountSheet: false,
      accountSheetAnim: false,
      accountIndex: idx >= 0 ? idx : 0,
      selectedAccount: chosen,
      accountIdentity: null,
      showResetBtn,
    });
    this.fetchRecords();
  },

  onAccountChange(e) {
    const idx = Number(e.detail.value);
    const chosen = this.data.accountOptions[idx];
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, chosen, this.data.selectedDateRange);
    this.setData({
      accountIndex: idx,
      selectedAccount: chosen,
      accountIdentity: null,
      showResetBtn,
    });
    this.fetchRecords();
  },

  /**
   * 切换时间范围筛选 (方向 A 3x2网格 + 自定义日期)
   */
  openDateRangeSheet() {
    const items = (this.data.dateRangeOptions || []).map((item) => ({ id: item, label: item }));
    this.setData({
      showDateRangeSheet: true,
      dateRangeSheetAnim: true,
      dateRangeSheetItems: items,
    });
  },

  onCloseDateRangeSheet() {
    this.setData({
      showDateRangeSheet: false,
      dateRangeSheetAnim: false,
    });
  },

  onSelectDateRangePill(e) {
    const range = e.currentTarget.dataset.range;
    if (!range) return;
    this.onDateRangeSheetSelect({ detail: { id: range } });
  },

  onDateRangeSheetSelect(e) {
    const chosen = e.detail.id;
    const idx = this.data.dateRangeOptions.indexOf(chosen);
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, this.data.selectedAccount, chosen);
    this.setData({
      showDateRangeSheet: false,
      dateRangeSheetAnim: false,
      dateRangeIndex: idx >= 0 ? idx : 0,
      selectedDateRange: chosen,
      customStart: '',
      customEnd: '',
      customEndInclusive: false,
      showResetBtn,
    });
    this.fetchRecords();
  },

  onCustomStartDateChange(e) {
    const val = e.detail.value;
    this.setData({ customStart: val });
    if (this.data.customEnd) {
      this.applyCustomDateRange();
    }
  },

  onCustomEndDateChange(e) {
    const val = e.detail.value;
    this.setData({ customEnd: val });
    if (this.data.customStart) {
      this.applyCustomDateRange();
    }
  },

  applyCustomDateRange() {
    const { customStart, customEnd } = this.data;
    if (!customStart || !customEnd) return;
    if (customStart > customEnd) {
      wx.showToast({ title: '开始日期不能晚于结束日期', icon: 'none' });
      return;
    }
    const rangeText = `${customStart} 至 ${customEnd}`;
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, this.data.selectedAccount, rangeText);
    this.setData({
      selectedDateRange: rangeText,
      customEndInclusive: true,
      showDateRangeSheet: false,
      dateRangeSheetAnim: false,
      showResetBtn,
    });
    this.fetchRecords();
  },

  onDateRangeChange(e) {
    const idx = Number(e.detail.value);
    const chosen = this.data.dateRangeOptions[idx];
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, this.data.selectedAccount, chosen);
    this.setData({
      dateRangeIndex: idx,
      selectedDateRange: chosen,
      customStart: '',
      customEnd: '',
      customEndInclusive: false,
      showResetBtn,
    });
    this.fetchRecords();
  },

  preventTouchMove() {},
  preventBubble() {},

  clearAccountFilter() {
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, '全部账户', this.data.selectedDateRange);
    this.setData({
      accountIndex: 0,
      selectedAccount: '全部账户',
      accountIdentity: null,
      showResetBtn,
    });
    this.fetchRecords();
  },

  clearDateFilter() {
    const showResetBtn = checkResetBtnVisible(this.data.selectedType, this.data.selectedAccount, '全部时间');
    this.setData({
      dateRangeIndex: 0,
      selectedDateRange: '全部时间',
      customStart: '',
      customEnd: '',
      customEndInclusive: false,
      showResetBtn,
    });
    this.fetchRecords();
  },

  /**
   * 重置全部筛选条件
   */
  resetFilters() {
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    this.setData({
      keyword: '',
      appliedKeyword: '',
      categoryName: '',
      categoryId: '',
      accountIdentity: null,
      customStart: '',
      customEnd: '',
      customEndInclusive: false,
      selectedType: 'all',
      accountIndex: 0,
      selectedAccount: '全部账户',
      dateRangeIndex: 0,
      selectedDateRange: '全部时间',
      isFiltered: false,
        showResetBtn: false,
      openedRecordId: '',
      isSearchFocused: false,
      inputFocus: false,
    });
    this.fetchRecords();
  },

  /**
   * 下拉刷新
   */
  onRefresh() {
    this.setData({ isRefreshing: true, openedRecordId: '' });
    this.fetchRecords({ silent: true });
  },

  onUnload() {
    this._pageUnloaded = true;
    this._fetchSeq = (this._fetchSeq || 0) + 1;
    if (this._blurTimer) { clearTimeout(this._blurTimer); this._blurTimer = null; }
    if (this._removeLockTimer) { clearTimeout(this._removeLockTimer); this._removeLockTimer = null; }
    if (this._removeAnimTimer) { clearTimeout(this._removeAnimTimer); this._removeAnimTimer = null; }
  },

  initSwipeMetrics() {
    let windowWidth = 375;
    try {
      const sys = (app && app.globalData && app.globalData.systemInfo) ||
        (typeof wx !== 'undefined' && (wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null)));
      if (sys && (sys.windowWidth || sys.screenWidth)) {
        windowWidth = sys.windowWidth || sys.screenWidth;
      }
    } catch (_) {}
    const metrics = computeSwipeMetrics(windowWidth, 48);
    const patch = {};
    if (this.data.swipeActionWidth !== metrics.actionWidthPx) patch.swipeActionWidth = metrics.actionWidthPx;
    if (this.data.swipeRowWidth !== metrics.rowWidthPx) patch.swipeRowWidth = metrics.rowWidthPx;
    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }
  },

  /**
   * 统一收起当前已展开的左滑删除项
   */
  closeActiveSwipe() {
    if (!this.data.openedRecordId) return;
    this.setData({
      openedRecordId: '',
      swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
    });
  },

  /**
   * WXS 回调：拖动越过半宽阈值时触发轻微震动
   */
  onSwipeHalfThreshold() {
    if (typeof wx !== 'undefined' && wx.vibrateShort) {
      wx.vibrateShort({ type: 'light', fail() {} });
    }
  },

  /**
   * WXS 回调：左滑吸附展开删除按钮
   */
  onSwipeOpen(payload = {}) {
    const id = payload.id || '';
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    if (id && this.data.openedRecordId !== id) {
      this.setData({ openedRecordId: id });
    }
  },

  /**
   * WXS 回调：弹回或手动右滑收起
   */
  onSwipeClose(payload = {}) {
    const id = payload.id || '';
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    if (!id || this.data.openedRecordId === id) {
      if (this.data.openedRecordId) {
        this.setData({ openedRecordId: '' });
      }
    }
  },

  /**
   * WXS 回调：左滑超过一半宽度松手，直接唤起删除二次确认弹窗
   */
  onSwipeDirectDelete(payload = {}) {
    const id = payload.id || '';
    if (payload.suppressTap) {
      this._suppressNextTapUntil = Date.now() + 350;
    }
    const record = (this.data.records || []).find((item) => item && (item.id === id || item._id === id));
    if (!record) {
      this.closeActiveSwipe();
      return;
    }
    this.setData({
      openedRecordId: id,
      showDeleteConfirm: true,
      pendingDeleteRecord: record,
      deleteBusy: false,
    });
  },

  /**
   * 点击页面空白区域时自动收起已展开的删除项
   */
  onPageTap() {
    this.closeActiveSwipe();
    if (this._blurTimer) {
      clearTimeout(this._blurTimer);
      this._blurTimer = null;
    }
    if (this.data.isSearchFocused || this.data.inputFocus) {
      this.setData({ isSearchFocused: false, inputFocus: false });
    }
  },

  /**
   * 点击单条记录：直接跳转至明细详情页
   * 若当前已有展开的删除项，则优先收起展开项
   */
  onRecordTap(e) {
    if (Date.now() < (this._suppressNextTapUntil || 0)) {
      return;
    }
    const item = e.currentTarget.dataset.item || e.currentTarget.dataset.record;
    if (!item) return;

    // 若当前或其它项处于滑开状态，点击收起而不跳转
    if (this.data.openedRecordId) {
      this.closeActiveSwipe();
      return;
    }

    // 直接跳转至明细详情页（附带预填充快照）
    navigateToRecordDetail({
      app,
      item,
      ledgerId: this.data.ledgerId || item.ledgerId || '',
    });
  },

  /**
   * 滑动快捷删除：唤起主题风自定义二次确认弹窗
   */
  onDeleteRecord(e) {
    const item = e.currentTarget.dataset.item || e.currentTarget.dataset.record;
    if (!item) return;

    this.setData({
      showDeleteConfirm: true,
      pendingDeleteRecord: item,
      deleteBusy: false,
    });
  },

  /**
   * 兼容旧接口/测试调用的删除触发
   */
  deleteActiveRecord(record) {
    const target = record || this.data.activeRecord || this.data.pendingDeleteRecord;
    if (!target) return;
    this.setData({
      showDeleteConfirm: true,
      pendingDeleteRecord: target,
      deleteBusy: false,
    });
  },

  cancelDeleteRecord() {
    if (this.data.deleteBusy) return;
    this.setData({
      showDeleteConfirm: false,
      pendingDeleteRecord: null,
    });
    this.closeActiveSwipe();
  },

  animateAndRemoveRecord(recordId) {
    if (!recordId) return Promise.resolve();
    const animEnabled = !(this.data.appearance && this.data.appearance.animationEnabled === false);
    const removeSeq = this._fetchSeq;
    const applyLocalRemove = () => {
      if (removeSeq !== this._fetchSeq || this._pageUnloaded) return;
      const updatedRaw = (this.data.rawRecords || []).filter((r) => (r._id || r.id) !== recordId);
      this.setData({
        rawRecords: updatedRaw,
        removingRecordId: '',
        removingPhase: '',
        removingRecordHeight: 0,
        openedRecordId: '',
        swipeCloseSeq: (this.data.swipeCloseSeq || 0) + 1,
      });
      this.renderSearchRecords(updatedRaw);
    };

    if (!animEnabled) {
      applyLocalRemove();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const measureHeight = () => new Promise((resHeight) => {
        if (typeof wx === 'undefined' || !wx.createSelectorQuery) {
          resHeight(72);
          return;
        }
        try {
          const query = wx.createSelectorQuery().in(this);
          query.select(`#swipe-cell-${recordId}`).boundingClientRect((rect) => {
            resHeight(rect && rect.height > 0 ? rect.height : 72);
          }).exec();
        } catch (_) {
          resHeight(72);
        }
      });

      measureHeight().then((height) => {
        if (this._pageUnloaded || removeSeq !== this._fetchSeq) {
          resolve();
          return;
        }
        this.setData({
          removingRecordId: recordId,
          removingRecordHeight: height,
          removingPhase: 'lock',
        });

        if (this._removeLockTimer) clearTimeout(this._removeLockTimer);
        if (this._removeAnimTimer) clearTimeout(this._removeAnimTimer);

        this._removeLockTimer = setTimeout(() => {
          this._removeLockTimer = null;
          if (this._pageUnloaded || removeSeq !== this._fetchSeq) {
            resolve();
            return;
          }
          this.setData({ removingPhase: 'collapse' });

          this._removeAnimTimer = setTimeout(() => {
            this._removeAnimTimer = null;
            if (!this._pageUnloaded) {
              applyLocalRemove();
            }
            resolve();
          }, 310);
        }, 20);
      });
    });
  },

  async confirmDeleteRecord() {
    const record = this.data.pendingDeleteRecord;
    if (!record || this.data.deleteBusy) return;

    const deleteSeq = this._fetchSeq;
    const deleteLedgerId = this.data.ledgerId;
    this.setData({ deleteBusy: true });
    try {
      await callCloud('record/delete', {
        recordId: record.id,
        syncVersion: record.syncVersion,
      });

      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(record.ledgerId || this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id));
      }
      wx.showToast({ title: '已删除', icon: 'success' });

      this.setData({
        showDeleteConfirm: false,
        pendingDeleteRecord: null,
        deleteBusy: false,
        openedRecordId: '',
      });
      if (deleteLedgerId === this.data.ledgerId && !this._pageUnloaded) {
        const sameSearch = deleteSeq === this._fetchSeq;
        this._fetchSeq = (this._fetchSeq || 0) + 1;
        const refreshSeq = this._fetchSeq;
        this.setData({ hasMore: false, isLoadingMore: false });
        if (sameSearch) await this.animateAndRemoveRecord(record.id);
        if (refreshSeq === this._fetchSeq && !this._pageUnloaded) await this.fetchRecords();
      }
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
