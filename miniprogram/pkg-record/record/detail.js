// miniprogram/pkg-record/record/detail.js
const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { formatAmount, formatRelativeDate } = require('../../utils/format');
const { getCategoryMeta } = require('../../utils/icons');
const { ACCOUNT_TYPES, accountTypeKey } = require('../../utils/account-types');
const { readMigratedStorage } = require('../../utils/storage-migration');
const { consumeRecordDetailPrefill } = require('../../utils/record-detail-nav');
const appearance = require('../../utils/appearance');
const {
  RECORD_POSTER_W,
  computeRecordPosterHeight,
  drawRecordPoster,
  loadRecordPosterLogo,
  buildRecordShareConfig,
  buildRecordTimelineConfig,
} = require('../utils/record-poster');
const { isShareAccessDeniedError } = require('../../utils/share');

const FATAL_DETAIL_ERROR_CODES = new Set([
  'RECORD_NOT_FOUND',
  'NO_LEDGER_ACCESS',
  'FORBIDDEN',
  'LEDGER_NOT_FOUND',
  'LEDGER_DELETED',
]);

function isFatalDetailError(err) {
  const code = String((err && err.code) || '').toUpperCase();
  return FATAL_DETAIL_ERROR_CODES.has(code);
}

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

/** 计算备注视觉字符长度（ASCII 算 0.5，全角/中文算 1），用于区分单行短备注与多行/可折叠长备注。 */
function getNoteVisualLength(text) {
  let len = 0;
  for (const ch of String(text || '')) {
    len += ch.charCodeAt(0) <= 0x7f ? 0.5 : 1;
  }
  return len;
}

/** 根据备注内容生成轻量展示元数据：无备注隐藏、短备注单行协同、多行/长备注紧凑展示并支持折叠。 */
function buildNoteLayout(note) {
  const noteDisplay = String(note == null ? '' : note).trim();
  if (!noteDisplay) {
    return { noteDisplay: '', isMultiline: false, collapsible: false };
  }
  const lines = noteDisplay.split(/\r?\n/);
  const visualLen = getNoteVisualLength(noteDisplay);
  const isMultiline = lines.length > 1 || visualLen > 14;
  const collapsible = lines.length > 2 || visualLen > 40;
  return { noteDisplay, isMultiline, collapsible };
}

/** 统一构建详情页票据视图模型（预填充与 record/get 返回共用）。 */
function buildDetailRecordView(record, {
  recordId = '',
  // isSharedLedger = false,
  canEdit = false,
  canDelete = false,
} = {}) {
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

  // 暂屏蔽明细页家庭归属展示
  // let familySummary = '';
  // if (isSharedLedger && !isTransfer) {
  //   if (record.type === 'income') {
  //     if (record.incomeOwnerName && record.incomeOwnerName !== '未指定') {
  //       familySummary = `收入归属：${record.incomeOwnerName}`;
  //     }
  //   } else if (record.familyDisplay) {
  //     const parts = [];
  //     if (record.familyDisplay.payerName) parts.push(`付款：${record.familyDisplay.payerName}`);
  //     if (record.familyDisplay.consumerName) parts.push(`归属：${record.familyDisplay.consumerName}`);
  //     familySummary = parts.join(' · ');
  //   }
  // }

  const resolvedRecordId = record._id || record.id || recordId;
  const noteLayout = buildNoteLayout(record.note);

  return {
    resolvedRecordId,
    noteLayout,
    view: {
      ...record,
      id: resolvedRecordId,
      categoryIconPath: meta.iconPath || '/icons/category/category-other.svg',
      categoryColor: meta.color || '#FACB16',
      accountIcon,
      displayAccount,
      displayToAccount,
      // familySummary,
      amountFormatted: formatAmount(amountNum, { showSymbol: false }),
      fullDateTimeStr,
      datePrimary: dateLines.primary,
      dateSecondary: dateLines.secondary,
      noteDisplay: noteLayout.noteDisplay,
      noteIsMultiline: noteLayout.isMultiline,
      noteCollapsible: noteLayout.collapsible,
      isTransfer,
      canEdit: Boolean(canEdit),
      canDelete: Boolean(canDelete),
    },
  };
}

Page({
  data: {
    recordId: '',
    ledgerId: '',
    ledgerName: '',
    record: null,
    loading: true,
    isPrefilled: false,
    permissionsReady: false,
    loadError: '',
    refreshFailed: false,
    hideAmounts: false,
    amountRevealed: false,
    amountMasked: false,
    noteExpanded: false,
    showDeleteModal: false,
    deletingLoading: false,
    showShareModal: false,
    generatingPoster: false,
    posterPreviewUrl: '',
    posterCanvasHeight: 920,
    hidePosterAmount: false,
    showShareGuide: false,
    shareGuideTitle: '',
    shareGuideContent: '',
    shareGuideConfirmText: '知道了',
    shareGuideShowCancel: false,
    shareGuideAction: '',
  },

  onLoad(options = {}) {
    this._unloaded = false;
    this._requestSeq = 0;
    this._fromShare = options.fromShare === '1';
    this.captureAccountDetailReturnHandoff();
    const recordId = options.id || options.recordId || '';
    const ledgerId = options.ledgerId || '';
    const hideAmounts = readPrivacySetting();
    const amountMasked = hideAmounts && !this.data.amountRevealed;

    const prefill = recordId ? consumeRecordDetailPrefill(app, recordId) : null;
    if (prefill && prefill.record) {
      const { resolvedRecordId, view } = buildDetailRecordView(prefill.record, {
        recordId,
        canEdit: false,
        canDelete: false,
      });
      this._loadedNoteRecordId = resolvedRecordId;
      this._skipNextOnShowRefresh = true;
      this.setData({
        recordId,
        ledgerId: ledgerId || prefill.ledgerId || '',
        ledgerName: prefill.ledgerName || '',
        hideAmounts,
        amountMasked,
        loading: false,
        isPrefilled: true,
        permissionsReady: false,
        loadError: '',
        refreshFailed: false,
        noteExpanded: false,
        record: view,
      });
      if (typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        wx.setNavigationBarTitle({ title: '账单详情' });
      }
      this.fetchRecordDetail(recordId, { silent: true, fromPrefill: true });
      return;
    }

    this.setData({
      recordId,
      ledgerId,
      hideAmounts,
      amountMasked,
      isPrefilled: false,
      permissionsReady: false,
    });

    if (recordId) {
      this._skipNextOnShowRefresh = true;
      this.fetchRecordDetail(recordId);
    } else {
      this.setData({ loading: false });
    }
  },

  onReady() {
    this.releaseAccountDetailReturnTransition();
  },

  onUnload() {
    this._unloaded = true;
    this._posterGenSeq = (this._posterGenSeq || 0) + 1;
    this.releaseAccountDetailReturnTransition();
  },

  captureAccountDetailReturnHandoff() {
    const pending = app && app.globalData && app.globalData.pendingAccountDetailReturn;
    this._detailReturnToken = pending && pending.token ? pending.token : '';
    if (pending && app && app.globalData) {
      app.globalData.pendingAccountDetailReturn = null;
    }
  },

  releaseAccountDetailReturnTransition() {
    const token = this._detailReturnToken || '';
    this._detailReturnToken = '';
    const host = app && app.globalData && app.globalData._accountDetailReturnHost;
    if (host && typeof host.clearDetailReturnTransition === 'function') {
      host.clearDetailReturnTransition(token ? { token } : {});
    }
  },

  onShow() {
    if (this.data.showShareGuide) this.setData({ showShareGuide: false });
    // 隐私开关可能在资产页被改动；本页允许临时显示，不反向写全局设置。
    const globalHide = readPrivacySetting();
    if (globalHide !== this.data.hideAmounts) {
      this._posterGenSeq = (this._posterGenSeq || 0) + 1;
      this.setData({
        hideAmounts: globalHide,
        amountMasked: this._amountRevealedLocally ? false : globalHide,
        hidePosterAmount: globalHide ? true : this.data.hidePosterAmount,
        posterPreviewUrl: '',
        showShareModal: false,
        generatingPoster: false,
      });
    }
    // 紧随 onLoad 触发的首次 onShow 不重复发起 record/get（预填充与非预填充均已在 onLoad 启动请求）。
    if (this._skipNextOnShowRefresh) {
      this._skipNextOnShowRefresh = false;
      return;
    }
    // 从编辑页返回时自动更新数据；失败保留原记录（见 fetchRecordDetail）。
    if (this.data.recordId && !this.data.loading) {
      this.fetchRecordDetail(this.data.recordId, { silent: true });
    }
  },

  /**
   * 拉取账单详情。
   * silent 表示「预填充后的后台校验」或「从编辑页返回后的静默刷新」：
   * - 网络抖动失败只提示并保留原内容，不放开未校验权限；
   * - 记录不存在或无权限访问时，必须 fail-closed 清空预填充内容。
   */
  async fetchRecordDetail(recordId, { silent = false, fromPrefill = false } = {}) {
    const seq = (this._requestSeq || 0) + 1;
    this._requestSeq = seq;
    if (!silent) this.setData({ loading: true, loadError: '' });

    try {
      const res = await callCloud('record/get', { recordId }, { showError: !silent });
      if (this._unloaded || seq !== this._requestSeq) return;
      const record = res && res.record;

      if (!record) {
        if (this._fromShare && typeof wx.switchTab === 'function') {
          wx.switchTab({ url: '/pages/index/index' });
          return;
        }
        this.setData({
          record: null,
          loading: false,
          isPrefilled: false,
          permissionsReady: false,
          refreshFailed: false,
        });
        return;
      }

      // 后端在 res.ledger.name 返回该账单真实所属账本；不可用当前账本名兜底冒充。
      const ledgerName = (res.ledger && res.ledger.name) ||
        res.ledgerName ||
        (app.globalData.currentLedger && app.globalData.currentLedger.name) ||
        '日常账本';

      // 权限字段来自顶层响应；老版云函数没有 canDelete 时用 canEdit 兜底（两者判定一致）。
      // 字段缺失时一律按「无权限」处理，避免先给按钮再被后端拒绝。
      const canEdit = res.canEdit === true;
      const canDelete = typeof res.canDelete === 'boolean' ? res.canDelete : canEdit;
      const { resolvedRecordId, noteLayout, view } = buildDetailRecordView(record, {
        recordId,
        canEdit,
        canDelete,
      });
      const isSameRecord = this._loadedNoteRecordId === resolvedRecordId;
      this._loadedNoteRecordId = resolvedRecordId;
      const noteExpanded = Boolean(silent && isSameRecord && noteLayout.collapsible && this.data.noteExpanded);

      this.setData({
        loading: false,
        isPrefilled: false,
        permissionsReady: true,
        loadError: '',
        refreshFailed: false,
        ledgerName,
        noteExpanded,
        record: view,
        posterPreviewUrl: '',
      });

      if (typeof wx !== 'undefined' && typeof wx.setNavigationBarTitle === 'function') {
        wx.setNavigationBarTitle({ title: '账单详情' });
      }
    } catch (err) {
      if (this._unloaded || seq !== this._requestSeq) return;
      console.error('[Detail] fetchRecordDetail error:', err);
      if (this._fromShare && (isFatalDetailError(err) || isShareAccessDeniedError(err)) && typeof wx.switchTab === 'function') {
        wx.switchTab({ url: '/pages/index/index' });
        return;
      }
      if (isFatalDetailError(err)) {
        this.setData({
          record: null,
          loading: false,
          isPrefilled: false,
          permissionsReady: false,
          refreshFailed: false,
          loadError: (err && err.message) || '账单不存在或无权查看',
        });
        return;
      }
      if (silent && this.data.record) {
        // 保留原记录，仅给出轻量可重试提示；预填充态保持 permissionsReady=false 直到校验成功。
        this.setData({
          loading: false,
          refreshFailed: true,
          permissionsReady: fromPrefill ? false : this.data.permissionsReady,
        });
        return;
      }
      this.setData({
        record: null,
        loading: false,
        isPrefilled: false,
        permissionsReady: false,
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

  /** 长备注展开/收起切换 */
  onToggleNoteExpand() {
    if (!(this.data.record && this.data.record.noteCollapsible)) return;
    this.setData({ noteExpanded: !this.data.noteExpanded });
  },

  /** 复制账单备注文本 */
  onCopyNote() {
    const note = this.data.record && this.data.record.note;
    if (!note || !String(note).trim() || typeof wx === 'undefined' || typeof wx.setClipboardData !== 'function') return;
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
    wx.navigateTo({
      url: '/pkg-record/record/editor',
      fail: () => { wx.switchTab({ url: '/pages/record/editor' }); },
    });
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

  isExportAmountHidden() {
    return readPrivacySetting() || !!this.data.hideAmounts || !!this.data.hidePosterAmount;
  },

  buildPosterSpec() {
    const record = this.data.record || {};
    const palette = appearance.getResolvedAppearance();
    return {
      categoryName: record.categoryName || '日常记账',
      type: record.type || 'expense',
      isTransfer: !!record.isTransfer,
      amountFormatted: record.amountFormatted || '0.00',
      datePrimary: record.datePrimary || record.date || '',
      displayAccount: record.displayAccount || '',
      displayToAccount: record.displayToAccount || '',
      ledgerName: this.data.ledgerName || '日常账本',
      memberName: record.memberName || '我',
      tags: Array.isArray(record.tags) ? record.tags : [],
      noteDisplay: record.noteDisplay || '',
      hidden: this.isExportAmountHidden(),
      primaryColor: palette.primaryColor,
      incomeColor: palette.incomeColor,
      expenseColor: palette.expenseColor,
    };
  },

  onShareTap() {
    if (!this.data.record || this.data.loading) return;
    const globalHide = readPrivacySetting() || !!this.data.hideAmounts;
    this.setData({
      hidePosterAmount: globalHide ? true : this.data.hidePosterAmount,
      showShareModal: true,
    });
    this.generateRecordPoster();
  },

  closeShareModal() {
    this._posterGenSeq = (this._posterGenSeq || 0) + 1;
    this.setData({ showShareModal: false, generatingPoster: false, showShareGuide: false });
  },

  onTogglePosterPrivacy(e) {
    if (readPrivacySetting() || this.data.hideAmounts) {
      if (typeof wx.showToast === 'function') {
        wx.showToast({ title: '全局金额隐藏已开启，海报已同步脱敏', icon: 'none' });
      }
      return;
    }
    const next = (e && e.detail && typeof e.detail.value === 'boolean')
      ? e.detail.value
      : !this.data.hidePosterAmount;
    if (next === this.data.hidePosterAmount) return;
    this._posterGenSeq = (this._posterGenSeq || 0) + 1;
    this.setData({ hidePosterAmount: next, posterPreviewUrl: '' }, () => {
      this.generateRecordPoster();
    });
  },

  generateRecordPoster() {
    if (!this.data.record || typeof wx.createSelectorQuery !== 'function' || typeof wx.canvasToTempFilePath !== 'function') return;
    const seq = this._posterGenSeq = (this._posterGenSeq || 0) + 1;
    const spec = this.buildPosterSpec();
    const canvasH = computeRecordPosterHeight(spec);
    const isCurrent = () => !this._unloaded && seq === this._posterGenSeq;
    this.setData({ generatingPoster: true, posterCanvasHeight: canvasH, posterPreviewUrl: '' }, () => {
      wx.createSelectorQuery()
        .select('#recordPosterCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (!isCurrent()) return;
          const canvas = res && res[0] && res[0].node;
          if (!canvas || typeof canvas.getContext !== 'function') {
            this.setData({ generatingPoster: false });
            return;
          }
          const ctx = canvas.getContext('2d');
          const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
          canvas.width = RECORD_POSTER_W * dpr;
          canvas.height = canvasH * dpr;
          ctx.scale(dpr, dpr);
          loadRecordPosterLogo(canvas, (logoImg) => {
            if (!isCurrent()) return;
            drawRecordPoster(ctx, spec, logoImg);
            wx.canvasToTempFilePath({
              canvas,
              x: 0, y: 0,
              width: RECORD_POSTER_W, height: canvasH,
              destWidth: RECORD_POSTER_W * 2, destHeight: canvasH * 2,
              success: (fileRes) => {
                if (!isCurrent()) return;
                this.setData({ generatingPoster: false, posterPreviewUrl: (fileRes && fileRes.tempFilePath) || '' });
              },
              fail: () => {
                if (!isCurrent()) return;
                this.setData({ generatingPoster: false });
                if (typeof wx.showToast === 'function') wx.showToast({ title: '海报生成失败，请重试', icon: 'none' });
              },
            });
          });
        });
    });
  },

  savePosterImage() {
    const filePath = this.data.posterPreviewUrl;
    if (!filePath || this.data.generatingPoster) return;
    if (typeof wx.saveImageToPhotosAlbum !== 'function') {
      wx.showToast({ title: '当前版本暂不支持保存图片', icon: 'none' });
      return;
    }
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => {
        this.setData({
          showShareGuide: true,
          shareGuideTitle: '票据海报已保存到相册',
          shareGuideContent: '打开微信聊天选择刚保存的海报图片即可发送给好友。',
          shareGuideConfirmText: '知道了',
          shareGuideShowCancel: false,
          shareGuideAction: '',
        });
      },
      fail: () => {
        this.setData({
          showShareGuide: true,
          shareGuideTitle: '需要相册权限',
          shareGuideContent: '请开启相册权限后，再保存票据海报图片。',
          shareGuideConfirmText: '去设置',
          shareGuideShowCancel: true,
          shareGuideAction: 'openSetting',
        });
      },
    });
  },

  closeShareGuide() { this.setData({ showShareGuide: false }); },
  onShareGuideConfirm() {
    const action = this.data.shareGuideAction;
    this.setData({ showShareGuide: false });
    if (action === 'openSetting' && typeof wx.openSetting === 'function') wx.openSetting();
  },

  onShareAppMessage() {
    return buildRecordShareConfig({
      recordId: this.data.recordId,
      ledgerId: (this.data.record && this.data.record.ledgerId) || this.data.ledgerId,
    });
  },

  onShareTimeline() {
    return buildRecordTimelineConfig();
  },
});
