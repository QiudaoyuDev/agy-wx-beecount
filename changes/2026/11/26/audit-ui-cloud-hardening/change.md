# 审计修复与架构加固：`fix/audit-ui-cloud-hardening`

## 1. 目标与问题边界（Problem & Boundaries）

- **背景**：基于基线 Commit `6e56110` 的全库 UI 与 `yueji` 云函数只读审计，集中落地 P0 数据准确性/安全止血与 P1 缓存断链、深色模式统一及 UI 碎片化修复。
- **核心问题**：
  1. **漏记 / 多记 / 静默截断（D-01 ~ D-09）**：日历页（`pageSize: 200` 截断为 50）、导出页（`pageSize: 100` + 10 页封顶 500 笔 + 错读 `r.remark`/`r.creator`）、搜索页（50 笔截断 + 转账计入支出 + 自定义结束日少算当天）、洞察日历（`calendarDays` 将 `transfer` 计入支出与笔数）、标签清理（`limit(1000)` 误删在用标签）、资产核算（`.skip()` 并发漂移 + `createdAt` 漏算倒补流水 + UTC 时区偏差）、删除账本遗漏 `tags`、账户筛选按名称断链。
  2. **安全与校验缺口**：`schemas.js` `attachmentUrl` 缺 `cloud://` 白名单与 `note` 长度校验；`record/list` 缺 `type/start/end` 校验；`account.handler.js` 缺 `creditLimit/billingDay/paymentDueDay` 校验；`index.js` 删除账单漏传 `syncVersion`；`errorLogs` 脱敏未覆盖 `note`/`nickName` 且同步阻塞主响应。
  3. **缓存断链与负号展示**：`account.js` 复合修订键比对失配、趋势柱图 `Math.abs` 抹除负号；`category-migration` 与 `tag-management` 写后未失效缓存；`analytics.js` 缓存 `Map` 无界。
  4. **深色模式五层断链**：`app.json` 缺 `darkmode`、`appearance.js` 内联注入亮底、`app.wxss` 无暗色令牌、4 套分裂写法、`custom-tab-bar` 与组件/弹窗缺暗色适配。
- **排除边界（保留现有 417 条单测契约）**：
  - 保留 `pages/record/editor.wxml` `.nav-back-btn`（`tests/record-editor-back.test.js`）。
  - 保留 `<appearance>` 与皮肤体系，实现亮/暗双兼容（`tests/appearance*.test.js`、`tests/personalize.test.js`）。
  - 保留 `pages/account/account.wxml` 内联弹层结构、`text-expense` 契约及 `account.js` 两处 `wx.showModal`（`tests/account-overview.test.js`）。
  - 保留 `pages/index/index.json` `"backgroundColor": "#F8C91C"`（`tests/index-theme-scrollbar.test.js`）。

## 2. 方案决策与影响分析（Decisions & Plan）

- **公共分页器**：抽离 `miniprogram/utils/record-pager.js`（`fetchAllRecords` + `addOneDayYMD`），统一服务 `calendar.js`、`export.js`、`search.js`，兼容单页 mock。
- **云端安全与游标化**：`tag.handler.js` 引入 `assertLedgerActive`、`collectLedgerTagCounts` 全量游标/投影统计与 `bumpLedgerSyncRevision`；`account.handler.js` `_id` 游标化 `readRecords` 并保留无 `_.gt` mock 回退；`analysis.handler.js` 严格过滤 `transfer`；`ledger.handler.js` 补 `tags` 删除阶段与 `listLedgers` 按需初始化。
- **四层深色架构**：`app.json` + `theme.json` -> `appearance.js` 随 `isDarkMode()` 动态输出明暗令牌 -> `app.wxss` 补齐 `@media (prefers-color-scheme: dark)` 与 `.theme-dark` -> `app.js` 托管全页 `darkMode` 与导航栏色 -> 全量页面/组件/`custom-tab-bar` 联动。

## 3. 改动实施与验证证据（Execution & Verification）

- **已实施改动（Part 1 + Part 2 全量收敛）**：
  1. **客户端全量分页与版本锁**：新增 `miniprogram/utils/record-pager.js`（`fetchAllRecords`、`addOneDayYMD`），改造 `calendar.js`、`export.js`、`search.js` 消除 50/500 条截断与筛选缺口；`pages/index/index.js` 删除账单补充 `syncVersion`。
  2. **云函数 P0/P1 加固与长效性能优化**：
     - `analysis.handler.js`：`calendarDays` 排除 `transfer`，6 月 `recentMonths` 与 5 年 `recentYearTrend` 优先走 `aggregate()` 聚合管道并保留无 `aggregate` 回退；
     - `tag.handler.js`、`schemas.js`、`ledger.handler.js`、`account.handler.js`、`index.js`：补全游标统计、白名单校验、`tags` 删除阶段、脱敏扩展与 500ms 写日志超时；
     - `helpers.js`、`auth.handler.js`、`category-tree.js`、`record.handler.js`：`ensureCollections` 并行去重并复用 `policies/ledger-access.js`；`userNo` 升级 6 位；新增轻量 `user/stats/get`；`createDefaultCategories` 分批并发；`resolveRecordTags` 批量 `_.in` 查询并消除事务外重复校验；`listRecords` 返回 `showBudgetOnHome`。
  3. **高频调用消除与缓存联动**：`index.js` 取消首屏 `ledger/dashboard/get` 并发双发；`mine.js` 改调 `user/stats/get`；`analytics.js` 预取防抖延至 1200ms 且跳过零收支月份；`search.js` `onShow` 按 revision 门禁刷新；修复 `account.js` 负号与复合修订键、`category-migration`/`tag-management` 写后失效、`analytics.js` 24 条 LRU 上限。
  4. **深色模式、组件收口与视觉去 Slop**：
     - 新增 `theme.json`，全站四层暗色联动（22 个页面 + 8 个组件 + `custom-tab-bar`），WXML mustache 引号与 CRLF 规范对齐；
     - `custom-tab-bar/index.js`、`pages/index/index.js`、`pages/account/account.js`、`pkg-record/calendar/calendar.js` 记账入口统一 `wx.navigateTo('/pkg-record/record/editor')` 入栈打开（保留 `pages/record/editor` 兜底降级），`app.json` 4 个主 Tab 均预加载 `pkg-record`；`editor.wxml` 在栈页隐藏重复页内返回按钮仅保留原生返回与居中顶栏、`editor.wxss` 左右占位同宽（`88rpx`）；`record-editor-core.js` 联动 `wx.enableAlertBeforeUnload`/`wx.disableAlertBeforeUnload` 统一原生状态栏/侧滑返回与页内丢弃拦截；
     - `account.wxml` / `account.wxss` 负债/负净资产改用 `.text-liability-warn`、移除内联重复建账弹窗并补回 `.type-group-chevron` 等列表分组样式；
     - `category.handler.js` `reorderCategories` 改为增量 diff + 每批 5 条直接更新（消除连续移动触发事务锁 `-201001`），`category.js` 增加 `400ms` 防抖与单飞队列；
     - 全站清除 `wx.showModal`；`bee-action-sheet` 支持 `useSlot`/`dark`/`keyboardHeight`，`bee-confirm` 支持 `dark`，`index.wxml` 与 `editor.wxml` 确认弹窗收口至 `<bee-confirm>`；年报移除残留 Emoji、TabBar 清除高频闪烁动画。
- **保留说明**：云端 `import-source.js` 保留以备后续接入前端导入入口；用户自主移除的原 `tests/` 旧测试文件保持删除状态未恢复。
- **本地验证证据（全部在最后一次代码改动后执行）**：
  - `npm test`：**13/13 通过**（`fail 0`、`skipped 0`、`tests/audit-and-part2-regression.test.js`）。
  - `node tools/account-assets-template-parse.mjs miniprogram/pages/account/account.wxml`：通过（`No duplicate attributes in WXML tags.`）。
  - `node --check`：所有改动与新增 `.js` 文件语法检查通过（`SYNTAX_OK`）。
  - 静态守卫：`STATIC_GUARDS_OK`（零 WXML mustache 反斜杠、零 `wx.showModal`、`app.json` & `theme.json` JSON 合法）。
- **未验证边界与部署状态**：
  - 微信开发者工具编译预览、云端真库联调及 iOS/Android 真机深浅色/安全区实测尚未运行。
  - 环境变量 `installPath`、`envId`、`projectPath` 均未在当前 Shell 配置，未自动调用 `./uploadCloudFunction.sh` 部署 `yueji` 云函数。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已同步更新 `AGENTS.md` §10（第 1、2、4、5、7 条）反映最新分页、单发首页、缓存失效、聚合管道与弹窗/导入现状。
- 新增自动化回归套件 `tests/audit-and-part2-regression.test.js`，全面覆盖 Part 1 与 Part 2 核心数据、云端架构、UI/深色与 WXML 语法契约。
