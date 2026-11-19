// miniprogram/pages/record/detail.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatRelativeDate } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const { ACCOUNT_TYPES, accountTypeKey } = require('../../utils/account-types');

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

Page({
  data: {
    recordId: '',
    ledgerId: '',
    ledgerName: '',
    record: null,
    loading: true,
    showDeleteModal: false,
    deletingLoading: false,
  },

  onLoad(options) {
    console.log('[Detail] onLoad options:', options);
    const recordId = options.id || options.recordId || '';
    const ledgerId = options.ledgerId || '';

    this.setData({
      recordId,
      ledgerId,
    });

    if (recordId) {
      this.fetchRecordDetail(recordId);
    } else {
      this.setData({ loading: false });
    }
  },

  onShow() {
    // 从编辑页返回时自动更新数据
    if (this.data.recordId && !this.data.loading) {
      this.fetchRecordDetail(this.data.recordId, { silent: true });
    }
  },

  /**
   * 拉取账单详情
   */
  async fetchRecordDetail(recordId, { silent = false } = {}) {
    if (!silent) {
      this.setData({ loading: true });
    }

    try {
      const res = await callCloud('record/get', { recordId }, { showError: !silent });
      const record = res.record;

      if (!record) {
        this.setData({
          record: null,
          loading: false,
        });
        return;
      }

      // 计算元数据
      const meta = getCategoryMeta(record.categoryIcon || record.categoryName);
      const isTransfer =
        record.categoryName === '转账' ||
        (record.note && record.note.includes('转账:'));

      const accountMeta = record.accountMeta;
      const typeMeta = accountMeta && ACCOUNT_TYPES.find((type) => type.key === accountTypeKey(accountMeta));
      const accountIcon = (accountMeta && accountMeta.icon) || (typeMeta && typeMeta.icon) ||
        (!accountMeta && ACCOUNT_ICONS[record.account]) || '/icons/account/other_account.svg';
      const amountNum = Number(record.amount) || 0;
      const relDate = formatRelativeDate(record.date);
      const fullDateTimeStr = `${record.date} ${record.time || ''} (${relDate})`.trim();

      const ledgerName =
        res.ledgerName ||
        (app.globalData.currentLedger && app.globalData.currentLedger.name) ||
        '日常账本';

      this.setData({
        loading: false,
        ledgerName,
        record: {
          ...record,
          id: record._id || record.id || recordId,
          categoryIconPath: meta.iconPath || '/icons/category/category-other.svg',
          categoryColor: meta.color || '#FACB16',
          accountIcon,
          amountFormatted: formatAmount(amountNum, { showSymbol: false }),
          fullDateTimeStr,
          isTransfer,
        },
      });

      // 动态设置顶部标题
      wx.setNavigationBarTitle({
        title: `${record.categoryName || '账单'}详情`,
      });
    } catch (err) {
      console.error('[Detail] fetchRecordDetail error:', err);
      this.setData({
        record: null,
        loading: false,
      });
    }
  },

  /**
   * 查看凭证大图
   */
  previewReceipt() {
    const url = this.data.record && this.data.record.attachmentUrl;
    if (!url) return;
    wx.previewImage({
      current: url,
      urls: [url],
    });
  },

  previewMemberAvatar() {
    const url = this.data.record && this.data.record.memberAvatar;
    if (!url) return;
    wx.previewImage({ current: url, urls: [url] });
  },

  /**
   * 跳转前往编辑页
   */
  onEditTap() {
    const record = this.data.record;
    if (!record) return;

    const ledgerId = record.ledgerId || this.data.ledgerId;
    app.globalData.pendingRecordContext = {
      id: record.id, ledgerId,
      returnUrl: `/pages/record/detail?id=${encodeURIComponent(record.id)}&ledgerId=${encodeURIComponent(ledgerId)}`,
    };
    wx.switchTab({ url: '/pages/record/editor' });
  },

  /**
   * 触发删除账单确认：唤起悦记主题风自定义二次确认弹窗
   */
  onDeleteTap() {
    const record = this.data.record;
    if (!record) return;

    this.setData({
      showDeleteModal: true,
      deletingLoading: false,
    });
  },

  /**
   * 关闭自定义删除确认弹窗
   */
  closeDeleteModal() {
    if (this.data.deletingLoading) return;
    this.setData({
      showDeleteModal: false,
      deletingLoading: false,
    });
  },

  /**
   * 确认执行删除账单
   */
  async confirmDeleteRecord() {
    const record = this.data.record;
    if (!record || this.data.deletingLoading) return;

    this.setData({ deletingLoading: true });
    try {
      await callCloud('record/delete', {
        recordId: record.id,
        syncVersion: record.syncVersion,
      });
      app.invalidateDashboardCache(record.ledgerId || (app.globalData.currentLedger && app.globalData.currentLedger._id));

      this.setData({
        showDeleteModal: false,
        deletingLoading: false,
      });

      wx.showToast({ title: '已删除', icon: 'success', duration: 1500 });

      // 通知上一页更新数据
      this.notifyPreviousPageRefresh();

      setTimeout(() => {
        wx.navigateBack();
      }, 500);
    } catch (err) {
      console.error('[Detail] deleteRecord error:', err);
      this.setData({ deletingLoading: false });
      wx.showToast({
        title: (err && err.message) || '删除失败，请重试',
        icon: 'none',
      });
    }
  },

  /**
   * 阻止弹窗蒙层穿透
   */
  preventTouchMove() {},
  preventBubble() {},

  /**
   * 通知上级页面刷新数据
   */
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

  /**
   * 返回上一页
   */
  goBack() {
    wx.navigateBack();
  },
});
