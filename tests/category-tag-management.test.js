const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = (p) => fs.readFileSync(p, 'utf8');

test('数据管理入口与页面注册', () => {
  const app = JSON.parse(read('miniprogram/app.json'));
  const pkgSettings = (app.subpackages || []).find((p) => p.root === 'pkg-settings');
  assert.ok(pkgSettings, 'pkg-settings subpackage registered');
  for (const page of [
    'data-management/data-management',
    'category-migration/category-migration',
    'tag-management/tag-management',
    'data/export',
  ]) {
    assert.ok(pkgSettings.pages.includes(page), `registered ${page}`);
  }
  const page = read('miniprogram/pkg-settings/data-management/data-management.wxml');
  const pageJson = JSON.parse(read('miniprogram/pkg-settings/data-management/data-management.json'));
  assert.equal(pageJson.navigationBarTitleText, '分类与标签');
  assert.doesNotMatch(page, /class="section-title"/);
  assert.doesNotMatch(page, /class="row-desc"/);
  assert.match(page, /分类管理/);
  assert.match(page, /分类迁移/);
  assert.match(page, /标签管理/);
  // 问题 9：数据管理页隐藏“账单数据”菜单及账单导出入口，不留多余空分组
  assert.doesNotMatch(page, /账单数据/);
  assert.doesNotMatch(page, /账单导出/);
  assert.doesNotMatch(page, /\/pkg-settings\/data\/export/);
  assert.equal((page.match(/class="section"/g) || []).length, 1, '仅保留分类与标签一个菜单分组，无多余空块');
  assert.equal((page.match(/class="menu-row"/g) || []).length, 3, '保留分类管理、分类迁移、标签管理三个入口');
});

test('分类和标签云函数路由已注册，记录支持 tagIds', () => {
  const entry = read('cloudfunctions/yueji/index.js');
  for (const route of [
    'category/reorder',
    'category/migrate',
    'tag/list',
    'tag/save',
    'tag/delete',
    'tag/reorder',
    'tag/generate-default',
    'tag/clear-unused',
  ]) {
    assert.match(entry, new RegExp(route.replace('/', '\\/')));
  }
  const record = read('cloudfunctions/yueji/handlers/record.handler.js');
  assert.match(record, /tagIds/);
});

test('TagSeedService 规范对齐：24个预设标签与20色预设调色板', () => {
  // Mock wx-server-sdk 使得 tag.handler 可以在 pure node 环境正常 require
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        database: () => ({
          collection: () => ({}),
          command: {},
        }),
      };
    }
    return originalLoad.apply(this, arguments);
  };

  let tagHandler;
  try {
    tagHandler = require('../cloudfunctions/yueji/handlers/tag.handler');
  } finally {
    Module._load = originalLoad;
  }

  assert(Array.isArray(tagHandler.PRESET_COLORS), 'PRESET_COLORS 必须是数组');
  assert.equal(tagHandler.PRESET_COLORS.length, 20, '预设调色板必须包含20种颜色');

  // 验证20色列表完全匹配 BeeCount TagSeedService
  const expectedColors = [
    '#FF5722', '#E91E63', '#9C27B0', '#673AB7', '#3F51B5',
    '#2196F3', '#03A9F4', '#00BCD4', '#009688', '#4CAF50',
    '#8BC34A', '#CDDC39', '#FFC107', '#FF9800', '#795548',
    '#607D8B', '#F44336', '#00E676', '#FF4081', '#536DFE',
  ];
  assert.deepEqual(tagHandler.PRESET_COLORS, expectedColors);

  // 验证24个预设标签
  assert(Array.isArray(tagHandler.DEFAULT_TAGS), 'DEFAULT_TAGS 必须是数组');
  assert.equal(tagHandler.DEFAULT_TAGS.length, 24, '预设标签必须包含24个');

  // 常用商家 12
  const merchants = ['美团', '饿了么', '淘宝', '京东', '拼多多', '星巴克', '瑞幸咖啡', '麦当劳', '肯德基', '盒马', '山姆', 'Costco'];
  // 场景类 5
  const scenes = ['出差', '旅行', '聚餐', '网购', '日常'];
  // 其他 3
  const others = ['报销', '可退款', '已退款'];
  // 记账方式 4
  const methods = ['语音记账', '图片记账', '拍照记账', 'AI记账'];

  const allNames = [...merchants, ...scenes, ...others, ...methods];
  const actualNames = tagHandler.DEFAULT_TAGS.map((t) => t.name);
  assert.deepEqual(actualNames, allNames);

  // 验证颜色格式及关键映射
  for (const tag of tagHandler.DEFAULT_TAGS) {
    assert(/^#[0-9A-Fa-f]{6}$/.test(tag.color), `标签 ${tag.name} 的颜色 ${tag.color} 格式不正确`);
  }
  const tagMap = Object.fromEntries(tagHandler.DEFAULT_TAGS.map((t) => [t.name, t.color]));
  assert.equal(tagMap['美团'], '#FF5722');
  assert.equal(tagMap['瑞幸咖啡'], '#795548');
  assert.equal(tagMap['AI记账'], '#9C27B0');
});

test('分类管理交互：列表 WXS 拖拽排序、悬浮不半透明、防滚动及设计系统 token', () => {
  const json = JSON.parse(read('miniprogram/pkg-settings/category/category.json'));
  const wxml = read('miniprogram/pkg-settings/category/category.wxml');
  const wxss = read('miniprogram/pkg-settings/category/category.wxss');
  const js = read('miniprogram/pkg-settings/category/category.js');
  const wxs = read('miniprogram/pkg-settings/category/category-drag.wxs');

  // 页面级禁止窗口滚动 + scroll-view 锁滚 + page-meta 双重防滚
  assert.equal(json.disableScroll, true);
  assert.match(wxml, /^<page-meta[^>]*overflow:\s*hidden;/);
  assert.match(wxml, /<scroll-view[\s\S]*?scroll-y="\{\{!isDragging\}\}"/);
  assert.match(wxml, /<wxs\s+src="\.\/category-drag\.wxs"\s+module="drag"\s*\/>/);

  // 列表结构、手柄与原生 JS bindlongpress（change: 属性须使用纯小写单单词，禁用连字符与大写）
  assert.match(wxml, /class="category-list/);
  assert.match(wxml, /class="category-row/);
  assert.match(wxml, /class="drag-handle"/);
  assert.match(wxml, /\bactivate="\{\{dragActivateToken\}\}"/);
  assert.match(wxml, /\bchange:activate="\{\{drag\.onDragActivate\}\}"/);
  assert.match(wxml, /\breset="\{\{dragResetSignal\}\}"/);
  assert.match(wxml, /\bchange:reset="\{\{drag\.onResetSignal\}\}"/);
  assert.doesNotMatch(wxml, /change:[a-zA-Z]*[-A-Z]/);
  assert.doesNotMatch(wxml, /bind:longpress="\{\{drag\./);
  assert.match(wxml, /bindlongpress="onCategoryLongPress"/);
  assert.match(wxml, /catch:touchmove="\{\{drag\.onTouchMove\}\}"/);
  assert.match(wxml, /GripVertical\.svg/);

  // 样式使用设计变量、悬浮不半透明、不含已弃用黄色
  assert.match(wxss, /\.category-row\.dragging/);
  assert.match(wxss, /opacity:\s*1\s*!important/);
  assert.doesNotMatch(wxss, /opacity:\s*0\.95/);
  assert.match(wxss, /--bee-primary/);
  assert.doesNotMatch(wxss, /#fff5d0/);
  assert.doesNotMatch(wxss, /#9a7510/);

  // WXS ES5 合规性与导出
  assert.match(wxs, /onDragActivate:\s*onDragActivate/);
  assert.doesNotMatch(wxs, /\b(let|const)\b/);
  assert.doesNotMatch(wxs, /=>/);
  assert.doesNotMatch(wxs, /`/);
  assert.doesNotMatch(wxs, /\bNumber\s*\(/);

  // 脚本支持 JS 长按激活、WXS 拖拽生命周期与排序保存
  assert.match(js, /onCategoryLongPress/);
  assert.match(js, /onDragStart/);
  assert.match(js, /onDragTargetChange/);
  assert.match(js, /onDragFinish/);
  assert.match(js, /commitDragReorder/);
  assert.match(js, /saveReorder/);
  assert.match(js, /category\/reorder/);
});

function loadCategoryPageForTest({ isOwner = true, cloudHandler }) {
  const fullPath = path.resolve(__dirname, '../miniprogram/pkg-settings/category/category.js');
  const prevApp = global.getApp;
  const prevPage = global.Page;
  const prevWx = global.wx;
  const origLoad = Module._load;

  let capturedDef = null;
  let invalidatedLedgerId = null;
  const storage = {};
  const requests = [];

  const app = {
    globalData: {
      openid: 'cat-test-user',
      safeAreaInsets: { bottom: 0 },
      currentLedger: { _id: 'ledger-1', type: 'shared', role: isOwner ? 'owner' : 'member' },
    },
    whenLoginReady(cb) {
      cb({ currentLedger: app.globalData.currentLedger });
      return () => {};
    },
    getDomainRevision() {
      return 1;
    },
    invalidateDashboardCache(id) {
      invalidatedLedgerId = id;
    },
  };

  global.getApp = () => app;
  global.Page = (def) => {
    capturedDef = def;
  };
  global.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375 }),
    getStorageSync: (k) => storage[k] || null,
    setStorageSync: (k, v) => {
      storage[k] = v;
    },
    removeStorageSync: (k) => {
      delete storage[k];
    },
    vibrateShort: () => {},
    stopPullDownRefresh: () => {},
  };

  Module._load = function (request) {
    if (request === '../../utils/cloud') {
      return {
        callCloud: (route, payload = {}, options = {}) => {
          requests.push({ route, payload, options });
          return cloudHandler ? cloudHandler(route, payload, options) : Promise.resolve({});
        },
      };
    }
    return origLoad.apply(this, arguments);
  };

  delete require.cache[fullPath];
  try {
    require(fullPath);
  } finally {
    Module._load = origLoad;
  }

  const page = {
    ...capturedDef,
    data: structuredClone(capturedDef.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
  };

  return {
    page,
    requests,
    storage,
    getInvalidatedLedgerId: () => invalidatedLedgerId,
    restore() {
      global.getApp = prevApp;
      global.Page = prevPage;
      global.wx = prevWx;
    },
  };
}

test('分类管理行为：isOther 置底与 sortableCount 权限计算', (t) => {
  const ownerCtx = loadCategoryPageForTest({ isOwner: true });
  t.after(ownerCtx.restore);
  ownerCtx.page.setData({ ledgerId: 'ledger-1', isOwner: true });
  ownerCtx.page.applyCloudCategories([
    { _id: 'c_other', name: '其他', type: 'expense', isOther: true, sort: 0 },
    { _id: 'c2', name: '交通', type: 'expense', sort: 2 },
    { _id: 'c1', name: '餐饮', type: 'expense', sort: 1 },
  ]);

  assert.deepEqual(
    ownerCtx.page.data.displayList.map((c) => c._id),
    ['c1', 'c2', 'c_other'],
    '系统其他分类必须固定置底'
  );
  assert.equal(ownerCtx.page.data.sortableCount, 2, 'owner 可排序数应排除 isOther');

  const memberCtx = loadCategoryPageForTest({ isOwner: false });
  t.after(memberCtx.restore);
  memberCtx.page.setData({ ledgerId: 'ledger-1', isOwner: false });
  memberCtx.page.applyCloudCategories([
    { _id: 'c1', name: '餐饮', type: 'expense', sort: 1 },
    { _id: 'c2', name: '交通', type: 'expense', sort: 2 },
    { _id: 'c_other', name: '其他', type: 'expense', isOther: true, sort: 99 },
  ]);
  assert.equal(memberCtx.page.data.sortableCount, 0, '非 owner 不可排序');
});

test('分类管理行为：拖拽完成提交重排、排除 isOther、失效缓存与拦截误点击', async (t) => {
  const ctx = loadCategoryPageForTest({
    isOwner: true,
    cloudHandler: async () => ({ ledgerId: 'ledger-1' }),
  });
  t.after(ctx.restore);

  ctx.page.setData({ ledgerId: 'ledger-1', isOwner: true });
  ctx.page.applyCloudCategories([
    { _id: 'c1', name: '餐饮', type: 'expense', icon: 'Utensils', sort: 0 },
    { _id: 'c2', name: '交通', type: 'expense', icon: 'Bus', sort: 1 },
    { _id: 'c3', name: '购物', type: 'expense', icon: 'ShoppingBag', sort: 2 },
    { _id: 'c_other', name: '其他', type: 'expense', icon: 'Shapes', isOther: true, sort: 3 },
  ]);

  ctx.page.onDragStart({ index: 0 });
  assert.equal(ctx.page.data.isDragging, true);

  // 拖拽过程中点击应被拦截，不打开编辑弹窗
  ctx.page.onCategoryTap({ currentTarget: { dataset: { item: ctx.page.data.displayList[0] } } });
  assert.equal(ctx.page.data.showModal, false);

  // 拖到原位置不发云请求，但复位 dragResetSignal
  const prevSignal = ctx.page.data.dragResetSignal;
  ctx.page.commitDragReorder(0, 0);
  assert.equal(ctx.page.data.dragResetSignal, prevSignal + 1);
  assert.equal(ctx.requests.length, 0);

  // 拖到新位置并提交
  ctx.page.onDragFinish({ fromIndex: 0, toIndex: 2 });
  assert.equal(ctx.page._isSnapping, true);

  // 吸附期间点击也应被拦截
  ctx.page.onCategoryTap({ currentTarget: { dataset: { item: ctx.page.data.displayList[1] } } });
  assert.equal(ctx.page.data.showModal, false);

  await new Promise((resolve) => setTimeout(resolve, 250));

  assert.deepEqual(
    ctx.page.data.displayList.map((c) => c._id),
    ['c2', 'c3', 'c1', 'c_other']
  );
  assert.equal(ctx.page.data.isDragging, false);
  assert.equal(ctx.page.data.draggingIndex, -1);
  assert.equal(ctx.page.data.dragResetSignal, prevSignal + 2);
  assert.equal(ctx.requests.length, 1);
  assert.equal(ctx.requests[0].route, 'category/reorder');
  assert.deepEqual(ctx.requests[0].payload.items, [
    { categoryId: 'c2', sortOrder: 0 },
    { categoryId: 'c3', sortOrder: 1 },
    { categoryId: 'c1', sortOrder: 2 },
  ]);
  assert.equal(ctx.getInvalidatedLedgerId(), 'ledger-1');
  assert.ok(Array.isArray(ctx.storage['beecount_categories_ledger-1_expense']));

  // 清理 _justDraggedTimer，防止句柄残留
  ctx.page.onUnload();
});

test('分类管理行为：共享账本无 role 字段但 ownerOpenid 匹配时仍支持长按拖拽，且 WXS 双路激活正常跟手让位', async (t) => {
  // 1. 验证 auth/login 原始共享账本（无 role 字段，有 ownerOpenid）正确识别 isOwner = true
  const fullPath = path.resolve(__dirname, '../miniprogram/pkg-settings/category/category.js');
  const prevApp = global.getApp;
  const prevPage = global.Page;
  const prevWx = global.wx;
  const origLoad = Module._load;

  let capturedDef = null;
  const rawSharedLedger = { _id: 'ledger-shared-raw', type: 'shared', ownerOpenid: 'owner-u1' };
  const app = {
    globalData: {
      openid: 'owner-u1',
      safeAreaInsets: { bottom: 0 },
      currentLedger: rawSharedLedger,
    },
    whenLoginReady(cb) {
      cb({ openid: 'owner-u1', currentLedger: rawSharedLedger });
      return () => {};
    },
    getDomainRevision: () => 1,
    invalidateDashboardCache: () => {},
  };

  global.getApp = () => app;
  global.Page = (def) => { capturedDef = def; };
  global.wx = {
    getSystemInfoSync: () => ({ windowWidth: 375 }),
    getStorageSync: () => null,
    setStorageSync: () => {},
    removeStorageSync: () => {},
    vibrateShort: () => {},
  };
  Module._load = function (req) {
    if (req === '../../utils/cloud') {
      return {
        callCloud: async () => ({
          role: 'owner',
          categories: [
            { _id: 'c1', name: '餐饮', type: 'expense', sort: 0 },
            { _id: 'c2', name: '交通', type: 'expense', sort: 1 },
            { _id: 'c3', name: '数码', type: 'expense', sort: 2 },
          ],
        }),
      };
    }
    return origLoad.apply(this, arguments);
  };
  delete require.cache[fullPath];
  try {
    require(fullPath);
  } finally {
    Module._load = origLoad;
  }
  t.after(() => {
    global.getApp = prevApp;
    global.Page = prevPage;
    global.wx = prevWx;
  });

  const page = {
    ...capturedDef,
    data: structuredClone(capturedDef.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (typeof cb === 'function') cb();
    },
  };
  page.onLoad({});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(page.data.isOwner, true, '共享账本 ownerOpenid 匹配时必须识别为 owner');
  assert.equal(page.data.sortableCount, 3);

  // 触发整行长按 -> 生成字符串令牌并锁定 isDragging
  page.onCategoryLongPress({ currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.data.isDragging, true);
  assert.match(page.data.dragActivateToken, /^1:0:\d+(\.\d+)?:3$/);

  // 2. 直接执行 category-drag.wxs 验证完整跟手、让位、吸附与复位逻辑
  const dragWxs = require('../miniprogram/pkg-settings/category/category-drag.wxs');
  const wxsState = {};
  const calls = [];
  const rows = [0, 1, 2].map(() => ({
    classes: new Set(),
    style: {},
    addClass(c) { this.classes.add(c); },
    removeClass(c) { this.classes.delete(c); },
    setStyle(s) { Object.assign(this.style, s); },
  }));
  const ownerInstance = {
    getState: () => wxsState,
    selectAllComponents: () => rows,
    selectComponent: (sel) => rows[Number(sel.replace('#cat-row-', ''))] || null,
    callMethod: (name, payload) => calls.push({ name, payload }),
  };

  // 按下行 0 -> JS longpress token 到达 -> 向下拖动 120px（跨越 2 个槽位，slotHeight=64）
  dragWxs.onRowTouchStart(
    { timeStamp: 100, touches: [{ clientX: 100, clientY: 200 }], currentTarget: { dataset: { index: 0, slotHeight: 64, sortableCount: 3 } } },
    ownerInstance
  );
  dragWxs.onDragActivate('1:0:64:3', '', ownerInstance);
  assert.equal(wxsState.dragging, true);
  assert.equal(rows[0].classes.has('dragging'), true);
  assert.equal(rows[0].style.opacity, '1');

  const moveRet = dragWxs.onTouchMove({ timeStamp: 500, touches: [{ clientX: 100, clientY: 320 }] }, ownerInstance);
  assert.equal(moveRet, false, '拖拽态 touchmove 必须返回 false 阻止默认滚动');
  assert.equal(rows[0].style.transform, 'translate3d(0, 120px, 0) scale(1.03)');
  assert.equal(rows[0].style.transition, 'none', '拖拽跟手禁止 transition 滞后');
  assert.equal(rows[1].style.transform, 'translate3d(0, -64px, 0)', '其余项平滑让位');
  assert.equal(rows[2].style.transform, 'translate3d(0, -64px, 0)', '其余项平滑让位');

  // 松手吸附到槽位 2（snapDy = 128px, scale(1)）
  dragWxs.onTouchEnd({}, ownerInstance);
  assert.equal(rows[0].style.transform, 'translate3d(0, 128px, 0) scale(1)');
  assert.deepEqual(calls[calls.length - 1], { name: 'onDragFinish', payload: { fromIndex: 0, toIndex: 2 } });

  // 复位信号清零所有 transform，且切换 Tab 与二次长按拖拽均可正常恢复（含 snapping 超时自愈）
  dragWxs.onResetSignal(1, 0, ownerInstance);
  assert.equal(rows[0].style.transform, 'none');
  assert.equal(rows[0].classes.has('dragging'), false);
  assert.equal(wxsState.snapping, false);

  // 模拟异常未收到 reset 信号时，超过 350ms 后再次长按也能自动自愈解锁
  wxsState.snapping = true;
  wxsState.snapStartTime = 500;
  dragWxs.onRowTouchStart(
    { timeStamp: 1000, touches: [{ clientX: 80, clientY: 200 }], currentTarget: { dataset: { index: 1, slotHeight: 64, sortableCount: 3 } } },
    ownerInstance
  );
  assert.equal(wxsState.snapping, false, '超时残留 snapping 必须自动自愈解锁');
  const fallbackMove = dragWxs.onTouchMove({ timeStamp: 1400, touches: [{ clientX: 80, clientY: 264 }] }, ownerInstance);
  assert.equal(fallbackMove, false);
  assert.equal(wxsState.dragging, true);
  assert.equal(wxsState.targetIndex, 2);
  dragWxs.onTouchEnd({ timeStamp: 1450 }, ownerInstance);
  dragWxs.onResetSignal(2, 1, ownerInstance);
});

test('分类迁移契约：修复属性插值，支持底部抽屉选择器，禁用同源目标与二次确认', () => {
  const wxml = read('miniprogram/pkg-settings/category-migration/category-migration.wxml');
  const json = read('miniprogram/pkg-settings/category-migration/category-migration.json');
  const js = read('miniprogram/pkg-settings/category-migration/category-migration.js');

  // 确保修复了未插值的原生 picker bug
  assert.doesNotMatch(wxml, /range="fromNames"/);
  assert.doesNotMatch(wxml, /value="fromIndex"/);

  // 注册了 bee-confirm
  assert.match(json, /bee-confirm/);

  // 包含来源与目标卡片、流向箭头、底部抽屉选择器
  assert.match(wxml, /choice-card/);
  assert.match(wxml, /picker-sheet/);
  assert.match(wxml, /ChevronRight\.svg/);
  assert.match(wxml, /ArrowDown\.svg/);

  // 目标选择过滤/禁用源分类
  assert.match(js, /fromCategory/);
  assert.match(js, /toCategory/);
  assert.match(wxml, /picker-item-disabled/);

  // 包含 bee-confirm 弹窗与开始迁移触发
  assert.match(wxml, /bee-confirm/);
  assert.match(js, /category\/migrate/);
});

test('标签管理契约：支持20色调色板、24默认标签、编辑弹层、未用清理与二次确认', () => {
  const wxml = read('miniprogram/pkg-settings/tag-management/tag-management.wxml');
  const json = read('miniprogram/pkg-settings/tag-management/tag-management.json');
  const js = read('miniprogram/pkg-settings/tag-management/tag-management.js');

  // 注册 bee-confirm
  assert.match(json, /bee-confirm/);

  // 支持 20 颜色色块选择与当前选中勾选
  assert.match(wxml, /palette-grid/);
  assert.match(wxml, /color-swatch/);
  assert.match(wxml, /swatch-check/);

  // 包含空状态引导生成24个默认标签
  assert.match(wxml, /24 个.*预设标签/);

  // 支持清理未用标签操作
  assert.match(wxml, /清理未用/);
  assert.match(js, /confirmClearUnused/);
  assert.match(js, /tag\/clear-unused/);

  // 支持新建/编辑底部弹层
  assert.match(wxml, /modal-sheet/);
  assert.match(wxml, /preview-capsule/);
  assert.match(js, /openEdit/);
  assert.match(js, /save/);
  assert.match(js, /tag\/save/);
  assert.match(js, /remove/);
  assert.match(js, /tag\/delete/);
});

test('严格视觉规范：data-management、category-migration、tag-management 及 category 绝无 Unicode ›', () => {
  function walk(dir) {
    let res = [];
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) res = res.concat(walk(p));
      else res.push(p);
    }
    return res;
  }

  const dirs = [
    'miniprogram/pkg-settings/data-management',
    'miniprogram/pkg-settings/category-migration',
    'miniprogram/pkg-settings/tag-management',
    'miniprogram/pkg-settings/category',
  ];

  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const text = fs.readFileSync(file, 'utf8');
      assert(
        !text.includes('\u203A'),
        `文件 ${file} 含有禁止的 Unicode 字符 › (\\u203A)，必须使用 SVG 图标`
      );
    }
  }
});

test('所有相关配置文件 JSON 语法合法性', () => {
  for (const file of [
    'miniprogram/app.json',
    'miniprogram/pkg-settings/data-management/data-management.json',
    'miniprogram/pkg-settings/category-migration/category-migration.json',
    'miniprogram/pkg-settings/tag-management/tag-management.json',
    'miniprogram/pkg-settings/category/category.json',
  ]) {
    assert.doesNotThrow(() => JSON.parse(read(file)), `JSON 文件 ${file} 语法非法`);
  }
});
