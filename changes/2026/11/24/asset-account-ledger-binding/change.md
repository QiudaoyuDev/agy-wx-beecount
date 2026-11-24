# 资产账户双轨归属（个人账户 + 账本专属账户）

- **变更 ID**：`asset-account-ledger-binding`
- **日期**：`2026-11-24`
- **基线 Commit**：`37ec534`
- **设计稿**：`.docs/design/asset-account-ledger-binding.html`

## 1. 目标与问题边界（Problem & Boundaries）

### 需求背景
现有资产账户全部为用户级实体（`ownerOpenid` 归属），共享账本记账时服务端直接返回账本创建者名下的全部可交易账户，存在两大痛点：
1. **隐私隔离不足**：共享账本成员记账时会看到创建者名下所有私人账户；
2. **家庭共享资产协同缺失**：专门用于家庭储蓄的储蓄卡无法挂钩到共享账本，共享成员无法在资产页共同查看余额、趋势与流水，也无法协同管理。

### 目标范围
1. 账户支持双轨归属：
   - **个人账户（`scope: "personal"`）**：跟人走，仅本人资产页可见，默认适用于本人参与的所有账本，并支持通过 `allowedLedgerIds` 指定适用账本白名单。
   - **账本专属账户（`scope: "ledger"`, `ledgerId`）**：跟账本走，仅绑定账本可见；该账本的 `owner` 与 `member` 均可查看、记账及新增/编辑/隐藏/删除/恢复/彻底删除；`readonly` 访客仅可查看资产页、余额、趋势与流水；其他账本完全隔离。
2. 跨作用域协同与记账：
   - 本人在共享账本可使用该账本专属账户或本人允许的个人账户记账，并支持「个人账户 ↔ 账本专属账户」转账。
   - 共享成员在账单行中看到他人使用个人账户记账时，显示该账户名称（不可进入对方个人账户详情/余额）。
3. 账本删除与所有权转移生命周期联动：
   - 账本删除状态机增加清理账本专属账户步骤（幂等可恢复）。
   - 账本所有权转移时，专属账户通过 `ledgerId` 与独立 docId 自动随账本移交，并递增 `ledgers.assetRevision`。

### 排除边界
- 不支持已有账户在 `personal` 与 `ledger` 之间直接互转归属类型（防止历史流水与权限错乱）；
- 不在个人净资产总额中混算共享账本专属账户余额；
- 云函数部署由用户手动执行，本次发版仅执行前端体验版上传与代码提交推送。

## 2. 方案决策与影响分析（Decisions & Plan）

### 五维门禁核对
- **Canonical Owner**：`personal` 账户以 `ownerOpenid` + `users.assetRevision` 为事实源；`ledger` 账户以 `ledgerId` + `ledgers.assetRevision` 为事实源；账单记录显式持久化 `accountScope`/`accountOwnerOpenid`/`toAccountScope`/`toAccountOwnerOpenid`。
- **Minimum-Sufficient**：向后兼容存量 `accounts`（缺省即 `personal`、`allowedLedgerIds: null`）与存量 `records`（缺省回退旧 `ledger.ownerOpenid` 解析），零停机迁移。
- **Same-Class Coverage**：同步覆盖 `asset/accounts/*`、`asset/net-worth/trend`、`asset/records/list`、`record/*`、`ledger/delete`、`ledger/owner-transfer`、前端资产页、新建/编辑账户页、账户详情页、记账页与搜索页。
- **Failure Semantics**：`readonly` 写账本专属账户 fail-closed 返回 `PERMISSION_DENIED`；试图篡改既有账户 `scope`/`ledgerId` 返回 `INVALID_ASSET_ACCOUNT`；版本冲突返回 `ASSET_ACCOUNT_CONFLICT`。
- **Clean Retirement**：移除共享账本记账时无条件暴露创建者所有个人账户的旧耦合，同时保留旧共享账单展示与编辑 `previousId` 兼容路径。

## 3. 改动实施与验证证据（Execution & Verification）

### 实际改动文件
- **后端云函数（`cloudfunctions/yueji/`）**：
  - `shared/asset-accounts.js`：新增 `ledgerAccountDocId`、`normalizeAccountScope`、`normalizeAllowedLedgerIds`、`isAccountAllowedInLedger`、`accountMatchesRecordSide`；升级 `accountBalanceEffect`、`toClientAccount`、`getAccountForLedger`。
  - `handlers/account.handler.js`：全面支持 `scope: "ledger"` + `ledgerId`（读写鉴权 `owner/member`、`readonly` 只读、锁 `ledgers.assetRevision`）、记账合并返回本账本专属 + 本人允许的个人账户、跨作用域转账净资产趋势投影、数据库侧精准分页与汇总。
  - `handlers/record.handler.js`：持久化 `accountScope`/`accountOwnerOpenid`/`toAccountScope`/`toAccountOwnerOpenid`，事务内同步递增对应 `ledgers.assetRevision` 与 `users.assetRevision`，`attachRecordAccounts` 合并解析账本专属与个人账户名称。
  - `handlers/ledger.handler.js`：账本删除状态机新增 `accounts` 清理阶段（`records → accounts → categories → invites → ledger → complete`）；所有权转移同步递增 `ledgers.assetRevision`。
- **小程序前端（`miniprogram/`）**：
  - `pages/account/account.{js,wxml,wxss}`：共享账本下新增「个人资产 / 共享账本专属」顶部双视角切换、按角色控制写入口与缓存隔离。
  - `pkg-record/account/edit.{js,wxml,wxss}`：新增「账户归属（个人账户 vs 账本专属）」配置卡片、个人账户「全部/指定账本」多选与账本专属单选。
  - `pkg-record/account/detail.js`：支持透传 `scope: "ledger"` + `ledgerId` 拉取专属账户详情、流水与跳转设置。
  - `utils/record-editor-core.js`、`pages/record/editor.{wxml,wxss}`：透传并提交 `accountScope`/`toAccountScope`，选卡弹窗标注「共享专属」标签，保存后双端失效资产缓存。
- **测试与设计稿**：
  - `tests/asset-account-ledger-binding.test.js`：新增双轨归属、权限矩阵、白名单隔离、跨作用域转账与账本删除清理自动化测试。
  - `.docs/design/asset-account-ledger-binding.html`：交互设计稿（已忽略目录）。

### 分层验证证据
- `node --check`（全部 8 个改动 JS 文件）：通过，退出码 `0`。
- `npm test`：383/383 全部通过（含 3 组新增双轨资产账户测试与分包体积检查）。
- **验证边界**：纯 Node 自动化测试与语法检查通过；云函数由用户手动部署，微信开发者工具编译、云端联调与真机双账号实测待用户部署云函数后完成。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已回写 [AGENTS.md](../../../../AGENTS.md) 第 6 节资产账户双轨归属契约。
- 新增 Ground Truth 测试：[tests/asset-account-ledger-binding.test.js](../../../../tests/asset-account-ledger-binding.test.js)。
