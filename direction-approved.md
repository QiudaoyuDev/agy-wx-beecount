# 设计方向确认记录 (direction-approved.md)

## 1. 展示的方向与初稿
- **方向一【温润蜜巢 · 柔和协同】**：
  - 核心：暖蜜金（#F8C91C）主调 + 44rpx 大圆角卡片 + 彻底清理 72rpx 黄色蜜蜂大方块 + 32px 灵巧微触点 + 蜜巢入驻礼卡。
  - 原型路径：`design-demos/direction-1-warm-honey.html`
  - 截图路径：`design-demos/screenshots/direction-1-warm-honey.png`
- **方向二【极简精修 · 纯粹秩序】**：
  - 核心：极简白卡 + 1px 细线微分割 + 纯正排版分级 + 极度克制微操作框。
  - 原型路径：`design-demos/direction-2-minimal-order.html`
  - 截图路径：`design-demos/screenshots/direction-2-minimal-order.png`
- **方向三【现代模块 · 高效掌控】**：
  - 核心：深浅模块化卡片流 + 双格权限选择并列卡 + 状态徽标高对比。
  - 原型路径：`design-demos/direction-3-modern-modular.html`
  - 截图路径：`design-demos/screenshots/direction-3-modern-modular.png`

## 2. 用户选择的原话与决定
- **选择时间**：2026-11-20
- **用户选择原话**：
  > `(Recommended) 方向一【温润蜜巢 · 柔和协同】：暖蜜金主调 + 44rpx大圆角 + 清理大黄图换用精致密匙卡 + 32px微触点操作 + 温暖协同礼卡`

## 3. 执行策略与变更边界
- **成员管理 (`pages/members`)**：
  1. 彻底移除有效邀请列表项每行塞入的 `72rpx` 蜜蜂黄色大方块（`.invite-bee-icon` 和 `.invite-bee-img`），改为高辨识度的单行等宽密匙排版 + 微型权限胶囊色标（协作成员绿 / 访客灰），右侧配精致撤销胶囊。
  2. 彻底移除自定义撤销弹窗中的大蜜蜂图标，将撤销确认直接收敛接入页面底部的 `<bee-confirm>` 统一组件规范。
  3. 将成员列表右侧笨重的 `88rpx` 灰色大圆圈操作按钮（`btn-more-trigger`）瘦身收敛为 `60rpx` 左右的灵巧轻触点，不再与左侧头像争抢视觉重心。
  4. 优化所有者头像角标：移除语义不符的盾牌图标，换用优雅的皇冠/所有者身份标识。
  5. 优化顶部当前账本卡片与底部邀请按钮，统一遵循 44rpx 圆角与暖蜜金规范。
- **账本管理 (`pages/ledgers`)**：
  1. 统一卡片圆角为 `44rpx`（`--bee-radius-card`）并优化微阴影，使账本列表、状态标签（使用中/个人/共享）与成员管理、邀请页面卡片语言完全一致。
  2. 底部操作栏（加入账本、邀请成员、新建账本）按钮样式对齐统一规范。
- **协同邀请与加入 (`pages/share/invite`)**：
  1. 彻底清除生硬手绘伪拟物的 `.vector-book-icon` 与带有凹槽打孔的复古票券（`code-ticket` / `ticket-notch`）。
  2. 邀请函升级为与方向一原型完全一致的温馨“蜜巢协同卡”（`honey-invite-card`），内嵌 8 位高辨识度等宽邀请码，操作按钮为“复制邀请码”和“发送微信邀请函”。
  3. 统一使用 Lucide SVG 图标，权限选项卡片圆角统一为 `26rpx`。
