# 日历页左右滑动切换月份与相邻月双向静默预取

## 1. 目标与问题边界（Problem & Boundaries）

为日历页（`miniprogram/pkg-record/calendar/`）新增跟手左右滑动切换月份能力与流畅过渡动效，并升级相邻月静默预取为双向（上月 + 非未来下月）。边界仅限日历页前端交互与缓存预取，不改动后端接口及公共 `tab-swipe.wxs` / `tab-swipe-helper.js`。

## 2. 方案决策与影响分析（Decisions & Plan）

复用现有 `tab-swipe.wxs` 渲染层手势内核与 `tab-swipe-helper.js` 过渡调度器：
- 手势监听绑定在 `.calendar-card` 上，过渡轨道 `#tabSwipeTrack` 仅包裹 `.calendar-grid` 并由 `.calendar-grid-viewport`（`overflow: hidden`）裁切，顶部年月步进栏与星期表头保持锚定。
- 固定透传 `data-tab-index="1"` 与 `data-tab-count="3"` 作为虚拟三槽位，实现左滑下一月（`direction = 1`）、右滑上一月（`direction = -1`）无边界阻尼双向切换，并支持 `showMonthPicker` 打开时禁用、`appearance.animationEnabled` 动效开关联动。
- 新增 `cancelMonthSwipeTransition()` 在手动切月、点击跨月灰格、打开年月选择器及页面隐藏时清理在途过渡定时器；升级 `scheduleAdjacentMonthPrefetch()` 在 400ms 停留后静默预取上月及不超过自然当月的下月。

## 3. 改动实施与验证证据（Execution & Verification）

- [calendar.wxml](file:///mnt/d/crrc/agy-wx-beecount/miniprogram/pkg-record/calendar/calendar.wxml)：引入 `tab-swipe.wxs`，`.calendar-card` 绑定手势与数据集，`.calendar-grid-viewport` + `#tabSwipeTrack` 包裹日历网格。
- [calendar.wxss](file:///mnt/d/crrc/agy-wx-beecount/miniprogram/pkg-record/calendar/calendar.wxss)：`.calendar-page` 增加 `overflow-x: hidden`，新增 `.calendar-grid-viewport` 与 `.calendar-swipe-track`。
- [calendar.js](file:///mnt/d/crrc/agy-wx-beecount/miniprogram/pkg-record/calendar/calendar.js)：接入 `tab-swipe-helper`，实现 `onTabSwipeThresholdReach`、`onTabSwipeSwitch`、`cancelMonthSwipeTransition`、`onHide` 清理及 `scheduleAdjacentMonthPrefetch` 双向静默预取。
- [tab-swipe-switch.test.js](file:///mnt/d/crrc/agy-wx-beecount/tests/tab-swipe-switch.test.js)：新增日历页滑动切月、WXS 虚拟三槽位双向滑动与双向静默预取断言。
- 验证：`node --check miniprogram/pkg-record/calendar/calendar.js` 通过；`npm test` 全部通过（待真实设备与微信开发者工具手势跟手、下拉刷新与深浅/皮肤模式实测）。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

聚焦测试 `tests/tab-swipe-switch.test.js` 已覆盖日历页手势接入、虚拟三槽位方向映射、竞态清理与双向预取。`AGENTS.md` 第 4 节已记录日历页 400ms 静默预取约定，本次扩展为相邻月双向（不预取未来月份）并在归档留存。
