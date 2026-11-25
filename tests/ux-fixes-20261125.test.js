const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function loadAccountPageDefinition() {
  const previousPage = global.Page;
  const previousGetApp = global.getApp;
  const previousWx = global.wx;

  let capturedPage = null;
  global.Page = (def) => {
    capturedPage = def;
  };
  global.getApp = () => ({
    globalData: {
      openid: "test-openid",
      currentLedger: { _id: "ledger-1", name: "测试账本", type: "personal" },
      safeAreaInsets: { bottom: 0 },
    },
    whenLoginReady: () => {},
  });
  global.wx = {
    getStorageSync: () => null,
    setStorageSync: () => {},
    showToast: () => {},
  };

  const modulePath = require.resolve("../miniprogram/pages/account/account.js");
  delete require.cache[modulePath];
  try {
    require(modulePath);
  } finally {
    global.Page = previousPage;
    global.getApp = previousGetApp;
    global.wx = previousWx;
  }
  return capturedPage;
}

function createAccountPageInstance() {
  const def = loadAccountPageDefinition();
  const instance = {
    ...def,
    data: JSON.parse(JSON.stringify(def.data)),
    setData(patch) {
      Object.assign(this.data, patch);
    },
    buildVisibleClassifications(sections) {
      return sections;
    },
  };
  return instance;
}

test("资产构成：仅存在负余额资产时提供清晰空态与扣减说明，不再整卡空白", () => {
  const page = createAccountPageInstance();
  page.calculateAndSetAccounts([
    { id: "a1", name: "老刘支付宝", type: "alipay", balance: -4116.14, balanceSigned: -4116.14 },
    { id: "a2", name: "老刘微信", type: "wechat", balance: -747.6, balanceSigned: -747.6 },
  ]);

  assert.equal(page.data.compositionList.length, 0);
  assert.equal(page.data.compositionEmptyHint, "暂无正余额资产");
  assert.equal(page.data.compositionNote, "账户负余额已从总资产扣减");
});

test("资产构成：总资产为负但包含正余额资产（含同分组正负并存）时仍展示正资产构成与负余额说明", () => {
  const page = createAccountPageInstance();
  page.calculateAndSetAccounts([
    { id: "a1", name: "支付宝", type: "alipay", balance: -4000, balanceSigned: -4000 },
    { id: "a2", name: "微信", type: "wechat", balance: 1000, balanceSigned: 1000 },
    { id: "a3", name: "招行卡", type: "bank_card", balance: 3000, balanceSigned: 3000 },
  ]);

  assert.equal(page.data.compositionList.length, 2);
  assert.equal(page.data.compositionList[0].name, "现金与电子钱包");
  assert.equal(page.data.compositionList[0].amount, "1,000.00");
  assert.equal(page.data.compositionList[0].percent, "25.0%");
  assert.equal(page.data.compositionList[1].name, "储蓄卡与银行账户");
  assert.equal(page.data.compositionList[1].amount, "3,000.00");
  assert.equal(page.data.compositionList[1].percent, "75.0%");
  assert.equal(page.data.compositionNote, "账户负余额已从总资产扣减");
});

test("资产构成：仅存在负债账户时展示对应空态与说明", () => {
  const page = createAccountPageInstance();
  page.calculateAndSetAccounts([
    { id: "c1", name: "招行信用卡", type: "credit_card", isLiability: true, balance: 1200, balanceSigned: -1200 },
  ]);

  assert.equal(page.data.compositionList.length, 0);
  assert.equal(page.data.compositionEmptyHint, "暂无正余额资产");
  assert.equal(page.data.compositionNote, "当前仅包含负债账户，未计入资产构成");
});

test("静态契约：品牌 Loading/Toast 挂载、洞察页移除 CNY、协同邀请重新生成样式优化", () => {
  const editWxml = readText("miniprogram/pkg-record/account/edit.wxml");
  assert.match(editWxml, /<bee-loading\s+variant="overlay"/);

  const accountWxml = readText("miniprogram/pages/account/account.wxml");
  assert.match(accountWxml, /<bee-toast\b/);
  assert.match(accountWxml, /composition-empty/);
  assert.match(accountWxml, /composition-note/);

  const accountJs = readText("miniprogram/pages/account/account.js");
  assert.match(accountJs, /showBrandToast\("账户已彻底删除"/);
  assert.doesNotMatch(accountJs, /wx\.showToast\(\{\s*title:\s*"账户已彻底删除"/);

  const analyticsWxml = readText("miniprogram/pages/analytics/analytics.wxml");
  assert.doesNotMatch(analyticsWxml, /CNY/);
  assert.doesNotMatch(analyticsWxml, /单位:/);

  const inviteWxml = readText("miniprogram/pages/share/invite.wxml");
  assert.match(inviteWxml, /reset-invite-btn\s+\{\{isExpired\s*\?\s*'reset-btn-primary'\s*:\s*''\}\}/);

  const inviteWxss = readText("miniprogram/pages/share/invite.wxss");
  assert.match(inviteWxss, /grid-template-columns:\s*0\.94fr\s+1\.26fr/);
  assert.match(inviteWxss, /\.reset-invite-btn[\s\S]*border:\s*2rpx\s+solid\s+var\(--bee-primary/);
});
