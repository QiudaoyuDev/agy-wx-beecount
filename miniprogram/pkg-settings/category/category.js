/**
 * 蜜记 - 分类管理页面 (category.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { dataCache, STALE_TIMES } = require("../../utils/data-cache");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, BEE_LINE_ICONS, CATEGORY_FAMILY_LIST, getCategoryMeta } = require("../../utils/icons");

const PRESET_ICONS = BEE_LINE_ICONS.map(name => ({ name, path: `/icons/category/${name}.svg` }));

function showOverlay(page, opts) {
  if (page && typeof page.$showLoading === "function") {
    return page.$showLoading(opts);
  }
  const title = typeof opts === "string" ? opts : (opts && opts.text) || "加载中…";
  if (typeof wx !== "undefined" && typeof wx.showLoading === "function") {
    wx.showLoading({ title, mask: true });
  }
  return "__wx_fallback__";
}

function hideOverlay(page, token) {
  if (token === undefined || token === null) return;
  if (page && typeof page.$hideLoading === "function") {
    page.$hideLoading(token);
  } else if (typeof wx !== "undefined" && typeof wx.hideLoading === "function") {
    wx.hideLoading();
  }
}

Page({
  data: {
    loading: true,
    ledgerId: "",
    isOwner: true,
    activeTab: "expense", // 'expense' | 'income'

    // 分类列表
    expenseCategories: [],
    incomeCategories: [],
    displayList: [],

    // 模态弹窗
    showModal: false,
    isEditing: false,
    editingCategory: null,
    inputName: "",
    selectedIcon: "Shapes",
    selectedIconPath: "/icons/category/Shapes.svg",
    selectedColorFamily: "stone",
    colorFamilies: CATEGORY_FAMILY_LIST,
    presetIcons: PRESET_ICONS,

    // 删除确认弹层
    showDeleteConfirm: false,
    deleteBusy: false,

    // 安全区域与长按拖拽
    safeBottom: 0,
    isDragging: false,
    draggingIndex: -1,
  },

  onLoad(options = {}) {
    this._skipNextOnShow = true;
    if (options.type === "income") this.setData({ activeTab: "income" });
    this.initSafeArea();
    this.initLedgerAndLoad();
  },

  onShow() {
    if (this._skipNextOnShow) {
      this._skipNextOnShow = false;
      return;
    }
    if (this.data.ledgerId) {
      this.loadCategories(false, { allowCache: true });
    }
  },

  onHide() {
    if (this.data.reorderMode && this._hasReordered) {
      this._hasReordered = false;
      this.saveReorder();
    }
  },

  onUnload() {
    if (this.data.reorderMode && this._hasReordered) {
      this._hasReordered = false;
      this.saveReorder();
    }
  },

  onPullDownRefresh() {
    this.loadCategories(false).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initLedgerAndLoad() {
    app.whenLoginReady((loginData) => {
      const currentLedger = loginData.currentLedger || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ loading: false });
        return;
      }

      const ledgerId = currentLedger._id || "";
      const isOwner = !currentLedger.type || currentLedger.type !== "shared" || currentLedger.role === "owner" || currentLedger.myRole === "owner";

      this.setData({
        ledgerId,
        isOwner,
      });

      this.loadCategories(true, { allowCache: true });
    });
  },

  applyCloudCategories(cloudCategories) {
    let expenseList = cloudCategories.filter(c => c.type === "expense");
    let incomeList = cloudCategories.filter(c => c.type === "income");

    // 如果后端为空，使用预设保底
    if (expenseList.length === 0) {
      expenseList = DEFAULT_EXPENSE_CATEGORIES.map((c, idx) => ({
        _id: "def_exp_" + idx,
        name: c.name,
        icon: c.icon,
        emoji: c.emoji,
        color: c.color,
        type: "expense",
        transactionCount: 0,
        isSystem: true,
      }));
    } else {
      expenseList = expenseList.map(item => {
        const matched = DEFAULT_EXPENSE_CATEGORIES.find(d => d.icon === item.icon || d.name === item.name);
        return {
          ...item,
          emoji: item.emoji || (matched ? matched.emoji : "🏷️"),
          color: item.color || (matched ? matched.color : "#FF7D00"),
          transactionCount: item.transactionCount || 0,
        };
      });
    }

    if (incomeList.length === 0) {
      incomeList = DEFAULT_INCOME_CATEGORIES.map((c, idx) => ({
        _id: "def_inc_" + idx,
        name: c.name,
        icon: c.icon,
        emoji: c.emoji,
        color: c.color,
        type: "income",
        transactionCount: 0,
        isSystem: true,
      }));
    } else {
      incomeList = incomeList.map(item => {
        const matched = DEFAULT_INCOME_CATEGORIES.find(d => d.icon === item.icon || d.name === item.name);
        return {
          ...item,
          emoji: item.emoji || (matched ? matched.emoji : "💰"),
          color: item.color || (matched ? matched.color : "#52C41A"),
          transactionCount: item.transactionCount || 0,
        };
      });
    }

    expenseList = expenseList.map(item => {
      const meta = getCategoryMeta(item.icon || item.name, item.colorFamily);
      return { ...item, iconPath: meta.iconPath, colorFamily: item.colorFamily || meta.family, color: meta.color };
    });
    incomeList = incomeList.map(item => {
      const meta = getCategoryMeta(item.icon || item.name, item.colorFamily);
      return { ...item, iconPath: meta.iconPath, colorFamily: item.colorFamily || meta.family, color: meta.color };
    });
    expenseList.sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0));
    incomeList.sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0));
    const activeTab = this.data.activeTab;
    this.setData({
      loading: false,
      expenseCategories: expenseList,
      incomeCategories: incomeList,
      displayList: activeTab === "expense" ? expenseList : incomeList,
    });
  },

  async loadCategories(showLoading = false, options = {}) {
    const allowCache = Boolean(options && options.allowCache);
    const { ledgerId } = this.data;
    if (!ledgerId) return;

    const openid = (app.globalData && app.globalData.openid) || "";
    const domainRevision = typeof app.getDomainRevision === "function"
      ? app.getDomainRevision("ledger", ledgerId)
      : (typeof app.getDashboardCacheRevision === "function" ? app.getDashboardCacheRevision(ledgerId) : 0);

    if (allowCache && openid) {
      const cached = dataCache.get("meta", `categories:${ledgerId}`, {
        openid,
        domainRevision,
        staleTimeMs: STALE_TIMES.META_MS,
      });
      if (cached.hit && Array.isArray(cached.data)) {
        this.applyCloudCategories(cached.data);
        if (cached.fresh) {
          return;
        }
        showLoading = false;
      }
    }

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 1. 获取后端分类列表
      let cloudCategories = [];
      try {
        const res = await dataCache.dedupe(`categories:${openid}:${ledgerId}:${domainRevision}`, () =>
          callCloud("category/list", { ledgerId }, { showError: false })
        );
        if (res && Array.isArray(res.categories)) {
          cloudCategories = res.categories;
          if (openid) {
            dataCache.set("meta", `categories:${ledgerId}`, cloudCategories, {
              openid,
              ledgerId,
              domainRevision,
              tag: "categories",
            });
          }
        }
      } catch (err) {
        console.warn("[CategoryPage] category/list warning:", err);
      }

      this.applyCloudCategories(cloudCategories);
    } catch (err) {
      console.error("[CategoryPage] loadCategories error:", err);
      this.setData({ loading: false });
    }
  },

  // 切换支出/收入 Tab
  async onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;

    if (this.data.reorderMode && this._hasReordered) {
      this._hasReordered = false;
      await this.saveReorder();
    }

    this.setData({
      activeTab: tab,
      displayList: tab === "expense" ? this.data.expenseCategories : this.data.incomeCategories,
    });
  },

  // 打开新建弹窗
  onOpenAddModal() {
    this.setData({
      showModal: true,
      isEditing: false,
      editingCategory: null,
      inputName: "",
      selectedIcon: "Shapes",
      selectedIconPath: "/icons/category/Shapes.svg",
      selectedColorFamily: "stone",
    });
  },

  // 点击分类卡片进行编辑
  onCategoryTap(e) {
    if (this._isDragging || this._justDragged) return;
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    const meta = getCategoryMeta(item.icon || item.name, item.colorFamily);
    this.setData({
      showModal: true,
      isEditing: true,
      editingCategory: item,
      inputName: item.name || "",
      selectedIcon: item.icon || "Shapes",
      selectedIconPath: item.iconPath || meta.iconPath,
      selectedColorFamily: item.colorFamily || meta.family || "stone",
    });
  },

  // 直接长按触发拖拽
  onCategoryLongPress(e) {
    const index = Number(e.currentTarget.dataset.index);
    const list = this.data.activeTab === "expense" ? this.data.expenseCategories : this.data.incomeCategories;
    if (index < 0 || index >= list.length) return;

    this._isDragging = true;
    this._currentDragIndex = index;
    this._dragStartIndex = index;
    this._hasOrderChanged = false;

    // 轻微触觉振动反馈
    try {
      wx.vibrateShort({ type: "medium" });
    } catch (_) {}

    // 缓存所有分类卡片的位置
    const query = wx.createSelectorQuery().in(this);
    query.selectAll(".category-card").boundingClientRect((rects) => {
      this._cardRects = rects || [];
    }).exec();

    this.setData({
      isDragging: true,
      draggingIndex: index,
    });
  },

  onTouchStart(e) {
    this._touchStartX = e.touches && e.touches[0] ? e.touches[0].clientX : 0;
    this._touchStartY = e.touches && e.touches[0] ? e.touches[0].clientY : 0;
  },

  onTouchMove(e) {
    if (!this._isDragging || !e.touches || !e.touches[0]) return;
    const touchX = e.touches[0].clientX;
    const touchY = e.touches[0].clientY;

    if (!this._cardRects || !this._cardRects.length) return;

    let targetIndex = -1;
    for (let i = 0; i < this._cardRects.length; i++) {
      const r = this._cardRects[i];
      if (touchX >= r.left && touchX <= r.right && touchY >= r.top && touchY <= r.bottom) {
        targetIndex = i;
        break;
      }
    }

    const maxIdx = this.data.displayList.length - 1;
    if (targetIndex >= 0 && targetIndex <= maxIdx && targetIndex !== this._currentDragIndex) {
      const isExpense = this.data.activeTab === "expense";
      const list = isExpense ? [...this.data.expenseCategories] : [...this.data.incomeCategories];
      const moved = list.splice(this._currentDragIndex, 1)[0];
      list.splice(targetIndex, 0, moved);

      this._hasOrderChanged = true;
      this._currentDragIndex = targetIndex;

      const patch = isExpense
        ? { expenseCategories: list, displayList: list, draggingIndex: targetIndex }
        : { incomeCategories: list, displayList: list, draggingIndex: targetIndex };
      this.setData(patch);

      try {
        wx.vibrateShort({ type: "light" });
      } catch (_) {}

      // 更新卡片位置信息
      const q = wx.createSelectorQuery().in(this);
      q.selectAll(".category-card").boundingClientRect((rects) => {
        this._cardRects = rects || [];
      }).exec();
    }
  },

  onTouchEnd() {
    if (!this._isDragging) return;
    this._isDragging = false;
    this._justDragged = true;
    setTimeout(() => {
      this._justDragged = false;
    }, 350);

    this.setData({
      isDragging: false,
      draggingIndex: -1,
    });

    try {
      wx.vibrateShort({ type: "light" });
    } catch (_) {}

    if (this._hasOrderChanged) {
      this._hasOrderChanged = false;
      this.saveReorder();
    }
  },

  // 兼容旧接口桩
  onDragMove() {},
  toggleReorder() {},
  onMoveStep() {},

  // 持久化当前排序到云端（静默无黑框弹窗）
  async saveReorder() {
    const list = this.data.activeTab === "expense" ? this.data.expenseCategories : this.data.incomeCategories;
    const ids = list.filter((item) => item._id && !String(item._id).startsWith("def_") && !item.isOther);
    if (!ids.length) return;
    try {
      await callCloud("category/reorder", {
        ledgerId: this.data.ledgerId,
        items: ids.map((item, index) => ({ categoryId: item._id, sortOrder: index })),
      });
      const type = this.data.activeTab;
      const mappedList = list.map((c, idx) => {
        const meta = getCategoryMeta(c.icon || c.name);
        return {
          id: c._id,
          name: c.name,
          icon: c.icon || meta.icon,
          iconPath: meta.iconPath || '/icons/category/category-other.svg',
          color: meta.color || '#FACB16',
          type: c.type || type,
          sort: idx,
        };
      });
      try {
        wx.setStorageSync(`beecount_categories_${this.data.ledgerId}_${type}`, mappedList);
      } catch (_) {}
    } catch (err) {
      console.warn("[CategoryPage] saveReorder sync error:", err);
      this.loadCategories(false);
    }
  },

  onNameInput(e) {
    this.setData({ inputName: e.detail.value });
  },

  onSelectIcon(e) {
    const icon = e.currentTarget.dataset.icon;
    const meta = getCategoryMeta(icon);
    this.setData({
      selectedIcon: icon,
      selectedIconPath: meta.iconPath,
      selectedColorFamily: this.data.isEditing ? this.data.selectedColorFamily : meta.family,
    });
  },

  onSelectColorFamily(e) {
    const family = e.currentTarget.dataset.family;
    if (!family) return;
    this.setData({ selectedColorFamily: family });
  },

  onCloseModal() {
    this.setData({
      showModal: false,
      editingCategory: null,
    });
  },

  // 保存分类
  async onSaveCategory() {
    const { ledgerId, activeTab, isEditing, editingCategory, inputName, selectedIcon, selectedColorFamily } = this.data;
    const trimmed = String(inputName || "").trim();

    if (!trimmed) {
      wx.showToast({ title: "请输入分类名称", icon: "none" });
      return;
    }

    if (trimmed.length > 6) {
      wx.showToast({ title: "分类名称最多6个字", icon: "none" });
      return;
    }

    const loadingToken = showOverlay(this, "保存中…");

    try {
      const payload = {
        ledgerId,
        type: activeTab,
        name: trimmed,
        icon: selectedIcon,
        colorFamily: selectedColorFamily,
      };

      if (isEditing && editingCategory && !editingCategory._id.startsWith("def_")) {
        payload.categoryId = editingCategory._id;
      }

      await callCloud("category/save", payload);

      try { wx.removeStorageSync(`beecount_categories_${ledgerId}_${payload.type}`); } catch (_) {}
      if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(ledgerId);
      hideOverlay(this, loadingToken);
      wx.showToast({ title: isEditing ? "修改成功" : "添加成功", icon: "success" });
      this.onCloseModal();
      this.loadCategories(false);
    } catch (err) {
      hideOverlay(this, loadingToken);
      console.error("[CategoryPage] onSaveCategory error:", err);
      const msg = err.message === "CATEGORY_NAME_EXISTS" ? "该分类名称已存在" : (err.message || "保存失败");
      wx.showToast({ title: msg, icon: "none" });
    }
  },

  // 删除分类 (使用统一 bee-confirm 弹窗)
  onDeleteCategory() {
    const { editingCategory } = this.data;
    if (!editingCategory) return;

    if (editingCategory._id.startsWith("def_") || editingCategory.isOther) {
      wx.showToast({ title: "系统预设分类不可删除", icon: "none" });
      return;
    }

    this.setData({
      showDeleteConfirm: true,
      deleteBusy: false,
    });
  },

  onCancelDeleteConfirm() {
    if (this.data.deleteBusy) return;
    this.setData({ showDeleteConfirm: false });
  },

  async onConfirmDeleteCategory() {
    const { ledgerId, editingCategory, deleteBusy } = this.data;
    if (!editingCategory || deleteBusy) return;

    this.setData({ deleteBusy: true });
    try {
      await callCloud("category/delete", {
        ledgerId,
        categoryId: editingCategory._id,
      });

      try {
        wx.removeStorageSync(`beecount_categories_${ledgerId}_expense`);
        wx.removeStorageSync(`beecount_categories_${ledgerId}_income`);
      } catch (_) {}
      if (typeof app.invalidateDashboardCache === "function") app.invalidateDashboardCache(ledgerId);
      wx.showToast({ title: "已删除", icon: "success" });
      this.setData({ showDeleteConfirm: false, deleteBusy: false });
      this.onCloseModal();
      this.loadCategories(false);
    } catch (err) {
      this.setData({ deleteBusy: false });
      wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" });
    }
  },
  preventBubble() {},
  preventTouchMove() {},
});
