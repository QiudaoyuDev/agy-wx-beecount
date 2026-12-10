# 变更记录：蜜记账本「洞察」页全面重构与数据补齐 (`feat-analytics-upgrade`)

- **日期**：2026-12-09
- **基线 Commit**：`e7069c2`
- **设计稿**：[analytics-upgrade.html](../../../../.docs/design/analytics-upgrade.html)

## 1. 目标与问题边界（Problem & Boundaries）

### 需求背景
现有洞察页（`miniprogram/pages/analytics/analytics.*`）视觉层级均质，缺少周度双柱对比、月度近 6 月对比柱图、月度精简日历格、年度 12 月柱图峰值气泡、吸顶章节锚点与分类手风琴展开等能力，且存在收入视角账户分布不准、周度缺 Top 账单等后端数据缺口。

### 范围与边界
- **包含**：
  - 后端 `cloudfunctions/yueji/analysis.helpers.js` 与 `handlers/analysis.handler.js` 增量扩展（保持 2 次记录扫描与 `syncRevision` 围栏）。
  - 前端 `data-cache.js`、`analytics-insights.js`、新增 `analytics-charts.js`，以及 `pages/analytics/analytics.{wxml,js,wxss}` 全面重构。
  - `pages/mine/mine.wxml` 承接「全部历史账单」入口。
  - `tests/analytics-fluid-upgrade.test.js`、`tests/analytics-insights-upgrade.test.js` 同步与扩充。
- **排除**：不改动 `ai/analysis/insight` 简报生成协议；不执行 `git commit` / `git push`；不硬编码真实 `envId`。

## 2. 方案决策与影响分析（Decisions & Plan）

### 已确认的 5 项产品决策
1. 顶部时间维度调整为 3 段 `周度 / 月度 / 年度`，「全部」入口迁移至「我的」页。
2. 次级控制栏保留 3 段滑动胶囊 `支出 / 收入 / 结余`。
3. 分类列表点击采用手风琴展开，展示该分类下 Top 3 单笔明细及「查看全部明细」跳转入口，右上角提供 `对比上期` 开关。
4. 月度小结内默认展开精简月历格，支持一键折叠与点击查当日明细。
5. Canvas 2D 环形图沿用蜜记分类专属色系 + 2px 间隙 + 外引线标注。

### 跨端契约与五维门禁
- **Canonical Owner**：`analysis.handler.js` 保持唯一聚合真源，`syncRevision` 前后校验不变。
- **Minimum-Sufficient**：仅扩展 `groupCategories[].topRecords`（最多 3 条）、`incomeAccounts`、`accounts[].recordCount`、`topExpenseRecords/topIncomeRecords`（支持 `week` 并扩至 10 条）及周度完整 7 天 `previousTrend`。
- **Same-Class Coverage**：同步覆盖 `week / month / year` 三维度、`expense / income / balance` 三视角、个人/共享/只读权限、深浅色皮肤与 `hideAmounts` 全局隐私掩码。
- **Failure Semantics**：切期与切账本保留 L1/L2 骨架并清空旧 Canvas，旧请求序号自动丢弃，读失败不覆盖已有快照。
- **Clean Retirement**：移除旧的波浪曲线单线绘图与内嵌 `全部` 面板，避免死代码残留。

## 3. 改动实施与验证证据（Execution & Verification）

### 实际改动清单
- **后端**：
  - `cloudfunctions/yueji/analysis.helpers.js`：`groupCategories` 为每个分类附带最多 3 条 `topRecords`。
  - `cloudfunctions/yueji/handlers/analysis.handler.js`：周度 `previousTrend` 返回完整上周 7 天桶（保持 2 次记录扫描）；补齐 `incomeAccounts` 与 `accounts[].recordCount`；`topExpenseRecords`/`topIncomeRecords` 支持 `week` 并扩至 Top 10。
- **前端**：
  - `miniprogram/utils/data-cache.js`：`getPeriodStaleTimeMs` 补充 `week` 模式新鲜期判定（本周 2 分钟、历史周 10 分钟）。
  - `miniprogram/utils/analytics-insights.js`：新增 `getWeekRangeParts`、`buildMonthCalendarGrid`、`buildCategoryDelta`、`buildSummaryTakeaway`、`findPeakMonthIndex`，`buildComparisonBadge` 支持 `week`。
  - `miniprogram/utils/analytics-charts.js`（新增）：封装 Canvas 2D 周度双柱、月度 6 月柱图、年度 12 月柱图、外引线环形图及 `hitTestDonutSlice`。
  - `miniprogram/pages/analytics/analytics.{wxml,js,wxss}`：重构为 `周度 / 月度 / 年度` 三面板与 `支出 / 收入` 双视角（移除结余视角）；Hero 大字水印卡、吸顶章节锚点（带平滑滑动指示条）、月度小结融合 AI 简报卡片式精简总结与建议 + 稳定 6 个月柱图窗口（切换窗口内历史月不丢失末月柱子，且采用无闪烁 `keepStructure` 平滑刷新）、年度 12 月柱图峰值气泡钻取月度、Canvas 2D 放大版外引线环形图（进入时不默认选中，外光环 160ms 平滑展开）、分类 `对比上期` 开关与平滑滑入/滑出的底部抽屉明细弹窗（避让底部 `custom-tab-bar`）、对齐优化的序号+图标排行列表与「账本成员统计」卡片，列表底端统一使用「我是有底线的～」。
  - `miniprogram/pages/mine/mine.wxml`：在「账单回顾」下新增「全部历史账单」入口（跳 `/pkg-record/record/search?autoFocus=0`）。
- **测试**：
  - 更新 `tests/analytics-fluid-upgrade.test.js`、`tests/analytics-insights-upgrade.test.js`、`tests/dark-mode-phase2-3.test.js`、`tests/tab-swipe-switch.test.js`。

### 分层验证结果
- `node --check`：6 个修改/新增 `.js` 文件全部通过语法检查。
- `npm test`：全量 141 项测试全部通过（141 pass / 0 fail）。
- **待真机/开发者工具与云端验证边界**：当前环境未配置 `installPath`/`envId`/`projectPath`，尚未执行 `./uploadCloudFunction.sh` 部署 `yueji` 云函数，也未在微信开发者工具或真机上验证 Canvas 2D 渲染与触摸热区。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已回写 `AGENTS.md` 第 4 节关于洞察页三维度（周/月/年）、全部历史入口迁至「我的」页及前后端契约的描述。
- 新增单测覆盖 `week` 完整 7 天 `previousTrend`、`incomeAccounts`、`accounts.recordCount`、分类 `topRecords`、日历格隐私掩码及 `hitTestDonutSlice`。

