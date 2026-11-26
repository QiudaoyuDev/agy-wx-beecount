// Run with: node --test tests/tab-swipe-switch.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const helper = require('../miniprogram/utils/tab-swipe-helper');

function loadWxs(relPath) {
  const code = read(relPath);
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    parseFloat,
    parseInt,
    isNaN,
    Math,
  };
  vm.runInNewContext(code, sandbox, { filename: relPath });
  return mod.exports;
}

function createMockOwnerInstance(options = {}) {
  const state = {};
  const trackStyles = [];
  const calls = [];
  const rafQueue = [];

  const track = options.hasTrack === false ? null : {
    setStyle(style) {
      trackStyles.push(JSON.parse(JSON.stringify(style || {})));
    },
  };

  const ownerInstance = {
    getState() {
      return state;
    },
    selectComponent(selector) {
      if (selector === '#tabSwipeTrack') return track;
      return null;
    },
    callMethod(name, payload) {
      calls.push({ name, payload: JSON.parse(JSON.stringify(payload || {})) });
    },
    requestAnimationFrame(fn) {
      rafQueue.push(fn);
    },
    flushRaf() {
      while (rafQueue.length) {
        const fn = rafQueue.shift();
        fn();
      }
    },
  };

  return { ownerInstance, state, trackStyles, calls };
}

function makeTouchEvent(x, y, dataset = {}, touchesCount = 1) {
  const touches = Array.from({ length: touchesCount }, () => ({ clientX: x, clientY: y }));
  return {
    touches,
    currentTarget: { dataset },
  };
}

test('tab-swipe-helper: computeTabSwipeThreshold 按屏宽 30% 计算并钳位 110~150px', () => {
  assert.equal(helper.computeTabSwipeThreshold(375), 113);
  assert.equal(helper.computeTabSwipeThreshold(390), 117);
  assert.equal(helper.computeTabSwipeThreshold(430), 129);
  assert.equal(helper.computeTabSwipeThreshold(320), 110);
  assert.equal(helper.computeTabSwipeThreshold(600), 150);
  assert.equal(helper.computeTabSwipeThreshold(), helper.TAB_SWIPE_THRESHOLD_PX);
});

test('tab-swipe-helper: 方向锁定、扣除死区后的阈值判定、边界阻尼与禁用状态', () => {
  // 纵向滑动优先放行，不锁定横向
  const vertical = helper.resolveTabSwipeDecision({ dx: 12, dy: 40, currentIndex: 0, tabCount: 3 });
  assert.equal(vertical.lockedAxis, 'vertical');
  assert.equal(vertical.shouldSwitch, false);

  // 未达到最小横向锁定距离（16px）或斜向比不足（1.5x）不锁定
  const tiny = helper.resolveTabSwipeDecision({ dx: 16, dy: 1, currentIndex: 0, tabCount: 3 });
  assert.equal(tiny.lockedAxis, '');
  assert.equal(tiny.shouldSwitch, false);

  const diagonal = helper.resolveTabSwipeDecision({ dx: 24, dy: 18, currentIndex: 0, tabCount: 3 });
  assert.equal(diagonal.lockedAxis, '');
  assert.equal(diagonal.shouldSwitch, false);

  // 扣除 16px 锁定死区后未达 120px 阈值（-135px -> 有效位移 -119px）不切换
  const below = helper.resolveTabSwipeDecision({ dx: -135, dy: 5, currentIndex: 0, tabCount: 3 });
  assert.equal(below.lockedAxis, 'horizontal');
  assert.equal(below.effectiveDx, -119);
  assert.equal(below.shouldSwitch, false);
  assert.equal(below.visualOffsetX, -119);

  // 扣除死区后达到 120px（-136px -> 有效位移 -120px）向左滑，切换到下一页
  const next = helper.resolveTabSwipeDecision({ dx: -136, dy: 10, currentIndex: 0, tabCount: 3 });
  assert.equal(next.lockedAxis, 'horizontal');
  assert.equal(next.effectiveDx, -120);
  assert.equal(next.shouldSwitch, true);
  assert.equal(next.direction, 1);
  assert.equal(next.targetIndex, 1);

  // 向右滑回到上一页
  const prev = helper.resolveTabSwipeDecision({ dx: 150, dy: 10, currentIndex: 2, tabCount: 3 });
  assert.equal(prev.shouldSwitch, true);
  assert.equal(prev.direction, -1);
  assert.equal(prev.targetIndex, 1);

  // 最左侧继续右滑：施加阻尼且不切换
  const leftEdge = helper.resolveTabSwipeDecision({ dx: 140, dy: 0, currentIndex: 0, tabCount: 3 });
  assert.equal(leftEdge.isBoundary, true);
  assert.equal(leftEdge.shouldSwitch, false);
  assert.ok(leftEdge.visualOffsetX > 0 && leftEdge.visualOffsetX <= helper.TAB_SWIPE_MAX_EDGE_OFFSET_PX);

  // 最右侧继续左滑：施加阻尼且不切换
  const rightEdge = helper.resolveTabSwipeDecision({ dx: -300, dy: 0, currentIndex: 2, tabCount: 3 });
  assert.equal(rightEdge.isBoundary, true);
  assert.equal(rightEdge.shouldSwitch, false);
  assert.equal(rightEdge.visualOffsetX, -helper.TAB_SWIPE_MAX_EDGE_OFFSET_PX);

  // disabled 或 cancelled 均不切换
  assert.equal(
    helper.resolveTabSwipeDecision({ dx: -180, dy: 0, currentIndex: 0, tabCount: 2, disabled: true }).shouldSwitch,
    false
  );
  assert.equal(
    helper.resolveTabSwipeDecision({ dx: -180, dy: 0, currentIndex: 0, tabCount: 2, cancelled: true }).shouldSwitch,
    false
  );
});

test('tab-swipe-helper: runTabSwipeTransition 支持关闭动效立即切换与快速连滑代次防重', async () => {
  const signals = [];
  let switched = 0;
  let settled = 0;
  const page = {
    setData(patch) {
      if (patch.tabSwipeSignal) signals.push(patch.tabSwipeSignal);
    },
  };

  // animated = false 立即执行切换与 reset
  helper.runTabSwipeTransition(page, {
    direction: 1,
    animated: false,
    applySwitch: () => { switched += 1; },
    onSettled: () => { settled += 1; },
  });
  assert.equal(switched, 1);
  assert.equal(settled, 1);
  assert.match(signals[0], /^reset:/);

  // 快速连滑：第一次被第二次取消，只生效最后一次
  switched = 0;
  settled = 0;
  signals.length = 0;
  helper.runTabSwipeTransition(page, {
    direction: 1,
    animated: true,
    applySwitch: () => { switched += 10; },
    onSettled: () => { settled += 10; },
  });
  helper.runTabSwipeTransition(page, {
    direction: -1,
    animated: true,
    applySwitch: () => { switched += 1; },
    onSettled: () => { settled += 1; },
  });

  await new Promise((r) => setTimeout(r, helper.TAB_SWIPE_EXIT_MS + helper.TAB_SWIPE_ENTER_MS + 60));
  assert.equal(switched, 1);
  assert.equal(settled, 1);
  assert.ok(signals.some((s) => /^enter:\d+:-1$/.test(s)));
  assert.ok(signals.some((s) => /^reset:\d+$/.test(s)));

  helper.clearTabSwipeTimers(page);
});

test('tab-swipe.wxs: 锁原点零跳变跟手、阈值触感提示、拉回取消、边界阻尼与动效开关', () => {
  const wxs = loadWxs('miniprogram/utils/tab-swipe.wxs');

  // 1. 纵向滚动不拦截、不移动轨道
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(100, 100, ds), ownerInstance);
    const res = wxs.onTouchMove(makeTouchEvent(108, 150, ds), ownerInstance);
    assert.equal(res, undefined);
    assert.equal(trackStyles.length, 0);
    wxs.onTouchEnd(makeTouchEvent(108, 150, ds), ownerInstance);
    assert.equal(calls.length, 0);
  }

  // 2. 横向锁定后从 lockOriginX 零跳变起算：拖 90px（< 120px）松手平滑回弹，不切换
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 120, notifyLock: '1' };
    wxs.onTouchStart(makeTouchEvent(250, 200, ds), ownerInstance);
    // 第一次超过 16px 触发锁定，此时 lockOriginX = 230, dragDx = 0
    const lockRes = wxs.onTouchMove(makeTouchEvent(230, 204, ds), ownerInstance);
    assert.equal(lockRes, false);
    assert.equal(trackStyles[0].transform, 'translate3d(0px, 0, 0)');
    assert.deepEqual(calls[0], { name: 'onTabSwipeLockChange', payload: { locked: true } });

    // 继续向左拖 90px（230 -> 140），仍未达 120px
    wxs.onTouchMove(makeTouchEvent(140, 204, ds), ownerInstance);
    assert.equal(trackStyles[1].transform, 'translate3d(-90px, 0, 0)');
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeThresholdReach').length, 0);

    wxs.onTouchEnd(makeTouchEvent(140, 204, ds), ownerInstance);
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeSwitch').length, 0);
    const lastStyle = trackStyles[trackStyles.length - 1];
    assert.equal(lastStyle.transform, 'translate3d(0, 0, 0)');
    assert.match(lastStyle.transition, /transform 220ms/);
  }

  // 3. 越过阈值触发一次 onTabSwipeThresholdReach，若又拖回阈值以内松手则不切换
  {
    const { ownerInstance, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(300, 200, ds), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(280, 202, ds), ownerInstance); // lockOriginX = 280
    wxs.onTouchMove(makeTouchEvent(155, 202, ds), ownerInstance); // dragDx = -125 -> reach
    wxs.onTouchMove(makeTouchEvent(140, 202, ds), ownerInstance); // dragDx = -140 -> 保持已达态不重复触发
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeThresholdReach').length, 1);

    // 拖回 -80px 再松手：取消切换
    wxs.onTouchMove(makeTouchEvent(200, 202, ds), ownerInstance);
    wxs.onTouchEnd(makeTouchEvent(200, 202, ds), ownerInstance);
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeSwitch').length, 0);
  }

  // 4. 超过阈值（dragDx = -130 >= 120）松手触发切出并通知页面切换
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(300, 200, ds), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(280, 202, ds), ownerInstance); // lockOriginX = 280
    wxs.onTouchMove(makeTouchEvent(150, 202, ds), ownerInstance); // dragDx = -130
    wxs.onTouchEnd(makeTouchEvent(150, 202, ds), ownerInstance);

    const switchCall = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(switchCall);
    assert.deepEqual(switchCall.payload, { direction: 1, fromIndex: 0, toIndex: 1, animated: true });
    const exitStyle = trackStyles[trackStyles.length - 1];
    assert.equal(exitStyle.transform, 'translate3d(-96px, 0, 0)');
    assert.equal(exitStyle.opacity, '0.78');
    assert.match(exitStyle.transition, /130ms/);
  }

  // 5. 关闭动效（animate='0'）：不应用过渡动画并传递 animated: false
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 1, tabCount: 2, disabled: '0', animate: '0', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(50, 200, ds), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(70, 202, ds), ownerInstance); // lockOriginX = 70
    wxs.onTouchMove(makeTouchEvent(200, 202, ds), ownerInstance); // dragDx = +130
    wxs.onTouchEnd(makeTouchEvent(200, 202, ds), ownerInstance);

    const switchCall = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(switchCall);
    assert.deepEqual(switchCall.payload, { direction: -1, fromIndex: 1, toIndex: 0, animated: false });
    const lastStyle = trackStyles[trackStyles.length - 1];
    assert.equal(lastStyle.transform, 'none');
    assert.equal(lastStyle.transition, 'none');
  }

  // 6. 边界阻尼：最左侧继续右滑不触发切换且位移受限（最大 48px）
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 2, disabled: '0', animate: '1', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(30, 200, ds), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(50, 202, ds), ownerInstance); // lockOriginX = 50
    wxs.onTouchMove(makeTouchEvent(350, 202, ds), ownerInstance); // dragDx = +300 -> clamp 48px
    assert.equal(trackStyles[1].transform, 'translate3d(48px, 0, 0)');
    wxs.onTouchEnd(makeTouchEvent(350, 202, ds), ownerInstance);
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeSwitch').length, 0);
  }

  // 7. disabled='1' 禁用态完全忽略手势
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 2, disabled: '1', animate: '1', threshold: 120 };
    wxs.onTouchStart(makeTouchEvent(200, 200, ds), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(50, 200, ds), ownerInstance);
    wxs.onTouchEnd(makeTouchEvent(50, 200, ds), ownerInstance);
    assert.equal(trackStyles.length, 0);
    assert.equal(calls.length, 0);
  }

  // 8. onSwipeSignalChange 驱动切入与复位（兼容首次 oldVal === undefined 与第 4 参数 instance）
  {
    const { ownerInstance, trackStyles } = createMockOwnerInstance();
    const directTrack = {
      setStyle(style) {
        trackStyles.push(JSON.parse(JSON.stringify(style || {})));
      },
    };
    wxs.onSwipeSignalChange('enter:1:1', undefined, ownerInstance, directTrack);
    assert.equal(trackStyles[0].transform, 'translate3d(36px, 0, 0)');
    assert.equal(trackStyles[0].opacity, '0.78');
    assert.equal(trackStyles[0].transition, 'none');
    ownerInstance.flushRaf();
    assert.equal(trackStyles[1].transform, 'translate3d(0, 0, 0)');
    assert.equal(trackStyles[1].opacity, '1');
    assert.match(trackStyles[1].transition, /180ms/);
    wxs.onSwipeSignalChange('reset:1', 'enter:1:1', ownerInstance, directTrack);
    assert.equal(trackStyles[2].transform, 'none');
    assert.equal(trackStyles[2].transition, 'none');
  }
});

test('4 个目标页面均已正确接入 tab-swipe 公共模块、冲突保护与动效开关', () => {
  // 1. 洞察页
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  assert.match(analyticsWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(analyticsWxml, /id="tabSwipeTrack"/);
  assert.match(analyticsWxml, /data-tab-count="3"/);
  assert.match(analyticsWxml, /data-animate="\{\{appearance\.animationEnabled \? '1' : '0'\}\}"/);
  assert.match(analyticsJs, /computeTabSwipeThreshold/);
  assert.match(analyticsJs, /onTabSwipeThresholdReach/);
  assert.match(analyticsJs, /onTabSwipeSwitch/);
  assert.match(analyticsJs, /this\.onModeChange\(/);
  assert.match(analyticsJs, /refreshTrendCanvasRect/);

  // 2. 预算页
  const budgetWxml = read('miniprogram/pkg-ledger/budget/budget.wxml');
  const budgetJs = read('miniprogram/pkg-ledger/budget/budget.js');
  assert.match(budgetWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(budgetWxml, /id="tabSwipeTrack"/);
  assert.match(budgetWxml, /showEditModal \|\| showCategorySheet \|\| showDeleteConfirm/);
  assert.match(budgetJs, /computeTabSwipeThreshold/);
  assert.match(budgetJs, /onTabSwipeThresholdReach/);
  assert.match(budgetJs, /onTabSwipeSwitch/);
  assert.match(budgetJs, /this\.onSwitchPeriod\(/);

  // 3. 分类管理页 + category-drag.wxs 冲突保护
  const catWxml = read('miniprogram/pkg-settings/category/category.wxml');
  const catJs = read('miniprogram/pkg-settings/category/category.js');
  const catDragWxs = read('miniprogram/pkg-settings/category/category-drag.wxs');
  assert.match(catWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(catWxml, /scroll-y="\{\{!isDragging && !tabSwipeLocked\}\}"/);
  assert.match(catWxml, /refresher-enabled="\{\{!isDragging && !tabSwipeLocked\}\}"/);
  assert.match(catWxml, /isDragging \|\| showModal \|\| showDeleteConfirm/);
  assert.match(catWxml, /data-notify-lock="1"/);
  assert.match(catJs, /computeTabSwipeThreshold/);
  assert.match(catJs, /onTabSwipeThresholdReach/);
  assert.match(catJs, /onTabSwipeLockChange/);
  assert.match(catJs, /onTabSwipeSwitch/);
  assert.match(catJs, /this\.onSwitchTab\(/);
  assert.match(catJs, /if \(!this\.data\.isOwner \|\| this\._isDragging \|\| this\._isSnapping \|\| this\._tabSwipeLocked\) return;/);
  assert.match(catDragWxs, /preDx > MOVE_SLOP && preDx > preDy \* 1\.2/);

  // 4. 分类迁移页
  const migWxml = read('miniprogram/pkg-settings/category-migration/category-migration.wxml');
  const migJs = read('miniprogram/pkg-settings/category-migration/category-migration.js');
  assert.match(migWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(migWxml, /id="tabSwipeTrack"/);
  assert.match(migWxml, /showPicker \|\| confirmVisible \|\| busy/);
  assert.match(migJs, /computeTabSwipeThreshold/);
  assert.match(migJs, /onTabSwipeThresholdReach/);
  assert.match(migJs, /onTabSwipeSwitch/);
  assert.match(migJs, /this\.changeType\(/);

  // 5. 回归守卫：4 个页面均使用单字小写 swipesignal / change:swipesignal 且绑定在 #tabSwipeTrack 上
  for (const wxml of [analyticsWxml, budgetWxml, catWxml, migWxml]) {
    assert.doesNotMatch(wxml, /change:swipe-signal/);
    assert.match(wxml, /id="tabSwipeTrack"[\s\S]*?swipesignal="\{\{tabSwipeSignal\}\}"[\s\S]*?change:swipesignal="\{\{tabSwipe\.onSwipeSignalChange\}\}"/);
  }
});
