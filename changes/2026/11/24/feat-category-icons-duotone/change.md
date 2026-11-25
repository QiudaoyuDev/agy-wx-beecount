# 分类图标与整体 UI 升级重构（方案 A · 蜜糖双色 + Base64 SVG Data URI 引擎）

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：
  - 线上基线 `791ba4c` 采用「实心剪影 · 温暖鹅卵石」风格（6 组高饱和线性渐变 `pebbleBg` + 塑料感内高光 + 手写纯白剪影 `category-*.svg`）。在记账页 36 格与明细列表中高饱和色块堆积、视觉噪点重；选中态仅靠外圈 `4rpx #FFFFFF + 4rpx var(--bee-primary)` 细环，在暖珀等底色上极难辨识。
  - 预设粗白剪影与自定义反白 Lucide 细线风格割裂，且多处纯白图形语义失真（餐饮碗上双竖条、零食画成热咖啡杯、旅行画成指南针等）。
- **根因与连带缺陷**：
  - 小程序 `<image>` 不支持 CSS `color` 着色，导致预设被迫写死 `fill="#FFFFFF"`，进而在 3 处未包 `<bee-category-icon>` 的浅底弹窗/选择器（`pages/index/index.wxml:299`、`pages/record/editor.wxml:398`、`pkg-ledger/budget/budget.wxml:280`）出现**白底白图隐身**。
  - `pkg-settings/category/category.wxss` 存在 `44rpx` 嵌套圆角挤压与 `.btn-delete` 误用 `var(--bee-expense)`（默认红收绿支下删除按钮变绿）的问题。
- **变更边界**：
  - **In-scope**：`miniprogram/utils/category-svg.js`（新建 Base64 Duotone SVG 模板引擎）、`miniprogram/utils/icons.js`（升级 8 组「蜜记果园色系」）、`miniprogram/components/bee-category-icon/*`、41 个 `category-*.svg` 降级兜底同步更新、3 处白底隐身弹窗收口、`pkg-settings/category/*` 圆角与删除按钮语义色修复、`cloudfunctions/yueji/handlers/category.handler.js` 扩展 `gold/rose` 色族白名单、`tests/category-icons.test.js` 契约更新。
  - **Out-of-scope**：不修改 `BEE_LINE_ICONS` 既有自定义图标文件名映射与历史账单数据结构；不删除 `miniprogram/icons/category/` 下被旧代码/测试引用的自定义线稿文件。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  - **8 组清透「蜜记果园色系」**：保留原有 `amber/coral/azure/emerald/indigo/stone` 6 族并新增 `gold`（收入琥珀金）与 `rose`（医疗/礼金/长辈玫瑰莓），提供 `color`（主色）、`ink`（深色高对比图形墨）、`softBg`（清透浅底）、`softBorder`、`darkBg`、`darkInk`。
  - **Base64 SVG Data URI 双色引擎**：在 `miniprogram/utils/category-svg.js` 内置 41 个预设分类的 24×24 Duotone 路径模板（底层 `opacity="0.22"` 柔面 + 顶层 `stroke-width="1.9"` 圆润主线），按常态（`softBg` + `ink`）与选中态（`color` + `#FFFFFF`）动态生成 `data:image/svg+xml;base64,...`。
  - **五维门禁检查**：
    - *Canonical Owner*：`icons.js` 为色族与分类元数据唯一真源，`category-svg.js` 为预设双色图形真源，`bee-category-icon` 为全站唯一分类徽章渲染器。
    - *Minimum-Sufficient*：纯 JS UTF-8 Base64 编码同时兼容微信运行时与 Node 测试，零外部依赖。
    - *Same-Class Coverage*：全站 3 处裸 `<image>` 全部收口至 `<bee-category-icon>`；`category.wxss` 与 `category.handler.js` 联动同步。
    - *Failure Semantics*：未知图标安全降级到 `Shapes.svg` / `category-other`，不抛出异常。
    - *Clean Retirement*：移除 `bee-category-icon` 中对预设分类的 `pebbleBg` 渐变强依赖与 `isLegacyLine` 硬反转逻辑（仅保留对自定义 Lucide 线稿的反白兼容）。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点**：
  - `miniprogram/utils/category-svg.js`：新建 41 个预设分类的 24×24 Duotone Base64 SVG Data URI 模板引擎（纯 JS UTF-8 Base64 编码 + `URI_CACHE` 缓存）。
  - `miniprogram/utils/icons.js`：升级为 8 组「蜜记果园色系」（新增 `gold`、`rose`），补齐 `ink`、`color`、`softBg`、`softBorder`、`darkBg`、`darkInk`；同步更新 41 个 `miniprogram/icons/category/category-*.svg` 降级文件为对应色族 `ink` 的双色 SVG。
  - `miniprogram/components/bee-category-icon/*`：预设分类使用 Base64 Duotone Data URI（常态 `ink` + `softBg`，选中态 `#FFFFFF` + `color`，取消塑料高光与硬编码黄环）；自定义 `BEE_LINE_ICONS` 常态保持深线稿、选中态反白。
  - `miniprogram/pages/index/index.wxml`、`miniprogram/pages/record/editor.wxml`、`miniprogram/pkg-ledger/budget/budget.wxml` & `budget.wxss`：收口 3 处裸 `<image>` 至 `<bee-category-icon>`，修复白底白图隐身。
  - `miniprogram/pkg-settings/category/category.wxml` & `category.wxss`：色族选择器适配 8 族 4 列展示，外卡片圆角收敛至 `28rpx`，`.btn-delete` 修复为 `var(--bee-danger)`。
  - `cloudfunctions/yueji/handlers/category.handler.js`：`ALLOWED_COLOR_FAMILIES` 扩展支持 `gold`、`rose`。
  - `tests/category-icons.test.js`：更新 8 色族 WCAG 对比度、Base64 Data URI 解码、组件双分支渲染与 3 处弹窗收口断言。
- **分层验证证据**：
  - **单元测试**：`npm test` 全部通过（412 pass / 0 fail，耗时 1439.5ms）。
  - **语法检查**：`node --check` 检查 `category-svg.js`、`icons.js`、`bee-category-icon/index.js`、`category.handler.js` 均零错误通过。
  - **环境与边界说明**：以上为本地 Node Mock 与静态契约验证；微信开发者工具编译、Base64 SVG Data URI 在真机（iOS / Android）`<image>` 渲染效果及云函数部署尚未执行。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 更新 `tests/category-icons.test.js` 验证 8 组色族对比度（常态 ink/softBg >= 4.5:1，选中态 #FFFFFF/color >= 3:1）、41 个预设 Duotone Data URI 生成与 3 处弹窗 `<bee-category-icon>` 覆盖。
