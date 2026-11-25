# 修复资产账户编辑页余额出现浮点无限小数问题

- **日期**：2026-11-25
- **类型**：Multi-module Bugfix（后端云函数 + 小程序前端）

## 问题现象与根因

1. **后端余额派生与反推使用浮点元加减**：
   - `cloudfunctions/yueji/handlers/account.handler.js` 中 `currentBalanceMap` 直接用 `Number(account.initialBalance || 0) + accountBalanceEffect(...)` 进行 IEEE 754 浮点累加；
   - `updateAccounts` 在 `balanceAdjusted` 时同样以浮点相减计算 `initialBalance`，导致 `initialBalance` 写入数据库时也可能携带浮点尾数误差（如 `0.30000000000000004`、`123.45000000000002`、`-1.4210854715202004e-14`）；
   - `cloudfunctions/yueji/shared/asset-accounts.js` 的 `toClientAccount` 未对 `balance`、`balanceSigned`、`initialBalance` 做整数分归整。
2. **前端编辑页直接将原始浮点转为字符串回填**：
   - 资产列表页因 `formatAmount` 使用 `toFixed(2)` 掩盖了尾数，而 `miniprogram/pkg-record/account/edit.js` 的 `applyAccount`（以及 `miniprogram/pages/account/account.js` 的 `onEditAccountModal`）直接使用 `String(Math.abs(rawBal))` 回填输入框，将浮点尾数原样暴露给用户。

## 修复内容

1. [asset-accounts.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/shared/asset-accounts.js)：新增 `toCents`、`fromCents`、`roundToCents` 整数分转换工具，并在 `signedBalance` 与 `toClientAccount` 中统一归整为精确的两位小数（避免 `-0`）。
2. [account.handler.js](file:///d:/CRRC/agy-wx-beecount/cloudfunctions/yueji/handlers/account.handler.js)：`currentBalanceMap`、`normalizeInputAccount` 及 `updateAccounts`（账本专属与个人账户双路径）改用整数分累加/反推 `initialBalance`，并清理已有历史脏尾数。
3. [edit.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/account/edit.js) 与 [account.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/account/account.js)：回填 `inputBalance` 前先按 `Math.round(rawBal * 100) / 100` 归整并处理 `-0`，兼容本地旧缓存快照。

## 验证结果

- 运行 `npm test`（`node --test tests/*.test.js`）：395 个测试全部通过（含新增 [asset-account-precision.test.js](file:///d:/CRRC/agy-wx-beecount/tests/asset-account-precision.test.js) 与 [account-edit-page.test.js](file:///d:/CRRC/agy-wx-beecount/tests/account-edit-page.test.js) 浮点回归用例）。
- 本地 Mock 测试不等同于云端与真机验证；云函数需在配置 `installPath`/`envId`/`projectPath` 后部署至 `yueji` 生效。
