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
function readPrivacySetting() {
  try { return !!readMigratedStorage("hideAmounts"); } catch (_) { return false; }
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
    typeChangeNotice: "",
    conflictHint: "",
    remoteUpdateHint: "",
    appearance: {},
    appearanceVisible: true,
    privacyHidden: false,
    safeBottom: 0,
    // 统一二次确认弹层（替代原生系统确认框）
    showStateConfirm: false,
    stateConfirmTitle: "",
    stateConfirmContent: "",
    stateConfirmConfirmText: "确认",
    stateConfirmVariant: "normal",
    stateConfirmAction: "",
  },

  onLoad(options = {}) {
    const mode = options.mode === "create" || !options.id ? "create" : "edit";
    const accountId = options.id || "";
    this.setData({ mode, accountId, privacyHidden: readPrivacySetting() });
    wx.setNavigationBarTitle({ title: mode === "create" ? "新增账户" : "编辑账户" });
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({ safeBottom: sys.bottom || 0 });
    const hydrated = mode === "edit" && this.hydrateFromSnapshot(accountId);
    app.whenLoginReady(() => this.loadAccountData(hydrated));
  },

  hydrateFromSnapshot(accountId) {
    if (!accountId) return false;
    const currentOpenid = (app && app.globalData && app.globalData.openid) || "";
    const pending = app && app.globalData && app.globalData.pendingAccountEditSnapshot;
    if (pending && app && app.globalData) {
      app.globalData.pendingAccountEditSnapshot = null;
    }
    if (
      pending &&
      pending.accountId === accountId &&
      (!pending.openid || !currentOpenid || pending.openid === currentOpenid) &&
      (!pending.createdAt || Date.now() - Number(pending.createdAt) < 5 * 60 * 1000) &&
      pending.account &&
      pending.account.id === accountId
    ) {
      const list = Array.isArray(pending.accounts) && pending.accounts.length ? pending.accounts : [pending.account];
      this.applyAccount(pending.account, Number(pending.revision || 0), true, list);
      return true;
    }
    try {
      const cached = wx.getStorageSync(`bee_account_list_${currentOpenid || "anonymous"}`);
      if (Array.isArray(cached) && cached.length) {
        const hit = cached.find((item) => item && item.id === accountId);
        if (hit && hit.typeKey) {
          this.applyAccount(hit, 0, true, cached);
          return true;
        }
      }
    } catch (_) {}
    return false;
  },

  onShow() {
    // 金额隐私设置可能在资产页被改动；本页「临时显示」不反向写全局设置。
    if (!this._privacyRevealedLocally) this.setData({ privacyHidden: readPrivacySetting() });
    if (this.data.accountId && !this.data.loading && !this.data.saving) this.loadAccountData(true);
  },

  async loadAccountData(silent = false) {
    if (!silent) this.setData({ loading: true, loadError: "" });
    try {
      const result = await callCloud("asset/accounts/get", { includeDeleted: true }, { showError: false });
      const accounts = result.accounts || [];
      const revision = Number(result.revision || 0);

      // 静默重载只能刷新快照与版本，绝不覆盖用户尚未保存的表单。
      if (silent && this._dirty) {
        this.setData({
          allAccounts: accounts,
          assetRevision: revision,
          remoteUpdateHint: revision !== this.data.editingAssetRevision
            ? "账户列表已在其他设备更新，保存前请先核对下方提示" : "",
        });
        return;
      }

      if (this.data.mode === "edit") {
        const account = accounts.find((item) => item.id === this.data.accountId);
        if (!account) throw new Error("账户已不可用，请返回后刷新");
        this.applyAccount(account, revision, !silent, accounts);
      } else {
        this.setData({
          allAccounts: accounts,
          assetRevision: revision,
          editingAssetRevision: !this._dirty ? revision : (this.data.editingAssetRevision == null ? revision : this.data.editingAssetRevision),
          remoteUpdateHint: "",
        });
      }
      if (!silent) this.setData({ loading: false });
      if (!silent) this._dirty = false;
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
      editingAssetRevision: !this._dirty ? revision : (this.data.editingAssetRevision == null ? revision : this.data.editingAssetRevision),
      inputName: account.name || "",
      inputBalance,
      isNegative,
      modalCategory: type.category || account.category || "daily",
      selectedTypeIndex,
      selectedType: type,
      accountTypeChoices: choicesFor(type.category || account.category || "daily"),
      typeChangeNotice: "",
      conflictHint: "",
      remoteUpdateHint: "",
      ...(finishLoading ? { loading: false } : {}),
    });
  },

  onRetry() { this.loadAccountData(); },
  onToggleSign() { this._dirty = true; this.setData({ isNegative: !this.data.isNegative }); },
  onNameInput(e) { this._dirty = true; this.setData({ inputName: e.detail.value }); },
  onBalanceInput(e) {
    this._dirty = true;
    const value = e.detail.value;
    if (typeof value === "string" && value.startsWith("-")) {
      this.setData({ isNegative: true, inputBalance: value.replace(/^-/, "") });
    } else {
      this.setData({ inputBalance: value });
    }
  },
  onTogglePrivacy() {
    this._privacyRevealedLocally = !this.data.privacyHidden;
    this.setData({ privacyHidden: false });
  },

  onModalCategoryChange(e) {
    this._dirty = true;
    const category = e.currentTarget.dataset.category;
    if ((category !== "daily" && category !== "valuation") || category === this.data.modalCategory) return;
    const choices = choicesFor(category);
    const currentType = ACCOUNT_TYPES[this.data.selectedTypeIndex];
    const keep = currentType && currentType.category === category;
    const next = keep ? currentType : choices[0];
    // 不再静默重置：明确告知「类型已切换」以及余额标签含义随之变化。
    const typeChangeNotice = keep
      ? ""
      : `已切换为${category === "valuation" ? "估值账户" : "日常账户"}，账户类型改为「${(next && next.label) || "默认类型"}」；余额含义也已更新，请确认后再保存`;
    this.setData({
      modalCategory: category,
      accountTypeChoices: choices,
      selectedTypeIndex: next ? next.index : 0,
      selectedType: next || ACCOUNT_TYPES[0],
      typeChangeNotice,
    });
  },

  onSelectAccountType(e) {
    const index = Number(e.currentTarget.dataset.index);
    const type = ACCOUNT_TYPES[index];
    if (!type || type.category !== this.data.modalCategory) return;
    this._dirty = true;
    this.setData({ selectedTypeIndex: index, selectedType: type, typeChangeNotice: "" });
  },

  /** 保存失败时刷新真实 revision，避免用户反复用旧版本提交而反复失败。 */
  async refreshAssetRevision() {
    try {
      const fresh = await callCloud("asset/accounts/get", { includeDeleted: true }, { showError: false });
      const accounts = fresh.accounts || this.data.allAccounts;
      const revision = Number(fresh.revision || this.data.assetRevision);
      this.setData({
        allAccounts: accounts,
        assetRevision: revision,
        editingAssetRevision: revision,
        conflictHint: "账户列表已被其他成员更新，已为你同步最新数据；请核对后再次保存，草稿内容已保留。",
      });
    } catch (_) {
      // 刷新失败时保留原状态，由用户自行重试。
    }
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
        hidden: Boolean(current.hidden),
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

    this.setData({ saving: true, conflictHint: "" });
    try {
      const saved = await callCloud("asset/accounts/update", {
        accounts: updatedList,
        expectedRevision: this.data.mode === "edit" ? this.data.editingAssetRevision : this.data.assetRevision,
      }, { showError: false });
      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, updatedList);
      wx.showToast({ title: this.data.mode === "edit" ? "已保存" : "已创建", icon: "success" });
      this.setData({ saving: false, assetRevision: Number(saved.revision || 0) });
      this._dirty = false;
      wx.navigateBack();
    } catch (error) {
      this.setData({ saving: false });
      await this.refreshAssetRevision();
      wx.showToast({ title: error.message || "保存失败", icon: "none" });
    }
  },

  /** 隐藏 / 取消隐藏账户：统一确认弹层，删除与隐藏视觉分级。 */
  onHideAccount() {
    if (!this.data.account || this.data.accountStateBusy) return;
    if (this.data.account.hidden) {
      this.setData({
        showStateConfirm: true,
        stateConfirmTitle: "取消隐藏账户",
        stateConfirmContent: `取消隐藏账户「${this.data.account.name}」？取消隐藏后将重新展示在常规资产列表中。`,
        stateConfirmConfirmText: "确认取消隐藏",
        stateConfirmVariant: "normal",
        stateConfirmAction: "unhide",
      });
      return;
    }
    this.setData({
      showStateConfirm: true,
      stateConfirmTitle: "隐藏账户",
      stateConfirmContent: `隐藏账户「${this.data.account.name}」？隐藏后不会出现在常规资产列表中，但余额仍计入统计，历史记账保留；可在资产页「隐藏账户」中恢复显示。`,
      stateConfirmConfirmText: "确认隐藏",
      stateConfirmVariant: "normal",
      stateConfirmAction: "hide",
    });
  },

  onDeleteAccount() {
    if (!this.data.account || this.data.accountStateBusy) return;
    this.setData({
      showStateConfirm: true,
      stateConfirmTitle: "删除账户",
      stateConfirmContent: `确认删除账户「${this.data.account.name}」？删除后不计入资产，但历史账单仍保留；可在资产页「已删除账户」中恢复。有关联账单时删除会被阻止。`,
      stateConfirmConfirmText: "确认删除",
      stateConfirmVariant: "danger",
      stateConfirmAction: "delete",
    });
  },

  onCancelStateConfirm() {
    if (this.data.accountStateBusy) return;
    this.setData({ showStateConfirm: false, stateConfirmAction: "" });
  },

  async onConfirmStateConfirm() {
    const action = this.data.stateConfirmAction;
    if (!this.data.account || this.data.accountStateBusy || !action) return;
    this.setData({ accountStateBusy: true });
    try {
      if (action === "hide" || action === "unhide") {
        const nextHidden = action === "hide";
        const updatedList = this.data.allAccounts.map((item) => item.id === this.data.account.id ? { ...item, hidden: nextHidden } : item);
        await this.updateAccounts(updatedList, nextHidden ? "已隐藏" : "已取消隐藏");
      } else {
        await callCloud("asset/accounts/delete", { accountId: this.data.account.id, expectedRevision: this.data.editingAssetRevision }, { showError: false });
        wx.showToast({ title: "账户已删除", icon: "success" });
        this.setData({ showStateConfirm: false });
        wx.navigateBack();
      }
    } catch (error) {
      wx.showToast({ title: error.message || "操作失败", icon: "none" });
    } finally {
      this.setData({ accountStateBusy: false, stateConfirmAction: "" });
    }
  },

  async updateAccounts(accounts, successTitle) {
    try {
      await callCloud("asset/accounts/update", { accounts, expectedRevision: this.data.editingAssetRevision }, { showError: false });
      wx.setStorageSync(`bee_account_list_${app.globalData.openid || "anonymous"}`, accounts);
      wx.showToast({ title: successTitle, icon: "success" });
      this.setData({ showStateConfirm: false });
      wx.navigateBack();
    } catch (error) {
      await this.refreshAssetRevision();
      wx.showToast({ title: error.message || "操作失败", icon: "none" });
    }
  },
});
