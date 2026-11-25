# feat-bill-list-swipe-delete — 账单列表左滑删除跟手交互与退场补位优化

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：原有账单列表（明细首页与账单搜索页）仅在 `touchend` 时根据位移一次性切换 `openedRecordId`，缺少跟手拖动、过半宽度直接触发删除以及删除后的行左滑淡出与高度收缩补位动画。
- **范围定义**：
  - **In-scope**：明细首页（`miniprogram/pages/index/index.{wxml,wxss,js}`）与账单搜索页（`miniprogram/pkg-record/record/search.{wxml,wxss,js}`）的左滑删除手势、物理阈值、二次确认联动与退场补位动画；新增公共辅助模块 `miniprogram/utils/swipe-delete-helper.js` 与 WXS 渲染层模块 `miniprogram/utils/swipe-delete.wxs`。
  - **Out-of-scope**：日历页（`pkg-record/calendar`）与账户明细页（`pkg-record/account/detail`）当前无删除入口，本次不新增；不改动云函数 `record/delete` 契约。

## 2. 方案决策与影响分析（Decisions & Plan）

- **渲染层跟手（WXS）**：通过 `swipe-delete.wxs` 在渲染线程直接处理 `touchstart`/`touchmove`/`touchend`/`touchcancel`，使用 `8px` 方向锁避免与 `<scroll-view>` 纵向滚动冲突，严禁向右越过 `0`。
- **物理阈值（基于 `750rpx` / `375px` 动态换算）**：
  - 删除按钮宽度 `actionWidthPx = Math.round(windowWidth * 160 / 750)`（375px 屏为 `80px`）。
  - 吸附阈值 `A = Math.round(actionWidthPx * 0.5)`（375px 屏为 **`40px`**）：不到 `40px` 弹回原位；`40px` 至半宽之间吸附停在 `-actionWidthPx`；展开态向右拖回 `>= 24px` 平滑收起。
  - 过半宽度阈值 `directDeleteThresholdPx = rowWidthPx * 0.5`（375px 屏首页 `170.5px`、搜索页 `175.5px`）：越过瞬间触发轻震动与按钮加深反馈，松手吸附并立即弹出二次确认弹窗；取消确认则平滑弹回原位。
- **透明皮肤防透底**：右侧 `.swipe-actions-right` 默认 `width: 0; opacity: 0; overflow: hidden;`，由 WXS 随左滑位移同步撑开宽度，避免 `.appearance-skinned .record-row` 透明背景在静止态透出红色。
- **fail-closed 退场补位**：仅在 `record/delete` 云函数调用成功后，先量取行高锁定（`lock`）并在下一帧切入 `collapse`（`300ms ease-out` 左滑淡出 + 高度收缩到 0），随后移除本地项并静默刷新月度汇总；删除失败保持原行与列表不变。

## 3. 改动实施与验证证据（Execution & Verification）

- **改动文件**：
  - 新增：`miniprogram/utils/swipe-delete-helper.js`、`miniprogram/utils/swipe-delete.wxs`、`tests/bill-swipe-delete.test.js`
  - 修改：`miniprogram/pages/index/index.{wxml,wxss,js}`、`miniprogram/pkg-record/record/search.{wxml,wxss,js}`、`tests/search-swipe-delete.test.js`
- **分层验证**：
  - `node --check`（3 个 JS 文件）全部通过。
  - 聚焦测试（`tests/bill-swipe-delete.test.js`、`tests/search-swipe-delete.test.js`、`tests/home-toolbar.test.js`、`tests/component-registration.test.js`）32/32 通过。
  - 全量测试 `npm test` 全部通过（见执行结果）。
  - **未验证边界**：真实手势跟手帧率、`<scroll-view>` 纵横手势竞争、透明皮肤视觉及真机震动需在微信开发者工具或真机上验证。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 新增回归用例：`tests/bill-swipe-delete.test.js` 覆盖阈值换算、整数分小计重算、WXS ES5 语法静态门禁、样式/模板契约及首页删除状态机；`tests/search-swipe-delete.test.js` 同步覆盖搜索页 WXS 回调契约。
