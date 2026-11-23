---
name: beecount-ui-design
description: 为蜜记账本（BeeCount）微信小程序的新页面、布局重组、入口移动及重要交互变化先制作可操作的 HTML 设计稿。也支持独立出稿或修改已有稿。
---

# BeeCount 微信小程序 HTML 设计

1. **读取真实基线与组件契约**：
   - 从当前仓库工作区读取目标页面（`miniprogram/pages/**` 或分包 `miniprogram/pkg-*/**`）、路由注册与分包配置（`miniprogram/app.json`、`miniprogram/custom-tab-bar/index.js`）。
   - 参考本项目的视觉与交互真源：`brand-spec.md`、`miniprogram/app.wxss`（`--bee-*` 设计令牌、750rpx 栅格、圆角/阴影/层级阶梯）、`miniprogram/utils/appearance.js`（主题主色、皮肤 `none/anniversary/anniv_cake/aurora/mountains`、收支色反转 `incomeIsRed`、卡片材质）、`miniprogram/components/`（`bee-action-sheet`、`bee-confirm`、`bee-loading`、`bee-skeleton`、`bee-empty`、`bee-error`、`bee-category-icon` 等）及 `spec/ui-design-spec.md`。
   - 记录当前基线 commit（`git rev-parse --short HEAD`）与变更范围。

2. **制作独立可交互 HTML 设计稿**：
   - 将主要入口、操作路径和关键状态做成单文件（或自包含）HTML，使用合成数据及小程序现有 UI 术语（如「明细」「洞察」「记账」「资产」「我的」、个人账本/共享账本、750rpx 对应 375px 移动端视口，预留顶部状态栏/胶囊安全区与底部 TabBar/安全区）。
   - 按改动需要呈现关键状态：小屏（320px/375px）、主题皮肤与 `incomeIsRed` 收支语义色切换、全局金额隐藏（`****`）、加载/骨架屏、空状态、错误态（含重试）及完成态。
   - 遵循品牌资产契约：应用内小蜜蜂主体使用透明背景，功能图标采用 Lucide 风格线性图标，不复用硬编码色值替代 `--bee-*` 语义令牌。

3. **存放位置、交付与验收点**：
   - 将 HTML 放在项目忽略目录中，例如 `.docs/design/<feature>.html`（不污染小程序源码包体积）。
   - 交付可直接在浏览器打开的本地 HTML 文件链接，并附上对应的**小程序实现验收点**（涉及页面/分包路径、`bee-*` 组件复用、`appearanceStyle` 透传、异步竞态/缓存失效、隐私掩码与原生弹窗边界）。

4. **阶段门禁与基线对齐**：
   - 只出设计或需先确认方案时，到此交付并等待用户确认；已授权连续实施时，交稿后按同一设计稿继续实现。
   - 已有确定设计时直接使用给定稿；后续实现、测试与评审引用同一设计稿与基线 SHA。
   - 注意：HTML 设计稿仅用于视觉与交互对齐，不代表微信开发者工具编译或真机渲染已通过。
