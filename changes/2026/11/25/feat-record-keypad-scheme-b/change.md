# 记账键盘布局升级（方案 B 右脊柱）与暖蜜琥珀操作键配色

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：
  - 记账界面底盘（`--bee-canvas: #F5F6F7`）与四则运算键（`+ − × ÷`，`--bee-soft: #F3F4F5`）亮度差仅约 1.02:1，操作键与底色几乎融为一体，用户难以一眼识别可点击的运算与功能区。
  - 原 4×4 网格将 `× ÷` 挤在末行 `. 0` 右侧，与底部 50/50 双按钮分离，整体呈扁平线框表格感。
- **变更边界**：
  - **In-scope**：
    - `miniprogram/pages/record/editor.wxml`（以及通过 `<include>` 复用的 `miniprogram/pkg-record/record/editor.wxml`）键盘区布局调整为方案 B（顶部四则运算条 + 左 3 列纯数字 + 右列退格/清零/跨 2 行主操作按钮）；
    - `miniprogram/pages/record/editor.wxss`（以及通过 `@import` 复用的 `miniprogram/pkg-record/record/editor.wxss`）键盘托盘、实体键帽微唇边与「暖蜜琥珀」配色；
    - `miniprogram/utils/appearance.js` 注入自适应运算键文字深色令牌 `--bee-key-op-ink`；
    - 同步更新 `tests/record-editor-enhancements.test.js`、`tests/four-screens-redesign.test.js` 与 `appearance` 相关测试。
  - **Out-of-scope**：
    - 不改动 `miniprogram/utils/record-editor-core.js` 中的计算器状态机、小数精度、草稿离开保护与云端提交逻辑；
    - 不改动顶部类型切换胶囊、金额展示卡、分类网格、备注/凭证/账户/日期/标签元信息条。

## 2. 方案决策与影响分析（Decisions & Plan）

- **详细技术方案**：
  - **键盘布局（方案 B：5 行 4 列统一网格）**：
    - 第 1 行（四则运算条）：`+` | `−` | `×` | `÷`（`data-key` 保持 `+`、`-`、`×`、`÷` 不变）；
    - 第 2 行：`1` | `2` | `3` | `⌫`（点击退格、长按清零）；
    - 第 3 行：`4` | `5` | `6` | `清零`；
    - 第 4 行：`7` | `8` | `9` | 主提交键（`grid-column: 4; grid-row: 4 / span 2;`）；
    - 第 5 行：新建收支（`!isEdit && recordType !== 'transfer'`）为 `再记` | `0` | `.`；编辑模式或转账模式（`isEdit || recordType === 'transfer'`）无「再记一笔」，左下角由 `0` 跨 2 列（`grid-column: span 2`）与 `.` 补齐，保持网格完整。
  - **暖蜜琥珀配色与实体层级**：
    - 托盘 `.bottom-input-dock`：`#EAECEF`（皮肤模式下 `rgba(234, 236, 239, 0.90)` + `backdrop-filter: blur(12px)`）；
    - 数字键：`--bee-surface (#FFFFFF)` + `0 3rpx 0 rgba(17, 24, 39, 0.10)` 实体底唇；
    - 功能键（`⌫` / `清零` / `再记`）：`#DFE3EA` + `#374151`；
    - 运算键（`+ − × ÷`）：`background-color: #FFFFFF` 叠加 `linear-gradient(var(--bee-primary-soft-16), var(--bee-primary-soft-16))`（兼容所有微信基础库 WebView，避免 `color-mix` 兼容风险），文字使用 `appearance.js` 派生的 `--bee-key-op-ink`（默认蜜糖金为 `#854D0E`），激活态 `op-active` 使用实心 `--bee-primary` 与 `--bee-on-primary`。
- **跨模块影响清单**：
  - 主包记账 Tab 页：`miniprogram/pages/record/editor.{wxml,wxss,js}`
  - 分包记账栈页（编辑/快速记账/明细跳转）：`miniprogram/pkg-record/record/editor.{wxml,wxss,js}`（通过 `<include>` 与 `@import` 自动继承）
  - 外观令牌注入：`miniprogram/utils/appearance.js`
- **五维门禁检查**：
  - **Canonical Owner**：`editor.wxml` 与 `editor.wxss` 为主分包两处记账入口的唯一视图/样式真源；`appearance.js` 为主题令牌唯一真源。
  - **Minimum-Sufficient**：仅调整键盘 DOM 结构与样式令牌，不引入新组件或冗余 JS 状态。
  - **Same-Class Coverage**：同时覆盖 TabBar 新建收支、TabBar 转账、分包编辑账单、分包新建账单、皮肤透传、小屏（`max-height: 740px`）与 `transfer-accounts-pending` 禁用态。
  - **Failure Semantics**：保留原有 `isSaving`、`transfer-accounts-pending` 视觉降噪与 `onDoneOrEquals` 防重入语义。
  - **Clean Retirement**：清理 `editor.wxss` 第 1278 行残留的 `.key-btn-op { color: var(--bee-text-primary); }` 覆盖规则，合并底部操作条规则避免重复定义。

## 3. 改动实施与验证证据（Execution & Verification）

- **实际代码修改点**：
  - `miniprogram/utils/appearance.js`：新增 `computeOpInk(hex)` 派生 `--bee-key-op-ink` 令牌（默认蜜糖金 `#F8C91C` 映射 `#854D0E`，自定义主题色按 0.42 倍深色缩放），保障运算键文字在浅色 tint 上满足高对比度。
  - `miniprogram/pages/record/editor.wxml`（`miniprogram/pkg-record/record/editor.wxml` 通过 `<include>` 自动同步）：改为方案 B 5×4 网格（顶部 `+ − × ÷` 运算条、左 3 列数字、右列 `⌫` / `清零` / 跨 2 行主操作按钮；新建收支末行 `再记 / 0 / .`，编辑与转账模式末行 `0` 跨两列 + `.`）。
  - `miniprogram/pages/record/editor.wxss`（`miniprogram/pkg-record/record/editor.wxss` 通过 `@import` 自动同步）：升级 `.bottom-input-dock` 为 `#EAECEF` 托盘（皮肤模式半透明毛玻璃）、实体键帽底唇微阴影、暖蜜琥珀 `.key-btn-op`（`linear-gradient(var(--bee-primary-soft-16), ...)` 叠加 `#FFFFFF`）及 `.op-active` 实心主色态；移除第 1278 行残留 `.key-btn-op` 覆盖并用 `--bee-keypad-row-h` 适配 `@media (max-height: 740px)`。
  - `tests/record-editor-enhancements.test.js`、`tests/four-screens-redesign.test.js`：同步更新键盘键位与暖蜜琥珀样式静态契约断言。
- **分层验证证据**：
  - **语法检查**：`node --check miniprogram/utils/appearance.js` 通过（exit 0）。
  - **单元测试**：`npm test`（`node --test tests/*.test.js`）共 **409 项测试全部通过（pass 409 / fail 0，耗时 ~2.83s）**。
  - **环境与边界说明**：以上为本地 Node 单测与静态模板/样式契约验证结果，微信开发者工具真机编译与真机触控/皮肤渲染需在开发者工具中进一步目视验收。
- **回滚与兼容方案**：
  - 仅涉及客户端视图、样式与外观令牌派生，未改动云函数、数据库结构与 `record-editor-core.js` 状态机；若需回退，直接恢复 `editor.wxml`、`editor.wxss`、`appearance.js` 即可。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 同步更新 `tests/record-editor-enhancements.test.js` 与 `tests/four-screens-redesign.test.js` 的键盘契约断言，覆盖方案 B 键位、编辑/转账态 `0` 跨两列与暖蜜琥珀样式令牌。
