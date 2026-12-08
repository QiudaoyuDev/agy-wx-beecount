# 洞察页布局重构与长分类名防换行修复 (`analytics-layout-refinement`)

- **日期**：2026-12-08
- **基线 commit**：`c17e61f`
- **HTML 设计稿**：`.docs/design/analytics-layout-refinement.html`

## 1. 目标与问题边界（Problem & Boundaries）

- **用户需求**：
  1. 隐藏当前「蜜记洞察」前端展示模块；
  2. 将「支出/收入构成」中的「大额」剥离为独立模块，置于页面底部；
  3. 修复构成列表由于分类名称过长（如 `高铁动车` 叠加多胶囊标签）导致的文字换行显示异常。
- **根因分析**：
  - `miniprogram/pages/analytics/analytics.wxss` 中 `.ranking-info-top` 将 `.name-box`（分类名 + 笔数 + 环比 + 预算胶囊）与 `.amount-box`（金额 + 百分比）全部放在同一行，且 `.name-box` 缺少 `min-width: 0; flex: 1`，`.ranking-cat-name` 未设置单行省略，导致 4 字及以上分类名叠加胶囊时被挤压换行。
- **边界**：
  - 仅调整前端 `pages/analytics/analytics.{js,wxml,wxss}` 与结构守卫测试，不修改 `cloudfunctions/yueji/handlers/analysis.handler.js` 与 `miniprogram/utils/analytics-insights.js` 核心纯函数。

## 2. 方案决策与影响分析（Decisions & Plan）

- **隐藏蜜记洞察**：移除 `analytics.wxml` 中的 `.insight-section` 与无入口触发的 `showReportSheet` / `showTopRecordsSheet` 抽屉，保留 `analytics-insights.js` 中的 `topRecordsSummary` 与纯计算能力。
- **大额独立置底**：从 `dimTabs` 移除 `{ id: "top", label: "大额" }`，在 `analytics.js` 中兜底将历史 `dimTab === "top"` 切回 `"category"`；在结构卡下方新增 `.top-records-section`（`.top-records-card.bee-card`），复用 `topRecordsSummary` 与 `topRecordsList` 展示 Top 5 单笔明细并支持点击跳转账单详情。
- **防换行双行结构**：在 `category`、`account`、`member` 三个维度统一采用 `.ranking-info-top`（名称单行省略 + 金额）+ `.ranking-info-meta`（`.ranking-meta-tags` + 占比百分比）+ `.cat-progress-track` 结构。

## 3. 改动实施与验证证据（Execution & Verification）

- **改动清单**：
  - `miniprogram/pages/analytics/analytics.js`
  - `miniprogram/pages/analytics/analytics.wxml`
  - `miniprogram/pages/analytics/analytics.wxss`
  - `tests/analytics-insights-upgrade.test.js`
  - `AGENTS.md`
- **本地验证**：将在第 5 步执行 `node --check miniprogram/pages/analytics/analytics.js` 与 `npm test`。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已同步更新 `AGENTS.md` 第 4 节洞察页现状描述；
- 已更新 `tests/analytics-insights-upgrade.test.js` 结构守卫断言作为回归基准。
