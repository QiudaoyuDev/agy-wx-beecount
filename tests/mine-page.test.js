const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("我的页面采用 3 组（4+2+2）结构、精简菜单名称（无副标题）、差异化图标与路由契约（关于蜜记已注释隐藏）", () => {
  const rawWxml = read("miniprogram/pages/mine/mine.wxml");
  const wxml = rawWxml.replace(/<!--[\s\S]*?-->/g, "");
  const wxss = read("miniprogram/pages/mine/mine.wxss");

  // 1. 三个分组标题顺序正确
  const groupMatches = [...wxml.matchAll(/<view class="menu-group-title">\s*<text>([^<]+)<\/text>/g)].map(
    (m) => m[1]
  );
  assert.deepEqual(groupMatches, ["账本与记账", "账单回顾", "偏好与帮助"]);

  // 2. 每组可见条目数分别为 4 / 2 / 2（关于蜜记以注释形式保留）
  const sections = wxml.split(/<view class="menu-section[^>]*>/).slice(1);
  assert.equal(sections.length, 3);
  assert.deepEqual(
    sections.map((s) => (s.match(/class="menu-item"/g) || []).length),
    [4, 2, 2]
  );
  assert.match(rawWxml, /<!--[\s\S]*?关于蜜记[\s\S]*?-->/);

  // 3. 移除所有菜单说明性副标题，账本管理菜单不显示当前账本名称
  assert.doesNotMatch(wxml, /class="menu-subtitle"/);
  assert.doesNotMatch(wxml, /class="menu-meta"/);

  // 4. 八项可见菜单顺序、标题、专属图标资源、色系类与路由一一对应
  const expectedItems = [
    { title: "账本管理", url: "/pkg-ledger/ledgers/ledgers", icon: "/icons/ui/mine/ledger.svg", box: "menu-icon-box--ledger" },
    { title: "预算管理", url: "/pkg-ledger/budget/budget", icon: "/icons/ui/mine/budget.svg", box: "menu-icon-box--budget" },
    { title: "分类与标签", url: "/pkg-settings/data-management/data-management", icon: "/icons/ui/mine/category.svg", box: "menu-icon-box--category" },
    { title: "成员管理", url: "/pkg-ledger/members/members", icon: "/icons/ui/mine/members.svg", box: "menu-icon-box--members" },
    { title: "月度海报分享", url: "/pkg-report/report/share_card", icon: "/icons/ui/mine/poster.svg", box: "menu-icon-box--poster" },
    { title: "年度账单回顾", url: "/pkg-report/report/annual_report", icon: "/icons/ui/mine/annual.svg", box: "menu-icon-box--annual" },
    { title: "个性化设置", url: "/pkg-settings/settings/personalize", icon: "/icons/ui/mine/personalize.svg", box: "menu-icon-box--personalize" },
    { title: "帮助中心", url: "/pkg-settings/settings/help_center", icon: "/icons/ui/mine/help.svg", box: "menu-icon-box--help" },
  ];

  const menuItemBlocks = [...wxml.matchAll(/<view\s+class="menu-item"[\s\S]*?<image class="bee-cell-arrow-svg"[^>]*><\/image>\s*<\/view>/g)].map(
    (m) => m[0]
  );
  assert.equal(menuItemBlocks.length, 8);

  expectedItems.forEach((expected, idx) => {
    const block = menuItemBlocks[idx];
    assert.match(block, new RegExp(`data-url="${expected.url.replace(/\//g, "\\/")}"`), `第 ${idx + 1} 项 URL 匹配`);
    assert.match(block, new RegExp(`<text class="menu-title">${expected.title}<\\/text>`), `第 ${idx + 1} 项标题匹配`);
    assert.match(block, new RegExp(`src="${expected.icon.replace(/\//g, "\\/")}"`), `第 ${idx + 1} 项专属图标匹配`);
    assert.match(block, new RegExp(expected.box), `第 ${idx + 1} 项图标容器色系类匹配`);
    assert.match(wxss, new RegExp(`\\.${expected.box}\\s*\\{`), `WXSS 定义了 .${expected.box}`);
    assert.equal(fs.existsSync(path.join(root, "miniprogram", expected.icon.slice(1))), true, `${expected.icon} 文件存在`);
    assert.match(block, /role="button"/, `第 ${idx + 1} 项具备 role="button"`);
    assert.match(block, /aria-label="/, `第 ${idx + 1} 项具备 aria-label`);
  });

  // 5. 已更名为「分类与标签」，不再出现旧的「数据管理」入口文案
  assert.doesNotMatch(wxml, />数据管理</);

  // 6. 同步校验 data-management.json 导航栏标题
  const dmJson = JSON.parse(read("miniprogram/pkg-settings/data-management/data-management.json"));
  assert.equal(dmJson.navigationBarTitleText, "分类与标签");
});

test("我的页面视觉与无障碍规范：去彩虹化、116rpx 对齐分割线、88rpx 设置热区、快捷账本入口与透明品牌底栏", () => {
  const wxml = read("miniprogram/pages/mine/mine.wxml");
  const wxss = read("miniprogram/pages/mine/mine.wxss");

  // 移除冗余问候行与彩虹底色类
  assert.doesNotMatch(wxml, /greeting-banner/);
  assert.doesNotMatch(wxss, /\.icon-ledger|\.icon-category|\.icon-search|\.icon-poster|\.icon-report|\.icon-about/);
  assert.doesNotMatch(wxml, /\u203A/);

  // 88rpx 触控热区与 116rpx 文字对齐分割线
  assert.match(wxss, /\.profile-setting\s*\{[^}]*min-width:\s*88rpx[^}]*min-height:\s*88rpx/);
  assert.match(wxss, /\.menu-divider\s*\{[^}]*margin-left:\s*116rpx/);

  // 皮肤材质支持与透明 logo_216.png 品牌底栏
  assert.match(wxss, /\.appearance-skinned\s+\.profile-card,\s*\.appearance-skinned\s+\.menu-card/);
  assert.match(wxml, /class="footer-logo" src="\/images\/logo_216\.png"/);

  // 当前账本胶囊与“参与账本”统计格可快捷跳转账本管理
  assert.match(wxml, /class="current-ledger-tag"[\s\S]*?bindtap="navigateTo"[\s\S]*?data-url="\/pkg-ledger\/ledgers\/ledgers"/);
  assert.match(wxml, /class="stat-cell stat-cell--interactive"[\s\S]*?bindtap="navigateTo"[\s\S]*?data-url="\/pkg-ledger\/ledgers\/ledgers"/);
});

test("mine.js 清理旧头像死代码，保留资料同步、并发防乱序与卸载清理契约", async () => {
  const minePath = require.resolve("../miniprogram/pages/mine/mine.js");
  const cloudPath = require.resolve("../miniprogram/utils/cloud.js");

  const origPage = global.Page;
  const origGetApp = global.getApp;
  const origWx = global.wx;
  const origLoad = Module._load;

  let pageDef = null;
  let unsubCalled = false;
  let tabSelected = null;
  const navUrls = [];
  const storage = { user_avatar: "cloud://cached-avatar" };
  const pendingCloud = [];
  const currentApp = {
    globalData: {
      isLoggedIn: true,
      user: { _id: "u1", nickName: "蜜友A", userNo: "1024", avatarUrl: "cloud://cached-avatar" },
      currentLedger: { _id: "l1", name: "日常账本" },
    },
    whenLoginReady(cb) {
      cb({
        user: currentApp.globalData.user,
        currentLedger: currentApp.globalData.currentLedger,
        stats: { recordCount: 12, ledgerCount: 2 },
      });
      return () => { unsubCalled = true; };
    },
    setCurrentLedger(ledger) {
      currentApp.globalData.currentLedger = ledger;
    },
  };

  global.Page = (def) => { pageDef = def; };
  global.getApp = () => currentApp;
  global.wx = {
    getStorageSync: (k) => storage[k],
    setStorageSync: (k, v) => { storage[k] = v; },
    navigateTo: ({ url }) => navUrls.push(url),
    stopPullDownRefresh() {},
  };

  Module._load = function (request, parent, isMain) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === cloudPath) {
      return {
        callCloud(route) {
          return new Promise((resolve) => {
            pendingCloud.push({ route, resolve });
          });
        },
      };
    }
    return origLoad.apply(this, arguments);
  };

  try {
    delete require.cache[minePath];
    require(minePath);

    // 确认旧头像直传死代码与问候逻辑已清理
    assert.equal(pageDef.onChooseAvatar, undefined);
    assert.equal(pageDef.chooseMediaFallback, undefined);
    assert.equal(pageDef.handleAvatarUpdate, undefined);
    assert.equal(pageDef.updateGreeting, undefined);

    const page = {
      ...pageDef,
      data: structuredClone(pageDef.data),
      setData(patch) { Object.assign(this.data, patch); },
      getTabBar() {
        return { setData(patch) { tabSelected = patch.selected; } };
      },
    };

    page.onLoad();
    assert.equal(page.data.user.avatarUrl, "cloud://cached-avatar");
    assert.equal(pendingCloud.length, 1);

    // 触发 onShow 并发发起第二次请求，验证过期响应不覆盖最新数据
    currentApp.globalData.currentLedger = { _id: "l2", name: "家庭账本" };
    page.onShow();
    assert.equal(tabSelected, 4);
    assert.equal(page.data.currentLedger.name, "家庭账本");
    assert.equal(pendingCloud.length, 2);

    // 先完成较新的第 2 次请求
    pendingCloud[1].resolve({
      user: { _id: "u1", nickName: "新昵称", userNo: "1024", avatarUrl: "cloud://new" },
      currentLedger: { _id: "l2", name: "家庭账本" },
      stats: { recordCount: 88, ledgerCount: 3 },
    });
    await new Promise((r) => setTimeout(r, 10));

    // 后完成已过期的第 1 次请求，必须被丢弃
    pendingCloud[0].resolve({
      user: { _id: "u1", nickName: "过期昵称", userNo: "1024", avatarUrl: "cloud://old" },
      currentLedger: { _id: "l1", name: "旧账本" },
      stats: { recordCount: 1, ledgerCount: 1 },
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(page.data.user.nickName, "新昵称");
    assert.equal(page.data.currentLedger.name, "家庭账本");
    assert.equal(page.data.stats.recordCount, 88);
    assert.equal(page.data.stats.ledgerCount, 3);

    // 跳转能力校验
    page.openProfileEdit();
    page.navigateTo({ currentTarget: { dataset: { url: "/pkg-settings/data-management/data-management" } } });
    assert.deepEqual(navUrls, [
      "/pkg-settings/profile-edit/profile-edit",
      "/pkg-settings/data-management/data-management",
    ]);

    // 卸载取消登录订阅
    page.onUnload();
    assert.equal(unsubCalled, true);
  } finally {
    global.Page = origPage;
    global.getApp = origGetApp;
    global.wx = origWx;
    Module._load = origLoad;
    delete require.cache[minePath];
  }
});
