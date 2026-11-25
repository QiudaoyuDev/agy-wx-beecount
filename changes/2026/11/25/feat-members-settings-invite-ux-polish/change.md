# 变更记录：成员弹窗、设置入口隐藏与邀请深链体验优化（feat-members-settings-invite-ux-polish）

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景与用户场景**：
  1. 成员管理页点击账本标题弹出的切换弹窗标题为「切换管理账本」且附带冗余说明文字。
  2. 个性化设置页暂需屏蔽「皮肤」「皮肤卡片材质」「皮肤动效」入口，仅保留「主题色设置」与「收支颜色方案」。
  3. 我的页面暂需隐藏「关于蜜记」入口。
  4. 通过微信账本邀请链接冷启动或回跳邀请页时，出现「请先登录后再使用」「正在打开邀请…」等原生 `wx.showToast` 干扰。
  5. 账本协同邀请确认卡外「接受邀请并加入」与「换一个邀请码」两按钮原为上下堆叠，需调整为一左一右且主次分明。
  6. 通过微信账本邀请链接进入小程序时，若当前用户已是该账本成员，应自动切换至目标账本并直达首页（明细）页，避免手动二次点击。
- **边界定义**：
  - **In-scope**：HTML 设计稿 `.docs/design/members-settings-invite-ui-upgrade.html`；`members.wxml`、`personalize.wxml`、`mine.wxml`、`app.js`、`index.js`、`invite.{wxml,wxss,js}`；对应单测与归档。
  - **Out-of-scope**：不删除皮肤/关于蜜记底层逻辑与路由配置；不修改云函数代码。

## 2. 方案决策与影响分析（Decisions & Plan）

- **设计方案**：
  1. `members.wxml` 弹窗标题改为「选择账本」并移除 `.picker-subtitle`。
  2. `personalize.wxml` 与 `mine.wxml` 使用 WXML 注释 `<!-- ... -->` 隐藏对应菜单项，保留原有代码以便随时恢复。
  3. `app.js` `requireLogin` 对 `pages/share/invite` 与 `loginStatus === 'restoring'` 静默跳回首页；`index.js` 移除 `正在打开邀请…` Toast。
  4. `invite.wxml` / `invite.wxss` 新增 `.invite-join-actions` 横排布局（左 `0.92fr` `.join-secondary-btn`「换一个邀请码」+ 右 `1.28fr` `.join-primary-btn`「接受邀请并加入」）。
  5. `invite.js` `onPreviewInvite` 在 `isDeepLinkMode === true` 且已加入态时自动切换账本并调用 `wx.switchTab({ url: '/pages/index/index' })`，失败时才回退展示 `alreadyJoinedNotice`；手动输码模式保持展示内联提示。
- **影响面清单**：
  - 前端：`miniprogram/pkg-ledger/members/members.wxml`、`miniprogram/pkg-settings/settings/personalize.wxml`、`miniprogram/pages/mine/mine.wxml`、`miniprogram/app.js`、`miniprogram/pages/index/index.js`、`miniprogram/pages/share/invite.{wxml,wxss,js}`。
  - 测试：`tests/mine-page.test.js`、`tests/members-settings-invite-polish.test.js`。

## 3. 改动实施与验证证据（Execution & Verification）

- **分层验证证据**：
  - `npm test`（`node --test tests/*.test.js`）：**405 / 405 通过**（0 失败，耗时 ~2.81s）。
  - `node --check` 校验 `miniprogram/app.js`、`miniprogram/pages/index/index.js`、`miniprogram/pages/share/invite.js`：全部退出码 0。
  - `node tools/account-assets-template-parse.mjs` 校验 `members.wxml`、`personalize.wxml`、`mine.wxml`、`invite.wxml`：均输出 `No duplicate attributes in WXML tags.`。
  - **未执行层级**：微信开发者工具真机编译与微信聊天卡片深链真机实测。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **Harness 评测与用例映射**：`tests/members-settings-invite-polish.test.js`、`tests/mine-page.test.js`、`tests/invite-and-switch-optimizations.test.js`。
