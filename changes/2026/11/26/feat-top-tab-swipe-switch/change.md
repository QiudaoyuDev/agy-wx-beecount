# 顶部 Tab 跟手左右滑动切换交互（洞察 / 预算 / 分类管理 / 分类迁移）

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：
  - 用户在以下 4 个带有顶部 Tab 的核心页面浏览时，希望支持在主体内容区域**跟手左右滑动切换 Tab**，提升单手操作连贯性：
    1. 洞察页（`miniprogram/pages/analytics/analytics`）：「月 / 年 / 全部」
    2. 预算页（`miniprogram/pkg-ledger/budget/budget`）：「月预算 / 年预算」
    3. 分类管理页（`miniprogram/pkg-settings/category/category`）：「支出 / 收入」
    4. 分类迁移页（`miniprogram/pkg-settings/category-migration/category-migration`）：「支出 / 收入」
- **现有能力缺失**：
  - 4 个页面目前仅支持点击顶部 Tab 切换（`onModeChange` / `onSwitchPeriod` / `onSwitchTab` / `changeType`），内容区无横向跟手滑动与阈值切页能力。
- **变更边界**：
  - **In-scope**：
    - 新增公共手势模块 `miniprogram/utils/tab-swipe.wxs` 与 `miniprogram/utils/tab-swipe-helper.js`；
    - 接入上述 4 个页面的 WXML / JS / WXSS（含 `category-drag.wxs` 冲突协调）；
    - 新增单元测试与静态契约守卫 `tests/tab-swipe-switch.test.js`。
  - **Out-of-scope**：
    - 不改动云函数路由、数据库结构或缓存策略；
    - 不修改 4 个页面以外的其他页面（如 `custom-tab-bar` 或首页）；
    - 不改变原有顶部 Tab 视觉样式与点击切换逻辑。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  - **WXS 视图层跟手**：在 `tab-swipe.wxs` 中监听 `touchstart` / `touchmove` / `touchend` / `touchcancel`，直接通过 `ownerInstance.selectComponent('#tabSwipeTrack').setStyle(...)` 更新 `translate3d`，避免拖拽过程中高频 `setData`。
  - **方向锁定**：仅当 `|dx| > 10px` 且 `|dx| > |dy| * 1.2` 时锁定为横向切 Tab 手势；纵向位移优先放行给页面 / `scroll-view` 正常滚动。
  - **阈值与边界阻尼**：
    - 可配置阈值常量 `TAB_SWIPE_THRESHOLD_PX = 72`（通过 `data-threshold` 透传给 WXS）；
    - 松手时未达阈值或手势被取消则回弹归位；达到阈值则执行切出过渡并调用原页面 Tab 切换方法，再由 `runTabSwipeTransition` 驱动 `swipe-signal` 完成切入与 `transform: none` 复位；
    - 最左侧继续右滑或最右侧继续左滑时施加阻尼系数 `0.28`（最大偏移 `56px`），松手回弹不触发切换。
  - **动效开关尊重**：读取 `appearance.animationEnabled`（透传 `data-animate`），关闭动效时取消 CSS 过渡动画直接切换并立即复位样式。
  - **冲突隔离（Fail-Closed）**：
    - **分类管理页**：`isDragging` / 弹窗打开时通过 `data-disabled="1"` 禁用横滑；横滑锁定时在 `category-drag.wxs` 取消长按拖拽待激活状态，同时通过 `onTabSwipeLockChange` 同步关闭 `scroll-view` 的 `scroll-y` 与 `refresher-enabled`，防止触发下拉刷新。
    - **预算页 / 分类迁移页**：弹窗或确认框打开时（`showEditModal`、`showCategorySheet`、`showDeleteConfirm`、`showPicker`、`confirmVisible`、`busy` 等）禁用底层横滑并在 JS 入口二次兜底拦截。
    - **洞察页**：完整保留 `_analysisSequence` 防竞态、缓存策略与 2D Canvas（`trendWaveCanvas`）绘制/点击逻辑；切页过渡复位 `transform: none` 后通过 `refreshTrendCanvasRect()` 刷新 `_trendCanvasLeft` 坐标，保证节点点击命中准确。
- **跨模块影响清单**：
  - 公共模块：`miniprogram/utils/tab-swipe.wxs`、`miniprogram/utils/tab-swipe-helper.js`
  - 页面：`miniprogram/pages/analytics/analytics.*`、`miniprogram/pkg-ledger/budget/budget.*`、`miniprogram/pkg-settings/category/category.*`（含 `category-drag.wxs`）、`miniprogram/pkg-settings/category-migration/category-migration.*`
  - 测试：`tests/tab-swipe-switch.test.js`
- **五维门禁检查**：
  - **Canonical Owner**：手势计算与阈值常量集中于 `tab-swipe.wxs` 与 `tab-swipe-helper.js`，Tab 状态与数据加载仍归属各页面原有切换方法；
  - **Minimum-Sufficient**：仅封装 1 个 WXS + 1 个 JS 辅助模块，不引入额外组件或重型框架；
  - **Same-Class Coverage**：4 个指定页面全部统一接入，弹窗/拖拽/下拉刷新冲突均做显式隔离；
  - **Failure Semantics**：`disabled`、`cancel`、边界滑出、页内快速连滑与页面卸载均安全复位样式与定时器，不误切 Tab；
  - **Clean Retirement**：无废弃文件残留，各页面原有点击切换入口完整保留。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点**：
  - 公共手势模块：
    - `miniprogram/utils/tab-swipe.wxs`：WXS 视图层跟手滑动（`onTouchStart` / `onTouchMove` / `onTouchEnd` / `onTouchCancel` / `onSwipeSignalChange`），实现方向锁定（`|dx| > 10 && |dx| > |dy| * 1.2`）、`72px` 可配置阈值、边界阻尼回弹、`data-animate` 动效开关与 `data-notify-lock` 横滑锁通知；
    - `miniprogram/utils/tab-swipe-helper.js`：导出 `TAB_SWIPE_THRESHOLD_PX = 72` 等常量、`resolveTabSwipeDecision` 纯决策函数、`runTabSwipeTransition` 过渡调度器与 `clearTabSwipeTimers`。
  - 洞察页（`miniprogram/pages/analytics/analytics.{wxml,js,wxss}`）：
    - 在 `<scroll-view class="content-scroll">` 与 `#tabSwipeTrack` 接入 `tabSwipe`，调用 `onModeChange` 切换「月 / 年 / 全部」；
    - 保留 `_analysisSequence` 防竞态与缓存策略，并在过渡复位后通过 `refreshTrendCanvasRect()` 刷新 `trendWaveCanvas` 坐标。
  - 预算页（`miniprogram/pkg-ledger/budget/budget.{wxml,js,wxss}`）：
    - 在 `.tab-swipe-viewport` 与 `#tabSwipeTrack` 接入 `tabSwipe`，调用 `onSwitchPeriod` 切换「月预算 / 年预算」；
    - 当 `loading || showEditModal || showCategorySheet || showDeleteConfirm || (globalLoading && globalLoading.show)` 时禁用横滑。
  - 分类管理页（`miniprogram/pkg-settings/category/category.{wxml,js,wxss}` & `category-drag.wxs`）：
    - 在 `<scroll-view class="category-scroll">` 与 `#tabSwipeTrack` 接入 `tabSwipe`，调用 `onSwitchTab` 切换「支出 / 收入」；
    - `isDragging || showModal || showDeleteConfirm` 时禁用横滑；横滑锁定时通过 `tabSwipeLocked` 关闭 `scroll-y` 与 `refresher-enabled` 并在 `category-drag.wxs` 清除长按待激活态。
  - 分类迁移页（`miniprogram/pkg-settings/category-migration/category-migration.{wxml,js,wxss}`）：
    - 在 `.tab-swipe-viewport` 与 `#tabSwipeTrack` 接入 `tabSwipe`，调用 `changeType` 切换「支出 / 收入」；
    - 当 `showPicker || confirmVisible || busy` 时禁用横滑。
- **分层验证证据**：
  - **单元测试与契约测试**：运行 `npm test`（`node --test tests/*.test.js`），共 27 项测试全部通过（27 pass / 0 fail，耗时 `548.924ms`），其中 `tests/tab-swipe-switch.test.js` 覆盖决策纯函数、动效开关/连滑防重、WXS 沙箱执行与 4 页面接入契约。
  - **热修复（WXS 属性监听）**：真机/模拟器实测发现连字符属性 `swipe-signal` / `change:swipe-signal` 挂在外层 `<scroll-view>` / 视口容器时未触发 `onSwipeSignalChange`，导致切页后 `#tabSwipeTrack` 停留在切出位移与半透明状态。已将监听属性改为单字小写 `swipesignal` / `change:swipesignal` 并直接绑定至 `#tabSwipeTrack`（`onSwipeSignalChange` 优先操作第 4 参数 `instance`，并移除 `oldVal === undefined` 跳过限制，同时将切出/切入透明度调整为 `0.78`）。
  - **阈值与防误触优化**：针对“左右一滑就切”的问题，参考成熟 Tabs/Swiper 交互规范升级：
    1. 方向锁定收紧为 `|dx| > 16px` 且 `|dx| > |dy| * 1.5`；
    2. 采用锁原点（`lockOriginX`）零跳变起算有效拖动距离 `dragDx`，避免死区位移吞噬提交距离；
    3. 阈值按视口宽度 30% 动态计算并钳位在 `110px ~ 150px`（默认 `120px`，`computeTabSwipeThreshold()`）；
    4. 越过阈值时触发一次 `wx.vibrateShort({ type: 'light' })` 触感反馈，拖回阈值内再松手则平滑回弹取消切换。
  - **双触发机制与友好动效升级**：结合“轻扫即切”与“按住跟手拖动”需求，采用成熟移动端的距离阈值 + 速度轻扫（flick）双触发设计：
    1. **轻扫即切**：锁定横向后在 `320ms` 内滑过 `>= 32px` 且速度 `>= 0.28 px/ms`，松手即触发切换；
    2. **按住跟手拖动**：缓慢按住拖动时轨道 1:1 跟随手指移动（带轻微透明度呼吸 `1 -> 0.92` 与边缘阻尼 `0.25`），距离阈值调整为屏宽 24%（`84px ~ 112px`，默认 `96px`），未达阈值平滑回弹；
    3. **友好切换动效**：切出基于当前 `offsetX` 继续向前滑出（避免深拖后倒退回弹），切入使用双 `requestAnimationFrame` 确保初始偏移帧先绘制再平滑滑入（`240ms cubic-bezier(0.22, 1, 0.36, 1)`）。
  - **语法与静态检查**：对所有新增/修改 `.js` 文件执行 `node --check` 全部通过；使用 `vm.Script` 校验 `tab-swipe.wxs` 与 `category-drag.wxs` 语法通过（`WXS syntax OK`）。
  - **未验证边界**：微信开发者工具真机/模拟器上的实际触摸跟手体感、下拉刷新与 `scroll-view` 原生手势抢占需在开发者工具及真机进一步验收。
- **回滚与兼容方案**：
  - 每个页面仅通过外层容器绑定 `tabSwipe` WXS 与 `onTabSwipeSwitch` 回调接入，若需回滚只需移除 WXML 绑定与对应回调即可无损恢复纯点击切换。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：
  - 本次仅新增页面内交互增强与公共工具，未改变路由、分包或云端契约，`AGENTS.md` 无需结构性修改。
- **Harness 评测与测试沉淀**：
  - 新增 `tests/tab-swipe-switch.test.js`，沉淀 4 个独立测试套件（`tab-swipe-helper` 决策与过渡、`tab-swipe.wxs` VM 沙箱手势状态机、4 页面接入与冲突保护契约）。
