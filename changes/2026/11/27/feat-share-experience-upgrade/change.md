# 变更归档：蜜记账本（BeeCount）分享体验升级（feat-share-experience-upgrade）

## 1. 目标与问题边界（Problem & Boundaries）

- **背景与现象**：结合真机实拍截图与参考案例，原分享卡片存在标题重复品牌名折行、封面文字过多像微缩表单、账单卡片直接暴露收支数字等体验问题。本次重构统一采用**方向 2（蜜光撞色 · 双区聚焦风）**极简品牌封面，搭配单行短标题与「点开再看」权限回落策略。
- **范围定义**：
  - **In-scope**：生成 6 张方向 2 静态封面（`share-{brand,invite,monthly,annual,record}-5x4.png` 600×480 + `share-brand-1x1.png` 500×500）与 `brand-assets/mp_avatar_512.png`；更新 `utils/share.js` 全站短标题与配置；`app.js` 全局默认兜底；后端 `invite/preview` 补充 `expiresAt`/`ledgerType`；邀请页/成员页/`first-ledger` 升级；「关于蜜记」推荐入口；月报/年报/单笔账单移除冗余离屏 5:4 动态账单卡片绘制，改用极简静态封面并实现 `fromShare=1` 同账本成员直达、非成员优雅落首页；保留月报/年报/单笔长图海报及全局隐藏强锁定；并将月报、年报、单笔账单三处海报分享弹窗整合为单屏聚焦布局（移除「微信卡片」独立 Tab 与 `bee-action-sheet` 中转，统一左键「保存到相册」保存长图、右键「分享给好友」`open-type="share"` 直接转发极简微信卡片）。
  - **Out-of-scope**：不改变既有账本权限模型、邀请 24 小时有效期与登录守卫契约；不改动线上数据库索引/安全规则；不执行 `git commit`/`git push`/小程序提审上线。

## 2. 方案决策与影响分析（Decisions & Plan）

- **Canonical Owner**：`miniprogram/utils/share.js` 统一管理主体、朋友圈与邀请分享配置、超长文本截断、紧边 Logo 绘制及 `describeInviteError`；`pkg-report/utils/share-card-image.js` 管理月/年报 5:4 与 1:1 导出；`pkg-record/utils/record-poster.js` 管理单笔账单海报与 5:4 卡片。
- **Fail-closed 失败语义**：
  - 邀请码过期或缺失时，`onShareAppMessage` 自动退回主体分享，不把失效邀请发出；
  - 报表与单笔账单 5:4 卡片引入代次号 `_shareCardSeq`，切换账本/账期/隐私或页面卸载后旧异步回调直接丢弃；
  - 单笔账单全局 `hideAmounts` 开启时强制锁定导出与卡片脱敏，禁止「临时显示」绕过全局隐私；
  - 微信卡片与朋友圈分享路径不携带敏感记录 ID 或账本 ID。
- **影响面清单**：
  - 静态资源：`miniprogram/images/share/share-brand-5x4.png`、`share-invite-5x4.png`、`share-brand-1x1.png`、`brand-assets/mp_avatar_512.png`。
  - 客户端：`miniprogram/utils/share.js`、`app.js`、`pages/share/invite.*`、`pkg-ledger/members/members.js`、`components/first-ledger/index.js`、`pkg-report/utils/share-card-image.js`、`pkg-report/report/share_card.*`、`pkg-report/report/annual_report.*`、`pkg-settings/settings/about.*`、`pkg-record/utils/record-poster.js`、`pkg-record/record/detail.*`。
  - 云函数：`cloudfunctions/yueji/handlers/ledger.handler.js`（`previewLedgerInvite` 返回 `expiresAt` 与 `ledgerType`）。

## 3. 改动实施与验证证据（Execution & Verification）

- **实施分支**：`feat/share-experience-upgrade`。
- **分层验证记录**：
  1. **本地单元测试**：`npm test` 全量通过（含 `tests/share-experience.test.js` 新增海报弹窗单屏整合静态契约守卫、`tests/dark-mode-phase2-3.test.js`、`tests/audit-and-part2-regression.test.js`）。
  2. **静态语法与模板检查**：`node --check` 校验所有新增及修改 JS 文件无语法错误；`node tools/account-assets-template-parse.mjs` 校验全部修改 WXML 文件无重复属性。
  3. **待执行（需用户环境）**：微信开发者工具编译与模拟器检查、授权云环境部署 `yueji`（当前环境未配置 `installPath`/`envId`/`projectPath`）、iOS/Android 真机 5:4 卡片与 1:1 朋友圈与相册保存验证、微信公众平台后台上传 `brand-assets/mp_avatar_512.png`。
- **回滚方案**：所有改动集中于独立分支 `feat/share-experience-upgrade`，`app.js` 仅在页面未定义时注入默认分享，云函数 `previewLedgerInvite` 仅新增只读返回字段，可安全向后兼容与整分支回退。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- **持久事实回写**：已同步更新 `AGENTS.md` 第 8 节「分享与品牌资产契约」，记录 `utils/share.js`、`images/share/` 5:4/1:1 封面与单笔账单海报隐私契约。
- **Harness 用例映射**：沉淀 `tests/share-experience.test.js`（覆盖静态封面尺寸/体积、口令与过期拦截、全局默认兜底、`previewLedgerInvite` 字段、月/年报 5:4 Logo 与 `hideIncome` 联动、单笔海报隐私锁定）。
