// miniprogram/pkg-record/record/detail.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatRelativeDate } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const { ACCOUNT_TYPES, accountTypeKey } = require('../../utils/account-types');
const { readMigratedStorage } = require('../../utils/storage-migration');

const ACCOUNT_ICONS = {
  微信: '/icons/account/wechat.svg',
  微信支付: '/icons/account/wechat.svg',
  微信钱包: '/icons/account/wechat.svg',
  支付宝: '/icons/account/alipay.svg',
  银行卡: '/icons/account/bank_card.svg',
  储蓄卡: '/icons/account/bank_card.svg',
  信用卡: '/icons/account/credit_card.svg',
  现金: '/icons/account/cash.svg',
};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 本地隐私设置读取：在测试/异常环境下不能让页面初始化失败。 */
function readPrivacySetting() {
  try { return !!readMigratedStorage('hideAmounts'); } catch (_) { return false; }
}

/** 时间拆成主行（完整日期时间）与次行（相对日期 + 星期），避免右对齐长串折行把括号拆开。 */
function buildDateLines(date, time, relDate) {
  const primary = `${date || ''} ${time || ''}`.trim();
  const parts = String(date || '').split('-');
  let secondary = relDate || '';
  if (parts.length === 3) {
    const parsed = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (!Number.isNaN(parsed.getTime())) {
      const monthDay = `${parsed.getMonth() + 1}月${parsed.getDate()}日`;
      const weekday = WEEKDAYS[parsed.getDay()];
      secondary = relDate && /今天|昨天|前天/.test(relDate)
        ? `${relDate} · ${monthDay} · ${weekday}`
        : `${relDate || monthDay} · ${weekday}`;
    }
  }
  return { primary, secondary };
}

Page({
  data: {
    recordId: '',
    ledgerId: '',
    ledgerName: '',
    record: null,
    loading: true,
    loadError: '',
    refreshFailed: false,
    hideAmounts: false,
    amountRevealed: false,
    amountMasked: false,
    showDeleteModal: false,
    deletingLoading: false,
  },

  onLoad(options) {
    const recordId = options.id || options.recordId || '';
    const ledgerId = options.ledgerId || '';
    const hideAmounts = readPrivacySetting();
    this.setData({
      recordId,
      ledgerId,
      hideAmounts,
      amountMasked: hideAmounts && !this.data.amountRevealed,
    });

    if (recordId) {
      this.fetchRecordDetail(recordId);
    } else {
      this.setData({ loading: false });
    }
  },

  onShow() {
    // 隐私开关可能在资产页被改动；本页允许临时显示，不反向写全局设置。
    if (!this._amountRevealedLocally) {
      const hideAmounts = readPrivacySetting();
      if (hideAmounts !== this.data.hideAmounts) {
        this.setData({ hideAmounts, amountMasked: hideAmounts && !this.data.amountRevealed });
      }
    }
    // 从编辑页返回时自动更新数据；失败保留原记录（见 fetchRecordDetail）。
    if (this.data.recordId && !this.data.loading) {
      this.fetchRecordDetail(this.data.recordId, { silent: true });
    }
  },

  /**
   * 拉取账单详情。
   * silent 表示「从编辑页返回后的静默刷新」：这类失败只提示并保留原内容，
   * 绝不能把一次网络抖动渲染成「账单不存在或已被删除」。
   */
  async fetchRecordDetail(recordId, { silent = false } = {}) {
    if (!silent) this.setData({ loading: true, loadError: '' });

    try {
      const res = await callCloud('record/get', { recordId }, { showError: !silent });
      const record = res && res.record;

      if (!record) {
        this.setData({ record: null, loading: false, refreshFailed: false });
        return;
      }

      const meta = getCategoryMeta(record.categoryIcon || record.categoryName);
      const isTransfer =
        record.type === 'transfer' ||
        record.categoryName === '转账' ||
        (record.note && record.note.includes('转账:'));

      const accountMeta = record.accountMeta;
      const typeMeta = accountMeta && ACCOUNT_TYPES.find((type) => type.key === accountTypeKey(accountMeta));
      const accountIcon = (accountMeta && accountMeta.icon) || (typeMeta && typeMeta.icon) ||
        (!accountMeta && ACCOUNT_ICONS[record.account]) || '/icons/account/other_account.svg';
      const displayAccount = String(record.account || '').trim();
      const displayToAccount = String(record.toAccount || '').trim();
      const amountNum = Number(record.amount) || 0;
      const relDate = formatRelativeDate(record.date);
      const dateLines = buildDateLines(record.date, record.time, relDate);
      const fullDateTimeStr = dateLines.primary;

      // 后端在 res.ledger.name 返回该账单真实所属账本；不可用当前账本名兜底冒充。
      const ledgerName = (res.ledger && res.ledger.name) ||
        res.ledgerName ||
        (app.globalData.currentLedger && app.globalData.currentLedger.name) ||
        '日常账本';

      // 共享账本展示后端已返回的家庭付款/消费/收入归属，不额外发请求。
      const isSharedLedger = Boolean(res.ledger && res.ledger.type === 'shared');
      let familySummary = '';
      if (isSharedLedger && !isTransfer) {
        if (record.type === 'income') {
          if (record.incomeOwnerName && record.incomeOwnerName !== '未指定') {
            familySummary = `收入归属：${record.incomeOwnerName}`;
          }
        } else if (record.familyDisplay) {
          const parts = [];
          if (record.familyDisplay.payerName) parts.push(`付款：${record.familyDisplay.payerName}`);
          if (record.familyDisplay.consumerName) parts.push(`归属：${record.familyDisplay.consumerName}`);
          familySummary = parts.join(' · ');
        }
      }

      // 权限字段来自顶层响应；老版云函数没有 canDelete 时用 canEdit 兜底（两者判定一致）。
      // 字段缺失时一律按「无权限」处理，避免先给按钮再被后端拒绝。
      const canEdit = res.canEdit === true;
      const canDelete = typeof res.canDelete === 'boolean' ? res.canDelete : canEdit;

      this.setData({
        loading: false,
        loadError: '',
        refreshFailed: false,
        ledgerName,
        record: {
          ...record,
          id: record._id || record.id || recordId,
          categoryIconPath: meta.iconPath || '/icons/category/category-other.svg',
          categoryColor: meta.color || '#FACB16',
          accountIcon,
          displayAccount,
          displayToAccount,
          familySummary,
          amountFormatted: formatAmount(amountNum, { showSymbol: false }),
          fullDateTimeStr,
          datePrimary: dateLines.primary,
          dateSecondary: dateLines.secondary,
          isTransfer,
          canEdit,
          canDelete,
        },
      });

      wx.setNavigationBarTitle({ title: '账单详情' });
    } catch (err) {
      console.error('[Detail] fetchRecordDetail error:', err);
      if (silent && this.data.record) {
        // 保留原记录，仅给出轻量可重试提示。
        this.setData({ loading: false, refreshFailed: true });
        return;
      }
      this.setData({
        record: null,
        loading: false,
        refreshFailed: false,
        loadError: (err && err.message) || '账单加载失败，请重试',
      });
    }
  },

  onRefreshTap() { this.fetchRecordDetail(this.data.recordId, { silent: true }); },
  onRetryLoad() { this.fetchRecordDetail(this.data.recordId); },

  onToggleAmountReveal() {
    const amountRevealed = !this.data.amountRevealed;
    this._amountRevealedLocally = amountRevealed;
    this.setData({
      amountRevealed,
      amountMasked: this.data.hideAmounts && !amountRevealed,
    });
  },

  /** 复制账单备注文本 */
  onCopyNote() {
    const note = this.data.record && this.data.record.note;
    if (!note || typeof wx === 'undefined' || typeof wx.setClipboardData !== 'function') return;
    wx.setClipboardData({
      data: String(note),
      success: () => {
        if (typeof wx.showToast === 'function') {
          wx.showToast({ title: '已复制备注', icon: 'none', duration: 1500 });
        }
      },
    });
  },

  /** 查看凭证大图 */
  previewReceipt() {
    const url = this.data.record && this.data.record.attachmentUrl;
    if (!url) return;
    wx.previewImage({ current: url, urls: [url] });
  },

  previewMemberAvatar() {
    const url = this.data.record && this.data.record.memberAvatar;
    if (!url) return;
    wx.previewImage({ current: url, urls: [url] });
  },

  /** 跳转前往编辑页 */
  onEditTap() {
    const record = this.data.record;
    if (!record || record.canEdit !== true) return;

    const ledgerId = record.ledgerId || this.data.ledgerId;
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    const rootRoute = pages[0] && pages[0].route ? `/${pages[0].route.replace(/^\//, '')}` : '';
    const tabBarRoots = ['/pages/index/index', '/pages/analytics/analytics', '/pages/account/account', '/pages/mine/mine'];
    const returnTab = tabBarRoots.includes(rootRoute)
      ? rootRoute
      : (tabBarRoots.includes(app.globalData.previousTabPath) ? app.globalData.previousTabPath : '/pages/index/index');
    app.globalData.previousTabPath = returnTab;
    app.globalData.pendingRecordContext = {
      id: record.id, ledgerId,
      returnTab,
      returnUrl: `/pkg-record/record/detail?id=${encodeURIComponent(record.id)}&ledgerId=${encodeURIComponent(ledgerId)}`,
    };
    wx.switchTab({ url: '/pages/record/editor' });
  },

  /** 触发删除账单确认 */
  onDeleteTap() {
    const record = this.data.record;
    if (!record || record.canDelete !== true) return;

    this.setData({ showDeleteModal: true, deletingLoading: false });
  },

  closeDeleteModal() {
    if (this.data.deletingLoading) return;
    this.setData({ showDeleteModal: false, deletingLoading: false });
  },

  /** 确认执行删除账单 */
  async confirmDeleteRecord() {
    const record = this.data.record;
    if (!record || this.data.deletingLoading || record.canDelete !== true) return;

    this.setData({ deletingLoading: true });
    try {
      await callCloud('record/delete', {
        recordId: record.id,
        syncVersion: record.syncVersion,
      });
      app.invalidateDashboardCache(record.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id));

      this.setData({ showDeleteModal: false, deletingLoading: false });
      wx.showToast({ title: '已删除', icon: 'success', duration: 1500 });
      this.notifyPreviousPageRefresh();

      setTimeout(() => { wx.navigateBack(); }, 500);
    } catch (err) {
      console.error('[Detail] deleteRecord error:', err);
      this.setData({ deletingLoading: false });
      wx.showToast({
        title: (err && err.message) || '删除失败，请重试',
        icon: 'none',
      });
    }
  },

  preventTouchMove() {},
  preventBubble() {},

  notifyPreviousPageRefresh() {
    try {
      const pages = getCurrentPages();
      if (pages.length >= 2) {
        const prevPage = pages[pages.length - 2];
        if (prevPage) {
          if (typeof prevPage.loadDashboardData === 'function') {
            prevPage.loadDashboardData(false);
          } else if (typeof prevPage.fetchRecords === 'function') {
            prevPage.fetchRecords({ silent: true });
          } else if (typeof prevPage.refreshData === 'function') {
            prevPage.refreshData();
          }
        }
      }
    } catch (e) {
      console.warn('[Detail] notifyPreviousPageRefresh error:', e);
    }
  },

  /** 返回上一页；作为分享/深链首屏打开时兜底回首页，避免 navigateBack 无声失败。 */
  goBack() {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages.length > 1) wx.navigateBack();
    else if (wx.switchTab) wx.switchTab({ url: '/pages/index/index' });
  },
});
