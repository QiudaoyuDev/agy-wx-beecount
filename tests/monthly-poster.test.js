// Run with: node --test tests/monthly-poster.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const pagePath = require.resolve('../miniprogram/pages/report/share_card');

function setup() {
  let definition, selectorCallback, exportOptions, clipboard;
  const saved = [], toasts = [];
  let palette = { primaryColor: '#111111', incomeColor: '#222222', expenseColor: '#333333' };
  global.getApp = () => ({});
  global.Page = value => { definition = value; };
  global.wx = {
    vibrateShort() {}, showLoading() {}, hideLoading() {},
    showToast: value => toasts.push(value),
    setClipboardData: options => { clipboard = options.data; },
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, exec(callback) { selectorCallback = callback; } }),
    canvasToTempFilePath: options => { exportOptions = options; },
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/appearance') return { getResolvedAppearance: () => palette };
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  const page = {
    ...definition, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
    drawPosterOnCanvas(ctx, canvas, width, height, done) { done(); },
    saveImageToAlbum: url => saved.push(url),
  };
  page.setData({ loading: false });
  return {
    page, saved, toasts,
    clipboard: () => clipboard,
    palette: value => { palette = value; },
    select: () => selectorCallback([{ node: { getContext: () => ({ scale() {} }) } }]),
    complete: url => exportOptions.success({ tempFilePath: url }),
  };
}

test('隐藏金额的月度摘要复制时不包含原始金额或储蓄率', () => {
  const t = setup(), p = t.page;
  p.setData({
    hideAmount: true, displayYearMonth: '2026年11月', ledgerName: '家庭账本',
    monthExpenseFormatted: '1234.56', monthIncomeFormatted: '9876.54',
    balanceFormatted: '8641.98', balanceNum: 8641.98, savingsRate: '87.5%',
    dailyAverageFormatted: '41.15', activeDays: 12, totalRecordsCount: 23,
    topCategories: [{ name: '餐饮', amountFormatted: '543.21', percent: 44 }],
  });
  p.copyTextSummary();
  const text = t.clipboard();
  assert.match(text, /家庭账本/);
  assert.match(text, /餐饮：\*\*\*\* \(44%\)/);
  assert.match(text, /记账 12 天 · 累计 23 笔/);
  assert.equal((text.match(/\*\*\*\*/g) || []).length, 5);
  for (const value of ['1234.56', '9876.54', '8641.98', '87.5%', '41.15', '543.21']) assert.ok(!text.includes(value), value);
});

test('导出期间隐私或主题变化时丢弃异步结果', () => {
  for (const change of ['privacy', 'theme']) {
    const t = setup(), p = t.page;
    p.generatePoster();
    assert.equal(p.data.generatingPoster, true);
    t.select();
    if (change === 'privacy') p.setData({ hideAmount: true });
    else t.palette({ primaryColor: '#ffffff', incomeColor: '#222222', expenseColor: '#333333' });
    t.complete('stale.png');
    assert.equal(p.data.generatingPoster, false, change);
    assert.equal(p.data.posterPreviewUrl, '', change);
    assert.equal(p.data.showPosterModal, false, change);
    assert.ok(t.toasts.some(toast => toast.title.includes('重新生成')), change);
    p.savePosterImage();
    assert.deepEqual(t.saved, [], change);
  }
});

test('预览后仅保存设置匹配的海报，隐私或主题变化后禁止保存', () => {
  for (const change of ['privacy', 'theme']) {
    const t = setup(), p = t.page;
    p.generatePoster(); t.select(); t.complete('preview.png');
    assert.equal(p.data.showPosterModal, true);
    assert.equal(p.data.posterPreviewUrl, 'preview.png');
    p.savePosterImage();
    assert.deepEqual(t.saved, ['preview.png']);
    if (change === 'privacy') p.togglePrivacy();
    else t.palette({ primaryColor: '#111111', incomeColor: '#abcdef', expenseColor: '#333333' });
    p.savePosterImage();
    assert.deepEqual(t.saved, ['preview.png'], change);
    assert.equal(p.data.posterPreviewUrl, '', change);
    assert.equal(p.data.showPosterModal, false, change);
    if (change === 'theme') assert.ok(t.toasts.some(toast => toast.title.includes('重新生成')), change);
  }
});
