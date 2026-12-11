# AGENTS.md — 蜜记账本（BeeCount）项目协作指南

> **蜜记账本**是一款轻快温暖的个人与家庭记账小程序。支持多人共享账本、账户净资产管理、智能分类与预算洞察。像小蜜蜂采蜜般积攒点滴财富，界面纯净无干扰，3秒轻松随手记，让每笔收支清晰明了，见账心悦。

适用于本仓库内的代码分析、开发、测试与文档维护。本文依据当前源码、配置及本地测试梳理；描述“现状”的内容不代表已经完成真机、云端或生产验证。修改相关实现时同步维护本文，避免把历史问题永久当成约定。

## 0. 规范体系与工程工作流（`spec/`）

本项目在 [spec/](<spec/README.md>) 目录维护工程协作与 UI 设计规范，与本文共同作为开发与评审基准：

- **工程工作流与评审规范**：[spec/engineering-workflow.md](<spec/engineering-workflow.md>)
  - **任务分级分流与变更归档**：边界内常规单文件极简微调直接做最小范围实现与测试；当涉及**需求开发（Feature）**或**多模块代码 Bug 定位与修复（Multi-module Bugfix）**时，必须在 [changes/](<changes/README.md>) 目录下按时间创建独立记录（`changes/YYYY/MM/DD/<change-id>/change.md`），结构化记录问题现象/根因、设计决策与跨模块影响面、改动实施与分层验证、持久事实回写与自动化 Harness 评测支撑，方便全流程追溯与沉淀 Ground Truth。
  - **工程评审五维门禁**：编码与验收前核对 **Canonical Owner（唯一事实源）**、**Minimum-Sufficient（最小充分设计）**、**Same-Class Coverage（同类面覆盖）**、**Failure Semantics（fail-closed 失败语义）** 与 **Clean Retirement（干净退场）**。
  - **UI 先出稿门禁**：涉及新页面、布局重组、入口移动及重要交互变化时，先使用 [beecount-ui-design](<.agents/skills/beecount-ui-design/SKILL.md>) Skill 在 `.docs/design/<feature>.html`（已忽略目录）制作可交互 HTML 设计稿并附小程序实现验收点，确认后再落原生代码。
  - **分层验证与事实回写**：明确区分本地 `node:test`、语法/模板检查、微信开发者工具编译、云端联调与真机验证；任务结束时将变更的持久事实回写到本文或 `spec/` 对应文档。未经明确授权不执行 `git commit`、`git push` 或线上数据操作；涉及 `cloudfunctions/yueji/` 代码变动时，按本文第 2 节与 [spec/release-workflow.md](<spec/release-workflow.md>) 自动调用根目录 [uploadCloudFunction.sh](<uploadCloudFunction.sh>) 部署云函数。
- **发版与部署规范**：[spec/release-workflow.md](<spec/release-workflow.md>) 与 [beecount-release](<.agents/skills/beecount-release/SKILL.md>) Skill。仅在用户明确指示“发版 / 上线 / 上传体验版”时执行根目录 `uploadMiniProgram` 脚本（未指定版本号时基于 `about.js` 自动递增修订号如 `0.0.3` → `0.0.4`，未指定说明时汇总本次功能改动或未提交代码改动；用户指定版本号或说明时如 `0.0.1`、`“ui进行了升级”` 优先采用指定值）；当任务或发版涉及 `cloudfunctions/yueji/` 代码变动时，自动调用根目录 [uploadCloudFunction.sh](<uploadCloudFunction.sh>) 部署 `yueji` 云函数。
- **UI 与交互设计规范**：[spec/ui-design-spec.md](<spec/ui-design-spec.md>) 与 [brand-spec.md](<brand-spec.md>)（规定 `--bee-*` 语义令牌、皮肤与 `appearanceStyle` 透传、`bee-*` 状态/弹窗组件边界、安全区避让、金额隐私掩码与分包约束）。

## 1. 先遵守这些边界

- **这是原生微信小程序 + 微信云开发项目**，不是 React/Vue/Web 应用。不要引入 DOM、Web 路由、浏览器存储或新的前端构建体系来解决原生页面问题。
- 开始前查看 `git status --short` 与相关 diff。工作区可能已有用户或其他代理的修改、删除和未跟踪文件；不得覆盖、回滚、清理、格式化无关变更，不擅自暂存或提交。
- 先读实现和测试，再改代码；不要把 README、设计稿、实施方案或代码注释当成已实现的证据。发现差异时区分“当前事实 / 目标规则 / 待验证风险”。
- 默认做最小范围变更。涉及账本权限、金额算法、账户归属、导入状态机或云端数据结构时，先说明联动范围与兼容方案；不要顺手重写大型 handler。
- 线上数据修复、集合/索引/安全规则调整、批量迁移、云文件删除属于高影响操作，必须取得明确授权。云函数 `cloudfunctions/yueji/` 代码发生变动时，已预授权调用根目录 [uploadCloudFunction.sh](<uploadCloudFunction.sh>) 自动部署（须先确认 `installPath`/`envId`/`projectPath` 环境变量就绪，缺失时提示用户补充，不得硬编码真实 `envId`）。
- 不复制实际 AppID、云环境 ID、OpenID、邀请码、用户资料、账单或凭证到文档、测试样本及日志。使用合成数据与占位符。

## 2. 技术栈与启动方式

### 项目事实

- 客户端采用 JavaScript/CommonJS、WXML、WXSS、JSON，页面使用 `Page`，组件使用 `Component`。
- [project.config.json](<project.config.json>) 指定 `miniprogramRoot: miniprogram/`、`cloudfunctionRoot: cloudfunctions/`、`compileType: miniprogram`，记录的基础库版本为 `3.3.4`。这不是所有真机均兼容的证明。
- [根 package.json](<package.json>) 没有应用依赖，只提供 `test` 脚本；没有现成的 `dev`、`build`、`lint`、`typecheck` 脚本，不要虚构命令。
- 后端只有一个统一云函数 `yueji`。[云函数 package.json](<cloudfunctions/yueji/package.json>) 依赖 `wx-server-sdk ~2.4.0` 与 `xlsx ^0.18.5`，依赖安装与根目录测试是两回事。

### 本地开发

1. 用微信开发者工具导入仓库根目录，使用具备权限的小程序身份和云环境，核对项目配置及云开发绑定。
2. 客户端 `wx.cloud.init` 没有硬编码环境；后端使用 `cloud.DYNAMIC_CURRENT_ENV`。排查环境问题时核对实际绑定，不要随意把生产环境写入源码。
3. 需要验证云端时，在授权环境安装云函数依赖并部署，再进行联调；纯 Node 测试无需先安装云函数依赖。
4. [uploadCloudFunction.sh](<uploadCloudFunction.sh>) 通过微信开发者工具 CLI 部署 `yueji` 云函数并云端安装依赖（`--r`），依赖 `installPath`、`envId`、`projectPath` 三个外部环境变量；涉及云函数代码变动时自动调用，调用前需核对环境变量就绪，不得把真实 `envId` 写入源码或文档。
5. [云函数 config.json](<cloudfunctions/yueji/config.json>) 当前 `timeout: 20`；[README.md](<README.md>) 中的 10 秒描述已落后于配置。前端登录的 `timeoutMs: 10000` 是另一层超时，不能混为一谈。

### 发版、体验版上传与云函数自动部署

- **小程序发版 / 体验版上传**：仓库根目录提供 [uploadMiniProgram.ps1](<uploadMiniProgram.ps1>)（PowerShell）、[uploadMiniProgram.cmd](<uploadMiniProgram.cmd>)（CMD）与 [uploadMiniProgram.sh](<uploadMiniProgram.sh>)（Bash），用于同步 `miniprogram/pkg-settings/settings/about.js`（`version`）与 `miniprogram/pages/mine/mine.js`（`appVersion`）、调用微信开发者工具 CLI 上传体验版，并对版本文件执行 `git add` / `git commit` / `git push`。
- 当用户在某阶段代码开发完成后明确提出“发版”或“将功能上线”时，按 [spec/release-workflow.md](<spec/release-workflow.md>) 与 [beecount-release](<.agents/skills/beecount-release/SKILL.md>) Skill 执行对应平台的 `uploadMiniProgram` 脚本：
  - **版本号**：用户指定则使用指定值（须符合 `^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$`）；未指定则读取 `about.js` 当前版本并自动将修订号加 1（如 `0.0.3` → `0.0.4`）。
  - **版本说明**：用户指定则原样采用（例如 `0.0.1` + `“ui进行了升级”`）；未指定则依据本次开发的功能说明或本批次未提交代码改动自动汇总简洁中文说明。
- **云函数变动自动部署**：当本次开发或发版批次涉及 `cloudfunctions/yueji/` 目录下的代码变动时，完成本地语法/单元测试校验后，**自动调用根目录 [uploadCloudFunction.sh](<uploadCloudFunction.sh>) 部署 `yueji` 云函数**（需提供 `installPath`、`envId`、`projectPath` 环境变量；若环境中尚未配置 `envId` 等必填变量，须向用户索取或提示配置后再执行，禁止猜测或将真实 `envId` 写入源码/文档）。发版时如同时改动了云函数与小程序前端，先完成云函数自动部署，再执行 `uploadMiniProgram` 上传体验版，并在回报中分别列出云函数部署与体验版上传的实际命令及退出状态。
- **操作边界**：执行 `uploadMiniProgram` 前先查 `git status --short` 避免误提交其他已暂存文件；体验版上传与云函数部署均**不等同于**微信提审通过、正式版上线或真机验收通过，若任一命令失败须立即停止并如实报告错误。

## 3. 代码地图与任务入口

| 任务 | 优先阅读 | 联动关注 |
| --- | --- | --- |
| 启动、授权、登录、全局状态 | [app.js](<miniprogram/app.js>)、[首页逻辑](<miniprogram/pages/index/index.js>) | 全局 Page 包装、首本账本选择、登录等待者、Tab 刷新 |
| 路由、页面注册、一级导航 | [app.json](<miniprogram/app.json>)、[custom-tab-bar/index.js](<miniprogram/custom-tab-bar/index.js>) | 主包保留 5 个 TabBar 页与 `pages/share/invite`；其余 22 页拆分为 `pkg-record`/`pkg-report`/`pkg-ledger`/`pkg-settings` 四个普通分包并配置 `preloadRule`（含 `pkg-record/record/editor` 非 Tab 记账栈页）；五个 Tab 路径和顺序有重复声明；草稿离开保护 |
| 首页、缓存、月度明细 | [首页逻辑](<miniprogram/pages/index/index.js>)、[dashboard.handler.js](<cloudfunctions/yueji/handlers/dashboard.handler.js>) | 当前账本/月、revision、旧响应、缓存失效 |
| 记账、编辑、详情、搜索 | [editor-core](<miniprogram/utils/record-editor-core.js>)、[editor.js](<miniprogram/pages/record/editor.js>)、[detail.js](<miniprogram/pkg-record/record/detail.js>)、[search.js](<miniprogram/pkg-record/record/search.js>)、[record.handler.js](<cloudfunctions/yueji/handlers/record.handler.js>) | 账户引用、版本冲突、权限、首页与资产联动 |
| 资产账户、净资产 | [资产页](<miniprogram/pages/account/account.js>)、[account.handler.js](<cloudfunctions/yueji/handlers/account.handler.js>)、[asset-accounts.js](<cloudfunctions/yueji/shared/asset-accounts.js>)、[net-worth.js](<cloudfunctions/yueji/shared/net-worth.js>) | 用户级归属、负债符号、历史记录、估值型账户 |
| 账本、成员、邀请 | [账本页](<miniprogram/pkg-ledger/ledgers/ledgers.js>)、[成员页](<miniprogram/pkg-ledger/members/members.js>)、[邀请页](<miniprogram/pages/share/invite.js>)、[ledger.handler.js](<cloudfunctions/yueji/handlers/ledger.handler.js>) | owner/member/readonly、ownerEpoch、当前账本、可恢复删除 |
| 分类、预算、洞察 | [category.handler.js](<cloudfunctions/yueji/handlers/category.handler.js>)、[budget.handler.js](<cloudfunctions/yueji/handlers/budget.handler.js>)、[analysis.handler.js](<cloudfunctions/yueji/handlers/analysis.handler.js>)、[analysis.helpers.js](<cloudfunctions/yueji/analysis.helpers.js>) | 分类迁移、转账过滤、金额单位、统计分页 |
| 月报、年报、金额隐私 | [share_card.js](<miniprogram/pkg-report/report/share_card.js>)、[annual_report.js](<miniprogram/pkg-report/report/annual_report.js>)、[share.js](<miniprogram/utils/share.js>)、[record-poster.js](<miniprogram/pkg-record/utils/record-poster.js>)、[日历页](<miniprogram/pkg-record/calendar/calendar.js>) | 账本/月上下文、完整分页、Canvas 导出、旧图片失效、单屏海报弹窗（左键保存长图、右键 `open-type="share"` 转发极简微信卡片） |
| 主题、皮肤、动效 | [appearance.js](<miniprogram/utils/appearance.js>)、[app.wxss](<miniprogram/app.wxss>)、[appearance.handler.js](<cloudfunctions/yueji/handlers/appearance.handler.js>) | 账号隔离、云同步白名单、收支语义色、组件样式隔离 |
| 导入、导出 | [record.handler.js](<cloudfunctions/yueji/handlers/record.handler.js>)、[import-source.js](<cloudfunctions/yueji/import-source.js>)、[export.js](<miniprogram/pkg-settings/data/export.js>) | 后端有导入路由，但当前页面配置未注册导入页；不要宣称端到端可用 |
| 云调用、响应与日志 | [cloud.js](<miniprogram/utils/cloud.js>)、[云函数入口](<cloudfunctions/yueji/index.js>)、[helpers.js](<cloudfunctions/yueji/shared/helpers.js>) | 错误码、响应层次、OPENID、超时不等于取消 |

其他公共领域逻辑包括 [dashboard.helpers.js](<cloudfunctions/yueji/dashboard.helpers.js>)、[family.helpers.js](<cloudfunctions/yueji/family.helpers.js>)、[invite-code.js](<cloudfunctions/yueji/invite-code.js>)。新增算法前先检查是否已有可复用实现。

## 4. 客户端必须保留的契约

### 登录与生命周期

- [app.js](<miniprogram/app.js>) 包装全局 `Page`：注入 `appearance/appearanceVisible`、管理外观订阅、对非首页执行登录守卫。修改生命周期必须保留原函数的 `this`、参数、返回值和清理逻辑，不要绕开包装另建一套登录状态。
- 首次启动不能在用户授权前发起业务登录；有历史授权/会话时才尝试恢复。缓存用户信息不是认证结果，登录失败不能伪造离线用户。
- `app.login(profile)` 使用 `_loginPromise` 去重；云响应确认 `openid`、`user` 后可进入首本账本选择，只有确认 `currentLedger._id` 后才标记业务就绪、通知等待者和开放业务页。登录本身不创建账本；首本账本创建使用 `ledger/first/create`，支持默认个人账本或自定义个人/共享账本。
- `app.whenLoginReady(callback)` 返回取消订阅函数；新增等待与事件监听要在适当生命周期解除。
- 未登录访问非首页时原始 `onLoad/onShow` 不会继续执行。授权/分享任务必须验证邀请深链的冷启动与回跳，不只测试已登录用户。

### 账本上下文、缓存与异步

- `app.setCurrentLedger(ledger)` 只改本地全局状态。切换当前账本应先完成 `ledger/current/set`，成功后更新本地并刷新；失败不能显示成已经切换。
- 成员页等局部查看账本不等于改变全局当前账本。请求和确认弹窗要绑定发起时的账本、记录及操作目标，切换后丢弃旧响应/旧确认结果。
- 首页 Storage 缓存按 `openid + ledgerId` 隔离，每个键存最近一次月份的首屏快照（TTL 10 分钟，用于冷启动）；客户端统一内存缓存由 [data-cache.js](<miniprogram/utils/data-cache.js>) 管理（按 `openid` 隔离、分命名空间 LRU、当月 2 分钟 / 历史周期 10 分钟 / 元数据 5 分钟 / 资产与个人统计 2 分钟，个人与共享账本一致，下拉刷新强制穿透）。
- 洞察页顶部采用 `周度 / 月度 / 年度` 三面板与 `支出 / 收入` 双视角（周度传 `YYYY-MM-DD` 锚点、月度传 `YYYY-MM`、年度传 `YYYY`，原「全部历史」入口已移至「我的」页「账单回顾」菜单下跳转 `/pkg-record/record/search?autoFocus=0`）；总额包含所选完整周期账单，与明细月度口径一致。当前周期的日均分母和部分趋势仍按已过时间计算；转账不计入收支金额、收支笔数与趋势。日历页与洞察页支持停留后对上一个月静默预取（页面隐藏/卸载时取消）。洞察页已重构为 Hero 大字水印卡、吸顶章节锚点（含滑动指示条）、周度双柱对比与 7 日条（右上角统一「日历视图」入口）、月度小结融合 AI 简报风格精简总结与建议 + 稳定 6 月柱图窗口（点选窗口内历史月保留全部 6 柱并平滑刷新）、年度 12 月柱图峰值气泡钻取月度、Canvas 2D 外引线环形图（分类专属色系、默认不选中、外光环平滑选中、独立于下方列表）、分类「对比上期」开关与平滑底部抽屉明细弹窗（支持金额/时间排序并避让底部 `custom-tab-bar`），以及统一「先序号后图标」的单笔排行与「账本成员统计」卡片（[analytics-insights.js](<miniprogram/utils/analytics-insights.js>) 与 [analytics-charts.js](<miniprogram/utils/analytics-charts.js>) 保留纯计算与绘图能力），[search.js](<miniprogram/pkg-record/record/search.js>) 同步支持 `accountName` 参数跳转筛选。
- 影响数据的写操作要通过 `app.invalidateDomain(domain, id)`（支持 `ledger / ledgers / asset / user`）或兼容入口 `app.invalidateDashboardCache(ledgerId)` 广播失效；它会递增领域 revision、清理对应内存 LRU 与 Storage 并通知存活首页，仅删 storage 无法拦截旧在途响应。
- 新增异步链路参考现有 requestId、revision、epoch/代次机制。旧账本、旧月份、旧账号的成功或失败都不能覆盖新界面，也不能结束新请求的 loading。
- 记账入口（TabBar `+`、首页、资产快捷转账、日历记账）优先通过 `wx.navigateTo` 入栈打开分包栈页 `/pkg-record/record/editor`（避免 Tab 栈深为 1 时侧滑直接退出小程序），`pages/record/editor` 保留作为降级兜底页。底部 TabBar 居中 `+` 通过 `quick-record-bus` + 全局 `<bee-quick-record>` 组件整合三模态入口：**短按（&lt; 300ms）** 弹出「语音记账 / 手动记账 / 识图记账」三选一浮层；**长按（≥ 300ms）** 直接弹出仿微信全屏语音直录遮罩（支持上滑取消、松手识别并通过一次性 `globalData.pendingVoiceTranscript` 交由语音页自动解析确认）。跨页手动记账使用一次性 `globalData.pendingRecordContext`，首次打开在 `onLoad` 消费，之后在 `onShow` 消费，并在使用前清空。退出记账保留原表单直到路由成功，下次进入再初始化；失败时保留未保存草稿。
- 记账页采用单屏统一交互：顶栏为居中紧凑分段胶囊（「支出 / 收入 / 转账」配语义圆点），新增收支先展示分类网格（分类管理入口位于分类网格底部），选中分类后底部展开录入面板（备注、凭证、账户、日期、标签与支持 `+ − × ÷` 的计算器键盘），上方保持分类网格可滚动并支持一键切换；编辑时直接展开底部录入面板且分类只允许在当前收支类型中切换；所有修改保留草稿并在真正退出时触发草稿离开保护。分类步骤底部留白通过滚动内容末尾的 `.scroll-bottom-spacer` 占位块实现，栈页（`safe + 24rpx`）与 Tab 页（`safe + 152rpx`）高度不同，避免在 `scroll-view` 上设置 `padding-bottom` 形成灰色死区。
- 语音记账在端内解析转写文字，识别出的收支先进入单笔或批量确认，未确认的金额、方向、日期和账户阻断整批保存；已取消、未到账只提示，账户间划转使用现有转账入口。新版通过 `record/batch-create-v2` 提交 1–30 笔，待回执批次在本机按账号和账本隔离并沿用原 `operationId` 恢复。云端在账单事务内用 `ledgerOperations` 保存同键载荷摘要及结果，旧 `record/batch-create` 保留兼容；切换账号或账本禁止提交旧草稿。
- 首页使用自定义导航栏（`navigationStyle: custom`），标题居中、搜索为微信胶囊左侧圆形按钮（复用 `initLayoutMetrics()` 测量胶囊位置并通过 `navFrontLight` 与 `.theme-dark` 适配深浅主色前景与暗色模式）；加载/错误遮罩与 `first-ledger` 均需避让 `navTotalHeight`。
- 明细首页使用导航栏下方的固定高度 `scroll-view`。接近底部时通过 `bindscrolltolower` 按游标追加，每页 25 条。列表顶部下拉通过容器的 `bindrefresherrefresh` 强制刷新首屏。

### AI 财务简报

- `ai/analysis/insight` 和 `ai/analysis/insight/get` 延续原路由，新客户端提交 `schemaVersion: 2`、`ledgerId/mode/anchor/type`（统一传 `type: "all"`，生成时携带 `tone`）；生成接口仅 owner/member 可调用，readonly 可查看。服务端忽略客户端传来的统计值，使用 `analysis.handler.js` 的完整分页及账本 revision fence 读取权威快照。
- `financial-brief-snapshot.js`、`financial-brief-metrics.js` 负责北京时间截至日、完整期间与未来日期分离、整数分、八类指标及连续记账/周期支出/基线异常/剩余日均可花指标；`financial-brief-evidence.js` 生成确定性证据（含正向 `positive` 证据）、行动建议及占位符字典，Gemini 仅接收匿名指标与可用 `{{...}}` 占位符名并返回候选 ID 与占位符叙述，服务端回填数字/分类名并做防裸数字、长度及合规（禁投资/借贷/攻击成员）校验，无效输出或数据不足时回退基础分析。模型输入不含分类名、成员身份、账户名称、备注或凭证。
- `financial-brief-store.js` 按账本/模式/锚点统一哈希 ID（三视角合并为一份）写入 `aiInsights`，持久化指标快照、去时间漂移业务指纹 `inputFingerprint`、版本（`METRIC_VERSION=2` / `PROMPT_VERSION=2`）、语气 `tone` 及生成方式；过期仅依据版本与 `syncRevision` 判定（不因跨天 `asOf` 变化标过期），刷新时若业务指纹未变直接复用原简报并跳过模型调用；生成租约 25 秒、同语气手动刷新冷却 30 秒，事务提交复核角色、账本版本、删除/迁移状态及租约。历史预算优先复用该简报已有的已记录预算依据，无可信依据时标注数据不足。
- 洞察页保留简报入口，按账本和周期共用简报；详情位于 `pkg-report/report/financial_brief`。新客户端生成请求使用 `topicVersion: 1`，月度和年度生成主题版，全部历史可继续读取已有结果。`financial-brief-topics.js` 按业务主题组合变化、证据和白名单动作，支持从同一快照回答固定问题。金额隐藏与请求代次阻断在途结果；权限和账本校验沿用原路由。详情从保存快照展示，证据跳转使用稳定分类 ID 或账单 ID 与左闭右开日期范围。预算入口带账本和账期，写权限由预算页面和服务端校验。
- 主题版持续兼容旧快照读取，默认规则解释。`FINANCIAL_BRIEF_AI_SCENARIOS` 只在真实盲评达标后按场景配置。Gemini 只接收匿名主题序号、汇总值、适用原因和操作类型，校验通过的排序和主动作与对应快照指纹绑定。现有 `briefTone` 继续通过外观设置同步。

### 统一云调用

`callCloud(route, payload = {}, options = {})` 位于 [cloud.js](<miniprogram/utils/cloud.js>)；统一发送到 `yueji`，请求体为 `{ route, payload, requestId }`。成功解析 `success === true` 或 `ok === true` 并返回 `data`；失败抛出带 `code` 的 Error。

- 可用选项为 `showError`、`loadingText`、`timeoutMs`，默认不设置客户端超时。页面自行提示时避免和封装重复 toast。
- `timeoutMs` 使用 `Promise.race`，**不会取消云端操作**。写入超时后先核对真实结果和幂等性，不自动盲重试删除、转移、导入或创建。

## 5. 后端边界、授权与数据一致性

### 路由与错误

- [云函数入口](<cloudfunctions/yueji/index.js>) 是路由真相来源。大部分 handler 为 `(openid, data = {})`，由 `wrap` 适配；[feedback action](<cloudfunctions/yueji/actions/feedback.js>) 直接接收 `(context, payload)`，不要混用。
- 身份只取 `cloud.getWXContext().OPENID`，不能信任 payload 中的用户身份。新增路由既要注册，也要实现服务端鉴权与字段校验。
- 内部 `helpers.ok(data)` 返回 `{ success: true, data }`；最终响应由 [response.js](<cloudfunctions/yueji/shared/response.js>) 统一为兼容 `ok/success` 的结构。注意内部 `fail(message, code)` 与外层 `failure(code, message)` 参数顺序相反。
- 新错误需显式设置 `error.code` 或返回 `fail(message, code)`；单纯 `throw new Error("SOME_CODE")` 通常会被包装为 `INTERNAL_ERROR`，不能假设 message 自动成为 code。
- 错误日志已有 requestId、route、ledgerId、耗时和启发式字段脱敏。它不能保证备注、导入内容等所有隐私都被隐藏，不增加原始 payload 的无界日志。

### 权限与集合

- 实际权限主要位于 [helpers.js](<cloudfunctions/yueji/shared/helpers.js>) 及各 handler；[ledger-access.js](<cloudfunctions/yueji/policies/ledger-access.js>) 虽定义策略函数，目前不是统一强制调用的授权层。字段校验也不能替代授权。
- `ledgers.ownerOpenid/memberOpenids/viewerOpenids` 是角色依据，对应 `owner/member/readonly`；展示成员数组要与身份数组同步维护。
- owner/member/readonly 可读，owner/member 可写；普通成员修改/删除账单还受“本人创建”限制。分类创建允许 owner/member，编辑/删除为 owner 专属，系统“其他”分类不可改删。不要把通用写权限扩大到所有资源操作。
- 更新/删除记录要根据记录真实 `ledgerId` 取得账本，不能用客户端传入的其他账本绕过权限。关键写入在事务内重新读取并复核角色、关联对象和状态，不能只信任事务外快照。
- 核心集合：`users/ledgers/accounts/records/categories/ledgerInvites/ledgerOperations/errorLogs/feedbacks`。自动尝试建集合不代表线上安全规则、索引已就绪。
- `ledgerOperations` 同时承载删除、迁移、导入、上传票据、引用计数和去重等状态，不是可整体清空的临时日志。

### 并发、分页与可恢复操作

- 更新账单需保留 `syncVersion` 并在事务内比较；删除现有实现只在传入版本为真值时校验，不能声称删除始终有强版本锁。
- 账单写入联动 `ledger.syncRevision`；涉及账户的写入联动账户所有者 `users.assetRevision`。不要漏增版本导致分页、缓存或资产冲突控制失效。
- `record/list` 单页最多 **50** 条，排序为 `date DESC, createdAt DESC, _id DESC`，游标为 `{ date, id }`；跨页传递 `expectedRevision`。日期区间使用 `start <= date < end`。
- 完整统计要检查分页结束、游标缺失/重复、revision 变化及权限变化。不能请求大 pageSize 就当取全，也不能把失败前的部分数据呈现成完整报表。
- 保留 `deletionState === "deleting"`、`categoryDeletionId`、`categoryRepairState` 等 fence。账本删除按 `records → categories → invites → ledger → complete` 恢复推进；分类删除先迁移记录到同类型“其他”，增加记录版本后再清理，不改成无状态批量删除。
- 邀请权限由服务端确定：个人账本仅访客，共享账本可成员/访客；邀请验证包含有效期、领取状态、所有者及 `ownerEpoch`。所有权转移走 request/accept/cancel，不能直接改 owner 字段绕过失效与权限处理。

## 6. 金额与资产领域规则

- 账单类型为 `income/expense/transfer`；金额单位为**元**，必须有限、正数、不超过 `99999999`、最多两位小数，日期必须真实有效。转账源/目标账户不可相同。
- 聚合优先沿用整数分运算；[net-worth.js](<cloudfunctions/yueji/shared/net-worth.js>) 的 `initialCents/amountCents/netCents` 全为分，不能直接传元或格式化字符串。
- 转账应改变两个账户而不增加收入/支出；分类排行、预算、趋势、海报分别核查，不能假定所有统计 helper 已统一过滤。
- `accounts` 支持双轨归属：**个人账户（`scope: "personal"`，跟人走）**文档 ID 为 `sha256(ownerOpenid + ":" + accountId)`，支持可选 `allowedLedgerIds`（`null` 表示本人参与的所有账本可用，数组表示仅指定账本可用），锁 `users.assetRevision`；**账本专属账户（`scope: "ledger"`, `ledgerId`）**文档 ID 为 `sha256("ledger:" + ledgerId + ":" + accountId)`，仅绑定账本可见，该账本 `owner`/`member` 均可读写管理、`readonly` 只读，锁 `ledgers.assetRevision`；账本删除按 `records → accounts → categories → invites → ledger → complete` 清理专属账户。个人账户支持通过 `asset/accounts/migrate-to-ledger` 转为指定账本专属（仅允许目标账本 `owner` 发起，前置拦截跨账本历史账单 `ACCOUNT_HAS_OTHER_LEDGER_RECORDS`，走 `ledgerOperations` 可恢复状态机并递增双端 `assetRevision`）。
- 个人资产管理与记账选账户接口语义不同：前者在个人账本下查询个人账户，在共享账本下传 `{ scope: "combined", ledgerId }` 汇总个人账户与当前共享账本专属账户（趋势接口同步支持 `scope: "combined"`，避免跨作用域内部转账产生虚假净资产波动）；后者传 `{ ledgerId, scope: "ledger", forTransactions: true }`，返回「本账本专属可交易账户 + 当前用户允许在该账本使用的个人可交易账户」，支持跨作用域转账（同时递增 `users.assetRevision` 与 `ledgers.assetRevision`），账单持久化 `accountScope`/`accountOwnerOpenid`/`toAccountScope`/`toAccountOwnerOpenid` 并在账单行展示账户名称。资产列表标题固定为「账户列表」，按具体账户类型分组，不显示类型小计，账户行展示「个人 / 共享」归属标识且单账户读写严格按自身 `scope` 与对应 `assetRevision` 路由；新增/编辑保留日常与估值分类切换，分类选项使用图标网格。资产快捷转账可先展示入口账户名称，账户 ID 以当前账本的交易账户查询为准；普通账户预填转出，信用卡预填转入，另一侧由用户选择。 资产列表账户行点击进入详情；详情页提供账户设置。已有同用户有效账户快照时先打开编辑、后台刷新；编辑保存、隐藏或删除使用打开时的资产版本，发生冲突保留草稿并提示刷新。
- 余额由“期初余额 + 归属账本交易效果”派生，不是在每笔账单写入时直接修改一个最终余额。调整当前余额时需扣除历史交易效果再写期初，避免双算。
- 负债内部按有符号余额处理；信用卡正溢缴可计入资产。显示绝对值与参与净资产运算的有符号值不能混用。
- 估值型账户不累计交易；新选账户必须未隐藏、未归档且可交易，历史记录允许保留原账户 ID。隐藏账户保留当前资产统计；删除账户使用独立删除状态，不计入当前资产，保留历史引用，并支持恢复。不初始化虚构资产账户。
- 账户删除和恢复使用 `asset/accounts/delete`、`asset/accounts/restore`，必须携带 `expectedRevision`。删除与恢复按北京时间的日期生效，趋势保留每次状态变化之前的历史；账单引用和转账两端必须留存。整组账户更新应携带 `expectedRevision`，处理 `ASSET_ACCOUNT_CONFLICT`；服务端当前只支持 CNY，单次提交的账户列表最多 64 项。服务端版本参数是可选的，不要把客户端应传描述成所有调用都已强制锁定。
- 已删除账户彻底删除走 `asset/accounts/purge`，仅所有者本人、软删除状态和匹配资产版本可执行；事务内全局检查账单 `accountId/toAccountId`，有引用或查询失败必须阻止。彻底删除会移除账户及其历史趋势贡献，需二次确认；仅有旧名称而无账户 ID 的历史账单不能可靠映射，不能宣称已完全识别。
- 记录创建者、家庭付款/消费归属、`incomeOwnerOpenid` 是不同含义；保留历史离开成员的归属，不把导入者自动推定为交易付款人。

## 7. 导入修改必须覆盖完整状态机

[record.handler.js](<cloudfunctions/yueji/handlers/record.handler.js>) 同时实现上传票据、预览、确认、取消、清理与查询；来源识别在 [import-source.js](<cloudfunctions/yueji/import-source.js>)。不能只修改 `importRecords`。

- 文件限 xls/xlsx/csv、5 MiB、200 行；上传路径、票据、用户和账本必须绑定。
- 预览保存批次、fileHash 与文件引用；首次或继续确认时重新验证文件 hash，已完成批次的幂等重试直接返回保存结果。已固化的 selectedRows、类型和分类选择不能在重试时悄悄改变。
- 每事务最多推进 10 条 pending；完成重试返回已保存结果，避免重复入账。
- 可靠来源去重身份使用 `ledgerId/source/sourceKind/sourceTransactionId`，与记录同事务落库；相同日期/金额只能作为警告，不能直接当同一笔交易。
- 退款、还款、转账等特殊来源交易要保留人工 review，失败/关闭交易不能当正常收支导入。
- 只有未开始的预览可取消；文件引用归零后才删除，删除失败保留 pending/重试状态，不能回滚已完成记账或伪报清理成功。

## 8. 页面、主题、组件与隐私

- 新增页面核对 JS/JSON/WXML/WXSS、[app.json](<miniprogram/app.json>) 注册及入口导航；新组件需页面 JSON 注册。遵循现有 CommonJS、命名和局部格式，不全仓格式化。
- 外观单一状态源是 [appearance.js](<miniprogram/utils/appearance.js>)。云同步字段仅 `userChosenPrimary/skinId/animationEnabled/incomeIsRed`；`materialOpacity/materialBlur` 仅本机。新增字段要联动客户端白名单、服务端校验/存储与测试。无背景模糊的弹窗/抽屉/引导页/Toast/Overlay 必须使用 `--bee-surface-solid` / `--bee-canvas-solid`，禁止使用会随换肤变半透明的 `--bee-surface` / `--bee-canvas`。
- 全局金额隐藏 `hideAmounts` 由 [app.js](<miniprogram/app.js>)（`getHideAmounts / setHideAmounts / subscribeHideAmounts`）与 [storage-migration.js](<miniprogram/utils/storage-migration.js>)（按 `openid` 隔离键 `yueji_hide_amounts:${openid}`）统一管理，展示脱敏可复用 [format.js](<miniprogram/utils/format.js>) 的 `formatDisplayAmount`。
- 保留账号隔离、dirty 版本、operationId、epoch 和有界重试，不能用“远端整对象覆盖本地”替代并发同步。绑定皮肤锁定展示主题色时也不能丢失用户原选择。
- 页面沿用 `appearance-root` 和 `style="{{appearance.style}}"`。组件隔离样式需显式传递 `appearanceStyle`；背景动效遵守 `animationEnabled/appearanceVisible`，隐藏页面不持续运行无意义动效。
- 样式复用 [app.wxss](<miniprogram/app.wxss>) 的 `--bee-*` 语义变量。默认收入红、支出绿且允许反转；使用 `--bee-income/--bee-expense`，不要根据旧别名名称或主色推断金额颜色。
- 保留 750rpx 布局、安全区/胶囊避让、最小触控区域和无障碍标签；原生授权、日期、文件、分享、保存权限流程不以外观统一为由随意替换。
- [bee-action-sheet](<miniprogram/components/bee-action-sheet/index.js>)、[bee-confirm](<miniprogram/components/bee-confirm/index.js>) 负责表现与事件，不调用业务接口。页面负责权限、目标 ID、busy、提交和刷新；选项用稳定 ID，不用中文标签分支；busy 时防重复提交与误关闭。
- [UI 交互实施方案](<蜜记_UI交互统一代码实施方案.md>) 是方案与迁移参考，不代表所有页面已统一完成；按当前组件和调用方判断迁移状态，不批量替换所有原生弹窗。
- 全局金额隐藏要覆盖页面、复制文本、Canvas、导出图片、预览、保存和分享。海报“隐藏收入”不能解除全局隐藏，入口缺省/伪造参数不能绕过本地隐私设置。
- 账本、月份、数据、主题、隐私变化后立即失效不匹配的预览和异步导出；只有当前快照生成的图片可以保存/分享。不能只遮住页面数字却保留旧明文图片或复制内容。
- [storage-migration.js](<miniprogram/utils/storage-migration.js>) 迁移设置时以 key 是否存在判断，`false` 是有效值；新值写成功后才删旧值，失败保留旧数据。
- 品牌 Logo 与图标资源契约：应用内所有 UI 组件（首页导航栏 `bee-logo`、登录门禁 `login-logo`、空状态插图、关于页面 `brand-logo` 以及月报/年报/单笔账单 Canvas 海报绘制）统一使用**透明背景**的小蜜蜂主体（`miniprogram/images/logo_216.png`、`logo2.png`、`logo.svg`、`bee.svg`），禁止添加方形纯色底板破坏透明度与海报融合；Canvas 海报与 5:4 卡片通过 [share.js](<miniprogram/utils/share.js>) 的 `drawTightLogo` 裁剪透明边距绘制；微信后台应用图标使用满版无圆角暖蜜金底 + 中心 70% 安全圆的 [mp_avatar_512.png](<brand-assets/mp_avatar_512.png>)（`logo_512.png` 与 `launcher_legacy.png` 为历史遗留）。
- 分享契约：全站分享配置统一由 [share.js](<miniprogram/utils/share.js>) 与 [app.js](<miniprogram/app.js>) 全局默认兜底管理；所有 5:4 微信聊天卡片采用方向 2（蜜光撞色）极简静态品牌封面（`miniprogram/images/share/share-{brand,invite,monthly,annual,record}-5x4.png`，封面不展示账单明细），朋友圈使用 1:1 封面（`share-brand-1x1.png`）且不传 `path`；月报、年报与单笔账单卡片携带 `fromShare=1` 与目标 ID，同账本成员点开直达对应账期/详情，非账本成员自动 `wx.switchTab` 回落首页；月报（`share_card`）、年报（`annual_report`）与单笔账单（`detail`）三处海报分享弹窗已统一收敛为**单屏聚焦布局**（移除独立「微信卡片」Tab 与 `bee-action-sheet` 中转），左键「保存到相册」保存高清长图海报，右键「分享给好友」使用 `open-type="share"` 直接转发极简 5:4 微信卡片；长图海报仍严格遵循全局金额隐藏与局部隐私开关；`ledger/invite/preview` 返回只读字段 `expiresAt` 与 `ledgerType`（前端邀请页展示有效期与账本类型，不改变既有 24 小时有效期与权限模型）。

## 9. 验证方法与交付标准

在仓库根目录执行：

```powershell
# 全量测试：唯一现成 npm 脚本
npm test

# 按任务选择聚焦测试（示例）
node --test tests/app-appearance.test.js tests/tab-bar-auth-race.test.js
node --test tests/appearance.test.js tests/appearance-static.test.js tests/theme-coverage.test.js
node --test tests/net-worth-domain.test.js tests/account-overview.test.js
node --test tests/monthly-race.test.js tests/monthly-poster.test.js tests/annual-privacy.test.js tests/poster.test.js
node --test tests/members-page.test.js tests/invite-ui.test.js
node --test tests/share-experience.test.js

# 仅语法/局部模板检查，不能代替运行与微信编译
node --check miniprogram/pages/record/editor.js
node --check cloudfunctions/yueji/handlers/record.handler.js
node tools/account-assets-template-parse.mjs miniprogram/pages/account/account.wxml

git diff --check
```

- [模板检查工具](<tools/account-assets-template-parse.mjs>) 只用正则检测重复属性，不是完整 WXML parser 或编译器。
- 测试采用 `node:test`、`assert` 和 `wx/Page/Component` mock；部分通过源码字符串断言验证结构。使用 `Module._load` 注入依赖时，先 mock 再 require，被测后恢复加载器/全局并清理 require cache。
- 前端测试成功不证明真实 SDK、云数据库事务、权限规则、索引和设备视觉正确；现有后端直接测试主要覆盖外观 handler 与净资产纯域，不要宣称全后端已集成验证。
- 修改 JS 先做针对性行为测试，再运行全量；修改 WXML/WXSS/JSON 还需开发者工具编译与实际交互检查。日志中有故障注入产生的预期错误时，以测试断言和最终退出码判断，不因出现 error 字样就误判失败。
- UI/导航/分享任务至少核对：首次未授权、恢复登录、弱网/失败/重复点击、快速切账本/月、深浅色与皮肤、金额隐藏、返回页面、弹层和 Tab 显隐；真机权限与图片分享应单独验证。
- 后端改动补测权限矩阵、跨账本访问、事务前撤权/转移、版本冲突、失败重试与恢复；资产/导入改动补测金额边界、历史引用及幂等。
- 完成时审阅最终 diff：只包含本任务文件；明确列出改动、执行命令/结果、未验证项及剩余风险。没有工具/环境就说明未验证，不伪造通过。

## 10. 已知边界：相关任务开始时重新核查

以下是源码审阅发现的风险入口，不是本指南已修复的问题，也不是要求每次任务顺手修复的清单。

1. **读取条数与完整性**：首页当前请求一页 50 条（直接复用 `record/list` 返回的 `ledger` 预算字段，不再并发调用 `ledger/dashboard/get`）。[日历页](<miniprogram/pkg-record/calendar/calendar.js>) 与 [CSV 导出](<miniprogram/pkg-settings/data/export.js>) 通过 [record-pager.js](<miniprogram/utils/record-pager.js>) 按 `pageSize <= 50` 携带游标与 `expectedRevision` 自动翻页拉取全量。[搜索页](<miniprogram/pkg-record/record/search.js>) 使用 `record/search`，首屏返回筛选后的完整笔数、收支及最多 50 条记录，触底后按游标续页并携带 `expectedRevision`；筛选条件变化、账单更新或版本冲突后重读首屏。搜索相关云端聚合及账户改名并发一致性需按实际部署环境验证。
2. **搜索与写操作缓存联动**：[搜索页](<miniprogram/pkg-record/record/search.js>)、[分类迁移](<miniprogram/pkg-settings/category-migration/category-migration.js>) 与 [标签管理](<miniprogram/pkg-settings/tag-management/tag-management.js>) 写操作后均已调用 `invalidateDashboardCache` 触发首页缓存与 revision 失效；搜索页 `onShow` 仅在缓存修订号变化时静默刷新。
3. **未登录邀请回跳**：全局守卫会暂存邀请页的 `inviteCode`，无账本时引导预览加入，有账本时回到邀请页；冷启动、权限失败和真机回跳仍需实际验证。
4. **转账统计口径**：洞察总额、收支笔数、趋势及 [analysis.handler.js](<cloudfunctions/yueji/handlers/analysis.handler.js>) 日历聚合已排除转账（月/年多周期对比趋势优先走 `aggregate()` 聚合管道，不支持环境自动回退扫描）；[搜索页](<miniprogram/pkg-record/record/search.js>) 总支出汇总亦已排除转账。
5. **跨页读取快照**：记录列表与 [record-pager.js](<miniprogram/utils/record-pager.js>) 均支持 `expectedRevision` 检查，[account.handler.js](<cloudfunctions/yueji/handlers/account.handler.js>) `readRecords` 已支持 `_id` 游标读取（无 `_.gt` 的测试环境保留 `.skip()` 回退）；但并发写入期间的跨页一致性仍需云端压测验证。
6. **所有权转移与资产归属**：转移改变 owner/epoch，但交易账户又按当前 owner 解析，旧记录的账户引用不会由转移流程自动迁移。改共享账本转移时必须明确资产语义，不能擅自搬迁个人资产或假定已经自动完成。
7. **本地资料边界与弹窗/导入说明**：客户端已统一使用 `<bee-confirm>` / `<bee-action-sheet>` 并清除 `wx.showModal`；后端 `import-source.js` 导入路由继续保留以备后续接入前端入口。部署环境、云端集合权限/索引、真实多成员并发和真机兼容性仍需授权环境证据。
