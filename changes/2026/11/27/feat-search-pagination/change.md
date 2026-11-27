# 账单搜索按需分页

## 1. 目标与问题边界（Problem & Boundaries）

搜索页目前自动读取最多 40 页并在客户端筛选，首屏等待和数据传输随账单数量增长。目标为服务端筛选、完整汇总和每次最多 50 条的按需分页，范围仅限账单搜索。

## 2. 方案决策与影响分析（Decisions & Plan）

新增搜索专用接口，首屏返回统一筛选条件下的总数、收支及第一页，后续使用游标与账本版本续页。保留现有关键词、分类、账户及转账筛选语义，变更筛选或账本数据后重置游标。交互设计稿为 `.docs/design/search-pagination.html`，基线 `bd6b461`。服务端筛选与统计须完全同条件，失败不显示完整结果。旧 `record/list` 和其他页面调用保留，便于回滚。

## 3. 改动实施与验证证据（Execution & Verification）

云函数新增 `record/search` 和独立 handler。首屏返回总数、收支、最多 50 条记录及账本版本，续页传入 `cursor` 和 `expectedRevision`，不重复查询统计。搜索页已接入该路由，筛选后重读首屏，触底加载续页，网络失败支持重试，旧请求和版本冲突不会覆盖新查询。`node --test tests/record-search-handler.test.js` 3 项通过，`npm test` 43 项通过；临时本地聚合表达式检查覆盖账户改名、转账、旧名称回退、金额和分类，但不能代替云数据库验证。`node --check` 通过。用户表示云函数已自行部署；当前任务未修改云函数或执行部署。原始 `$toString` 等聚合表达式、lookup 能力、性能及索引尚需云端验证；账户名称变化不一定修改账本 syncRevision，分页期间账户改名的快照一致性仍需验证和处理。工作区原有首页样式改动的 `git diff --check` 报告尾随空格，未作修改。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

聚焦测试 `tests/record-search-handler.test.js` 与 `tests/search-pagination-page.test.js` 覆盖首屏统计、续页、筛选、旧响应、网络重试、删除与版本冲突。已更新 `AGENTS.md` 搜索分页描述。用户报告云函数已部署；未在微信开发者工具、云端或真机验证客户端。
