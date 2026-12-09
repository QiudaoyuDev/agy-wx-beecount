const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadPage() {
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
  page.onLoad({ ledgerId: "ledger-a", mode: "month", anchor: "2026-12" });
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
