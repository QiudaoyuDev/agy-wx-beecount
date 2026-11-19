/**
 * 蜜记 - 预算管理页面 (budget.js)
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { formatAmount } = require("../../utils/format");
const { DEFAULT_EXPENSE_CATEGORIES, getCategoryMeta } = require("../../utils/icons");

Page({
  data: {
    loading: true,
    ledgerId: "",
    ledgerName: "",
    isOwner: true,
    isShared: false,

    // 总预算数据
    budgetEnabled: false,
    monthlyBudget: 0,
    usedAmount: 0,
    remainingAmount: 0,
    progressPercent: 0,
    progressStatus: "normal", // 'normal' | 'warning' | 'danger'
    daysRemaining: 0,
    dailyAvailable: "0.00",

    // 分类预算列表
    categoryBudgets: [],
    availableCategories: [],

    // 首页展示开关
    showOnHome: true,

    // 模态弹窗状态
    showEditModal: false,
    modalType: "total", // 'total' | 'category'
    modalTitle: "设置月度总预算",
    inputAmount: "",
    selectedCategoryIndex: 0,
    editingCategoryBudget: null,

    // 自定义分类选择与删除确认弹层
    showCategorySheet: false,
    categorySheetItems: [],
    showDeleteConfirm: false,
    deleteConfirmContent: "",
    deleteBusy: false,

    // 安全区域
    navHeight: 64,
    safeBottom: 0,
  },

  onLoad(options) {
    this.initSafeArea();
    this.initLedgerAndLoad();
  },

  onShow() {
    if (this.data.ledgerId) {
      this.loadBudgetData(false);
    }
  },

  onPullDownRefresh() {
    this.loadBudgetData(false).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  initSafeArea() {
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({
      navHeight: app.globalData.navHeight || 64,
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
      const isShared = currentLedger.type === "shared";
      const showOnHome = wx.getStorageSync(`bee_show_budget_home_${ledgerId}`) !== false;

      this.setData({
        ledgerId,
        ledgerName: currentLedger.name || "我的账本",
        isOwner,
        isShared,
        showOnHome,
      });

      this.loadBudgetData(true);
    });
  },

  async loadBudgetData(showLoading = false) {
    const { ledgerId } = this.data;
    if (!ledgerId) return;

    if (showLoading) {
      this.setData({ loading: true });
    }

    try {
      // 1. 获取账本月度聚合数据
      const dashboard = await callCloud("ledger/dashboard/get", { ledgerId }, { showError: false });

      // 2. 获取分类列表
      let categories = [];
      try {
        const catRes = await callCloud("category/list", { ledgerId }, { showError: false });
        categories = (catRes && catRes.categories) ? catRes.categories.filter(c => c.type === "expense") : [];
      } catch (e) {
        categories = DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
          _id: "def_" + i,
          name: c.name,
          icon: c.icon,
          iconPath: c.iconPath,
          emoji: c.emoji,
          color: c.color,
        }));
      }

      if (categories.length === 0) {
        categories = DEFAULT_EXPENSE_CATEGORIES.map((c, i) => ({
          _id: "def_" + i,
          name: c.name,
          icon: c.icon,
          iconPath: c.iconPath,
          emoji: c.emoji,
          color: c.color,
        }));
      }

      // 3. 计算预算与已用
      const budgetEnabled = Boolean(dashboard.budgetEnabled);
      const monthlyBudget = Number(dashboard.budget || 0);
      const usedAmount = Number(dashboard.monthExpense || 0);
      const remainingAmount = Number((monthlyBudget - usedAmount).toFixed(2));

      let progressPercent = 0;
      if (monthlyBudget > 0) {
        progressPercent = Math.min(100, Math.round((usedAmount / monthlyBudget) * 100));
      }

      let progressStatus = "normal";
      if (progressPercent >= 100) {
        progressStatus = "danger";
      } else if (progressPercent >= 80) {
        progressStatus = "warning";
      }

      // 4. 计算本月剩余天数与日均可用
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth();
      const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
      const currentDay = now.getDate();
      const daysRemaining = Math.max(1, lastDayOfMonth - currentDay + 1);

      let dailyAvailable = "0.00";
      if (remainingAmount > 0) {
        dailyAvailable = (remainingAmount / daysRemaining).toFixed(2);
      }

      // 5. 读取本地存储的分类预算配置并汇总
      const storedCategoryBudgets = wx.getStorageSync(`bee_category_budgets_${ledgerId}`) || [];
      const categoryBudgets = storedCategoryBudgets.map(item => {
        const cat = categories.find(c => c._id === item.categoryId || c.name === item.categoryName);
        const meta = cat ? {} : getCategoryMeta(item.icon || item.categoryName);
        const b = Number(item.budget) || 0;
        const u = Number(item.used) || 0;
        const r = Number((b - u).toFixed(2));
        const pct = b > 0 ? Math.min(100, Math.round((u / b) * 100)) : 0;
        let st = "normal";
        if (pct >= 100) st = "danger";
        else if (pct >= 80) st = "warning";

        return {
          ...item,
          iconPath: (cat && (cat.iconPath || (cat.icon && '/icons/category/' + cat.icon + '.svg'))) || item.iconPath || meta.iconPath || "",
          emoji: (cat && cat.emoji) || item.emoji || meta.emoji || "",
          color: (cat && cat.color) || item.color || meta.color || "#F8C91C",
          budget: b,
          used: u,
          remaining: r,
          percent: pct,
          status: st,
        };
      });

      this.setData({
        loading: false,
        budgetEnabled,
        monthlyBudget,
        usedAmount,
        remainingAmount,
        progressPercent,
        progressStatus,
        daysRemaining,
        dailyAvailable,
        categoryBudgets,
        availableCategories: categories,
      });
    } catch (err) {
      console.error("[BudgetPage] loadBudgetData error:", err);
      this.setData({ loading: false });
    }
  },

  // 切换在首页显示
  onToggleShowHome(e) {
    const value = e.detail.value;
    const { ledgerId } = this.data;
    this.setData({ showOnHome: value });
    wx.setStorageSync(`bee_show_budget_home_${ledgerId}`, value);
  },

  // 打开总预算编辑弹窗
  onOpenTotalBudgetModal() {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可设置预算", icon: "none" });
      return;
    }
    this.setData({
      showEditModal: true,
      modalType: "total",
      modalTitle: this.data.budgetEnabled ? "编辑月度总预算" : "添加月度总预算",
      inputAmount: this.data.monthlyBudget > 0 ? String(this.data.monthlyBudget) : "",
      editingCategoryBudget: null,
    });
  },

  // 打开添加分类预算弹窗
  onOpenAddCategoryBudgetModal() {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可设置分类预算", icon: "none" });
      return;
    }
    this.setData({
      showEditModal: true,
      modalType: "category",
      modalTitle: "添加分类预算",
      inputAmount: "",
      selectedCategoryIndex: 0,
      editingCategoryBudget: null,
    });
  },

  // 编辑已有分类预算
  onEditCategoryBudget(e) {
    if (!this.data.isOwner) {
      wx.showToast({ title: "仅账本所有者可编辑分类预算", icon: "none" });
      return;
    }
    const index = e.currentTarget.dataset.index;
    const target = this.data.categoryBudgets[index];
    if (!target) return;

    const catIndex = this.data.availableCategories.findIndex(
      c => c._id === target.categoryId || c.name === target.categoryName
    );

    this.setData({
      showEditModal: true,
      modalType: "category",
      modalTitle: `编辑 ${target.categoryName} 预算`,
      inputAmount: String(target.budget || ""),
      selectedCategoryIndex: catIndex >= 0 ? catIndex : 0,
      editingCategoryBudget: target,
    });
  },

  onAmountInput(e) {
    this.setData({ inputAmount: e.detail.value });
  },

  openCategorySheet() {
    const items = (this.data.availableCategories || []).map((c) => ({
      id: c._id || c.id || c.name,
      label: c.name,
      icon: c.iconPath,
    }));
    this.setData({
      showCategorySheet: true,
      categorySheetItems: items,
    });
  },

  onCloseCategorySheet() {
    this.setData({ showCategorySheet: false });
  },

  onCategorySheetSelect(e) {
    const chosenId = e.detail.id;
    const idx = (this.data.availableCategories || []).findIndex(
      (c) => c._id === chosenId || c.id === chosenId || c.name === chosenId
    );
    this.setData({
      selectedCategoryIndex: idx >= 0 ? idx : 0,
      showCategorySheet: false,
    });
  },

  onCategoryChange(e) {
    this.setData({ selectedCategoryIndex: Number(e.detail.value) });
  },

  onCloseModal() {
    this.setData({
      showEditModal: false,
      editingCategoryBudget: null,
    });
  },

  // 保存预算
  async onSaveBudget() {
    const { ledgerId, modalType, inputAmount, availableCategories, selectedCategoryIndex, editingCategoryBudget, categoryBudgets } = this.data;
    const amount = Number(inputAmount);

    if (isNaN(amount) || amount <= 0) {
      wx.showToast({ title: "请输入大于0的有效预算金额", icon: "none" });
      return;
    }

    if (amount > 999999) {
      wx.showToast({ title: "单月预算最多不超过999,999", icon: "none" });
      return;
    }

    wx.showLoading({ title: "保存中...", mask: true });

    try {
      if (modalType === "total") {
        // 调用后端 ledger/budget/update
        await callCloud("ledger/budget/update", {
          ledgerId,
          budgetEnabled: true,
          monthlyBudget: amount,
        });

        wx.hideLoading();
        wx.showToast({ title: "预算保存成功", icon: "success" });
        this.onCloseModal();
        this.loadBudgetData(false);
      } else {
        // 分类预算更新
        const category = availableCategories[selectedCategoryIndex];
        if (!category) {
          wx.hideLoading();
          wx.showToast({ title: "请选择分类", icon: "none" });
          return;
        }

        let updatedList = [...categoryBudgets];
        if (editingCategoryBudget) {
          // 修改已有
          updatedList = updatedList.map(item => {
            if (item.categoryId === editingCategoryBudget.categoryId) {
              return {
                ...item,
                budget: amount,
                remaining: Number((amount - item.used).toFixed(2)),
              };
            }
            return item;
          });
        } else {
          // 检查重复
          const exists = updatedList.some(item => item.categoryId === category._id || item.categoryName === category.name);
          if (exists) {
            wx.hideLoading();
            wx.showToast({ title: "该分类已存在预算，请直接编辑", icon: "none" });
            return;
          }

          updatedList.push({
            categoryId: category._id,
            categoryName: category.name,
            icon: category.icon,
            iconPath: category.iconPath,
            emoji: category.emoji || "🏷️",
            color: category.color || "#F8C91C",
            budget: amount,
            used: 0,
            remaining: amount,
          });
        }

        wx.setStorageSync(`bee_category_budgets_${ledgerId}`, updatedList);
        wx.hideLoading();
        wx.showToast({ title: "分类预算保存成功", icon: "success" });
        this.onCloseModal();
        this.loadBudgetData(false);
      }
    } catch (err) {
      wx.hideLoading();
      console.error("[BudgetPage] onSaveBudget error:", err);
      wx.showToast({ title: err.message || "保存失败，请重试", icon: "none" });
    }
  },

  // 删除当前预算 (使用统一 bee-confirm 弹窗)
  onDeleteCurrentBudget() {
    const { modalType, editingCategoryBudget } = this.data;
    const content =
      modalType === "total"
        ? "确定停用并清空月度总预算吗？"
        : `确定删除「${editingCategoryBudget ? editingCategoryBudget.categoryName : "该分类"}」的预算吗？`;

    this.setData({
      showDeleteConfirm: true,
      deleteConfirmContent: content,
      deleteBusy: false,
    });
  },

  onCancelDeleteBudget() {
    if (this.data.deleteBusy) return;
    this.setData({ showDeleteConfirm: false });
  },

  async onConfirmDeleteBudget() {
    const { modalType, editingCategoryBudget, categoryBudgets, ledgerId, deleteBusy } = this.data;
    if (deleteBusy) return;

    this.setData({ deleteBusy: true });
    try {
      if (modalType === "total") {
        await callCloud("ledger/budget/update", {
          ledgerId,
          budgetEnabled: false,
          monthlyBudget: 0,
        });
      } else if (editingCategoryBudget) {
        const updatedList = categoryBudgets.filter((item) => item.categoryId !== editingCategoryBudget.categoryId);
        wx.setStorageSync(`bee_category_budgets_${ledgerId}`, updatedList);
      }

      wx.showToast({ title: "已删除", icon: "success" });
      this.setData({
        showDeleteConfirm: false,
        deleteBusy: false,
      });
      this.onCloseModal();
      this.loadBudgetData(false);
    } catch (err) {
      this.setData({ deleteBusy: false });
      wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" });
    }
  },

  preventBubble() {},
  preventTouchMove() {},
});
