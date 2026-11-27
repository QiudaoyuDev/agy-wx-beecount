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
    getDate: () => new Date(),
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
      const current = rafQueue.splice(0, rafQueue.length);
      for (const fn of current) {
        fn();
      }
    },
  };

  return { ownerInstance, state, trackStyles, calls };
}

function makeTouchEvent(x, y, dataset = {}, timeStamp = 0, touchesCount = 1) {
  const touches = Array.from({ length: touchesCount }, () => ({ clientX: x, clientY: y }));
  return {
    touches,
    timeStamp,
    currentTarget: { dataset },
  };
}

test('tab-swipe-helper: computeTabSwipeThreshold 按屏宽 24% 计算并钳位 84~112px', () => {
  assert.equal(helper.computeTabSwipeThreshold(375), 90);
  assert.equal(helper.computeTabSwipeThreshold(390), 94);
  assert.equal(helper.computeTabSwipeThreshold(430), 103);
  assert.equal(helper.computeTabSwipeThreshold(320), 84);
  assert.equal(helper.computeTabSwipeThreshold(600), 112);
  assert.equal(helper.computeTabSwipeThreshold(), helper.TAB_SWIPE_THRESHOLD_PX);
});

test('tab-swipe-helper: 双触发机制（距离阈值 + 快速轻扫）、方向锁定与边界阻尼', () => {
  // 纵向滑动优先放行，不锁定横向
  const vertical = helper.resolveTabSwipeDecision({ dx: 8, dy: 40, currentIndex: 0, tabCount: 3 });
  assert.equal(vertical.lockedAxis, 'vertical');
  assert.equal(vertical.shouldSwitch, false);

  // 未达到最小横向锁定距离（10px）或斜向比不足（1.25x）不锁定
  const tiny = helper.resolveTabSwipeDecision({ dx: 10, dy: 1, currentIndex: 0, tabCount: 3 });
  assert.equal(tiny.lockedAxis, '');
  assert.equal(tiny.shouldSwitch, false);

  const diagonal = helper.resolveTabSwipeDecision({ dx: 15, dy: 14, currentIndex: 0, tabCount: 3 });
  assert.equal(diagonal.lockedAxis, '');
  assert.equal(diagonal.shouldSwitch, false);

  // 慢速短距离拖拽（有效位移 -50px，耗时 500ms）不触发切换
  const slowShort = helper.resolveTabSwipeDecision({
    dx: -60,
    dy: 4,
    durationMs: 500,
    currentIndex: 0,
    tabCount: 3,
  });
  assert.equal(slowShort.lockedAxis, 'horizontal');
  assert.equal(slowShort.effectiveDx, -50);
  assert.equal(slowShort.isFlick, false);
  assert.equal(slowShort.shouldSwitch, false);

  // 快速轻扫（有效位移 -50px >= 32px，耗时 100ms <= 320ms，速度 0.50 >= 0.28）直接触发切换
  const quickFlick = helper.resolveTabSwipeDecision({
    dx: -60,
    dy: 4,
    durationMs: 100,
    currentIndex: 0,
    tabCount: 3,
  });
  assert.equal(quickFlick.lockedAxis, 'horizontal');
  assert.equal(quickFlick.isFlick, true);
  assert.equal(quickFlick.shouldSwitch, true);
  assert.equal(quickFlick.direction, 1);
  assert.equal(quickFlick.targetIndex, 1);

  // 慢速长距离拖拽（有效位移 -96px >= 96px，耗时 600ms）通过距离阈值触发切换
  const slowLong = helper.resolveTabSwipeDecision({
    dx: -106,
    dy: 6,
    durationMs: 600,
    currentIndex: 0,
    tabCount: 3,
  });
  assert.equal(slowLong.isFlick, false);
  assert.equal(slowLong.shouldSwitch, true);
  assert.equal(slowLong.targetIndex, 1);

  // 最左侧继续右滑：即使快速轻扫也施加阻尼且不切换
  const leftEdge = helper.resolveTabSwipeDecision({
    dx: 140,
    dy: 0,
    durationMs: 80,
    currentIndex: 0,
    tabCount: 3,
  });
  assert.equal(leftEdge.isBoundary, true);
  assert.equal(leftEdge.shouldSwitch, false);
  assert.ok(leftEdge.visualOffsetX > 0 && leftEdge.visualOffsetX <= helper.TAB_SWIPE_MAX_EDGE_OFFSET_PX);

  // 最右侧继续左滑：施加阻尼且不切换
  const rightEdge = helper.resolveTabSwipeDecision({
    dx: -300,
    dy: 0,
    durationMs: 80,
    currentIndex: 2,
    tabCount: 3,
  });
  assert.equal(rightEdge.isBoundary, true);
  assert.equal(rightEdge.shouldSwitch, false);
  assert.equal(rightEdge.visualOffsetX, -helper.TAB_SWIPE_MAX_EDGE_OFFSET_PX);

  // disabled 或 cancelled 均不切换
  assert.equal(
    helper.resolveTabSwipeDecision({ dx: -180, dy: 0, durationMs: 100, currentIndex: 0, tabCount: 2, disabled: true }).shouldSwitch,
    false
  );
  assert.equal(
    helper.resolveTabSwipeDecision({ dx: -180, dy: 0, durationMs: 100, currentIndex: 0, tabCount: 2, cancelled: true }).shouldSwitch,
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

  await new Promise((r) => setTimeout(r, helper.TAB_SWIPE_EXIT_MS + helper.TAB_SWIPE_ENTER_MS + 80));
  assert.equal(switched, 1);
  assert.equal(settled, 1);
  assert.ok(signals.some((s) => /^enter:\d+:-1$/.test(s)));
  assert.ok(signals.some((s) => /^reset:\d+$/.test(s)));

  helper.clearTabSwipeTimers(page);
});

test('tab-swipe.wxs: 左滑右滑轻扫即切 + 按住跟手拖动 + 友好切入切出动效', () => {
  const wxs = loadWxs('miniprogram/utils/tab-swipe.wxs');

  // 1. 纵向滚动不拦截、不移动轨道
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(100, 100, ds, 1000), ownerInstance);
    const res = wxs.onTouchMove(makeTouchEvent(106, 150, ds, 1050), ownerInstance);
    assert.equal(res, undefined);
    assert.equal(trackStyles.length, 0);
    wxs.onTouchEnd(makeTouchEvent(106, 150, ds, 1100), ownerInstance);
    assert.equal(calls.length, 0);
  }

  // 2. 快速左滑（flick：dragDx = -48px, duration = 100ms）触发切换
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(250, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(235, 202, ds, 1020), ownerInstance); // lockOriginX = 235, lockTime = 1020
    wxs.onTouchMove(makeTouchEvent(187, 203, ds, 1100), ownerInstance); // dragDx = -48
    wxs.onTouchEnd(makeTouchEvent(187, 203, ds, 1120), ownerInstance); // duration = 100ms -> velocity = 0.48

    const switchCall = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(switchCall);
    assert.deepEqual(switchCall.payload, { direction: 1, fromIndex: 0, toIndex: 1, animated: true });
    const exitStyle = trackStyles[trackStyles.length - 1];
    assert.equal(exitStyle.transform, 'translate3d(-132px, 0, 0)');
    assert.equal(exitStyle.opacity, '0.28');
  }

  // 3. 慢速按住拖动（dragDx = -60px < 96px, duration = 450ms）松手平滑回弹，不切换
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 96, notifyLock: '1' };
    wxs.onTouchStart(makeTouchEvent(250, 200, ds, 1000), ownerInstance);
    const lockRes = wxs.onTouchMove(makeTouchEvent(235, 202, ds, 1020), ownerInstance);
    assert.equal(lockRes, false);
    assert.equal(trackStyles[0].transform, 'translate3d(0px, 0, 0)');
    assert.deepEqual(calls[0], { name: 'onTabSwipeLockChange', payload: { locked: true } });

    wxs.onTouchMove(makeTouchEvent(175, 204, ds, 1450), ownerInstance); // dragDx = -60
    assert.equal(trackStyles[1].transform, 'translate3d(-60px, 0, 0)');
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeThresholdReach').length, 0);

    wxs.onTouchEnd(makeTouchEvent(175, 204, ds, 1470), ownerInstance);
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeSwitch').length, 0);
    const lastStyle = trackStyles[trackStyles.length - 1];
    assert.equal(lastStyle.transform, 'translate3d(0, 0, 0)');
    assert.match(lastStyle.transition, /transform 260ms/);
  }

  // 4. 慢速深度拖动（dragDx = -150px >= 96px）：触发触感提示，松手后继续向前滑出（不倒退）
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 0, tabCount: 3, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(300, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(280, 202, ds, 1050), ownerInstance); // lockOriginX = 280
    wxs.onTouchMove(makeTouchEvent(130, 202, ds, 1650), ownerInstance); // dragDx = -150
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeThresholdReach').length, 1);

    wxs.onTouchEnd(makeTouchEvent(130, 202, ds, 1700), ownerInstance);
    const switchCall = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(switchCall);
    const exitStyle = trackStyles[trackStyles.length - 1];
    assert.equal(exitStyle.transform, 'translate3d(-234px, 0, 0)');
    assert.equal(exitStyle.opacity, '0.28');
  }

  // 5. 关闭动效（animate='0'）：不应用过渡动画并传递 animated: false
  {
    const { ownerInstance, trackStyles, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 1, tabCount: 2, disabled: '0', animate: '0', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(50, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(70, 202, ds, 1020), ownerInstance); // lockOriginX = 70
    wxs.onTouchMove(makeTouchEvent(200, 202, ds, 1120), ownerInstance); // dragDx = +130
    wxs.onTouchEnd(makeTouchEvent(200, 202, ds, 1140), ownerInstance);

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
    const ds = { tabIndex: 0, tabCount: 2, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(30, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(50, 202, ds, 1020), ownerInstance); // lockOriginX = 50
    wxs.onTouchMove(makeTouchEvent(350, 202, ds, 1100), ownerInstance); // dragDx = +300 -> clamp 48px
    assert.equal(trackStyles[1].transform, 'translate3d(48px, 0, 0)');
    wxs.onTouchEnd(makeTouchEvent(350, 202, ds, 1120), ownerInstance);
    assert.equal(calls.filter((c) => c.name === 'onTabSwipeSwitch').length, 0);
  }

  // 7. onSwipeSignalChange 双 rAF 驱动友好切入与复位
  {
    const { ownerInstance, trackStyles } = createMockOwnerInstance();
    const directTrack = {
      setStyle(style) {
        trackStyles.push(JSON.parse(JSON.stringify(style || {})));
      },
    };
    wxs.onSwipeSignalChange('enter:1:1', undefined, ownerInstance, directTrack);
    assert.equal(trackStyles[0].transform, 'translate3d(56px, 0, 0)');
    assert.equal(trackStyles[0].opacity, '0.45');
    assert.equal(trackStyles[0].transition, 'none');
    ownerInstance.flushRaf();
    assert.equal(trackStyles.length, 1); // 第一帧仅注册第二帧
    ownerInstance.flushRaf();
    assert.equal(trackStyles[1].transform, 'translate3d(0, 0, 0)');
    assert.equal(trackStyles[1].opacity, '1');
    assert.match(trackStyles[1].transition, /240ms/);
    wxs.onSwipeSignalChange('reset:1', 'enter:1:1', ownerInstance, directTrack);
    assert.equal(trackStyles[2].transform, 'none');
    assert.equal(trackStyles[2].transition, 'none');
  }
});

test('4 个目标页面均已正确接入 tab-swipe 公共模块、冲突保护与动效开关', () => {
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

  const budgetWxml = read('miniprogram/pkg-ledger/budget/budget.wxml');
  const budgetJs = read('miniprogram/pkg-ledger/budget/budget.js');
  assert.match(budgetWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(budgetWxml, /id="tabSwipeTrack"/);
  assert.match(budgetWxml, /showEditModal \|\| showCategorySheet \|\| showDeleteConfirm/);
  assert.match(budgetJs, /computeTabSwipeThreshold/);
  assert.match(budgetJs, /onTabSwipeThresholdReach/);
  assert.match(budgetJs, /onTabSwipeSwitch/);
  assert.match(budgetJs, /this\.onSwitchPeriod\(/);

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

  const migWxml = read('miniprogram/pkg-settings/category-migration/category-migration.wxml');
  const migJs = read('miniprogram/pkg-settings/category-migration/category-migration.js');
  assert.match(migWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(migWxml, /id="tabSwipeTrack"/);
  assert.match(migWxml, /showPicker \|\| confirmVisible \|\| busy/);
  assert.match(migJs, /computeTabSwipeThreshold/);
  assert.match(migJs, /onTabSwipeThresholdReach/);
  assert.match(migJs, /onTabSwipeSwitch/);
  assert.match(migJs, /this\.changeType\(/);

  for (const wxml of [analyticsWxml, budgetWxml, catWxml, migWxml]) {
    assert.doesNotMatch(wxml, /change:swipe-signal/);
    assert.match(wxml, /id="tabSwipeTrack"[\s\S]*?swipesignal="\{\{tabSwipeSignal\}\}"[\s\S]*?change:swipesignal="\{\{tabSwipe\.onSwipeSignalChange\}\}"/);
  }
});

test('日历页接入 tab-swipe 月份左右滑动切换与相邻月双向静默预取', () => {
  const wxs = loadWxs('miniprogram/utils/tab-swipe.wxs');
  const calendarWxml = read('miniprogram/pkg-record/calendar/calendar.wxml');
  const calendarWxss = read('miniprogram/pkg-record/calendar/calendar.wxss');
  const calendarJs = read('miniprogram/pkg-record/calendar/calendar.js');

  // 1. WXML / WXSS 接入与防裁切、全小写 swipesignal 校验
  assert.match(calendarWxml, /<wxs src="\.\.\/\.\.\/utils\/tab-swipe\.wxs" module="tabSwipe" \/>/);
  assert.match(calendarWxml, /class="calendar-card bee-card"[\s\S]*?data-tab-index="1"[\s\S]*?data-tab-count="3"/);
  assert.match(calendarWxml, /data-disabled="0"/);
  assert.match(calendarWxml, /<picker mode="date" fields="month" value="\{\{selectedMonth\}\}" bindchange="onMonthChange">/);
  assert.match(calendarWxml, /data-animate="\{\{appearance\.animationEnabled \? '1' : '0'\}\}"/);
  assert.doesNotMatch(calendarWxml, /change:swipe-signal/);
  assert.match(calendarWxml, /class="calendar-grid-viewport"[\s\S]*?id="tabSwipeTrack"[\s\S]*?swipesignal="\{\{tabSwipeSignal\}\}"[\s\S]*?change:swipesignal="\{\{tabSwipe\.onSwipeSignalChange\}\}"/);
  assert.match(calendarWxss, /\.calendar-grid-viewport\s*\{[\s\S]*?overflow:\s*hidden;/);

  // 2. 虚拟三槽位（tabIndex=1, tabCount=3）下左滑下一月、右滑上一月均无边界阻尼且正常切换
  {
    const { ownerInstance, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 1, tabCount: 3, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(260, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(244, 201, ds, 1020), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(180, 202, ds, 1100), ownerInstance);
    wxs.onTouchEnd(makeTouchEvent(180, 202, ds, 1120), ownerInstance);
    const call = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(call);
    assert.equal(call.payload.direction, 1);
  }
  {
    const { ownerInstance, calls } = createMockOwnerInstance();
    const ds = { tabIndex: 1, tabCount: 3, disabled: '0', animate: '1', threshold: 96 };
    wxs.onTouchStart(makeTouchEvent(80, 200, ds, 1000), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(96, 201, ds, 1020), ownerInstance);
    wxs.onTouchMove(makeTouchEvent(160, 202, ds, 1100), ownerInstance);
    wxs.onTouchEnd(makeTouchEvent(160, 202, ds, 1120), ownerInstance);
    const call = calls.find((c) => c.name === 'onTabSwipeSwitch');
    assert.ok(call);
    assert.equal(call.payload.direction, -1);
  }

  // 3. JS 接入：手势切换、手动切月取消在途过渡、生命周期清理、双向静默预取
  assert.match(calendarJs, /computeTabSwipeThreshold/);
  assert.match(calendarJs, /onTabSwipeThresholdReach/);
  assert.match(calendarJs, /onTabSwipeSwitch/);
  assert.match(calendarJs, /this\.nextMonth\(\{\s*fromSwipe:\s*true\s*\}\)/);
  assert.match(calendarJs, /this\.prevMonth\(\{\s*fromSwipe:\s*true\s*\}\)/);
  assert.match(calendarJs, /cancelMonthSwipeTransition/);
  assert.match(calendarJs, /onHide\(\)/);
  assert.match(calendarJs, /clearTabSwipeTimers\(this\)/);
  assert.match(calendarJs, /getNextMonthStr/);
  assert.match(calendarJs, /scheduleAdjacentMonthPrefetch/);
  assert.match(calendarJs, /nextMonth && nextMonth <= curMonthStr/);
});
