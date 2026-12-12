const app = getApp();
const { callCloud, DEFAULT_READ_TIMEOUT_MS } = require("../../utils/cloud");
const { getAppearance } = require("../../utils/appearance");
const { showToast } = require('../../utils/toast');

const queryString = params => Object.entries(params)
  .map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
const money = cents => (cents < 0 ? "-" : "") + "¥" + (Math.abs(cents) / 100).toFixed(2);
const PERMISSION_ERRORS = ["NO_LEDGER_ACCESS", "LEDGER_NOT_FOUND", "LEDGER_DELETION_IN_PROGRESS", "READONLY_LEDGER"];

function formatError(error) {
  const guidance = {
    INVALID_INSIGHT_INPUT: "所选周期暂不支持生成简报",
    INVALID_ANALYSIS_RANGE: "所选周期暂不支持生成简报",
    INVALID_ANALYSIS_AMOUNT: "账单金额异常，请核对后重试",
    BRIEF_STATISTICS_TIMEOUT: "账单统计超时，请稍后重试",
    BRIEF_SNAPSHOT_TOO_LARGE: "当期账单较多，暂时无法生成完整简报",
    ANALYSIS_SNAPSHOT_CHANGED: "账单已更新，请再次更新简报",
    BRIEF_SAVE_FAILED: "简报保存失败，请稍后重试",
  };
  return guidance[error.code] || "简报生成失败，请稍后重试";
}

function presentTopic(topic) {
  const evidence = topic.evidence || {};
  let rows = [];
  if (Array.isArray(topic.evidenceRows) && topic.evidenceRows.length) {
    rows = topic.evidenceRows;
  } else if (Number.isSafeInteger(evidence.currentCents)) {
    rows = [
      { label: "本期 · " + evidence.currentCount + " 笔", value: money(evidence.currentCents) },
      { label: "上一比较期间 · " + evidence.previousCount + " 笔", value: money(evidence.previousCents) },
    ];
    if (Number.isSafeInteger(evidence.withoutRecordDeltaCents)) {
      rows.push({ label: "去掉该笔后的分类差额", value: money(evidence.withoutRecordDeltaCents) });
    } else if (Number.isSafeInteger(evidence.frequencyCents)) {
      rows.push({ label: "频次变化贡献", value: money(evidence.frequencyCents) },
        { label: "笔均变化贡献", value: money(evidence.averageEffectCents) });
    }
  } else if (Array.isArray(evidence.records)) {
    rows = evidence.records.map(row => ({ label: row.date, value: money(row.amountCents) }));
  }
  const budget = evidence.budget;
  return {
    ...topic,
    tag: topic.tag || "",
    advice: topic.advice || "",
    rows,
    budgetText: budget ? (budget.category ? "分类预算" : "账本预算") +
      (budget.remainingCents < 0 ? "超出 " : "剩余 ") + money(Math.abs(budget.remainingCents)) : "",
  };
}

Page({
  data: {
    darkMode: false,
    hiddenAmounts: true,
    reading: false,
    generating: false,
    canGenerate: false,
    brief: null,
    topics: [],
    message: "",
    errorText: "",
    expanded: {},
    openedQuestion: null,
    rateLimitModal: {
      visible: false,
      title: "",
      content: "",
      confirmText: "知道了",
    },
  },

  onLoad({ ledgerId, mode, anchor, autoGenerate } = {}) {
    this._context = { ledgerId, mode, anchor, type: "all", schemaVersion: 2, topicVersion: 1 };
    this._account = app.globalData.openid;
    this._request = 0;
    this._hasInitialSnapshot = false;
    this._autoGeneratePending = autoGenerate === "1";
    const snapshot = app.globalData && app.globalData.pendingBriefSnapshot;
    if (app.globalData && "pendingBriefSnapshot" in app.globalData) {
      app.globalData.pendingBriefSnapshot = null;
    }
    if (
      snapshot &&
      !app.getHideAmounts() &&
      snapshot.ledgerId === ledgerId &&
      snapshot.mode === mode &&
      snapshot.anchor === anchor &&
      (!snapshot.capturedAt || Date.now() - Number(snapshot.capturedAt) <= 15000)
    ) {
      try {
        if (snapshot.insight) {
          this.applyBrief(snapshot.insight);
          this._hasInitialSnapshot = true;
        }
        this.setData({
          hiddenAmounts: false,
          canGenerate: Boolean(snapshot.canGenerate && mode !== "all"),
        });
      } catch (_) {}
    }
    this._unsubscribePrivacy = app.subscribeHideAmounts(hidden => {
      this._request++;
      this._hasInitialSnapshot = false;
      clearTimeout(this._poll);
      this.setData({ hiddenAmounts: hidden, brief: null, topics: [], openedQuestion: null, reading: false, generating: false, errorText: "", message: "" });
      if (!hidden && !this._hidden) this.loadBrief();
    });
  },

  onShow() {
    this._hidden = false;
    const hidden = app.getHideAmounts();
    this.setData({ hiddenAmounts: hidden });
    if (!hidden) {
      const silent = Boolean(this._hasInitialSnapshot);
      this._hasInitialSnapshot = false;
      this.loadBrief(0, { silent });
    }
  },

  onHide() {
    this._hidden = true;
    this._request++;
    clearTimeout(this._poll);
    this.setData({ reading: false, generating: false });
  },

  onUnload() {
    this._hidden = true;
    this._request++;
    clearTimeout(this._poll);
    if (this._unsubscribePrivacy) this._unsubscribePrivacy();
  },

  contextActive() {
    const ledger = app.globalData.currentLedger;
    return !this._hidden && !app.getHideAmounts() && this._account &&
      this._account === app.globalData.openid && ledger && this._context && this._context.ledgerId === ledger._id;
  },

  applyBrief(brief) {
    if (brief && brief.ledgerId && (brief.ledgerId !== this._context.ledgerId ||
      brief.mode !== this._context.mode || brief.anchor !== this._context.anchor)) {
      throw new Error("BRIEF_CONTEXT_CHANGED");
    }
    const report = brief && brief.topicReport;
    const topics = report ? report.topics.map(presentTopic) : [];
    const scope = brief && brief.comparisonRange;
    this.setData({
      brief: brief ? {
        asOf: brief.asOf || "",
        isStale: brief.isStale,
        needsUpgrade: !report && this._context.mode !== "all",
        legacyText: report ? "" : (brief.summary || brief.headline),
        comparison: scope ? "比较期间从 " + scope.start + " 起，至 " + scope.end + " 前" : "",
        annualProfile: (report && report.annualProfile) || null,
        generationSource: brief.generationSource || (report && report.source) || "",
      } : null,
      topics,
      message: report && !topics.length
        ? (report.status === "quiet" ? "暂未发现值得处理的变化" : "本期记录较少，多记几笔后再来生成")
        : "",
    });
  },

  async loadBrief(attempt = 0, options = {}) {
    clearTimeout(this._poll);
    if (!this.contextActive()) {
      if (!app.getHideAmounts()) {
        this.setData({ brief: null, topics: [], canGenerate: false, errorText: "账本已切换，请返回洞察" });
      }
      return;
    }
    if (!Number.isInteger(attempt)) attempt = 0;
    const silent = Boolean(options && options.silent && this.data.brief);
    const request = ++this._request;
    if (!silent) {
      this.setData({ reading: true, errorText: "" });
    } else if (this.data.errorText) {
      this.setData({ errorText: "" });
    }
    try {
      const result = await callCloud("ai/analysis/insight/get", this._context,
        { showError: false, timeoutMs: DEFAULT_READ_TIMEOUT_MS });
      if (request !== this._request || !this.contextActive()) return;
      this.applyBrief(result.insight);
      const canGenerate = Boolean(result.canGenerate && this._context.mode !== "all");
      const generating = Boolean(result.generating && attempt < 10);
      this.setData({ reading: false, canGenerate, generating,
        errorText: result.generating && !generating ? "简报仍在处理中，可稍后重新读取" : "" });
      if (generating) {
        this._poll = setTimeout(() => this.loadBrief(attempt + 1), 2500);
      } else if (this._autoGeneratePending) {
        this._autoGeneratePending = false;
        if (!result.insight && canGenerate) {
          this.generateBrief();
        }
      }
    } catch (error) {
      if (request !== this._request || !this.contextActive()) return;
      if (PERMISSION_ERRORS.includes(error.code) || PERMISSION_ERRORS.includes(error.message)) this.applyBrief(null);
      if (!silent || !this.data.brief) {
        this.setData({ reading: false, generating: false, canGenerate: false, errorText: "简报读取失败，请重试" });
      }
    }
  },

  async generateBrief() {
    const { brief, reading, generating, canGenerate } = this.data;
    if (!this.contextActive() || reading || generating || !canGenerate) return;
    const request = ++this._request;
    this.setData({ generating: true, errorText: "" });
    try {
      const res = await callCloud("ai/analysis/insight", {
        ...this._context, force: Boolean(brief), tone: (getAppearance() || {}).briefTone || "gentle",
      }, { showError: false, timeoutMs: this._context.mode === "year" ? 28000 : 20000 });
      if (request !== this._request || !this.contextActive()) return;
      this.applyBrief(res);
      this.setData({ generating: false });
      if (app.globalData) {
        app.globalData.briefUpdatedContext = {
          ledgerId: this._context.ledgerId,
          mode: this._context.mode,
          anchor: this._context.anchor,
          updatedAt: Date.now(),
        };
      }
    } catch (error) {
      if (request !== this._request || !this.contextActive()) return;
      if (error.code === "BRIEF_RATE_LIMITED_MINUTE" || error.code === "BRIEF_RATE_LIMITED_DAY") {
        this.setData({ generating: false });
        this.showBriefRateLimitModal(error.code);
        return;
      }
      if (["CLOUD_TIMEOUT", "BRIEF_GENERATING", ...PERMISSION_ERRORS].includes(error.code) || PERMISSION_ERRORS.includes(error.message)) {
        this.loadBrief();
        return;
      }
      this.setData({ generating: false, errorText: formatError(error) });
    }
  },

  showBriefRateLimitModal(code) {
    if (code === "BRIEF_RATE_LIMITED_DAY") {
      this.setData({
        rateLimitModal: {
          visible: true,
          title: "今日简报次数已采满",
          content: "今天已为你生成 100 次财务简报啦！蜜记小蜜蜂明天继续陪你一起精打细算～",
          confirmText: "明天再来",
        },
      });
      return;
    }
    this.setData({
      rateLimitModal: {
        visible: true,
        title: "小蜜蜂采蜜太勤快啦",
        content: "1 分钟内最多可生成 5 次财务简报，让小蜜蜂歇口气，稍等片刻再来整理账本吧～",
        confirmText: "知道了",
      },
    });
  },

  onCloseRateLimitModal() {
    this.setData({ "rateLimitModal.visible": false });
  },

  toggleEvidence(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ expanded: { ...this.data.expanded, [key]: !this.data.expanded[key] } });
  },

  toggleQuestion(e) {
    if (!this.contextActive()) return;
    const { topicKey, questionId } = e.currentTarget.dataset;
    const topic = this.data.topics.find(item => item.key === topicKey);
    if (!topic || !topic.questions?.some(question => question.id === questionId)) return;
    const previous = this.data.openedQuestion;
    this.setData({ openedQuestion: previous && previous.topicKey === topicKey && previous.questionId === questionId
      ? null : { topicKey, questionId } });
  },

  openAction(e) {
    if (!this.contextActive()) return;
    const { topicIndex, actionIndex } = e.currentTarget.dataset;
    const topic = this.data.topics[topicIndex];
    const action = topic && topic.actions[actionIndex];
    if (!action) return;
    const { ledgerId, mode, anchor } = this._context;
    let url = "";
    if (action.kind === "record" && action.recordId) {
      url = "/pkg-record/record/detail?" + queryString({ id: action.recordId, ledgerId });
    } else if (action.kind === "budget") {
      url = "/pkg-ledger/budget/budget?" + queryString({ ledgerId, mode, anchor });
    } else if (["category", "range"].includes(action.kind) && action.range && action.range.start && action.range.end) {
      const params = { ledgerId, start: action.range.start, end: action.range.end, type: action.type };
      if (action.kind === "category" && action.categoryId) params.categoryId = action.categoryId;
      if (action.kind === "category" && !params.categoryId) return;
      url = "/pkg-record/record/search?" + queryString(params);
    }
    if (url) wx.navigateTo({ url, fail: () => showToast(this, "暂时无法打开相关页面") });
  },
});
