// Run with: node --test tests/poster.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const path = require.resolve('../miniprogram/pkg-report/report/annual_report');
function setup() {
  let definition, selectorCallback, exportOptions, drawDone;
  const requests = [];
  const toasts = [], saved = [], draws = [];
  let deferDraw = false, hiddenAmounts = false, storageFails = false;
  let palette = { primaryColor: '#111111', incomeColor: '#222222', expenseColor: '#333333' };
  global.getApp = () => ({}); global.Page = value => { definition = value; };
  global.wx = {
    vibrateShort() {}, showLoading() {}, hideLoading() {}, showToast: value => toasts.push(value),
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, exec(callback) { selectorCallback = callback; } }),
    canvasToTempFilePath: options => { exportOptions = options; }
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === path && request === '../../utils/storage-migration') return { readMigratedStorage: () => { if (storageFails) throw new Error('storage unavailable'); return hiddenAmounts; } };
    if (parent && parent.filename === path && request === '../../utils/cloud') return { callCloud: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) };
    if (parent && parent.filename === path && request === '../../utils/appearance') return { getResolvedAppearance: () => palette };
    return original.apply(this, arguments);
  };
  delete require.cache[path];
  try { require(path); } finally { Module._load = original; }
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); },
    drawPosterOnCanvas(ctx, canvas, width, height, done) { draws.push(this.data.hidePosterIncome); if (deferDraw) drawDone = done; else done(); },
    saveImageToAlbum: url => saved.push(url) };
  page.setData({ loading: false });
  return { page, toasts, saved, draws, requests, hiddenAmounts: value => { hiddenAmounts = value; }, storageFails: () => { storageFails = true; }, palette: value => { palette = value; },
    deferDraw: () => { deferDraw = true; }, finishDraw: () => drawDone(),
    select: () => selectorCallback([{ node: { getContext: () => ({ scale() {} }) } }]),
    complete: url => exportOptions.success({ tempFilePath: url }), fail: () => exportOptions.fail(new Error('export failed')) };
}

test('切换绘制时保留旧预览并覆盖遮罩', () => {
  const template = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxml'), 'utf8');
  const styles = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxss'), 'utf8');
  assert.match(template, /<movable-area wx:if="{{posterPreviewUrl}}"/);
  assert.match(template, /wx:if="{{generatingPoster}}" class="poster-busy-overlay"/);
  assert.match(template, /wx:if="{{!posterPreviewUrl && !generatingPoster}}" class="poster-preview-placeholder"/);
  assert.match(styles, /rgba\(0,\s*0,\s*0,\s*0\.16\)/);
});

test('privacy toggle regenerates, blocks repeated toggle while drawing, and saves only matching preview', () => {
  const t = setup(); const p = t.page;
  p.generatePoster(); assert.equal(p.data.generatingPoster, true);
  p.togglePosterPrivacy(); assert.equal(p.data.hidePosterIncome, false);
  t.select(); t.complete('visible.png'); assert.deepEqual(t.draws, [false]);
  p.savePosterImage(); assert.deepEqual(t.saved, ['visible.png']);
  p.togglePosterPrivacy(); assert.equal(p.data.hidePosterIncome, true); assert.equal(p.data.posterPreviewUrl, 'visible.png');
  assert.equal(p.data.showPosterModal, true); assert.equal(p.data.generatingPoster, true);
  p.savePosterImage(); assert.equal(t.saved.length, 1);
  t.select(); t.complete('hidden.png'); assert.deepEqual(t.draws, [false, true]);
  p.savePosterImage(); assert.deepEqual(t.saved, ['visible.png', 'hidden.png']);
});

test('stale privacy or palette export is discarded; stale previews cannot be saved', () => {
  for (const change of ['privacy', 'palette']) {
    const t = setup(), p = t.page; p.generatePoster(); t.select();
    if (change === 'privacy') p.setData({ hidePosterAmount: true });
    else t.palette({ primaryColor: '#FFFFFF', incomeColor: '#222222', expenseColor: '#333333' });
    t.complete('stale.png'); assert.equal(p.data.posterPreviewUrl, ''); assert.equal(p.data.generatingPoster, false);
    assert.equal(p.data.showPosterModal, false); p.savePosterImage(); assert.deepEqual(t.saved, []);
  }
  const t = setup(), p = t.page; p.generatePoster(); t.select(); t.complete('old.png');
  p.setData({ hidePosterAmount: true }); p.savePosterImage(); assert.deepEqual(t.saved, []);
  p.setData({ hidePosterAmount: false }); t.palette({ primaryColor: '#FFFFFF', incomeColor: '#222222', expenseColor: '#333333' });
  p.savePosterImage(); assert.equal(p.data.posterPreviewUrl, ''); assert.deepEqual(t.saved, []);
});

test('生成期间禁止关闭，完成后可以关闭', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePosterPrivacy(); t.select(); p.closePosterModal();
  assert.equal(p.data.showPosterModal, true);
  t.complete('new.png'); p.closePosterModal();
  assert.equal(p.data.showPosterModal, false);
  assert.equal(p.data.posterPreviewUrl, '');
});

test('切换时导出失败回滚状态并恢复旧图', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePosterPrivacy(); t.select(); t.fail();
  assert.equal(p.data.showPosterModal, true);
  assert.equal(p.data.posterPreviewUrl, 'visible.png');
  assert.equal(p.data.hidePosterIncome, false);
  assert.equal(p.data.generatingPoster, false);
  assert.ok(t.toasts.some(x => x.title.includes('失败')));
  p.savePosterImage(); assert.deepEqual(t.saved, ['visible.png']);
});

test('读取全局隐私失败时生命周期保守隐藏并撤销旧图', () => {
  const t = setup(), p = t.page; t.storageFails();
  p.generatePoster(); t.select(); t.complete('visible.png');
  assert.doesNotThrow(() => p.onShow());
  assert.equal(p.data.hidePosterAmount, true);
  assert.equal(p.data.posterPreviewUrl, '');
  p.savePosterImage(); assert.deepEqual(t.saved, []);
});

test('返回页面时隐私变化取消正在导出的旧图', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select();
  t.hiddenAmounts(true); p.onShow(); t.complete('late.png');
  assert.equal(p.data.hidePosterAmount, true);
  assert.equal(p.data.generatingPoster, false);
  assert.equal(p.data.posterPreviewUrl, '');
  assert.equal(p.data.showPosterModal, false);
});

test('返回页面时刷新全局金额隐私并撤销旧图', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  t.hiddenAmounts(true); p.onShow();
  assert.equal(p.data.hidePosterAmount, true);
  assert.equal(p.data.posterPreviewUrl, '');
  p.savePosterImage(); assert.deepEqual(t.saved, []);
});

const response = { records: [], snapshotRevision: 1, hasMore: false, nextCursor: null };
test('silent refresh immediately invalidates an existing preview, including on failure', async () => {
  const t = setup(), p = t.page; p.setData({ ledgerId: 'ledger' });
  p.generatePoster(); t.select(); t.complete('old.png');
  const pending = p.loadAnnualData({ silent: true });
  assert.equal(p.data.posterPreviewUrl, '');
  p.savePosterImage(); assert.deepEqual(t.saved, []);
  t.requests[0].reject(new Error('offline')); await pending;
  p.savePosterImage(); assert.deepEqual(t.saved, []);
});

test('silent refresh supersedes in-flight export even after new data arrives', async () => {
  const t = setup(), p = t.page; p.setData({ ledgerId: 'ledger' });
  p.generatePoster(); t.select();
  const pending = p.loadAnnualData({ silent: true });
  t.requests[0].resolve(response); await pending;
  t.complete('old.png');
  assert.equal(p.data.posterPreviewUrl, '');
  p.savePosterImage(); assert.deepEqual(t.saved, []);
});

test('silent refresh supersedes deferred drawing before export', async () => {
  const t = setup(), p = t.page; p.setData({ ledgerId: 'ledger' }); t.deferDraw();
  p.generatePoster(); t.select();
  const pending = p.loadAnnualData({ silent: true });
  t.requests[0].resolve(response); await pending;
  t.finishDraw();
  assert.equal(p.data.posterPreviewUrl, ''); assert.equal(p.data.generatingPoster, false);
  p.savePosterImage(); assert.deepEqual(t.saved, []);
});
