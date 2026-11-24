# 个人账户转为账本专属账户（完整可恢复迁移）

- **变更 ID**：`asset-account-migrate-to-ledger`
- **日期**：`2026-11-24`
- **基线 Commit**：`d13bf3b`

## 1. 目标与问题边界（Problem & Boundaries）

### 需求背景
在双轨资产账户模型落地后，账户创建后归属类型锁定不可修改。若用户希望将既有的个人账户（`scope: "personal"`）转为某个账本（如家庭共享账本 B）的专属账户（`scope: "ledger"`），需要一套安全、可恢复且不破坏历史账单与多端并发一致性的迁移机制。

### 目标范围
- **支持方向**：个人账户（`scope: "personal"`） → 指定账本的专属账户（`scope: "ledger"`）。
- **权限收紧**：仅允许源账户所有者且同时为目标账本 `owner` 的用户发起；`member` / `readonly` / 非成员一律拒绝（`ONLY_OWNER_CAN_MIGRATE_ACCOUNT`）。
- **跨账本流水前置拦截**：扫描全库关联账单（`accountId` 与 `toAccountId`）；若在目标账本之外的任意账本存在历史账单，立即拒绝（`ACCOUNT_HAS_OTHER_LEDGER_RECORDS`），数据库零改动。
- **可恢复状态机**：通过 `ledgerOperations`（`fence` → `migrate_records` → `switch_account` → `complete`）分批幂等改写关联 `records`，原子删旧建新并递增双端 `assetRevision`。

### 排除边界
- 本期不支持「账本专属 → 个人账户」反向迁移。
- 迁移期间通过账户与账本栅栏阻断并发写入（`ACCOUNT_MIGRATION_IN_PROGRESS`）。

## 2. 方案决策与影响分析（Decisions & Plan）

- **Canonical Owner**：`ledgerOperations`（`type: "account-scope-migrate"`）作为迁移状态真源；`users.assetRevision` 与 `ledgers.assetRevision` 在迁移完成时同步递增。
- **Failure Semantics**：任何前置校验不通过或迁移栅栏命中均 fail-closed 拒绝，不产生半迁移状态。

## 3. 改动实施与验证证据（Execution & Verification）

### 实际改动文件
- `cloudfunctions/yueji/index.js`：注册 `"asset/accounts/migrate-to-ledger"`。
- `cloudfunctions/yueji/shared/ledger-state.js`：新增 `assertNoAccountMigration(ledger)` 并发栅栏。
- `cloudfunctions/yueji/handlers/account.handler.js`：实现 `migrateAccountToLedger`（权限收紧、全库跨账本流水前置拦截、`fence → migrate_records → switch_account → complete` 可恢复状态机），并在 `updateAccounts`/`changeAccountDeletion`/`purgeAccount` 补齐迁移栅栏校验。
- `cloudfunctions/yueji/handlers/record.handler.js`：在 `createRecord`/`updateRecord`/`deleteRecord` 事务内校验 `assertNoAccountMigration` 与源/目标账户 `migrationState` 栅栏。
- `miniprogram/pkg-record/account/edit.{js,wxml,wxss}`：在编辑个人账户态增加「转为账本专属 >」入口、`bee-sheet` 选择 owner 账本、`bee-confirm` 二次确认、执行迁移并双端失效缓存。
- `tests/asset-account-migrate-to-ledger.test.js`：新增 4 组权限、跨账本拦截、完整迁移与中断恢复/栅栏/冲突单测。

### 分层验证证据
- `node --check`（5 个改动 JS 文件）：通过，退出码 `0`。
- `npm test`：**387 / 387** 全部通过。
- **验证边界**：纯 Node 测试与语法检查通过；云函数待用户手动部署，真机/微信开发者工具联调待部署云函数后完成。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已回写 [AGENTS.md](../../../../AGENTS.md) 第 6 节个人账户转为账本专属规则。
- 新增 Ground Truth 测试：[tests/asset-account-migrate-to-ledger.test.js](../../../../tests/asset-account-migrate-to-ledger.test.js)。
