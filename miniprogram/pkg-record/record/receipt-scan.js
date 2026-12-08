// miniprogram/pkg-record/record/receipt-scan.js
const app = getApp();
const { callCloud } = require("../../utils/cloud");
const {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getCategoryMeta,
} = require("../../utils/icons");

function getReceiptContext() {
  const { openid = "", currentLedger } = app.globalData || {};
  const ledger = currentLedger || {};
  const ledgerId = ledger._id || "";
  const key = openid && ledgerId ? `${openid}:${ledgerId}` : "";
  return { openid, ledgerId, ledger, key };
}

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

function formatDateLabel(ymd) {
  if (!ymd) return "";
  const today = getTodayYMD();
  if (ymd === today) return "今天";
  if (ymd === getOffsetYMD(-1)) return "昨天";
  return ymd;
}

function getAmountCents(amount) {
  const text = String(amount ?? "").trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) return 0;
  const cents = Math.round(Number(text) * 100);
  return cents <= 9999999900 ? cents : 0;
}

function detectImageMimeType(filePath) {
  const lower = String(filePath || "").trim().toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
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
      parentCategory: "",
      parentIcon: "",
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
  const exact =
    (item.categoryId && pool.find((c) => c._id === item.categoryId)) ||
    pool.find((c) => c.name === item.categoryName);
  const matched =
    exact ||
    pool.find((c) => c.name === "其他" || c.name === "其它") ||
    pool[0] ||
    {};
  const meta = getCategoryMeta(
    matched.icon || item.categoryIcon || item.categoryName || "其他",
    matched.family || item.categoryFamily
  );

  const amountCents = getAmountCents(item.amount);
  const issues = [];
  if (!amountCents) issues.push("请填写实际金额");
  if (!item.date) issues.push("日期不明确，请选择实际日期");

  return {
    ...item,
    amountCents,
    missingAmount: !amountCents,
    issueText: issues.join("；"),
    dateLabel: formatDateLabel(item.date),
    categoryId: matched._id || "",
    categoryName: matched.name || item.categoryName || "其他",
    categoryIcon: matched.icon || item.categoryIcon || meta.icon,
    categoryIconPath: matched.iconPath || meta.iconPath,
    categorySoftBg: matched.softBg || meta.softBg,
    categoryInk: matched.ink || meta.ink,
    categoryFallback: !exact,
    parentCategory: matched.parentCategory || "",
    parentIcon: matched.parentIcon || "",
  };
}

Page({
  data: {
    stage: "input", // input | confirm | done
    ledgerId: "",
    ledgerName: "日常账本",
    ledgerTypeLabel: "个人",
    isReadonly: false,
    hideAmounts: false,
    metadataState: "idle",
    canSubmit: false,

    imagePath: "",
    uploadedFileID: "",
    isScanning: false,
    isSubmitting: false,
    scanError: "",

    expenseCategories: [],
    incomeCategories: [],
    accounts: [],

    draft: null,

    sheetVisible: false,
    sheetType: "",
    sheetTitle: "",
    sheetCategories: [],
    sheetAccounts: [],
    todayDate: getTodayYMD(),
  },

  onLoad() {
    this._unsubHideAmounts = null;
    this._contextRequestSeq = 0;
    this._scanRequestSeq = 0;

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
    const context = getReceiptContext();
    if (
      context.key !== this._contextKey ||
      (context.ledger.role === "readonly") !== this.data.isReadonly
    ) {
      this.syncLedgerContext();
    }
  },

  onUnload() {
    this._closed = true;
    this._contextRequestSeq += 1;
    this._scanRequestSeq += 1;
    if (typeof this._unsubHideAmounts === "function") {
      this._unsubHideAmounts();
      this._unsubHideAmounts = null;
    }
  },

  async syncLedgerContext() {
    const context = getReceiptContext();
    const requestSeq = (this._contextRequestSeq || 0) + 1;
    this._contextRequestSeq = requestSeq;
    this._contextKey = context.key;

    const ledgerName = context.ledger.name || "日常账本";
    const ledgerTypeLabel =
      context.ledger.type === "shared" ||
      (context.ledger.memberOpenids && context.ledger.memberOpenids.length > 1)
        ? "共享"
        : "个人";
    const isReadonly = context.ledger.role === "readonly";

    this.setData({
      ledgerId: context.ledgerId,
      ledgerName,
      ledgerTypeLabel,
      isReadonly,
      todayDate: getTodayYMD(),
      metadataState: context.ledgerId && !isReadonly ? "loading" : "idle",
      expenseCategories: normalizeLedgerCategories([], "expense"),
      incomeCategories: normalizeLedgerCategories([], "income"),
      accounts: [],
    });

    if (!context.ledgerId || isReadonly) return;

    try {
      const [catRes, accRes] = await Promise.all([
        callCloud("category/list", { ledgerId: context.ledgerId }, { showError: false }),
        callCloud(
          "asset/accounts/get",
          { ledgerId: context.ledgerId, scope: "ledger", forTransactions: true },
          { showError: false }
        ),
      ]);
      if (
        this._closed ||
        requestSeq !== this._contextRequestSeq ||
        getReceiptContext().key !== context.key
      ) {
        return;
      }
      const rawCategories = (catRes && catRes.categories) || [];
      const expenseCategories = normalizeLedgerCategories(rawCategories, "expense");
      const incomeCategories = normalizeLedgerCategories(rawCategories, "income");
      const accounts = ((accRes && accRes.accounts) || []).map((a) => ({
        id: a.id || a._id || "",
        name: a.name || "",
        scope: a.scope || "personal",
        scopeLabel: a.scope === "ledger" ? "共享专属" : "",
      }));

      this.setData({
        metadataState: "ready",
        expenseCategories,
        incomeCategories,
        accounts,
      });

      if (this.data.draft) {
        this.updateDraft(this.data.draft);
      }
    } catch (error) {
      if (this._closed || requestSeq !== this._contextRequestSeq) return;
      this.setData({ metadataState: "error" });
    }
  },

  updateDraft(nextDraft, extra = {}) {
    const decorated = decorateDraft(
      nextDraft,
      this.data.expenseCategories,
      this.data.incomeCategories
    );
    const canSubmit = Boolean(
      !this.data.isReadonly &&
        decorated.amountCents > 0 &&
        decorated.date &&
        this.data.metadataState === "ready"
    );
    this.setData({
      draft: decorated,
      canSubmit,
      ...extra,
    });
  },

  onChooseImage() {
    if (this.data.isReadonly || this.data.isScanning || this.data.isSubmitting) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (res) => {
        const tempPath =
          res && res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (tempPath) {
          this.scanImage(tempPath);
        }
      },
    });
  },

  retryScan() {
    if (!this.data.imagePath || this.data.isScanning) return;
    this.scanImage(this.data.imagePath, this.data.uploadedFileID);
  },

  compressImageIfPossible(filePath) {
    if (typeof wx === "undefined" || typeof wx.compressImage !== "function") {
      return Promise.resolve(filePath);
    }
    return new Promise((resolve) => {
      wx.compressImage({
        src: filePath,
        quality: 75,
        success: (res) => resolve((res && res.tempFilePath) || filePath),
        fail: () => resolve(filePath),
      });
    });
  },

  async uploadReceiptToCloud(filePath, { openid, ledgerId }) {
    const extMatch = String(filePath || "").toLowerCase().match(/\.(jpg|jpeg|png|webp)(?:$|\?)/);
    const ext = extMatch ? (extMatch[1] === "jpeg" ? "jpg" : extMatch[1]) : "jpg";
    const cloudPath = `receipts/${openid}/${ledgerId}_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}.${ext}`;
    const uploadRes = await wx.cloud.uploadFile({
      cloudPath,
      filePath,
    });
    const fileID = uploadRes && uploadRes.fileID;
    if (!fileID) {
      throw new Error("UPLOAD_FAILED");
    }
    return fileID;
  },

  async scanImage(tempPath, existingFileID = "") {
    if (!tempPath || this.data.isReadonly || this.data.isScanning) return;
    const context = getReceiptContext();
    if (!context.ledgerId || !context.openid) {
      wx.showToast({ title: "请先登录并选择账本", icon: "none" });
      return;
    }

    const scanSeq = (this._scanRequestSeq || 0) + 1;
    this._scanRequestSeq = scanSeq;

    this.setData({
      imagePath: tempPath,
      uploadedFileID: existingFileID || "",
      isScanning: true,
      scanError: "",
    });

    try {
      let fileID = existingFileID;
      let uploadSourcePath = tempPath;
      if (!fileID) {
        uploadSourcePath = await this.compressImageIfPossible(tempPath);
        if (
          this._closed ||
          scanSeq !== this._scanRequestSeq ||
          getReceiptContext().key !== context.key
        ) {
          return;
        }
        fileID = await this.uploadReceiptToCloud(uploadSourcePath, context);
        if (
          this._closed ||
          scanSeq !== this._scanRequestSeq ||
          getReceiptContext().key !== context.key
        ) {
          return;
        }
        this.setData({ uploadedFileID: fileID });
      }

      const mimeType = detectImageMimeType(uploadSourcePath);
      const res = await callCloud(
        "ai/receipt/parse",
        {
          ledgerId: context.ledgerId,
          fileID,
          mimeType,
          today: getTodayYMD(),
        },
        { showError: false, timeoutMs: 18000 }
      );

      if (
        this._closed ||
        scanSeq !== this._scanRequestSeq ||
        getReceiptContext().key !== context.key
      ) {
        return;
      }

      if (!res || res.readable === false) {
        this.setData({
          stage: "input",
          scanError:
            (res && res.reason) ||
            "未能从图片中识别出有效账单信息，请换一张清晰截图重试",
        });
        return;
      }

      const matchedAccount = (this.data.accounts || []).find(
        (a) =>
          (res.accountId && a.id === res.accountId) ||
          (res.accountName && a.name === res.accountName)
      );

      const rawDraft = {
        type: res.type === "income" ? "income" : "expense",
        amount:
          typeof res.amount === "number" && Number.isFinite(res.amount) && res.amount > 0
            ? String(Math.round(res.amount * 100) / 100)
            : "",
        date: res.date || getTodayYMD(),
        categoryId: res.categoryId || "",
        categoryName: res.categoryName || "",
        accountId: matchedAccount ? matchedAccount.id : "",
        accountScope: matchedAccount ? matchedAccount.scope : "",
        account: matchedAccount ? matchedAccount.name : "",
        note: res.note || "",
        confidence: res.confidence || "medium",
        attachReceipt: true,
      };

      this.updateDraft(rawDraft, { stage: "confirm", scanError: "" });
    } catch (error) {
      if (this._closed || scanSeq !== this._scanRequestSeq) return;
      const code = (error && error.code) || "";
      let message = (error && error.message) || "识图失败，请重试";
      if (code === "AI_NOT_CONFIGURED") {
        message = "AI 识图未配置，请先在云函数环境变量设置 GEMINI_API_KEY";
      } else if (code === "TIMEOUT" || /timeout/i.test(message)) {
        message = "识别超时，请重试";
      } else if (code === "READONLY_LEDGER" || code === "FORBIDDEN") {
        message = "当前账本为只读，无法记账";
      }
      this.setData({ stage: "input", scanError: message });
      wx.showToast({ title: message, icon: "none" });
    } finally {
      if (!this._closed && scanSeq === this._scanRequestSeq) {
        this.setData({ isScanning: false });
      }
    }
  },

  onSwitchType(e) {
    if (!this.data.draft || this.data.isSubmitting) return;
    const type = e.currentTarget.dataset.type;
    if (type !== "expense" && type !== "income") return;
    if (this.data.draft.type === type) return;
    this.updateDraft({
      ...this.data.draft,
      type,
      categoryId: "",
      categoryName: "",
    });
  },

  onAmountInput(e) {
    if (!this.data.draft) return;
    const amount = e && e.detail ? e.detail.value : "";
    this.updateDraft({ ...this.data.draft, amount });
  },

  onDateChange(e) {
    if (!this.data.draft) return;
    const date = e && e.detail ? e.detail.value : "";
    if (!date) return;
    this.updateDraft({ ...this.data.draft, date });
  },

  onNoteInput(e) {
    if (!this.data.draft) return;
    const note = e && e.detail ? e.detail.value : "";
    this.updateDraft({ ...this.data.draft, note });
  },

  toggleAttachReceipt() {
    if (!this.data.draft || this.data.isSubmitting) return;
    this.updateDraft({
      ...this.data.draft,
      attachReceipt: !this.data.draft.attachReceipt,
    });
  },

  openCategorySheet() {
    if (!this.data.draft || this.data.isSubmitting) return;
    const pool =
      this.data.draft.type === "income"
        ? this.data.incomeCategories
        : this.data.expenseCategories;
    this.setData({
      sheetVisible: true,
      sheetType: "category",
      sheetTitle: "选择分类",
      sheetCategories: pool,
    });
  },

  onPickCategory(e) {
    if (!this.data.draft) return;
    const { id = "", name = "" } = e.currentTarget.dataset || {};
    this.updateDraft(
      { ...this.data.draft, categoryId: id, categoryName: name },
      { sheetVisible: false }
    );
  },

  openAccountSheet() {
    if (!this.data.draft || this.data.isSubmitting) return;
    const sheetAccounts = [
      { key: "none", id: "", name: "不指定账户", scope: "", scopeLabel: "" },
      ...(this.data.accounts || []).map((a, idx) => ({
        key: `${a.id || idx}_${a.scope || ""}`,
        id: a.id,
        name: a.name,
        scope: a.scope,
        scopeLabel: a.scopeLabel || "",
      })),
    ];
    this.setData({
      sheetVisible: true,
      sheetType: "account",
      sheetTitle: "选择账户",
      sheetAccounts,
    });
  },

  onPickAccount(e) {
    if (!this.data.draft) return;
    const { id = "", name = "", scope = "" } = e.currentTarget.dataset || {};
    this.updateDraft(
      {
        ...this.data.draft,
        accountId: id,
        account: id ? name : "",
        accountScope: scope,
      },
      { sheetVisible: false }
    );
  },

  closeSheet() {
    this.setData({ sheetVisible: false });
  },

  onPreviewImage() {
    if (!this.data.imagePath) return;
    wx.previewImage({
      current: this.data.imagePath,
      urls: [this.data.imagePath],
    });
  },

  async submitRecord() {
    const { canSubmit, isSubmitting, isReadonly, draft, imagePath } = this.data;
    if (!canSubmit || isSubmitting || isReadonly || !draft) return;
    const context = getReceiptContext();
    if (!context.ledgerId || context.key !== this._contextKey) {
      this.syncLedgerContext();
      return;
    }

    this.setData({ isSubmitting: true });
    try {
      let attachmentUrl = "";
      if (draft.attachReceipt) {
        if (this.data.uploadedFileID && this.data.uploadedFileID.startsWith("cloud://")) {
          attachmentUrl = this.data.uploadedFileID;
        } else if (
          imagePath &&
          (imagePath.startsWith("wxfile://") || imagePath.startsWith("http://tmp"))
        ) {
          try {
            attachmentUrl = await this.uploadReceiptToCloud(imagePath, context);
          } catch (uploadErr) {
            console.warn("[ReceiptScan] upload receipt failed:", uploadErr);
          }
        }
      }

      const payload = {
        ledgerId: context.ledgerId,
        type: draft.type,
        amount: Number((draft.amountCents / 100).toFixed(2)),
        categoryId: draft.categoryId || "",
        categoryName: draft.categoryName,
        categoryIcon: draft.categoryIcon || "category-other",
        parentCategory: draft.parentCategory || "",
        parentIcon: draft.parentIcon || "",
        account: draft.account || "",
        accountId: draft.accountId || "",
        accountScope: draft.accountScope || "",
        date: draft.date,
        note: String(draft.note || "").trim().slice(0, 80),
        attachmentUrl,
      };

      await callCloud("record/create", payload, {
        loadingText: "正在保存…",
        showError: false,
      });

      if (typeof app.invalidateDomain === "function") {
        app.invalidateDomain("ledger", context.ledgerId);
        app.invalidateDomain("asset", context.openid);
      } else if (typeof app.invalidateDashboardCache === "function") {
        app.invalidateDashboardCache(context.ledgerId);
      }

      if (!this._closed) {
        this.setData({ stage: "done", sheetVisible: false });
      }
    } catch (error) {
      if (!this._closed) {
        wx.showToast({
          title: (error && error.message) || "保存失败，请重试",
          icon: "none",
        });
      }
    } finally {
      if (!this._closed) {
        this.setData({ isSubmitting: false });
      }
    }
  },

  scanAnother() {
    this._scanRequestSeq += 1;
    this.setData({
      stage: "input",
      imagePath: "",
      uploadedFileID: "",
      draft: null,
      scanError: "",
      canSubmit: false,
      sheetVisible: false,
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
