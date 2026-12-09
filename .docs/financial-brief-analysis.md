# 洞察页「财务简报」深度分析

> [!NOTE]
> 依据：当前工作区源码 + 本地 `node --test tests/financial-brief-snapshot.test.js tests/ai-analysis-insight.test.js`（17/17 通过）。**未验证**：真实 Gemini 调用、开发者工具编译、云端联调、真机。

## 1. 一句话结论

当前实现本质上是**“确定性规则引擎 + 模型做 ID 排序”**：所有数字、文案、建议都由云函数规则生成，Gemini 只能从候选里挑 ≤3 条发现、≤2 条建议的 ID。工程上的安全与一致性（权限复核、revision 栅栏、租约、快照落库、隐私阻断）做得很扎实；但**产品价值偏弱**：AI 自由度很小、没有正向发现、标题平淡、“需要更新”过于频繁、三个视角各算一份。

## 2. 架构与数据流

```mermaid
sequenceDiagram
  participant P as analytics 页
  participant F as yueji 云函数
  participant S as financial-brief-store
  participant A as analysis.handler
  participant G as Gemini
  participant D as aiInsights

  P->>F: ai/analysis/insight/get (ledgerId, mode, anchor, type)
  F->>D: 按 sha256(ledgerId,mode,anchor,type) 读
  F-->>P: insight(含 isStale) / canGenerate / generating
  P->>F: ai/analysis/insight (force = 已有简报)
  F->>S: generate()
  S->>D: 事务: 复核角色+revision, 写 25s 租约
  S->>A: loadFinancialBriefSnapshot (12s 分页截止)
  A-->>S: 八类指标快照 + syncRevision
  S->>S: buildBriefCandidates (规则候选)
  S->>G: 仅候选 ID/label/数值 (recordCount≥5 且剩余>1s)
  G-->>S: findingIds / actionIds
  S->>S: resolveBrief 校验, 失败回退 rules
  S->>D: 事务: 复核 token/角色/revision 后整体覆盖
  S-->>P: 简报 + evidenceSnapshot
```

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 路由/鉴权 | [ai.handler.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/handlers/ai.handler.js#L421-L468) | get 读权限 / generate 仅 owner、member |
| 周期口径 | [financial-brief-snapshot.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/financial-brief-snapshot.js#L25-L56) | 北京时间截至日、完整期 / 已过期 / 同期对比区间 |
| 指标 | [financial-brief-metrics.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/financial-brief-metrics.js#L55-L201) | 现金流、归因、消费行为、预算、收入稳定、家庭、趋势、数据质量 |
| 候选/选择 | [financial-brief-evidence.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/financial-brief-evidence.js) | 规则候选 + 模型输出校验 |
| 持久化 | [financial-brief-store.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/financial-brief-store.js#L44-L113) | 租约、缓存复用、过期判定、原子保存 |
| 数据读取 | [analysis.handler.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/handlers/analysis.handler.js#L931-L965) | 分页全量读取 + 前后 revision 栅栏 |
| 模型 | [gemini-client.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/gemini-client.js#L413-L434) | 只发 ID、优先级、标签和数值 |
| 前端 | [analytics.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/analytics/analytics.js#L1917-L2041)、[analytics.wxml](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxml#L150-L226)、[financial-brief-view.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/utils/financial-brief-view.js) | 卡片状态机、半屏详情八个分区、证据跳转 |

## 3. 设计亮点（应保留）

- **事实不由模型生成**：模型只回 ID；`resolveBrief` 校验键集、数量、去重、证据存在，并强制保留全部 priority 0（缺口、空数据、账户/家庭数据质量、超支）。任何异常都回退规则，“AI 编数字”这条路在结构上被堵死。
- **数据最小化**：发给模型的只有 `findingId/priority/label/tone` 和数值，不含分类名、账户名、成员、备注。
- **一致性栅栏**：读取前后两次 revision 校验 + 两个事务内重新读账本复核角色、删除/迁移状态和 revision；租约 token 防止旧任务覆盖新结果；失败时只释放自己的租约，旧简报不被破坏。
- **口径严谨**：整数分、左闭右开区间、未来日期账单单独列出不计入、当期与上期按“同天数”对比、历史月份不拿现行预算冒充。
- **前端防串**：requestId + cacheKey + `_hidden` + 隐私模式多重守卫；详情全部基于保存的快照，不和实时金额拼接。

## 4. 问题与风险（按影响排序）

### P1 · 产品价值

1. **AI 几乎没有决策空间**。候选已按优先级排序，规则回退就是“前 3 条”；priority 0 又必须全部入选。当 priority 0 ≥ 3 条时模型零自由度。用户看到的“AI 证据选择 / 基础分析”标签，实际区别很小，却要多付出最长约 15 秒延迟和一次模型调用。
2. **没有正向发现**。候选里 `tone` 只有 `neutral` / `warning`，前端准备的 `positive → 健康` 永远用不到（[analytics.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/analytics/analytics.js#L80-L84)）。储蓄率健康、支出下降、预算宽裕都不会进入简报，整体基调偏“挑毛病”。
3. **标题平淡**：`headline = selected[0].detail`，`summary` 是各条拼接。账目健康时标题常常就是“截至统计日，已记录支出¥xxxx.xx”，与上方总览卡重复，金额也没有千分位。
4. **建议与发现可能脱节**：`actionIds` 不要求对应已选 finding，可能出现“核对大额支出”但卡片里没有大额发现。

### P1 · “需要更新”过于频繁

- `stale()` 条件之一是 `asOf !== period.asOf`（[store](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/financial-brief-store.js#L19-L23)）。当月 / 当年的 `asOf = 今天`，所以**每天都会变成“需要更新”**，即使没记新账。
- `syncRevision` 是账本级版本：只要改了任何一笔（哪怕是别的月份），**这个账本所有周期的简报都会过期**；共享账本里成员频繁记账，生成过程中也更容易命中 `ANALYSIS_SNAPSHOT_CHANGED` 而失败。
- 反过来，简报没过期时点刷新：超过 30 秒冷却就会重新生成，结果与原来相同（可以比对 `inputFingerprint` 直接复用，但现在没有这么做），白白多一次模型调用。

### P2 · 三个视角重复计算

`identity` 把 `type`（income / expense / balance）放进文档 ID，每个视角各存一份完整的 `evidenceSnapshot`（同一份八类指标）。用户切换「支出/收入/结余」时会再次看到“生成简报”，存储和计算都是三倍，差别只在候选筛选。

### P2 · 错误文案不准

[formatAiBriefErrorMessage](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/analytics/analytics.js#L48-L58)：

| code | 实际含义 | 当前文案 |
| --- | --- | --- |
| `INVALID_INSIGHT_INPUT` | `type` 不合法 | “当前周期暂无收支数据”（误导；空数据实际能生成） |
| `BRIEF_STATISTICS_TIMEOUT` | 大账本「全部」模式 12 秒内读不完 | “服务暂不可用，请联系管理员” |
| `BRIEF_GENERATION_EXPIRED` / `INVALID_ANALYSIS_RANGE` / `BRIEF_SNAPSHOT_TOO_LARGE` | 租约过期 / 未来周期 / 快照过大 | 同上兜底文案 |

### P2 · 超时与规模

- 预算链：快照读取 12 秒 → 总计 15 秒内调模型 → 两个事务 + 用户昵称查询；云函数 `timeout: 20`，前端 `timeoutMs: 20000`，余量很小。前端超时不会取消云端，好在租约和读取逻辑能兜住，最终会通过轮询看到结果。
- 「全部」模式没有日期过滤，会分页读完整个账本，老用户最容易触发 `BRIEF_STATISTICS_TIMEOUT`。

### P3 · 返回内容与隐私边界

`publicBrief` 把完整的 `evidenceSnapshot` 返回给客户端（包括 readonly 访客），其中有 `family.payers/incomeOwners` 的 openid 键、`memberLabels`（openid + 昵称）、账户键里的 `accountOwnerOpenid`、大额记录 `_id`。展示需要这些数据，但建议和成员页现有的暴露口径对一下，确认 readonly 是否应当看到成员级付款/收入分布。

### P3 · 前端细节

- `applyAnalysis` 每次都会 `setData({ aiBriefLoading: false })`，再调用 `loadPersistedAiBrief`（这会递增 reqId）。如果生成过程中触发下拉刷新或页面重新加载，在途的生成结果会被丢弃，之后靠 `generating` 每 2.5 秒轮询恢复，详情抽屉也不会再自动弹出。
- 轮询没有最大次数，依赖 25 秒租约自然到期才停止。
- 当月最后一天时，`tomorrow` 已经是下月 1 日，趋势里的“完整月”会把当月算进去（边界口径）。

## 5. 改进建议

| 优先级 | 建议 | 涉及 |
| --- | --- | --- |
| 高 | 增加正向候选（储蓄率 ≥ 阈值、支出同比下降、预算正常且有余量），使用 `positive` tone | evidence |
| 高 | 当期简报不再因为 `asOf` 每天变化就过期：只有 `inputFingerprint` 变化才算“需要更新”；没变化时刷新直接返回原简报 | store、前端刷新按钮 |
| 高 | 先决定 AI 定位：①放开约束，让模型基于证据写 1 句受约束的标题 / 总结（数字必须回填校验）；或 ②去掉模型调用，改叫“智能复盘”，省掉延迟和成本 | gemini-client、evidence |
| 中 | 每个周期存一份快照，三个视角共用，只按 type 生成发现 | store `identity` |
| 中 | 补齐错误码文案；修正 `INVALID_INSIGHT_INPUT` 的含义 | analytics.js |
| 中 | revision 粒度：按记录日期所在月份维护脏标记，或对比快照指纹，避免改一笔账就让所有周期过期 | ledger / record 写入 |
| 低 | 「全部」模式改用预聚合或限制年份范围；金额加千分位；`actionIds` 必须对应已选 finding | 多处 |
| 低 | 评估 readonly 访客拿到的成员级数据，必要时在 `publicBrief` 中按角色裁剪 | store |

> [!IMPORTANT]
> 以上涉及 `cloudfunctions/yueji/` 的改动按项目规范属于“需求开发”，需要在 `changes/` 建记录；改动布局（如合并三个视角、调整卡片）需要先出 HTML 设计稿。
