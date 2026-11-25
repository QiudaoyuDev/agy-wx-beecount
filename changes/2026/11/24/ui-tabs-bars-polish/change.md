# Feature: 五屏 Tab 与状态栏 UI/交互分级升级

- **Change ID**: `ui-tabs-bars-polish`
- **Date**: 2026-11-24
- **Branch**: `feat/ui-tabs-bars-polish`
- **Baseline**: `f4f0128`
- **Design Prototype**: `.docs/design/tabs-and-bars.html`

## 1. 背景与目标
原 5 个界面（洞察、搜索、资产、编辑/新增账户、记账）存在“五页五样”的灰槽套娃、触控热区不足（部分仅 44–60rpx）、资产过滤与排序强耦合、搜索栏小屏裁切以及记账页顶部图标语义模糊等问题。
本次按「三级视觉阶梯」统一升级，并严守单行紧凑结构：
1. **L1 页面级主导航**：Underline Tab（纯文字 + 底部圆角指示条，零灰底槽）。
2. **L2 卡片内视图切换**：无外槽语义淡底轻胶囊 / 卡内 Underline Tab。
3. **L3 列表筛选与工具栏**：纯白通栏单行筛选 / 墨黑高对比轻胶囊 + 独立文字排序。

## 2. 跨模块影响面
- `miniprogram/pages/analytics/analytics.{wxml,wxss}`
- `miniprogram/pkg-record/record/search.{wxml,wxss,js}`
- `miniprogram/pages/account/account.{wxml,wxss,js}`
- `miniprogram/pkg-record/account/edit.{wxml,wxss,js}`
- `miniprogram/pages/record/editor.{wxml,wxss}`（`pkg-record/record/editor` 通过 `include` / `@import` 自动同步）

## 3. 分层验证结果
- [x] `npm test`（`node --test tests/*.test.js`：392 tests / 392 pass / 0 fail）
- [x] 主包与分包静态检查及包体上限检查（随 `npm test` 通过）
- [ ] 微信开发者工具编译与真机验收（待用户在工具内确认）
