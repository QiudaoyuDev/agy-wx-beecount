// miniprogram/pkg-record/record/voice.js
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, getCategoryMeta } = require("../../utils/icons");
const { parseVoiceRecords } = require("../../utils/voice-record-parser");

const VOICE_CATEGORY_MEMORY_LIMIT = 200;

function getVoiceMemoryStorageKey(openid, ledgerId) {
  if (!openid || !ledgerId) return "";
  return `voice_cat_memory:${openid}:${ledgerId}`;
}

function loadVoiceCategoryMemory(openid, ledgerId) {
  const key = getVoiceMemoryStorageKey(openid, ledgerId);
  if (!key) return {};
  try {
    const raw = wx.getStorageSync(key);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch (err) {
    return {};
  }
}

function extractMemoryTerm(note) {
  const cleaned = String(note || "")
    .replace(/[\d.\s¥￥，,。；;！!？?]+/g, "")
    .replace(/^(?:买了|买|吃了|吃|喝了|喝|去|做)+/, "")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 12) return "";
  return cleaned;
}

function saveVoiceCategoryMemory(openid, ledgerId, records = []) {
  const key = getVoiceMemoryStorageKey(openid, ledgerId);
  if (!key || !Array.isArray(records) || !records.length) return;
  const picked = records.filter((r) => r && r._categoryManuallyPicked && r.categoryName && r.note);
  if (!picked.length) return;
  try {
    const existing = loadVoiceCategoryMemory(openid, ledgerId);
    const nowTs = Date.now();
    picked.forEach((r) => {
      const term = extractMemoryTerm(r.note);
      if (!term) return;
      if (r.categoryName === "其他" || r.categoryName === "其它") return;
      existing[term] = {
        type: r.type || "expense",
        categoryId: r.categoryId || "",
        categoryName: r.categoryName,
        updatedAt: nowTs,
      };
    });
    const keys = Object.keys(existing);
    if (keys.length > VOICE_CATEGORY_MEMORY_LIMIT) {
      keys
        .sort((a, b) => (existing[a].updatedAt || 0) - (existing[b].updatedAt || 0))
        .slice(0, keys.length - VOICE_CATEGORY_MEMORY_LIMIT)
        .forEach((k) => {
          delete existing[k];
        });
    }
    wx.setStorageSync(key, existing);
  } catch (err) {
    console.warn("saveVoiceCategoryMemory fail:", err);
  }
}

const EXAMPLE_PROMPTS = [
  { tag: "支出", tone: "expense", text: "中午吃牛肉面28块5，微信支付" },
  { tag: "收入", tone: "income", text: "今天发工资8500元，银行卡" },
  { tag: "多笔", tone: "batch", text: "早饭豆浆8块，午饭外卖32块5，昨天打车26" },
];

function getTodayYMD() {
  const bj = new Date(Date.now() + 8 * 3600000);
  return `${bj.getUTCFullYear()}-${String(bj.getUTCMonth() + 1).padStart(2, "0")}-${String(bj.getUTCDate()).padStart(2, "0")}`;
}

function getOffsetYMD(offset) {
  const [y, m, d] = getTodayYMD().split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + offset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function normalizeLedgerCategories(rawList = [], type = "expense") {
  const filtered = (Array.isArray(rawList) ? rawList : []).filter(
    (c) => c && c.type === type && c.deletionState !== "deleting" && c.level !== "parent"
  );
  filtered.sort((a, b) => {
    const sa = typeof a.sort === "number" ? a.sort : 999999;
    const sb = typeof b.sort === "number" ? b.sort : 999999;
    return sa - sb;
  });
  if (!filtered.length) {
    const defaults = type === "income" ? DEFAULT_INCOME_CATEGORIES : DEFAULT_EXPENSE_CATEGORIES;
    return defaults.map((d) => ({
      _id: "",
      name: d.name,
      icon: d.icon,
      iconPath: d.iconPath,
      family: d.family,
      softBg: d.softBg,
      ink: d.ink,
    }));
  }
  return filtered.map((c) => {
    const meta = getCategoryMeta(c.icon || c.name, c.colorFamily);
    return {
      _id: c._id || "",
      name: c.name,
      icon: c.icon || meta.icon,
      iconPath: meta.iconPath,
      family: meta.family,
      softBg: meta.softBg,
      ink: meta.ink,
      parentCategory: c.parentName || "",
      parentIcon: c.parentIcon || "",
    };
  });
}

function decorateDraft(item, expenseCats, incomeCats) {
  const pool = item.type === "income" ? incomeCats : expenseCats;
  const matched =
    pool.find((c) => (item.categoryId && c._id === item.categoryId) || c.name === item.categoryName) ||
    pool[pool.length - 1] ||
    {};
  const meta = getCategoryMeta(matched.icon || item.categoryIcon || item.categoryName, matched.family || item.categoryFamily);
  return {
    ...item,
    categoryId: matched._id || item.categoryId || "",
    categoryName: matched.name || item.categoryName,
    categoryLabel: matched.name || item.categoryName,
    categoryIcon: matched.icon || item.categoryIcon || meta.icon,
    categoryIconPath: matched.iconPath || meta.iconPath,
    categorySoftBg: matched.softBg || meta.softBg,
    categoryInk: matched.ink || meta.ink,
    parentCategory: matched.parentCategory || item.parentCategory || "",
    parentIcon: matched.parentIcon || item.parentIcon || "",
  };
}

function computeBatchSummary(records = []) {
  let expenseTotal = 0;
  let incomeTotal = 0;
  let issueCount = 0;
  records.forEach((r) => {
    const n = Number(r.amount);
    if (!r.amount || !Number.isFinite(n) || n <= 0) {
      issueCount += 1;
    } else if (r.type === "income") {
      incomeTotal += n;
    } else {
      expenseTotal += n;
    }
  });
  return {
    expenseTotalText: expenseTotal.toFixed(2),
    incomeTotalText: incomeTotal.toFixed(2),
    issueCount,
  };
}

Page({
  data: {
    stage: "input", // input | confirm | done | error
    ledgerId: "",
    ledgerName: "日常账本",
    ledgerTypeLabel: "个人",
    isReadonly: false,
    hideAmounts: false,

    examples: EXAMPLE_PROMPTS,

    transcript: "",
    transcriptExpanded: false,
    inputFocus: false,

    expenseCategories: [],
    incomeCategories: [],
    accounts: [],

    records: [],
    summary: {
      expenseTotalText: "0.00",
      incomeTotalText: "0.00",
      issueCount: 0,
    },
    savedCount: 0,
    submitErrorMessage: "",
    isSubmitting: false,

    // 底部半屏选择器
    sheetVisible: false,
    sheetType: "", // category | account
    sheetTitle: "",
    sheetTargetIndex: -1,
    sheetCategories: [],
    sheetAccounts: [],
    todayDate: getTodayYMD(),
  },

  onLoad() {
    this._unsubHideAmounts = null;
    this._contextRequestSeq = 0;

    if (typeof app.getHideAmounts === "function") {
      this.setData({ hideAmounts: Boolean(app.getHideAmounts()) });
    }
    if (typeof app.subscribeHideAmounts === "function") {
      this._unsubHideAmounts = app.subscribeHideAmounts((hidden) => {
        this.setData({ hideAmounts: Boolean(hidden) });
      });
    }

    this.syncLedgerContext();
  },

  onShow() {
    if (typeof app.getHideAmounts === "function") {
      const hidden = Boolean(app.getHideAmounts());
      if (hidden !== this.data.hideAmounts) {
        this.setData({ hideAmounts: hidden });
      }
    }
    const currentLedger = app.globalData && app.globalData.currentLedger;
    if (currentLedger && currentLedger._id && currentLedger._id !== this.data.ledgerId) {
      this.syncLedgerContext();
    }
  },

  onUnload() {
    if (typeof this._unsubHideAmounts === "function") {
      this._unsubHideAmounts();
      this._unsubHideAmounts = null;
    }
  },

  async syncLedgerContext() {
    const ledger = (app.globalData && app.globalData.currentLedger) || null;
    if (!ledger || !ledger._id) {
      this.setData({
        expenseCategories: normalizeLedgerCategories([], "expense"),
        incomeCategories: normalizeLedgerCategories([], "income"),
      });
      return;
    }

    const seq = ++this._contextRequestSeq;
    const isReadonly = ledger.role === "readonly";
    this.setData({
      ledgerId: ledger._id,
      ledgerName: ledger.name || "日常账本",
      ledgerTypeLabel: ledger.type === "shared" ? (isReadonly ? "访客只读" : "共享") : "个人",
      isReadonly,
      expenseCategories: normalizeLedgerCategories([], "expense"),
      incomeCategories: normalizeLedgerCategories([], "income"),
    });

    if (isReadonly) return;

    try {
      const [catRes, accRes] = await Promise.all([
        callCloud("category/list", { ledgerId: ledger._id }, { showError: false }),
        callCloud("asset/accounts/get", { ledgerId: ledger._id, scope: "ledger", forTransactions: true }, { showError: false }),
      ]);
      if (seq !== this._contextRequestSeq || this.data.ledgerId !== ledger._id) return;

      const rawCats = (catRes && Array.isArray(catRes.categories)) ? catRes.categories : [];
      const rawAccs = (accRes && Array.isArray(accRes.accounts)) ? accRes.accounts : [];
      this.setData({
        expenseCategories: normalizeLedgerCategories(rawCats, "expense"),
        incomeCategories: normalizeLedgerCategories(rawCats, "income"),
        accounts: rawAccs.map((a) => ({
          id: a.id || "",
          name: a.name || "",
          scope: a.scope || "personal",
          iconPath: a.iconPath || "",
        })),
      });
    } catch (err) {
      console.warn("voice syncLedgerContext fail:", err);
    }
  },

  focusInput() {
    if (this.data.isReadonly) return;
    this.setData({ inputFocus: true });
  },

  onTextareaBlur() {
    if (this.data.inputFocus) {
      this.setData({ inputFocus: false });
    }
  },

  pasteFromClipboard() {
    if (this.data.isReadonly) return;
    wx.getClipboardData({
      success: (res) => {
        const text = String((res && res.data) || "").trim();
        if (!text) {
          wx.showToast({ title: "剪贴板暂无可用文本", icon: "none" });
          return;
        }
        this.setData({ transcript: text });
      },
      fail: () => {
        wx.showToast({ title: "读取剪贴板失败，请手动粘贴", icon: "none" });
      },
    });
  },

  onTranscriptInput(e) {
    this.setData({ transcript: e.detail.value || "" });
  },

  clearTranscript() {
    this.setData({ transcript: "" });
  },

  onTapExample(e) {
    const text = e.currentTarget.dataset.text || "";
    if (!text) return;
    this.setData({ transcript: text, inputFocus: false });
    this.parseAndPreview(text);
  },

  onTapParse() {
    this.setData({ inputFocus: false });
    this.parseAndPreview(this.data.transcript);
  },

  onTapBottomInputAction() {
    if (String(this.data.transcript || "").trim()) {
      this.onTapParse();
    } else {
      this.focusInput();
    }
  },

  parseAndPreview(rawText) {
    if (this.data.isReadonly) return;
    const openid = (app.globalData && app.globalData.openid) || "";
    const userCategoryMemory = loadVoiceCategoryMemory(openid, this.data.ledgerId);
    const parsed = parseVoiceRecords(rawText, {
      expenseCategories: this.data.expenseCategories,
      incomeCategories: this.data.incomeCategories,
      accounts: this.data.accounts,
      userCategoryMemory,
    });
    if (!parsed.length) {
      wx.showToast({ title: "未识别出消费内容，请换个说法", icon: "none" });
      return;
    }
    const decorated = parsed.map((item) =>
      decorateDraft(item, this.data.expenseCategories, this.data.incomeCategories)
    );
    this.setData({
      stage: "confirm",
      transcriptExpanded: false,
      inputFocus: false,
      records: decorated,
      summary: computeBatchSummary(decorated),
    });
  },

  toggleTranscriptExpand() {
    this.setData({ transcriptExpanded: !this.data.transcriptExpanded });
  },

  reparseFromPreview() {
    this.parseAndPreview(this.data.transcript);
  },

  backToInput() {
    this.setData({ stage: "input", sheetVisible: false });
  },

  onSwitchType(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const nextType = e.currentTarget.dataset.type;
    const records = [...this.data.records];
    const target = records[idx];
    if (!target || target.type === nextType) return;

    const pool = nextType === "income" ? this.data.incomeCategories : this.data.expenseCategories;
    const other = pool.find((c) => c.name === "其他" || c.name === "其它") || pool[pool.length - 1] || {};
    records[idx] = decorateDraft(
      {
        ...target,
        type: nextType,
        categoryId: other._id || "",
        categoryName: other.name || (nextType === "income" ? "其它" : "其他"),
        categoryFallback: true,
      },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    this.setData({ records, summary: computeBatchSummary(records) });
  },

  onAmountInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const val = e.detail.value;
    const num = Number(val);
    const missingAmount = !val || !Number.isFinite(num) || num <= 0 || num > 99999999;
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = { ...records[idx], amount: val, missingAmount };
    this.setData({ records, summary: computeBatchSummary(records) });
  },

  onNoteInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const val = e.detail.value || "";
    const key = `records[${idx}].note`;
    this.setData({ [key]: val });
  },

  onDateChange(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const date = e.detail.value;
    if (!date) return;
    const today = getTodayYMD();
    const yesterday = getOffsetYMD(-1);
    const dateLabel = date === today ? "今天" : (date === yesterday ? "昨天" : date);
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = { ...records[idx], date, dateLabel };
    this.setData({ records });
  },

  onDeleteRecord(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const records = this.data.records.filter((_, i) => i !== idx);
    if (!records.length) {
      this.setData({ stage: "input", records: [] });
      return;
    }
    this.setData({ records, summary: computeBatchSummary(records) });
  },

  onAddEmptyRecord() {
    const def = this.data.expenseCategories[0] || { name: "餐饮" };
    const draft = decorateDraft(
      {
        localId: `voice_manual_${Date.now()}`,
        type: "expense",
        amount: "",
        categoryId: def._id || "",
        categoryName: def.name,
        categoryFallback: false,
        account: "",
        accountId: "",
        accountScope: "",
        date: getTodayYMD(),
        dateLabel: "今天",
        note: "",
        missingAmount: true,
      },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    const records = [...this.data.records, draft];
    this.setData({ records, summary: computeBatchSummary(records) });
  },

  openCategorySheet(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const item = this.data.records[idx];
    if (!item) return;
    const pool = item.type === "income" ? this.data.incomeCategories : this.data.expenseCategories;
    this.setData({
      sheetVisible: true,
      sheetType: "category",
      sheetTitle: item.type === "income" ? "选择收入分类" : "选择支出分类",
      sheetTargetIndex: idx,
      sheetCategories: pool,
    });
  },

  openAccountSheet(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (!this.data.records[idx]) return;
    this.setData({
      sheetVisible: true,
      sheetType: "account",
      sheetTitle: "选择账户",
      sheetTargetIndex: idx,
      sheetAccounts: [{ id: "", name: "不指定账户", scope: "" }, ...this.data.accounts],
    });
  },

  closeSheet() {
    this.setData({ sheetVisible: false });
  },

  onPickCategory(e) {
    const idx = this.data.sheetTargetIndex;
    const name = e.currentTarget.dataset.name;
    const id = e.currentTarget.dataset.id || "";
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = decorateDraft(
      { ...records[idx], categoryId: id, categoryName: name, categoryFallback: false, _categoryManuallyPicked: true },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    this.setData({ records, sheetVisible: false });
  },

  onPickAccount(e) {
    const idx = this.data.sheetTargetIndex;
    const id = e.currentTarget.dataset.id || "";
    const name = id ? e.currentTarget.dataset.name || "" : "";
    const scope = e.currentTarget.dataset.scope || "";
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = { ...records[idx], accountId: id, account: name, accountScope: scope };
    this.setData({ records, sheetVisible: false });
  },

  async submitRecords() {
    if (this.data.isReadonly || this.data.isSubmitting) return;
    const firstBadIdx = this.data.records.findIndex((r) => {
      const n = Number(r.amount);
      return !r.amount || !Number.isFinite(n) || n <= 0 || n > 99999999;
    });
    if (firstBadIdx !== -1) {
      const records = this.data.records.map((r, i) => (i === firstBadIdx ? { ...r, missingAmount: true } : r));
      this.setData({ records, summary: computeBatchSummary(records) });
      wx.showToast({ title: `第 ${firstBadIdx + 1} 笔金额无效或缺失，请补充`, icon: "none" });
      return;
    }

    const payloadRecords = this.data.records.map((r) => ({
      type: r.type,
      amount: Number(Number(r.amount).toFixed(2)),
      categoryId: r.categoryId || "",
      categoryName: r.categoryName || (r.type === "income" ? "其它" : "其他"),
      categoryLabel: r.categoryLabel || r.categoryName || (r.type === "income" ? "其它" : "其他"),
      categoryIcon: r.categoryIcon || "price-tag-3-line",
      parentCategory: r.parentCategory || "",
      parentIcon: r.parentIcon || "",
      note: String(r.note || "").slice(0, 200),
      account: r.account || "",
      accountId: r.accountId || "",
      accountScope: r.accountScope || "",
      date: r.date || getTodayYMD(),
    }));

    this.setData({ isSubmitting: true, submitErrorMessage: "" });
    try {
      const res = await callCloud(
        "record/batch-create",
        {
          ledgerId: this.data.ledgerId,
          records: payloadRecords,
        },
        {
          loadingText: payloadRecords.length > 1 ? `正在批量入账 ${payloadRecords.length} 笔…` : "正在保存账单…",
          showError: false,
        }
      );

      const openid = (app.globalData && app.globalData.openid) || "";
      saveVoiceCategoryMemory(openid, this.data.ledgerId, this.data.records);
      if (typeof app.invalidateDomain === "function") {
        if (this.data.ledgerId) app.invalidateDomain("ledger", this.data.ledgerId);
        if (openid) app.invalidateDomain("asset", openid);
      } else if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(this.data.ledgerId);
      }

      this.setData({
        isSubmitting: false,
        stage: "done",
        savedCount: (res && res.count) || payloadRecords.length,
      });
    } catch (err) {
      console.warn("record/batch-create fail:", err);
      this.setData({
        isSubmitting: false,
        stage: "error",
        submitErrorMessage: (err && err.message) || "网络波动导致入账未完成，您的草稿已保留",
      });
    }
  },

  backToConfirmFromError() {
    this.setData({ stage: "confirm" });
  },

  recordAnother() {
    this.setData({
      stage: "input",
      transcript: "",
      inputFocus: false,
      records: [],
      summary: { expenseTotalText: "0.00", incomeTotalText: "0.00", issueCount: 0 },
    });
  },

  goToIndex() {
    wx.switchTab({ url: "/pages/index/index" });
  },

  goBack() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/mine/mine" }),
    });
  },

  preventBubble() {},
});
