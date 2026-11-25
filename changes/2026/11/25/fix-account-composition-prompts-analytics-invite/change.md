# fix-account-composition-prompts-analytics-invite

## 1. 目标与问题边界（Problem & Boundaries）

- **问题现象与根因**：
  1. **账户管理原生提示**：`pkg-record/account/edit.wxml` 未挂载 `<bee-loading variant="overlay" />`，导致 `callCloud("asset/accounts/migrate-to-ledger", ..., { loadingText: "转换账户归属中…" })` 降级为原生 `wx.showLoading`；`pages/account/account.js` 彻底删除账户后使用原生 `wx.showToast({ title: "账户已彻底删除", icon: "success" })`。
  2. **净资产「构成」总是空的**：`pages/account/account.js` 中 `compositionList` 仅在 `sumAssets > 0` 时计算，且按分组净额 `subtotalNum > 0` 过滤；当用户仅有负余额资产（如透支支付宝/微信）或正负资产相抵后 `sumAssets <= 0` 时，`compositionList` 为空且 `account.wxml` 无空态/说明提示，导致整块空白。参考 `D:\CRRC\BeeCount` 的 `positiveAssetCompositionType` 与 `negativeAssetBalanceHint` 口径：仅统计正余额资产仓位占比，同时展示负余额扣减说明与空态提示。
  3. **洞察页「近期支出趋势」单位 CNY**：`pages/analytics/analytics.wxml` 第 92 行仍显示 `单位: {{... || 'CNY'}}`；全面排查 `miniprogram/` 后确认无其他界面残留同类文案。
  4. **协同邀请「重新生成」按钮样式不明显**：`pages/share/invite.wxml` / `invite.wxss` 中 `.invite-generated-actions` 均分 `1fr 1fr`、`.reset-invite-btn` 为白底极细浅灰框且未绑定过期态 `reset-btn-primary`，在浅灰画布上对比度与主次区分度不足。
- **范围与排除边界**：仅涉及前端页面、样式与新建通用 `bee-toast` 组件，不改动后端云函数接口与数据结构。

## 2. 方案决策与影响分析（Decisions & Plan）

- 新增轻量品牌提示组件 `miniprogram/components/bee-toast/`（注册于 `app.json`），支持亮暗主题与 `appearanceStyle` 透传；`account.js` 新增 `showBrandToast`（含 `onUnload` 定时器清理与 `pendingAssetToast` 跨页消费），替换账户状态操作成功原生 `wx.showToast`。
- `pkg-record/account/edit.wxml` 补齐 `<bee-loading variant="overlay" />`，使转换归属自动命中 `$showLoading` 品牌遮罩；转换成功后通过 `app.globalData.pendingAssetToast` 在返回资产页后展示品牌 Toast。
- `pages/account/account.js` 改为基于正余额资产仓位 `positiveAssetsTotal` 计算 `compositionList`，同步生成 `compositionNote` 与 `compositionEmptyHint`；`account.wxml` / `account.wxss` 增加空态与说明渲染。
- `pages/analytics/analytics.wxml` / `analytics.wxss` 移除 `.trend-unit-text`。
- `pages/share/invite.wxml` / `invite.wxss` 调整 `.invite-generated-actions` 比例为 `0.94fr 1.26fr`，将 `.reset-invite-btn` 升级为 `--bee-primary` 2rpx 品牌描边高对比次按钮，并绑定 `isExpired ? 'reset-btn-primary' : ''`。

## 3. 改动实施与验证证据（Execution & Verification）

- **改动文件清单**：
  - `miniprogram/components/bee-toast/{index.js,index.json,index.wxml,index.wxss}`
  - `miniprogram/app.json`
  - `miniprogram/pkg-record/account/{edit.wxml,edit.js}`
  - `miniprogram/pages/account/{account.js,account.wxml,account.wxss}`
  - `miniprogram/pages/analytics/{analytics.wxml,analytics.wxss}`
  - `miniprogram/pages/share/{invite.wxml,invite.wxss}`
  - `tests/ux-fixes-20261125.test.js`
- **本地验证**：运行 `npm test`（含新增 `tests/ux-fixes-20261125.test.js`），记录全量通过结果。真机与微信开发者工具视觉效果待用户在真机/模拟器确认。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 新增 `tests/ux-fixes-20261125.test.js` 覆盖负余额/正负混合/纯负债账户的资产构成计算与四项静态契约，防止后续回归。
