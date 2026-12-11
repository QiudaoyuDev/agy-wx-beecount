const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPage(query = { ledgerId: "ledger-a", mode: "month", anchor: "2026-12" }) {
  let page;
  let privateMode = false;
  let privacyListener;
  const calls = [];
  const pending = [];
  const nav = [];
  const app = {
    globalData: { currentLedger: { _id: "ledger-a" }, openid: "account-a" },
    getHideAmounts: () => privateMode,
    subscribeHideAmounts(handler) { privacyListener = handler; return () => { privacyListener = null; }; },
  };
  const file = path.resolve(__dirname, "../miniprogram/pkg-report/report/financial_brief.js");
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require: name => name.endsWith("/appearance") ? { getAppearance: () => ({}) } : {
      DEFAULT_READ_TIMEOUT_MS: 8000,
      callCloud: (route, payload) => {
        calls.push({ route, payload });
        return new Promise((resolve, reject) => pending.push({ resolve, reject }));
      },
    },
    getApp: () => app, Page: options => { page = options; }, setTimeout, clearTimeout,
    wx: { navigateTo: ({ url }) => nav.push(url), showToast() {} },
  });
  page.setData = data => Object.assign(page.data, data);
  page.onLoad(query);
  return { page, pending, nav, calls,
    hide(next) { privateMode = next; privacyListener(next); },
  };
}

const sampleBrief = {
  ledgerId: "ledger-a", mode: "month", anchor: "2026-12", asOf: "2026-12-15",
  topicReport: { status: "ready", topics: [{ key: "category:expense:food", title: "餐饮增加",
    explanation: "主要由笔数变化推动。", evidence: {},
    actions: [{ kind: "category", categoryId: "food", type: "expense", range: { start: "2026-12-01", end: "2026-12-16" } }],
    questions: [{ id: "why", label: "为什么", answer: "频次增加" }],
  }] },
};

test("在途响应无法在切换隐私后写回，恢复后重新读取", async () => {
  const { page, pending, hide, calls } = loadPage();
  const first = page.loadBrief();
  hide(true);
  pending.shift().resolve({ insight: sampleBrief });
  await first;
  assert.equal(page.data.hiddenAmounts, true);
  assert.equal(page.data.brief, null);
  hide(false);
  pending.shift().resolve({ insight: sampleBrief });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  assert.equal(page.data.topics[0].title, "餐饮增加");
  page.onUnload();
});

test("只读访客可打开精确证据和预先计算的问题，撤权后清除快照", async () => {
  const { page, pending, nav, calls } = loadPage();
  const read = page.loadBrief();
  pending.shift().resolve({ insight: sampleBrief, canGenerate: false });
  await read;
  await page.generateBrief();
  assert.equal(calls.length, 1);
  page.openAction({ currentTarget: { dataset: { topicIndex: 0, actionIndex: 0 } } });
  assert.equal(nav[0], "/pkg-record/record/search?ledgerId=ledger-a&start=2026-12-01&end=2026-12-16&type=expense&categoryId=food");
  page.toggleQuestion({ currentTarget: { dataset: { topicKey: sampleBrief.topicReport.topics[0].key, questionId: "why" } } });
  assert.equal(page.data.openedQuestion.questionId, "why");
  const denied = page.loadBrief();
  pending.shift().reject(new Error("NO_LEDGER_ACCESS"));
  await denied;
  assert.equal(page.data.brief, null);
  assert.equal(page.data.topics.length, 0);
  page.onUnload();
});

test("autoGenerate=1 在无缓存且可生成时自动触发一次生成，并正确渲染 annualProfile / advice / evidenceRows", async () => {
  const { page, pending, calls } = loadPage({ ledgerId: "ledger-a", mode: "year", anchor: "2026", autoGenerate: "1" });
  const read = page.loadBrief();
  pending.shift().resolve({ insight: null, canGenerate: true, generating: false });
  await read;
  assert.equal(calls.length, 2);
  assert.equal(calls[1].route, "ai/analysis/insight");

  pending.shift().resolve({
    ledgerId: "ledger-a", mode: "year", anchor: "2026", asOf: "2026-12-15",
    generationSource: "ai",
    topicReport: {
      status: "ready",
      source: "ai",
      headline: "年度结余稳健",
      cardSummary: "全年储蓄表现良好。",
      annualProfile: { keyword: "稳健储蓄", peakInsight: "12月略高", nextYearPlan: "继续保持" },
      topics: [{
        key: "t1", tag: "高频习惯", title: "咖啡消费稳定",
        explanation: "全年咖啡消费 40 笔。", advice: "每周可自带一次咖啡。",
        evidenceRows: [{ label: "咖啡合计", value: "¥1000.00" }],
        actions: [], questions: [],
      }],
    },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.data.brief.annualProfile.keyword, "稳健储蓄");
  assert.equal(page.data.topics[0].tag, "高频习惯");
  assert.equal(page.data.topics[0].advice, "每周可自带一次咖啡。");
  assert.equal(page.data.topics[0].rows[0].label, "咖啡合计");
  page.onUnload();
});

test("analytics.js getBriefTitle 与 getBriefAdvice 优先读取 cardSummary 且 quiet/insufficient 不回退旧摘要", () => {
  let analyticsPage;
  const file = path.resolve(__dirname, "../miniprogram/pages/analytics/analytics.js");
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    require: name => {
      if (name.endsWith("/cloud")) return { callCloud: async () => ({}) };
      if (name.endsWith("/appearance")) return { getAppearance: () => ({}) };
      if (name.startsWith(".")) return require(path.resolve(path.dirname(file), name));
      return require(name);
    },
    getApp: () => ({ globalData: {}, getHideAmounts: () => false, subscribeHideAmounts: () => () => {} }),
    Page: options => { analyticsPage = options; },
    wx: { getSystemInfoSync: () => ({ windowWidth: 375, statusBarHeight: 20 }) },
    setTimeout, clearTimeout,
  });

  const aiBrief = {
    headline: "旧标题",
    summary: "旧摘要",
    topicReport: {
      status: "ready",
      headline: "AI 主标题",
      cardSummary: "AI 卡片精简摘要",
      topics: [{ title: "主题一", advice: "主题建议", explanation: "主题解释" }],
    },
  };
  assert.equal(analyticsPage.getBriefTitle(aiBrief), "AI 主标题");
  assert.equal(analyticsPage.getBriefAdvice(aiBrief), "AI 卡片精简摘要");

  const quietBrief = {
    headline: "旧标题",
    summary: "不应回退的旧摘要",
    topicReport: { status: "quiet", topics: [] },
  };
  assert.equal(analyticsPage.getBriefTitle(quietBrief), "暂未发现值得处理的变化");
  assert.equal(analyticsPage.getBriefAdvice(quietBrief), "");

  const insufficientBrief = {
    headline: "旧标题",
    summary: "不应回退的旧摘要",
    topicReport: { status: "insufficient", topics: [] },
  };
  assert.equal(analyticsPage.getBriefTitle(insufficientBrief), "本期记录较少，多记几笔后再来生成");
  assert.equal(analyticsPage.getBriefAdvice(insufficientBrief), "");
});
