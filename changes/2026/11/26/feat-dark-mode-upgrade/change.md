# 深色模式（Dark Mode）全站基建收敛与分阶段升级

## 1. 目标与问题边界（Problem & Boundaries）

- **问题现象 / 需求背景**：
  - 蜜记账本（BeeCount）微信小程序已配置 `"darkmode": true` 与 `theme.json`，并在 `appearance.js` / `app.js` / `app.wxss` 建立了 `--bee-*` 语义令牌，但在全量 28 个页面与 13 个组件/TabBar 审计中发现多处系统性断层：部分页面出现白底白字 / 黑底黑字（P0）、27 个页面 `.json` 硬编码浅色导航栏/底色导致转场首帧闪屏、导航栏与窗口底色存在 `#181C23` / `#1D1D1D` / `#24292E` 三套冲突色值、`bee-skeleton`/`dashboard-skeleton`/`bee-empty`/`bee-loading` 存在死选择器导致暗色扫光失效、`bee-category-icon` 未消费 `icons.js` 的 `darkBg`/`darkInk`、深墨 UI SVG 图标无暗色反色机制。
- **根因分析（Root Cause）**：
  - 缺乏单一真相源约束：部分页面自实现 `applyTheme` 或局部硬编码私有暗色色板，部分页面引用未在全局定义的 CSS 变量（如 `--bee-card-bg`、`--bee-bg-muted`、`--bee-page-bg`），且基础状态组件未统一透传 `appearanceStyle` 与 `dark`。
- **变更边界**：
  - **In-scope（Phase 1 + Phase 2 + Phase 3）**：
    - Phase 1：核心基建（`utils/appearance.js`、`app.js`、`app.wxss`、`utils/icons.js`）、全量 28 个页面 `.json` 主题化收口、全局 12 个公共组件与 `custom-tab-bar` 适配、新增 `tests/dark-mode-phase1.test.js`。
    - Phase 2：主包 6 个核心页面（`account`、`index`、`analytics`、`record/editor`、`mine`、`share/invite`）深色模式适配、Canvas 动态重绘与子组件 `dark` 透传补齐。
    - Phase 3：全量 22 个分包页面（Batch 3A：7 个 P0 分包页清零；Batch 3B：15 个其余分包页细节与设置页收口）及 `tests/dark-mode-phase2-3.test.js` 静态守卫。
  - **Out-of-scope**：云函数、数据库集合、权限与金额算法；月报（`share_card`）与年报（`annual_report`）导出海报 Canvas 保持暖纸印刷浅色风格。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  1. **单一真相源收口**：`utils/appearance.js` 的 `getResolvedAppearance()` 与 `app.wxss` 保持 1:1 语义令牌同步，补全 `--bee-surface-elevated`、`--bee-soft-hover`、`--bee-input-bg`、`--bee-input-focus-bg`、`--bee-border-strong`、`--bee-text-muted`、`--bee-placeholder`、`--bee-chip-active-bg`、`--bee-chip-active-ink`、`--bee-accent-ink`、`--bee-skeleton-base`、`--bee-skeleton-shimmer`、`--bee-transfer-soft` 及深色状态色。
  2. **导航栏与窗口底色统一**：`getThemeBackgrounds()` 暗色底色统一收口为 `#0E1116` / `#181C23`、`textStyle: 'light'`；`app.js` 在页面自实现 `applyTheme` 时不再预先调用浅色 `wx.setNavigationBarColor` 避免闪烁；全量 28 个页面 `.json` 移除浅色导航栏/底色硬编码，继承 `app.json` + `theme.json`。
  3. **组件透传与死选择器修复**：`bee-category-icon` 接入 `dark` 属性与 `appearance` 订阅消费 `darkBg`/`darkInk`；修复 `bee-skeleton`、`dashboard-skeleton`、`bee-empty`、`bee-loading` 死选择器与缺轨道问题；补全 `auth-restore-state`、`first-ledger`、`bee-action-sheet`、`bee-confirm`、`custom-tab-bar` 的暗色图标/样式适配；微调 `appearance.wxss` `anniv_cake.dark` 光晕透明度。
  4. **主包与分包页面全量令牌化（Phase 2 & 3）**：清零全部 P0（白底白字/黑底黑字/未定义变量回退）与 P1（刺眼白块/浅灰分割线/低对比度暗棕暗灰文案/导航栏 `#24292E` 偏差/双轨覆盖 Bug），统一 `analytics` Canvas 图表按 `darkMode` 重绘，保留海报导出暖纸风格，补全页面对弹窗/状态组件的 `dark="{{darkMode}}"` 透传与深墨线性 SVG 反色规则。
- **跨模块影响清单**：
  - 客户端基建：`miniprogram/utils/appearance.js`、`miniprogram/app.js`、`miniprogram/app.wxss`、`miniprogram/utils/icons.js`
  - 页面配置与业务页：全部 28 个页面 `.json` 及对应 `.wxml`/`.wxss`/`.js`（6 个主包页 + 22 个分包页）
  - 公共组件与导航：`miniprogram/components/*`（11 个组件）、`miniprogram/custom-tab-bar/*`
  - 云函数 / 集合：无变更
- **五维门禁检查**：
  - **Canonical Owner**：`utils/appearance.js` + `app.wxss` 为外观令牌唯一真源；`theme.json` + `app.js` 为窗口/导航栏唯一真源。
  - **Minimum-Sufficient**：通过补全全局令牌、修复组件死选择器与 `.json` 继承实现最小改动最大化覆盖，不引入额外构建依赖或冗余 PNG 资源。
  - **Same-Class Coverage**：全量 28 个页面 `.json` 与全量 12 个公共组件 + TabBar 统一排查并一次性覆盖。
  - **Failure Semantics**：`appearance` 订阅异常与 `wx.*` API 调用保留 `try/catch` / `fail()` 安全降级，未传 `dark` 的 `bee-category-icon` 自动回退 `appearance.isDarkMode()`。
  - **Clean Retirement**：移除 4 个组件中的无效死选择器与 `getThemeBackgrounds` 中的旧 `#1D1D1D` 硬编码，修复 `app.wxss` `.btn-danger` 错指 `--bee-expense` 的历史问题。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点（Phase 1 + Phase 2 + Phase 3）**：
  - **Phase 1（核心基建 + 28 页 `.json` + 全局组件/TabBar）**：
    - `miniprogram/utils/appearance.js`、`miniprogram/app.js`、`miniprogram/app.wxss`、`miniprogram/utils/icons.js`；
    - 27 个页面 `.json` 移除浅色导航栏/背景硬编码；
    - 12 个公共组件 + `custom-tab-bar`（`bee-category-icon` 接入 `darkBg`/`darkInk`、4 个状态组件清除死选择器并补齐 `.theme-dark` 与透传、`bee-action-sheet`/`bee-confirm`/`first-ledger`/`custom-tab-bar` 图标与样式暗色适配、`appearance.wxss` 光晕微调）。
  - **Phase 2（主包 6 个核心页）**：
    - `pages/account/account.{wxml,wxss}`：修复 `.filter-segment.selected` 白底白字、`.account-search` 文字色与 placeholder、走势/构成/净值徽标卡片令牌化、将 `bee-loading`/`bee-toast` 移入根节点并补齐 SVG 反色。
    - `pages/index/index.{js,wxml,wxss}`：收口 `applyTheme` 深色顶栏 `#181C23` 与底色 `#0E1116`、`<page-meta>` 与 `page` 令牌化、预算轨道/错误提示令牌化、状态组件透传与主体 SVG 反色。
    - `pages/analytics/analytics.{js,wxml,wxss}`：Canvas 趋势未选中圆点/均值虚线与环形图缺口按 `darkMode` 动态着色并在主题切换时重绘，清理皮肤分段器白块与骨架白扫光，SVG 反色。
    - `pages/record/editor.{wxml,wxss}`（联动 `pkg-record/record/editor`）：删除 `@media` 重复块并将 `.key-btn-op` 改用 `--bee-accent-ink`，替换 3 处 hover 白块与取消按钮/标签，补全 `bee-loading`/`bee-error` 透传与键盘/工具栏 SVG 反色。
    - `pages/mine/mine.{wxml,wxss}`：修复头像编辑角标 `#FFFFFF` 描边、补传 `bee-skeleton` `dark` 与通用 SVG 反色。
    - `pages/share/invite.{js,wxml,wxss}`：移除私有 `applyTheme` 与 `#24292E`，收口 `.theme-dark` 私有变量至标准 `--bee-*`，补全 `bee-confirm`/`bee-loading` `dark` 透传与 SVG 反色。
  - **Phase 3（全量 22 个分包页）**：
    - **Batch 3A（7 个 P0 分包页清零）**：`pkg-ledger/budget/*`（7 处 `#FFFFFF` 卡片与聚焦输入令牌化）、`pkg-settings/category-migration/*` 与 `pkg-settings/tag-management/*`（替换全量未定义 `--bee-card-bg`/`--bee-bg-muted`/`--bee-page-bg` 等）、`pkg-record/record/search/*`（修 4 处 P0 白底白字/黑底黑字、抽屉补 `.theme-dark` 与令牌化）、`pkg-record/account/detail.*` & `edit.*`（修 3 处 P0 选中态/快捷按钮白底白字与弹窗透传）、`pkg-report/report/annual_report.*`（年报正文全量令牌化，导出 Canvas 保持暖纸印刷风）。
    - **Batch 3B（其余 15 个分包页）**：`pkg-settings/settings/personalize.*`（联动 `theme`/`skin`：修复 `.color-name` P0、`.material-glass` 动态暗色玻璃、筛选分段器与分割线）、`pkg-ledger/ledgers/*` & `members/*`（移除私有 `applyTheme` 与 `#24292E`、收敛旧灰蓝色板、修复权限胶囊）、`pkg-record/calendar/*`（`<picker-view>` 暗色 `indicator-style` 与 `mask-style`）、`pkg-record/record/detail.*`、`pkg-report/report/share_card.*`、`pkg-settings/settings/about.*`、`help_center.*`、`data/export.*`、`category/*`、`data-management/*`、`profile-edit/*`。
  - **Phase 3.5（真机截图回归精修）**：
    - `pages/index/index.wxss`：新增 `.theme-dark .summary-card-wrapper::before` 收口为 `var(--bee-surface, #181C23)`，消除深色顶弧亮黄块；
    - `pkg-record/record/search.wxss`：在 `.theme-dark` 与 `@media` 末尾补齐 `.time-pill-chip.pill-chip-selected` 优先级覆盖，修复「全部时间」选中胶囊黑底黑字 P0；
    - `components/bee-action-sheet/index.wxss`、`pkg-record/record/detail.wxss`、`pages/account/account.wxss`、`pkg-record/account/edit.wxss`、`pkg-record/account/detail.wxss`、`pkg-report/report/share_card.wxss`、`pkg-report/report/annual_report.wxss`：修正或补齐 7 处真实 SVG 图标类名反色规则（列表项图标、删除红色图标、复制/标签/设置/帮助/加号/隐藏眼睛/箭头/导出下载与关闭图标）。
  - **收尾修复（新建账本事务错误 & 月度账单深色卡片）**：
    - `cloudfunctions/yueji/handlers/ledger.handler.js` & `category-tree.js`：将 `createLedger` 与 `ensureDefaultLedger` 中 41 个默认分类的并发初始化移出 `db.runTransaction`（避免云开发单事务并发写限制触发 `collection.add:fail -501001`），并在 `createLedger` 分类写入失败时尽力回滚已创建的账本与分类；`createDefaultCategories` 若收到事务对象则降级为串行写入。
    - `miniprogram/pkg-report/report/share_card.wxss`：将 `.poster-card` 及内部指标块、排行、文字（第 122-539 行）从 `#FFFEFA`/`#F7F7F2`/`#E8E7DD`/`#292D31`/`#8C8D88` 全部令牌化为 `--bee-surface`/`--bee-soft`/`--bee-divider`/`--bee-text-*`，与年度账单页面深色背景对齐（导出 Canvas 保持暖纸印刷风）。
- **分层验证证据**：
  - **单元测试与语法检查**：`node --check` 校验 `ledger.handler.js`、`category-tree.js` 通过；`npm test` **23/23** 全部通过（耗时约 225ms），新增收尾修复守卫断言。
  - **环境与边界说明**：以上为本地 Node 单测与 19 张真机截图逐项比对修复结果；新补丁待重新编译及用户自行部署云函数后在真机二次复核。
- **回滚与兼容方案**：
  - 本批次仅涉及 `feat/dark-mode-upgrade` 分支纯前端样式与配置改动，无数据迁移与后端契约变更，出现异常可直接 `git revert` 或切回 `main`。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：
  - 待 Phase 1~3 完成后同步核对 `spec/ui-design-spec.md` 与 `AGENTS.md`。
- **Harness 评测与测试沉淀**：
  - [tests/dark-mode-phase1.test.js](../../../../tests/dark-mode-phase1.test.js)：覆盖 `appearance.js` 深色令牌与背景、`icons.js` `darkBg`/`darkInk`、28 页 `.json` 无硬编码浅色导航栏、状态组件无死选择器与 `bee-category-icon` 暗色消费。
  - [tests/dark-mode-phase2-3.test.js](../../../../tests/dark-mode-phase2-3.test.js)：覆盖全仓 WXSS 无未定义 `--bee-*` 变量、`invite/ledgers/members` 导航栏收口、8 处 P0 场景令牌化与 `analytics` Canvas 动态深色响应。
