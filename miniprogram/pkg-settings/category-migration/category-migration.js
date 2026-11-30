const app = getApp();
const { callCloud } = require('../../utils/cloud');
const { getCategoryIconPath } = require('../../utils/icons');
const {
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  runTabSwipeTransition,
  clearTabSwipeTimers,
} = require('../../utils/tab-swipe-helper');

Page({
  data: {
    appearance: {},
    appearanceVisible: true,
    type: 'expense', // 'expense' | 'income'
    ledgerId: '',
    ledgerName: '',
    isOwner: true,
    categories: [],

    // 选中项对象
    fromCategory: null,
    toCategory: null,

    // 底部弹层 Bottom Sheet
    showPicker: false,
    pickerTarget: 'from', // 'from' | 'to'
    pickerList: [],

    // 二次确认对话框
    confirmVisible: false,
    confirmContent: '',

    busy: false,
    tabSwipeThreshold: computeTabSwipeThreshold(),
    tabSwipeSignal: '',
  },

  onLoad() {
    this._unsubLoginReady = app.whenLoginReady((d) => {
      const l = (d && d.currentLedger) || app.globalData.currentLedger;
      if (l) {
        const openid = (d && d.openid) || (app.globalData && app.globalData.openid) || '';
        const ledgerId = l._id;
        const ledgerName = l.name || (l.type === 'shared' ? '共享账本' : '个人账本');
        const isOwner =
          !l.type ||
          l.type !== 'shared' ||
          l.role === 'owner' ||
          l.myRole === 'owner' ||
          Boolean(openid && l.ownerOpenid && l.ownerOpenid === openid);
        this.setData({ ledgerId, ledgerName, isOwner }, () => this.loadCategories());
      }
    });
  },

  onHide() {
    clearTabSwipeTimers(this);
  },

  onUnload() {
    this._unloaded = true;
    clearTabSwipeTimers(this);
  },

  async loadCategories() {
    const { ledgerId, type } = this.data;
    if (!ledgerId) return;

    try {
      const r = await callCloud('category/list', { ledgerId }, { showError: false });
      const raw = (r && r.categories) || [];
      const list = raw
        .filter((c) => c.type === type && !c.isOther)
        .map((c) => ({
          ...c,
          iconPath: c.iconPath || getCategoryIconPath(c.icon || c.name),
        }));

      // 如果当前选中的分类已不在列表中，进行重置
      let { fromCategory, toCategory } = this.data;
      if (fromCategory) {
        fromCategory = list.find((c) => c._id === fromCategory._id) || null;
      }
      if (toCategory) {
        toCategory = list.find((c) => c._id === toCategory._id) || null;
      }

      this.setData({
        categories: list,
        fromCategory,
        toCategory,
      });
    } catch (e) {
      wx.showToast({ title: '分类加载失败', icon: 'none' });
    }
  },

  changeType(e) {
    const newType = e.currentTarget.dataset.type;
    if (newType === this.data.type || this.data.busy) return;

    this.setData(
      {
        type: newType,
        fromCategory: null,
        toCategory: null,
        showPicker: false,
      },
      () => this.loadCategories()
    );
  },

  onTabSwipeThresholdReach() {
    triggerTabSwipeThresholdHaptic();
  },

  onTabSwipeSwitch(payload = {}) {
    if (this.data.showPicker || this.data.confirmVisible || this.data.busy) {
      return;
    }
    const TYPES = ['expense', 'income'];
    const nextType = TYPES[Number(payload.toIndex)];
    if (!nextType || nextType === this.data.type) return;
    const animated = Boolean(
      payload.animated && this.data.appearance && this.data.appearance.animationEnabled
    );
    runTabSwipeTransition(this, {
      direction: payload.direction,
      animated,
      applySwitch: () => {
        this.changeType({ currentTarget: { dataset: { type: nextType } } });
      },
    });
  },

  openPicker(e) {
    if (!this.data.isOwner) { wx.showToast({ title: "仅账本创建者可执行分类迁移", icon: "none" }); return; }
    if (this.data.busy) return;
    const target = e.currentTarget.dataset.target;
    if (target === 'to' && !this.data.fromCategory) {
      wx.showToast({ title: '请先选择来源分类', icon: 'none' });
      return;
    }

    const { categories, fromCategory, toCategory } = this.data;
    const pickerList = categories.map((cat) => {
      const isFrom = fromCategory && cat._id === fromCategory._id;
      const isTo = toCategory && cat._id === toCategory._id;
      const isTargetMode = target === 'to';

      return {
        ...cat,
        disabled: isTargetMode && isFrom, // 目标选择时禁用来源分类
        selected: isTargetMode ? isTo : isFrom,
      };
    });

    this.setData({
      pickerTarget: target,
      pickerList,
      showPicker: true,
    });
  },

  closePicker() {
    this.setData({ showPicker: false });
  },

  preventTouchMove() {},
  preventTap() {},

  onSelectCategoryItem(e) {
    const item = e.currentTarget.dataset.item;
    if (!item || item.disabled) return;

    const { pickerTarget, fromCategory, toCategory } = this.data;

    if (pickerTarget === 'from') {
      const newFrom = item;
      // 如果新选中的来源分类与现有目标分类相同，清空目标分类
      const newTo = toCategory && toCategory._id === newFrom._id ? null : toCategory;
      this.setData({
        fromCategory: newFrom,
        toCategory: newTo,
        showPicker: false,
      });
    } else {
      this.setData({
        toCategory: item,
        showPicker: false,
      });
    }
  },

  confirmMigration() {
    if (!this.data.isOwner) { wx.showToast({ title: "仅账本创建者可执行分类迁移", icon: "none" }); return; }
    const { fromCategory, toCategory, busy } = this.data;
    if (busy || !fromCategory || !toCategory) return;

    if (fromCategory._id === toCategory._id) {
      wx.showToast({ title: '来源和目标不能相同', icon: 'none' });
      return;
    }

    const count = fromCategory.transactionCount || 0;
    const content = `将「${fromCategory.name}」的记录迁移到「${toCategory.name}」，共 ${count} 笔？原分类不会被删除。`;

    this.setData({
      confirmContent: content,
      confirmVisible: true,
    });
  },

  onCancelMigration() {
    this.setData({ confirmVisible: false });
  },

  async onExecuteMigration() {
    const { fromCategory, toCategory, ledgerId, busy } = this.data;
    if (busy || !fromCategory || !toCategory || !ledgerId) return;

    this.setData({ busy: true });

    try {
      let total = 0;
      let more = true;

      while (more) {
        const r = await callCloud('category/migrate', {
          ledgerId,
          fromCategoryId: fromCategory._id,
          toCategoryId: toCategory._id,
        });
        total += (r && r.migrated) || 0;
        more = Boolean(r && r.hasMore);
      }

      try {
        wx.vibrateShort({ type: 'medium' });
      } catch (_) {}
      if (typeof app.invalidateDashboardCache === 'function') {
        app.invalidateDashboardCache(ledgerId);
      }
      wx.showToast({ title: `已成功迁移 ${total} 笔账单`, icon: 'none', duration: 1800 });
      this.setData({
        confirmVisible: false,
        fromCategory: null,
        toCategory: null,
      });
      await this.loadCategories();
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '迁移失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },
});
