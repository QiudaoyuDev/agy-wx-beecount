const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function read(relPath) {
  return fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
}

test('app.json 为洞察页预加载 pkg-report 分包且 custom-tab-bar 合并 show 阶段 setData', () => {
  const appJson = JSON.parse(read('miniprogram/app.json'));
  const analyticsPreload = appJson.preloadRule && appJson.preloadRule['pages/analytics/analytics'];
  assert.ok(analyticsPreload && Array.isArray(analyticsPreload.packages));
  assert.ok(analyticsPreload.packages.includes('pkg-record'));
  assert.ok(analyticsPreload.packages.includes('pkg-report'));

  const tabBarJs = read('miniprogram/custom-tab-bar/index.js');
  const tabBarWxss = read('miniprogram/custom-tab-bar/index.wxss');
  assert.match(tabBarJs, /pageLifetimes:\s*\{\s*show\(\)\s*\{\s*this\.syncShowState\(\);/);
  assert.match(tabBarJs, /syncShowState\(\)/);
  assert.doesNotMatch(tabBarWxss, /transition:\s*all\b/);

  const appWxss = read('miniprogram/app.wxss');
  const beeCardMatch = appWxss.match(/\.bee-card\s*\{[\s\S]*?\}/);
  assert.ok(beeCardMatch);
  assert.doesNotMatch(beeCardMatch[0], /will-change:/);
});

test('洞察页具备真三面板 swiper(周/月/年)、防残存局部骨架、吸顶锚点、对比开关、手风琴与 Canvas 图表', () => {
  const analyticsJson = JSON.parse(read('miniprogram/pages/analytics/analytics.json'));
  assert.equal(analyticsJson.enablePullDownRefresh, false);

  const wxml = read('miniprogram/pages/analytics/analytics.wxml');
  const js = read('miniprogram/pages/analytics/analytics.js');
  const wxss = read('miniprogram/pages/analytics/analytics.wxss');
  const mineWxml = read('miniprogram/pages/mine/mine.wxml');

  // 三面板 swiper 与内部 scroll-view 刷新
  assert.match(wxml, /<swiper[\s\S]*class="analytics-swiper"[\s\S]*bindchange="onSwiperChange"/);
  assert.match(wxml, /<scroll-view[\s\S]*class="panel-scroll"[\s\S]*refresher-enabled="\{\{true\}\}"/);
  // 周度 / 月度 / 年度三维度
  assert.match(wxml, /data-mode="week"[\s\S]*周度/);
  assert.match(wxml, /data-mode="month"[\s\S]*月度/);
  assert.match(wxml, /data-mode="year"[\s\S]*年度/);
  assert.doesNotMatch(wxml, /data-mode="all"/);
  assert.match(mineWxml, /全部历史账单/);
  // 防残存局部骨架与 Hero 导航
  assert.match(wxml, /panels\[panelMode\]\.periodSwitching \|\| !panels\[panelMode\]\.loaded/);
  assert.match(wxml, /shimmer-block shimmer-hero/);
  assert.match(wxml, /class="period-inline-nav"/);
  assert.match(wxml, /class="hero-watermark/);
  assert.match(wxml, /class="sticky-anchor-bar"/);
  // 对比开关、分类底部抽屉弹窗、Canvas 柱图/环图、合并 AI 月度总结、账本成员统计、无结余视角与平滑过渡
  assert.match(wxml, /bindtap="onToggleCompare"/);
  assert.match(wxml, /bindtap="onOpenCategorySheet"/);
  assert.match(wxml, /class="cat-sheet-panel/);
  assert.match(wxml, /class="anchor-underline/);
  assert.doesNotMatch(wxml, /data-type="balance"/);
  assert.match(wxml, /账本成员统计/);
  assert.doesNotMatch(wxml, /支出方式|入账方式|单笔 Top|top-sheet-summary|bottom-cta-banner/);
  assert.match(wxml, /我是有底线的～/);
  assert.match(wxml, /class="summary-ai-box"/);
  assert.match(wxml, /id="barChartCanvas-week"/);
  assert.match(wxml, /id="donutChartCanvas-month"/);
  assert.match(wxml, /class="year-bubble"/);
  assert.match(wxml, /class="perspective-slider/);

  // JS 逻辑：独立面板序号、当年静默预取、Canvas 缓存、实时 rect 命中、稳定 6 月窗口与平滑弹窗
  assert.match(js, /_analysisSeqByMode/);
  assert.match(js, /scheduleAdjacentPrefetch/);
  assert.match(js, /_chartCanvasCache/);
  assert.match(js, /_monthBarWindow/);
  assert.match(js, /keepStructure/);
  assert.match(js, /animOpen/);
  assert.match(js, /queryCanvasRect/);
  assert.match(js, /onYearBubbleDrillTap/);
  assert.match(js, /pendingBriefSnapshot/);
  assert.doesNotMatch(js, /diagnosticItems|deepReport/);

  // WXSS：固定视口高度防滚动竞争、transform 激活态替代 font-size 动画
  assert.match(wxss, /\.analytics-page\s*\{[\s\S]*?height:\s*100vh;/);
  assert.match(wxss, /\.mode-tab-item\.active\s+\.mode-tab-text\s*\{[\s\S]*?transform:\s*scale\(/);
});

test('财务简报详情页复用透传快照并对齐 --bee-radius-card / --bee-radius-button 令牌', () => {
  const briefJs = read('miniprogram/pkg-report/report/financial_brief.js');
  const briefWxml = read('miniprogram/pkg-report/report/financial_brief.wxml');
  const briefWxss = read('miniprogram/pkg-report/report/financial_brief.wxss');

  assert.match(briefJs, /pendingBriefSnapshot/);
  assert.match(briefJs, /briefUpdatedContext/);
  assert.match(briefJs, /options\.silent/);
  assert.match(briefWxml, /brief-fold-panel/);
  assert.match(briefWxml, /hover-class="touch-active"/);
  assert.match(briefWxss, /--bee-radius-card/);
  assert.match(briefWxss, /--bee-radius-button/);
  assert.doesNotMatch(briefWxss, /--bee-card-radius|--bee-button-radius/);
});

test('财务简报限流模块：1 分钟最多 5 次、1 天最多 100 次，跨窗口/跨日自动恢复', async () => {
  const {
    evaluateBriefRateLimit,
    consumeBriefRateLimit,
  } = require('../cloudfunctions/yueji/shared/financial-brief-rate-limit');

  // 1) 分钟窗口：前 5 次放行，第 6 次拒绝，61 秒后恢复
  let doc = null;
  const t0 = 1700000000000;
  for (let i = 0; i < 5; i++) {
    doc = evaluateBriefRateLimit(doc, { nowMs: t0 + i * 1000, today: '2026-12-09' });
  }
  assert.equal(doc.dayCount, 5);
  assert.throws(
    () => evaluateBriefRateLimit(doc, { nowMs: t0 + 10000, today: '2026-12-09' }),
    { code: 'BRIEF_RATE_LIMITED_MINUTE' }
  );
  const afterWindow = evaluateBriefRateLimit(doc, { nowMs: t0 + 61000, today: '2026-12-09' });
  assert.equal(afterWindow.dayCount, 6);

  // 2) 每日上限：100 次放行，第 101 次拒绝，次日重置
  const nearLimitDoc = { minuteTimestamps: [], dayKey: '2026-12-09', dayCount: 100 };
  assert.throws(
    () => evaluateBriefRateLimit(nearLimitDoc, { nowMs: t0 + 120000, today: '2026-12-09' }),
    { code: 'BRIEF_RATE_LIMITED_DAY' }
  );
  const nextDay = evaluateBriefRateLimit(nearLimitDoc, { nowMs: t0 + 120000, today: '2026-12-10' });
  assert.equal(nextDay.dayCount, 1);
  assert.equal(nextDay.dayKey, '2026-12-10');

  // 3) 事务原子扣减持久化校验
  const docs = new Map();
  const db = {
    runTransaction: async (fn) => fn({
      collection: () => ({
        doc: (id) => ({
          get: async () => ({ data: docs.get(id) }),
          set: async ({ data }) => docs.set(id, data),
          update: async ({ data }) => docs.set(id, { ...docs.get(id), ...data }),
        }),
      }),
    }),
  };
  for (let i = 0; i < 5; i++) {
    await consumeBriefRateLimit({ db, openid: 'u-1', today: '2026-12-09', nowMs: t0 + i * 500 });
  }
  await assert.rejects(
    () => consumeBriefRateLimit({ db, openid: 'u-1', today: '2026-12-09', nowMs: t0 + 5000 }),
    { code: 'BRIEF_RATE_LIMITED_MINUTE' }
  );
});

test('洞察页与简报详情页已配备重新生成按钮、移除截止日期/统计口径并接入品牌限流弹窗', () => {
  const analyticsWxml = read('miniprogram/pages/analytics/analytics.wxml');
  const analyticsJs = read('miniprogram/pages/analytics/analytics.js');
  const briefWxml = read('miniprogram/pkg-report/report/financial_brief.wxml');
  const briefJs = read('miniprogram/pkg-report/report/financial_brief.js');
  const aiHandler = read('cloudfunctions/yueji/handlers/ai.handler.js');

  assert.match(aiHandler, /consumeBriefRateLimit/);
  assert.match(analyticsWxml, /onRegenerateAiBrief/);
  assert.match(analyticsWxml, /rateLimitModal\.visible/);
  assert.match(analyticsJs, /BRIEF_RATE_LIMITED_MINUTE/);
  assert.match(analyticsJs, /BRIEF_RATE_LIMITED_DAY/);
  assert.match(analyticsJs, /小蜜蜂采蜜太勤快啦/);

  assert.doesNotMatch(briefWxml, /统计截至/);
  assert.doesNotMatch(briefWxml, /统计口径/);
  assert.match(briefWxml, /重新生成简报/);
  assert.match(briefWxml, /rateLimitModal\.visible/);
  assert.match(briefJs, /BRIEF_RATE_LIMITED_MINUTE/);
  assert.match(briefJs, /BRIEF_RATE_LIMITED_DAY/);
});

