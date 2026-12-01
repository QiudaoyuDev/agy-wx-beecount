# 洞察页重构与规则智能诊断 (`feat-analytics-insights-upgrade`)

- **日期**：2026-12-01
- **基线提交**：`336d09c`

---

## 1. 目标与问题边界（Problem & Boundaries）

### 需求背景与问题现象
1. **重复展示**：「支出分类占比」环形图与「支出分类排行」列表重复渲染同一份分类数据，挤占手机首屏空间。
2. **前后端信息断层**：`ledger/analysis/get` 已返回环比 `comparison`、分类上期金额 `previousAmount`、单笔大额 `topExpenseRecords`、预算 `budget`、账户 `accounts`、共享成员 `members` 与储蓄率 `saveRate`，但洞察页前端未消费；结余页底部仅放静态文字 `结余 = 收入 − 支出`。
3. **趋势图缺口**：洞察页趋势图仅读取 `res.recentMonths`，导致切至「年」或「全部」模式时趋势图空白，且「月」模式无法查看本月每日消费波动。
4. **缺少消费节奏与规划引导**：用户看完洞察页后不知道当月花得快不快、剩余每天还能花多少，也缺少“零成本秒出”的智能诊断与预算规划入口。

### 范围与排除边界
- **包含**：洞察页重构（`miniprogram/pages/analytics/*`）、纯规则诊断工具（`miniprogram/utils/analytics-insights.js`）、`analysis.handler.js` 零额外读库字段补全、`search.js` 支持 `accountName` 参数跳转。
- **排除**：暂不接入外部大模型 API（按用户确认，本阶段采用零成本、零延迟、纯本地确定性规则引擎）；不修改 `record/list` 与账本写路径。

---

## 2. 方案决策与影响分析（Decisions & Plan）

### 核心设计
1. **合并结构卡 + 多维切换**：将占比环图与分类排行合并为一张「支出/收入构成」卡片，行内叠加分类环比（`↑/↓`）与当月分类预算水位；右上角提供 `分类 | 大额 | 账户 | 成员（共享账本专属）` 轻胶囊切换。
2. **总览卡内嵌消费节奏**：当月支出展示时间进度标尺、预计月底支出、剩余日均可用与 `管理预算` 跳转；未设预算时展示近 3 月均值温和引导；结余视角展示储蓄率与收支构成比例条。
3. **规则智能诊断与 `<bee-sheet>` 复盘抽屉**：通过纯函数模块 `miniprogram/utils/analytics-insights.js` 输出最多 3 条高信号诊断与结构化复盘报告（消费画像、核心归因、下期分类预算参考），全程遵守 `hideAmounts` 隐私掩码与 `readonly` 权限边界。
4. **补全多粒度趋势**：`月` 支持 `近6月 / 本月每日`，`年` 支持 `全年12月 / 近5年`，`全部` 消费 `res.trend` 并自动对超长 X 轴均匀采样 6 个标签。

### 五维门禁核对
- **Canonical Owner**：规则计算集中在 `miniprogram/utils/analytics-insights.js`；后端统计真相仍在 `analysis.handler.js`；预算写入仍在 `pkg-ledger/budget/budget`。
- **Minimum-Sufficient**：后端仅在内存中补齐 `previousAmount`、`budget.categoryBudgets` 与多模式 `topExpenseRecords/topIncomeRecords`，保持 `recordScanCalls === 2` 零额外数据库扫描。
- **Same-Class Coverage**：同时覆盖个人/共享账本、支出/收入/结余视角、亮/暗色与换肤玻璃态、金额隐藏掩码。
- **Failure Semantics**：旧云函数未部署时前端对 `previousAmount`、`categoryBudgets`、`topIncomeRecords` 均有安全降级默认值。
- **Clean Retirement**：移除旧的独立 `.pie-section`、`.ranking-section` 与静态 `.equation-box` 文案。

---

## 3. 改动实施与验证证据（Execution & Verification）

### 代码改动清单
- `cloudfunctions/yueji/handlers/analysis.handler.js`
- `miniprogram/utils/analytics-insights.js`（新增）
- `miniprogram/pkg-record/record/search.js`
- `miniprogram/pages/analytics/analytics.js`
- `miniprogram/pages/analytics/analytics.wxml`
- `miniprogram/pages/analytics/analytics.wxss`
- `tests/analytics-insights-upgrade.test.js`（新增）
- `AGENTS.md`

### 分层验证
- `node --check` 覆盖全部新增与修改 `.js` 文件。
- `npm test` 运行全量 `tests/*.test.js`（含新增 `tests/analytics-insights-upgrade.test.js` 与原有回归/UI/深色守卫测试）。
- 说明：真机/微信开发者工具渲染与云函数部署需在对应环境中完成，本地测试不替代真机验证。

---

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已将洞察页新契约（合并结构卡、规则诊断引擎、多粒度趋势、预算节奏条与 `accountName` 搜索参数）回写至 `AGENTS.md` 第 4 节。
- `tests/analytics-insights-upgrade.test.js` 沉淀了规则诊断优先级、隐私掩码、`buildTrendSeries` X 轴采样与 `analysis.handler.js` 2 次读库契约的回归用例。

### 补充优化（基于首轮体验反馈）
1. 移除洞察页总览卡底部的 `.pace-box` / `.pace-unset-strip` 预算条，避免与首页预算进度重复展示（预算与节奏测算仅保留在规则诊断与深度复盘抽屉内作为后台信号）。
2. 「深度复盘」`<bee-sheet>` 改为「3 格 KPI + 一句话总结 + 分类水平堆叠图 + 带 `<bee-category-icon>` 归因卡与预算参考」，大幅减少大段纯文字。
3. 「看大额」点击改为直接弹出 `<bee-sheet>`（`showTopRecordsSheet`）列出当期 Top 5 大额单笔并支持点击进账单详情，不再默默切换屏幕下方的页签。
4. 「支出/收入构成」联动选中态去除了大块灰底，改为图例圆点光晕 + 同色百分比高亮 + 排行行左侧 6rpx 分类色条（`.ranking-active-bar`）。
5. 趋势图取消「近6月 / 近5年」切换：月视图固定展示当月每日，年视图固定展示当年各月，全部视图传入 `autoTrend: true` 展示跨期汇总。
