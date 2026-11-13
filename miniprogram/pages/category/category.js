/**
 * 蜜蜂记账 - 分类管理页面 (category.js)
 * 1:1 匹配 BeeCount Flutter CategoryManagePage
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES } = require("../../utils/icons");

const PRESET_EMOJIS = [
  "🍚", "🛍️", "🧻", "🚌", "🥬", "🍎", "🍿", "🏃",
  "🎮", "📱", "👕", "💄", "🏠", "🛋️", "👶", "👵",
  "👥", "✈️", "🍷", "💻", "🚗", "💊", "📖", "✏️",
  "🐱", "🧧", "🎁", "💼", "🔧", "🎗️", "🎫", "📦",
  "💳", "🚄", "💰", "📈", "🕒", "🪙", "🏷️", "☕"
];

const PRESET_COLORS = [
  "#FF7D00", "#F5222D", "#FA8C16", "#1890FF",
  "#52C41A", "#722ED1", "#EB2F96", "#13C2C2",
  "#FAAD14", "#36CFC9", "#A8071A", "#595959"
];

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
    selectedEmoji: "🍚",
    selectedColor: "#FF7D00",
    presetEmojis: PRESET_EMOJIS,
    presetColors: PRESET_COLORS,

    // 安全区域
    safeBottom: 0,
  },

  onLoad() {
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
    const isExpense = this.data.activeTab === "expense";
    this.setData({
      showModal: true,
      isEditing: false,
      editingCategory: null,
      inputName: "",
      selectedEmoji: isExpense ? "🍚" : "💰",
      selectedColor: isExpense ? "#FF7D00" : "#52C41A",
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
      selectedEmoji: item.emoji || "🏷️",
      selectedColor: item.color || "#FF7D00",
    });
  },

  onNameInput(e) {
    this.setData({ inputName: e.detail.value });
  },

  onSelectEmoji(e) {
    this.setData({ selectedEmoji: e.currentTarget.dataset.emoji });
  },

  onSelectColor(e) {
    this.setData({ selectedColor: e.currentTarget.dataset.color });
  },

  onCloseModal() {
    this.setData({
      showModal: false,
      editingCategory: null,
    });
  },

  // 保存分类
  async onSaveCategory() {
    const { ledgerId, activeTab, isEditing, editingCategory, inputName, selectedEmoji, selectedColor } = this.data;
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
        icon: selectedEmoji, // 将选中的 emoji 存为 icon 标识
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

  // 删除分类
  onDeleteCategory() {
    const { ledgerId, editingCategory } = this.data;
    if (!editingCategory) return;

    if (editingCategory._id.startsWith("def_") || editingCategory.isOther) {
      wx.showToast({ title: "系统预设分类不可删除", icon: "none" });
      return;
    }

    wx.showModal({
      title: "确认删除分类",
      content: `确定删除分类「${editingCategory.name}」吗？关联的记账记录将归入「其他」分类。`,
      confirmColor: "#F5222D",
      success: async (res) => {
        if (!res.confirm) return;

        wx.showLoading({ title: "正在删除...", mask: true });
        try {
          await callCloud("category/delete", {
            ledgerId,
            categoryId: editingCategory._id,
          });

          wx.hideLoading();
          wx.showToast({ title: "已删除", icon: "success" });
          this.onCloseModal();
          this.loadCategories(false);
        } catch (err) {
          wx.hideLoading();
          wx.showToast({ title: err.message || "删除失败", icon: "none" });
        }
      },
    });
  },
});
