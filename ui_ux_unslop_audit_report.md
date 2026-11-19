# 蜜记账本（BeeCount）UI/UX 与 Unslop 深度排查分析报告及实施方案

> **审查定位**：基于原生微信小程序规范、[AGENTS.md](file:///c:/myproject/agy-wx-beecount/AGENTS.md) 约定、UI/UX 移动端标准（WCAG 无障碍准则、44px / 88rpx 最小触控靶心、表格等宽数字、750rpx 栅格）以及 Unslop 体验去糙准则，对项目全量 27 个页面、6 个全局自定义组件及样式系统进行独立复核与实证排查。

---

## 一、系统级核心缺陷排查与代码实证

### 1. 字符伪图标乱象 (Unicode Glyph Slop)
在全仓共排查出 **24 处** 使用纯系统文本字符代替 SVG 矢量的硬编码。由于各操作系统字形引擎基准线（Baseline）不一，字符图标在 iOS、Android 与 PC 微信上产生垂直居中偏航和字重模糊：

1. **底层交互组件**：
   - [bee-action-sheet/index.wxml#L58](file:///c:/myproject/agy-wx-beecount/miniprogram/components/bee-action-sheet/index.wxml#L58)：`<text wx:if="{{selectedId === item.id}}">✓</text>`（右侧箭头为 SVG，勾选却为文本字符 `✓`）。
   - [first-ledger/index.wxml#L2](file:///c:/myproject/agy-wx-beecount/miniprogram/components/first-ledger/index.wxml#L2)：返回键暴露字符 `‹`；[L8-L10](file:///c:/myproject/agy-wx-beecount/miniprogram/components/first-ledger/index.wxml#L8-L10) 选择项尾部暴露字符 `›`。
2. **核心业务流程**：
   - [index.wxml#L317](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/index/index.wxml#L317)：账本切换抽屉选中标记使用 `{{item._id === currentLedger._id ? '✓' : ''}}`。
   - [search.wxml#L59, L68, L259](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/search.wxml#L59)：筛选下拉胶囊写死 `▼`，账户勾选写死 `✓`。
   - [budget.wxml#L22, L93, L125, L158, L171](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/budget/budget.wxml#L22)：充斥 `＋`、`›`、`✕`、`切换分类 ›`。
   - [calendar.wxml#L10, L16, L21, L150](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/calendar/calendar.wxml#L10)：翻月箭头使用 `‹` 与 `›`，下拉使用 `▼`，FAB 悬浮按钮使用 `+`。
   - [members.wxml#L19, L139, L268, L306](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxml#L19)：账本切换提示 `⇄`、邀请按钮 `+`、关闭 `✕`、单选勾选 `✓`。
   - [share_card.wxml#L11, L154, L155](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxml#L11)：月份下拉 `▼`、标题草稿字符 `▧　分享卡片`、关闭 `✕`。
   - [annual_report.wxml#L9, L15, L20, L361](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/annual_report.wxml#L9)：翻年 `‹` 与 `›`、年份下拉 `▾`、关闭 `✕`。
   - [account/account.wxml#L98, L106-L108](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/account.wxml#L98)：新增账户使用 `＋`，排序分段器使用 `↑` 与 `↓`。
   - [account/detail.wxml#L53, L114, L128](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/detail.wxml#L53)：记账按钮 `＋`、明细项箭头 `›`、空状态按钮 `＋`。
   - [category/category.wxml#L65](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/category/category.wxml#L65)：新建分类按钮包含 `＋`。
   - [data/export.wxml#L102](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/data/export.wxml#L102)：成功徽章包含 `✓`。
   - [personalize.wxml#L43, L58, L66, L78](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/personalize.wxml#L43)：色块勾选 `✓`、皮肤勾选 `✓`、卡片预览 `✧　卡片预览`、收支选项带有全角空格 `● 收入红　 ● 支出绿` 与 `✓`。
   - [settings/about.wxml#L109, L115](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/about.wxml#L109)：截图删除使用 `✕`、添加使用 `＋`。
   - [settings/help_center.wxml#L18, L73](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/help_center.wxml#L18)：清空搜索写死 `✕`，手风琴展开指示器写死 `›`。

---

### 2. 平台异构 Emoji 充当 UI 控件图标
系统原生 Emoji 在各设备渲染风格不一（iOS 拟物彩绘、Android 扁平矢量），与蜜记账本的高质感品牌语言割裂：

1. **预算中心 ([budget.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/budget/budget.wxml))**：
   - 空状态图标：`👛` (L17)
   - 预警胶囊状态：`⚠️ 已超支` (L47)、`⚡ 接近预算` (L48)、`🌱 预算充裕` (L49)
   - 提示条：`⏳` (L75)；设置开关：`👁️` (L139)
   - 模板缺陷：[budget.wxml#L103](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/budget/budget.wxml#L103) 写死 `<text class="cat-emoji">{{item.emoji}}</text>`，未像分类与记账页那样判断 `item.iconPath`，导致自定义分类在预算卡片中退化为乱码或默认占位符。
2. **报表与海报系统 ([annual_report.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/annual_report.wxml) & [share_card.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxml))**：
   - 年度报告核心指标：`💳 笔均支出` (L152)、`📅 日均支出` (L161)、`📈 财务储蓄率` (L170)、`⚡ 最活跃月份` (L179)
   - 重要瞬间标记：`🏷️` (L253)、`💰` (L271)、`🚩` (L289)
   - 底部操作栏及弹窗控制：`🙈 / 👁️ 显隐` (L379)、`📥 保存` (L385)、`✨ 分享` (L390)
   - 月报分享卡片操作栏：`✨` (L146)、`🙈 / 👁️` (L167)、`📥` (L172)、`✨` (L173)
3. **协同与成员 ([members.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxml))**：
   - 账本创建者角标：`👑` (L72)
   - 账本类型选择项：`📖` / `📒` (L291)
4. **日历与流水 ([calendar.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/calendar/calendar.wxml))**：
   - 凭证标签：`📷 凭证` (L126)
5. **设置中心 ([about.js](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/about.js) & [help_center.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/help_center.wxml))**：
   - 反馈分类与产品特性图标：`💡`、`🐞`、`🚀`、`💬`、`⚡`、`🍯`、`📊`、`🌱`
   - 帮助搜索与支持卡片：`🔍` (L10)、`🔎` (L86)、`💬` (L94)

---

### 3. 触控热区（Touch Target）低于 44px（88rpx）的违规清单
移动端操作规范要求触控靶心物理尺寸不得低于 44x44px（小程序标准尺寸 **88rpx x 88rpx**）：

| 页面/组件 | 元素与类名 | 实际尺寸 | 违规评级 | 体验影响 |
| :--- | :--- | :--- | :--- | :--- |
| [about.wxss#L305](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/settings/about.wxss#L305) | `.img-remove-btn`（截图删除角标） | `36rpx x 36rpx` (18px) | 🔴 致命 | 极难点中，易误触触发图片全屏预览 |
| [annual_report.wxss#L1031](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/annual_report.wxss#L1031) | `.modal-close-btn`（海报弹窗关闭） | `52rpx x 52rpx` (26px) | 🟠 严重 | 弹窗右上角关闭常发生无效点击 |
| [share_card.wxss#L756](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxss#L756) | `.modal-close-btn`（海报弹窗关闭） | `52rpx x 52rpx` (26px) | 🟠 严重 | 需多次连续轻触才能成功关闭 |
| [members.wxss#L601](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxss#L601) | `.btn-revoke-pill`（撤销邀请胶囊） | 高度 `52rpx` (26px) | 🟠 严重 | 胶囊高度过窄，横向点按易漏点 |
| [calendar.wxss#L29](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/calendar/calendar.wxss#L29) | `.month-nav-arrow`（月份切换箭头） | `56rpx x 56rpx` (28px) | 🟠 严重 | 连续翻页时容易点空 |
| [category.wxss#L263](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/category/category.wxss#L263) | `.modal-close`（分类弹窗关闭） | `56rpx x 56rpx` (28px) | 🟠 严重 | 缺乏扩展边距，易被误判为滑动 |
| [ledgers.wxss#L404](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/ledgers/ledgers.wxss#L404) | `.sheet-close-btn`（抽屉关闭按钮） | `56rpx x 56rpx` (28px) | 🟠 严重 | 点击容易点到卡片头部背景 |
| [tag-management.wxss#L146, L208](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/tag-management/tag-management.wxss#L146) | `.delete-btn` 与 `.modal-close` | `56rpx x 56rpx` (28px) | 🟠 严重 | 删除与关闭按钮同为 28px，误触风险高 |
| [members.wxss#L945](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxss#L945) | `.picker-close-circle`（账本选择关闭）| `60rpx x 60rpx` (30px) | 🟡 预警 | 低于 88rpx |
| [search.wxss#L529](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/search.wxss#L529) | `.filter-sheet-close`（抽屉关闭） | `60rpx x 60rpx` (30px) | 🟡 预警 | 低于 88rpx |
| [analytics.wxss#L17](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxss#L17) | `.nav-arrow`（周期导航箭头） | `60rpx x 60rpx` (30px) | 🟡 预警 | 低于 88rpx |
| [bee-action-sheet/index.wxss#L42](file:///c:/myproject/agy-wx-beecount/miniprogram/components/bee-action-sheet/index.wxss#L42)| `.sheet-close-btn`（通用抽屉关闭） | `64rpx x 64rpx` (32px) | 🟡 预警 | 底层组件热区未达标 |
| [members.wxss#L453](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxss#L453) | `.btn-more-trigger`（成员操作触发器） | `64rpx x 64rpx` (32px) | 🟡 预警 | 列表条目右侧点按范围较窄 |
| [account/account.wxss#L396](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/account.wxss#L396) | `.add-account-btn`（新增账户胶囊） | 最小高度 `64rpx` (32px) | 🟡 预警 | 头部操作入口高度偏小 |
| [account/edit.wxss#L44](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/edit.wxss#L44) | `.danger-action-btn`（停用/恢复按钮） | 高度 `76rpx` (38px) | 🟡 预警 | 关键操作高度未达 88rpx |

---

### 4. 设计令牌割裂与换肤穿透缺陷
1. **个人资料编辑页 ([profile-edit.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/profile-edit/profile-edit.wxml) & [profile-edit.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/profile-edit/profile-edit.wxss))**：
   - `profile-edit.wxml#L1` 遗漏 `class="appearance-root"`，导致 `app.wxss` 中的动态变量别名映射失效。
   - 样式全盘脱离令牌硬编码：`padding: 32rpx; background: #f7f8fa;`，卡片圆角写死 `border-radius: 24rpx;`，保存按钮写死 `border-radius: 999rpx;`。
2. **月报分享页缺乏皮肤穿透 ([share_card.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxss))**：
   - [share_card.wxml#L2](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxml#L2) 声明了 `appearance-skinned` 类，但 WXSS 中完全没有匹配 `.appearance-skinned` 的样式规则。
   - 顶部控制条硬编码 `background: #FFFFFF; border-bottom: 1rpx solid #EAEAEA;`，月份胶囊写死 `background: #F7F7F2; border: 1rpx solid #E8E7DD; color: #292D31;`。在暗色或个性化皮肤下呈现突兀的纯白硬块。
3. **数据导出页滤镜与令牌脱节 ([export.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/data/export.wxss))**：
   - 卡片圆角写死 `border-radius: 32rpx;`，内边距写死 `padding: 24rpx 32rpx`（全局为 `34rpx`）。
   - L43 图标使用了复杂的 CSS 滤镜 `filter: invert(58%) sepia(88%) saturate(1200%) hue-rotate(5deg)...` 模拟颜色，存在真机渲染差异。
4. **账户编辑页圆角脱节 ([account/edit.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/edit.wxss))**：
   - 卡片圆角 `32rpx` 与系统 `--bee-radius-card: 44rpx` 脱节；保存按钮圆角 `28rpx` 与 `--bee-radius-button: 30rpx` 脱节。

---

### 5. 交互冗余、死代码与运行时反模式
1. **记账主键盘双“完成”按钮竞争与冗余**：
   - [editor.wxml#L313-L316](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/editor.wxml#L313-L316)：键盘操作栏上方有主黄色胶囊按钮 `<view class="action-btn-primary" bindtap="submitRecord"><text>完成</text></view>`。
   - [editor.wxml#L350-L352](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/editor.wxml#L350-L352)：紧邻下方 4x4 键盘右下角第 16 键同样是黄色按键 `<view class="key-btn key-btn-submit" bindtap="onDoneOrEquals"><text>完成</text></view>`。
   - [editor.js#L1214](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/editor.js#L1214) 确认：两个事件在算式为空时调用的完全是相同的底层保存逻辑 `saveRecord({ continueAdding: false })`。相邻两个大按键文案、颜色、功能 100% 重复，造成严重视觉与操作认知负荷。
2. **“我的”页面死模板残留**：
   - [mine.wxml#L194-L208](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/mine/mine.wxml#L194-L208)：声明了包含 `input`、取消、保存按钮的修改昵称弹窗 `<view class="modal-overlay {{showEditNickModal ? 'show' : ''}}">`。
   - [mine.js#L293-L353](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/mine/mine.js#L293-L353)：包含 `openEditNickModal`、`closeEditNickModal`、`onNickInput`、`submitEditNickName` 60 多行逻辑。
   - 检索全仓：页面所有头像与昵称点击均绑定 `openProfileEdit()` 跳转独立页面，`openEditNickModal` 在全仓无任何调用方，属于 100% 死代码。
3. **`catchtap="true"` 告警反模式**：
   - 存在于 5 个页面的 7 处模态卡片：[budget.wxml#L155](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/budget/budget.wxml#L155)、[category.wxml#L77](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/category/category.wxml#L77)、[ledgers.wxml#L94, L149](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/ledgers/ledgers.wxml#L94)、[members.wxml#L152, L235](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/members/members.wxml#L152)、[mine.wxml#L195](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/mine/mine.wxml#L195)。点击时控制台抛出运行时告警 `Component does not have a method "true"`。
4. **弹窗手势滚动穿透**：
   - `budget.wxml:154`、`ledgers.wxml:93, 148`、`category.wxml:76` 等遮罩层遗漏 `catchtouchmove="preventTouchMove"`，弹窗唤起后背景依然联动滚动。
5. **详情页 CSS Mask 与标准冲突**：
   - [detail.wxml#L177](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/detail.wxml#L177) 与 [detail.wxss#L525-L530](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/detail.wxss#L525-L530)：编辑按钮采用 Base64 嵌入 SVG 并使用 `-webkit-mask`。同级删除按钮使用标准 `<image src="/icons/ui/Trash2.svg" />`。部分机型在开启硬件加速时对 Base64 CSS Mask 会出现偶发白块。
6. **洞察页安全区留白三重累加**：
   - [analytics.wxml#L2](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxml#L2) 根容器带 `safe-bottom`。
   - [analytics.wxml#L292](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxml#L292) 底层占位带 `<view class="bottom-padding safe-bottom"></view>`。
   - [analytics.wxss#L814](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxss#L814)：`.bottom-padding` 自身又包含 `height: calc(140rpx + env(safe-area-inset-bottom))`。
   - 带有底部横条的机型（如 iPhone 14/15/16）下方产生超过 `340rpx` 的超大畸形空白拖尾。

---

## 二、落地实施方案与操作细则 (Implementation Blueprint)

```mermaid
flowchart TD
  Phase1["阶段一 (P0)<br/>矢量化去糙与反 Slop 整肃"] --> Phase2["阶段二 (P1)<br/>触控靶心与无障碍防误触"]
  Phase2 --> Phase3["阶段三 (P1)<br/>设计令牌统一与换肤穿透"]
  Phase3 --> Phase4["阶段四 (P2)<br/>交互降噪与死代码重构"]
```

### 阶段一：矢量化去糙与反 Slop 整肃 (P0)
1. **字符伪图标清理**：
   - 勾选标记统一：`bee-action-sheet`、`search`、`personalize`、`export`、`members`、`index` 中的 `✓` 统一替换为 `<image class="icon-svg-check" src="/icons/ui/Check.svg" mode="aspectFit" />`。
   - 导航箭头统一：`first-ledger`、`calendar`、`annual_report` 中的 `‹/›` 替换为 `/icons/ui/ChevronLeft.svg` 和 `/icons/ui/ChevronRight.svg`。
   - 下拉指示统一：`search`、`share_card`、`annual_report`、`calendar` 中的 `▼/▾` 替换为 `/icons/ui/ChevronDown.svg`。
   - 加号统一：`account`、`budget`、`category`、`about`、`calendar` 中的 `＋/+` 替换为 `/icons/ui/Plus.svg`。
   - 弹窗关闭统一：`budget`、`members`、`ledgers`、`share_card`、`annual_report`、`about` 中的 `✕` 统一替换为 `/icons/ui/X.svg`。
2. **全域 Emoji 替换为专业矢量图标**：
   - 预算中心超支胶囊改用 `--bee-expense` 语义色，接近预算改用 `--energy-orange`，充裕改用 `--bee-income`，图标使用 `TriangleAlert.svg` 与 `ShieldCheck.svg`。
   - 修复 [budget.wxml#L103](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/budget/budget.wxml#L103) 模板，加入 `wx:if="{{item.iconPath}}"` 渲染 SVG，避免自定义分类图标缺失退化为 `"🏷️"`。
   - 报表系统指标卡片 Emoji 替换为 `CreditCard.svg`、`Calendar.svg`、`TrendingUp.svg`、`Zap.svg`；操作栏 `🙈/👁️` 替换为 `Eye.svg/EyeOff.svg`，`📥` 换用 `Download.svg`，`✨` 换用 `Share2.svg`。
   - 帮助与关于页面：清除 `🔍`、`🔎`、`💬`、`💡`、`🐞`、`🚀`，替换为仓库已具备的对应 Lucide SVG 图标。

---

### 阶段二：触控靶心与无障碍防误触提升 (P1)
1. **触控面积保底 88rpx x 88rpx**：
   - 针对尺寸为 36rpx ~ 64rpx 的关闭与删除按钮（如 `.img-remove-btn`、`.modal-close-btn`、`.month-nav-arrow`、`.modal-close`、`.sheet-close-btn`、`.delete-btn`、`.btn-revoke-pill`），在保留原视觉精致尺寸的同时，通过外包容器或伪元素扩展点击热区：
     ```css
     .modal-close, .sheet-close-btn, .modal-close-btn {
       min-width: 88rpx;
       min-height: 88rpx;
       display: flex;
       align-items: center;
       justify-content: center;
       box-sizing: border-box;
     }
     ```
   - 截图删除按钮 `.img-remove-btn`（36rpx）：增加 `padding: 26rpx;` 并通过负外边距定位，消除 18px 触控盲区。
2. **无障碍语义补全 (WCAG Compliance)**：
   - 为所有纯图标按钮、抽屉关闭、翻页箭头补充 `role="button"` 与语义化 `aria-label`（如“关闭弹窗”、“上一月份”、“删除截图”、“切换主题”）。

---

### 阶段三：设计令牌统一与圆角/间距标定 (P1)
1. **圆角与边距规范化**：
   - [profile-edit.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/profile-edit/profile-edit.wxss)、[account/edit.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/account/edit.wxss)、[export.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/data/export.wxss) 中硬编码的 `24rpx`、`32rpx` 卡片圆角统一改为 `var(--bee-radius-card, 44rpx)`。
   - 页面边距统一对齐 `var(--bee-page-inset, 34rpx)`；保存按钮圆角对齐 `var(--bee-radius-button, 30rpx)`。
2. **外观根节点与换肤穿透修复**：
   - 为 [profile-edit.wxml#L1](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/profile-edit/profile-edit.wxml#L1) 根节点补充 `class="profile-edit-page appearance-root"`。
   - 为 [share_card.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/report/share_card.wxss) 补全 `.appearance-skinned` 穿透规则，并将顶部控制栏写死的 `#FFFFFF` 与 `#F7F7F2` 迁移为 `var(--bee-surface)` 与 `var(--bee-soft)`。

---

### 阶段四：交互降噪、死代码清理与反模式重构 (P2)
1. **记账主键盘去重**：
   - 调整 [editor.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/editor.wxml) 的职能分工：键盘操作栏主按钮承担“保存入账”（文案固定为“完成入账”/“保存中…”），键盘右下角第 16 键在出现算式时显示“=”，无算式时显示简洁的确认指示，并微调两者的对比度层次，消除重复认知负担。
   - 为 [editor.wxml#L207](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/editor.wxml#L207) 备注输入框增加 `cursor-spacing="20"` 与系统键盘弹起避让。
2. **彻底清除“我的”页面死模板**：
   - 从 [mine.wxml](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/mine/mine.wxml) 移除 L194-208 的 `showEditNickModal` 死模板；从 [mine.js](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/mine/mine.js) 移除 `openEditNickModal`、`closeEditNickModal`、`onNickInput`、`submitEditNickName` 60 余行未调用代码。
3. **消除 `catchtap="true"` 告警反模式**：
   - 将 `budget.wxml:155`、`category.wxml:77`、`ledgers.wxml:94, 149`、`members.wxml:152, 235` 中的 `catchtap="true"` 统一替换为 `catchtap="preventBubble"`，彻底根治开发者工具控制台告警。
4. **模态弹窗增加手势防穿透**：
   - 为 `budget.wxml:154`、`ledgers.wxml:93, 148`、`category.wxml:76`、`tag-management.wxml:88` 的遮罩层容器补充 `catchtouchmove="preventTouchMove"`。
5. **详情页统一加载方式**：
   - 移除 [detail.wxss](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/record/detail.wxss) 中脆弱的 Base64 CSS Mask，改用 `<image class="action-btn-svg" src="/icons/ui/Pencil.svg" mode="aspectFit" />`。
6. **修复洞察页安全区留白叠加**：
   - 移除 [analytics.wxml#L292](file:///c:/myproject/agy-wx-beecount/miniprogram/pages/analytics/analytics.wxml#L292) 底层占位上的 `safe-bottom` 类，消除累计三重安全区计算产生的近 200rpx 畸形拖尾。
