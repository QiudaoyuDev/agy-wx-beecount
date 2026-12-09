# UI 与交互布局全面升级（P0 → P1 → P2）

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景与审查发现**：
  - 对蜜记账本（BeeCount）`miniprogram/` 全量 28 个页面、12 个自定义组件、`custom-tab-bar` 及样式/主题/外观/海报/格式工具进行了只读深浅色与交互布局审查。
  - 发现 5 类系统性短板：深色模式与自定义主色下图标反色/语义色失灵（含 `analytics.js` 暗色切换调用不存在方法导致的运行时崩溃、`bee-action-sheet` 浅色图标隐身、`about` 顶弧选择器写错等）、换肤模式下 `--bee-surface` 半透明穿透到无模糊弹窗/浮层、全局金额隐私 `hideAmounts` 缺乏唯一事实源且存在多处漏掩码、`custom-tab-bar` (`z-index: 9999`) 与 L0–L3/安全区/键盘/触控热区不一致、以及三套 Canvas 海报与历史旧别名/死 CSS 债务。
- **变更边界**：
  - **In-scope**：`miniprogram/` 下原生 WXML/WXSS/JS/JSON、`tests/` 回归与新增阶段守卫测试、`spec/ui-design-spec.md`、`AGENTS.md`、`changes/` 归档。
  - **Out-of-scope**：不修改 `cloudfunctions/yueji/`，不引入 Web 框架或构建链，不动 `demopic/`，不执行 `git commit` / `git push`。

## 2. 方案决策与影响分析（Decisions & Plan）

- **P0（体验阻断、隐私漏洞与深浅色硬伤修复）**：
  - [x] **P0-1**：`app.wxss`、`utils/appearance.js`、`app.js` 新增不透明表面令牌 `--bee-surface-solid` / `--bee-canvas-solid`、`--bee-z-tabbar`、`onPrimaryLight`、`primaryInkLight` 与 `.bee-icon-on-danger` / `.bee-icon-on-primary`；全站无模糊浮层/弹窗/引导页改用不透明表面令牌根治换肤透底。
  - [x] **P0-2**：修复 `pages/analytics/analytics.js` 暗色切换崩溃（`applyAnalysisData` → `renderAnalysisData`），修正负结余 `-¥` 符号顺序与 `--bee-danger` 语义色；修复 `pages/index/index.wxss` 预算超支/赤字误用 `--bee-expense`（绿色）问题；修正 `search` / `editor` / `calendar` / `account/detail` 转账与负债语义色。
  - [x] **P0-3**：修复 `bee-action-sheet`、`bee-error`、`bee-confirm`、`bee-toast`、`first-ledger` 深浅色缺陷，并补齐漏传的 `appearanceStyle` / `dark` 属性。
  - [x] **P0-4**：修复 `annual_report`、`share_card`、`record/detail`、`editor`、`about`、`help_center`、`export`、`calendar`、`mine`、`members`、`tag-management`、`category`、`category-migration`、`budget`、`ledgers`、`account`、`account/detail`、`invite`、`personalize` 等页面深色图标/对比度缺陷，并为 `data-management`、`profile-edit` 挂载 `<appearance>`。
  - [x] **P0-5**：在 `storage-migration.js` + `app.js` + `format.js` 建立账号隔离的 `hideAmounts` 唯一事实源，封堵 `search`、`calendar`、`export`、`index` 转账日、月/年报海报开关与成就进度条、账户编辑显隐与预算快捷芯片的隐私漏洞；同步修复 `search` 重置按钮 `&&` 逻辑与 `export` 自定义日期不切 `rangeOption` 的 Bug。
- **P1（层级、L0–L3 状态、权限、安全区、键盘与触控热区一致性）**：
  - [x] **P1-1**：`custom-tab-bar` 降至 `--bee-z-tabbar (500)`，补齐 `index` 删除弹窗/`account` `modalHidden` 防御，收口全站裸 `z-index` 并对齐 `spec/ui-design-spec.md`。
  - [x] **P1-2**：`bee-loading[variant="inline"]` 支持可选 `text`；`analytics` / `budget` 切周期与 `search` 静默刷新改用 L1 局部过渡；`mine` 去假数据闪屏；补齐 6 页 `<bee-error>` 与 `members` L3 Overlay；消除双 Toast、清理 `whenLoginReady`、移除 `dashboard-skeleton` 死组件。
  - [x] **P1-3**：`app.js` `initSystemInfo` 兜底胶囊异常与负安全区；清理多页重复安全区叠加并补齐缺失页；清理 `editor.wxss` 冲突样式与让账户选择器可滚动；复刻 `budget` 键盘抬升到 `ledgers`/`category`/`tag-management`/`personalize` 弹窗；补齐 `< 88rpx` 高频触控热区（含资产趋势柱绑定到 `.trend-col-mini`）。
  - [x] **P1-4**：`app.js` `wx.onThemeChange` 透传 `theme` 且不发无谓云请求；对齐 `members`/`category`/`category-migration`/`tag-management` 只读权限门禁与文案；修复 `invite` 格子焦点框常亮与重复入口。
- **P2（视觉质感升级、海报精修与工程提纯）**：
  - [x] **P2-1**：修复三套 Canvas 海报右下角 Logo 右溢出 `28px`、年报峰值月黄字低对比度、无瞬间孤儿标题与长备注换行；为 `share_card` / `annual_report` 失败重试按钮补齐深浅色 `.poster-retry-btn` 样式。
  - [x] **P2-2**：提升 `mine` 8 个彩色菜单图标与 `search-empty` 深色对比度；修正 `personalize` “无”皮肤底色与 `openColor` 默认值；补齐 `appearance` 皮肤渐变终点与 `mountains` 深色主色可见度，统一 `theme.json` `#F8C91C`；补齐全站 `tabular-nums`；更新 `help_center.js` 过时文案。
  - [x] **P2-3**：清理全仓历史旧别名（`--surface`、`--honey-gold`、`--transfer-light`、`--bee-radius-pill` 等）；优化 `bee-category-icon` 仅在 `darkMode` 实际变更时重绘。

## 3. 改动实施与验证证据（Execution & Verification）

- **本地单元测试（`npm test`）**：
  - 全量执行 `npm test`（含原有 51 个用例 + 新增 `tests/ui-ux-upgrade-p0.test.js`、`tests/ui-ux-upgrade-p1.test.js`、`tests/ui-ux-upgrade-p2.test.js`），全部用例 100% 通过。
- **语法与静态守卫**：
  - 对所有修改的 `.js` 文件执行 `node --check`，0 语法错误；
  - 静态扫描确认 0 个未定义 `--bee-*` 引用、0 个 `wx.showModal(`、0 个 WXML `{{...}}` 反斜杠、`cloudfunctions/` 与 `demopic/` 零改动。
- **环境与边界说明**：
  - 本报告全部验证结论基于本地 Node 单元测试、Mock 逻辑单测及静态代码契约守卫，**尚未**在微信开发者工具中执行编译预览与真机浅/深色 + 换肤目视验收。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：
  - 已更新 [spec/ui-design-spec.md](file:///d:/CRRC/agy-wx-beecount/spec/ui-design-spec.md)（新增 `--bee-surface-solid` / `--bee-canvas-solid` / `--bee-z-tabbar` / `.bee-icon-on-primary` 与真实 z-index 阶梯、修正 `--bee-text-muted` 笔误、移除已清理的 `dashboard-skeleton`）。
  - 已更新 [AGENTS.md](file:///d:/CRRC/agy-wx-beecount/AGENTS.md) 第 8 节（明确 `app.js` + `storage-migration.js` 全局 `hideAmounts` 事实源与 `--bee-surface-solid` 不透明浮层边界）。
- **Harness 评测与测试沉淀**：
  - 新增 `tests/ui-ux-upgrade-p0.test.js`、`tests/ui-ux-upgrade-p1.test.js`、`tests/ui-ux-upgrade-p2.test.js`，固化 P0/P1/P2 全部关键回归契约。
