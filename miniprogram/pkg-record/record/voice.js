// miniprogram/pkg-record/record/voice.js
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const { DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, getCategoryMeta } = require("../../utils/icons");
const { parseVoiceTranscript } = require("../../utils/voice-record-parser");
const { consumePendingVoiceTranscript } = require("../../utils/quick-record-bus");
const {
  getRecordRecognitionManager,
  mapRecordErrorMessage,
  ensureRecordPermission,
} = require("../../utils/wechat-si");

const VOICE_CATEGORY_MEMORY_LIMIT = 200;
const MAX_BATCH_SIZE = 30;
const AMOUNT_ISSUES = ["MISSING_AMOUNT", "INVALID_AMOUNT", "AMBIGUOUS_AMOUNT", "UNIT_PRICE_ONLY", "TOTAL_MISMATCH"];
const ISSUE_LABELS = {
  MISSING_AMOUNT: "请填写实际金额",
  INVALID_AMOUNT: "金额格式或币种不明确，请填写实际人民币金额",
  AMBIGUOUS_AMOUNT: "原文是约数或有多个金额，请核对实付金额",
  UNIT_PRICE_ONLY: "原文只有单价，请填写实际金额",
  TOTAL_MISMATCH: "合计和明细不一致，请逐笔核对",
  AMBIGUOUS_TYPE: "请确认是支出还是收入",
  INVALID_DATE: "日期不明确或无效，请选择实际日期",
  ACCOUNT_UNRESOLVED: "无法唯一确定账户，请选择账户",
  CATEGORY_UNRESOLVED: "分类已变更，请重新选择",
};
const NOTICE_LABELS = {
  NOT_COMPLETED: "这笔交易尚未发生或已取消，暂不入账",
  TRANSFER_UNSUPPORTED: "检测到账户划转，请使用转账",
  TRANSCRIPT_LIMIT: "原文超过 400 字，请拆开解析",
};

function getVoiceContext() {
  const { openid = "", currentLedger } = app.globalData || {};
  const ledger = currentLedger || {};
  const ledgerId = ledger._id || "";
  const key = openid && ledgerId ? `voice_pending_batch:${openid}:${ledgerId}` : "";
  return { openid, ledgerId, ledger, key };
}

function readPendingBatch({ key, ledgerId }) {
  const value = key ? wx.getStorageSync(key) : null;
  if (!value) return null;
  if (value.ledgerId !== ledgerId || !/^[a-zA-Z0-9_-]{16,96}$/.test(value.operationId || "") ||
      typeof value.operationId !== "string" || !Array.isArray(value.records) ||
      !value.records.length || value.records.length > MAX_BATCH_SIZE) {
    throw new Error("INVALID_PENDING_BATCH");
  }
  return value;
}

function makeOperationId() {
  const segments = Array.from({ length: 4 }, () =>
    Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0")
  );
  return `${Date.now().toString(36)}-${segments.join("")}`;
}

function getAmountCents(amount) {
  const text = String(amount ?? "").trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) return 0;
  const cents = Math.round(Number(text) * 100);
  return cents <= 9999999900 ? cents : 0;
}

function describeDraft(item) {
  const issues = [...new Set(item.issues || [])];
  const amountCents = getAmountCents(item.amount);
  if (!amountCents && !issues.some((code) => AMOUNT_ISSUES.includes(code))) {
    issues.push("MISSING_AMOUNT");
  }
  if (!item.date && !issues.includes("INVALID_DATE")) issues.push("INVALID_DATE");
  const blocking = issues.filter((code) => ISSUE_LABELS[code]);
  return {
    ...item, issues, amountCents,
    missingAmount: !amountCents,
    requiresAmountReview: blocking.some((code) => AMOUNT_ISSUES.includes(code)),
    requiresTypeReview: blocking.includes("AMBIGUOUS_TYPE"),
    issueText: blocking.map((code) => ISSUE_LABELS[code]).join("；"),
  };
}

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
  const exact = (item.categoryId && pool.find((c) => c._id === item.categoryId)) ||
    pool.find((c) => c.name === item.categoryName);
  const matched = exact ||
    pool.find((c) => c.name === "其他" || c.name === "其它") ||
    {};
  const meta = getCategoryMeta(matched.icon || item.categoryIcon || item.categoryName, matched.family || item.categoryFamily);
  return {
    ...item,
    categoryId: matched._id || "",
    categoryName: matched.name || item.categoryName,
    categoryLabel: matched.name || item.categoryName,
    categoryIcon: matched.icon || item.categoryIcon || meta.icon,
    categoryIconPath: matched.iconPath || meta.iconPath,
    categorySoftBg: matched.softBg || meta.softBg,
    categoryInk: matched.ink || meta.ink,
    categoryFallback: item.categoryFallback || !exact,
    parentCategory: matched.parentCategory || "",
    parentIcon: matched.parentIcon || "",
  };
}

function computeBatchSummary(records = []) {
  let expenseTotal = 0;
  let incomeTotal = 0;
  let issueCount = 0;
  records.forEach((r) => {
    if (r.issueText) {
      issueCount += 1;
    }
    if (r.type === "income") {
      incomeTotal += r.amountCents;
    } else {
      expenseTotal += r.amountCents;
    }
  });
  return {
    expenseTotalText: (expenseTotal / 100).toFixed(2),
    incomeTotalText: (incomeTotal / 100).toFixed(2),
    issueCount,
  };
}

Page({
  data: {
    stage: "input",
    ledgerId: "",
    ledgerName: "日常账本",
    ledgerTypeLabel: "个人",
    isReadonly: false,
    hideAmounts: false,
    metadataState: "idle",
    contextChanged: false,
    transcriptDirty: false,
    rateLimitModal: {
      visible: false,
      title: "",
      content: "",
      confirmText: "知道了",
    },
    canSubmit: false,
    notices: [],
    batchLimitExceeded: false,
    pendingCount: 0,

    examples: EXAMPLE_PROMPTS,

    transcript: "",
    transcriptExpanded: false,
    inputFocus: false,
    isRecording: false,
    isRecognizing: false,
    recordSeconds: 0,
    recordDurationText: "00:00",
    showMicPermissionModal: false,
    toastState: { show: false, text: "", variant: "info" },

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
    aiParsing: false,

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
    this._aiParseSeq = 0;
    this._previewSource = "local";

    if (typeof app.getHideAmounts === "function") {
      this.setData({ hideAmounts: Boolean(app.getHideAmounts()) });
    }
    if (typeof app.subscribeHideAmounts === "function") {
      this._unsubHideAmounts = app.subscribeHideAmounts((hidden) => {
        this.setData({ hideAmounts: Boolean(hidden) });
      });
    }

    this.syncLedgerContext();
    this.consumeIncomingVoiceTranscript();
  },

  onShow() {
    if (typeof app.getHideAmounts === "function") {
      const hidden = Boolean(app.getHideAmounts());
      if (hidden !== this.data.hideAmounts) {
        this.setData({ hideAmounts: hidden });
      }
    }
    const context = getVoiceContext();
    if (context.key !== this._contextKey || (context.ledger.role === "readonly") !== this.data.isReadonly) {
      this.syncLedgerContext();
    }
    this.consumeIncomingVoiceTranscript();
  },

  consumeIncomingVoiceTranscript() {
    const { openid, ledgerId, ledger } = getVoiceContext();
    const text = consumePendingVoiceTranscript(app, openid, ledgerId);
    if (!text) return;
    if ((ledger && ledger.role === "readonly") || this.data.hideAmounts || this._pendingBatch) {
      return;
    }
    this.setData({ transcript: text, inputFocus: false });
    this.parseAndPreview(text);
  },

  onHide() {
    if (this.data.isRecording) {
      this.stopVoiceRecognition();
    }
  },

  onUnload() {
    this._closed = true;
    this._voiceSessionToken = (this._voiceSessionToken || 0) + 1;
    this._clearRecordTimer();
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    if (this.data.isRecording && this._recoManager && typeof this._recoManager.stop === "function") {
      try {
        this._recoManager.stop();
      } catch (err) {}
    }
    this._recoManager = null;
    this._contextRequestSeq += 1;
    this._aiParseSeq = (this._aiParseSeq || 0) + 1;
    if (typeof this._unsubHideAmounts === "function") {
      this._unsubHideAmounts();
      this._unsubHideAmounts = null;
    }
  },

  async syncLedgerContext() {
    const context = getVoiceContext();
    const { ledger, ledgerId, openid, key } = context;
    const accountChanged = Boolean(this._contextOpenid && this._contextOpenid !== openid);
    const scopeChanged = this._contextKey !== key;
    const contextChanged = !accountChanged && scopeChanged && Boolean(this._contextKey && this.data.transcript);
    const isReadonly = ledger.role === "readonly";
    if (scopeChanged) {
      this._previewText = "";
      this._previewKey = "";
      this._previewSource = "local";
      this._aiParseSeq = (this._aiParseSeq || 0) + 1;
      this._contextKey = key;
      this._contextOpenid = openid;
      this._pendingBatch = null;
      this.setData({
        stage: "input",
        records: [],
        notices: [],
        pendingCount: 0,
        aiParsing: false,
        transcript: accountChanged ? "" : this.data.transcript,
        transcriptDirty: false,
        transcriptExpanded: false,
        contextChanged,
        accounts: [],
        expenseCategories: normalizeLedgerCategories([], "expense"),
        incomeCategories: normalizeLedgerCategories([], "income"),
      });
    }
    const seq = ++this._contextRequestSeq;
    this.setData({
      ledgerId,
      ledgerName: ledger.name || "日常账本",
      ledgerTypeLabel: ledger.type === "shared" ? (isReadonly ? "访客只读" : "共享") : "个人",
      isReadonly,
      metadataState: key && !isReadonly ? "loading" : "idle",
      canSubmit: false,
      sheetVisible: false,
    });

    if (!key) return;
    const active = () => seq === this._contextRequestSeq && getVoiceContext().key === key;
    try {
      const pending = readPendingBatch(context);
      this._pendingBatch = pending;
      if (pending) {
        this.setData({ stage: "pending", pendingCount: pending.records.length, submitErrorMessage: "" });
      } else if (this.data.stage === "storageError") {
        this.setData({ stage: this.data.records.length ? "confirm" : "input", submitErrorMessage: "" });
      }
    } catch (error) {
      this.setData({
        stage: "storageError",
        submitErrorMessage: "暂时无法读取本机待确认批次，请重试。",
      });
      return;
    }
    if (isReadonly) return;

    try {
      const [catRes, accRes] = await Promise.all([
        callCloud("category/list", { ledgerId }, { showError: false }),
        callCloud("asset/accounts/get", { ledgerId, scope: "ledger", forTransactions: true }, { showError: false }),
      ]);
      if (!active()) return;
      if (!catRes || !Array.isArray(catRes.categories) || !accRes || !Array.isArray(accRes.accounts)) {
        throw new Error("INVALID_LEDGER_METADATA");
      }
      this.setData({
        expenseCategories: normalizeLedgerCategories(catRes.categories, "expense"),
        incomeCategories: normalizeLedgerCategories(catRes.categories, "income"),
        accounts: accRes.accounts.filter((a) => a && a.id && a.name).map((a) => ({
          id: a.id || "",
          name: a.name || "",
          scope: a.scope || "personal",
          iconPath: a.iconPath || "",
        })),
        metadataState: "ready",
      });
      if (this.data.stage === "confirm") this.refreshDraftMetadata();
    } catch (err) {
      if (active()) this.setData({ metadataState: "error", canSubmit: false });
    }
  },

  refreshDraftMetadata() {
    const { expenseCategories, incomeCategories, records, accounts } = this.data;
    if (this._previewSource === "ai") {
      const nextAi = records.map((record) => {
        let updated = record;
        if (record._accountManuallyPicked && record.accountId &&
            !accounts.some((a) => a.id === record.accountId && a.scope === record.accountScope)) {
          updated = { ...updated, issues: [...updated.issues, "ACCOUNT_UNRESOLVED"] };
        }
        const decorated = decorateDraft(updated, expenseCategories, incomeCategories);
        if (record._categoryManuallyPicked && record.categoryId && decorated.categoryId !== record.categoryId) {
          decorated.issues = [...decorated.issues, "CATEGORY_UNRESOLVED"];
        }
        return decorated;
      });
      this.setRecords(nextAi);
      return;
    }
    const parsed = this.parseTranscript(this._previewText).drafts;
    const next = records.map((record) => {
      const fresh = parsed[record._sourceIndex];
      let updated = record;
      if (fresh && !record._accountManuallyPicked) {
        updated = {
          ...updated,
          account: fresh.account,
          accountId: fresh.accountId,
          accountScope: fresh.accountScope,
          issues: [
            ...updated.issues.filter((code) => code !== "ACCOUNT_UNRESOLVED"),
            ...fresh.issues.filter((code) => code === "ACCOUNT_UNRESOLVED"),
          ],
        };
      }
      if (record._accountManuallyPicked && record.accountId &&
          !accounts.some((a) => a.id === record.accountId && a.scope === record.accountScope)) {
        updated = { ...updated, issues: [...updated.issues, "ACCOUNT_UNRESOLVED"] };
      }
      const useFreshCategory = fresh && !record._categoryManuallyPicked && !record._typeManuallyPicked;
      if (useFreshCategory) {
        updated = { ...updated, categoryId: fresh.categoryId, categoryName: fresh.categoryName,
          categoryFallback: fresh.categoryFallback };
      }
      const decorated = decorateDraft(updated, expenseCategories, incomeCategories);
      if (record._categoryManuallyPicked && record.categoryId && decorated.categoryId !== record.categoryId) {
        decorated.issues = [...decorated.issues, "CATEGORY_UNRESOLVED"];
      }
      return decorated;
    });
    this.setRecords(next);
  },

  setRecords(records, extra = {}) {
    const next = records.map(describeDraft);
    const summary = computeBatchSummary(next);
    this.setData({
      records: next,
      summary,
      batchLimitExceeded: next.length > MAX_BATCH_SIZE,
      canSubmit: this.data.metadataState === "ready" && !(extra.transcriptDirty ?? this.data.transcriptDirty)
        && next.length > 0 && next.length <= MAX_BATCH_SIZE && summary.issueCount === 0,
      ...extra,
    });
  },

  focusInput() {
    if (this.data.isReadonly || this.data.hideAmounts) return;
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
        if (text.length > 400) {
          wx.showToast({ title: "原文超过 400 字，请拆开后粘贴", icon: "none" });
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
    const transcript = e.detail.value || "";
    if (transcript.length > 400) return;
    if (this.data.stage === "confirm") {
      this.setRecords(this.data.records, { transcript, transcriptDirty: transcript.trim() !== this._previewText });
    } else {
      this.setData({ transcript });
    }
  },

  clearTranscript() {
    this.setData({ transcript: "" });
  },

  onTapExample(e) {
    const text = e.currentTarget.dataset.text || "";
    if (!text) return;
    this.setData({ transcript: text, inputFocus: false });
  },

  onTapParse() {
    this.setData({ inputFocus: false });
    this.parseAndPreview(this.data.transcript);
  },

  showBrandToast(text, variant = "info", duration = 2200) {
    if (!text || this._closed) return;
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    this.setData({
      toastState: { show: true, text: String(text), variant: variant || "info" },
    });
    this._toastTimer = setTimeout(() => {
      this._toastTimer = null;
      if (!this._closed) {
        this.setData({ "toastState.show": false });
      }
    }, duration);
  },

  _clearRecordTimer() {
    if (this._recordTimer) {
      clearInterval(this._recordTimer);
      this._recordTimer = null;
    }
  },

  _startRecordTimer() {
    this._clearRecordTimer();
    this._recordStartedAt = Date.now();
    this.setData({ recordSeconds: 0, recordDurationText: "00:00" });
    this._recordTimer = setInterval(() => {
      if (this._closed || !this.data.isRecording) {
        this._clearRecordTimer();
        return;
      }
      const sec = Math.min(60, Math.floor((Date.now() - this._recordStartedAt) / 1000));
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      this.setData({ recordSeconds: sec, recordDurationText: `${mm}:${ss}` });
    }, 500);
  },

  _ensureRecoManager() {
    const manager = getRecordRecognitionManager();
    if (!manager) return null;
    const token = (this._voiceSessionToken = (this._voiceSessionToken || 0) + 1);
    const isActiveSession = () => !this._closed && token === this._voiceSessionToken;

    manager.onStart = () => {
      if (!isActiveSession()) return;
      this._startingVoice = false;
      this.setData({ isRecording: true, isRecognizing: false, inputFocus: false });
      this._startRecordTimer();
    };

    manager.onStop = (res = {}) => {
      if (!isActiveSession()) return;
      this._startingVoice = false;
      this._clearRecordTimer();
      const recognized = String(res.result || "").trim();
      this.setData({ isRecording: false, isRecognizing: false, recordSeconds: 0, recordDurationText: "00:00" });
      if (!recognized) {
        this.showBrandToast("未识别到语音内容，请再试一次", "info");
        return;
      }
      const current = String(this.data.transcript || "").trim();
      const combined = current ? `${current}，${recognized}` : recognized;
      const nextTranscript = combined.length > 400 ? combined.slice(0, 400) : combined;
      if (combined.length > 400) {
        this.showBrandToast("内容已截断至 400 字", "info");
      }
      this.setData({ transcript: nextTranscript, inputFocus: false });
      if (!current && !this.data.hideAmounts && this.data.stage === "input") {
        this.parseAndPreview(nextTranscript);
      }
    };

    manager.onError = (res = {}) => {
      if (!isActiveSession()) return;
      this._startingVoice = false;
      this._clearRecordTimer();
      const retcode = res.retcode;
      this.setData({ isRecording: false, isRecognizing: false, recordSeconds: 0, recordDurationText: "00:00" });
      if (retcode === -30011 || retcode === -30012) return;
      this.showBrandToast(mapRecordErrorMessage(retcode, res.msg), "error");
    };

    this._recoManager = manager;
    return manager;
  },

  async startVoiceRecognition() {
    if (this.data.isReadonly || this.data.hideAmounts || this._sending || this.data.aiParsing) return;
    if (this.data.isRecording || this.data.isRecognizing || this._startingVoice) return;
    this._startingVoice = true;
    try {
      const perm = await ensureRecordPermission();
      if (this._closed) return;
      if (!perm.granted) {
        this._startingVoice = false;
        if (perm.needOpenSetting) {
          this.setData({ showMicPermissionModal: true });
        } else {
          this.showBrandToast("请授权麦克风权限后使用语音记账", "info");
        }
        return;
      }
      const manager = this._ensureRecoManager();
      if (!manager) {
        this._startingVoice = false;
        this.showBrandToast("当前环境暂不支持语音识别，请直接输入", "info");
        this.focusInput();
        return;
      }
      manager.start({ duration: 60000, lang: "zh_CN" });
    } catch (err) {
      this._startingVoice = false;
      this._clearRecordTimer();
      this.setData({ isRecording: false, isRecognizing: false });
      this.showBrandToast("启动语音识别失败，请重试", "error");
    }
  },

  stopVoiceRecognition() {
    if (!this.data.isRecording || !this._recoManager || typeof this._recoManager.stop !== "function") {
      return;
    }
    this._clearRecordTimer();
    this.setData({ isRecording: false, isRecognizing: true });
    try {
      this._recoManager.stop();
    } catch (err) {
      this.setData({ isRecognizing: false });
    }
  },

  onTapVoiceButton() {
    if (this.data.isRecording) {
      this.stopVoiceRecognition();
    } else {
      this.startVoiceRecognition();
    }
  },

  closeMicPermissionModal() {
    this.setData({ showMicPermissionModal: false });
  },

  onConfirmMicPermission() {
    this.setData({ showMicPermissionModal: false });
    if (typeof wx.openSetting === "function") {
      wx.openSetting({});
    }
  },

  onTapBottomInputAction() {
    if (this.data.isRecording || !String(this.data.transcript || "").trim()) {
      this.onTapVoiceButton();
    } else {
      this.onTapParse();
    }
  },

  parseTranscript(rawText) {
    const { openid, ledgerId } = getVoiceContext();
    return parseVoiceTranscript(rawText, {
      expenseCategories: this.data.expenseCategories,
      incomeCategories: this.data.incomeCategories,
      accounts: this.data.accounts,
      userCategoryMemory: loadVoiceCategoryMemory(openid, ledgerId),
    });
  },

  parseAndPreview(rawText) {
    if (this.data.isReadonly || this._pendingBatch || this._sending) return;
    const context = getVoiceContext();
    if (!context.key || context.key !== this._contextKey) {
      this.syncLedgerContext();
      return;
    }
    const parsed = this.parseTranscript(rawText);
    const trimmedText = String(rawText || "").trim();
    console.info("[VoiceParse]", {
      entry: "local_button",
      matchedBy: "client_local",
      transcriptLength: trimmedText.length,
      draftCount: parsed.drafts.length,
      noticeCount: parsed.notices.length,
    });
    if (!parsed.drafts.length && !parsed.notices.length) {
      this.showBrandToast("未识别出消费内容，请换个说法", "info");
      return;
    }
    const decorated = parsed.drafts.map((item, index) =>
      decorateDraft({ ...item, _sourceIndex: index }, this.data.expenseCategories, this.data.incomeCategories)
    );
    this._previewText = String(rawText || "").trim();
    this._previewKey = context.key;
    this._previewSource = "local";
    this.setRecords(decorated, {
      stage: "confirm",
      transcriptExpanded: false,
      inputFocus: false,
      transcriptDirty: false,
      contextChanged: false,
      notices: parsed.notices.map((notice, index) => ({ ...notice, id: index, label: NOTICE_LABELS[notice.code] })),
    });
  },

  onTapAiParse() {
    this.setData({ inputFocus: false });
    this.parseWithAi(this.data.transcript);
  },

  async parseWithAi(rawText) {
    if (this.data.isReadonly || this._pendingBatch || this._sending || this.data.aiParsing) return;
    const text = String(rawText || "").trim();
    if (!text) {
      wx.showToast({ title: "请先输入或说出需要记账的内容", icon: "none" });
      return;
    }
    if (text.length > 400) {
      wx.showToast({ title: "原文超过 400 字，请拆开后解析", icon: "none" });
      return;
    }
    const context = getVoiceContext();
    if (!context.key || context.key !== this._contextKey) {
      this.syncLedgerContext();
      return;
    }

    const seq = (this._aiParseSeq = (this._aiParseSeq || 0) + 1);
    this.setData({ aiParsing: true, inputFocus: false });
    try {
      const res = await callCloud(
        "ai/voice/parse",
        {
          ledgerId: context.ledgerId,
          transcript: text,
          today: getTodayYMD(),
        },
        { showError: false, timeoutMs: 18000 }
      );
      if (this._closed || seq !== this._aiParseSeq || getVoiceContext().key !== context.key) {
        return;
      }

      const rawRecords = res && Array.isArray(res.records) ? res.records : [];
      const rawNotices = res && Array.isArray(res.notices) ? res.notices : [];
      const modelName = (res && res.model) || "";
      console.info("[VoiceParse]", {
        entry: "ai_button",
        matchedBy: modelName === "local-regex" ? "cloud_regex" : "gemini_ai",
        model: modelName,
        transcriptLength: text.length,
        recordCount: rawRecords.length,
        noticeCount: rawNotices.length,
      });
      if (!rawRecords.length && !rawNotices.length) {
        wx.showToast({ title: "AI 未识别出可入账内容，请换个说法", icon: "none" });
        return;
      }

      const today = getTodayYMD();
      const yesterday = getOffsetYMD(-1);
      const decorated = rawRecords.map((item, index) => {
        const date = item.date || "";
        const dateLabel = date === today ? "今天" : (date === yesterday ? "昨天" : date);
        const draft = {
          localId: `ai_${index}_${Date.now()}`,
          _sourceIndex: index,
          type: item.type === "income" ? "income" : "expense",
          amount:
            typeof item.amount === "number" && Number.isFinite(item.amount) && item.amount > 0
              ? String(Math.round(item.amount * 100) / 100)
              : "",
          categoryId: item.categoryId || "",
          categoryName: item.categoryName || "",
          categoryFallback: !item.categoryId && !item.categoryName,
          account: item.accountName || "",
          accountId: item.accountId || "",
          accountScope: item.accountScope || "",
          date,
          dateLabel,
          note: item.note || "",
          sourceText: item.sourceText || "",
          issues: Array.isArray(item.issues) ? [...item.issues] : [],
        };
        return decorateDraft(draft, this.data.expenseCategories, this.data.incomeCategories);
      });

      this._previewText = text;
      this._previewKey = context.key;
      this._previewSource = "ai";
      this.setRecords(decorated, {
        stage: "confirm",
        transcriptExpanded: false,
        inputFocus: false,
        transcriptDirty: false,
        contextChanged: false,
        notices: rawNotices.map((notice, index) => ({
          ...notice,
          id: index,
          label: NOTICE_LABELS[notice.code] || notice.sourceText || "暂不入账",
        })),
      });
    } catch (error) {
      if (this._closed || seq !== this._aiParseSeq) return;
      const code = (error && error.code) || "";
      console.info("[VoiceParse]", {
        entry: "ai_button",
        matchedBy: "error",
        code: code || "UNKNOWN",
        transcriptLength: text.length,
      });
      if (code === "VOICE_RATE_LIMITED_MINUTE" || code === "VOICE_RATE_LIMITED_DAY") {
        this.showRateLimitModal(code);
        return;
      }
      let title = (error && error.message) || "AI 解析失败，请重试或改用本地解析";
      if (code === "AI_NOT_CONFIGURED") {
        title = "AI 语音解析未配置，请先设置 GEMINI_API_KEY";
      } else if (code === "AI_SERVICE_BUSY") {
        title = "AI 服务繁忙，可先用本地解析或稍后重试";
      } else if (code === "TIMEOUT" || /timeout/i.test(title)) {
        title = "AI 解析超时，可先用本地解析或重试";
      } else if (code === "READONLY_LEDGER" || code === "FORBIDDEN") {
        title = "当前账本为只读，无法记账";
      }
      wx.showToast({ title, icon: "none" });
    } finally {
      if (!this._closed && seq === this._aiParseSeq) {
        this.setData({ aiParsing: false });
      }
    }
  },

  showRateLimitModal(code) {
    if (code === "VOICE_RATE_LIMITED_DAY") {
      this.setData({
        rateLimitModal: {
          visible: true,
          title: "今日语音解析次数已采满",
          content: "今天已为你进行 50 次 AI 语音解析啦！可继续使用本地解析，明天小蜜蜂再来帮你整理～",
          confirmText: "明天再来",
        },
      });
      return;
    }
    this.setData({
      rateLimitModal: {
        visible: true,
        title: "小蜜蜂采蜜太勤快啦",
        content: "1 分钟内最多可使用 5 次 AI 语音解析，让小蜜蜂歇口气，可先使用本地解析或稍等片刻再来～",
        confirmText: "知道了",
      },
    });
  },

  onCloseRateLimitModal() {
    this.setData({ "rateLimitModal.visible": false });
  },

  toggleTranscriptExpand() {
    if (this.data.hideAmounts) return;
    this.setData({ transcriptExpanded: !this.data.transcriptExpanded });
  },

  reparseFromPreview() {
    this.parseAndPreview(this.data.transcript);
  },

  backToInput() {
    if (this._sending || this._pendingBatch) return;
    this.setData({ stage: "input", sheetVisible: false });
  },

  onSwitchType(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const nextType = e.currentTarget.dataset.type;
    const records = [...this.data.records];
    const target = records[idx];
    if (!target || !["income", "expense"].includes(nextType)) return;
    const updated = {
      ...target,
      _typeManuallyPicked: true,
      issues: target.issues.filter((code) => code !== "AMBIGUOUS_TYPE"),
    };
    if (target.type === nextType) {
      records[idx] = updated;
      this.setRecords(records);
      return;
    }

    const pool = nextType === "income" ? this.data.incomeCategories : this.data.expenseCategories;
    const other = pool.find((c) => c.name === "其他" || c.name === "其它") || pool[pool.length - 1] || {};
    records[idx] = decorateDraft(
      {
        ...updated,
        type: nextType,
        categoryId: other._id || "",
        categoryName: other.name || (nextType === "income" ? "其它" : "其他"),
        categoryFallback: true,
        _categoryManuallyPicked: false,
      },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    this.setRecords(records);
  },

  onAmountInput(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const val = e.detail.value;
    const records = [...this.data.records];
    if (!records[idx]) return;
    const valid = getAmountCents(val) > 0;
    records[idx] = {
      ...records[idx], amount: val,
      issues: [
        ...records[idx].issues.filter((code) => !AMOUNT_ISSUES.includes(code)),
        ...(valid ? [] : [val ? "INVALID_AMOUNT" : "MISSING_AMOUNT"]),
      ],
    };
    this.setRecords(records);
  },

  onConfirmAmount(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const item = this.data.records[idx];
    if (this.data.hideAmounts || !item || !item.amountCents) return;
    this.onAmountInput({ currentTarget: e.currentTarget, detail: { value: item.amount } });
  },

  onConfirmType(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.records[index];
    if (!item) return;
    this.onSwitchType({ currentTarget: { dataset: { index, type: item.type } } });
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
    const today = getTodayYMD();
    if (!date || date > today) return;
    const yesterday = getOffsetYMD(-1);
    const dateLabel = date === today ? "今天" : (date === yesterday ? "昨天" : date);
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = {
      ...records[idx], date, dateLabel,
      issues: records[idx].issues.filter((code) => code !== "INVALID_DATE"),
    };
    this.setRecords(records);
  },

  onDeleteRecord(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const records = this.data.records.filter((_, i) => i !== idx);
    this.setRecords(records, { stage: records.length || this.data.notices.length ? "confirm" : "input" });
  },

  onAddEmptyRecord() {
    if (this.data.records.length >= MAX_BATCH_SIZE) {
      wx.showToast({ title: "一次最多记 30 笔，请分批记账", icon: "none" });
      return;
    }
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
        issues: ["MISSING_AMOUNT"],
      },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    const records = [...this.data.records, draft];
    this.setRecords(records);
  },

  openCategorySheet(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const item = this.data.records[idx];
    if (!item || this.data.metadataState !== "ready") return;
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
    if (!this.data.records[idx] || this.data.metadataState !== "ready") return;
    this.setData({
      sheetVisible: true,
      sheetType: "account",
      sheetTitle: "选择账户",
      sheetTargetIndex: idx,
      sheetAccounts: [{ id: "", name: "不指定账户", scope: "", key: "none" }, ...this.data.accounts.map((account) => ({
        ...account,
        key: `${account.scope}:${account.id}`,
        scopeLabel: account.scope === "ledger" ? "共享" : "个人",
      }))],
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
      {
        ...records[idx], categoryId: id, categoryName: name, categoryFallback: false, _categoryManuallyPicked: true,
        issues: records[idx].issues.filter((code) => !["CATEGORY_UNRESOLVED", "CATEGORY_FALLBACK"].includes(code)),
      },
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    this.setRecords(records, { sheetVisible: false });
  },

  onPickAccount(e) {
    const idx = this.data.sheetTargetIndex;
    const id = e.currentTarget.dataset.id || "";
    const name = id ? e.currentTarget.dataset.name || "" : "";
    const scope = e.currentTarget.dataset.scope || "";
    const records = [...this.data.records];
    if (!records[idx]) return;
    records[idx] = {
      ...records[idx], accountId: id, account: name, accountScope: scope, _accountManuallyPicked: true,
      issues: records[idx].issues.filter((code) => code !== "ACCOUNT_UNRESOLVED"),
    };
    this.setRecords(records, { sheetVisible: false });
  },

  async submitRecords() {
    if (this.data.isReadonly || this._sending || this.data.stage !== "confirm") return;
    const context = getVoiceContext();
    if (!context.key || context.ledger.role === "readonly" ||
        context.key !== this._previewKey || context.key !== this._contextKey) {
      this.syncLedgerContext();
      return;
    }
    if (!this.data.canSubmit || this.data.transcript.trim() !== this._previewText) {
      wx.showToast({ title: "请先处理待确认的条目", icon: "none" });
      return;
    }
    const reviewed = this.data.records;
    const payload = {
      ledgerId: context.ledgerId,
      operationId: makeOperationId(),
      records: reviewed.map((r) => ({
        type: r.type,
        amount: r.amountCents / 100,
        categoryId: r.categoryId || "",
        categoryName: r.categoryName || (r.type === "income" ? "其它" : "其他"),
        categoryLabel: r.categoryLabel || r.categoryName || "",
        categoryIcon: r.categoryIcon || "price-tag-3-line",
        parentCategory: r.parentCategory || "",
        parentIcon: r.parentIcon || "",
        note: [...String(r.note || "")].slice(0, 200).join(""),
        accountId: r.accountId || "",
        accountScope: r.accountScope || "",
        date: r.date,
      })),
    };
    try {
      const existing = readPendingBatch(context);
      if (existing) {
        this._pendingBatch = existing;
        this.setData({ stage: "pending", pendingCount: existing.records.length, canSubmit: false });
        return;
      }
      wx.setStorageSync(context.key, payload);
    } catch (error) {
      this.setData({
        stage: "storageError",
        canSubmit: false,
        submitErrorMessage: "暂时无法保存待确认批次，请重试。",
      });
      return;
    }
    this._pendingBatch = payload;
    await this.sendPendingBatch(context, payload, reviewed);
  },

  async resumePendingBatch() {
    if (this._sending) return;
    const context = getVoiceContext();
    if (context.key !== this._contextKey) {
      this.syncLedgerContext();
      return;
    }
    if (this._pendingBatch) await this.sendPendingBatch(context, this._pendingBatch);
  },

  async sendPendingBatch(context, payload, reviewed) {
    this._sending = true;
    this.setData({
      stage: "pending", pendingCount: payload.records.length, isSubmitting: true,
      canSubmit: false, submitErrorMessage: "", sheetVisible: false,
    });
    const stillCurrent = () => !this._closed && getVoiceContext().key === context.key
      && this._contextKey === context.key && this._pendingBatch?.operationId === payload.operationId;
    try {
      const res = await callCloud("record/batch-create-v2", payload, {
        loadingText: "正在核对入账结果…",
        showError: false,
      });
      const committed = res && res.operationId === payload.operationId && res.status === "committed"
        && res.count === payload.records.length && Array.isArray(res.recordIds) && res.recordIds.length === res.count
        && res.recordIds.every((id) => typeof id === "string" && id)
        && new Set(res.recordIds).size === res.count;
      const rejected = res && res.operationId === payload.operationId && res.status === "rejected"
        && ["ASSET_ACCOUNT_NOT_FOUND", "INVALID_RECORD_CATEGORY"].includes(res.code)
        && Number.isInteger(res.row) && res.row >= 1 && res.row <= payload.records.length;
      if (!committed && !rejected) throw new Error("INVALID_BATCH_RECEIPT");

      if (committed && getVoiceContext().openid === context.openid) {
        if (reviewed) saveVoiceCategoryMemory(context.openid, context.ledgerId, reviewed);
        if (typeof app.invalidateDomain === "function") {
          app.invalidateDomain("ledger", context.ledgerId);
          app.invalidateDomain("asset", context.openid);
        } else if (typeof app.invalidateDashboardCache === "function") {
          app.invalidateDashboardCache(context.ledgerId);
        }
      }
      const active = stillCurrent();
      try {
        const saved = readPendingBatch(context);
        if (saved && saved.operationId === payload.operationId) wx.removeStorageSync(context.key);
      } catch (error) {
        if (active) {
          this.setData({
            stage: "pending",
            submitErrorMessage: "已取得入账回执，但本机暂时无法清除待确认批次。请继续核对。",
          });
        }
        return;
      }
      if (!active) return;
      this._pendingBatch = null;
      if (committed) {
        this.setData({ stage: "done", savedCount: res.count, pendingCount: 0 });
        return;
      }
      const rows = reviewed || payload.records.map((r, i) => ({
        ...r, amount: String(r.amount), localId: `rejected_${i}`, dateLabel: r.date, issues: [],
      }));
      const issue = res.code === "ASSET_ACCOUNT_NOT_FOUND" ? "ACCOUNT_UNRESOLVED" : "CATEGORY_UNRESOLVED";
      const flagged = rows.map((row, i) => {
        const issues = i === res.row - 1 ? [...row.issues, issue] : row.issues;
        return decorateDraft({ ...row, issues }, this.data.expenseCategories, this.data.incomeCategories);
      });
      this._previewText = this.data.transcript.trim();
      this._previewKey = context.key;
      this.setRecords(flagged, { stage: "confirm", pendingCount: 0, transcriptDirty: false });
    } catch (error) {
      if (stillCurrent()) {
        const serviceUnavailable = error && error.code === "ROUTE_NOT_FOUND";
        this.setData({
          stage: "pending",
          submitErrorMessage: serviceUnavailable
            ? "当前云环境暂不可核对新版批次，请稍后沿原批次继续核对。"
            : "暂未取得入账回执。继续核对仍会使用原批次。",
        });
      }
    } finally {
      this._sending = false;
      if (!this._closed) this.setData({ isSubmitting: false });
    }
  },

  recordAnother() {
    this._previewText = "";
    this._previewKey = "";
    this.setRecords([], {
      stage: "input",
      transcript: "",
      transcriptDirty: false,
      inputFocus: false,
      notices: [],
    });
  },

  goToTransfer() {
    const { ledgerId, key } = getVoiceContext();
    if (!key || key !== this._contextKey || this.data.isReadonly || this._openingTransfer) return;
    const pending = { type: "transfer", ledgerId };
    app.globalData.pendingRecordContext = pending;
    this._openingTransfer = true;
    wx.navigateTo({
      url: "/pkg-record/record/editor",
      fail: () => {
        if (app.globalData.pendingRecordContext === pending) app.globalData.pendingRecordContext = null;
        wx.showToast({ title: "无法打开转账，请重试", icon: "none" });
      },
      complete: () => { this._openingTransfer = false; },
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
