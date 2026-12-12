# 蜜记账本 (BeeCount) 全局 UI/UX 与架构统一性升级实施方案

> **基线提交**：`53d9fcb`（`feat: 底部加号升级灵动胶囊滑轨动效与定制双色图标`）  
> **适用对象**：Antigravity / AI 编码助手或前端研发直接按阶段执行  
> **执行原则**：按 `P0 → P1 → P2 → P3` 分 4 个独立 PR 推进；每阶段结束必须通过全量 `npm test`（当前基线 156/156）及本阶段新增的自动化验收门禁测试，禁止跨阶段混改。

---

## 0. 给执行 Agent（Antigravity）的硬性约束

在开始任何代码修改前，必须遵守以下 5 条不可破坏的架构红线：

1. **禁止破坏分包记账页返回拦截机制**：`pkg-record/record/editor.json` 设置 `"navigationStyle": "custom"` 是有意设计（`pages/record/editor.wxml` 第 7 行通过 `wx:if="{{!isTabPage}}"` 渲染自定义返回栏以配合 `<bee-confirm>` 拦截未保存退出），**切勿**将其改回默认原生导航栏。
2. **禁止误删分类图标选择器资产**：`pkg-settings/category/category.js` 动态引用 `/icons/category/${name}.svg`。图标去重仅清理 `miniprogram/icons/ui/` 中未被引用的冗余文件，**不得删除** `icons/category/` 下仍供用户自定义分类选择的图标。
3. **保留 WeChat `app.json` `tabBar.list` 合法性**：即便 `tabBar.custom: true`，微信开发者工具仍校验 `tabBar.list[].iconPath` 文件存在性；清理旧 PNG 时需保留或指向一个极小的占位 PNG，不得直接删除路径导致编译报错。
4. **复用已有能力，不造重复轮子**：
   - `components/bee-action-sheet`（`<bee-sheet>`）已内置 `useSlot`、`mounted`/`innerShow` 260ms 退出动效及 `keyboardHeight` 键盘避让，直接复用，不新建抽屉组件。
   - `components/bee-skeleton` 已内置 `dashboard | list | profile | analytics | assets | calendar` 6 种形态，直接接入。
   - `components/bee-toast` 与 `components/bee-empty` 均已全局注册在 `app.json`，直接复用。
5. **每阶段必须双验**：每次改动后执行 `npm test` 验证零回归，且新增本阶段对应的 `tests/ui-*.test.js` 静态门禁。

---

## P0 阶段：止血、命名对齐与图标资产瘦身（预计 2–3 天）

### 阶段目标
消除明显可见的命名不一致、清理未使用的冗余 SVG 图标，并用自动化测试永久锁死“零原生 `wx.showModal`”与“无死图标”红线。

### 具体执行清单

#### 任务 P0-1：统一 Tab 与导航栏命名
- **文件**：`miniprogram/pages/mine/mine.json`
- **修改**：将 `"navigationBarTitleText": "个人中心"` 修改为 `"我的"`，与 `app.json` 中 `tabBar.list` 及 `custom-tab-bar` 的标签保持一致。
- **同步核查**：确认 `pages/analytics/analytics.json`（`洞察`）、`pages/account/account.json`（`资产`）与底部 Tab 文案完全一致。

#### 任务 P0-2：清理 `icons/ui/` 零引用冗余图标（释放主包体积）
- **背景**：`miniprogram/icons/ui/` 现有 416 枚 SVG（150.9 KB），与 `icons/category/`（708 枚）存在 403 枚重名，其中约 163 枚在全站 `.js/.wxml/.wxss/.json` 中零引用。
- **执行步骤**：
  1. 编写一次性扫描脚本，收集 `miniprogram/` 全量代码中显式引用 `/icons/ui/<Name>.svg` 以及 `utils/icons.js`（`UI_ICONS`）中注册的全部文件名集合 `USED_UI_SVGS`。
  2. 检查是否存在动态拼接 `/icons/ui/${...}` 的代码（如有，将其白名单纳入 `USED_UI_SVGS`）。
  3. 删除 `miniprogram/icons/ui/` 顶层目录下不在 `USED_UI_SVGS` 中的未使用 SVG（保留 `icons/ui/mine/` 子目录中被引用文件）。
  4. 执行全局搜索确认无任何失效 `/icons/ui/` 路径引用。

#### 任务 P0-3：核验并锁死零原生 `wx.showModal`
- **背景**：静态审计确认 `pkg-report/report/share_card.js` 与 `annual_report.js` 中仅剩注释提及 `wx.showModal`，实际运行时调用已清零。
- **动作**：无需改动业务代码，直接通过 P0 测试门禁永久禁止在任何业务 `.js`（排除注释）中重新引入 `wx.showModal(`。

### P0 自动化验收门禁（新增 `tests/ui-consistency-p0.test.js`）
```js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 1. 校验 mine.json 导航标题与 Tabbar 一致（"我的"）
// 2. 扫描 miniprogram/**/*.js（剥离 // 和 /* */ 注释后），断言不包含 /\bwx\.showModal\s*\(/
// 3. 校验 miniprogram/icons/ui/*.svg 中每个文件都在代码库中至少被引用 1 次（杜绝死图标回流）
// 4. 校验 pages/record/editor.json（默认导航）与 pkg-record/record/editor.json（custom 导航）配置不被误改
```

**P0 完成标准**：`npm test` 全绿；`miniprogram/icons/ui/` 体积下降 ≥ 35%；无任何失效图标路径。

---

## P1 阶段：Design Tokens 2.0 单轨收敛与可读性治理（预计 4–5 天）

### 阶段目标
终结 `app.wxss` 多代令牌并存与 34 个死类膨胀问题，将全站 66 种杂乱圆角收敛为 4 级规范，抬升 101 处极小字号至 `22rpx` 底线，并清零高频业务页的硬编码色值。

### 具体执行清单

#### 任务 P1-1：`app.wxss` 令牌单轨化与死类清理
- **文件**：`miniprogram/app.wxss`
- **具体操作**：
  1. **迁移最后 5 处旧别名调用**（`--radius-full` 3 处、`--text-secondary` 1 处、`--text-muted` 1 处）至 `--bee-radius-pill` / `--bee-text-secondary` / `--bee-text-muted`，随后**删除** `app.wxss` 第 90–164 行中已弃用的历史反向别名段（`--expense-red`、`--income-green`、`--honey-gold`、`--surface`、`--radius-lg` 等）。
  2. **收敛圆角令牌为 4 级 + 抽屉顶圆角**：
     - `--bee-radius-xs: 12rpx;`（标签/徽章）
     - `--bee-radius-control: 24rpx;`（按钮/输入框/次级控件，统一旧 `26rpx`、`30rpx` 与 P2 `24rpx`）
     - `--bee-radius-card: 36rpx;`（标准卡片，统一旧 `44rpx` 与 P2 `32rpx`）
     - `--bee-radius-sheet: 48rpx;`（底部抽屉顶圆角）
     - `--bee-radius-pill: 9999rpx;`（全胶囊）
     - 将旧 `--bee-radius-button`、`--bee-button-radius`、`--bee-card-radius-compact` 全部映射为上述 4 级标准变量，逐步替换各页引用。
  3. **清理 34 个零引用 `.bee-*` 死类**：删除未被任何 WXML 引用的 `.bee-card-flat`、`.bee-card-gold`、`.bee-card-hover`、`.bee-cell-*`、`.bee-icon-*` 等样式定义，保持 `app.wxss` 精炼高内聚（如需恢复公共列表行类，必须同步迁移 `mine`/`settings` 页面实际使用，禁止写入死代码）。
  4. **新增标准字号令牌**：
     ```css
     --bee-font-caption: 22rpx;  /* 全站可读性底线 */
     --bee-font-sub: 26rpx;
     --bee-font-body: 28rpx;
     --bee-font-title: 34rpx;
     --bee-font-hero: 48rpx;
     ```

#### 任务 P1-2：全站 `< 22rpx` 极小字号抬升（101 处）
- **优先治理文件**（按出现频次降序）：
  1. `miniprogram/pkg-report/report/share_card.wxss`（16 处）
  2. `miniprogram/pkg-report/report/annual_report.wxss`（14 处）
  3. `miniprogram/pages/account/account.wxss`（8 处）
  4. `miniprogram/pkg-record/record/voice.wxss`（8 处）
  5. `miniprogram/pages/analytics/analytics.wxss`（7 处）
  6. `miniprogram/pages/record/editor.wxss`（6 处）
  7. `miniprogram/pkg-ledger/members/members.wxss`（5 处）
  8. 其余零散页面（`index`、`search`、`detail`、`budget`、`personalize` 等）
- **处理规则**：所有正文、标签、徽章、轴刻度文字一律抬升至 `>= 22rpx`；若空间紧张，同步微调横向 `padding` 或使用 `letter-spacing: -0.3rpx` 替代缩小字号。

#### 任务 P1-3：高频硬编码色值语义化重构
- **重点文件**（剥离注释与 `var()` 回退值后的裸写 `hex + rgba` 排行）：
  1. `miniprogram/components/appearance/appearance.wxss`（98 处）：将非皮肤插画渐变类的通用遮罩/卡片/文字颜色改为 `--bee-*` 令牌，皮肤主题色保留在专属皮肤类内并加注 `/* skin-palette */` 注释说明。
  2. `miniprogram/pkg-ledger/members/members.wxss`（57 处）
  3. `miniprogram/pkg-ledger/ledgers/ledgers.wxss`（53 处）
  4. `miniprogram/pages/share/invite.wxss`（53 处）
  5. `miniprogram/pages/index/index.wxss`（47 处）
  6. `miniprogram/pkg-report/report/annual_report.wxss`（47 处）
  7. `miniprogram/pages/record/editor.wxss`（40 处）
  8. `miniprogram/pkg-record/record/search.wxss`（33 处）
- **深色模式统一**：清理子页面中重复的 `@media (prefers-color-scheme: dark)` 块（13 份文件），统一由 `.theme-dark` 类与 `app.wxss` 语义令牌驱动，避免系统主题与手动切换主题不同步。

### P1 自动化验收门禁（新增 `tests/ui-tokens-p1.test.js`）
```js
// 1. 扫描 miniprogram/**/*.wxss，断言不存在 font-size < 22rpx 的规则（允许明确标注 /* decorative-micro */ 的极端特例 ≤ 0 处）
// 2. 断言所有非 app.wxss 文件禁止使用已弃用旧别名（--expense-red、--income-green、--honey-gold、--radius-lg 等）
// 3. 断言业务页面 .wxss（排除 appearance.wxss 皮肤插画区与 share_card 海报区）单文件裸写 hex 数量 ≤ 10
// 4. 断言全站独立 border-radius 数值种类 ≤ 18（逐步收敛至标准令牌）
```

**P1 完成标准**：`npm test` 全绿；`app.wxss` 无死类；全站 `<22rpx` 清零；硬编码色值总量下降 ≥ 70%。

---

## P2 阶段：反馈组件收口、抽屉动效与触感协议统一（预计 5–7 天）

### 阶段目标
彻底解决“全局组件无人用、各页手写五花八门”的交互割裂问题，把 `bee-toast`、`bee-sheet`、`bee-empty` 与触感反馈做成比原生调用更省事的标准工具。

### 具体执行清单

#### 任务 P2-1：封装统一 Toast 工具并替换 173 处 `wx.showToast`
- **痛点**：目前仅 2 页使用 `<bee-toast>`，因为手写 `setData + setTimeout` 太繁琐，导致 21 页直接调用 173 次 `wx.showToast`。
- **实施步骤**：
  1. 新建 `miniprogram/utils/toast.js`，导出 `showToast(page, text, { variant = 'info', duration = 1800 } = {})` 与 `clearToast(page)`，内部自动管理 `page._beeToastTimer` 并更新 `beeToast: { show, text, variant }`，自动兜底降级（若页面未挂载 `<bee-toast>` 时才回退 `wx.showToast({ icon: 'none' })`）。
  2. 在 `app.wxss` 或各页面模板底部统一挂载：
     ```xml
     <bee-toast show="{{beeToast.show}}" text="{{beeToast.text}}" variant="{{beeToast.variant}}" appearance-style="{{appearance.style}}" dark="{{darkMode}}" />
     ```
  3. 按调用量分两批迁移高频率页面：
     - **第一批（高频核心）**：`pkg-ledger/budget/budget.js`（20 处）、`pkg-record/account/edit.js`（17 处）、`pkg-ledger/ledgers/ledgers.js`（16 处）、`pages/account/account.js`（15 处）、`pkg-settings/tag-management/tag-management.js`（15 处）。
     - **第二批（记账与洞察）**：`pkg-record/record/voice.js`（10 处）、`pkg-record/record/detail.js`（9 处）、`pkg-report/report/share_card.js`（9 处）、`pkg-settings/category/category.js`（9 处）、`pkg-report/report/annual_report.js`（7 处）、`pkg-record/account/detail.js`（6 处）、`pages/index/index.js`（5 处）、`pages/analytics/analytics.js`（5 处）及剩余低频页。

#### 任务 P2-2：用 `<bee-sheet use-slot="{{true}}">` 替换 18 页手写抽屉/弹窗
- **现状**：`components/bee-action-sheet`（`<bee-sheet>`）已具备拉手条、关闭按钮、遮罩模糊、`mounted/innerShow` 260ms 双向平滑动画、键盘高度自适应与 `useSlot` 自定义插槽能力。
- **实施步骤**：
  1. 核查 `bee-action-sheet/index.wxss` 的 `z-index`（统一使用 `var(--bee-z-sheet, 1200)`）和圆角（统一 `var(--bee-radius-sheet, 48rpx)`），新增可选 `hideHeader` / `maxHeight` 属性以覆盖复杂表单抽屉。
  2. 分批替换 18 个页面中的手写 `.modal`/`.sheet`/`.popup`/`.mask`，优先处理高频入口：
     - `pages/index/index`（账本切换/筛选抽屉）
     - `pages/analytics/analytics`（周期/维度筛选抽屉）
     - `pages/record/editor`、`pkg-record/record/voice`、`pkg-record/record/receipt-scan`、`pkg-record/record/search`、`pkg-record/record/detail`
     - `pkg-ledger/ledgers`、`members`、`budget`
     - `pkg-settings/category`、`category-migration`、`tag-management`、`personalize`
  3. 删除迁移后各页冗余的遮罩/抽屉 WXSS，预计可为 `editor.wxss`、`index.wxss`、`members.wxss` 各削减 150–300 行样式代码。

#### 任务 P2-3：收口 13 页手写空状态至 `<bee-empty>`
- **目标文件**：`pages/account/account.wxml`、`pages/analytics/analytics.wxml`、`pages/record/editor.wxml`、`pkg-ledger/budget/budget.wxml`、`pkg-record/account/detail.wxml`、`pkg-record/calendar/calendar.wxml`、`pkg-record/record/detail.wxml`、`pkg-record/record/search.wxml`、`pkg-report/report/annual_report.wxml`、`pkg-report/report/share_card.wxml`、`pkg-settings/category-migration/category-migration.wxml`、`pkg-settings/settings/help_center.wxml`、`pkg-settings/tag-management/tag-management.wxml`。
- **操作**：统一替换为 `<bee-empty title="..." desc="..." cta-text="..." compact="{{...}}" dark="{{darkMode}}" appearance-style="{{appearance.style}}" bind:action="..." />`，确保插画比例、文字层级与深色态完全统一。

#### 任务 P2-4：建立全局分层触感反馈协议 (`utils/haptics.js`)
- **新建文件**：`miniprogram/utils/haptics.js`
  - `tapLight()`：`wx.vibrateShort({ type: 'light' })` — 用于数字键盘按键、Tab/分段器切换、滑轨切焦、筛选标签点击。
  - `confirmMedium()`：`wx.vibrateShort({ type: 'medium' })` — 用于记账保存成功、长按触发语音直录、预算/资产保存。
  - `warnHeavy()`：`wx.vibrateShort({ type: 'heavy' })` — 用于删除确认、校验失败。
  - 统一 `try/catch` 兜底，兼容基础库与低端机型。
- **重点补齐页面**：`pages/record/editor`（金额键盘与保存按钮）、`pages/account/account`（卡片操作）、`pkg-record/record/voice`（批量入账确认）、`pkg-ledger/budget`（预算保存）。

### P2 自动化验收门禁（新增 `tests/ui-components-p2.test.js`）
```js
// 1. 统计全站业务 JS（排除 utils/toast.js 兜底实现）中 wx.showToast 调用数，要求 ≤ 15（核心页为 0）
// 2. 扫描全站 WXSS，禁止在非 app.wxss 中硬编码 z-index >= 100（必须使用 var(--bee-z-*) 令牌）
// 3. 校验上述 13 个目标页面的 WXML 均已包含 <bee-empty
// 4. 校验 pages/record/editor.js（或 record-editor-core.js）已接入 utils/haptics.js
```

**P2 完成标准**：`npm test` 全绿；核心交互抽屉 100% 拥有平滑入/出场动效；原生 `wx.showToast` 减少 ≥ 90%。

---

## P3 阶段：四大 Tab 壳层统一、双色图标升维与骨架屏落地（预计 4–5 天）

### 阶段目标
打通全站最具感知度的“门面统一性”——让四大主 Tab 页切换像同一款原生精装 App，将 `bee-quick-record` 的暖金双色定制图标语言延展至全站主入口，并用骨架屏消除首屏空白与阻断弹窗。

### 具体执行清单

#### 任务 P3-1：四大主 Tab 页顶栏与下拉刷新策略统一
- **现状痛点**：`明细`（`pages/index`）使用 `navigationStyle: "custom"` + `disableScroll: true`，其余 3 个 Tab 页（`洞察`、`资产`、`我的`）使用原生导航栏，切换时顶部视觉高度与背景材质发生明显跳变。
- **推荐改造方案（二选一，推荐方案 A）**：
  - **方案 A（推荐 · 轻量统一自定义顶栏组件 `<bee-nav-bar>`）**：
    - 新建 `miniprogram/components/bee-nav-bar/`，自动读取 `wx.getMenuButtonBoundingClientRect()` 与 `statusBarHeight`，支持左/中标题、右侧操作插槽、透明沉浸态（适配皮肤壁纸）与滚动吸顶毛玻璃态。
    - 将 `analytics`、`account`、`mine` 统一接入 `navigationStyle: "custom"` + `<bee-nav-bar>`，使四大主 Tab 页在浅色、深色与 4 套主题皮肤下顶栏完全贯通。
  - **方案 B（保守 · 保留原生顶栏但统一刷新与材质）**：仅统一 `analytics` 开启与 `account`/`mine` 一致的下拉刷新反馈，保持原生导航栏不变。
- **同步统一刷新行为**：在 `pages/analytics/analytics.json` 评估开启下拉刷新或在 `<scroll-view>` 中接入统一 `refresher-enabled`，与 `index`、`account`、`mine` 保持一致的刷新手势。

#### 任务 P3-2：全站核心页接入 `<bee-skeleton>` 并消除阻断式 `wx.showLoading`
- **现状**：`bee-skeleton` 已内置 6 种骨架形态，但仅 3 页接入；全站仍有 14 处 `wx.showLoading` 阻断式黑框。
- **执行步骤**：
  1. 将对应形态的 `<bee-skeleton>` 接入首屏加载态：
     - `pages/analytics/analytics.wxml` → `variant="analytics"`
     - `pages/account/account.wxml` → `variant="assets"`
     - `pages/mine/mine.wxml` → `variant="profile"`
     - `pkg-record/calendar/calendar.wxml` → `variant="calendar"`
  2. 将 14 处 `wx.showLoading` 替换为按钮局部 loading 态或 `<bee-loading variant="overlay" />`，仅保留微信原生能力（如图片保存/文件导出底层回调）必要的轻量提示。

#### 任务 P3-3：将暖金双色图标语言延展至 TabBar 与「我的」入口
- **视觉对齐标杆**：复用提交 `53d9fcb` 中 `miniprogram/icons/quick-record/` 建立的双色设计规范（`24x24 viewBox`、`1.8px` 圆润主线、浅色态暖金 `#F8C91C` 22%–30% 局部填充 + 深墨 `#111827` 描边；深色态暖金高亮 + 柔白 `#E5E7EB` 描边）。
- **改造范围**：
  1. 升级 `miniprogram/icons/tabbar/` 的 4 组 Tab 图标（明细、洞察、资产、我的，常态线框 + 选中态暖金双色填充，明暗双套），与底部 `+` 键灵动胶囊滑轨形成完整家族感。
  2. 将 `pages/mine/mine` 核心功能入口（账本管理、预算中心、分类标签、数据管理、个性外观）升级为统一双色图标。
  3. 精简 `miniprogram/images/tabbar/` 下 12 枚遗留 PNG（用极小占位 PNG 满足 `app.json` 字段校验），再释放约 60–100 KB 主包体积。

### P3 自动化验收门禁（新增 `tests/ui-shell-p3.test.js`）
```js
// 1. 校验四大主 Tab 页（index/analytics/account/mine）的 WXML 均接入了 <bee-skeleton>
// 2. 校验全站业务 JS 中 wx.showLoading 调用数 ≤ 2（或归零）
// 3. 若采用方案 A，校验四大主 Tab 页 .json 统一为 navigationStyle: "custom" 且 WXML 包含 <bee-nav-bar>
// 4. 校验 custom-tab-bar 引用的全部 icons/tabbar/*.svg 均存在于磁盘且 viewBox="0 0 24 24"
```

---

## 真机三态回归验收清单（每阶段合入前必测）

在微信开发者工具与真机（iOS + Android）上，分别切换 **默认浅色**、**深色模式（`.theme-dark`）**、**毛玻璃皮肤（`aurora` 或 `mountains`）** 三种状态，逐项核验：

- [ ] **导航与安全区**：刘海屏/灵动岛顶部胶囊对齐无遮挡；底部浮动 TabBar 与列表最末项之间留白充足（不遮挡最后一条账单或操作按钮）。
- [ ] **双向动效**：底部 `+` 胶囊滑轨、所有 `<bee-sheet>` 抽屉、`<bee-confirm>` 弹窗打开与关闭均平滑过渡，无 `wx:if` 闪退。
- [ ] **可读性与对比度**：深色模式与毛玻璃皮肤下，所有数字、次级说明、标签文字清晰锐利，无灰底灰字或 `<22rpx` 发虚文字。
- [ ] **记账主链路**：从首页 `+` 键点按（语音/手动/识图）与长按语音直录、分包编辑账单返回拦截（`<bee-confirm>`）全链路畅通无报错。
- [ ] **包体积体检**：在开发者工具「代码依赖分析」中确认主包体积较基线 `53d9fcb` 净下降 ≥ 200 KB。
