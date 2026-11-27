# 蜜记账本（BeeCount）微信小程序

> **蜜记账本**是一款轻快温暖的个人与家庭记账小程序。支持多人共享账本、账户净资产管理、智能分类与预算洞察。像小蜜蜂采蜜般积攒点滴财富，界面纯净无干扰，3秒轻松随手记，让每笔收支清晰明了，见账心悦。

项目基于微信原生小程序与微信云开发构建，前端采用原生 JavaScript/WXML/WXSS 开发，后端通过统一云函数 `yueji` 处理身份登录、账本协同、收支记账、账户资产、分类统计与预算分析等业务。实际可用能力取决于所选云开发环境、用户身份、账本权限以及数据库配置。

## 品牌与视觉规范

- **品牌色彩体系**：主色调为暖蜜金 `--bee-primary: #F8C91C`，搭配曜石黑 `#111827` 与画板浅灰 `#F5F6F7`；辅助语义色包含支出翡翠绿 `#22C55E`、收入珊瑚红 `#EF4444`、转账智慧蓝 `#3B82F6`。
- **品牌图标系统**：
  - **应用图标（App Icon）**：微信公众平台头像使用满版无圆角暖蜜金渐变底 + 中心 70% 安全圆的 `brand-assets/mp_avatar_512.png`（`miniprogram/images/logo_512.png`、`launcher_legacy.png` 为历史遗留）。
  - **应用内徽标（Transparent Logo）**：透明背景高清矢量与位图（`miniprogram/images/logo.svg`、`bee.svg`、`logo_216.png`、`logo2.png`），用于首页导航栏、登录门禁、空状态插图、关于页面及海报 Canvas 导出。
  - **分享封面素材（Share Covers）**：统一采用方向 2（蜜光撞色）极简静态封面，包含 5:4 微信聊天卡片（`miniprogram/images/share/share-{brand,invite,monthly,annual,record}-5x4.png`）与 1:1 朋友圈封面（`share-brand-1x1.png`），封面不暴露账单金额明细。

## 功能概览

首页使用自定义底部导航：**明细、洞察、记账、资产、我的**。

| 模块 | 当前代码提供的能力 |
| --- | --- |
| 明细与记账 | 收支和转账记录的创建、列表、搜索、详情、编辑、删除，以及单笔账单票据海报与分享 |
| 账本协作 | 创建、切换、编辑和删除账本；邀请、加入、退出、成员移除及角色管理；所有权转移 |
| 洞察与预算 | 仪表盘、收支与分类分析、期间对比、预算设置；日历、月度/年度报告统一单屏海报分享弹窗（高清长图保存相册 + 简约微信卡片转发，同账本成员直达、非成员落首页，支持金额脱敏） |
| 资产与分类 | 账户管理、账户记录、净资产趋势；分类管理 |
| 个人与外观 | 个人资料、主题/外观设置、帮助中心、意见反馈、「关于蜜记」推荐好友入口与全站默认分享兜底 |
| 数据导出与导入接口 | 页面提供 CSV 导出；云函数还提供账单导入、预览、模板、取消和清理等接口，但 `app.json` 当前未注册独立的导入页面 |

> 能力说明根据当前页面路由和云函数实现整理，不代表云端已部署、数据库已配置或所有场景均已验证。导出页对单次请求有分页上限，完整性请结合实际数据量核实。

## 项目结构

```text
├── miniprogram/                         # 微信原生小程序，项目配置指定为小程序根目录
│   ├── app.js / app.json / app.wxss      # 应用入口、页面注册与全局样式
│   ├── pages/                            # 主包 TabBar 页及邀请落地页
│   ├── pkg-record/、pkg-report/、pkg-ledger/、pkg-settings/  # 普通分包（记账/详情/搜索、报表海报、账本/预算、设置/导出）
│   ├── components/                       # 可复用组件
│   ├── custom-tab-bar/                   # 自定义底部导航
│   ├── utils/                            # 云调用、外观、格式化、分享配置及存储相关工具
│   └── images/（含 images/share/）、icons/  # 图片、分享封面与图标资源
├── brand-assets/                         # 微信公众平台头像等品牌母版资产
├── changes/                              # Feature 与 Bugfix 工程变更归档
├── cloudfunctions/
│   └── yueji/                            # 统一云函数
│       ├── index.js                      # 云函数入口及路由
│       ├── handlers/、actions/           # 业务处理
│       ├── policies/                     # 访问策略
│       ├── validators/、shared/          # 参数校验与公共逻辑
│       ├── config.json                   # 超时及 OpenAPI 权限配置
│       └── package.json                  # 云函数依赖
├── tests/                                # Node.js 自动化测试
├── package.json                          # 根目录测试脚本
└── project.config.json                   # 微信开发者工具项目配置
```

## 环境要求

- 微信开发者工具及具备云开发能力的小程序 AppID。
- 本地 Node.js；自动化测试使用 Node.js 内置 `node:test`，无需根目录 npm 依赖。
- 微信云开发环境，以及按代码使用情况配置的数据库集合、访问权限和索引。

`project.config.json` 当前将 `miniprogram/` 配置为小程序根目录、`cloudfunctions/` 配置为云函数根目录，基础库版本为 `3.3.4`。配置文件中存在项目 AppID；部署或在其他账号下运行时，应在微信开发者工具中使用自己有权限的 AppID，避免将项目配置中的标识当作可复用凭据。

## 本地运行与部署

1. 使用微信开发者工具导入仓库根目录，并确认项目 AppID 与当前账号权限。
2. 在开发者工具中开通或选择云开发环境。前端 `miniprogram/app.js` 调用 `wx.cloud.init` 时未显式指定 `env`；云函数通过 `cloud.DYNAMIC_CURRENT_ENV` 使用当前环境。请确认开发者工具当前环境与云函数部署环境一致。
3. 在云开发控制台创建并检查代码所需集合、权限与索引。当前代码引用的集合包括 `users`、`ledgers`、`records`、`categories`、`accounts`、`ledgerInvites`、`ledgerOperations`、`feedbacks` 和 `errorLogs`。索引及安全规则应结合实际查询与访问控制配置，不要为测试而开放生产数据。
4. 在开发者工具中对 `cloudfunctions/yueji` 执行「上传并部署：云端安装依赖」。依赖由该目录的 `package.json` 声明：`wx-server-sdk` 和 `xlsx`；`config.json` 设置云函数超时为 20 秒，未声明 OpenAPI 权限。
5. 编译运行小程序，检查登录、账本与账单读写；使用不同账号和真机验证邀请、成员权限、分享及数据导出等关键场景。

首次进入时由用户点击微信资料授权并登录，资料授权成功且默认账本确认后才开放业务页面。授权昵称仅在首次创建账号时作为初始昵称；后续启动恢复已授权的登录状态，已有自定义昵称不会被覆盖。首页按账号和账本缓存最近查看月份的数据 10 分钟，并在前台静默刷新；客户端对登录初始化和首页明细读取设有 10 秒等待上限，超时后可重试或重新检查。排查云端调用时，可结合开发者工具控制台、云函数日志和 `errorLogs` 集合。

## 发版与体验版上传

仓库根目录提供了跨平台发版脚本 `uploadMiniProgram.ps1`（PowerShell）、`uploadMiniProgram.cmd`（CMD）与 `uploadMiniProgram.sh`（Bash），用于同步项目版本号、通过微信开发者工具 CLI 上传小程序**体验版**，并将版本文件变更自动提交并推送到 Git。

### 手动执行示例

```powershell
# Windows PowerShell
.\uploadMiniProgram.ps1 -v "0.0.4" -d "优化账单详情页打开速度"

# 仅预览将修改的文件与执行的命令（不实际修改与上传）
.\uploadMiniProgram.ps1 -v "0.0.4" -d "优化账单详情页打开速度" -DryRun
```

```cmd
:: Windows CMD
uploadMiniProgram.cmd 0.0.4 "优化账单详情页打开速度"
```

```sh
# macOS / Linux / Git Bash / WSL
./uploadMiniProgram.sh -v "0.0.4" -d "优化账单详情页打开速度"
```

- **同步范围**：自动更新 `miniprogram/pkg-settings/settings/about.js` 的 `version` 与 `miniprogram/pages/mine/mine.js` 的 `appVersion`，随后执行微信开发者工具 CLI `upload` 并提交推送上述版本文件。
- **环境变量**：未设置 `installPath` 时脚本会自动探测常见微信开发者工具 CLI 路径；未设置 `projectPath` 时默认使用仓库根目录。

### 协作开发 / AI Agent 发版约定

在某个阶段代码完成开发后，向协作 Agent 明确提出“发版”或“将功能上线”时，Agent 将按 [spec/release-workflow.md](./spec/release-workflow.md) 自动调用根目录 `uploadMiniProgram` 脚本：

- **版本号规则**：用户指定版本号时直接使用指定值（例如“发版 0.0.1 版本”）；未指定时自动读取当前版本并将修订号递增 `+1`（例如 `0.0.3` → `0.0.4`）。
- **版本说明规则**：用户指定发版说明时原样采用（例如 `说明是“ui进行了升级”`）；未指定时自动汇总本次开发的功能说明或本批次未提交代码改动作为版本说明。
- **云函数自动部署**：若本次改动涉及 `cloudfunctions/yueji/`，Agent 会在本地校验后自动调用根目录 `uploadCloudFunction.sh` 部署 `yueji` 云函数（依赖 `installPath`、`envId`、`projectPath` 环境变量；发版时先部署云函数再上传体验版）。
- **范围边界**：`uploadMiniProgram` 仅完成**小程序前端体验版上传**与版本文件 Git 提交推送，体验版上传与云函数部署均不等同于微信审核提交、正式版发布或真机验收通过。

## 测试

在仓库根目录执行：

```sh
npm test
```

也可以直接执行：

```sh
node --test tests/*.test.js
```

测试主要覆盖外观、个性化、海报、分享体验升级（封面素材、文案与权限回落、单屏海报弹窗静态契约 `tests/share-experience.test.js`）、存储迁移以及部分页面行为。自动化测试不能替代微信开发者工具编译、云环境配置、权限核查和真机验证。

## 界面截图

仓库目前没有适合 README 展示的真实产品截图，因此暂不使用占位或其他来源的图片。后续可在开发者工具或真机中截取核心页面，先移除个人账单等敏感信息，再将图片加入仓库并在此引用。
