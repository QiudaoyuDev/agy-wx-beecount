# UI 四项体验优化（洞察汇总标题、首页搜索入口、标签新建按钮、记账分类底部留白）

## 1. 目标与问题边界（Problem & Boundaries）

- **问题现象 / 需求背景**：
  1. **洞察页总收支标题冗余**：`analytics.wxml` 在「支出」「收入」视角下仍在顶部大额数字上方显示「总支出 / 总收入 · 账本名」，与紧邻的分段控件语义重复。
  2. **明细首页搜索入口位置调整**：将首页「本月明细」标题行中的搜索入口迁至右上角微信胶囊左侧并排放置，提升全局可达性并适配主题色切换与深色模式。
  3. **标签管理「新建」按钮深浅色对比度缺陷**：「我的 → 标签管理」右上角「新建」主按钮在深色模式与浅色深主色下图标与背景对比不友好。
  4. **记账页分类网格底部灰色死区**：记账页选择分类时底部存在一条画布色灰色遮罩（死区），需要滑到底部才能完全展示，影响可视分类数量与整体观感。
- **根因分析（Root Cause）**：
  - **问题 3**：`tag-management.wxml` 的 `.primary-compact-btn` 使用 `<image src="/icons/ui/Plus.svg">`，该 SVG 描边硬编码 `#262829`；浅色深主色（`onPrimary` 为白色）下出现白字配黑加号；深色模式下 `.theme-dark .btn-icon` 的 `filter: brightness(0) invert(0.88)` 把加号反白，但按钮底色仍为刺眼的亮色 `--bee-primary`，文字为深色 `--bee-on-primary`，导致图标与文字/背景失配。
  - **问题 2**：首页当前使用原生导航栏（`index.json` 未设 `navigationStyle: custom`），原生导航栏无法插入自定义按钮。
  - **问题 4**：`miniprogram/pages/record/editor.wxss` 对 `.category-step .editor-content-scroll` 设置了 `padding-bottom: calc(env(safe-area-inset-bottom) + 140rpx)`，压缩了 `scroll-view` 可视区域，底部留下画布色死区；且主要入口栈页 `/pkg-record/record/editor` 并无 TabBar，同样承受了 140rpx 的无谓留白。
- **变更边界**：
  - **In-scope**：
    - 阶段 A（已实施）：洞察页汇总标题精简（问题 1）、标签管理「新建」按钮重构与深色模式着色胶囊适配（问题 3）、问题 2 与问题 4 的交互 HTML 设计稿。
    - 阶段 B（已实施，经设计稿确认采用方案 A）：首页自定义导航栏与胶囊左侧搜索按钮（问题 2）、记账页分类滚动末尾占位块改造（问题 4）。
  - **Out-of-scope**：不涉及云函数路由/数据结构改动；不调整分类图标尺寸与网格列数；不修改其他页面的搜索或标签逻辑。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  - **阶段 A1（洞察页）**：仅在 `type === 'balance'` 时保留 `summary-card-title`（「当期净结余」需要解释派生含义），「支出」「收入」视角隐藏该标题并补充 `aria-label` 与 `.summary-big-amount--lead` 紧凑上间距（`8rpx`）。
  - **阶段 A2（标签管理新建按钮）**：用纯 CSS `currentColor` 十字（`.btn-plus-glyph` 的 `::before` / `::after`）替换硬编码描边的 `Plus.svg`；按钮升级为胶囊圆角（`9999rpx`）；深色模式下采用低饱和度着色胶囊（`--bee-primary-soft-16` 底、`--bee-accent-ink` 字与图标、`--bee-primary-soft-35` 描边）。
  - **阶段 B1（首页搜索入口，已实施）**：开启 `navigationStyle: custom`（遵守 `dark-mode-phase1.test.js` 禁令，不在 JSON 硬编码颜色），复用 `initLayoutMetrics()` 测量胶囊位置并在胶囊左侧 `8px` 放置 `32×32` 圆形搜索按钮；通过 `navFrontLight` 与 `.theme-dark` 适配三套胶囊视觉，并调整 `home-loading-overlay`、`home-error-stage` 与 `first-ledger` 的 `top/top-inset`。
  - **阶段 B2（记账分类底部，已实施，选用方案 A）**：移除 `.category-step .editor-content-scroll` 的 `padding-bottom`，改在 `</scroll-view>` 前放置 `.scroll-bottom-spacer`，按 `isTabPage && !isEdit && !categoryReturnToForm` 区分栈页（`safe + 24rpx`）与 Tab 页（`safe + 152rpx`）。经用户确认采用方案 A（纯占位块，内容穿透透明 TabBar，不加渐变层）。
- **跨模块影响清单**：
  - 客户端页面：`miniprogram/pages/analytics/analytics.{wxml,wxss}`、`miniprogram/pkg-settings/tag-management/tag-management.{wxml,wxss}`；阶段 B 将涉及 `miniprogram/pages/index/index.{json,js,wxml,wxss}` 与 `miniprogram/pages/record/editor.{wxml,wxss}`。
  - 云函数路由/Action：无。
- **五维门禁检查**：
  - **Canonical Owner**：`--bee-primary` / `--bee-on-primary` / `--bee-accent-ink` 仍由 `appearance.js` 唯一计算输出。
  - **Minimum-Sufficient**：纯 CSS 十字与条件占位块，无多余 JS 状态或新组件。
  - **Same-Class Coverage**：覆盖深浅色与所有主题色（深色前景 / 白色前景）。
  - **Failure Semantics**：保留原有 `aria-label` 与点击热区，隐藏标题不丢失无障碍语义。
  - **Clean Retirement**：移除 `primary-compact-btn` 对 `Plus.svg` 的依赖；阶段 B 将清理旧 `.search-link` 样式与 `padding-bottom` 死区规则。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点（阶段 A）**：
  - `miniprogram/pages/analytics/analytics.wxml`：仅 `type === 'balance'` 渲染 `summary-card-title`，补充 `.summary-big-amount--lead` 与 `aria-label`。
  - `miniprogram/pages/analytics/analytics.wxss`：新增 `.summary-big-amount--lead { margin-top: 8rpx; }`。
  - `miniprogram/pkg-settings/tag-management/tag-management.wxml`：`primary-compact-btn` 内用 `.btn-plus-glyph` 替换 `Plus.svg`。
  - `miniprogram/pkg-settings/tag-management/tag-management.wxss`：升级 `.primary-compact-btn` 胶囊样式、新增 `.btn-plus-glyph`、新增 `.theme-dark .primary-compact-btn` 着色样式。
  - `.docs/design/home-search-and-category-bottom.html`：生成首页搜索入口与记账分类底部交互设计稿（已忽略目录）。
- **实际代码修改点（阶段 B）**：
  - `miniprogram/pages/index/index.json`：开启 `"navigationStyle": "custom"`。
  - `miniprogram/pages/index/index.js`：`data`、`initLayoutMetrics()` 与 `applyTheme()` 补充胶囊搜索定位与 `navFrontLight` 计算。
  - `miniprogram/pages/index/index.wxml`：新增 `.home-nav` 与 `.home-nav-placeholder`、调整遮罩/门禁 `top/top-inset`、移除原 `heading-action-btn search-link`。
  - `miniprogram/pages/index/index.wxss`：新增自定义导航栏与胶囊左侧圆形搜索按钮三态样式。
  - `miniprogram/pages/record/editor.wxss`：删除 `.category-step .editor-content-scroll` 的 `140rpx` 底部 padding，新增 `.scroll-bottom-spacer` 规则。
  - `miniprogram/pages/record/editor.wxml`：在 `</scroll-view>` 前插入条件 `.scroll-bottom-spacer`。
- **分层验证证据**：
  - **单元测试**：`npm test`（`node --test tests/*.test.js`）包含 `tests/ui-polish-nov27.test.js`（4 条断言），全量通过。
  - **语法检查**：`node --check miniprogram/pages/index/index.js` 通过。
  - **环境与边界说明**：当前仅完成本地 `node:test` 与 JS 语法检查；**微信开发者工具编译、模拟器及真机（iPhone 刘海屏 / Android / 深浅色 / 多主题色 / 皮肤模式 / 下拉刷新 / 首次建账本门禁）均未验证**。
- **回滚与兼容方案**：
  - 回滚 `index.{json,js,wxml,wxss}` 与 `editor.{wxml,wxss}` 即可恢复原生导航栏与旧分类底部留白，无数据结构变更。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：已更新 `AGENTS.md`（补充首页自定义导航栏与胶囊左侧搜索入口、记账页 `.scroll-bottom-spacer` 留白契约）。
- **Harness 评测与测试沉淀**：`tests/ui-polish-nov27.test.js`（完整覆盖 4 项 UI 优化的静态守卫断言）。
