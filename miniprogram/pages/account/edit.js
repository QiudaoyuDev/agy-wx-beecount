/**
 * 资产账户新增/编辑二级页面。
 * 通过 navigateTo 打开，使用系统导航返回上一层（账户列表或账户明细）。
 */
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { ACCOUNT_TYPES, accountTypeKey } = require("../../utils/account-types");
const { readMigratedStorage } = require("../../utils/storage-migration");

function choicesFor(category) {
  return ACCOUNT_TYPES.map((type, index) => ({ ...type, index })).filter((type) => type.category === category);
}

Page({
  data: {
    loading: true,
    loadError: "",
    saving: false,
    accountStateBusy: false,
    mode: "edit",
    accountId: "",
    account: null,
    allAccounts: [],
    assetRevision: 0,
    editingAssetRevision: null,
    inputName: "",
    inputBalance: "",
    isNegative: false,
    modalCategory: "daily",
    accountTypeChoices: choicesFor("daily"),
    selectedTypeIndex: 0,
    selectedType: ACCOUNT_TYPES[0],
    appearance: {},
    appearanceVisible: true,
    privacyHidden: false,
    safeBottom: 0,
  },

  onLoad(options = {}) {
    const mode = options.mode === "create" || !options.id ? "create" : "edit";
    const accountId = options.id || "";
    this.setData({ mode, accountId, privacyHidden: !!readMigratedStorage("hideAmounts") });
    wx.setNavigationBarTitle({ title: mode === "create" ? "新增账户" : "编辑账户" });
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({ safeBottom: sys.bottom || 0 });
    app.whenLoginReady(() => this.loadAccountData());
  },

  onShow() {
    if (this.data.accountId && !this.data.loading && !this.data.saving) this.loadAccountData(true);
  },

  async loadAccountData(silent = false) {
    if (!silent) this.setData({ loading: true, loadError: "" });
    try {
      const result = await callCloud("asset/accounts/get", { includeDeleted: true }, { showError: false });
      const accounts = result.accounts || [];
      const revision = Number(result.revision || 0);
      if (this.data.mode === "edit") {
        const account = accounts.find((item) => item.id === this.data.accountId);
        if (!account) throw new Error("账户已不可用，请返回后刷新");
        this.applyAccount(account, revision, !silent, accounts);
      } else if (!silent) {
        this.setData({
          allAccounts: accounts,
          assetRevision: revision,
          editingAssetRevision: revision,
          loading: false,
        });
      }
    } catch (error) {
      console.error("[AccountEditPage] load error:", error);
      if (!silent) this.setData({ loading: false, loadError: error.message || "账户信息加载失败，请返回重试" });
    }
  },

  applyAccount(account, revision, finishLoading, accounts) {
    const typeIndex = ACCOUNT_TYPES.findIndex((type) => type.key === accountTypeKey(account));
    const selectedTypeIndex = typeIndex >= 0 ? typeIndex : 0;
    const type = ACCOUNT_TYPES[selectedTypeIndex] || ACCOUNT_TYPES[0];
    const rawBal = Number(account.balance);
    const isNegative = Number.isFinite(rawBal) && rawBal < 0;
    const inputBalance = Number.isFinite(rawBal) ? String(Math.abs(rawBal)) : (account.balance == null ? "" : String(account.balance));

    this.setData({
      account,
      allAccounts: accounts || this.data.allAccounts,
      assetRevision: revision,
      editingAssetRevision: this.data.editingAssetRevision == null ? revision : this.data.editingAssetRevision,
      inputName: account.name || "",
      inputBalance,
      isNegative,
      modalCategory: type.category || account.category || "daily",
      selectedTypeIndex,
      selectedType: type,
      accountTypeChoices: choicesFor(type.category || account.category || "daily"),
      ...(finishLoading ? { loading: false } : {}),
    });
  },

  onRetry() { this.loadAccountData(); },
  onToggleSign() { this.setData({ isNegative: !this.data.isNegative }); },
  onNameInput(e) { this.setData({ inputName: e.detail.value }); },
  onBalanceInput(e) {
    const value = e.detail.value;
    if (typeof value === "string" && value.startsWith("-")) {
      this.setData({ isNegative: true, inputBalance: value.replace(/^-/, "") });
    } else {
      this.setData({ inputBalance: value });
    }
  },

  onModalCategoryChange(e) {
    const category = e.currentTarget.dataset.category;
    if ((category !== "daily" && category !== "valuation") || category === this.data.modalCategory) return;
    const choices = choicesFor(category);
    const first = choices[0];
    this.setData({ modalCategory: category, accountTypeChoices: choices, selectedTypeIndex: first ? first.index : 0, selectedType: first || ACCOUNT_TYPES[0] });
  },

  onSelectAccountType(e) {
    const index = Number(e.currentTarget.dataset.index);
    const type = ACCOUNT_TYPES[index];
    if (!type || type.category !== this.data.modalCategory) return;
    this.setData({ selectedTypeIndex: index, selectedType: type });
  },

  async onSave() {
    if (this.data.loading || this.data.saving) return;
    const name = String(this.data.inputName || "").trim();
    const rawAmount = Number(this.data.inputBalance);
    const type = ACCOUNT_TYPES[this.data.selectedTypeIndex];
    if (!name) return wx.showToast({ title: "请输入账户名称", icon: "none" });
    if (name.length > 12) return wx.showToast({ title: "账户名称最多12个字", icon: "none" });
    if (!type || !Number.isFinite(rawAmount)) return wx.showToast({ title: "请输入有效金额", icon: "none" });
    if (this.data.mode === "edit" && !this.data.account) return;

    const isNegative = !!this.data.isNegative;
    const amount = isNegative ? -Math.abs(rawAmount) : (rawAmount < 0 ? rawAmount : Math.abs(rawAmount));

    const updatedList = [...this.data.allAccounts];
    if (this.data.mode === "edit") {
      const current = this.data.account;
      const next = {
        ...current,
        name,
        type: type.key === accountTypeKey(current) ? (current.type || type.key) : type.key,
        typeKey: type.key,
        typeName: type.label,
        category: type.category,
        group: type.group,
        icon: type.icon,
        color: type.color,
        isLiability: type.isLiability,
        balance: amount,
        balanceAdjusted: Math.abs(amount - Number(current.balance || 0)) > 0.000001 || type.key !== accountTypeKey(current),
        hidden: false,
      };
      const index = updatedList.findIndex((item) => item.id === current.id);
      if (index < 0) return wx.showToast({ title: "账户已不可用，请返回刷新", icon: "none" });
      updatedList[index] = next;
    } else {
      if (updatedList.filter((item) => !item.hidden).length >= 16) return wx.showToast({ title: "最多支持创建16个账户", icon: "none" });
      updatedList.push({
        id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        name, typeKey: type.key, typeName: type.label, category: type.category,
        group: type.group, icon: type.icon, color: type.color,
        isLiability: type.isLiability, balance: amount, hidden: false,
      });
    }

    this.setData({ saving: true });
    try {
      const saved = await callCloud("asset/accounts/update", {
        accounts: updatedList,
        expectedRevision: this.data.mode === "edit" ? this.data.editingAssetRevision : this.data.assetRevision,
      }, { showError: false });
      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, updatedList);
      wx.showToast({ title: this.data.mode === "edit" ? "修改成功" : "添加成功", icon: "success" });
      this.setData({ saving: false, assetRevision: Number(saved.revision || 0) });
      wx.navigateBack();
    } catch (error) {
      this.setData({ saving: false });
      wx.showToast({ title: error.message || "保存失败", icon: "none" });
    }
  },

  async onHideAccount() {
    if (!this.data.account || this.data.accountStateBusy) return;
    const confirmed = await new Promise((resolve) => wx.showModal({
      title: "隐藏账户",
      content: `隐藏账户「${this.data.account.name}」？隐藏后账户不会展示在常规资产列表中，但历史记账仍保留。`,
      success: (result) => resolve(!!result.confirm),
    }));
    if (!confirmed) return;
    const updatedList = this.data.allAccounts.map((item) => item.id === this.data.account.id ? { ...item, hidden: true } : item);
    await this.updateAccounts(updatedList, "已隐藏");
  },

  async onDeleteAccount() {
    if (!this.data.account || this.data.accountStateBusy) return;
    const confirmed = await new Promise((resolve) => wx.showModal({
      title: "删除账户",
      content: `确认删除账户「${this.data.account.name}」？有关联账单时删除会被阻止。`,
      success: (result) => resolve(!!result.confirm),
    }));
    if (!confirmed) return;
    this.setData({ accountStateBusy: true });
    try {
      await callCloud("asset/accounts/delete", { accountId: this.data.account.id, expectedRevision: this.data.editingAssetRevision }, { showError: false });
      wx.showToast({ title: "账户已删除", icon: "success" });
      wx.navigateBack();
    } catch (error) {
      this.setData({ accountStateBusy: false });
      wx.showToast({ title: error.message || "删除失败", icon: "none" });
    }
  },

  async updateAccounts(accounts, successTitle) {
    this.setData({ accountStateBusy: true });
    try {
      await callCloud("asset/accounts/update", { accounts, expectedRevision: this.data.editingAssetRevision }, { showError: false });
      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, accounts);
      wx.showToast({ title: successTitle, icon: "success" });
      wx.navigateBack();
    } catch (error) {
      this.setData({ accountStateBusy: false });
      wx.showToast({ title: error.message || "操作失败", icon: "none" });
    }
  },
});
