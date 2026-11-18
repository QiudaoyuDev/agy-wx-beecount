/**
 * 悦记 - 分类管理页面 (category.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, BEE_LINE_ICONS, getCategoryMeta } = require("../../utils/icons");

const PRESET_ICONS = BEE_LINE_ICONS.map(name => ({ name, path: `/icons/category/${name}.svg` }));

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
    presetIcons: PRESET_ICONS,

    // 删除确认弹层
    showDeleteConfirm: false,
    deleteBusy: false,

    // 安全区域
    safeBottom: 0,
  },

  onLoad(options = {}) {
    if (options.type === "income") this.setData({ activeTab: "income" });
    this.initSafeArea();
    this.initLedgerAndLoad();
  },

  onShow() {
    if (this.data.ledgerId) {
      this.loadCategories(false);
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

      this.loadCategories(true);
    });
  },

  async loadCategories(showLoading = false) {
    const { ledgerId } = this.data;
    if (!ledgerId) return;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 1. 获取后端分类列表
      let cloudCategories = [];
      try {
        const res = await callCloud("category/list", { ledgerId }, { showError: false });
        if (res && Array.isArray(res.categories)) {
          cloudCategories = res.categories;
        }
      } catch (err) {
        console.warn("[CategoryPage] category/list warning:", err);
      }

      // 2. 映射分类数据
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

      expenseList = expenseList.map(item => ({ ...item, iconPath: getCategoryMeta(item.icon || item.name).iconPath }));
      incomeList = incomeList.map(item => ({ ...item, iconPath: getCategoryMeta(item.icon || item.name).iconPath }));
      const activeTab = this.data.activeTab;
      this.setData({
        loading: false,
        expenseCategories: expenseList,
        incomeCategories: incomeList,
        displayList: activeTab === "expense" ? expenseList : incomeList,
      });
    } catch (err) {
      console.error("[CategoryPage] loadCategories error:", err);
      this.setData({ loading: false });
    }
  },

  // 切换支出/收入 Tab
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;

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
    });
  },

  // 点击分类卡片进行编辑
  onCategoryTap(e) {
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    this.setData({
      showModal: true,
      isEditing: true,
      editingCategory: item,
      inputName: item.name || "",
      selectedIcon: item.icon || "Shapes",
      selectedIconPath: item.iconPath || getCategoryMeta(item.icon).iconPath,
    });
  },

  onNameInput(e) {
    this.setData({ inputName: e.detail.value });
  },

  onSelectIcon(e) {
    const icon = e.currentTarget.dataset.icon;
    this.setData({ selectedIcon: icon, selectedIconPath: getCategoryMeta(icon).iconPath });
  },

  onCloseModal() {
    this.setData({
      showModal: false,
      editingCategory: null,
    });
  },

  // 保存分类
  async onSaveCategory() {
    const { ledgerId, activeTab, isEditing, editingCategory, inputName, selectedIcon } = this.data;
    const trimmed = String(inputName || "").trim();

    if (!trimmed) {
      wx.showToast({ title: "请输入分类名称", icon: "none" });
      return;
    }

    if (trimmed.length > 6) {
      wx.showToast({ title: "分类名称最多6个字", icon: "none" });
      return;
    }

    wx.showLoading({ title: "保存中...", mask: true });

    try {
      const payload = {
        ledgerId,
        type: activeTab,
        name: trimmed,
        icon: selectedIcon,
      };

      if (isEditing && editingCategory && !editingCategory._id.startsWith("def_")) {
        payload.categoryId = editingCategory._id;
      }

      await callCloud("category/save", payload);

      wx.hideLoading();
      wx.showToast({ title: isEditing ? "修改成功" : "添加成功", icon: "success" });
      this.onCloseModal();
      this.loadCategories(false);
    } catch (err) {
      wx.hideLoading();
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

      wx.showToast({ title: "已删除", icon: "success" });
      this.setData({ showDeleteConfirm: false, deleteBusy: false });
      this.onCloseModal();
      this.loadCategories(false);
    } catch (err) {
      this.setData({ deleteBusy: false });
      wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" });
    }
  },
});
