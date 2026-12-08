# 洞察页「财务简报」详情抽屉 UI 重新设计

- **日期**：2026-12-08
- **类型**：Feature / UI Redesign
- **状态**：已完成本地实现与 `node:test` 验证

## 1. 问题与目标

原洞察页「财务简报」半屏抽屉存在以下体验短板：
- 滚动容器固定 `max-height: 58vh`，只读用户无底部按钮时下方存在浪费，长内容可读空间受限；
- 元信息（截止日期、分析方式）与底部免责声明均复用 28rpx 粗体 `.ai-brief-sheet-context`，信息层级混淆；
- 快照条仅展示纯文本 3 列金额，缺少环比变化、储蓄率及预算执行进度的可视化呈现；
- 「完整财务分析」8 维数据以纯文本 `+ / -` 手风琴和 ` ›` 字符串拼接展示，长列表缺少分组、比例条与可点击证据的视觉区分。

本次在不改变服务端权威快照口径与隐私守卫的前提下，将抽屉升级为编辑级「周期财务复盘报告」。

## 2. 设计决策与改动面

1. **`miniprogram/utils/financial-brief-view.js`**
   - 新增 `buildFinancialBriefSnapshotView(brief)`，输出 3 列收支 KPI（含 `--bee-income` / `--bee-expense` / `--bee-danger` 语义色与环比 `deltaText`）以及储蓄率、预算执行进度条（含时间进度参考线 `markerPct`）。
   - 增强 `buildFinancialBriefSections(brief, members)`：保留原有 `id`、`title`、`rows`、`filter` 契约，为每个维度增加 `summary`、`badgeText`、`badgeTone`、`accent`，为行增加 `tone`、`barPct`、`groupLabel`（不改变 `rows` 索引，确保 `onOpenBriefEvidence` 跳转精确）。
2. **`miniprogram/pages/analytics/analytics.js`**
   - 更新 `buildAiBriefView`，接入 `buildFinancialBriefSnapshotView` 输出 `snapshot` 与 `snapshotMeters`。
3. **`miniprogram/pages/analytics/analytics.wxml` & `miniprogram/pages/analytics/analytics.wxss`**
   - 抽屉采用 `height: 86vh` 弹性布局与 `flex: 1; min-height: 0; height: 0` 滚动区；
   - 新增报告元信息胶囊（`.ai-brief-meta-row`）、双段式财务快照卡（`.ai-brief-snapshot-card` + `.ai-brief-meters`）、左侧品牌竖条引言摘要、语义指示条发现卡、手账编号圆点建议卡、8 维独立可折叠分析卡（`.ai-brief-acc-card` + 分组小标题 + 比例条 + 独立可点击证据胶囊行）以及 `.ai-brief-footnote`；
   - 过期简报底部按钮切换为主色强调态「更新财务简报」，全面使用 `--bee-*` 语义令牌并适配 `.theme-dark` 与 `.primary-ink-light`。
4. **`tests/financial-brief-snapshot.test.js` & `tests/ai-analysis-insight.test.js`**
   - 新增快照视图与抽屉结构契约测试。

## 3. 验证结果

- `npm test`：113/113 用例全部通过（含 WXSS `--bee-*` 令牌守卫、深色架构契约与简报快照测试）。
- 边界说明：本次已完成本地单元测试与静态契约校验，尚未在微信开发者工具或真机上进行人工视觉验收。
