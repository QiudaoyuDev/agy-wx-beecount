/**
 * 蜜记 - 分类管理页面 (category.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { dataCache, STALE_TIMES } = require("../../utils/data-cache");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, BEE_LINE_ICONS, CATEGORY_FAMILY_LIST, getCategoryMeta } = require("../../utils/icons");
const {
  computeTabSwipeThreshold,
  triggerTabSwipeThresholdHaptic,
  runTabSwipeTransition,
  clearTabSwipeTimers,
} = require("../../utils/tab-swipe-helper");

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

function estimateRowMetrics() {
  let windowWidth = 375;
  try {
    if (typeof wx !== "undefined") {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
      if (info && info.windowWidth > 0) {
        windowWidth = info.windowWidth;
      }
    }
  } catch (_) {}
  const ratio = windowWidth / 750;
  const gapPx = Math.round(16 * ratio * 100) / 100;
  const slotHeightPx = Math.round(128 * ratio * 100) / 100 || 64;
  return { gapPx: gapPx || 8, slotHeightPx };
}

function sortCategoryList(list) {
  return [...list].sort((a, b) => {
    const aOther = a && a.isOther ? 1 : 0;
    const bOther = b && b.isOther ? 1 : 0;
    if (aOther !== bOther) return aOther - bOther;
    return Number((a && a.sort) || 0) - Number((b && b.sort) || 0);
  });
}

function calcSortableCount(list, isOwner) {
  if (!isOwner || !Array.isArray(list)) return 0;
  return list.filter((item) => item && !item.isOther).length;
}

const INITIAL_METRICS = estimateRowMetrics();

Page({
  data: {
    loading: true,
    ledgerId: "",
    ledgerName: "",
    isOwner: true,
    activeTab: "expense", // 'expense' | 'income'

    // 分类列表
    expenseCategories: [],
    incomeCategories: [],
    displayList: [],

    // 模态弹窗
    showModal: false,
    keyboardHeight: 0,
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

    // 安全区域与列表拖拽排序
    safeBottom: 0,
    isDragging: false,
    draggingIndex: -1,
    slotHeightPx: INITIAL_METRICS.slotHeightPx,
    sortableCount: 0,
    dragActivateToken: "",
    dragResetSignal: 0,
    refresherTriggered: false,
    tabSwipeThreshold: computeTabSwipeThreshold(),
    tabSwipeSignal: "",
    tabSwipeLocked: false,
  },

  onLoad(options = {}) {
    this._skipNextOnShow = true;
    this._gapPx = INITIAL_METRICS.gapPx;
    this._dragSeq = 0;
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
    clearTabSwipeTimers(this);
    this._tabSwipeLocked = false;
    if (this.data.tabSwipeLocked) {
      this.setData({ tabSwipeLocked: false });
    }
    this.flushPendingDragCommit();
    this.flushPendingReorderSync();
  },

  onUnload() {
    if (typeof this._unsubLoginReady === "function") { this._unsubLoginReady(); this._unsubLoginReady = null; }
    this._unloaded = true;
    clearTabSwipeTimers(this);
    this._tabSwipeLocked = false;
    if (this._justDraggedTimer) {
      clearTimeout(this._justDraggedTimer);
      this._justDraggedTimer = null;
    }
    this.flushPendingDragCommit();
    this.flushPendingReorderSync();
  },

  onPullDownRefresh() {
    if (this._isDragging || this._isSnapping) {
      if (typeof wx !== "undefined" && typeof wx.stopPullDownRefresh === "function") {
        wx.stopPullDownRefresh();
      }
      return;
    }
    this.loadCategories(false).then(() => {
      if (typeof wx !== "undefined" && typeof wx.stopPullDownRefresh === "function") {
        wx.stopPullDownRefresh();
      }
    });
  },

  onRefresherRefresh() {
    if (this._isDragging || this._isSnapping || this._tabSwipeLocked) {
      this.setData({ refresherTriggered: false });
      return;
    }
    this.setData({ refresherTriggered: true });
    this.loadCategories(false).finally(() => {
      this.setData({ refresherTriggered: false });
    });
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      safeBottom: sys.bottom || 0,
    });
  },

  initLedgerAndLoad() {
    this._unsubLoginReady = app.whenLoginReady((loginData) => {
      const currentLedger = (loginData && loginData.currentLedger) || app.globalData.currentLedger;
      if (!currentLedger) {
        this.setData({ loading: false });
        return;
      }

      const openid = (loginData && loginData.openid) || (app.globalData && app.globalData.openid) || "";
      const ledgerId = currentLedger._id || "";
      const ledgerName = currentLedger.name || (currentLedger.type === "shared" ? "共享账本" : "个人账本");
      const isOwner =
        !currentLedger.type ||
        currentLedger.type !== "shared" ||
        currentLedger.role === "owner" ||
        currentLedger.myRole === "owner" ||
        Boolean(openid && currentLedger.ownerOpenid && currentLedger.ownerOpenid === openid);

      this.setData({
        ledgerId,
        ledgerName,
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
    expenseList = sortCategoryList(expenseList);
    incomeList = sortCategoryList(incomeList);
    const activeTab = this.data.activeTab;
    const displayList = activeTab === "expense" ? expenseList : incomeList;
    const sortableCount = calcSortableCount(displayList, this.data.isOwner);
    this.setData({
      loading: false,
      expenseCategories: expenseList,
      incomeCategories: incomeList,
      displayList,
      sortableCount,
    });
    this.measureSlotHeight();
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
        if (res && typeof res.role === "string") {
          const nextIsOwner = res.role === "owner";
          const nextCanCreate = res.role === "owner" || res.role === "member";
          if (nextCanCreate !== this.data.canCreate) this.setData({ canCreate: nextCanCreate });
          if (nextIsOwner !== this.data.isOwner) {
            this.setData({ isOwner: nextIsOwner });
          }
        }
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
        if (!this.data.expenseCategories.length && !this.data.incomeCategories.length) {
          this.setData({ loading: false, loadError: true });
          return;
        }
      }
      this.setData({ loadError: false });
      this.applyCloudCategories(cloudCategories);
    } catch (err) {
      console.error("[CategoryPage] loadCategories error:", err);
      this.setData({ loading: false });
    }
  },

  measureSlotHeight() {
    if (typeof wx === "undefined" || typeof wx.createSelectorQuery !== "function") {
      return;
    }
    const schedule = typeof wx.nextTick === "function" ? wx.nextTick.bind(wx) : (fn) => setTimeout(fn, 0);
    schedule(() => {
      if (this._isDragging || this._isSnapping) return;
      const query = wx.createSelectorQuery().in(this);
      query.selectAll(".category-row").boundingClientRect((rects) => {
        if (!Array.isArray(rects) || !rects.length) return;
        let measured = 0;
        if (rects.length >= 2) {
          measured = Math.round((rects[1].top - rects[0].top) * 100) / 100;
        } else if (rects[0].height > 0) {
          measured = Math.round((rects[0].height + (this._gapPx || 8)) * 100) / 100;
        }
        if (measured > 0 && Math.abs(measured - Number(this.data.slotHeightPx || 0)) > 0.5) {
          this.setData({ slotHeightPx: measured });
        }
      }).exec();
    });
  },

  // 切换支出/收入 Tab
  async onSwitchTab(e) {
    if (this._isDragging || this._isSnapping) return;
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.flushPendingReorderSync();

    const displayList = tab === "expense" ? this.data.expenseCategories : this.data.incomeCategories;
    const sortableCount = calcSortableCount(displayList, this.data.isOwner);
    this.setData({
      activeTab: tab,
      displayList,
      sortableCount,
      isDragging: false,
      draggingIndex: -1,
      dragResetSignal: Number(this.data.dragResetSignal || 0) + 1,
    });
    this.measureSlotHeight();
  },

  onTabSwipeThresholdReach() {
    triggerTabSwipeThresholdHaptic();
  },

  onTabSwipeLockChange(payload = {}) {
    const locked = Boolean(payload && payload.locked);
    this._tabSwipeLocked = locked;
    if (this.data.tabSwipeLocked !== locked) {
      this.setData({ tabSwipeLocked: locked });
    }
  },

  onTabSwipeSwitch(payload = {}) {
    if (
      this._isDragging ||
      this._isSnapping ||
      this.data.isDragging ||
      this.data.loading ||
      this.data.showModal ||
      this.data.showDeleteConfirm ||
      (this.data.globalLoading && this.data.globalLoading.show)
    ) {
      return;
    }
    const TABS = ["expense", "income"];
    const nextTab = TABS[Number(payload.toIndex)];
    if (!nextTab || nextTab === this.data.activeTab) return;
    const animated = Boolean(
      payload.animated && this.data.appearance && this.data.appearance.animationEnabled
    );
    runTabSwipeTransition(this, {
      direction: payload.direction,
      animated,
      applySwitch: () => {
        this.onSwitchTab({ currentTarget: { dataset: { tab: nextTab } } });
      },
    });
  },

  // 打开新建弹窗
  onOpenAddModal() {
    if (this.data.canCreate === false && !this.data.isOwner) { wx.showToast({ title: "仅账本创建者或成员可新建分类", icon: "none" }); return; }
    if (this._isDragging || this._isSnapping) return;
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

  // 点击分类行进行编辑
  onCategoryTap(e) {
    if (!this.data.isOwner) { wx.showToast({ title: "仅账本创建者可编辑或删除分类", icon: "none" }); return; }
    if (this._isDragging || this._isSnapping || this._justDragged) return;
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

  // WXS 手柄触摸开始或 350ms 兜底激活回调
  onDragStart(payload = {}) {
    if (this._tabSwipeLocked) return;
    const index = Number(payload.index);
    if (!this.data.isOwner || index < 0 || index >= this.data.sortableCount) return;

    this._isDragging = true;
    try {
      if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
        wx.vibrateShort({ type: "medium" });
      }
    } catch (_) {}

    this.setData({
      isDragging: true,
      draggingIndex: index,
    });
  },

  // 原生 view 整行长按（JS 层稳定响应并通过 kebab-case change:drag-activate 通知 WXS）
  onCategoryLongPress(e) {
    if (!this.data.isOwner || this._isDragging || this._isSnapping || this._tabSwipeLocked) return;
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const index = Number(dataset.index);
    const sortableCount = Number(this.data.sortableCount || 0);
    if (index < 0 || index >= sortableCount || sortableCount <= 1) return;

    this._isDragging = true;
    this._dragSeq = (this._dragSeq || 0) + 1;
    const activateToken = `${this._dragSeq}:${index}:${this.data.slotHeightPx}:${sortableCount}`;

    try {
      if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
        wx.vibrateShort({ type: "medium" });
      }
    } catch (_) {}

    this.setData({
      isDragging: true,
      draggingIndex: index,
      dragActivateToken: activateToken,
    });
  },

  // WXS 目标槽位变更震动反馈（禁止 setData）
  onDragTargetChange() {
    try {
      if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
        wx.vibrateShort({ type: "light" });
      }
    } catch (_) {}
  },

  // WXS 松手后触发吸附动画，动画结束后原子提交新顺序
  onDragFinish(payload = {}) {
    const fromIndex = Number(payload.fromIndex);
    const toIndex = Number(payload.toIndex);

    this._isDragging = false;
    this._isSnapping = true;
    this._justDragged = true;
    if (this._justDraggedTimer) {
      clearTimeout(this._justDraggedTimer);
    }
    this._justDraggedTimer = setTimeout(() => {
      this._justDragged = false;
      this._justDraggedTimer = null;
    }, 350);

    try {
      if (typeof wx !== "undefined" && typeof wx.vibrateShort === "function") {
        wx.vibrateShort({ type: "light" });
      }
    } catch (_) {}

    this._pendingDragCommit = { fromIndex, toIndex };
    if (this._snapTimer) {
      clearTimeout(this._snapTimer);
    }
    this._snapTimer = setTimeout(() => {
      this.commitDragReorder(fromIndex, toIndex);
    }, 210);
  },

  flushPendingDragCommit() {
    if (this._snapTimer && this._pendingDragCommit) {
      clearTimeout(this._snapTimer);
      this._snapTimer = null;
      const { fromIndex, toIndex } = this._pendingDragCommit;
      this.commitDragReorder(fromIndex, toIndex);
    }
  },

  commitDragReorder(fromIndex, toIndex) {
    if (this._snapTimer) {
      clearTimeout(this._snapTimer);
      this._snapTimer = null;
    }
    this._pendingDragCommit = null;
    this._isSnapping = false;

    const sortableCount = Number(this.data.sortableCount || 0);
    const isExpense = this.data.activeTab === "expense";
    const currentList = isExpense ? this.data.expenseCategories : this.data.incomeCategories;
    const validRange =
      Number.isInteger(fromIndex) &&
      Number.isInteger(toIndex) &&
      fromIndex >= 0 &&
      toIndex >= 0 &&
      fromIndex < sortableCount &&
      toIndex < sortableCount &&
      fromIndex !== toIndex &&
      toIndex < currentList.length;

    const nextResetSignal = Number(this.data.dragResetSignal || 0) + 1;

    if (!validRange) {
      this.setData({
        isDragging: false,
        draggingIndex: -1,
        dragResetSignal: nextResetSignal,
      });
      return;
    }

    const list = [...currentList];
    const moved = list.splice(fromIndex, 1)[0];
    list.splice(toIndex, 0, moved);

    const patch = isExpense
      ? {
          expenseCategories: list,
          displayList: list,
          isDragging: false,
          draggingIndex: -1,
          dragResetSignal: nextResetSignal,
        }
      : {
          incomeCategories: list,
          displayList: list,
          isDragging: false,
          draggingIndex: -1,
          dragResetSignal: nextResetSignal,
        };
    this.setData(patch);
    this.saveReorder();
  },

  // 持久化当前排序到云端（400ms 防抖 + 单飞串行队列，避免连续移动触发云函数并发事务冲突 -201001）
  saveReorder() {
    const type = this.data.activeTab;
    const list = type === "expense" ? this.data.expenseCategories : this.data.incomeCategories;
    const ids = list.filter((item) => item._id && !String(item._id).startsWith("def_") && !item.isOther);
    if (!ids.length) return;

    const mappedList = list.map((c, idx) => {
      const meta = getCategoryMeta(c.icon || c.name, c.colorFamily);
      return {
        id: c._id,
        name: c.name,
        icon: c.icon || meta.icon,
        iconPath: meta.iconPath || '/icons/category/category-other.svg',
        color: meta.color || '#FACB16',
        colorFamily: c.colorFamily || meta.family,
        type: c.type || type,
        sort: idx,
      };
    });
    try {
      if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
        wx.setStorageSync(`beecount_categories_${this.data.ledgerId}_${type}`, mappedList);
      }
    } catch (_) {}

    if (this._reorderTimer) {
      clearTimeout(this._reorderTimer);
      this._reorderTimer = null;
    }
    this._reorderPendingType = type;
    this._reorderTimer = setTimeout(() => {
      this._reorderTimer = null;
      this.flushReorder(this._reorderPendingType || type);
    }, 400);
  },

  flushPendingReorderSync() {
    if (this._reorderTimer) {
      clearTimeout(this._reorderTimer);
      this._reorderTimer = null;
      this.flushReorder(this._reorderPendingType || this.data.activeTab);
    }
  },

  async flushReorder(type) {
    if (this._reorderInFlight) {
      this._reorderPendingType = type;
      return;
    }
    const targetType = type || this.data.activeTab;
    this._reorderPendingType = null;
    const list = targetType === "expense" ? this.data.expenseCategories : this.data.incomeCategories;
    const ids = list.filter((item) => item._id && !String(item._id).startsWith("def_") && !item.isOther);
    if (!ids.length) return;

    this._reorderInFlight = true;
    try {
      await callCloud("category/reorder", {
        ledgerId: this.data.ledgerId,
        items: ids.map((item, index) => ({ categoryId: item._id, sortOrder: index })),
      });
      const openid = (app.globalData && app.globalData.openid) || "";
      if (openid && typeof dataCache.remove === "function") {
        dataCache.remove("meta", `categories:${this.data.ledgerId}`, openid);
      }
      if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(this.data.ledgerId);
      }
    } catch (err) {
      console.warn("[CategoryPage] saveReorder sync error:", err);
      this.loadCategories(false);
    } finally {
      this._reorderInFlight = false;
      if (this._reorderPendingType) {
        const nextType = this._reorderPendingType;
        this._reorderPendingType = null;
        this.flushReorder(nextType);
      }
    }
  },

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
    this.setData({ keyboardHeight: 0 });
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

      await callCloud("category/save", payload, { showError: false });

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
      }, { showError: false });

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
