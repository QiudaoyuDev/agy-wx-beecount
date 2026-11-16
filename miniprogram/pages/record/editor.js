// miniprogram/pages/record/editor.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_ACCOUNTS,
  getCategoryMeta,
} = require('../../utils/icons');
const { formatDate, formatRelativeDate } = require('../../utils/format');

// 账户选项定义及矢量 SVG 图标
const ACCOUNT_OPTIONS = [
  { name: '微信', iconPath: '/icons/account/wechat.svg' },
  { name: '支付宝', iconPath: '/icons/account/alipay.svg' },
  { name: '银行卡', iconPath: '/icons/account/bank_card.svg' },
  { name: '信用卡', iconPath: '/icons/account/credit_card.svg' },
  { name: '现金', iconPath: '/icons/account/cash.svg' },
];

function getAccountIcon(name) {
  const match = ACCOUNT_OPTIONS.find((a) => a.name === name);
  return match ? match.iconPath : '/icons/account/other_account.svg';
}

Page({
  data: {
    // 页面模式与 ID
    isEdit: false,
    recordId: '',
    syncVersion: 1,
    ledgerId: '',

    // 类型：支出 (expense) / 收入 (income) / 转账 (transfer)
    recordType: 'expense',

    // 分类
    categories: [],
    selectedCategory: {},

    // 金额与运算状态
    amountStr: '0',
    acc: 0,
    op: null, // '+' | '-' | null
    formulaPreview: '',
    formulaResult: '',

    // 辅助参数
    accounts: ['微信', '支付宝', '银行卡', '信用卡', '现金'],
    selectedAccount: '微信',
    selectedAccountIcon: '/icons/account/wechat.svg',
    fromAccount: '微信',
    toAccount: '银行卡',
    fromAccountIcon: '/icons/account/wechat.svg',
    toAccountIcon: '/icons/account/bank_card.svg',

    // 日期
    date: '', // YYYY-MM-DD
    time: '', // HH:mm:ss
    displayDate: '今天',
    dateKeyLabel: '今天',

    // 备注与凭证
    note: '',
    receiptImage: '',
    frequentNotes: ['餐饮', '水果', '打车', '超市', '零食', '房租', '发工资', '还款'],

    // 状态标识
    isSaving: false,
    showAccountModal: false,
    pickingAccountTarget: 'normal', // 'normal' | 'from' | 'to'
    currentPickedAccountName: '微信',
    accountOptions: ACCOUNT_OPTIONS,
  },

  onLoad(options) {
    console.log('[Editor] onLoad with options:', options);

    // 1. 初始化日期
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const initialType = options.type || 'expense';

    this.setData({
      date: todayStr,
      time: timeStr,
      displayDate: formatRelativeDate(todayStr),
      dateKeyLabel: '今天',
      recordType: initialType,
      selectedAccountIcon: getAccountIcon(this.data.selectedAccount),
      fromAccountIcon: getAccountIcon(this.data.fromAccount),
      toAccountIcon: getAccountIcon(this.data.toAccount),
    });

    // 2. 准备分类数据
    this.initCategories(initialType);

    // 3. 准备账本与编辑数据
    this.ensureLedgerAndLoad(options);
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    // 作为一级 Tab 切换到记账页时，若非编辑模式，确保日期和账本是最新状态
    if (!this.data.isEdit) {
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
          this.fetchCustomCategories(pendingLedgerId, this.data.recordType);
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
        this.fetchCustomCategories(newLedgerId, this.data.recordType);
      }
    }
  },

  /**
   * 重置记账表单为干净初始状态
   */
  resetForm() {
    const now = new Date();
    const todayStr = formatDate(now, 'YYYY-MM-DD');
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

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
      date: todayStr,
      time: timeStr,
      displayDate: formatRelativeDate(todayStr),
      dateKeyLabel: '今天',
      isSaving: false,
    });
  },

  /**
   * 确保用户登录与当前账本就绪
   */
  ensureLedgerAndLoad(options) {
    app.whenLoginReady((loginData) => {
      const currentLedger = app.globalData.currentLedger;
      const ledgerId = options.ledgerId || (currentLedger ? currentLedger._id : '');

      this.setData({ ledgerId });

      // 若云端有自定义分类，异步拉取并合并
      if (ledgerId) {
        this.fetchCustomCategories(ledgerId, this.data.recordType);
      }

      // 如果是编辑模式
      if (options.id) {
        this.loadRecordForEdit(options.id);
      }
    });
  },

  /**
   * 初始化分类列表
   */
  initCategories(type) {
    const list = type === 'income' ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
    const defaultSelected = list[0] || { name: '餐饮', iconPath: '/icons/category/category-food.svg', color: '#FF7D00' };

    this.setData({
      categories: list,
      selectedCategory: defaultSelected,
    });
  },

  /**
   * 异步拉取云端自定义分类
   */
  async fetchCustomCategories(ledgerId, type) {
    try {
      const res = await callCloud('category/list', { ledgerId }, { showError: false });
      if (res && Array.isArray(res.categories) && res.categories.length > 0) {
        const filtered = res.categories.filter((c) => c.type === type);
        if (filtered.length > 0) {
          const mapped = filtered.map((c) => {
            const meta = getCategoryMeta(c.icon || c.name);
            return {
              id: c._id,
              name: c.name,
              icon: c.icon || meta.icon,
              iconPath: meta.iconPath || '/icons/category/category-other.svg',
              color: meta.color || '#FACB16',
              type: c.type,
            };
          });

          // 保留当前选中的分类
          const currentName = this.data.selectedCategory.name;
          const matched = mapped.find((item) => item.name === currentName);

          this.setData({
            categories: mapped,
            selectedCategory: matched || mapped[0],
          });
        }
      }
    } catch (e) {
      console.warn('[Editor] fetchCustomCategories failed, using defaults:', e);
    }
  },

  /**
   * 加载待编辑的记录数据
   */
  async loadRecordForEdit(recordId) {
    wx.showLoading({ title: '加载记录中...' });
    try {
      const res = await callCloud('record/get', { recordId }, { showError: true });
      const record = res.record;
      if (!record) {
        wx.hideLoading();
        wx.showToast({ title: '记录未找到', icon: 'none' });
        return;
      }

      const recType = record.type === 'income' ? 'income' : 'expense';
      this.initCategories(recType);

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

      this.setData({
        isEdit: true,
        recordId: record._id || recordId,
        syncVersion: record.syncVersion || 1,
        ledgerId: record.ledgerId || this.data.ledgerId,
        recordType: recType,
        selectedCategory,
        amountStr: String(record.amount || 0),
        selectedAccount: record.account || '微信',
        selectedAccountIcon: getAccountIcon(record.account || '微信'),
        date: dateStr,
        time: record.time || '',
        displayDate: formatRelativeDate(dateStr),
        dateKeyLabel: formatRelativeDate(dateStr),
        note: record.note || '',
        receiptImage: record.attachmentUrl || '',
      });

      wx.setNavigationBarTitle({ title: '编辑账单' });
    } catch (err) {
      console.error('[Editor] loadRecordForEdit error:', err);
    } finally {
      wx.hideLoading();
    }
  },

  /**
   * 切换类型：支出 / 收入 / 转账
   */
  switchType(e) {
    const type = e.currentTarget.dataset.type;
    if (type === this.data.recordType) return;

    this.vibrate();

    this.setData({
      recordType: type,
    });

    if (type === 'expense' || type === 'income') {
      this.initCategories(type);
      if (this.data.ledgerId) {
        this.fetchCustomCategories(this.data.ledgerId, type);
      }
    }
  },

  /**
   * 选择分类
   */
  selectCategory(e) {
    const category = e.currentTarget.dataset.category;
    this.vibrate();
    this.setData({
      selectedCategory: category,
    });
  },

  /**
   * 轻触振动反馈
   */
  vibrate() {
    try {
      wx.vibrateShort({ type: 'light' });
    } catch (e) {
      // 忽略部分模拟器不支持
    }
  },

  /**
   * 数字键盘按键点击
   */
  onKeyTap(e) {
    const key = e.currentTarget.dataset.key;
    this.vibrate();

    if (key === '+' || key === '-') {
      this.handleOperator(key);
      return;
    }

    let current = this.data.amountStr;

    // 小数点逻辑
    if (key === '.') {
      if (current.includes('.')) return;
      current = current + '.';
      this.setData({ amountStr: current });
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
  },

  /**
   * 处理加减运算逻辑
   */
  handleOperator(newOp) {
    const currentVal = parseFloat(this.data.amountStr) || 0;

    let acc = this.data.acc;
    if (this.data.op) {
      // 链式计算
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
    const total = this.compute(this.data.acc, this.data.op, currentVal);

    this.setData({
      formulaResult: `= ${this.formatNumber(total)}`,
    });
  },

  /**
   * 精度安全的双精度四则运算
   */
  compute(a, op, b) {
    let result = b;
    if (op === '+') {
      result = (Math.round(a * 100) + Math.round(b * 100)) / 100;
    } else if (op === '-') {
      result = (Math.round(a * 100) - Math.round(b * 100)) / 100;
    }
    return Math.max(0, result);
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
    this.vibrate();
    let current = this.data.amountStr;

    if (current.length <= 1) {
      current = '0';
    } else {
      current = current.slice(0, -1);
    }

    this.setData({ amountStr: current });
    this.updateFormulaResult(current);
  },

  /**
   * 长按清空金额
   */
  onClearAmount() {
    this.vibrate();
    this.setData({
      amountStr: '0',
      acc: 0,
      op: null,
      formulaPreview: '',
      formulaResult: '',
    });
  },

  /**
   * 点击完成或等号
   */
  onDoneOrEquals() {
    this.vibrate();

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
    const date = e.detail.value;
    const rel = formatRelativeDate(date);
    this.setData({
      date,
      displayDate: rel,
      dateKeyLabel: rel.length > 3 ? date.slice(5) : rel,
    });
  },

  /**
   * 备注输入
   */
  onNoteInput(e) {
    this.setData({
      note: e.detail.value,
    });
  },

  /**
   * 清除备注
   */
  clearNote() {
    this.setData({ note: '' });
  },

  /**
   * 快捷追加常用备注
   */
  appendQuickNote(e) {
    this.vibrate();
    const tag = e.currentTarget.dataset.text;
    const current = this.data.note.trim();
    const newNote = current ? `${current} ${tag}` : tag;
    this.setData({ note: newNote });
  },

  /**
   * 选择凭证图片
   */
  chooseReceiptImage() {
    this.vibrate();
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const tempPath = res.tempFiles[0].tempFilePath;
        this.setData({
          receiptImage: tempPath,
        });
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
   * 移除凭证
   */
  removeReceipt() {
    this.vibrate();
    this.setData({ receiptImage: '' });
  },

  /**
   * 打开账户选择器弹窗
   */
  openAccountPicker(e) {
    this.vibrate();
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
    const name = e.currentTarget.dataset.name;
    this.vibrate();

    const target = this.data.pickingAccountTarget;
    if (target === 'from') {
      this.setData({
        fromAccount: name,
        fromAccountIcon: getAccountIcon(name),
        showAccountModal: false,
      });
    } else if (target === 'to') {
      this.setData({
        toAccount: name,
        toAccountIcon: getAccountIcon(name),
        showAccountModal: false,
      });
    } else {
      this.setData({
        selectedAccount: name,
        selectedAccountIcon: getAccountIcon(name),
        showAccountModal: false,
      });
    }
  },

  /**
   * 互换转出与转入账户
   */
  swapTransferAccounts() {
    this.vibrate();
    const { fromAccount, toAccount } = this.data;
    this.setData({
      fromAccount: toAccount,
      toAccount: fromAccount,
      fromAccountIcon: getAccountIcon(toAccount),
      toAccountIcon: getAccountIcon(fromAccount),
    });
  },

  /**
   * 保存并继续记一笔
   */
  saveAndContinue() {
    this.vibrate();
    this.saveRecord({ continueAdding: true });
  },

  /**
   * 快捷提交完成
   */
  submitRecord() {
    this.vibrate();
    if (this.data.op) {
      this.onDoneOrEquals();
      return;
    }
    this.saveRecord({ continueAdding: false });
  },

  /**
   * 核心保存逻辑
   */
  async saveRecord({ continueAdding = false } = {}) {
    if (this.data.isSaving) return;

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
      if (this.data.fromAccount === this.data.toAccount) {
        wx.showToast({ title: '转出和转入账户不能相同', icon: 'none' });
        return;
      }
    }

    this.setData({ isSaving: true });
    wx.showLoading({ title: '正在保存...', mask: true });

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
      const { recordType, selectedCategory, selectedAccount, fromAccount, toAccount, date, time, note } = this.data;

      if (recordType === 'transfer') {
        // 转账在收支域落地为：转出账户支出，附带转入账户说明
        const transferNote = note
          ? `${note} (转账: ${fromAccount} -> ${toAccount})`
          : `转账: ${fromAccount} -> ${toAccount}`;

        const payload = {
          ledgerId,
          type: 'expense',
          amount,
          categoryId: '',
          categoryName: '转账',
          categoryIcon: 'category-repayment',
          account: fromAccount,
          note: transferNote,
          date,
          time,
          attachmentUrl,
        };

        if (this.data.isEdit) {
          await callCloud('record/update', {
            ...payload,
            recordId: this.data.recordId,
            syncVersion: this.data.syncVersion,
          });
        } else {
          await callCloud('record/create', payload);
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
          account: selectedAccount,
          note,
          date,
          time,
          attachmentUrl,
        };

        if (this.data.isEdit) {
          await callCloud('record/update', {
            ...payload,
            recordId: this.data.recordId,
            syncVersion: this.data.syncVersion,
          });
        } else {
          await callCloud('record/create', payload);
        }
      }

      wx.hideLoading();

      if (continueAdding) {
        wx.showToast({ title: '已保存', icon: 'success' });
        // 重置金额、运算符和备注，保持当前分类与账户，以便快速记下一笔
        this.setData({
          amountStr: '0',
          acc: 0,
          op: null,
          formulaPreview: '',
          formulaResult: '',
          note: '',
          receiptImage: '',
          isSaving: false,
        });
      } else {
        wx.showToast({ title: '保存成功', icon: 'success' });
        this.resetForm();
        setTimeout(() => {
          const pages = getCurrentPages();
          if (pages.length > 1) {
            wx.navigateBack();
          } else {
            wx.switchTab({ url: '/pages/index/index' });
          }
        }, 400);
      }
    } catch (err) {
      wx.hideLoading();
      this.setData({ isSaving: false });
      console.error('[Editor] saveRecord error:', err);
      wx.showToast({
        title: err.message || '保存失败，请重试',
        icon: 'none',
        duration: 2500,
      });
    }
  },
});
