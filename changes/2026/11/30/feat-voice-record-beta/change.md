# feat-voice-record-beta：语音记账（Beta）功能落地

- **日期**：2026-11-30
- **分支**：`feat/voice-record-beta`（基于 `7740be6`）
- **交互设计稿**：`.docs/design/voice-record.html`

## 1. 目标与问题边界（Problem & Boundaries）
- **需求背景**：在「我的」页面新增「实验室 · Beta」分组及「语音记账」入口，在不引入大模型的前提下通过本地确定性规则将语音听写/口语文本拆解为单条或多条账单草稿，并在用户确认预览页校验/编辑后批量写入当前账本。
- **范围边界**：
  - Beta 首版专注 `expense`（支出）与 `income`（收入），暂不解析跨账户转账（`transfer`）。
  - 因微信小程序后台申请 `WechatSI` 插件触发类目/权限拦截（错误码 `89260`），经用户确认采用**方案 A**：移除 `WechatSI` 插件依赖，前端引导使用系统/微信输入法键盘麦克风语音听写或剪贴板粘贴，零插件依赖、不卡审核。
  - 访客只读账本（`role === "readonly"`）进入即拦截并禁止提交。

## 2. 方案决策与影响分析（Decisions & Plan）
- **前端路由与分包**：新增分包页面 `pkg-record/record/voice`（利用 `pages/mine/mine` 既有 `pkg-record` 预加载规则，不增加主包体积）；`miniprogram/app.json` 保持零插件依赖。
- **本地规则引擎**：新增纯 CommonJS 模块 `miniprogram/utils/voice-record-parser.js`，实现中文口语金额转换（避开日期数字）、多条分句切分（不误切顿号并列商品）、日期解析与同批继承、账本真实分类 + 预设关键词映射 + 缺失金额标示。
- **用户确认页双视图**：
  - 识别 1 条时渲染单条聚焦确认卡（大号金额、分类快选、支出/收入切换、日期/账户/备注）。
  - 识别 ≥2 条时渲染顶部汇总卡 + 纵向账单卡片流（支持内联修改、分类/账户半屏选择器、删除单条、删至 1 条自动切单条视图）；缺金额条目 fail-closed 拦截提交。
- **后端批量事务接口**：在 `cloudfunctions/yueji/handlers/record.handler.js` 新增 `batchCreateRecords` 并于 `cloudfunctions/yueji/index.js` 注册 `record/batch-create`（1..30 笔单事务原子写入、复核写权限与迁移锁、单次递增 `ledger.syncRevision` 及受影响 `users.assetRevision`）。
- **五维门禁**：
  - Canonical Owner：分类、账户、权限均在事务内重读账本与主集合；
  - Minimum-Sufficient：本地规则无额外第三方依赖；
  - Same-Class Coverage：覆盖单条、多条、只读、插件不可用降级、金额隐藏；
  - Failure Semantics：缺金额阻断提交，批量超时保留草稿不重复写；
  - Clean Retirement：全仓统一使用 `bee-confirm` 替代 `wx.showModal`。

## 3. 改动实施与验证证据（Execution & Verification）
- **改动文件清单**：
  - `cloudfunctions/yueji/handlers/record.handler.js`：新增 `batchCreateRecords`
  - `cloudfunctions/yueji/index.js`：注册 `record/batch-create`
  - `miniprogram/utils/voice-record-parser.js`：本地规则解析引擎
  - `miniprogram/app.json`：注册 `WechatSI` 插件与 `pkg-record/record/voice`
  - `miniprogram/pages/mine/mine.wxml` / `mine.wxss`：新增「实验室 · Beta」与「语音记账」入口
  - `miniprogram/pkg-record/record/voice.{json,wxml,wxss,js}`：语音记账输入与确认页面
  - `tests/voice-record-parser.test.js`、`tests/record-batch-create.test.js`、`tests/dark-mode-phase1.test.js`
- **本地验证证据**：
  - `npm test`：66/66 用例全部通过（`pass 66, fail 0`）。
  - `node -c` 语法检查与 `app.json` JSON 解析全部通过。
- **待真机/云端验证项**：
  - 需部署 `yueji` 云函数以使 `record/batch-create` 在云端生效。
  - 需在微信公众平台后台添加 `WechatSI` 插件并配置麦克风隐私声明后，使用真机验证长按录音识别与多条批量入账。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）
- 新增 `tests/voice-record-parser.test.js` 与 `tests/record-batch-create.test.js` 作为本地解析器与云函数批量写入的长期回归用例。
