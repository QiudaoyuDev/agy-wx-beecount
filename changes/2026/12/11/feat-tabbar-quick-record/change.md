# feat-tabbar-quick-record：底部「+」多模态记账整合与长按语音直录

## 1. 目标与问题边界（Problem & Boundaries）

- **需求背景**：程序已具备手动记账（`/pkg-record/record/editor`）、语音记账（`/pkg-record/record/voice`）和识图记账（`/pkg-record/record/receipt-scan`）三个可用入口，但语音与识图仅挂在「我的」页，底部 TabBar 居中 `+` 仍只直达手动记账。
- **目标交互**：
  1. **短按底部 `+`（&lt; 300ms）**：`+` 旋转为 `×`，上方弹出紧凑弧形三选一浮层（**语音记账 / 手动记账 / 识图记账**，去除多余副标题描述）。
  2. **长按底部 `+`（≥ 300ms）**：震动反馈后弹出**仿微信全屏语音直录遮罩**，支持实时流式转写气泡、上滑取消（`deltaY > 55px`）、松手发送并自动携带转写文本跳转语音记账确认页。
- **排除边界**：不改动后端云函数及数据库结构；「我的」页既有次级入口保持不动；不改变 `pages/record/editor` 作为降级兜底页的路由语义。

## 2. 方案决策与影响分析（Decisions & Plan）

- **跨节点解耦（TabBar ↔ 宿主 Tab 页）**：微信小程序 `custom-tab-bar` 固定高度且每个 Tab 页独立实例，全屏遮罩及 `touchmove` 上滑取消交互放在公共组件 `bee-quick-record`（挂载于 4 个主 TabBar 页），由 `miniprogram/utils/quick-record-bus.js` 协调手势事件与 `+`/`×` 状态同步，避免真机裁切与穿透问题。
- **Canonical Owner 复用**：长按语音直录复用 `miniprogram/utils/wechat-si.js`（`ensureRecordPermission`、`getRecordRecognitionManager`、`mapRecordErrorMessage`），识别结果通过 `app.globalData.pendingVoiceTranscript`（按 `openid` + `ledgerId` 隔离、30 秒 TTL、一次性消费）交由 `/pkg-record/record/voice` 解析与幂等入账。
- **Fail-Closed 保护**：未登录、只读成员、开启金额隐私掩码、未授麦克风权限、极速松手（`&lt; 600ms` 且无转写）均阻断录音并给出品牌弹窗或轻提示；页面隐藏/卸载自动终止录音并清理定时器。

## 3. 改动实施与验证证据（Execution & Verification）

- **交互设计稿**：[.docs/design/tabbar-quick-record.html](../../../../.docs/design/tabbar-quick-record.html)（已同步移除三选一卡片副标题描述）。
- **代码改动清单**：
  - [miniprogram/utils/quick-record-bus.js](../../../../miniprogram/utils/quick-record-bus.js)：事件总线及 `isCancelSwipe`、`consumePendingVoiceTranscript` 纯函数。
  - [miniprogram/custom-tab-bar/index.wxml](../../../../miniprogram/custom-tab-bar/index.wxml)、[index.wxss](../../../../miniprogram/custom-tab-bar/index.wxss)、[index.js](../../../../miniprogram/custom-tab-bar/index.js)：居中 `+` 按钮 `catch:touchstart/touchmove/touchend/touchcancel` 短按/长按分流与 `+` ↔ `×` 旋转态。
  - [miniprogram/components/bee-quick-record/](../../../../miniprogram/components/bee-quick-record/index.js)：三选一快捷浮层 + 全屏语音直录遮罩组件。
  - [miniprogram/app.json](../../../../miniprogram/app.json) 及 4 个主 Tab 页 WXML（`index`、`analytics`、`account`、`mine`）：全局注册并挂载 `<bee-quick-record>`。
  - [miniprogram/pkg-record/record/voice.js](../../../../miniprogram/pkg-record/record/voice.js)：`onLoad`/`onShow` 自动消费 `pendingVoiceTranscript` 并直达解析确认态。
  - [tests/tabbar-quick-record.test.js](../../../../tests/tabbar-quick-record.test.js)：覆盖上滑阈值、一次性 `pendingVoiceTranscript` 隔离与过期、事件总线、语音页自动解析及组件挂载契约。
- **分层验证**：
  - `node -c` 语法校验：5 个新建/修改 `.js` 文件全部通过（退出码 0）。
  - `npm test`（`node --test tests/*.test.js`）：156/156 通过，0 失败、0 跳过。
  - **待真机/微信开发者工具验证**：自定义 TabBar 长按 `catch:touchmove` 在 iOS/Android 真机上的顺滑度与 `WechatSI` 实时 `onRecognize` 回调频率。

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 已将底部 `+` 短按三选一、长按语音直录及 `pendingVoiceTranscript` 契约回写至 [AGENTS.md](../../../../AGENTS.md) 第 4 节。
- 新增 `tests/tabbar-quick-record.test.js` 纳入 `npm test` 回归集。
