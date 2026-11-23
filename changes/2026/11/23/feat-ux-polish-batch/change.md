# feat-ux-polish-batch：多端体验与交互细节打磨

- 日期：2026-11-23
- 基线 SHA：`f460838`

## 1. 目标与问题边界（Problem & Boundaries）

- **In-scope（本次已落地 1–5 项）**：
  1. **账户明细顶栏去闪烁**：统一使用「账户明细」作为导航栏标题，移除按账户名拼接动态改标题造成的进出跳转闪烁。
  2. **账本管理布局重组**：移除底部固定三按钮栏（加入/邀请/新建账本），在账本列表卡片下方放置随列表长度自然跟随的全宽 `+ 新建账本` 按钮。
  3. **全局隐藏滚动条**：为所有 `scroll-view` 补齐 `enhanced="{{true}}" show-scrollbar="{{false}}"`，消除上下滑动时右侧系统灰色滚动条。
  4. **成员邀请与加入账本页文案优化**：邀请函卡片副标题展示目标账本名、统一有效期文案为 `有效期至`、明确「8 位邀请码」与好友加入引导文案。
  5. **账单搜索页交互与状态同步修复**：默认进入不自动聚焦弹出键盘；`search-summary-card` 增加 `!isLoading` 条件避免切换全部/支出/收入时旧汇总与底部 loading 并存，并补齐 `_fetchSeq` 请求代次守卫；底部结束提示升级为品牌蜜蜂图标 + 标语；空态区分「筛选无结果」与「暂无账单记录」并统一使用 `bee-empty` 的 `清除筛选条件` CTA。
- **Pending（无，第 6 项已按确认方案 A 落地）**：
  6. **首页顶栏固化与账本名称位置重构（方案 A）**：[index.json](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/index/index.json) 改用微信原生居中导航栏（`navigationBarTitleText: "蜜记账本"`），移除自定义头部 `.custom-header` 消除切 Tab 闪屏；[index.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/index/index.js) 在 `applyTheme` 中同步调用 `wx.setNavigationBarColor` 适配主题色切换；[index.wxml](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/index/index.wxml) 与 [index.wxss](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/index/index.wxss) 将账本切换胶囊 `.ledger-pill` 置于汇总卡 `.card-top-row` 右侧（方案 A），loading/error 浮层与 `top-inset` 归零对齐原生导航栏视口。

## 2. 方案决策与影响分析（Decisions & Plan）

- **唯一事实源与最小充分设计**：
  - 账户明细标题在 `detail.json`、`detail.js`、`account.js` 过渡态三处统一收口为「账户明细」。
  - 账本管理仍保留 `ledgers.js` 内的 `onJoinLedger`/`onInviteMembers` 方法（以及卡片 `···` 菜单中的「邀请访问账本」），仅移除固定底栏并新增全宽 `.create-entry--full` 按钮。
  - 搜索页空态复用 `bee-empty` 原生 `cta-text` + `bind:action="resetFilters"`，避免重复维护自定义按钮样式。

## 3. 改动实施与验证证据（Execution & Verification）

- **核心修改文件**：
  - [detail.json](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/account/detail.json)、[detail.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/account/detail.js)、[account.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/account/account.js)
  - [ledgers.wxml](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-ledger/ledgers/ledgers.wxml)、[ledgers.wxss](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-ledger/ledgers/ledgers.wxss)
  - [invite.wxml](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/share/invite.wxml)、[invite.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pages/share/invite.js)
  - [search.js](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/record/search.js)、[search.wxml](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/record/search.wxml)、[search.wxss](file:///d:/CRRC/agy-wx-beecount/miniprogram/pkg-record/record/search.wxss)
  - 全量 `miniprogram/` 内所有 `<scroll-view>` 所在 WXML 模板
  - 首页设计稿：[home-ledger-identity.html](file:///d:/CRRC/agy-wx-beecount/.docs/design/home-ledger-identity.html)
- **分层验证**：
  - `npm test`（`node --test tests/*.test.js`）：402 项全部通过（含新增 `tests/ux-polish-batch.test.js` 4 项及同步更新的 3 个旧用例文件）。
  - `node --check`：4 个修改的 JS 文件语法检查通过。
  - 微信开发者工具真机/模拟器渲染、键盘弹出行为与滚动条隐藏效果：待开发者工具验证（本地 Node 测试不覆盖真机渲染）。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 新增回归套件：[ux-polish-batch.test.js](file:///d:/CRRC/agy-wx-beecount/tests/ux-polish-batch.test.js)（覆盖需求 1/3/4/5 静态与契约检查）。
- 更新既有测试：[account-detail-return-transition.test.js](file:///d:/CRRC/agy-wx-beecount/tests/account-detail-return-transition.test.js)、[ledgers-members-ui-ux.test.js](file:///d:/CRRC/agy-wx-beecount/tests/ledgers-members-ui-ux.test.js)、[members-page.test.js](file:///d:/CRRC/agy-wx-beecount/tests/members-page.test.js)。
