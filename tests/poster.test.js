// Run with: node --test tests/poster.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require.resolve('../miniprogram/pages/report/annual_report');
function setup() {
  let definition, selectorCallback, exportOptions, drawDone;
  const requests = [];
  const toasts = [], saved = [], draws = [];
  let deferDraw = false;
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
    if (parent && parent.filename === path && request === '../../utils/cloud') return { callCloud: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) };
    if (parent && parent.filename === path && request === '../../utils/appearance') return { getResolvedAppearance: () => palette };
    return original.apply(this, arguments);
  };
  delete require.cache[path];
  try { require(path); } finally { Module._load = original; }
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); },
    drawPosterOnCanvas(ctx, canvas, width, height, done) { draws.push(this.data.hidePosterAmount); if (deferDraw) drawDone = done; else done(); },
    saveImageToAlbum: url => saved.push(url) };
  page.setData({ loading: false });
  return { page, toasts, saved, draws, requests, palette: value => { palette = value; },
    deferDraw: () => { deferDraw = true; }, finishDraw: () => drawDone(),
    select: () => selectorCallback([{ node: { getContext: () => ({ scale() {} }) } }]),
    complete: url => exportOptions.success({ tempFilePath: url }) };
}

test('privacy toggle regenerates, blocks repeated toggle while drawing, and saves only matching preview', () => {
  const t = setup(); const p = t.page;
  p.generatePoster(); assert.equal(p.data.generatingPoster, true);
  p.togglePosterPrivacy(); assert.equal(p.data.hidePosterAmount, false);
  t.select(); t.complete('visible.png'); assert.deepEqual(t.draws, [false]);
  p.savePosterImage(); assert.deepEqual(t.saved, ['visible.png']);
  p.togglePosterPrivacy(); assert.equal(p.data.hidePosterAmount, true); assert.equal(p.data.posterPreviewUrl, '');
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
