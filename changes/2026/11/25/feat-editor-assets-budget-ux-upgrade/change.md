# 变更记录：记账、资产与预算管理体验与 UI 升级（feat-editor-assets-budget-ux-upgrade）

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景与用户场景**：
  1. **记账页**：真机界面顶部存在「选择支出分类，开始记录」冗余提示语，顶栏右侧 `Grid2x2` 分类管理图标位置容易与「支出 / 收入 / 转账」Tab 产生视觉混淆，且顶栏 Tab 视觉层次较散。
  2. **资产页**：当前共享账本下顶部强制拆分「个人资产 / xxx·共享」双 Tab，无法直观看到个人资产 + 当前共享账本的整体净资产汇总；列表标题为「我的账户列表」，且负余额账户显示「透支」标签，缺少清晰的「个人 / 共享」归属标识。
  3. **预算管理页**：顶部灰底分段框 + 阴影日期胶囊 + 灰底账本胶囊三层堆叠、总预算卡片内嵌绿底圆点胶囊和灰底“卡中卡”指标条，整体呈现较重模板感/AI 味。
- **边界定义**：
  - **In-scope**：
    - `.docs/design/editor-assets-budget-ui-upgrade.html` 三屏可交互 HTML 设计稿。
    - `miniprogram/pages/record/editor.wxml` & `editor.wxss`（同步复用至 `pkg-record/record/editor.*`）。
    - `cloudfunctions/yueji/handlers/account.handler.js` 新增 `scope: "combined"` 后端聚合与趋势计算，保持既有 `personal`/`ledger`/`forTransactions` 兼容。
    - `miniprogram/pages/account/account.wxml` / `account.js` / `account.wxss` 合并展示、标题统一为「账户列表」、用「个人 / 共享」徽标替换「透支」提示，并确保单账户写操作按自身 `scope` 与 `revision` 精确路由。
    - `miniprogram/pkg-ledger/budget/budget.wxml` & `budget.wxss` Tab 栏与整体页面去 AI 味重构。
  - **Out-of-scope**：不修改 `budget.js` 后端聚合算法与弹窗业务逻辑；不修改 `pkg-record/account/edit` 新增/编辑二级页的归属选择器；不执行微信开发者工具上传或未授权的线上数据库操作。

## 2. 方案决策与影响分析（Decisions & Plan）

- **设计方案**：
  1. **记账页**：顶栏改为 `var(--bee-soft)` 紧凑分段胶囊 + 激活纯白浮片 + 语义圆点，右侧对称留白；删除 `.category-prompt-bar`；在分类网格底部新增 `.category-manage-footer` 触发 `openCategoryManagement`。
  2. **资产合并视图**：后端 `getAccounts` 与 `getNetWorthTrend` 支持 `scope: "combined"`（返回个人账户 + 当前共享账本专属账户，趋势计算使用 `${scope}:${id}` 复合键避免 `id` 碰撞并使跨作用域内部转账净效应为 0）。前端移除双 Tab，保留 `personalRevision` 与 `ledgerRevision`，所有跳转与写操作（编辑/保存/隐藏/取消隐藏/删除/恢复/彻底删除）均通过 `getAccountScopeContext(account)` 严格隔离提交到对应 `scope` 与 `expectedRevision`（fail-closed）。
  3. **预算管理页**：按 `unslop` 原则去除三层气泡堆叠、状态圆点胶囊和灰底卡中卡，采用纯白通栏 Underline Tab、无框日期/账本上下文、细分割线三列指标与 `8rpx` 纤细分类进度条。
- **影响面清单**：
  - 前端：`miniprogram/pages/record/editor.{wxml,wxss}`、`miniprogram/pages/account/account.{wxml,js,wxss}`、`miniprogram/pkg-ledger/budget/budget.{wxml,wxss}`。
  - 云函数：`cloudfunctions/yueji/handlers/account.handler.js`。
  - 测试：`tests/record-editor-back.test.js`、`tests/editor-assets-budget-upgrade.test.js`。
- **关键权衡**：在后端新增 `scope: "combined"` 而非前端请求两次再拼接，确保账户余额与历史 180 天净资产走势属于同一权威计算口径，并正确抵消个人与共享账本之间的内部转账。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际改动清单**：
  - 设计稿：`.docs/design/editor-assets-budget-ui-upgrade.html`
  - 记账页：`miniprogram/pages/record/editor.wxml`、`miniprogram/pages/record/editor.wxss`
  - 资产页与云函数：`cloudfunctions/yueji/handlers/account.handler.js`、`miniprogram/pages/account/account.wxml`、`miniprogram/pages/account/account.js`、`miniprogram/pages/account/account.wxss`
  - 预算页：`miniprogram/pkg-ledger/budget/budget.wxml`、`miniprogram/pkg-ledger/budget/budget.wxss`
- **分层验证证据**：
  - `npm test`（`node --test tests/*.test.js`）：399 项全部通过（0 失败，耗时 ~2.82s），含新增 `tests/editor-assets-budget-upgrade.test.js`。
  - `node --check miniprogram/pages/account/account.js` 与 `node --check cloudfunctions/yueji/handlers/account.handler.js`：退出码 0。
  - `node tools/account-assets-template-parse.mjs` 分别校验 `editor.wxml`、`account.wxml`、`budget.wxml`：均输出 `No duplicate attributes in WXML tags.`。
  - **未执行层级**：微信开发者工具真机编译与云端联调（当前环境缺少 `installPath` / `envId` / `projectPath` 环境变量，未部署云函数）。
- **回滚与兼容方案**：后端 `scope: "combined"` 为纯增量分支，不影响 `personal` / `ledger` / `forTransactions` 旧调用；前端回退仅需还原对应 WXML/WXSS/JS 文件。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：已同步更新 `AGENTS.md` 第 4 节（记账页顶栏分段胶囊与分类管理入口位于分类网格底部）与第 6 节（资产页在共享账本下汇总个人 + 当前账本专属资产并展示「个人 / 共享」归属标识）。
- **Harness 评测与用例映射**：`tests/editor-assets-budget-upgrade.test.js`、`tests/record-editor-back.test.js`、`tests/account-overview.test.js`、`tests/budget-redesign.test.js`。
