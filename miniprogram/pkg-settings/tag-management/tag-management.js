const app = getApp();
const { callCloud } = require('../../utils/cloud');

const PRESET_COLORS = [
  '#FF5722', '#E91E63', '#9C27B0', '#673AB7', '#3F51B5',
  '#2196F3', '#03A9F4', '#00BCD4', '#009688', '#4CAF50',
  '#8BC34A', '#CDDC39', '#FFC107', '#FF9800', '#795548',
  '#607D8B', '#F44336', '#00E676', '#FF4081', '#536DFE'
];

function showOverlay(page, opts) {
  if (page && typeof page.$showLoading === 'function') {
    return page.$showLoading(opts);
  }
  const title = typeof opts === 'string' ? opts : (opts && opts.text) || '加载中…';
  if (typeof wx !== 'undefined' && typeof wx.showLoading === 'function') {
    wx.showLoading({ title, mask: true });
  }
  return '__wx_fallback__';
}

function hideOverlay(page, token) {
  if (token === undefined || token === null) return;
  if (page && typeof page.$hideLoading === 'function') {
    page.$hideLoading(token);
  } else if (typeof wx !== 'undefined' && typeof wx.hideLoading === 'function') {
    wx.hideLoading();
  }
}

function computeTagView(tags, activeTab) {
  const list = Array.isArray(tags) ? tags : [];
  const unusedCount = list.filter((t) => !(t && t.transactionCount > 0)).length;
  const displayTags = activeTab === 'unused'
    ? list.filter((t) => !(t && t.transactionCount > 0))
    : list;
  return { unusedCount, displayTags };
}

Page({
  data: {
    ledgerId: '',
    ledgerName: '',
    role: '',
    isOwner: false,
    activeTab: 'all', // 'all' | 'unused'
    tags: [],
    displayTags: [],
    unusedCount: 0,
    presetColors: PRESET_COLORS,
    loading: true,

    // 编辑/新建模态框
    showModal: false,
    keyboardHeight: 0,
    editing: false,
    editingId: '',
    name: '',
    color: '#FF9800',

    // 二次确认弹窗
    confirmDeleteVisible: false,
    confirmDeleteContent: '',
    pendingDeleteTag: null,

    confirmClearVisible: false,
    confirmGenerateVisible: false,
    actionBusy: false,
  },

  onLoad() {
    this._unsubLoginReady = app.whenLoginReady((d) => {
      const l = (d && d.currentLedger) || app.globalData.currentLedger;
      if (l) {
        const ledgerId = l._id;
        const ledgerName = l.name || (l.type === 'shared' ? '共享账本' : '个人账本');
        this.setData({ ledgerId, ledgerName }, () => this.load(ledgerId));
      }
    });
  },

  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    const { unusedCount, displayTags } = computeTagView(this.data.tags, tab);
    this.setData({
      activeTab: tab,
      unusedCount,
      displayTags,
    });
  },

  onNavBack() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.switchTab({ url: '/pages/index/index' });
    }
  },

  async load(ledgerId = this.data.ledgerId, options = {}) {
    if (!ledgerId) return;
    const silent = Boolean(options && options.silent);
    if (!silent) {
      this.setData({ loading: true });
    }
    try {
      const r = await callCloud('tag/list', { ledgerId }, { showError: false });
      const isOwner = r.role === 'owner';
      const tags = r.tags || [];
      const { unusedCount, displayTags } = computeTagView(tags, this.data.activeTab);
      this.setData({
        tags,
        displayTags,
        unusedCount,
        presetColors: (r.presetColors && r.presetColors.length) ? r.presetColors : PRESET_COLORS,
        role: r.role || '',
        isOwner,
        loading: false,
        loadError: false,
      });
    } catch (e) {
      this.setData({ loading: false, loadError: !this.data.tags.length });
      if (this.data.tags.length) wx.showToast({ title: '标签加载失败', icon: 'none' });
    }
  },

  promptGenerateDefaults() {
    if (!this.data.isOwner) { wx.showToast({ title: '仅账本创建者可管理标签', icon: 'none' }); return; }
    if (!this.data.tags.length) {
      this.generateDefaults();
    } else {
      this.setData({ confirmGenerateVisible: true });
    }
  },

  onCancelGenerateDefaults() {
    this.setData({ confirmGenerateVisible: false });
  },

  onConfirmGenerateDefaults() {
    this.setData({ confirmGenerateVisible: false });
    this.generateDefaults();
  },

  async generateDefaults() {
    let loadingToken = null;
    try {
      this.setData({ actionBusy: true });
      loadingToken = showOverlay(this, '正在生成…');
      const res = await callCloud('tag/generate-default', { ledgerId: this.data.ledgerId });
      hideOverlay(this, loadingToken);
      this.setData({ actionBusy: false });
      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
      this.load(this.data.ledgerId, { silent: true });
      const count = res.created || 0;
      try { wx.vibrateShort({ type: 'light' }); } catch (_) {}
      wx.showToast({
        title: count > 0 ? `已新增 ${count} 个预设标签` : '预设标签已全部存在',
        icon: 'none',
        duration: 1500,
      });
    } catch (e) {
      hideOverlay(this, loadingToken);
      this.setData({ actionBusy: false });
      wx.showToast({ title: e.message || '生成失败', icon: 'none' });
    }
  },

  openAdd() {
    if (!this.data.isOwner) { wx.showToast({ title: '仅账本创建者可新建标签', icon: 'none' }); return; }
    const randomIndex = Math.floor(Math.random() * this.data.presetColors.length);
    const randomColor = this.data.presetColors[randomIndex] || '#FF9800';
    this.setData({
      showModal: true,
      editing: false,
      editingId: '',
      name: '',
      color: randomColor,
    });
  },

  openEdit(e) {
    if (!this.data.isOwner) { wx.showToast({ title: '仅账本创建者可编辑标签', icon: 'none' }); return; }
    const item = e.currentTarget.dataset.item;
    if (!item) return;
    this.setData({
      showModal: true,
      editing: true,
      editingId: item._id,
      name: item.name,
      color: item.color || '#FF9800',
    });
  },

  closeModal() {
    this.setData({ showModal: false, keyboardHeight: 0 }); return;
    this.setData({ showModal: false });
  },

  noop() {},

  onSheetKeyboardHeightChange(e) {
    const raw = e && e.detail && Number(e.detail.height);
    const nextHeight = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
    if (nextHeight !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: nextHeight });
    }
  },
  onSheetInputBlur() {
    if (this.data.keyboardHeight) this.setData({ keyboardHeight: 0 });
  },
  inputName(e) {
    this.setData({ name: e.detail.value });
  },

  selectColor(e) {
    const color = e.currentTarget.dataset.color;
    if (color) {
      this.setData({ color });
    }
  },

  async save() {
    const name = (this.data.name || '').trim();
    if (!name) {
      wx.showToast({ title: '请输入标签名称', icon: 'none' });
      return;
    }
    if (name.length > 20) {
      wx.showToast({ title: '标签名称最多20字', icon: 'none' });
      return;
    }

    let loadingToken = null;
    try {
      loadingToken = showOverlay(this, '正在保存…');
      await callCloud('tag/save', {
        ledgerId: this.data.ledgerId,
        tagId: this.data.editingId || undefined,
        name,
        color: this.data.color,
      }, { showError: false });
      hideOverlay(this, loadingToken);
      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
      this.closeModal();
      this.load(this.data.ledgerId, { silent: true });
      try { wx.vibrateShort({ type: 'light' }); } catch (_) {}
      wx.showToast({ title: '保存成功', icon: 'none', duration: 1500 });
    } catch (e) {
      hideOverlay(this, loadingToken);
      const msg = e.code === 'TAG_NAME_EXISTS' || e.message === 'TAG_NAME_EXISTS'
        ? '标签名称已存在'
        : (e.message || '保存失败');
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  promptDelete(e) {
    this.remove(e);
  },

  remove(e) {
    if (!this.data.isOwner) { wx.showToast({ title: '仅账本创建者可删除标签', icon: 'none' }); return; }
    const item = e.currentTarget.dataset.item;
    if (!item) return;
    this.setData({
      confirmDeleteVisible: true,
      confirmDeleteContent: `确定删除标签「${item.name}」吗？若该标签已被账单关联则无法删除。`,
      pendingDeleteTag: item,
    });
  },

  onCancelDelete() {
    this.setData({
      confirmDeleteVisible: false,
      pendingDeleteTag: null,
    });
  },

  async onConfirmDelete() {
    const tag = this.data.pendingDeleteTag;
    if (!tag) return;

    this.setData({ actionBusy: true });
    try {
      await callCloud('tag/delete', {
        ledgerId: this.data.ledgerId,
        tagId: tag._id,
      }, { showError: false });
      this.setData({
        confirmDeleteVisible: false,
        pendingDeleteTag: null,
        actionBusy: false,
      });
      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
      this.load(this.data.ledgerId, { silent: true });
      try { wx.vibrateShort({ type: 'light' }); } catch (_) {}
      wx.showToast({ title: '已删除', icon: 'none', duration: 1500 });
    } catch (err) {
      this.setData({ actionBusy: false });
      const msg = err.code === 'TAG_IN_USE' || err.message === 'TAG_IN_USE'
        ? '该标签已被账单使用，不能删除'
        : (err.message || '删除失败');
      wx.showToast({ title: msg, icon: 'none' });
    }
  },

  confirmClearUnused() {
    this.setData({ confirmClearVisible: true });
  },

  onCancelClearUnused() {
    this.setData({ confirmClearVisible: false });
  },

  async onConfirmClearUnused() {
    this.setData({ actionBusy: true });
    try {
      const res = await callCloud('tag/clear-unused', {
        ledgerId: this.data.ledgerId,
      }, { showError: false });
      this.setData({
        confirmClearVisible: false,
        actionBusy: false,
      });
      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
      this.load(this.data.ledgerId, { silent: true });
      const count = res.cleared || 0;
      try { wx.vibrateShort({ type: 'light' }); } catch (_) {}
      wx.showToast({
        title: count > 0 ? `已清理 ${count} 个未用标签` : '暂无未引用的标签',
        icon: 'none',
        duration: 1500,
      });
    } catch (e) {
      this.setData({ actionBusy: false });
      wx.showToast({ title: e.message || '清理失败', icon: 'none' });
    }
  },
});
