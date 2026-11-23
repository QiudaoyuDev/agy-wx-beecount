# 变更记录：UX 体验打磨与路由架构优化（Batch 2）

## 1. 目标与问题边界（Problem & Boundaries）

### 现象与需求背景
1. **成员管理重复 loading**：从成员管理进入邀请成员页并取消返回时，`onShow` 无条件重置并显示全屏 loading。
2. **我的账本新建弹层关闭闪现 + 文案冗余**：点击叉取消新建账本时，底部出现一闪而过的文本残影；新建表单文案过杂。
3. **我的账本更多操作菜单**：菜单项存在冗余描述，标题缺少品牌图标 Logo。
4. **我的账本新建成功反馈**：创建成功后展示「新账本已启用」确认弹窗，流程冗长。
5. **我的账本卡片视觉**：左侧使用生硬文字「共享/个人」，且底部与副标题重复出现类型描述；切换按钮样式生硬。
6. **账户明细跳转记账返回闪现**：从「资产 → 账户明细 → 记一笔/快捷转账」不操作直接返回时，先闪现「资产管理页」再进入「账户明细页」。
7. **账户明细跳转编辑账户多余 loading**：已知账户信息情况下进入编辑页仍全屏 loading 等待云端返回。
8. **协同邀请界面**：右上角展示「多人协同」标签，权限描述较长。
9. **个性化设置**：存在多余引导文案「自定义应用的外观与显示方式」。
10. **皮肤设置**：原「一岁星座」需改名为「星座」，隐藏「周年蛋糕」选项，顶部描述改为「跟随主题色，叠在头部纸上」。
11. **年度报告成就**：05 年度记账成就总是显示「待解锁」，缺少点击查看解锁条件与进度的引导交互（且导出长图海报不得展开）。

### 根因分析（Root Cause）
- **成员管理**：`members.js` `onShow` 只要 `_wasHidden` 为真就无条件触发清屏 `loadMembers()`，缺少本地缓存与脏标记机制。
- **新建账本关闭闪现**：`ledgers.js` 分两次 `setData` 关闭弹层与触发退出动画，触发 `wx:if` 先卸载再挂载；且原生同层 `<input>`/`<textarea>` 在退出位移动画期间脱离父层裁剪。
- **账户明细返回闪现**：原 `editor.js` 仅作为 TabBar 页存在，从非 Tab 页 `switchTab` 跳转时微信强制销毁页面栈所有非 Tab 页；返回时先切回 `account` Tab 再 `navigateTo` 打开 `detail`，双线程挂起态下会先渲染上一帧快照（资产列表），纯遮罩无法根除首帧闪现。
- **编辑账户 loading**：`account/edit.js` 未消费 `detail.js` 已持有的同用户账户快照与 `assetRevision`。

### 边界定义
- **In-scope**：上述 11 项客户端 UI、交互、缓存与分包路由栈优化，及配套自动化回归测试。
- **Out-of-scope**：不修改云函数路由、数据库集合结构与现有金额算法；不删除底层 `anniv_cake` 皮肤兼容性；不改变导出海报的成就布局。

## 2. 方案决策与影响分析（Decisions & Plan）

- **分包记账栈页（项 6）**：将原 `pages/record/editor.js` 公共逻辑抽离至 `miniprogram/utils/record-editor-core.js`（工厂函数 `createRecordEditorPage` 按调用注入依赖），在 `pkg-record` 分包新增非 Tab 栈页 `pkg-record/record/editor`（注册于 `app.json`），供 `account/detail` 与 `record/detail` 通过 `wx.navigateTo` 压栈打开，返回直接 `wx.navigateBack()` 零闪现。
- **成员 SWR 缓存（项 1）**：`members.js` 引入 `openid + ledgerId` 隔离的 30s 内存缓存，`invite.js` 在生成/撤销成功时写入 `app.globalData.membersDirtyLedgerId`，无变化返回零请求零 loading，有变化返回静默刷新。
- **编辑账户快照预填（项 7）**：`account/detail.js` 写入 `pendingAccountEditSnapshot`，`edit.js` 命中同用户快照直接 `loading: false` 秒开并后台静默校对 `revision`。
- **弹层原子关闭与精简（项 2/3/4/5）**：`bee-action-sheet` 新增可选 `titleIcon`；`ledgers` 合并关闭 `setData`、卸载退出态原生输入控件、移除冗余文案与成功弹窗、替换左侧为矢量图标并优化切换胶囊按钮。
- **成就内联展开方案 A（项 11）**：`annual_report` 新增 `expandedAchievementId`，仅响应未解锁项点击展开条件/进度条/差值提示；「理财达人」提示遵循 `hidePosterAmount` 隐私脱敏；海报 Canvas 绘制完全不读取展开态。

## 3. 改动实施与验证证据（Execution & Verification）

### 核心修改文件
- 成员与邀请：`miniprogram/pkg-ledger/members/members.js`、`miniprogram/pages/share/invite.{js,wxml}`
- 我的账本与组件：`miniprogram/components/bee-action-sheet/index.{js,wxml,wxss}`、`miniprogram/pkg-ledger/ledgers/ledgers.{js,wxml,wxss}`
- 分包栈页与账户：`miniprogram/utils/record-editor-core.js`、`miniprogram/pages/record/editor.js`、`miniprogram/pkg-record/record/editor.{js,json,wxml,wxss}`、`miniprogram/app.json`、`miniprogram/pkg-record/account/{detail,edit}.js`、`miniprogram/pkg-record/record/detail.js`
- 个性化与年报：`miniprogram/pkg-settings/settings/{personalize.wxml,appearance-page.js}`、`miniprogram/pkg-report/report/annual_report.{js,wxml,wxss}`
- 设计稿与测试：`.docs/design/ux-polish-batch-2.html`、`tests/ux-polish-batch-2.test.js` 及同步更新既有契约测试。

### 分层验证证据
1. **单元测试（`npm test`）**：407/407 用例全部通过（耗时 1679.4ms），含新增 `tests/ux-polish-batch-2.test.js`。
2. **语法与模板检查**：`node --check` 与 `node tools/account-assets-template-parse.mjs` 全部 0 错误通过；`git diff --check` 无空白错误。
3. **未验证边界**：微信开发者工具真机编译、实机动画帧率与真实微信环境切页体验尚待在开发者工具中手测确认。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：更新 `AGENTS.md` 第 3 节中 `app.json` 分包页面计数（22 个分包页、总计 28 页）及 `pkg-record/record/editor` 栈页入口说明。
- **Harness 回归支撑**：沉淀 `tests/ux-polish-batch-2.test.js`（覆盖 SWR 缓存、脏标记、原子关闭、快照秒开、皮肤过滤与成就展开隔离导出等 5 组端到端/静态契约测试）。
