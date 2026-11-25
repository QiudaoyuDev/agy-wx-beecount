# Loading 体验与客户端缓存体系优化（Phase 0 + Phase 1）

- **日期**：2026-11-24
- **分支**：`feat/loading-cache-optimization`
- **类型**：Feature / Multi-module UX & Architecture Optimization

## 1. 目标与问题边界（Problem & Boundaries）

- **问题现象**：
  1. 首页切月时单月 Storage 缓存被覆盖，切上月再切回本月连续两次弹出全屏大蜜蜂遮罩 `home-loading-overlay`。
  2. 日历页切月完全无缓存，每次 `<`/`>`/滚轮切月无条件 `loading: true`，整页含日历框被替换成全屏骨架屏。
  3. 五大 Tab（「明细」「洞察」「资产」「我的」等）在无数据变化的情况下来回切换仍重复盲发云函数请求。
  4. 多页面已登录首进存在 `onLoad` + `onShow` 重复发请求，且存在 `share_card` 每次 `onShow` 清屏重拉、`tag-management` 写后清屏、`record-editor-core` `switchType` 双发及多处写操作遗漏缓存失效的问题。
- **范围边界**：
  - 已完成 Phase 0 + Phase 1 + Phase 2 全量落地（统一缓存与领域失效总线、日历/首页切月优化、五大 Tab 防无效请求、5 处现存 Bug 修复、二级页面预算/账本/分类/月报/年报统一 SWR、日历与洞察邻月静默预取、规范与文档回写、全量单元测试）。
  - 不修改云函数数据结构，不执行部署或提交。

## 2. 方案决策与影响分析（Decisions & Plan）

- **用户已确认核心决策**：
  1. 首页 `home-loading-overlay` 收敛为仅冷启动无快照或切换账本时展示；同账本切月未命中缓存时保留顶部导航、月份栏与汇总卡片框架，仅在列表区展示轻量局部加载态。
  2. 个人账本与共享账本采用一致的新鲜期（`staleTime`）：当月 2 分钟、历史月/年 10 分钟、元数据（账本列表等）5 分钟、资产/个人统计 2 分钟；下拉刷新强制穿透缓存。
  3. 分阶段交付：先落地 Phase 0 + Phase 1 并全量回归。
- **五维门禁核对**：
  - **Canonical Owner**：`miniprogram/utils/data-cache.js` 作为客户端内存 LRU 缓存与去重唯一事实源；`app.js` 的 `domainRevisions` / `invalidateDomain` 作为跨页版本失效唯一事实源（向下兼容 `invalidateDashboardCache`）。
  - **Minimum-Sufficient**：纯原生 CommonJS，零外部依赖，分命名空间有界 LRU。
  - **Same-Class Coverage**：统一补齐 `search.js`、`category.js`、`ledgers.js`、`members.js`、`profile-edit.js` 的写后失效与首进防双发。
  - **Failure Semantics**：`domainRevision` / `syncRevision` 变化立即判失效，防脏数据；账号 key 强隔离防串号；并发请求保持 `requestId` / `paginationEpoch` 保护。
  - **Clean Retirement**：移除 `record-editor-core.js` `switchType` 冗余请求与日历整页切月骨架遮罩。

## 3. 改动实施与验证证据（Execution & Verification）

- **核心改动清单**：
  - 新增 `miniprogram/utils/data-cache.js`（账号隔离 LRU 缓存、新鲜期策略、并发 `dedupe`、150ms `createDeferredLoading`）。
  - 更新 `miniprogram/app.js`（升级 `domainRevisions` / `invalidateDomain` / `getDomainRevision`，兼容 `invalidateDashboardCache`）。
  - 更新 `miniprogram/pkg-record/calendar/calendar.js` / `calendar.wxml` / `calendar.wxss`（月度 LRU 缓存、0ms 日历格子解耦渲染、150ms 延迟局部加载态、下拉穿透）。
  - 更新 `miniprogram/pages/index/index.js` / `index.wxml` / `index.wxss`（多月内存 LRU 缓存、切月降级 `monthSwitching` 去全屏遮罩、账本列表 5 分钟缓存、`onShow` 命中新鲜缓存零请求）。
  - 更新 `miniprogram/pages/mine/mine.js`、`miniprogram/pages/account/account.js`、`miniprogram/pages/analytics/analytics.js`（新鲜期免无效请求、防首进双发）。
  - 修复 `share_card.js`、`annual_report.js`、`tag-management.js`、`record-editor-core.js`、`budget.js`、`ledgers.js`、`category.js`、`search.js`、`members.js`、`profile-edit.js` 的首进双发、写后清屏与写后失效遗漏。
  - 新增 `tests/loading-cache-optimization.test.js` 并同步更新 `tests/index-startup-loading-ux.test.js` 静态契约。
  - **Phase 2 扩展**：
    - `pkg-ledger/budget/budget.js`、`pkg-ledger/ledgers/ledgers.js`、`pkg-settings/category/category.js`、`pkg-report/report/share_card.js`、`pkg-report/report/annual_report.js` 统一接入 `data-cache.js` SWR 缓存（月报/年报切期保持旧海报即时作废契约）。
    - `pkg-record/calendar/calendar.js` 与 `pages/analytics/analytics.js` 新增 400ms 空闲邻月静默预取（页面隐藏/卸载自动取消，不干扰主请求）。
    - 回写 `spec/ui-design-spec.md`（L0–L3 Loading 分级规范）与 `AGENTS.md`（`data-cache.js` 与 Domain Revision Bus 契约）。
- **验证边界**：
  - 本地 `npm test`（`node --test tests/*.test.js`）：全量回归通过（含 Phase 0/1/2 专项用例）。
  - 微信开发者工具编译、云端联调与真机交互体感验证尚未执行，需用户在开发者工具/真机实测确认。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 自动化单测 `tests/loading-cache-optimization.test.js` 沉淀了账号隔离、2 分钟/10 分钟新鲜期、LRU 淘汰、150ms 防闪烁、日历切月 0ms 网格与缓存命中、首页多月缓存与切月降级等核心回归用例。
