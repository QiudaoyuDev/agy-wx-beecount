// miniprogram/utils/record-editor-core.js
// 记账编辑页核心定义工厂（供主包 Tab 页 pages/record/editor 与分包栈页 pkg-record/record/editor 共用）。

// 账户选项定义及矢量 SVG 图标（与资产页、账单详情统一）
const DEFAULT_ACCOUNT_ICON = '/icons/account/other_account.svg';
const LEGACY_ACCOUNT_ICONS = {
  '微信': '/icons/account/wechat.svg',
  '微信支付': '/icons/account/wechat.svg',
  '支付宝': '/icons/account/alipay.svg',
  '银行卡': '/icons/account/bank_card.svg',
  '储蓄卡': '/icons/account/bank_card.svg',
  '信用卡': '/icons/account/credit_card.svg',
  '现金': '/icons/account/cash.svg',
};

function showOverlay(page, opts) {
  if (page && typeof page.$showLoading === 'function') return page.$showLoading(opts);
  const title = typeof opts === 'string' ? opts : (opts && opts.text) || '加载中…';
  if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
    wx.showLoading({ title, mask: true });
  }
  return null;
}

function hideOverlay(page, token) {
  if (page && typeof page.$hideLoading === 'function') return page.$hideLoading(token);
  if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
    wx.hideLoading();
  }
}

function getCategoryCacheKey(ledgerId, type) {
  return `beecount_categories_${ledgerId || 'default'}_${type}`;
}

function getCachedCategories(ledgerId, type) {
  try {
    const key = getCategoryCacheKey(ledgerId, type);
    const cached = wx.getStorageSync(key);
    if (Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  } catch (e) {
    // ignore
  }
  return null;
}

function setCachedCategories(ledgerId, type, categories) {
  if (!ledgerId || !Array.isArray(categories)) return;
  try {
    const key = getCategoryCacheKey(ledgerId, type);
    wx.setStorageSync(key, categories);
  } catch (e) {
    // ignore
  }
}

function createRecordEditorPage({
  isTabPage = true,
  getAppFn,
  cloud,
  icons,
  format,
  accountTypes,
} = {}) {
  const app = typeof getAppFn === 'function' ? getAppFn() : getApp();
  const { callCloud } = cloud || require('./cloud');
  const {
    DEFAULT_EXPENSE_CATEGORIES,
    DEFAULT_INCOME_CATEGORIES,
    getCategoryMeta,
  } = icons || require('./icons');
  const { formatDate, formatRelativeDate } = format || require('./format');
  const { ACCOUNT_TYPES, accountTypeKey } = accountTypes || require('./account-types');

  function getAccountIcon(name) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return DEFAULT_ACCOUNT_ICON;
    if (LEGACY_ACCOUNT_ICONS[trimmed]) return LEGACY_ACCOUNT_ICONS[trimmed];
    const labelMatch = ACCOUNT_TYPES.find((type) => type.label === trimmed);
    return (labelMatch && labelMatch.icon) || DEFAULT_ACCOUNT_ICON;
  }

  function resolveAccountIcon(accountOrName, accountOptions = []) {
    if (!accountOrName) return DEFAULT_ACCOUNT_ICON;
    if (typeof accountOrName === 'object') {
      if (accountOrName.iconPath) return accountOrName.iconPath;
      if (accountOrName.icon) return accountOrName.icon;
      if (accountOrName.typeKey || accountOrName.type) {
        const key = accountTypeKey(accountOrName);
        const typeMeta = ACCOUNT_TYPES.find((type) => type.key === key);
        if (typeMeta && typeMeta.icon) return typeMeta.icon;
      }
      const byId = accountOrName.id && Array.isArray(accountOptions)
        ? accountOptions.find((item) => item && item.id === accountOrName.id)
        : null;
      if (byId && byId.iconPath) return byId.iconPath;
      const byName = accountOrName.name && Array.isArray(accountOptions)
        ? accountOptions.find((item) => item && item.name === accountOrName.name)
        : null;
      if (byName && byName.iconPath) return byName.iconPath;
      return getAccountIcon(accountOrName.name || '');
    }
    const byName = Array.isArray(accountOptions)
      ? accountOptions.find((item) => item && item.name === accountOrName)
      : null;
    if (byName && byName.iconPath) return byName.iconPath;
    return getAccountIcon(accountOrName);
  }

  function accountFields(prefix, account) {
    return {
      [prefix]: account ? account.name : '',
      [prefix + 'Id']: account ? account.id || '' : '',
      [prefix + 'Scope']: account ? account.scope || '' : '',
      [prefix + 'Icon']: resolveAccountIcon(account),
    };
  }

return {
  data: {
    // 页面模式与 ID
    isTabPage: Boolean(isTabPage),
    isEdit: false,
    recordId: '',
    syncVersion: 1,
    ledgerId: '',
    currentLedgerName: '',

    // 类型：支出 (expense) / 收入 (income) / 转账 (transfer)
    recordType: 'expense',
    // 新建收支分为分类选择和信息填写两步；编辑与转账直接填写。
    entryStep: 'category',
    categoryReturnToForm: false,

    // 分类
    categories: [],
    selectedCategory: {},
    tagOptions: [],
    selectedTagIds: [],
    selectedTags: [],
    showTagModal: false,

    // 金额与运算状态
    amountStr: '0',
    acc: 0,
    op: null, // '+' | '-' | null
    formulaPreview: '',
    formulaResult: '',

    // 辅助参数
    accounts: [],
    selectedAccount: '',
    selectedAccountId: '',
    selectedAccountIcon: '/icons/account/other_account.svg',
    fromAccount: '',
    toAccount: '',
    fromAccountId: '',
    toAccountId: '',
    fromAccountIcon: '/icons/account/other_account.svg',
    toAccountIcon: '/icons/account/other_account.svg',

    // 日期
    date: '', // YYYY-MM-DD
    time: '', // HH:mm:ss
    displayDate: '今天',
    dateKeyLabel: '今天',

    // 备注与凭证
    note: '',
    receiptImage: '',
    frequentNotes: ['早餐', '午餐', '晚餐', '咖啡', '高铁'],

    // 状态标识
    editLoading: false,
    editLoadError: '',
    isSaving: false,
    showAccountModal: false,
    showAbandonModal: false,
    showReceiptModal: false,
    pickingAccountTarget: 'normal', // 'normal' | 'from' | 'to'
    currentPickedAccountName: '',
    accountOptions: [],
    transferAccountsState: 'ready',
    returnLabel: '返回',
    statusBarHeight: 20,
    navBarContentHeight: 44,
    navTotalHeight: 64,
    backGuardActive: false,
  },

  initLayoutMetrics() {
    const sys = (app && app.globalData && app.globalData.systemInfo)
      || (typeof wx !== 'undefined'
        ? (typeof wx.getWindowInfo === 'function'
          ? wx.getWindowInfo()
          : (typeof wx.getSystemInfoSync === 'function' ? wx.getSystemInfoSync() : {}))
        : {})
      || {};
    const statusBarHeight = sys.statusBarHeight || 20;
    const screenWidth = sys.windowWidth || sys.screenWidth || 375;
    let capsule = { top: statusBarHeight + 6, height: 32, left: screenWidth - 98 };
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      try {
        const measured = wx.getMenuButtonBoundingClientRect();
        if (
          measured
          && Number.isFinite(measured.left) && measured.left > 0 && measured.left < screenWidth
          && Number.isFinite(measured.top) && measured.top >= statusBarHeight && measured.top < statusBarHeight + 40
          && Number.isFinite(measured.height) && measured.height > 0 && measured.height <= 60
        ) {
          capsule = measured;
        }
      } catch (e) {
        console.warn('getMenuButtonBoundingClientRect fail', e);
      }
    }
    const navBarContentHeight = Math.max((capsule.top - statusBarHeight) * 2 + capsule.height, 44);
    const navTotalHeight = statusBarHeight + navBarContentHeight;
    const patch = {};
    if (this.data.statusBarHeight !== statusBarHeight) patch.statusBarHeight = statusBarHeight;
    if (this.data.navBarContentHeight !== navBarContentHeight) patch.navBarContentHeight = navBarContentHeight;
    if (this.data.navTotalHeight !== navTotalHeight) patch.navTotalHeight = navTotalHeight;
    if (Object.keys(patch).length > 0) {
      this.setData(patch);
    }
  },

  onLoad(options = {}) {
    if (!isTabPage) {
      this.initLayoutMetrics();
    }
    // 冷启动先用入口上下文初始化，首次展示直接呈现目标步骤。
    if (this.consumePendingRecordContext()) {
      this._entryStartedOnLoad = true;
      return;
    }

    if (options && options.returnUrl) {
      try {
        this._recordReturnUrl = decodeURIComponent(options.returnUrl);
      } catch (e) {
        this._recordReturnUrl = options.returnUrl;
      }
    }

    // 1. 初始化日期
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const initialType = options.type || 'expense';

    const isEditEntry = Boolean(options && options.id);
    if (isEditEntry) {
      this._pendingEditRecordId = options.id;
    }

    this.setData({
      date: todayStr,
      time: timeStr,
      displayDate: formatRelativeDate(todayStr),
      dateKeyLabel: '今天',
      recordType: initialType,
      isEdit: isEditEntry,
      recordId: isEditEntry ? options.id : '',
      entryStep: isEditEntry ? 'form' : (initialType === 'transfer' ? 'form' : 'category'),
      editLoading: isEditEntry,
      editLoadError: '',
      selectedAccountIcon: getAccountIcon(this.data.selectedAccount),
      fromAccountIcon: getAccountIcon(this.data.fromAccount),
      toAccountIcon: getAccountIcon(this.data.toAccount),
    });

    // 2. 准备分类数据
    const targetLedgerId = (options && options.ledgerId) || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    this.initCategories(initialType, targetLedgerId);

    // 3. 准备账本与编辑数据
    this.ensureLedgerAndLoad(options);
  },

  consumePendingRecordContext() {
    const context = app.globalData.pendingRecordContext;
    if (!context) return false;
    app.globalData.pendingRecordContext = null;
    this.startRecordContext(context);
    return true;
  },

  onShow() {
    if (this.consumePendingRecordContext()) {
      this._entryStartedOnLoad = false;
      this._resetOnShow = false;
      return;
    }
    if (this._entryStartedOnLoad) {
      this._entryStartedOnLoad = false;
      this.syncTabBarForStep();
      return;
    }
    if (this._resetOnShow) {
      this._resetOnShow = false;
      this.startRecordContext();
      return;
    }
    if (this._returningFromCategories && this.data.ledgerId) {
      this._returningFromCategories = false;
      const cached = getCachedCategories(this.data.ledgerId, this.data.recordType);
      if (cached && cached.length > 0) {
        const matched = cached.find((item) => this.data.selectedCategory.id ? item.id === this.data.selectedCategory.id : item.name === this.data.selectedCategory.name);
        this.setData({
          categories: cached,
          selectedCategory: matched || cached[0],
        });
      }
      this.fetchCustomCategories(this.data.ledgerId, this.data.recordType);
      if (typeof this.fetchTags === 'function') {
        this.fetchTags(this.data.ledgerId);
      }
      this.syncTabBarForStep();
      return;
    }
    this.syncTabBarForStep();
    // 作为一级 Tab 切换到记账页时，若非编辑模式，确保日期和账本是最新状态
    if (!this.data.isEdit && !this._quickTransfer) {
      const now = new Date();
      const todayStr = formatDate(now, 'YYYY-MM-DD');
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

      // 消费日历页面传入的预设日期（通过 globalData 传递）
      const pendingDate = app.globalData.pendingRecordDate;
      const pendingLedgerId = app.globalData.pendingRecordLedgerId;
      if (pendingDate) {
        app.globalData.pendingRecordDate = null;
        app.globalData.pendingRecordLedgerId = null;
        this.setData({
          date: pendingDate,
          time: timeStr,
          displayDate: formatRelativeDate(pendingDate),
          dateKeyLabel: formatRelativeDate(pendingDate),
          amountStr: '0',
          acc: 0,
          op: null,
          formulaPreview: '',
          formulaResult: '',
          note: '',
          isEdit: false,
          recordId: '',
        });
        if (pendingLedgerId && pendingLedgerId !== this.data.ledgerId) {
          this.setData({ ledgerId: pendingLedgerId });
          this.fetchAssetAccounts(pendingLedgerId);
          this.fetchCustomCategories(pendingLedgerId, this.data.recordType);
          if (typeof this.fetchTags === 'function') {
            this.fetchTags(pendingLedgerId);
          }
        }
        return;
      }

      // 若未输入有效金额，自动刷新为今日时间
      if (this.data.amountStr === '0') {
        this.setData({
          date: todayStr,
          time: timeStr,
          displayDate: formatRelativeDate(todayStr),
          dateKeyLabel: '今天',
        });
      }

      // 实时同步当前活跃账本
      if (app.globalData.currentLedger && app.globalData.currentLedger._id !== this.data.ledgerId) {
        const newLedgerId = app.globalData.currentLedger._id;
        this.setData({ ledgerId: newLedgerId });
        this.fetchAssetAccounts(newLedgerId);
        this.fetchCustomCategories(newLedgerId, this.data.recordType);
        if (typeof this.fetchTags === 'function') {
          this.fetchTags(newLedgerId);
        }
      } else if (this.data.ledgerId && !this.data.isEdit) {
        // 从数据管理/分类管理/标签管理返回或切回记账 Tab 时，确保拉取最新分类排序与标签
        this.fetchCustomCategories(this.data.ledgerId, this.data.recordType);
        if (typeof this.fetchTags === 'function') {
          this.fetchTags(this.data.ledgerId);
        }
      }
    }
  },

  async startRecordContext(context = {}) {
    this.invalidateEntryRequests();
    const requestId = this._entryContextRequestId;
    this._recordReturnUrl = context.returnUrl || '';
    this._recordReturnTab = context.returnTab || '';
    this._recordReturnState = context.returnState || null;
    this._draftDirty = false;
    this._editBaselineSnapshot = null;
    const now = new Date();
    const date = context.date || formatDate(now, 'YYYY-MM-DD');
    const type = context.type || 'expense';
    const ledgerId = context.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    const fromId = context.fromAccountId || context.sourceAccountId;
    const toId = context.toAccountId || context.targetAccountId;
    const quickTransfer = type === 'transfer' && !context.id && (fromId || toId);
    const accountHint = context.defaultAccount ? { name: context.defaultAccount, iconPath: context.defaultAccountIcon } : null;
    this._quickTransfer = quickTransfer ? { ledgerId, fromId, toId } : null;

    const isEditEntry = Boolean(context.id);
    this._pendingEditRecordId = isEditEntry ? context.id : '';
    const { tagOptions: clearedTagOptions } = this.updateTagSelectionState(this.data.tagOptions, []);

    this.setData({
      ...this.getInitialCategories(type, ledgerId),
      ...accountFields('selectedAccount'),
      ...accountFields('fromAccount', quickTransfer && fromId ? accountHint : null),
      ...accountFields('toAccount', quickTransfer && toId ? accountHint : null),
      accountOptions: [], accounts: [],
      transferAccountsState: quickTransfer ? 'loading' : 'ready',
      returnLabel: quickTransfer && context.returnUrl === '/pages/account/account' ? '返回资产' : '返回',
      isEdit: isEditEntry, recordId: isEditEntry ? context.id : '', syncVersion: 1, isSaving: false,
      editLoading: isEditEntry,
      editLoadError: '',
      showAbandonModal: false, showAccountModal: false, showReceiptModal: false,
      recordType: type,
      entryStep: (isEditEntry || type === 'transfer') ? 'form' : 'category',
      categoryReturnToForm: false,
      ledgerId,
      currentLedgerName: (app.globalData.currentLedger && app.globalData.currentLedger.name) || '',
      amountStr: '0', acc: 0, op: null, formulaPreview: '', formulaResult: '',
      note: '', receiptImage: '',
      selectedTagIds: [],
      selectedTags: [],
      tagOptions: clearedTagOptions,
      date,
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
      displayDate: formatRelativeDate(date),
      dateKeyLabel: formatRelativeDate(date),
    });
    if (isTabPage && typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
      wx.setNavigationBarTitle({ title: isEditEntry ? '编辑账单' : '记账' });
    }
    this.syncTabBarForStep();

    if (quickTransfer) {
      await this.loadQuickTransferAccounts();
      return;
    }
    if (isEditEntry) {
      await this.loadRecordForEdit(context.id, requestId, ledgerId, context.defaultAccountId);
      return;
    }
    if (ledgerId) {
      await this.fetchAssetAccounts(ledgerId, context.defaultAccountId);
      if (requestId !== this._entryContextRequestId) return;
    }
    if (ledgerId && type !== 'transfer' && this.data.recordType === type) {
      this.fetchCustomCategories(ledgerId, type);
      this.fetchTags(ledgerId);
    }
  },

  async loadQuickTransferAccounts() {
    const context = this._quickTransfer;
    if (!context) return;
    try {
      if (!context.ledgerId) throw new Error('账本未就绪');
      const options = await this.loadAssetAccountOptions(context.ledgerId, 10000);
      if (this._quickTransfer !== context) return;
      const from = options.find(account => account.id === context.fromId);
      const to = options.find(account => account.id === context.toId);
      this.setData({
        ...accountFields('fromAccount', from),
        ...accountFields('toAccount', to),
        accountOptions: options,
        accounts: options.map(account => account.name),
        transferAccountsState: !from && !to ? 'unavailable' : 'ready',
      });
    } catch (error) {
      if (this._quickTransfer !== context) return;
      console.warn('[Editor] transfer accounts unavailable:', error);
      this.setData({ transferAccountsState: 'error' });
    }
  },

  retryQuickTransferAccounts() {
    if (!this._quickTransfer || this.data.transferAccountsState !== 'error' || this._leaving) return;
    this.setData({ transferAccountsState: 'loading' });
    return this.loadQuickTransferAccounts();
  },

  /**
   * 重置记账表单为干净初始状态
   */
  resetForm() {
    this._draftDirty = false;
    this._editBaselineSnapshot = null;
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    const { tagOptions } = this.updateTagSelectionState(this.data.tagOptions, []);

    this.setData({
      isEdit: false,
      recordId: '',
      syncVersion: 1,
      editLoading: false,
      editLoadError: '',
      entryStep: 'category',
      categoryReturnToForm: false,
      amountStr: '0',
      acc: 0,
      op: null,
      formulaPreview: '',
      formulaResult: '',
      note: '',
      receiptImage: '',
      selectedTagIds: [],
      selectedTags: [],
      tagOptions,
      date: todayStr,
      time: timeStr,
      displayDate: formatRelativeDate(todayStr),
      dateKeyLabel: '今天',
      isSaving: false,
    });
    this.syncTabBarForStep();
  },

  /**
   * 确保用户登录与当前账本就绪
   */
  ensureLedgerAndLoad(options) {
    this._cancelLoginReady = app.whenLoginReady(async () => {
      const requestId = this._entryContextRequestId;
      const currentLedger = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (currentLedger ? currentLedger._id : '');
      this.setData({
        ledgerId,
        currentLedgerName: (currentLedger && currentLedger.name) || '',
      });

      if (ledgerId && !options.id) {
        const cached = getCachedCategories(ledgerId, this.data.recordType);
        if (cached && cached.length > 0) {
          const matched = cached.find((item) => this.data.selectedCategory.id ? item.id === this.data.selectedCategory.id : item.name === this.data.selectedCategory.name);
          this.setData({
            categories: cached,
            selectedCategory: matched || cached[0],
          });
        }
      }

      if (options.id) {
        await this.loadRecordForEdit(options.id, requestId, ledgerId, options.defaultAccountId);
        return;
      }

      if (ledgerId) await this.fetchAssetAccounts(ledgerId, options.defaultAccountId);
      if (requestId !== this._entryContextRequestId) return;

      if (ledgerId) {
        this.fetchCustomCategories(ledgerId, this.data.recordType);
        this.fetchTags(ledgerId);
      }
    });
  },

  updateTagSelectionState(tagOptions, selectedTagIds, rawTagNames = []) {
    const idSet = new Set(selectedTagIds || []);
    const nameSet = new Set(
      (rawTagNames || [])
        .map((n) => (typeof n === 'string' ? n.trim() : (n && n.name ? String(n.name).trim() : '')))
        .filter(Boolean)
    );
    const options = (tagOptions || []).map((t) => {
      const isSelected = idSet.has(t._id) || (nameSet.size > 0 && nameSet.has(t.name));
      return {
        ...t,
        selected: isSelected,
      };
    });
    const selected = options.filter((t) => t.selected);
    const resolvedIds = selected.map((t) => t._id);
    return {
      tagOptions: options,
      selectedTags: selected,
      selectedTagIds: resolvedIds.length > 0 ? resolvedIds : (selectedTagIds || []),
    };
  },

  async fetchTags(ledgerId, fallbackNames = []) {
    const requestId = this._tagRequestId = (this._tagRequestId || 0) + 1;
    try {
      const res = await callCloud('tag/list', { ledgerId }, { showError: false });
      if (requestId !== this._tagRequestId || (ledgerId && this.data.ledgerId && this.data.ledgerId !== ledgerId)) return;
      const rawTags = (res && Array.isArray(res.tags)) ? res.tags : [];
      const currentIds = this.data.selectedTagIds || [];
      const { tagOptions, selectedTags, selectedTagIds: resolvedTagIds } = this.updateTagSelectionState(
        rawTags,
        currentIds,
        fallbackNames
      );
      this.setData({ tagOptions, selectedTags, selectedTagIds: resolvedTagIds });
    } catch (e) {
      console.warn('[Editor] fetchTags failed', e);
    }
  },

  openTagPicker() {
    if (this.data.isSaving) return;
    const { tagOptions, selectedTags } = this.updateTagSelectionState(
      this.data.tagOptions,
      this.data.selectedTagIds
    );
    this.setData({
      showTagModal: true,
      tagOptions,
      selectedTags,
    });
  },

  closeTagPicker() {
    this.setData({ showTagModal: false });
  },

  toggleTag(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const currentIds = Array.isArray(this.data.selectedTagIds) ? [...this.data.selectedTagIds] : [];
    const index = currentIds.indexOf(id);
    if (index >= 0) {
      currentIds.splice(index, 1);
    } else {
      if (currentIds.length >= 8) {
        wx.showToast({ title: '最多选择8个标签', icon: 'none' });
        return;
      }
      currentIds.push(id);
    }
    const { tagOptions, selectedTags } = this.updateTagSelectionState(this.data.tagOptions, currentIds);
    this.setData({
      selectedTagIds: currentIds,
      tagOptions,
      selectedTags,
    });
    this._draftDirty = true;
    this.syncBackGuard();
  },

  onHide() {
    this.disableBackGuard();
  },

  onUnload() {
    this.disableBackGuard();
    if (this._cancelLoginReady) this._cancelLoginReady();
    this.invalidateEntryRequests();
  },

  invalidateEntryRequests() {
    this._entryContextRequestId = (this._entryContextRequestId || 0) + 1;
    this._accountRequestId = (this._accountRequestId || 0) + 1;
    this._categoryRequestId = (this._categoryRequestId || 0) + 1;
    this._tagRequestId = (this._tagRequestId || 0) + 1;
    this._quickTransfer = null;
  },

  async loadAssetAccountOptions(ledgerId, timeoutMs) {
    const result = await callCloud('asset/accounts/get', { ledgerId, scope: 'ledger', forTransactions: true }, { showError: false, timeoutMs });
    return (result.accounts || []).map((account) => ({
      id: account.id,
      name: account.name,
      scope: account.scope || 'personal',
      ledgerId: account.ledgerId || '',
      type: account.type || '',
      typeKey: account.typeKey || '',
      iconPath: resolveAccountIcon(account),
    }));
  },

  async fetchAssetAccounts(ledgerId, defaultAccountId) {
    const requestId = this._accountRequestId = (this._accountRequestId || 0) + 1;
    let options = [];
    try {
      options = await this.loadAssetAccountOptions(ledgerId);
    } catch (error) {
      console.warn('[Editor] asset accounts unavailable:', error);
    }
    if (this._accountRequestId !== requestId || this.data.ledgerId !== ledgerId) return;
    const selected = defaultAccountId ? options.find(account => account.id === defaultAccountId) : options[0];
    this.setData({
      accountOptions: options,
      accounts: options.map((item) => item.name),
      ...accountFields('selectedAccount', selected),
      ...accountFields('fromAccount', options[0]),
      ...accountFields('toAccount', options[1]),
    });
  },

  getInitialCategories(type, ledgerId) {
    const targetLedgerId = ledgerId || this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    const cached = getCachedCategories(targetLedgerId, type);
    if (cached && cached.length > 0) {
      return {
        categories: cached,
        selectedCategory: cached[0] || { name: '餐饮', iconPath: '/icons/category/category-food.svg', color: '#FF7D00' },
      };
    }
    const list = type === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
    return {
      categories: list,
      selectedCategory: list[0] || { name: '餐饮', iconPath: '/icons/category/category-food.svg', color: '#FF7D00' },
    };
  },

  initCategories(type, ledgerId) {
    const targetLedgerId = ledgerId || this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    this.setData(this.getInitialCategories(type, targetLedgerId));
    if (targetLedgerId) {
      this.fetchCustomCategories(targetLedgerId, type);
    }
  },

  /**
   * 异步拉取云端自定义分类
   */
  async fetchCustomCategories(ledgerId, type) {
    const requestId = this._categoryRequestId = (this._categoryRequestId || 0) + 1;
    try {
      const res = await callCloud('category/list', { ledgerId }, { showError: false });
      if (requestId !== this._categoryRequestId || this.data.ledgerId !== ledgerId || this.data.recordType !== type) return;
      if (res && Array.isArray(res.categories) && res.categories.length > 0) {
        const filtered = res.categories.filter((c) => c.type === type);
        if (filtered.length > 0) {
          filtered.sort((a, b) => {
            const sa = typeof a.sort === 'number' ? a.sort : 999999;
            const sb = typeof b.sort === 'number' ? b.sort : 999999;
            return sa - sb;
          });
          const mapped = filtered.map((c) => {
            const meta = getCategoryMeta(c.icon || c.name, c.colorFamily);
            return {
              id: c._id,
              name: c.name,
              icon: c.icon || meta.icon,
              iconPath: meta.iconPath || '/icons/category/category-other.svg',
              colorFamily: c.colorFamily || meta.family,
              color: meta.color || '#FACB16',
              type: c.type,
              sort: typeof c.sort === 'number' ? c.sort : 0,
            };
          });

          // 缓存最新分类排序，供下次初始化秒开，彻底杜绝首帧跳变
          setCachedCategories(ledgerId, type, mapped);

          // 比较当前分类列表与拉取到的分类列表，若完全一致则不触发 setData，杜绝跳变闪烁
          const currentList = this.data.categories || [];
          const isIdentical = currentList.length === mapped.length &&
            currentList.every((item, idx) => (item.id ? item.id === mapped[idx].id : item.name === mapped[idx].name));

          if (isIdentical) {
            return;
          }

          // 保留当前选中的分类
          const current = this.data.selectedCategory;
          const matched = mapped.find((item) => current.id ? item.id === current.id : item.name === current.name);

          if (this.data.entryStep === 'form' && current.id && !matched) {
            this.setData({ categories: mapped, selectedCategory: {}, entryStep: 'category' });
            this.syncTabBarForStep();
            wx.showToast({ title: '原分类已不可用，请重新选择', icon: 'none' });
            return;
          }

          this.setData({
            categories: mapped,
            selectedCategory: matched || (this.data.isEdit && current.id ? current : mapped[0]),
          });
        }
      }
    } catch (e) {
      console.warn('[Editor] fetchCustomCategories failed, using defaults:', e);
    }
  },

  /**
   * 加载待编辑的记录数据（先展示整页品牌 loading，待全部数据就绪后整体渲染表单与键盘）
   */
  async loadRecordForEdit(recordId, requestId, ledgerIdArg, defaultAccountId) {
    if (!recordId) return;
    this._pendingEditRecordId = recordId;
    this._draftDirty = false;
    this._editBaselineSnapshot = null;
    const activeRequestId = requestId || this._entryContextRequestId;
    const targetLedgerId = ledgerIdArg || this.data.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';

    this.setData({
      isEdit: true,
      recordId,
      editLoading: true,
      editLoadError: '',
    });

    try {
      const [res] = await Promise.all([
        callCloud('record/get', { recordId }, { showError: false }),
        targetLedgerId ? this.fetchAssetAccounts(targetLedgerId, defaultAccountId) : Promise.resolve(),
      ]);
      if (activeRequestId && activeRequestId !== this._entryContextRequestId) return;

      const record = res && res.record;
      if (!record) {
        this.setData({
          editLoading: false,
          editLoadError: '未找到该账单，可能已被删除',
        });
        return;
      }

      const finalLedgerId = record.ledgerId || targetLedgerId;
      const recType = record.type === 'transfer' ? 'transfer' : (record.type === 'income' ? 'income' : 'expense');

      // 若记录归属账本与初始账本不同，补拉真实账本下的账户选项
      if (finalLedgerId && finalLedgerId !== targetLedgerId) {
        this.setData({ ledgerId: finalLedgerId });
        await this.fetchAssetAccounts(finalLedgerId, record.accountId);
        if (activeRequestId && activeRequestId !== this._entryContextRequestId) return;
      }

      this.setData(this.getInitialCategories(recType, finalLedgerId));

      // 匹配分类
      const catMeta = getCategoryMeta(record.categoryIcon || record.categoryName);
      const selectedCategory = {
        id: record.categoryId || '',
        name: record.categoryName || catMeta.name,
        icon: record.categoryIcon || catMeta.icon,
        iconPath: catMeta.iconPath || '/icons/category/category-other.svg',
        color: catMeta.color || '#FACB16',
      };

      const dateStr = record.date || formatDate(new Date(), 'YYYY-MM-DD');

      const rawTagIds = Array.isArray(record.tagIds)
        ? [...record.tagIds]
        : (Array.isArray(record.tags)
            ? record.tags.map((t) => (typeof t === 'object' && t ? (t._id || t.id) : null)).filter(Boolean)
            : []);
      const rawTagNames = Array.isArray(record.tags) ? record.tags : [];
      const { tagOptions, selectedTags, selectedTagIds: resolvedTagIds } = this.updateTagSelectionState(
        this.data.tagOptions,
        rawTagIds,
        rawTagNames
      );

      // 若 tagOptions 尚未从云端返回，但 record 已有 tags，生成即时回显药丸
      const initialSelectedTags = selectedTags.length > 0
        ? selectedTags
        : (rawTagNames.length > 0
            ? rawTagNames.map((t, idx) => {
                if (typeof t === 'object' && t) return t;
                return {
                  _id: rawTagIds[idx] || `tag_${idx}`,
                  name: String(t),
                  color: '#FACB16',
                  selected: true,
                };
              })
            : []);

      const accountOptions = this.data.accountOptions || [];
      const selectedAccountIcon = resolveAccountIcon(
        record.accountMeta
          ? { ...record.accountMeta, id: record.accountId, name: record.account }
          : { id: record.accountId, name: record.account || '' },
        accountOptions
      );
      const toAccountIcon = resolveAccountIcon(
        record.toAccountMeta
          ? { ...record.toAccountMeta, id: record.toAccountId, name: record.toAccount }
          : { id: record.toAccountId, name: record.toAccount || '' },
        accountOptions
      );

      // 先写入完整业务字段（此时仍保持 editLoading: true，避免中间态闪烁）
      this.setData({
        isEdit: true,
        entryStep: 'form',
        recordId: record._id || recordId,
        syncVersion: record.syncVersion || 1,
        ledgerId: finalLedgerId,
        recordType: recType,
        selectedCategory,
        amountStr: String(record.amount || 0),
        selectedAccount: record.account || '',
        selectedAccountId: record.accountId || '',
        selectedAccountScope: record.accountScope || '',
        fromAccount: record.account || '',
        fromAccountId: record.accountId || '',
        fromAccountScope: record.accountScope || '',
        toAccount: record.toAccount || '',
        toAccountId: record.toAccountId || '',
        toAccountScope: record.toAccountScope || '',
        selectedAccountIcon,
        fromAccountIcon: selectedAccountIcon,
        toAccountIcon,
        date: dateStr,
        time: record.time || '',
        displayDate: formatRelativeDate(dateStr),
        dateKeyLabel: formatRelativeDate(dateStr),
        note: record.note || '',
        receiptImage: record.attachmentUrl || '',
        selectedTagIds: resolvedTagIds,
        selectedTags: initialSelectedTags,
        tagOptions,
      });

      // 并行等待分类与标签就绪后再整体揭幕渲染
      const extraTasks = [];
      if (finalLedgerId && recType !== 'transfer') {
        extraTasks.push(this.fetchCustomCategories(finalLedgerId, recType));
      }
      if (finalLedgerId && typeof this.fetchTags === 'function') {
        extraTasks.push(this.fetchTags(finalLedgerId, rawTagNames));
      }
      if (extraTasks.length > 0) {
        await Promise.allSettled(extraTasks);
        if (activeRequestId && activeRequestId !== this._entryContextRequestId) return;
      }

      this._draftDirty = false;
      this._editBaselineSnapshot = this.buildEditDraftSnapshot();
      this.setData({
        editLoading: false,
        editLoadError: '',
      });
      this.syncTabBarForStep();
      this.syncBackGuard();
      if (isTabPage && typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        wx.setNavigationBarTitle({ title: '编辑账单' });
      }
    } catch (err) {
      if (activeRequestId && activeRequestId !== this._entryContextRequestId) return;
      console.error('[Editor] loadRecordForEdit error:', err);
      this.setData({
        editLoading: false,
        editLoadError: (err && err.message) || '账单加载失败，请重试',
      });
    }
  },

  retryLoadEditRecord() {
    const id = this._pendingEditRecordId || this.data.recordId;
    if (!id || this.data.editLoading) return;
    return this.loadRecordForEdit(id, this._entryContextRequestId, this.data.ledgerId);
  },

  /**
   * 切换类型：支出 / 收入 / 转账
   */
  switchType(e) {
    const type = e.currentTarget.dataset.type;
    if (this.data.isEdit || this.data.isSaving || this._leaving || type === this.data.recordType) return;

    this.setData({
      recordType: type,
      entryStep: type === 'transfer' ? 'form' : 'category',
      categoryReturnToForm: false,
    });
    this.syncTabBarForStep();

    if (type === 'expense' || type === 'income') {
      // initCategories 内部已在 ledgerId 就绪时触发 fetchCustomCategories，无需重复发第二次请求
      this.initCategories(type);
    }
  },

  openCategoryManagement() {
    this._returningFromCategories = true;
    wx.navigateTo({ url: "/pkg-settings/category/category?type=" + this.data.recordType });
  },

  /**
   * 选择分类
   */
  selectCategory(e) {
    if (this.data.isSaving || this._leaving) return;
    const category = e.currentTarget.dataset.category;
    if (this.data.isEdit && category) {
      const prev = this.data.selectedCategory || {};
      const prevId = String(prev.id || '').trim();
      const nextId = String(category.id || '').trim();
      const changed = (prevId || nextId) ? prevId !== nextId : String(prev.name || '').trim() !== String(category.name || '').trim();
      if (changed) {
        this._draftDirty = true;
      }
    }
    this.setData({
      selectedCategory: category,
      entryStep: 'form',
      categoryReturnToForm: false,
    });
    this.syncTabBarForStep();
    this.syncBackGuard();
  },

  /**
   * 记账界面退出时的统一回跳逻辑
   */
  navigateAfterExit(targetTab) {
    if (this._leaving) return;
    this._leaving = true;
    const hadBackGuard = !isTabPage && (!!this.data.backGuardActive || !!this._pageContainerClosing);
    this.clearRearmBackGuardTimer();
    const pending = app.globalData.pendingRecordContext;
    const returnUrl = targetTab || this._recordReturnUrl || (pending && pending.returnUrl);
    const returnTab = !targetTab && (this._recordReturnTab || (pending && pending.returnTab));
    const returnState = !targetTab && (this._recordReturnState || (pending && pending.returnState));
    const previousSearch = app.globalData.pendingRecordSearchState;
    if (returnState) app.globalData.pendingRecordSearchState = returnState;

    const callbacks = {
      success: () => {
        this._recordReturnUrl = '';
        this._recordReturnTab = '';
        this._recordReturnState = null;
        if (pending && pending.returnUrl && app.globalData.pendingRecordContext === pending) {
          app.globalData.pendingRecordContext = null;
        }
        this._savedForExit = false;
        this._resetOnShow = true;
        this.invalidateEntryRequests();
        this._leaving = false;
      },
      fail: (error) => {
        this._leaving = false;
        this.syncBackGuard();
        if (returnState && app.globalData.pendingRecordSearchState === returnState) {
          app.globalData.pendingRecordSearchState = previousSearch;
        }
        if (this._savedForExit) {
          this._savedForExit = false;
          this.resetForm();
        }
        console.warn('[Editor] return navigation failed:', error);
        wx.showToast({ title: '返回失败，请重试', icon: 'none' });
      },
    };

    if (!targetTab && !isTabPage) {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      if (pages.length > 1 && typeof wx !== 'undefined' && typeof wx.navigateBack === 'function') {
        this.runAfterBackGuardClosed(() => {
          if (!hadBackGuard) {
            wx.navigateBack(callbacks);
            return;
          }
          let retried = false;
          const backCallbacks = {
            ...callbacks,
            fail: (err) => {
              if (!retried) {
                retried = true;
                setTimeout(() => wx.navigateBack(callbacks), 120);
                return;
              }
              callbacks.fail(err);
            },
          };
          wx.navigateBack(backCallbacks);
        });
        return;
      }
    }

    if (returnUrl) {
      this.runAfterBackGuardClosed(() => {
      const target = returnUrl.startsWith('/') ? returnUrl : '/' + returnUrl;
      const path = target.split('?')[0];
      const tabBarPages = [
        '/pages/index/index',
        '/pages/analytics/analytics',
        '/pages/account/account',
        '/pages/mine/mine',
        '/pages/record/editor',
      ];
      const switchToAccountThenNavigate = (navUrl, transitionMeta = {}) => {
        const handoff = {
          token: `acc_ret_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          targetUrl: navUrl,
          accountName: transitionMeta.accountName || '',
          navTitle: transitionMeta.navTitle || '',
          loadingText: transitionMeta.loadingText || '',
          createdAt: Date.now(),
        };
        app.globalData.pendingAccountDetailReturn = handoff;
        const clearHandoff = (reload) => {
          if (app.globalData.pendingAccountDetailReturn === handoff) {
            app.globalData.pendingAccountDetailReturn = null;
          }
          const host = app.globalData._accountDetailReturnHost;
          if (host && typeof host.clearDetailReturnTransition === 'function') {
            host.clearDetailReturnTransition({ token: handoff.token, reload: !!reload });
          }
        };
        const runSwitch = () => {
          wx.switchTab({
            url: '/pages/account/account',
            success: () => {
              wx.navigateTo({
                url: navUrl,
                success: () => {
                  if (app.globalData.pendingAccountDetailReturn === handoff) {
                    app.globalData.pendingAccountDetailReturn = null;
                  }
                  callbacks.success();
                },
                fail: (err) => {
                  clearHandoff(true);
                  callbacks.fail(err);
                },
              });
            },
            fail: (err) => {
              clearHandoff(false);
              callbacks.fail(err);
            },
          });
        };
        const host = app.globalData._accountDetailReturnHost;
        if (host && typeof host.prepareDetailReturnTransition === 'function') {
          host.prepareDetailReturnTransition(handoff, runSwitch);
        } else {
          if (typeof wx !== 'undefined' && typeof wx.hideTabBar === 'function') {
            try { wx.hideTabBar({ animation: false }); } catch (_) {}
          }
          runSwitch();
        }
      };

      if (tabBarPages.includes(path)) {
        wx.switchTab({ url: path, ...callbacks });
      } else if (path === '/pkg-record/account/detail' && app.globalData.previousTabPath === '/pages/account/account') {
        // 账户明细来自资产 Tab。先将资产 Tab 置入过渡态再切 Tab 并打开明细，避免闪现资产列表。
        let accountName = '';
        const nameMatch = target.match(/[?&]name=([^&]*)/);
        if (nameMatch && nameMatch[1]) {
          try { accountName = decodeURIComponent(nameMatch[1]); } catch (_) { accountName = nameMatch[1]; }
        }
        switchToAccountThenNavigate(target, { accountName });
      } else if (path === '/pkg-record/record/detail' && returnTab) {
        // 账单详情编辑后返回：先切回原 Tab（默认明细首页），再打开账单详情，避免详情页再返回时落回记账分类页。
        const baseTab = tabBarPages.includes(returnTab) && returnTab !== '/pages/record/editor'
          ? returnTab
          : '/pages/index/index';
        if (baseTab === '/pages/account/account') {
          switchToAccountThenNavigate(target, {
            navTitle: '账单详情',
            loadingText: '正在返回账单详情',
          });
        } else {
          wx.switchTab({
            url: baseTab,
            success: () => wx.navigateTo({ url: target, ...callbacks }),
            fail: callbacks.fail,
          });
        }
      } else {
        wx.navigateTo({ url: target, ...callbacks });
      }
      });
      return;
    }


    this.runAfterBackGuardClosed(() => {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      if (pages.length > 1) {
        wx.navigateBack(callbacks);
      } else {
        wx.switchTab({ url: app.globalData.previousTabPath || '/pages/index/index', ...callbacks });
      }
    });
  },

  /**
   * 记账界面返回/取消交互
   */
  handleBack() {
    if (this.data.isSaving || this.data.saving || this._leaving) return;
    if (this.data.isEdit && this.data.entryStep === 'category' && this.data.categoryReturnToForm) {
      this.setData({ entryStep: 'form', categoryReturnToForm: false });
      this.syncTabBarForStep();
      return;
    }
    if (this.hasUnsavedDraft()) {
      this.showAbandonConfirm(() => this.navigateAfterExit());
      return;
    }
    this.navigateAfterExit();
  },

  backToCategories() {
    if (this.data.recordType === 'transfer' || this.data.isSaving || this._leaving) return;
    this.setData({ entryStep: 'category', categoryReturnToForm: true });
    this.syncTabBarForStep();
  },

  /**
   * 调起统一“放弃这笔记录”确认弹窗
   */
  showAbandonConfirm(onConfirm) {
    this._pendingAbandonAction = typeof onConfirm === 'function' ? onConfirm : null;
    this.setData({ showAbandonModal: true });
  },

  /**
   * 取消放弃，继续记账
   */
  onCancelAbandon() {
    this._pendingAbandonAction = null;
    this.setData({ showAbandonModal: false });
    if (!isTabPage) {
      this.scheduleRearmBackGuard();
    }
  },

  /**
   * 确认放弃未保存记录
   */
  onConfirmAbandon() {
    this.clearRearmBackGuardTimer();
    const action = this._pendingAbandonAction;
    this._pendingAbandonAction = null;
    this.setData({ showAbandonModal: false });
    if (typeof action === 'function') {
      action();
    }
  },

  syncTabBarForStep() {
    if (!isTabPage) {
      this.syncBackGuard();
      return;
    }
    if (typeof this.getTabBar !== 'function') return;
    const tabBar = this.getTabBar();
    if (tabBar) tabBar.setData({ selected: 2, modalHidden: this.data.entryStep === 'form' || this.data.isEdit || this.data.categoryReturnToForm });
  },

  clearRearmBackGuardTimer() {
    if (this._rearmBackGuardTimer) {
      clearTimeout(this._rearmBackGuardTimer);
      this._rearmBackGuardTimer = null;
    }
  },

  clearAfterBackGuardTimer() {
    if (this._afterBackGuardTimer) {
      clearTimeout(this._afterBackGuardTimer);
      this._afterBackGuardTimer = null;
    }
    this._flushAfterBackGuardClose = null;
  },

  disableBackGuard() {
    this.clearRearmBackGuardTimer();
    this.clearAfterBackGuardTimer();
    this._pageContainerClosing = false;
    if (this.data.backGuardActive) {
      this.setData({ backGuardActive: false });
    }
  },

  onAfterPageContainerLeave() {
    this._pageContainerClosing = false;
    const flush = this._flushAfterBackGuardClose;
    if (typeof flush === 'function') {
      this._flushAfterBackGuardClose = null;
      if (this._afterBackGuardTimer) {
        clearTimeout(this._afterBackGuardTimer);
        this._afterBackGuardTimer = null;
      }
      setTimeout(() => flush(), 16);
    }
  },

  runAfterBackGuardClosed(fn) {
    if (typeof fn !== 'function') return;
    if (isTabPage || (!this.data.backGuardActive && !this._pageContainerClosing)) {
      fn();
      return;
    }
    this.clearAfterBackGuardTimer();
    this._pageContainerClosing = true;
    let done = false;
    const runOnce = () => {
      if (done) return;
      done = true;
      this.clearAfterBackGuardTimer();
      this._pageContainerClosing = false;
      fn();
    };
    this._flushAfterBackGuardClose = runOnce;
    if (this.data.backGuardActive) {
      this.setData({ backGuardActive: false });
    }
    this._afterBackGuardTimer = setTimeout(runOnce, 180);
  },

  syncBackGuard() {
    if (isTabPage) return;
    const shouldGuard = !this._leaving && !this.data.isSaving && this.hasUnsavedDraft();
    if (shouldGuard && !this.data.backGuardActive) {
      this.setData({ backGuardActive: true });
    } else if (!shouldGuard && this.data.backGuardActive) {
      this.disableBackGuard();
    }
  },

  scheduleRearmBackGuard() {
    if (isTabPage) return;
    this.clearRearmBackGuardTimer();
    this._rearmBackGuardTimer = setTimeout(() => {
      this._rearmBackGuardTimer = null;
      this.syncBackGuard();
    }, 60);
  },

  onBeforePageContainerLeave() {
    this.clearRearmBackGuardTimer();
    if (this.data.backGuardActive) {
      this._pageContainerClosing = true;
      this.setData({ backGuardActive: false });
    }
    if (this._leaving || this.data.isSaving) return;
    if (this.data.showAbandonModal) {
      this.onCancelAbandon();
      return;
    }
    if (this.data.isEdit && this.data.entryStep === 'category' && this.data.categoryReturnToForm) {
      this.setData({ entryStep: 'form', categoryReturnToForm: false });
      this.syncTabBarForStep();
      this.scheduleRearmBackGuard();
      return;
    }
    if (this.hasUnsavedDraft()) {
      this.showAbandonConfirm(() => this.navigateAfterExit());
    }
  },

  normalizeAmountCents(amountStr) {
    const raw = String(amountStr == null ? '' : amountStr).trim();
    if (!raw || raw.endsWith('.')) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return null;
    return Math.round(parsed * 100);
  },

  buildEditDraftSnapshot() {
    const {
      recordType,
      selectedCategory,
      amountStr,
      selectedAccountId,
      selectedAccount,
      fromAccountId,
      fromAccount,
      toAccountId,
      toAccount,
      date,
      note,
      receiptImage,
      selectedTagIds,
    } = this.data;
    const normalizedType = recordType === 'transfer' ? 'transfer' : (recordType === 'income' ? 'income' : 'expense');
    const normalizedTagIds = Array.from(
      new Set((Array.isArray(selectedTagIds) ? selectedTagIds : []).map((id) => String(id || '').trim()).filter(Boolean))
    ).sort();

    return {
      recordType: normalizedType,
      amountCents: this.normalizeAmountCents(amountStr),
      categoryId: normalizedType === 'transfer' ? '' : String((selectedCategory && selectedCategory.id) || '').trim(),
      categoryName: normalizedType === 'transfer' ? '' : String((selectedCategory && selectedCategory.name) || '').trim(),
      selectedAccountId: normalizedType === 'transfer' ? '' : String(selectedAccountId || '').trim(),
      selectedAccount: normalizedType === 'transfer' ? '' : String(selectedAccount || '').trim(),
      fromAccountId: normalizedType === 'transfer' ? String(fromAccountId || '').trim() : '',
      fromAccount: normalizedType === 'transfer' ? String(fromAccount || '').trim() : '',
      toAccountId: normalizedType === 'transfer' ? String(toAccountId || '').trim() : '',
      toAccount: normalizedType === 'transfer' ? String(toAccount || '').trim() : '',
      date: String(date || '').trim(),
      note: String(note == null ? '' : note),
      receiptImage: String(receiptImage || '').trim(),
      tagIds: normalizedTagIds,
    };
  },

  isEditDraftDirty() {
    if (this.data.editLoading || this.data.editLoadError) return false;
    if (this.data.op) return true;
    const baseline = this._editBaselineSnapshot;
    if (!baseline) {
      return !!this._draftDirty;
    }
    const current = this.buildEditDraftSnapshot();
    if (current.recordType !== baseline.recordType) return true;
    if (current.amountCents === null || current.amountCents !== baseline.amountCents) return true;
    if (current.recordType !== 'transfer') {
      const sameCategory = baseline.categoryId
        ? current.categoryId === baseline.categoryId
        : (current.categoryId === '' && current.categoryName === baseline.categoryName);
      if (!sameCategory) return true;
      if (current.selectedAccountId !== baseline.selectedAccountId || current.selectedAccount !== baseline.selectedAccount) {
        return true;
      }
    } else if (
      current.fromAccountId !== baseline.fromAccountId ||
      current.fromAccount !== baseline.fromAccount ||
      current.toAccountId !== baseline.toAccountId ||
      current.toAccount !== baseline.toAccount
    ) {
      return true;
    }
    if (current.date !== baseline.date) return true;
    if (current.note !== baseline.note) return true;
    if (current.receiptImage !== baseline.receiptImage) return true;
    if (current.tagIds.length !== baseline.tagIds.length) return true;
    for (let i = 0; i < current.tagIds.length; i += 1) {
      if (current.tagIds[i] !== baseline.tagIds[i]) return true;
    }
    return false;
  },

  hasUnsavedDraft() {
    if (this.data.isEdit) {
      return this.isEditDraftDirty();
    }
    const hasSelectedTags = Array.isArray(this.data.selectedTagIds) && this.data.selectedTagIds.length > 0;
    return !!(this._draftDirty || this.data.amountStr !== '0' || this.data.op || this.data.note || this.data.receiptImage || hasSelectedTags);
  },


  /**
   * 数字键盘按键点击（支持 + - × ÷ 四则运算）
   */
  onKeyTap(e) {
    const key = e.currentTarget.dataset.key;
    this._draftDirty = true;

    if (key === '+' || key === '-' || key === '×' || key === '÷' || key === '*' || key === '/') {
      const normalizedOp = key === '*' ? '×' : (key === '/' ? '÷' : key);
      this.handleOperator(normalizedOp);
      return;
    }

    let current = this.data.amountStr;

    // 小数点逻辑
    if (key === '.') {
      if (current.includes('.')) return;
      current = current + '.';
      this.setData({ amountStr: current });
      this.syncBackGuard();
      return;
    }

    // 限制两位小数
    if (current.includes('.')) {
      const parts = current.split('.');
      if (parts[1] && parts[1].length >= 2) return;
    }

    // 长度限制
    if (current.replace('.', '').length >= 9) return;

    // 前导零替换
    if (current === '0') {
      current = key;
    } else {
      current = current + key;
    }

    this.setData({ amountStr: current });
    this.updateFormulaResult(current);
    this.syncBackGuard();
  },

  /**
   * 处理四则运算逻辑
   */
  handleOperator(newOp) {
    const currentVal = parseFloat(this.data.amountStr) || 0;

    let acc = this.data.acc;
    if (this.data.op) {
      // 若尚未输入第二个数且仅切换运算符，直接替换运算符
      if (this.data.amountStr === '0' && (newOp === '×' || newOp === '÷' || this.data.op === '×' || this.data.op === '÷')) {
        this.setData({
          op: newOp,
          formulaPreview: `${this.formatNumber(acc)} ${newOp} `,
          formulaResult: `= ${this.formatNumber(acc)}`,
        });
        return;
      }
      acc = this.compute(acc, this.data.op, currentVal);
    } else {
      acc = currentVal;
    }

    this.setData({
      acc,
      op: newOp,
      amountStr: '0',
      formulaPreview: `${this.formatNumber(acc)} ${newOp} `,
      formulaResult: `= ${this.formatNumber(acc)}`,
    });
  },

  /**
   * 实时计算当前表达式结果预览
   */
  updateFormulaResult(currentAmountStr) {
    if (!this.data.op) return;

    const currentVal = parseFloat(currentAmountStr) || 0;
    if (this.data.op === '÷' && currentVal === 0) {
      this.setData({ formulaResult: '' });
      return;
    }
    const total = this.compute(this.data.acc, this.data.op, currentVal);

    this.setData({
      formulaResult: `= ${this.formatNumber(total)}`,
    });
  },

  /**
   * 精度安全的四则运算（+ - × ÷）
   */
  compute(a, op, b) {
    let result = b;
    if (op === '+') {
      result = (Math.round(a * 100) + Math.round(b * 100)) / 100;
    } else if (op === '-') {
      result = (Math.round(a * 100) - Math.round(b * 100)) / 100;
    } else if (op === '×' || op === '*') {
      result = Math.round(a * b * 100) / 100;
    } else if (op === '÷' || op === '/') {
      if (!b) {
        if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
          wx.showToast({ title: '除数不能为 0', icon: 'none' });
        }
        return a;
      }
      result = Math.round((a / b) * 100) / 100;
    }
    if (!Number.isFinite(result)) return 0;
    return Math.max(0, result);
  },

  /**
   * 点击专用等号键：仅结算表达式，不直接提交
   */
  onEqualsTap() {
    if (!this.data.op) return;
    const currentVal = parseFloat(this.data.amountStr) || 0;
    const total = this.compute(this.data.acc, this.data.op, currentVal);
    this.setData({
      amountStr: this.formatNumber(total),
      acc: 0,
      op: null,
      formulaPreview: '',
      formulaResult: '',
    });
  },

  /**
   * 格式化数字，去除尾部无意义的 0
   */
  formatNumber(num) {
    const fixed = (Number(num) || 0).toFixed(2);
    return fixed.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  },

  /**
   * 退格删除键
   */
  onBackspace() {
    let current = this.data.amountStr;

    if (current.length <= 1) {
      current = '0';
    } else {
      current = current.slice(0, -1);
    }

    if (current !== this.data.amountStr) {
      this._draftDirty = true;
    }
    this.setData({ amountStr: current });
    this.updateFormulaResult(current);
    this.syncBackGuard();
  },

  /**
   * 长按清空金额
   */
  onClearAmount() {
    if (this.data.amountStr !== '0' || this.data.op) {
      this._draftDirty = true;
    }
    this.setData({
      amountStr: '0',
      acc: 0,
      op: null,
      formulaPreview: '',
      formulaResult: '',
    });
    this.syncBackGuard();
  },

  /**
   * 点击完成或等号
   */
  onDoneOrEquals() {

    // 如果处于运算中，先计算出结果
    if (this.data.op) {
      const currentVal = parseFloat(this.data.amountStr) || 0;
      const total = this.compute(this.data.acc, this.data.op, currentVal);

      this.setData({
        amountStr: this.formatNumber(total),
        acc: 0,
        op: null,
        formulaPreview: '',
        formulaResult: '',
      });
      return;
    }

    // 否则直接提交记录
    this.saveRecord({ continueAdding: false });
  },

  /**
   * 日期变更
   */
  onDateChange(e) {
    this._draftDirty = true;
    const date = e.detail.value;
    const rel = formatRelativeDate(date);
    this.setData({
      date,
      displayDate: rel,
      dateKeyLabel: rel.length > 3 ? date.slice(5) : rel,
    });
    this.syncBackGuard();
  },

  /**
   * 备注输入
   */
  onNoteInput(e) {
    this._draftDirty = true;
    this.setData({
      note: e.detail.value,
    });
    this.syncBackGuard();
  },

  /**
   * 清除备注
   */
  clearNote() {
    this._draftDirty = true;
    this.setData({ note: '' });
    this.syncBackGuard();
  },

  /**
   * 快捷追加常用备注
   */
  appendQuickNote(e) {
    this._draftDirty = true;
    const tag = e.currentTarget.dataset.text;
    const current = this.data.note.trim();
    const newNote = current ? `${current} ${tag}` : tag;
    this.setData({ note: newNote });
    this.syncBackGuard();
  },

  /**
   * 选择凭证图片
   */
  chooseReceiptImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        this._draftDirty = true;
        const tempPath = res.tempFiles[0].tempFilePath;
        this.setData({
          receiptImage: tempPath,
        });
        this.syncBackGuard();
      },
    });
  },

  /**
   * 预览凭证大图
   */
  previewReceipt() {
    if (!this.data.receiptImage) return;
    wx.previewImage({
      current: this.data.receiptImage,
      urls: [this.data.receiptImage],
    });
  },

  /**
   * 点击凭证图标：无图时直接选图，有图时打开凭证预览与管理弹窗（对标 BeeCount）
   */
  onReceiptBtnTap() {
    if (this.data.isSaving) return;
    if (!this.data.receiptImage) {
      this.chooseReceiptImage();
      return;
    }
    this.setData({ showReceiptModal: true });
  },

  closeReceiptModal() {
    this.setData({ showReceiptModal: false });
  },

  /**
   * 移除凭证
   */
  removeReceipt() {
    this._draftDirty = true;
    this.setData({ receiptImage: '', showReceiptModal: false });
    this.syncBackGuard();
  },


  /**
   * 打开账户选择器弹窗
   */
  openAccountPicker(e) {
    if (this.data.recordType === 'transfer' && ['loading', 'error'].includes(this.data.transferAccountsState)) return;
    const target = e.currentTarget.dataset.target || 'normal';
    let current = this.data.selectedAccount;
    if (target === 'from') current = this.data.fromAccount;
    if (target === 'to') current = this.data.toAccount;

    this.setData({
      showAccountModal: true,
      pickingAccountTarget: target,
      currentPickedAccountName: current,
    });
  },

  closeAccountModal() {
    this.setData({ showAccountModal: false });
  },

  stopPropagation() {
    // 阻止点击冒泡
  },

  /**
   * 选中账户
   */
  onAccountSelected(e) {
    const account = e.currentTarget.dataset.account || {};
    const name = account.name || e.currentTarget.dataset.name;
    this._draftDirty = true;

    const resolvedIcon = resolveAccountIcon(
      account && (account.name || account.id || account.iconPath || account.icon)
        ? account
        : name,
      this.data.accountOptions
    );
    const target = this.data.pickingAccountTarget;
    if (target === 'from') {
      this.setData({
        fromAccount: name,
        fromAccountId: account.id || '',
        fromAccountScope: account.scope || '',
        fromAccountIcon: resolvedIcon,
        showAccountModal: false,
      });
    } else if (target === 'to') {
      this.setData({
        toAccount: name,
        toAccountId: account.id || '',
        toAccountScope: account.scope || '',
        toAccountIcon: resolvedIcon,
        showAccountModal: false,
      });
    } else {
      this.setData({
        selectedAccount: name,
        selectedAccountId: account.id || '',
        selectedAccountScope: account.scope || '',
        selectedAccountIcon: resolvedIcon,
        showAccountModal: false,
      });
    }
    this.syncBackGuard();
  },

  /**
   * 互换转出与转入账户
   */
  swapTransferAccounts() {
    if (this.data.transferAccountsState === 'loading' || this.data.transferAccountsState === 'error') return;
    this._draftDirty = true;
    const { fromAccount, toAccount, fromAccountId, toAccountId, fromAccountScope, toAccountScope, fromAccountIcon, toAccountIcon, accountOptions } = this.data;
    this.setData({
      fromAccount: toAccount,
      toAccount: fromAccount,
      fromAccountId: toAccountId,
      toAccountId: fromAccountId,
      fromAccountScope: toAccountScope || '',
      toAccountScope: fromAccountScope || '',
      fromAccountIcon: toAccountIcon || resolveAccountIcon({ id: toAccountId, name: toAccount }, accountOptions),
      toAccountIcon: fromAccountIcon || resolveAccountIcon({ id: fromAccountId, name: fromAccount }, accountOptions),
    });
  },

  /**
   * 保存并继续记一笔
   */
  saveAndContinue() {
    this.saveRecord({ continueAdding: true });
  },

  /**
   * 快捷提交完成
   */
  submitRecord() {
    if (this.data.op) {
      const currentVal = parseFloat(this.data.amountStr) || 0;
      const total = this.compute(this.data.acc, this.data.op, currentVal);
      this.setData({
        amountStr: this.formatNumber(total),
        acc: 0,
        op: null,
        formulaPreview: '',
        formulaResult: '',
      });
    }
    this.saveRecord({ continueAdding: false });
  },

  /**
   * 核心保存逻辑
   */
  async saveRecord({ continueAdding = false } = {}) {
    if (this.data.isSaving || this._leaving) return;
    if (this.data.recordType === 'transfer' && ['loading', 'error'].includes(this.data.transferAccountsState)) return;

    // 1. 金额计算与校验
    let amount = parseFloat(this.data.amountStr);
    if (this.data.op) {
      amount = this.compute(this.data.acc, this.data.op, amount);
    }

    if (!amount || isNaN(amount) || amount <= 0) {
      wx.showToast({ title: '请输入有效金额', icon: 'none' });
      return;
    }

    amount = Number(amount.toFixed(2));

    // 2. 账本有效性判断
    let ledgerId = this.data.ledgerId;
    if (!ledgerId) {
      const current = app.globalData.currentLedger;
      if (current && current._id) {
        ledgerId = current._id;
        this.setData({ ledgerId });
      } else {
        wx.showToast({ title: '账本未就绪，请稍后', icon: 'none' });
        return;
      }
    }

    // 3. 转账模式账户校验
    if (this.data.recordType === 'transfer') {
      if (!this.data.fromAccountId || !this.data.toAccountId) {
        wx.showToast({ title: '请选择转出和转入账户', icon: 'none' });
        return;
      }
      if (this.data.fromAccountId === this.data.toAccountId) {
        wx.showToast({ title: '转出和转入账户不能相同', icon: 'none' });
        return;
      }
    }

    this.setData({ isSaving: true });
    const loadingToken = showOverlay(this, '正在保存…');

    try {
      // 4. 若有本地凭证图片，先上传至云存储
      let attachmentUrl = this.data.receiptImage;
      if (attachmentUrl && (attachmentUrl.startsWith('wxfile://') || attachmentUrl.startsWith('http://tmp'))) {
        try {
          const ext = attachmentUrl.split('.').pop() || 'jpg';
          const cloudPath = `receipts/${ledgerId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
          const uploadRes = await wx.cloud.uploadFile({
            cloudPath,
            filePath: attachmentUrl,
          });
          attachmentUrl = uploadRes.fileID;
        } catch (uploadErr) {
          console.warn('[Editor] Receipt upload failed:', uploadErr);
          // 上传失败不阻断记账
        }
      }

      // 5. 构造 Payload
      const {
        recordType, selectedCategory, selectedAccount, selectedAccountId, selectedAccountScope,
        fromAccount, toAccount, fromAccountId, toAccountId, fromAccountScope, toAccountScope,
        date, time, note,
      } = this.data;

      if (recordType === 'transfer') {
        const payload = {
          ledgerId,
          type: 'transfer',
          amount,
          accountId: fromAccountId,
          accountScope: fromAccountScope || '',
          account: fromAccount,
          toAccountId,
          toAccountScope: toAccountScope || '',
          toAccount,
          categoryId: '',
          categoryName: '转账',
          categoryIcon: 'category-repayment',
          note,
          date,
          time,
          attachmentUrl,
          tagIds: this.data.selectedTagIds,
        };

        if (this.data.isEdit) {
          await callCloud('record/update', {
            ...payload,
            recordId: this.data.recordId,
            syncVersion: this.data.syncVersion,
          }, { showError: false });
        } else {
          await callCloud('record/create', payload, { showError: false });
        }
      } else {
        // 普通收入或支出
        const payload = {
          ledgerId,
          type: recordType,
          amount,
          categoryId: selectedCategory.id || '',
          categoryName: selectedCategory.name || '其他',
          categoryIcon: selectedCategory.icon || 'price-tag-3-line',
          account: selectedAccount || '',
          accountId: selectedAccountId,
          accountScope: selectedAccountScope || '',
          note,
          date,
          time,
          attachmentUrl,
          tagIds: this.data.selectedTagIds || [],
        };

        if (this.data.isEdit) {
          await callCloud('record/update', {
            ...payload,
            recordId: this.data.recordId,
            syncVersion: this.data.syncVersion,
          }, { showError: false });
        } else {
          await callCloud('record/create', payload, { showError: false });
        }
      }

      app.invalidateDashboardCache(ledgerId);
      if (typeof app.invalidateDomain === 'function') {
        app.invalidateDomain('asset', ledgerId);
      }
      hideOverlay(this, loadingToken);

      if (continueAdding) {
        wx.showToast({ title: '已保存', icon: 'success' });
        this._draftDirty = false;
        this._editBaselineSnapshot = null;
        // 重置金额、运算符和备注，保持当前分类与账户，以便快速记下一笔
        // 同时清除编辑模式标记，确保下一笔走 create 而非 update
        const { tagOptions } = this.updateTagSelectionState(this.data.tagOptions, []);
        this.setData({
          isEdit: false,
          recordId: '',
          syncVersion: 1,
          amountStr: '0',
          acc: 0,
          op: null,
          formulaPreview: '',
          formulaResult: '',
          note: '',
          receiptImage: '',
          selectedTagIds: [],
          selectedTags: [],
          tagOptions,
          isSaving: false,
        });
        this.syncBackGuard();
      } else {
        wx.showToast({ title: '保存成功', icon: 'success' });
        this._savedForExit = true;
        this.navigateAfterExit();
      }
    } catch (err) {
      hideOverlay(this, loadingToken);
      this.setData({ isSaving: false });
      this.syncBackGuard();
      console.error('[Editor] saveRecord error:', err);
      wx.showToast({
        title: err.message || '保存失败，请重试',
        icon: 'none',
        duration: 2500,
      });
    }
  },
};
}

module.exports = { createRecordEditorPage };
