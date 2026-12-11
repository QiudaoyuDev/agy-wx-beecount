# 洞察页简报展示优化与识图/语音 AI 请求限流

## 1. 变更背景与目标

1. 洞察页月度小结与年度财务简报卡片精简：
   - 去掉“完整简报”按钮，直接点击总结/简报内容进入详情；
   - 去掉洞察页卡片内的“更新/重新生成”按钮，统一进入详情页后再执行更新；
   - 月度小结去掉“AI 月度总结”标题，直接展示总结与建议内容；
   - 年度财务简报标题去掉年份前缀，直接显示“财务简报”。
2. 识图记账体验与视觉修复：
   - 页面内部去掉“Beta”标签；
   - 识别加载文案由“AI 正在识别票据…”改为“智能识别票据中…”；
   - 修复“识别置信度高”标签文字与胶囊背景未居中对齐的问题。
3. 识图与语音识别 AI 请求限流：
   - 仅针对真实向 Gemini 发起的请求（命中本地/云端本地正则时不计入配额）实施 1 分钟 5 次、每天 50 次限流；
   - 前端超限弹窗文案与交互对齐财务简报的 `bee-confirm` 提示风格。

## 2. 跨模块改动清单

- **洞察页（`miniprogram/pages/analytics/analytics.wxml`）**：移除月度小结 `summary-ai-head`（含“AI 月度总结”标题、更新按钮及“完整简报”按钮），为 `summary-ai-content` 增加点击反馈；年度简报卡片标题改为“财务简报”并移除 `ai-brief-header-actions`。
- **识图记账（`miniprogram/pkg-record/record/receipt-scan.{wxml,wxss,js}`）**：移除 `Beta` 标签，加载文案改为“智能识别票据中…”，将 `.receipt-confidence-tag` 改为 `<view>` 容器并设置 `align-items: center; justify-content: center; line-height: 1.2; padding: 6rpx 14rpx;`；接入 `RECEIPT_RATE_LIMITED_MINUTE` / `RECEIPT_RATE_LIMITED_DAY` 的 `bee-confirm` 弹窗。
- **语音记账（`miniprogram/pkg-record/record/voice.{wxml,js}`）**：接入 `VOICE_RATE_LIMITED_MINUTE` / `VOICE_RATE_LIMITED_DAY` 的 `bee-confirm` 弹窗，提示可继续使用本地解析。
- **云端限流与分流（`cloudfunctions/yueji/shared/financial-brief-rate-limit.js`、`cloudfunctions/yueji/shared/gemini-client.js`、`cloudfunctions/yueji/handlers/ai.handler.js`）**：
  - 复用 `evaluateRateLimit` / `consumeRateLimit` 事务配额机制（`aiInsights` 集合 `rate_limit:receipt:<openid>` 与 `rate_limit:voice:<openid>`），实现 1 分钟 5 次 / 1 天 50 次限流；
  - `parseVoiceWithGemini` 仅在本地正则 `tryParseSimpleVoiceLocally` 未命中、准备发起真实 Gemini 请求前触发 `onBeforeRemoteRequest` 扣减配额。
- **测试（`tests/ai-analysis-insight.test.js`、`tests/ai-receipt-parse.test.js`、`tests/ai-voice-parse.test.js`）**：同步洞察页断言并新增识图/语音限流及正则免限流单测。

## 3. 分层验证

- 本地单元测试：`npm test`（`node --test tests/*.test.js`）。
- 语法检查：`node -c` 校验所有修改的 JS 文件。
- 云函数部署 / 真机体验：待在微信开发者工具或配置就绪的 CLI 环境部署 `yueji` 云函数并真机联调确认。
