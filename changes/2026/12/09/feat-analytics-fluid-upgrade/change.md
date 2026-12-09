# feat-analytics-fluid-upgrade

- **类型**：Feature / 多模块体验升级
- **日期**：2026-12-09
- **基线**：`587395c`（含当前工作区 `feat-financial-brief-topics`）
- **交互设计稿**：[.docs/design/analytics-fluid-upgrade.html](../../../../.docs/design/analytics-fluid-upgrade.html)

---

## 1. 目标与问题边界（Problem & Boundaries）

### 现象与根因
1. **切 Tab 残存再跳变**：
   - `analytics.js` 过去以 `hasExistingData = Boolean(this._currentAnalysisRes)` 保留旧数据，未命中缓存切周期时呈现“新标题 + 旧金额/旧 Canvas”，150ms 后再插入 `periodSwitching` 造成文档流抖动；
   - `tab-swipe.wxs` + `tab-swipe-helper.js` 共用单一 `#tabSwipeTrack` 容器，横滑松手后会把同一份旧内容滑出再滑入，直到云端返回才重刷。
2. **真机卡顿与帧率下降**：
   - `drawTrendWaveChart()` 每次重绘都异步执行 `createSelectorQuery()` 并重设 `canvas.width/height`；
   - `renderAnalysisData` 仍计算并下发已下线的 `diagnosticItems` / `deepReport`；
   - `custom-tab-bar/index.js` 在 `pageLifetimes.show` 中连续触发 4 次独立 `setData`；
   - `app.wxss` 对全局 `.bee-card` 常驻 `will-change: transform, box-shadow;`，`analytics.wxss` 使用 `min-height: 100vh` 与 `font-size` 动画。
3. **财务简报衔接与视觉脱节**：
   - `app.json` 中 `pages/analytics/analytics` 未预加载 `pkg-report`，首次跳转会触发分包下载卡顿；
   - `financial_brief.js` 每次进入均重新拉取，未复用洞察页已持有的同周期快照；`financial_brief.wxss` 引用了未定义的 `--bee-card-radius` / `--bee-button-radius`。

### 范围边界
- 仅改动 `miniprogram/app.json`、`miniprogram/app.wxss`、`miniprogram/custom-tab-bar/`、`miniprogram/pages/analytics/`、`miniprogram/pkg-report/report/financial_brief.*` 及相关测试；不触碰云函数 `cloudfunctions/` 与其他无关页面。

---

## 2. 方案决策与影响分析（Decisions & Plan）

1. **真三面板 `<swiper>` + 防残存局部骨架**：
   - `analytics.wxml` 采用 `<swiper current="{{modeIndex}}">` 承载 `month / year / all` 三个独立 `<scroll-view refresher-enabled>` 面板；
   - `analytics.js` 按面板隔离状态 `panels[mode]` 与请求序号 `_analysisSeqByMode[mode]`；未命中缓存时立即置 `periodSwitching: true` 并清空对应 Canvas，杜绝旧数据残存；停留「月」视图时静默预取「上月」与「当年」，高频切屏实现 0ms 命中。
2. **Canvas 2D 实例缓存 + 200ms 曲线插值 + Scrubbing**：
   - `_trendCanvasCache[mode]` 复用 `canvas / ctx / size / dpr`；切换「支出 / 收入 / 结余」时在 `animationEnabled` 开启下运行 200ms 点位插值；增加 `bindtouchstart` / `catchtouchmove` 连续拖动吸附节点与轻震动反馈。
3. **简报零闪烁衔接与视觉对齐**：
   - `app.json` 预加载 `pkg-report`；跳转 `financial_brief` 时通过 `app.globalData.pendingBriefSnapshot` 透传同周期快照实现首屏直出，后台静默校准；仅在详情页实际触发生成/更新后通过 `briefUpdatedContext` 通知洞察页按需刷新。
   - `financial_brief.wxss` 修正为 `--bee-radius-card` / `--bee-radius-button`，补齐卡片阴影、`hover-class="touch-active"` 与平滑折叠动画。

---

## 3. 改动实施与验证证据（Execution & Verification）

### 改动清单
- `miniprogram/app.json`：洞察页 `preloadRule` 新增 `pkg-report`
- `miniprogram/app.wxss`：移除 `.bee-card` 全局 `will-change`
- `miniprogram/custom-tab-bar/index.js`、`index.wxss`：合并 `show()` 为单次差异化 `setData`，收敛 `transition` 属性
- `miniprogram/pages/analytics/analytics.json`、`analytics.wxml`、`analytics.js`、`analytics.wxss`
- `miniprogram/pkg-report/report/financial_brief.js`、`financial_brief.wxml`、`financial_brief.wxss`
- `tests/tab-swipe-switch.test.js`、`tests/analytics-fluid-upgrade.test.js`

### 本地验证
- `npm test`（`node --test tests/*.test.js`）
- `node --check` 校验所有改动 `.js` 文件语法
- 真机/微信开发者工具渲染效果待人工实测确认。

---

## 4. 事实回写与 Harness 支撑（Knowledge & Harness Trace）

- 通过 `tests/analytics-fluid-upgrade.test.js` 固化以下契约：洞察页预加载 `pkg-report`、三面板 `<swiper>` 与防残存局部骨架、Canvas 实例缓存与 scrubbing、`custom-tab-bar` 合并 `setData`、`financial_brief` 快照复用与 `--bee-radius-*` 令牌对齐。
