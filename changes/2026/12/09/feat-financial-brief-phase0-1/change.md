# 财务简报阶段 0 + 阶段 1 全面升级

## 1. 目标与问题边界（Problem & Boundaries）

依据竞品调研与优化方案（`financial-brief-competitive-plan.md`），本批次落地阶段 0（修补）与阶段 1（叙述升级完整版）：
- 解决当期简报每日因 `asOf` 变化误标“需要更新”、错误码文案不准、缺少隐私向用户说明的问题。
- 解决 AI 仅挑 ID 导致表达单一、缺乏正向发现、缺少周期支出/基线异常/日均可花三类高价值指标、三视角重复计算及缺乏语气偏好的问题。
- 严格保留原有工程边界：不让模型直接生成数字或看到分类名/账户名/成员身份/备注；所有叙述通过占位符校验器拦截，失败回退确定性规则模板。

## 2. 方案决策与影响分析（Decisions & Plan）

- **指纹过期与无变化复用**（`financial-brief-store.js`）：`METRIC_VERSION` 与 `PROMPT_VERSION` 升至 `2`。`stale()` 不再比较 `asOf`；`computeInputFingerprint(snapshot, tone)` 剥离随自然日漂移的字段（`asOf`、`periodRange.end`、`days`、`syncRevision`、`safeDaily`、`budget.progress`/`remainingDailyCents`/`projectedCents`、`cashflow.daily*`）。当 `syncRevision` 变更但本期业务指纹未变时，刷新直接复用原简报并仅更新快照/版本，不重新调用模型。
- **三视角合并**（`financial-brief-store.js`、`ai.handler.js`、`analytics.js`）：`aiInsights` 文档 ID 统一按 `[ledgerId, mode, anchor, "all"]` 生成；`defaultLoadInsight` 兼容回查旧单视角文档并标为 `isStale`。前端 `getAiBriefCacheKey()` 去除 `type` 后缀，切换「支出/收入/结余」仅重排 `highlights` 中对应 `dimension` 的顺序，不重复拉取或生成。
- **确定性指标扩展**（`financial-brief-metrics.js`、`financial-brief-view.js`）：新增 `streak`（连续记账天数）、`recurring`（近 3 个月同分类金额差 ≤ 5% 的周期支出）、`anomalies`（月模式下 > 近 6 完整月中位数 × 1.5 且差额 ≥ ¥100 的异常分类）、`safeDaily`（预算口径或近 3 月中位支出推算的剩余每日可花），并在半屏详情抽屉对应维度展示。
- **正向证据与占位符叙述**（`financial-brief-evidence.js`、`gemini-client.js`）：新增 `cashflow.positive`、`expense.down`、`budget.healthy`、`streak.record`（`tone: "positive"`）及 `anomaly.category`、`recurring.detected`、`forecast.safeDaily`。Gemini 接收匿名指标与可用 `{{...}}` 占位符名，输出 `headline`（4~28字）与 `summary`（8~90字）；`renderAndValidateNarrative` 禁止裸数字/金额/百分比符号、禁止未选发现占位符、禁止投资/借贷/侮辱词、禁止共享账本 `sharp` 语气针对成员，任意不通过回退规则模板。
- **简报语气偏好**（`appearance.handler.js`、`appearance.js`、`personalize.wxml`、`appearance-page.js`）：新增 `briefTone`（`gentle` / `concise` / `sharp`）并接入外观云同步白名单，在个性化设置页提供底部选择抽屉。
- **前端错误码与隐私说明**（`analytics.js`、`analytics.wxml`、`analytics.wxss`）：补齐 `INVALID_INSIGHT_INPUT`、`INVALID_ANALYSIS_RANGE`、`INVALID_ANALYSIS_AMOUNT`、`BRIEF_STATISTICS_TIMEOUT`、`BRIEF_GENERATION_EXPIRED`、`BRIEF_SNAPSHOT_TOO_LARGE` 文案，并在详情抽屉底部增加隐私说明。

## 3. 改动实施与验证证据（Execution & Verification）

- 云函数端：`cloudfunctions/yueji/shared/financial-brief-metrics.js`、`financial-brief-evidence.js`、`gemini-client.js`、`financial-brief-store.js`、`cloudfunctions/yueji/handlers/ai.handler.js`、`appearance.handler.js`。
- 小程序端：`miniprogram/utils/appearance.js`、`miniprogram/utils/financial-brief-view.js`、`miniprogram/pkg-settings/settings/appearance-page.js`、`personalize.wxml`、`personalize.wxss`、`miniprogram/pages/analytics/analytics.js`、`analytics.wxml`、`analytics.wxss`。
- 单元测试：`tests/financial-brief-snapshot.test.js`、`tests/ai-analysis-insight.test.js`。
- 本地验证：
  - 12 个修改的 `.js` 文件全部通过 `node --check`。
  - `npm test` 全量 117 项用例通过、0 失败。
  - **未验证**：微信开发者工具编译、真实 Gemini API 占位符生成调用、云数据库事务与真机验收。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已同步更新 `AGENTS.md` 第 4 节“AI 财务简报”与“主题、皮肤、动效”相关持久契约。
- 回滚策略：无数据库表结构或迁移变更；若需回退，恢复上述云函数与小程序文件并重新部署 `yueji` 云函数即可（旧版单视角文档仍被 `defaultLoadInsight` 兼容读取）。
