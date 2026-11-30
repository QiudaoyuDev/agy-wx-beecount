# BeeCount 微信小程序 UI 与交互设计规范

本规范定义蜜记账本微信小程序的界面设计、主题适配、组件复用与原型交付标准，与 [brand-spec.md](../brand-spec.md) 及 [miniprogram/app.wxss](../miniprogram/app.wxss) 保持同步。

## 1. 视觉真源与设计令牌

- **样式真源**：全局令牌定义于 [miniprogram/app.wxss](../miniprogram/app.wxss) 的 `page` 选择器下，品牌调性与图标协议见 [brand-spec.md](../brand-spec.md)。
- **核心语义令牌**：
  - 品牌与画布：`--bee-primary`（默认 `#F8C91C`）、`--bee-on-primary`（`#111827`）、`--bee-canvas`（`#F5F6F7`）、`--bee-canvas-solid`（`#F5F6F7` / `#0E1116`）、`--bee-surface`（`#FFFFFF`）、`--bee-surface-solid`（`#FFFFFF` / `#181C23`，无模糊浮层/弹窗/引导页专用，换肤模式保持不透明）、`--bee-soft`（`#F3F4F5`）、`--bee-divider`（`#ECEEEF`）。
  - 文本层级：`--bee-text-primary`（`#111827`）、`--bee-text-secondary`（`#6B7280`）、`--bee-text-muted`（`#9CA3AF`）。
  - 收支与状态语义：`--bee-income`（默认红 `#EF4444`）、`--bee-expense`（默认绿 `#22C55E`）、`--bee-transfer`（`#3B82F6`）、`--bee-liability`（`#D97706`）、`--bee-danger`（`#DC2626`）。
  - **禁止规则**：新代码一律使用 `--bee-income` / `--bee-expense`，禁止使用已弃用的反向别名（`--expense-red` / `--income-green`），也不得根据主色推断金额颜色。位于 `var(--bee-primary)` 按钮内的黑描边 SVG 需配合 `.bee-icon-on-primary`（由根节点 `.primary-ink-light` 自动适配深色自定义主色）。
- **尺寸与层级阶梯**（750rpx 设计基准）：
  - 圆角：`--bee-radius-card: 44rpx`、`--bee-card-radius-compact: 32rpx`、`--bee-radius-control: 26rpx`、`--bee-radius-button: 30rpx`（或 `24rpx`）、`--bee-radius-sheet: 50rpx`。
  - 触控与留白：`--bee-page-inset: 34rpx`、`--bee-touch-target: 88rpx`（44px 最小触控热区）。
  - 层级：`--bee-z-background: -1`、`--bee-z-content: 0`、`--bee-z-nav: 100`、`--bee-z-tabbar: 500`、`--bee-z-sheet: 1200`、`--bee-z-modal: 1300`、`--bee-z-action-overlay: 9000`、`--bee-z-toast: 12000`（组件内部引用，页面不手写魔数）。

## 2. 主题、皮肤与动效契约

- **唯一状态源**：[miniprogram/utils/appearance.js](../miniprogram/utils/appearance.js)。
- **皮肤与反转**：支持皮肤 `none / anniversary / anniv_cake / aurora / mountains` 及 `incomeIsRed` 收支色反转；绑定皮肤锁定展示主题色时不得覆盖 `userChosenPrimary`。
- **页面与组件透传**：页面根节点保留 `appearance-root` 与 `style="{{appearance.style}}"`；存在样式隔离的自定义组件必须显式接收并绑定 `appearanceStyle`。
- **动效节制**：背景动效遵守 `animationEnabled` 与 `appearanceVisible`，页面隐藏时停止持续动画。

## 3. 统一组件与交互边界

优先复用 `miniprogram/components/` 现有组件族，保持全站加载、空态、错误与弹窗体验一致：

- **状态组件**：`bee-loading`、`bee-skeleton`、`bee-empty`、`bee-error`。
- **Loading 视觉分级标准（L0–L3）**：
  - **L0 零感知**：命中新鲜缓存（当月 2 分钟 / 历史期 10 分钟 / 元数据 5 分钟且版本未变）或纯本地可计算结构（如日历 1~31 号网格）直接 0ms 渲染，禁止展示 loading。
  - **L1 保留结构 + 局部过渡**：同页切换维度（首页切月、日历切月等）未命中缓存时，保留导航栏、年月选择器、日历网格或汇总卡框架，仅在变化区域展示轻量 `bee-loading(inline)`（推荐配 150ms 防闪烁延迟），禁止用全屏遮罩或整页骨架抹掉稳定 UI。
  - **L2 首屏骨架 / 整体同步浮层**：仅限首次冷启动无任何可用快照，或切换账本持久化等跨账本上下文切换。
  - **L3 阻断式 Overlay**：仅限写操作提交与海报导出等不可中断任务，统一走 `utils/loading.js`（200ms 延迟 / 350ms 最小展示 / 3500ms 慢请求安抚），读请求禁止传 `loadingText`。
- **交互弹窗组件**：`bee-action-sheet`、`bee-confirm`。
  - 组件只负责表现与事件派发，不直接调用云函数或业务接口。
  - 页面负责权限校验、目标 ID 绑定、`busy` 防重入与防误关闭；选项使用稳定 `id` 分支，不使用中文标签匹配。
- **原生流程边界**：微信原生授权、系统日期选择、文件选择、分享与相册保存权限流程，不以视觉统一为由强行替换。

## 4. 安全区、隐私与品牌资产

- **安全区与胶囊避让**：自定义导航栏必须适配状态栏高度与右上角胶囊按钮区域；底部内容与浮层避让 `custom-tab-bar` 及底部安全区。
- **全局金额隐私**：开启金额隐藏时，页面数字、复制文本、Canvas 海报、导出图片与分享卡片必须同步掩码；账本、月份、数据、主题或隐私切换时立即作废旧预览与缓存图片。
- **品牌资产**：应用内 UI 统一使用透明底小蜜蜂主体，功能图标使用 Lucide 风格线性图标；数据列表行禁止滥用大尺寸品牌 Logo。

## 5. 分包与原型交付约束

- **路由与包体**：主包仅保留 5 个 TabBar 页与 `pages/share/invite`；其余页面归属 `pkg-record`、`pkg-report`、`pkg-ledger`、`pkg-settings` 四个分包（[miniprogram/app.json](../miniprogram/app.json)），单包原始体积需安全低于 2MB 微信上限。
- **HTML 设计稿交付**：按 `.agents/skills/beecount-ui-design/SKILL.md` 执行，设计稿放于 `.docs/design/<feature>.html` 等忽略目录，覆盖小屏、皮肤/收支色切换、金额隐藏、加载/空/错/完成态，并附小程序实现验收点。
