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

test('洞察页具备真三面板 swiper、防残存局部骨架、周期导航上移与 Canvas 缓存/scrubbing', () => {
  const analyticsJson = JSON.parse(read('miniprogram/pages/analytics/analytics.json'));
  assert.equal(analyticsJson.enablePullDownRefresh, false);

  const wxml = read('miniprogram/pages/analytics/analytics.wxml');
  const js = read('miniprogram/pages/analytics/analytics.js');
  const wxss = read('miniprogram/pages/analytics/analytics.wxss');

  // 三面板 swiper 与内部 scroll-view 刷新
  assert.match(wxml, /<swiper[\s\S]*class="analytics-swiper"[\s\S]*bindchange="onSwiperChange"/);
  assert.match(wxml, /<scroll-view[\s\S]*class="panel-scroll"[\s\S]*refresher-enabled="\{\{true\}\}"/);
  // 防残存局部骨架
  assert.match(wxml, /panels\[panelMode\]\.periodSwitching \|\| !panels\[panelMode\]\.loaded/);
  assert.match(wxml, /shimmer-block shimmer-hero/);
  // 总览卡内嵌周期导航，移除趋势图底部翻页
  assert.match(wxml, /class="period-inline-nav"/);
  assert.doesNotMatch(wxml, /trend-nav-footer/);
  // 滑动胶囊指示器与 Canvas scrubbing
  assert.match(wxml, /class="perspective-slider/);
  assert.match(wxml, /class="dim-tab-slider/);
  assert.match(wxml, /bindtouchstart="onTrendCanvasTouchStart"/);
  assert.match(wxml, /catchtouchmove="onTrendCanvasTouchMove"/);

  // JS 逻辑：独立面板序号、当年静默预取、Canvas 缓存与插值、移除冗余字段
  assert.match(js, /_analysisSeqByMode/);
  assert.match(js, /scheduleAdjacentPrefetch/);
  assert.match(js, /_trendCanvasCache/);
  assert.match(js, /onTrendCanvasTouchMove/);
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

