# <简短标题：如 修复账户流水触底分页快照冲突问题>

## 1. 目标与问题边界（Problem & Boundaries）

- **问题现象 / 需求背景**：
  - [如果是 Bug] 触发条件、复现步骤、异常表现（如页面白屏、静默覆盖、数据不一致）。
  - [如果是 Feature] 用户价值、触发入口、业务目标与预期行为。
- **根因分析（Root Cause）**：
  - [如果是 Bug] 源码级原因分析（如代次版本未递增、异步竞态回调覆盖最新状态、缓存未联动失效等）。
  - [如果是 Feature] 当前既有能力的缺失或架构限制。
- **变更边界**：
  - **In-scope**：本次任务必须修改的核心范围（页面、组件、云函数等）。
  - **Out-of-scope**：明确排除的相关逻辑（保持稳定，不在本次改动中蔓延）。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  - 核心设计思路、时序图/状态流转逻辑；
  - 边界与失败语义（Fail-Closed 错误码、超时/离线处理、版本冲突重试策略）。
- **跨模块影响清单**：
  - 客户端页面/组件：`miniprogram/...`
  - 云函数路由/Action：`cloudfunctions/yueji/...`
  - 集合与索引：如 `users`, `records`, `accounts`
  - 联动状态/缓存：如 `revision`, `invalidateDashboardCache`, `appearance`
- **五维门禁检查**：
  - **Canonical Owner**：持久真源位置确认；
  - **Minimum-Sufficient**：是否为最简充分设计，避免过度抽象；
  - **Same-Class Coverage**：同类问题是否全量覆盖；
  - **Failure Semantics**：故障时是否安全阻断与提示；
  - **Clean Retirement**：废弃逻辑与旧字段是否同步清理。
- **方案权衡与决策**：
  - 为何采用当前方案，放弃的备选方案及其原因。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点**：
  - 模块 1：修改路径与具体改动说明
  - 模块 2：修改路径与具体改动说明
- **分层验证证据**：
  - **单元测试**：运行命令（如 `npm test` 或 `node --test tests/<focus>.test.js`）及实际通过断言、耗时证据；
  - **语法/静态检查**：`node --check <file>` 或模板检查工具输出；
  - **环境与边界说明**：区分本地 Mock 测试事实与未验证项（如微信真机环境、线上部署）。
- **回滚与兼容方案**：
  - 发生故障时的回滚步骤；新旧版本共存时的兼容保障。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：
  - 是否更新了 `AGENTS.md`（如新增已知边界、代码地图更新）；
  - 是否更新了 `spec/` 文档（如设计令牌、架构规范）。
- **Harness 评测与测试沉淀**：
  - 本次新增/完善的测试文件路径（如 `tests/<new-feature>.test.js`）；
  - 关键断言覆盖的边界场景，为未来 Harness 自动化回归评测提供 Ground Truth 映射。
