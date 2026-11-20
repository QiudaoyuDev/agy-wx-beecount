# 蜜记账本 · 四页面 UI/UX 代码深度审查报告

> 版本 v1 ｜ 日期：2026-11-20 ｜ 审查方式：UI 设计全栈专家团三阶段（视觉方向 → 体验规范 → 前端工程核验）
> 范围：明细页（首页 index）、账本管理（ledgers）、成员管理（members，含邀请成员信息）、邀请/加入账本（share/invite）
> 证据基线：当前工作区源码（存在未提交改动）；`npm test` 基线 339/339 通过。所有行号均为当前文件实际行号。
> 脱敏：账本名、金额、邀请码、成员昵称均以「账本A」「¥X,XXX.XX」「XXXX-XXXX」「成员A」等占位。
> 重要说明：本报告为**只读审查，未修改任何文件、未部署云函数、未触碰线上数据**。

---

## 0. 结论摘要（先看这里）

四页的视觉完成度整体较高，但存在 **3 个会直接导致「用户做错事 / 看到错数据 / 主流程断裂」的 P0 缺陷**，优先级高于任何视觉打磨：

| 编号 | P0 结论 | 证据（文件:行号） | 影响 |
| --- | --- | --- | --- |
| P0-1 | 明细页虚构账户名：无账户的历史/导入记录会凭空显示「微信支付」，用户误以为钱出自真实账户 | `index.js:682`、`index.wxml:277` | 数据信任 |
| P0-2 | 成员页高危操作（移出/调权/转移/退出/撤销）双确认弹窗并存：原生 `wx.showModal` 点「取消」后自定义弹窗仍开着，再点其「确认」会把已取消的操作照常执行 | `members.js:107-129` | 误操作 / 权限安全 |
| P0-3 | 账本页加载失败渲染成「空账本」：catch 不设 error，无错误态、无重试入口，用户以为自己没有账本 | `ledgers.js:153-156`、`ledgers.wxml:10,14` | 主流程误导 |

**P1（状态反馈 / 加载 / 一致性）** 集中在四点：切月与刷新命中缓存时静默瞬换、无「更新中」反馈；多条写操作「双 toast」；状态组件四页四套用法；账本列表加载无并发保护。
**P2（打磨）** 为令牌规格不统一、弹窗无退出动画、触控热区与读屏。

**一处重要更正**：既有《五屏方案》与视觉/体验阶段均把「收支语义色反向（支出绿 / 收入红）」列为缺陷。**前端工程阶段核验判定为误判，不建议修改**：`app.wxss:22` 注释明确「收入红、支出绿是产品既定映射，且可反转」，且已新增独立 `--bee-liability` / `--bee-danger`，`home-toolbar.test.js:242` 有硬断言禁止删除按钮用 `--bee-expense`。本报告据此不将其列入修复，仅核验「亏空/超支/危险」是否走了正确的 liability/danger 令牌。

**另有若干既有文档已修复项**：邀请页复制冗余/无撤销/无完成出口、邀请码成员页无空格、`invite.wxss` 硬编码黄、云函数返回 `inviteId` 等——当前代码均已实现，本报告不重复报，仅标注为「已修复/正面范式」。

---

## 1. 明细页（首页 index）

### 1.1 信息层级

| ID | 问题诊断 | 优化建议 | 影响范围 | 优先级 |
| --- | --- | --- | --- | --- |
| H-1（P0） | **虚构账户名**：`index.js:682` `displayAccount: record.account \|\| "微信支付"`，删除弹窗 `index.wxml:277` 同样兜底为「微信支付」；无账户记录凭空显示不存在的支付工具，破坏数据信任 | 改为 `record.account \|\| ""` 与去掉 wxml 的 `\|\| '微信支付'`；`index.wxml:213` 已有 `wx:if` 会在空串时自动隐藏胶囊 | index.js/wxml；同类兜底 detail/search 页建议顺带统一 | **P0** |
| H-V2 | 品牌印章行 `.list-bottom-tips`（`index.wxml:235-238`、`index.wxss:840-861`）纯装饰，占一整行挤占列表 | 压缩为卡片角标或移除 | index.wxml/wxss | P2 |
| H-V3 | 汇总主卡承载月份/支出大字/收入/结余/预算条 4 层（`index.wxss:126-134`、`index.wxml:95-108`），开启预算后主数字焦点被稀释 | 预算区拆为独立紧凑卡片或默认折叠，保留「一个主数字」锚点 | index.wxml/wxss | P2 |

### 1.2 加载状态 / 状态反馈 / 切换突兀（用户重点）

| ID | 类别 | 问题诊断（含根因） | 优化建议 | 优先级 |
| --- | --- | --- | --- | --- |
| H-2 | 加载 | **切月/刷新命中缓存静默瞬换**：`index.js:437-439` 命中缓存时 `loading:false, refreshing:true`，而骨架条件 `index.wxml:134` 为 `loading && !refreshing` 被直接否决；全 wxml 中 `refreshing` 只此一处出现，无任何 UI 绑定。用户看不到「更新中」，无法区分真刷新与没反应。下拉刷新 `onPullDownRefresh`（:976-980）走 false 分支同样无标识 | 在 `records-heading`（wxml:114-127）或汇总卡增加绑定 `refreshing` 的 `bee-loading variant="inline" text="更新中"`；**不可**在 false 分支的 setData 里新增 `monthExpenseFormatted/balanceFormattedAbs/groupedRecords`（`home-toolbar.test.js:334` 硬断言） | P1 |
| H-2b | 切换突兀 | **切账本时汇总卡仍显示旧账本数据**：`index.js:766-788` 的 `onSelectLedger` 只在列表项挂「切换中…」，接口成功后才刷新，期间顶部金额仍是上一账本 | 切换期间给汇总卡覆盖半透明蒙层 + 「切换中…」，与列表状态同步解除 | P1 |
| H-3 | 反馈 | **删除失败双 toast**：`index.js:922` `record/delete` 未传 `showError:false`，cloud.js 先弹一次，catch（:944）再弹一次，文案跳变 | 补 `{ showError:false }`，只由 catch 出一条可行动文案 | P1 |
| H-4 | 切换突兀 | **抽屉/删除弹窗无退出动画**：`index.wxml:249,300,332` 用 `wx:if` 直接卸载，WXSS 只有进入动画（:883-906/:1127-1142/:1175-1178），关闭节点瞬间移除 | 改常驻节点 + class 切换，延时 ~220ms 卸载；**须同步改 `bee-confirm`/`bee-action-sheet` 组件根节点**（同为 `wx:if`，否则只修页面无效）；尊重 `animationEnabled` | P2 |
| H-5 | 反馈 | **状态组件三套手写**：`index.wxml:135` 局部 dashboard-skeleton、`:144` `.bee-empty` 只是 CSS 类名（手写 view）、`:138-141` 手写错误态；而 app.json:81-84 已全局注册四件套 | 空/错误态换 `<bee-empty>`/`<bee-error>`（后者支持 `compact`+`extra` 承载缓存时间） | P1 |
| H-6 | 无障碍 | 左滑删除按钮无 role/aria-label（wxml:188-191）；「重试」热区仅 `padding:6rpx 12rpx`（wxss:1116）；空态按钮（wxml:150）无 role | 定点补 88rpx 热区与读屏属性 | P2 |

### 1.3 视觉一致性 / 屏幕适配

- **H-V4（P1）** 亏空/超支误用支出色：`index.wxss:339-341` `.deficit-color`、`:381-383` 预算超支、`:400-402` 进度条溢出均用 `var(--bee-expense)`，默认主题下呈绿色，fallback 红色永不生效；`app.wxss:23` 已有 `--bee-liability:#D97706` 未用。**修法**：亏空/超支改用 `var(--bee-liability)`，并保留「超支」文字+图标三重编码，不依赖单一颜色。
- **H-V6（P1）** 一页三套遮罩：删除弹窗 `rgba(17,24,39,.48)+blur14`（:873）、报告抽屉 `.45` 无模糊（:1123）、账本抽屉 `.53` 无模糊（:1175），与全局 `--bee-overlay-bg+blur8` 不一致。统一引用全局令牌。
- **H-V10（P1）** 账本切换热区 `.ledger-pill height:32px`（:61-71 = 64rpx）< 88rpx；`month-picker-trigger`、`.report-entry-btn` 同偏小。扩热区不改字号。
- **H-V7/V8/V9（P2）** 按钮 80/84/72rpx 游离于全局 88rpx；删除红一处走令牌一处写死 `#EF4444`；`page` 静态黄 `#F8C91C`（:8）已被 page-meta 动态覆盖，可删以减少主题切换闪黄；多处灰阶硬编码未走令牌。
- **H-V12（P2）** 70rpx 大金额无换行约束、日汇总「支/收」双 pill + 日期在 320px 窄屏有拥挤风险，需真机确认。

---

## 2. 账本管理（ledgers）

### 2.1 状态反馈（用户重点）

| ID | 问题诊断（含根因） | 优化建议 | 优先级 |
| --- | --- | --- | --- |
| P0-3 / L-1 | **加载失败=空白页**：`ledgers.js:153-156` catch 只关 loading 不设 error，data（:19-68）根本无 error 字段；`ledgers.wxml:10` bee-loading / `:14` `wx:else` 仅两分支，失败即渲染空列表+品牌标语 | data 加 `loadError`；catch 置 true；wxml 插入 `<bee-error wx:elif="{{loadError}}" message="账本列表加载失败" retry-text="重新加载" bind:retry="retryLoadLedgers">`，新增重试方法。与成员页对齐 | **P0** |
| L-2（新发现 P1） | **loadLedgers 无 requestId 竞态守卫**：函数 :111-157 无序号保护，调用点密集（whenLoginReady :75、onShow :84、下拉 :636、切账本 :178/:183、弹窗 :507/:624/:411），慢请求后到会用旧列表覆盖新列表 | 函数头 `const seq=this._loadSeq=(this._loadSeq\|\|0)+1`，setData 与 catch 前加 `if(seq!==this._loadSeq)return;`（对照 index.js:372/451、members.js:33/55/75 正面范式） | P1 |
| L-双toast（P1） | 写调用 `ledgers.js:478/486/490/496/610` 未传 `showError:false`，catch（:508/:625）再弹一次 | 统一补 `showError:false` | P1 |
| L-自动切换（P1） | 删除当前账本后自动切到第一本（:493-499）只提示「已删除」，用户回首页发现账本变了却无解释 | toast 改「已删除，已切换到「账本A」」 | P1 |
| L-3（新发现 P2） | `onSelectLedger`（:162-185）无 busy 锁，双击可在途重复触发，`wx.showLoading`/`hideLoading` 交错；且切账本未失效首页缓存 | 加实例字段同步锁；成功后 `app.invalidateDashboardCache(oldLedgerId)` | P2 |

### 2.2 信息层级 / 交互 / 视觉

- **H-V2-1（P2）** 选中态 `.ledger-card/.active-card` 被 `ledgers.wxss:175-190` 与 `:578-584` 重复定义、三处覆盖，改样式易「改了不生效」；合并为单一选中态定义。
- **H-V2-2（P2）** `ledgers.wxss:143-168` 硬编码黄 spinner 为死代码（实际用 `<bee-loading>`，wxml:10）；members/invite 同类闲置 spinner 一并删。
- **切换用原生 `wx.showLoading`（:172-175）**（P2）与全站 bee-loading 风格不一，toast 紧随有「转圈—toast」闪切感。
- **弹窗无退出动画**（P2）：`ledgers.wxml:91,158` 同首页问题。
- **触控热区**（P2）：`ledgers.wxss:279-282`「···」约 56rpx、`:326-333`「切换至该账本」偏小。
- **正面**：加载态已用 bee-loading、遮罩走全局令牌（wxss:370-372）、按钮用令牌高度（:564）、草稿放弃有确认——四页中最规范，可作对齐基准。

---

## 3. 成员管理（members，含邀请成员信息）

### 3.1 高危操作确认（P0，最严重）

**M-1（P0，根因比前两阶段描述更严重）**：`members.js:107-115` 先把自定义 `confirmModal.visible=true` 写入 data（wxml:287-296 的 bee-confirm 立即显示），紧接着 `:117-129` 又调原生 `wx.showModal`。原生 success 仅在 `result.confirm` 时隐藏自定义弹窗并执行（:123-126）；**点「取消」时 success 什么都不做，自定义弹窗保持 visible、`execute` 闭包仍在 data 里** → 用户随后点自定义「确认」触发 `onConfirmModalAction`（:131-136）→ `execute()` → 已取消的高危操作照样执行。移除成员、调整权限、转移所有权、退出账本、撤销邀请全部走此路径。经核验该缺陷在 HEAD 已存在，非本次改动引入。

- **修法（推荐 A）**：删除 `members.js:117-129` 整段 `wx.showModal`，统一走 bee-confirm（与 ledgers/invite 一致）。`:87-89` 的 sequence 守卫保留（防确认期间切账本执行旧操作）。
- **回归高风险**：`members-page.test.js:16` mock 用 `showModal(options){options.success({confirm:true})}` 自动确认，`:33-36` 与 `:49-56` 两处断言依赖原生回调——改为 A 后须改为 `p.onConfirmModalAction()` 驱动并保留 sequence 断言。

### 3.2 状态反馈 / 信息层级 / 视觉

| ID | 问题诊断 | 优化建议 | 优先级 |
| --- | --- | --- | --- |
| M-无账本误报 | `members.js:59` `!ledgerId` 时置 `error:true`，wxml:37 bee-error 显示「成员信息加载失败，请检查网络」，实际原因是「未选择账本」，重试无效 | 区分两种状态，无账本显示空态「还没有可管理的账本，请先创建或加入」 | P1 |
| M-toast笼统 | `members.js:94` 移除/调权/转移/撤销统一「操作成功」，用户不知对谁生效 | 按操作差异化文案，如「已将「成员A」设为只读访客」 | P1 |
| M-状态组件不一（H-V3-10） | `<bee-error>`（wxml:37）与手写 state-box（:106-109 邀请子列表、:246-249 账本选择器）并存，一页三种错误样式 | 统一 bee-error（支持 small/inline） | P1 |
| M-V4 | **危险色自造一套红**：`#E03131` 通篇使用（wxss:605/682/825/1382/1238），全局 `--bee-danger:#DC2626` 零引用 | 统一 `var(--bee-danger)` 及 soft 派生 | P1 |
| M-V5 | **主色硬编码黄**：`rgba(248,201,28,*)` 大量写死（wxss:82/253/380/1014/1113 等），主题切换后不跟随 | 换 `var(--bee-primary-soft-*)` 动态令牌（appearance.js:88 已注入全档位） | P1 |
| M-V6 | **一页七种按钮高度**：72/56/96/92/104/88rpx（wxss:287/600/645/679/783/471），全局为 88rpx | 主/次收敛 88rpx/24rpx，危险次级用描边；「更多···」保留 88rpx 圆热区 | P1 |
| M-V2/V3 | 所有权转移待确认条用主色黄底（wxss:237-245）弱化警示；成员权限描述 nowrap 截断（wxml:77-80）且 role-tag/owner-pill 重复表达身份 | 警示条改 liability 系 + 竖条/图标；身份用「圆点+短标签」，完整描述允许两行 | P2 |
| M-2（新发现 P2） | `members.js:101` `wx.navigateBack()` 无兜底，深链直达栈底退出后停在已退出账本页 | 加 `fail:()=>wx.switchTab({url:'/pages/index/index'})`（对照 invite.js:228-232） | P2 |
| M-V11 | 撤销邀请热区 56rpx（wxss:597-604，虽有 aria-label）；抽屉 wx:if 无退出动画 | 补热区、改退出动画 | P2 |

- **正面（务必保留）**：`members.js:21-22` onShow 仅 `_wasHidden` 时重载、`_selectedId` 跨隐藏保留；`:80` 邀请码 `formatGroupedCode` 分组；safety-area（wxss:8/716/926）到位。重构时勿「顺手统一」成无条件重载。

---

## 4. 邀请 / 加入账本（share/invite）

**整体评价**：四页中反馈与令牌化程度最高，主体问题（复制三重冗余、无撤销、无完成出口、非 owner 置灰无替代路径、硬编码黄、无分享预览、无内联错误态）在当前代码**均已修复**，可作为其他页面的反馈范式。

| ID | 问题诊断 | 优化建议 | 优先级 |
| --- | --- | --- | --- |
| I-复制无反馈 | `invite.js:149-153` `onCopyCode` 调 `wx.setClipboardData` 无 success toast，点「点击复制」后无确定反馈 | success 加 `wx.showToast({title:'邀请码已复制'})` | P2 |
| I-卡死态 | `invite.wxml:18-20` 账本不可用仅一行字无按钮，`invite.js:87-90` catch 只 toast 一次后停此态 | 补「返回首页 / 重试」按钮 | P2 |
| I-切换突兀 | segmented control 有 transition（wxss:70），内容区 `wx:if` 瞬切生硬（wxml:14/148/158/180） | 内容区加淡入 0.18s | P2 |
| I-触控 | 「粘贴」min-height 64rpx（wxss:649-660）、tab-option 76rpx（:59-71）< 88rpx | 补 88rpx | P2 |
| I-V4-1 | 结果页三个管理入口挤一行、字号仅 23rpx（wxml:137-141/wxss:586-605），长文案折行 | 改纵向列表/两行，字号 ≥26rpx，破坏性操作用危险色 | P2 |
| I-微风险 | `onGenerateInvite`(:136)/`onConfirmResetInvite`(:184) await 后未查 `_unloaded`，退页后仍 setData | 补 `if(this._unloaded)return;`（对齐 :68/:88/:282 风格） | P2 |

- **正面范式（建议推广）**：`invite.js:19-28` 六类错误差异化文案 + 重试入口；`:281/:283` 防过期预览覆盖；`:303-311` 写超时不盲重试；各 busy 字段完整；`resolveInviteId` 兜底反查（:159-166）；导航栈兜底（:228-232）。

---

## 5. 跨页与路由

| ID | 类别 | 问题诊断 | 优化建议 | 优先级 |
| --- | --- | --- | --- | --- |
| G-双toast（系统性） | 反馈 | `cloud.js:25` showError 默认 true；约定（:4-9）是页面统一反馈，但首页删除、账本多处写调用遗漏，形成重复 toast | 全局排查所有写调用补 `showError:false`，错误出口唯一化 | P1 |
| G-语义色 | 反馈 | **误判，不改**（见 §0）：收入红/支出绿是既定可反转映射，已隔离 liability/danger 令牌；正确动作是核验危险/负债操作走对令牌（当前符合），并用文字/图标兜底利好色弱用户 | 保持现状 | — |
| G-守卫静默跳转 | 切换突兀 | `app.js:42-47` 未登录访问非首页直接 switchTab 回首页，无提示；`:50-52` 深链邀请码先存 pending，登录成功后 `index.js:96-100` 自动跳邀请页，用户「闪一下回首页/突然跳走」不知原因 | 跳转前 toast「请先登录」；深链跳转前给「正在打开邀请…」过渡或落首页后可点卡片 | P2 |
| G-主题订阅重复 | 一致性 | 全局包装 `app.js:56-63` onShow 订阅 appearance，同时 ledgers.js:74/members.js:18/invite.js:60 再订阅、onShow 又 applyTheme，一次变化最多 2 次 applyTheme + 2 次 setNavigationBarColor（index.js:239-251 已有 `_lastAppliedTheme` 去重） | 删三页各自订阅或复制去重守卫；须整包回归主题测试 | P2 |
| G-1（需授权） | 幂等 | `cloud.js:31/40` requestId 只被云函数用于日志（index.js:139-141/202-207），handler 未做幂等去重；超时重试（Promise.race 不取消云端操作）存在写操作重复执行风险 | 客户端 busy 锁（成本最低）；服务端幂等需唯一索引/去重集合，**需部署授权，单独立项** | P2 |
| G-无障碍横向 | 无障碍 | 触控 <88rpx：index.wxss:61/143/182、members.wxss:600、ledgers.wxss:280/332、invite.wxss:650/62；读屏缺失：index.wxml:150、ledgers.wxml:92/159、members.wxml:146 弹层无 `role="dialog"/aria-modal` | 定点补齐；复用 members.wxss:597-626 `::after` 外扩范式 | P2 |
| G-正面 | 竞态 | index.js（requestId :372/451）、members.js（sequence :33/55/75）、invite.js（预览比对 :281）防护完善 | 保留；ledgers.js 补齐（L-2） | — |

---

## 6. 跨页视觉一致性小结（令牌规格对照）

| 维度 | 全局规范 | 首页 | 账本 | 成员 | 邀请 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 主按钮高度 | 88rpx | 80/84/72 | 88 ✓ | 72/56/96/92/104 ✗ | 88 ✓ | 成员页最差 |
| 按钮圆角 | 24rpx | 30/36 | 24 ✓ | 全胶囊为主 | 24 ✓ | 差 |
| 卡片圆角 | 32/44rpx | 44 | 32 | 36/32/40 | 36/44 | 32~50 五套 |
| 遮罩 | `.48 + blur8` | 三套 ✗ | 令牌 ✓ | 无模糊 ✗ | bee-confirm ✓ | 差 |
| 危险色 | `--bee-danger` | 混用 | ✓ | `#E03131` 自造 ✗ | ✓ | 三套红 |
| 主题黄硬编码 | 动态令牌 | 少量 | 少量 | 大量 ✗ | 已改 ✓ | 成员页为主 |
| 状态组件 | 四件套已注册 | 手写 | bee-loading（无 error） | 混用 | 规范 ✓ | 首页/成员/账本待统一 |
| 安全区 | safe-area | ✓ | ✓ | ✓ | ✓ | 良 |

**三条结论**：① 先做规格收敛（按钮 88/24、卡片 32、遮罩令牌、危险色 `var(--bee-danger)`），即可消除大部分跨页「手感」差异；② **成员页是令牌化最薄弱环节**，作为第一落点，账本/邀请页作基准；③ 状态组件族四页四种用法，优先接入 app.json 已注册组件。

---

## 7. 实施优先级与分批落地

### 批次 A（P0 · 先修「会做错事」，不动视觉）
1. H-1 虚构账户：`index.js:682` 改 `|| ""`、`index.wxml:277` 去兜底
2. M-1 成员页双确认：删 `members.js:117-129` 原生 modal，统一 bee-confirm
3. P0-3 / L-1 账本页错误态：`loadError` + bee-error + 重试
4. H-3 双 toast：`index.js:922`、`ledgers.js:478/486/490/496/610` 补 `showError:false`
- **回归**：`npm test` 全量；重点改 `members-page.test.js` 三处 modal 驱动；真机验「取消高危操作后不再执行」「无账户记录不显示账户胶囊」「断网进账本页显示错误+重试」。

### 批次 B（P1 · 状态与竞态契约）
5. L-2 账本列表 sequence 守卫
6. H-2 首页 refreshing 反馈（只加 UI 绑定，不动快照 setData 字段）
7. H-5 首页/成员页手写空态换 bee-empty/bee-error
8. M-无账本误报、M-toast 差异化
9. 成员页危险色/主题黄/按钮高度令牌收敛（M-V4/V5/V6）
- **回归**：`home-toolbar.test.js:334`、`ledgers-modal-theme.test.js`、`ui-ux-five-screens.test.js`；真机验切月缓存命中显示「更新中」。

### 批次 C（P2 · 交互一致性，视觉打磨放最后）
10. L-3 切账本 busy 锁 + 缓存失效；M-2 导航兜底；I-1 `_unloaded` 守卫
11. H-4 四页弹窗退出动画 + bee-confirm/bee-action-sheet 同步改造
12. H-6/G-无障碍 热区与 aria-label 定点补齐
13. G-主题订阅去重（单独验证）；I 邀请页打磨
- **回归**：触控与主题全部测试；逐屏截图（进出动画、深色、小屏安全区）。

### 批次 D（需授权的云端项，单独立项）
- G-1 requestId 幂等落库；任何集合索引/部署动作按 AGENTS.md 取得明确授权后执行。
- 注：`inviteId` 已在 `ledger.handler.js` 实现，无需重复申请；语义色 H-7 判为误判，不纳入任何批次。

---

## 8. 回归风险速查（硬断言测试）

| 改动 | 高风险测试 | 注意点 |
| --- | --- | --- |
| M-1 删原生 modal | `members-page.test.js:16,33-36,49-56` | 改 `onConfirmModalAction()` 驱动，保留 sequence 断言 |
| H-2 refreshing | `home-toolbar.test.js:249-280,334-380` | 静默刷新不得新增快照字段；切 Tab 不得重复 setData |
| H-4 弹窗改造 | `phase2-touch-targets-a11y.test.js:97-104`、`ledgers-modal-theme.test.js`、`ui-ux-five-screens.test.js:383-419` | 保留 88rpx 关闭热区、aria-label、主题绑定 |
| G-主题去重 | `index-theme-scrollbar.test.js:96-155`、`app-appearance.test.js`、`theme-coverage.test.js` | 主题调用次数与 setNavigationBarColor 断言 |
| 邀请页文案/URL | `ui-ux-five-screens.test.js:139-165`、`invite-ui.test.js`、`ledger-invite-entry.test.js:15` | 错误映射文案、入口 URL 含 ledgerName |
| 账本弹窗/草稿 | `ui-ux-five-screens.test.js:254-305`、`ui-interaction-uniform.test.js:72-108` | 码点限制 8/80、discard 流程 |

> 真机视觉（主题、深色、折行、安全区、进出动画）自动化无法客观判定，需在微信开发者工具逐屏截图确认。
