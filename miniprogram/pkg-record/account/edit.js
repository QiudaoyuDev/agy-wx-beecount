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
    accountScope: "personal", // 'personal' | 'ledger'
    targetLedgerId: "",
    targetLedgerName: "",
    allowAllLedgers: true,
    allowedLedgerIds: [],
    ledgerChoices: [],
    writableLedgerChoices: [],
    ownerLedgerSheetItems: [],
    showMigrateSheet: false,
    showMigrateConfirm: false,
    migrateTargetLedgerId: "",
    migrateTargetLedgerName: "",
    migratingScope: false,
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
    // 问号规则说明弹窗
    showScopeHelp: false,
    scopeHelpTitle: "",
    scopeHelpContent: "",
  },

  onLoad(options = {}) {
    const mode = options.mode === "create" || !options.id ? "create" : "edit";
    const accountId = options.id || "";
    const currentLedger = (app && app.globalData && app.globalData.currentLedger) || null;
    const initialScope = options.scope === "ledger" ? "ledger" : "personal";
    const initialLedgerId = options.ledgerId
      ? decodeURIComponent(options.ledgerId)
      : (initialScope === "ledger" && currentLedger ? currentLedger._id || "" : "");
    this.setData({
      mode,
      accountId,
      accountScope: initialScope,
      targetLedgerId: initialLedgerId,
      targetLedgerName: currentLedger && currentLedger._id === initialLedgerId ? (currentLedger.name || "") : "",
      privacyHidden: readPrivacySetting(),
    });
    wx.setNavigationBarTitle({ title: mode === "create" ? "新增账户" : "编辑账户" });
    const sys = app.globalData.safeAreaInsets || {};
    this.setData({ safeBottom: sys.bottom || 0 });
    const hydrated = mode === "edit" && this.hydrateFromSnapshot(accountId);
    app.whenLoginReady(() => {
      this.loadLedgerChoices();
      this.loadAccountData(hydrated);
    });
  },

  getScopePayload() {
    return this.data.accountScope === "ledger" && this.data.targetLedgerId
      ? { scope: "ledger", ledgerId: this.data.targetLedgerId }
      : {};
  },

  getAccountStorageKey() {
    const openid = (app && app.globalData && app.globalData.openid) || "anonymous";
    return this.data.accountScope === "ledger" && this.data.targetLedgerId
      ? `bee_account_list_${openid}_${this.data.targetLedgerId}`
      : `bee_account_list_${openid}`;
  },

  async loadLedgerChoices() {
    try {
      const res = await callCloud("ledger/list", {}, { showError: false });
      const raw = (res && Array.isArray(res.ledgers)) ? res.ledgers : [];
      const currentLedger = app && app.globalData && app.globalData.currentLedger;
      const list = raw.length ? raw : (currentLedger && currentLedger._id ? [currentLedger] : []);
      const myOpenid = (app && app.globalData && app.globalData.openid) || "";
      const selectedSet = new Set(this.data.allowedLedgerIds || []);
      const ledgerChoices = list.map((item) => {
        let role = item.myRole || item.role || "";
        if (!role) {
          if (myOpenid && item.ownerOpenid === myOpenid) {
            role = "owner";
          } else if (myOpenid && Array.isArray(item.viewerOpenids) && item.viewerOpenids.includes(myOpenid)) {
            role = "readonly";
          } else {
            role = item.type === "shared" ? "member" : "owner";
          }
        }
        return {
          id: item._id,
          name: item.name || "未命名账本",
          type: item.type || "personal",
          isShared: item.type === "shared",
          role,
          canWrite: role === "owner" || role === "member",
          checked: selectedSet.has(item._id),
        };
      });
      const writableLedgerChoices = ledgerChoices.filter((item) => item.canWrite);
      const ownerLedgerSheetItems = ledgerChoices
        .filter((item) => item.role === "owner")
        .map((item) => ({
          id: item.id,
          label: item.name,
          description: item.isShared ? "共享账本" : "个人账本",
        }));
      let targetLedgerId = this.data.targetLedgerId;
      if (!targetLedgerId && writableLedgerChoices.length) {
        const preferred = writableLedgerChoices.find((item) => currentLedger && item.id === currentLedger._id) || writableLedgerChoices[0];
        targetLedgerId = preferred.id;
      }
      const targetLedger = ledgerChoices.find((item) => item.id === targetLedgerId);
      this.setData({
        ledgerChoices,
        writableLedgerChoices,
        ownerLedgerSheetItems,
        targetLedgerId,
        targetLedgerName: targetLedger ? targetLedger.name : this.data.targetLedgerName,
      });
    } catch (error) {
      console.warn("[AccountEditPage] loadLedgerChoices failed:", error);
    }
  },

  onSelectAccountScope(e) {
    if (this.data.mode === "edit") return;
    const nextScope = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.scope;
    if ((nextScope !== "personal" && nextScope !== "ledger") || nextScope === this.data.accountScope) return;
    if (nextScope === "ledger" && !this.data.writableLedgerChoices.length) {
      wx.showToast({ title: "暂无可绑定的账本", icon: "none" });
      return;
    }
    this.setData({ accountScope: nextScope });
    this.loadAccountData(true);
  },

  onSelectAllowMode(e) {
    const mode = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode;
    const allowAllLedgers = mode !== "custom";
    let allowedLedgerIds = this.data.allowedLedgerIds || [];
    if (!allowAllLedgers && !allowedLedgerIds.length && this.data.ledgerChoices.length) {
      allowedLedgerIds = this.data.ledgerChoices.map((item) => item.id);
    }
    const selectedSet = new Set(allowedLedgerIds);
    const ledgerChoices = (this.data.ledgerChoices || []).map((item) => ({ ...item, checked: selectedSet.has(item.id) }));
    this._dirty = true;
    this.setData({ allowAllLedgers, allowedLedgerIds, ledgerChoices });
  },

  onToggleAllowedLedger(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id) return;
    const nextSet = new Set(this.data.allowedLedgerIds || []);
    if (nextSet.has(id)) nextSet.delete(id);
    else nextSet.add(id);
    const allowedLedgerIds = [...nextSet];
    const ledgerChoices = (this.data.ledgerChoices || []).map((item) => ({ ...item, checked: nextSet.has(item.id) }));
    this._dirty = true;
    this.setData({ allowAllLedgers: false, allowedLedgerIds, ledgerChoices });
  },

  onSelectTargetLedger(e) {
    if (this.data.mode === "edit") return;
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (!id || id === this.data.targetLedgerId) return;
    const target = (this.data.writableLedgerChoices || []).find((item) => item.id === id);
    if (!target) return;
    this.setData({ targetLedgerId: id, targetLedgerName: target.name });
    this.loadAccountData(true);
  },

  onShowScopeHelp(e) {
    const topic = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.topic) || "ownership";
    const map = {
      ownership: {
        title: "账户归属说明",
        content: "个人账户跟人走，仅本人资产页可见，可跨多个账本记账；账本专属账户跟账本走，仅绑定账本可见，共享成员可共同查看与管理。个人账户在无跨账本流水时，可由账本创建者转为该账本专属。",
      },
      allowed: {
        title: "适用账本说明",
        content: "选择「全部」时，本人在自己参与的所有账本记账均可选用此账户；选择「指定」时，仅在勾选的账本中出现。其他成员看不到你的个人账户余额。",
      },
      ledger: {
        title: "所属账本说明",
        content: "仅显示你有权管理的账本。绑定后，该账本的创建者与共享成员均可查看、编辑或删除此专属账户；只读访客仅可查看余额与流水，其他账本不可见。",
      },
    };
    const info = map[topic] || map.ownership;
    this.setData({
      showScopeHelp: true,
      scopeHelpTitle: info.title,
      scopeHelpContent: info.content,
    });
  },

  onCloseScopeHelp() {
    this.setData({ showScopeHelp: false });
  },

  onOpenMigrateToLedger() {
    if (this.data.mode !== "edit" || this.data.accountScope !== "personal" || this.data.migratingScope || this.data.saving) return;
    if (this._dirty) {
      wx.showToast({ title: "请先保存当前修改后再转换归属", icon: "none" });
      return;
    }
    if (!this.data.ownerLedgerSheetItems || !this.data.ownerLedgerSheetItems.length) {
      wx.showToast({ title: "暂无由你创建的账本", icon: "none" });
      return;
    }
    this.setData({ showMigrateSheet: true });
  },

  onCloseMigrateSheet() {
    if (this.data.migratingScope) return;
    this.setData({ showMigrateSheet: false });
  },

  onSelectMigrateLedger(e) {
    const item = (e && e.detail && e.detail.item) || (e && e.detail) || {};
    const ledgerId = item.id || "";
    if (!ledgerId) return;
    this.setData({
      showMigrateSheet: false,
      showMigrateConfirm: true,
      migrateTargetLedgerId: ledgerId,
      migrateTargetLedgerName: item.label || "目标账本",
    });
  },

  onCancelMigrateConfirm() {
    if (this.data.migratingScope) return;
    this.setData({
      showMigrateConfirm: false,
      migrateTargetLedgerId: "",
      migrateTargetLedgerName: "",
    });
  },

  navigateBackToAssets() {
    let delta = 1;
    try {
      const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
      if (pages.length >= 2) {
        const prev = pages[pages.length - 2];
        const route = String((prev && (prev.route || prev.__route__)) || "");
        if (route.includes("pkg-record/account/detail")) {
          delta = 2;
        }
      }
    } catch (_) {}
    wx.navigateBack({
      delta,
      fail: () => {
        if (typeof wx.switchTab === "function") {
          wx.switchTab({ url: "/pages/account/account" });
        }
      },
    });
  },

  async onConfirmMigrateToLedger() {
    const { account, migrateTargetLedgerId, editingAssetRevision, migratingScope } = this.data;
    if (!account || !migrateTargetLedgerId || migratingScope) return;
    this.setData({ migratingScope: true });
    try {
      await callCloud("asset/accounts/migrate-to-ledger", {
        accountId: account.id,
        targetLedgerId: migrateTargetLedgerId,
        expectedUserRevision: editingAssetRevision != null ? editingAssetRevision : this.data.assetRevision,
      }, { showError: false, loadingText: "转换账户归属中…" });

      const openid = (app && app.globalData && app.globalData.openid) || "anonymous";
      try {
        const personalKey = `bee_account_list_${openid}`;
        const cached = wx.getStorageSync(personalKey);
        if (Array.isArray(cached)) {
          wx.setStorageSync(personalKey, cached.filter((item) => item && item.id !== account.id));
        }
      } catch (_) {}

      if (typeof app.invalidateDomain === "function") {
        app.invalidateDomain("asset", openid);
        app.invalidateDomain("asset", migrateTargetLedgerId);
        app.invalidateDomain("ledger", migrateTargetLedgerId);
      }
      if (app && app.globalData) {
        app.globalData.pendingAssetScopeSwitch = {
          scope: "ledger",
          ledgerId: migrateTargetLedgerId,
        };
      }

      this.setData({
        migratingScope: false,
        showMigrateConfirm: false,
      });
      this._dirty = false;
      if (app && app.globalData) {
        app.globalData.pendingAssetToast = "已转为账本专属";
      }
      this.navigateBackToAssets();
    } catch (error) {
      this.setData({ migratingScope: false, showMigrateConfirm: false });
      if (error && error.code === "ASSET_ACCOUNT_CONFLICT") {
        await this.refreshAssetRevision();
      }
      wx.showToast({ title: (error && error.message) || "转换失败，请稍后重试", icon: "none" });
    }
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
      const result = await callCloud("asset/accounts/get", { ...this.getScopePayload(), includeDeleted: true }, { showError: false });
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
    const cleanBal = Number.isFinite(rawBal) ? (Math.round(rawBal * 100) / 100 || 0) : NaN;
    const isNegative = Number.isFinite(cleanBal) && cleanBal < 0;
    const inputBalance = Number.isFinite(cleanBal) ? String(Math.abs(cleanBal)) : (account.balance == null ? "" : String(account.balance));

    const accountScope = account.scope === "ledger" ? "ledger" : "personal";
    const hasCustomAllowed = accountScope === "personal" && Array.isArray(account.allowedLedgerIds);
    const allowedLedgerIds = hasCustomAllowed ? account.allowedLedgerIds.slice() : [];
    const allowedSet = new Set(allowedLedgerIds);
    const ledgerChoices = (this.data.ledgerChoices || []).map((item) => ({ ...item, checked: allowedSet.has(item.id) }));

    this.setData({
      account,
      accountScope,
      targetLedgerId: accountScope === "ledger" ? (account.ledgerId || this.data.targetLedgerId) : this.data.targetLedgerId,
      allowAllLedgers: !hasCustomAllowed,
      allowedLedgerIds,
      ledgerChoices,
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
    const nextHidden = !this.data.privacyHidden;
    this._privacyRevealedLocally = !nextHidden;
    this.setData({ privacyHidden: nextHidden });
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
      const fresh = await callCloud("asset/accounts/get", { ...this.getScopePayload(), includeDeleted: true }, { showError: false });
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

    const isPersonalScope = this.data.accountScope !== "ledger";
    if (!isPersonalScope && !this.data.targetLedgerId) {
      return wx.showToast({ title: "请选择所属账本", icon: "none" });
    }
    if (isPersonalScope && !this.data.allowAllLedgers && (!this.data.allowedLedgerIds || !this.data.allowedLedgerIds.length)) {
      return wx.showToast({ title: "请至少选择一个适用账本", icon: "none" });
    }
    const nextAllowedLedgerIds = isPersonalScope
      ? (this.data.allowAllLedgers ? null : this.data.allowedLedgerIds.slice())
      : null;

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
        ...(isPersonalScope ? { allowedLedgerIds: nextAllowedLedgerIds } : {}),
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
        ...(isPersonalScope ? { allowedLedgerIds: nextAllowedLedgerIds } : {}),
      });
    }

    this.setData({ saving: true, conflictHint: "" });
    try {
      const saved = await callCloud("asset/accounts/update", {
        ...this.getScopePayload(),
        accounts: updatedList,
        expectedRevision: this.data.mode === "edit" ? this.data.editingAssetRevision : this.data.assetRevision,
      }, { showError: false });
      wx.setStorageSync(this.getAccountStorageKey(), updatedList);
      if (typeof app.invalidateDomain === "function") {
        app.invalidateDomain("asset", this.data.accountScope === "ledger" ? this.data.targetLedgerId : app.globalData.openid);
      }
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
        await callCloud("asset/accounts/delete", { ...this.getScopePayload(), accountId: this.data.account.id, expectedRevision: this.data.editingAssetRevision }, { showError: false });
        if (typeof app.invalidateDomain === "function") {
          app.invalidateDomain("asset", this.data.accountScope === "ledger" ? this.data.targetLedgerId : app.globalData.openid);
        }
        wx.showToast({ title: "账户已删除", icon: "success" });
        this.setData({ showStateConfirm: false });
        this.navigateBackToAssets();
      }
    } catch (error) {
      wx.showToast({ title: error.message || "操作失败", icon: "none" });
    } finally {
      this.setData({ accountStateBusy: false, stateConfirmAction: "" });
    }
  },

  async updateAccounts(accounts, successTitle) {
    try {
      await callCloud("asset/accounts/update", { ...this.getScopePayload(), accounts, expectedRevision: this.data.editingAssetRevision }, { showError: false });
      wx.setStorageSync(this.getAccountStorageKey(), accounts);
      if (typeof app.invalidateDomain === "function") {
        app.invalidateDomain("asset", this.data.accountScope === "ledger" ? this.data.targetLedgerId : app.globalData.openid);
      }
      wx.showToast({ title: successTitle, icon: "success" });
      this.setData({ showStateConfirm: false });
      wx.navigateBack();
    } catch (error) {
      await this.refreshAssetRevision();
      wx.showToast({ title: error.message || "操作失败", icon: "none" });
    }
  },
});
