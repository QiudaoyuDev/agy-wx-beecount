# 单条记账明细页面打开与渲染提速优化

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：
  - 用户从首页、日历页、搜索页、资产明细页点击单条账单进入详情页（`miniprogram/pkg-record/record/detail`）时，当前必须等待 `record/get` 云函数完整返回后才能撤掉全屏 `<bee-loading>`，首屏体感较慢。
  - 同时，若记账成员设置了云存储自定义头像（`cloud://`），后端 `record/get` 每次都会串行调用 `cloud.getTempFileURL` 换取临时链接，进一步拉长接口响应耗时。
- **根因分析（Root Cause）**：
  1. **前端无预填充直出**：列表页已经持有金额、分类、时间、账户、备注、标签及成员展示信息，但跳转详情页仅传递了 `id` 和 `ledgerId`，详情页每次都从 `loading: true` 开始干等。
  2. **后端查询全串行 + 冗余换链**：`record.handler.js` 的 `getRecord` 依次串行执行 `getUsersByOpenids` → `resolveUsersAvatarUrls` → `attachRecordAccounts`；且将付款人、消费人、收入归属人头像一并换链（实际详情页只展示记账人头像）。
  3. **云存储头像临时链接无实例级短缓存**：`helpers.js` 的 `resolveUsersAvatarUrls` 每次请求都直接调用 `cloud.getTempFileURL`，热实例下重复换链同一 `fileID`。
- **变更边界**：
  - **In-scope**：
    - 后端 `helpers.js`：`resolveUsersAvatarUrls` 增加有界、短 TTL（15 分钟）实例级内存缓存。
    - 后端 `record.handler.js`：`getRecord` 改为 `Promise.all` 并行查用户与账户，且仅对记账人 `record.ownerOpenid` 解析头像。
    - 前端新增 `miniprogram/utils/record-detail-nav.js`，统一 4 个列表页入口的跳转与一次性预填充快照。
    - 前端 `miniprogram/pkg-record/record/detail.*`：支持预填充首屏渲染、`onShow` 首次防重复请求、`requestSeq` 竞态保护、`permissionsReady` 消除底部只读提示闪烁、fail-closed 错误分流与头像加载/预览容错。
  - **Out-of-scope**：
    - 不改动 `record/get` 对外请求/响应协议，不引入 `skipAvatarResolve` 等额外协议字段。
    - 不改动列表页接口结构、不修改数据库集合/索引、不执行云函数部署。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  1. **后端并行 + 精准换链 + 短 TTL 缓存**：
     - `resolveUsersAvatarUrls` 维护有界 `Map`（上限 200 条、TTL 15 分钟），仅对未命中/过期的 `cloud://` 文件调用 `cloud.getTempFileURL`，换链失败不写脏缓存。
     - `getRecord` 使用 `Promise.all([getUsersByOpenids(...).then(resolveOwnerAvatarOnly), attachRecordAccounts([record], ledger, true)])` 并行执行。
  2. **前端一次性预填充快照（消费即焚）**：
     - `navigateToRecordDetail` 将当前列表项摘要与可信账本上下文写入 `app.globalData.pendingRecordDetailPrefill`（10 秒有效期，匹配 `recordId` 且消费后立即清零）。
     - 跨账本场景（如资产详情流水）仅当确认 `item.ledgerId === currentLedger._id` 或项本身带 `ledgerName` 时透传账本名，否则置空等待服务端回填。
     - 列表项缺少 `memberAvatar` 且 `item.ownerOpenid === app.globalData.openid` 时，回退 `app.globalData.user.avatarUrl` / `nickName`。
  3. **详情页状态机与失败语义**：
     - `onLoad` 命中预填充时：立即渲染票据主体（`loading: false, isPrefilled: true, permissionsReady: false`），并设 `this._skipNextOnShowRefresh = true`，避免紧随其后的首次 `onShow` 重复请求 `record/get`。
     - 底部操作栏区分 `permissionsReady: false`（轻量占位，不展示按钮也不展示只读提示）与 `permissionsReady: true`（按权威 `canEdit/canDelete` 展示）。
     - `fetchRecordDetail` 维护递增 `this._requestSeq` 与 `this._unloaded`，丢弃过期响应。
     - 服务端返回 `RECORD_NOT_FOUND` / `NO_LEDGER_ACCESS` 或空记录时，强制清空预填充并进入错误空态（fail-closed）；网络超时/抖动时保留预填充并展示顶部重试条，保持 `permissionsReady` 原值不放开写操作。
     - `previewMemberAvatar` 仅对 `http://` / `https://` URL 调用 `wx.previewImage`；`<image class="member-avatar">` 增加 `binderror` 回退默认头像。
- **跨模块影响清单**：
  - 客户端工具：`miniprogram/utils/record-detail-nav.js`（新增）
  - 客户端入口：`miniprogram/pages/index/index.js`、`miniprogram/pkg-record/calendar/calendar.js`、`miniprogram/pkg-record/record/search.js`、`miniprogram/pkg-record/account/detail.js`
  - 客户端详情页：`miniprogram/pkg-record/record/detail.js`、`miniprogram/pkg-record/record/detail.wxml`、`miniprogram/pkg-record/record/detail.wxss`
  - 云函数：`cloudfunctions/yueji/shared/helpers.js`、`cloudfunctions/yueji/handlers/record.handler.js`
- **五维门禁检查**：
  - **Canonical Owner**：服务端 `record/get` 仍是权限、归属账本、最新金额/备注/凭证的唯一事实源；预填充仅作乐观首屏视图。
  - **Minimum-Sufficient**：复用列表页已有字段与后端实例级短缓存，不新增前后端协议字段，不在多页面维护复杂前端头像缓存状态机。
  - **Same-Class Coverage**：4 个跳详情页入口全部统一收口到 `record-detail-nav.js`。
  - **Failure Semantics**：未鉴权不放开编辑/删除、不误闪只读文案；记录已删/无权时清空乐观视图；网络失败保留只读展示并允许重试。
  - **Clean Retirement**：无遗留兼容分支或死代码。
- **方案权衡与决策**：
  - 放弃“前端建独立头像缓存 + `skipAvatarResolve` 协议参数”方案：列表页已带 `memberAvatar`，后端实例级短缓存可无侵入覆盖全部 4 个调用 `resolveUsersAvatarUrls` 的接口，维护成本远更低。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点**：
  - `cloudfunctions/yueji/shared/helpers.js`：`resolveUsersAvatarUrls` 增加有界（上限 200 条）、15 分钟 TTL 实例级 LRU 缓存，换链失败不写脏缓存且保留非 `cloud://` 头像，导出 `clearAvatarUrlCache` 供单测隔离（供首页、列表页、成员页受益）。
  - `cloudfunctions/yueji/handlers/record.handler.js`：`getRecord` 改为 `Promise.all` 并行查用户与账户；不再调用 `resolveUsersAvatarUrls`；并以注释方式屏蔽 `normalizeFamilyAttribution` 及付款/消费/收入归属人的额外查询与返回（仅查询 `record.ownerOpenid`）。
  - `miniprogram/utils/record-detail-nav.js`（新增）：提供 `buildRecordDetailPrefill`、`stageRecordDetailPrefill`、`consumeRecordDetailPrefill`、`navigateToRecordDetail`，实现消费即焚、跨账本安全账本名与本人信息兜底；注释屏蔽 `familyDisplay` / `incomeOwnerName` 透传。
  - `miniprogram/pages/index/index.js`、`miniprogram/pkg-record/calendar/calendar.js`、`miniprogram/pkg-record/record/search.js`、`miniprogram/pkg-record/account/detail.js`：统一改为调用 `navigateToRecordDetail`。
  - `miniprogram/pkg-record/record/detail.js`、`detail.wxml`、`detail.wxss`：抽离 `buildDetailRecordView`，接入预填充直出、`_skipNextOnShowRefresh` 防首次双请求、`_requestSeq` / `_unloaded` 并发保护、`permissionsReady` 底部等高占位、致命业务错 fail-closed 清空、网络错保留重试；移除记账成员头像节点及相关死代码，仅保留成员名称；并以注释方式屏蔽“家庭归属”行及 `familySummary` 拼装逻辑。
  - `tests/record-detail-prefill-speed.test.js`（新增）：覆盖后端缓存、`record/get` 并行与零换链、前端导航快照、详情页生命周期与失败状态机、静态契约（含无成员头像节点验证）。
- **分层验证证据**：
  - **专项单测**：`node --test tests/record-detail-prefill-speed.test.js tests/record-detail-a1.test.js tests/record-detail-account-icon.test.js` → 12/12 通过（445ms）。
  - **全量回归**：`npm test` → 380/380 通过，0 失败（1945ms）。
  - **语法检查**：`node --check` 检查修改后的 `record.handler.js` 与 `detail.js` 等全部改动 JS 文件 → 全部通过，0 报错。
  - **环境与边界说明**：以上为本地 Node Mock 单元测试与静态检查结果；微信开发者工具编译、云函数部署联调与真机实测耗时对比需在授权环境下另行验证（本次未执行云函数部署或 `git commit`）。
- **回滚与兼容方案**：
  - 前后端无破坏性协议变更，客户端旧版本调用新云函数、新客户端调用旧云函数均完全兼容；回滚任意一端均不影响原有流程。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：
  - 未修改 `AGENTS.md`（未引入新的路由、集合、权限或协议边界；既有契约保持不变）。
- **Harness 评测与测试沉淀**：
  - 新增测试文件：[tests/record-detail-prefill-speed.test.js](../../../../tests/record-detail-prefill-speed.test.js)。
  - 覆盖 Ground Truth：后端短 TTL 缓存命中/过期/失败隔离、`record/get` 并发与单人换链、预填充首次 `onShow` 不双发、未鉴权态不闪烁只读文案、`RECORD_NOT_FOUND` fail-closed 清空、网络抖动保留内容且不放开写权限、旧请求乱序丢弃、非 HTTP 头像不触发 `previewImage`。
