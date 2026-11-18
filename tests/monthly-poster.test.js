// Run with: node --test tests/monthly-poster.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const pagePath = require.resolve('../miniprogram/pages/report/share_card');

function setup(records = [], storedHidden = false) {
  let definition, selectorCallback, exportOptions, clipboard, shareMenuOptions;
  const images = [], drawnText = [];
  const ctx = new Proxy({ fillText: text => drawnText.push(String(text)) }, { get: (target, key) => target[key] || (() => {}) });
  const canvas = { getContext: () => ctx, createImage: () => { const image = {}; images.push(image); return image; } };
  const saved = [], toasts = [];
  let palette = { primaryColor: '#111111', incomeColor: '#222222', expenseColor: '#333333' };
  global.getApp = () => ({ globalData: {}, whenLoginReady() {} });
  global.Page = value => { definition = value; };
  global.wx = {
    vibrateShort() {}, showLoading() {}, hideLoading() {},
    showToast: value => toasts.push(value),
    setClipboardData: options => { clipboard = options.data; },
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, exec(callback) { selectorCallback = callback; } }),
    canvasToTempFilePath: options => { exportOptions = options; },
    showShareImageMenu: options => { shareMenuOptions = options; },
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath && request === '../../utils/storage-migration') return { readMigratedStorage: () => storedHidden };
    if (parent && parent.filename === pagePath && request === '../../utils/cloud') return { callCloud: async () => ({ records, hasMore: false, nextCursor: null, snapshotRevision: 1 }) };
    if (parent && parent.filename === pagePath && request === '../../utils/appearance') return { getResolvedAppearance: () => palette };
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  const page = {
    ...definition, data: structuredClone(definition.data), patches: [],
    setData(patch, callback) { this.patches.push({ ...patch }); Object.assign(this.data, patch); if (callback) callback(); },
    drawPosterOnCanvas(ctx, canvas, width, height, done) { done(); },
    saveImageToAlbum: url => saved.push(url),
  };
  page.setData({ loading: false });
  return {
    page, saved, toasts, images, drawnText, realDraw: () => { page.drawPosterOnCanvas = definition.drawPosterOnCanvas; },
    selectReal: () => selectorCallback([{ node: canvas }]),
    clipboard: () => clipboard,
    shareMenuOptions: () => shareMenuOptions,
    palette: value => { palette = value; },
    select: () => selectorCallback([{ node: { getContext: () => ({ scale() {} }) } }]),
    complete: url => exportOptions.success({ tempFilePath: url }),
    fail: () => exportOptions.fail(new Error('export failed')),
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
    assert.equal(p.data.showPosterModal, change === 'privacy', change);
    if (change === 'theme') assert.ok(t.toasts.some(toast => toast.title.includes('重新生成')), change);
  }
});

test('月度隐私切换时弹窗持续打开且旧明文不可见', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePrivacy();
  assert.equal(p.data.showPosterModal, true);
  assert.equal(p.data.generatingPoster, true);
  assert.equal(p.data.posterPreviewUrl, '');
  p.savePosterImage(); assert.deepEqual(t.saved, []);
  t.select(); t.complete('hidden.png');
  assert.equal(p.data.posterPreviewUrl, 'hidden.png');
});

test('旧月海报 logo 回调不能在新隐藏海报画布绘制明文', () => {
  const t = setup(), p = t.page; t.realDraw();
  p.setData({ monthExpenseFormatted: '1234.56' });
  p.generatePoster(); t.selectReal();
  p.closePosterModal();
  p.setData({ hideAmount: true });
  p.generatePoster(); t.selectReal();
  t.images[0].onload();
  assert.ok(!t.drawnText.some(text => text.includes('1234.56')));
  t.images[1].onload(); t.complete('hidden.png');
  assert.ok(!t.drawnText.some(text => text.includes('1234.56')));
  assert.equal(p.data.posterPreviewUrl, 'hidden.png');
});

test('月度模板生成中不渲染可长按图片', () => {
  for (const file of ['share_card.wxml']) {
    const template = fs.readFileSync(require('node:path').join(__dirname, '../miniprogram/pages/report', file), 'utf8');
    assert.match(template, /wx:if="\{\{!generatingPoster && posterPreviewUrl\}\}"[^>]*[\s\S]*?wx:key="\*this"[\s\S]*?show-menu-by-longpress/);
    assert.match(template, /disabled="\{\{generatingPoster \|\| !posterPreviewUrl\}\}"/);
  }
});

test('月度切换失败明确提示，关闭后过期导出不能重开弹窗', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePrivacy(); t.select(); t.fail();
  assert.equal(p.data.showPosterModal, true);
  assert.equal(p.data.posterPreviewUrl, '');
  assert.ok(t.toasts.some(x => x.title.includes('失败')));
  p.savePosterImage(); assert.deepEqual(t.saved, []);
  p.togglePrivacy(); t.select(); p.closePosterModal(); t.complete('late.png');
  assert.equal(p.data.showPosterModal, false);
  assert.equal(p.data.posterPreviewUrl, '');
});

test('仅隐藏收入时复制保留支出并隐藏收入及结余', () => {
  const t = setup(), p = t.page;
  p.setData({hideIncome: true, monthExpenseFormatted: '1234.56', monthIncomeFormatted: '9876.54', balanceFormatted: '8641.98', dailyAverageFormatted: '41.15', topCategories: [{name:'餐饮',amountFormatted:'543.21',percent:44}], incomeCategories: [{name:'工资',amountFormatted:'9876.54',percent:100}]});
  p.copyTextSummary();
  assert.match(t.clipboard(), /1234\.56/);
  assert.match(t.clipboard(), /543\.21/);
  assert.match(t.clipboard(), /工资：\*\*\*\*/);
  assert.doesNotMatch(t.clipboard(), /9876\.54|8641\.98/);
});


test('收入切换后再次切回使用缓存，账本及主题变化不复用', () => {
  const t = setup(), p = t.page;
  p.setData({ ledgerId: 'one', selectedMonth: '2026-11' });
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePrivacy(); t.select(); t.complete('hidden.png');
  p.patches = [];
  p.togglePrivacy();
  assert.ok(p.patches.every(patch => patch.posterPreviewUrl !== '' && patch.generatingPoster !== true));
  assert.equal(p.data.posterPreviewUrl, 'visible.png');
  assert.equal(p.data.generatingPoster, false);
  p.closePosterModal(); p.setData({ ledgerId: 'two' }); p.generatePoster();
  assert.equal(p.data.generatingPoster, true);
  t.select(); t.complete('other-ledger.png');
  p.closePosterModal(); t.palette({ primaryColor: '#ffffff', incomeColor: '#222222', expenseColor: '#333333' }); p.generatePoster();
  assert.equal(p.data.generatingPoster, true);
});

test('首页全局隐藏不被海报收入开关解除', () => {
  const t = setup(), p = t.page;
  p.setData({hideAmount:true, hideIncome:true, monthExpenseFormatted:'1234.56', monthIncomeFormatted:'9876.54'});
  p.togglePrivacy(); p.copyTextSummary();
  assert.equal(p.data.hideAmount, true);
  assert.doesNotMatch(t.clipboard(), /1234\.56|9876\.54/);
});


test('转账不计入收入或支出排行，当前月日均按已过天数', async () => {
  const now = new Date(), month = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  const t = setup([{ type:'expense', amount: 300, date: `${month}-01`, categoryName:'餐饮' }, { type:'income', amount: 600, date: `${month}-01`, categoryName:'工资' }, { type:'transfer', amount: 1000, date: `${month}-01`, categoryName:'转账' }]);
  t.page.setData({ledgerId:'a', selectedMonth:month});
  await t.page.loadMonthReportData();
  assert.equal(t.page.data.monthExpense,300);
  assert.equal(t.page.data.monthIncome,600);
  assert.deepEqual(t.page.data.topCategories.map(x=>x.name), ['餐饮']);
  assert.deepEqual(t.page.data.incomeCategories.map(x=>x.name), ['工资']);
  assert.equal(Number(t.page.data.dailyAverageFormatted.replace(/,/g,'')), Number((300 / now.getDate()).toFixed(2)));
});


test('入口省略或伪造参数不能绕过本地全局隐私', () => {
  for (const options of [{}, { hideAmount: 'false' }]) {
    const t = setup([], true); t.page.onLoad(options);
    assert.equal(t.page.data.hideAmount, true);
    t.page.setData({ loading: false, monthExpenseFormatted: '4321.00' });
    t.page.copyTextSummary(); assert.doesNotMatch(t.clipboard(), /4321\.00/);
  }
});


test('缓存图片失效时清除缓存并允许重试，旧图片错误不影响新预览', () => {
  const t = setup(), p = t.page;
  p.generatePoster(); t.select(); t.complete('visible.png');
  p.togglePrivacy(); t.select(); t.complete('hidden.png');
  p.onPosterImageError({ currentTarget: { dataset: { url: 'visible.png' } } });
  assert.equal(p.data.posterPreviewUrl, 'hidden.png');
  p.onPosterImageError({ currentTarget: { dataset: { url: 'hidden.png' } } });
  assert.equal(p.data.posterPreviewUrl, '');
  p.generatePoster(); assert.equal(p.data.generatingPoster, true);
});


test('海报有效时通过 showShareImageMenu 分享临时图片路径', () => {
  const t = setup(), p = t.page;
  p.setData({ posterPreviewUrl: 'poster.png', hideAmount: false, hideIncome: false, ledgerId: 'ledger', selectedMonth: '2025-01' });
  p._reportVersion = 2;
  p._posterKey = p.posterCacheKey();
  p.data.posterPreviewKey = p._posterKey;
  p.sharePosterImage();
  assert.equal(t.shareMenuOptions().path, 'poster.png');
});

test('同名不同分类按 ID 或旧记录父分类分别汇总，特殊名称安全', async () => {
  const records = [
    {type:'expense', categoryId:'a', categoryName:'餐饮', amount:10},
    {type:'expense', categoryId:'b', categoryName:'餐饮', amount:20},
    {type:'expense', categoryName:'__proto__', amount:30},
    {type:'income', parentCategory:'工作', categoryName:'其他', amount:40},
    {type:'income', parentCategory:'投资', categoryName:'其他', amount:50},
  ];
  const t = setup(records); t.page.setData({ledgerId:'a', selectedMonth:'2025-01'});
  await t.page.loadMonthReportData();
  assert.deepEqual(t.page.data.topCategories.map(x=>x.amount), [30,20,10]);
  assert.deepEqual(t.page.data.incomeCategories.map(x=>x.amount), [50,40]);
  assert.equal(new Set(t.page.data.topCategories.map(x=>x.key)).size, 3);
  assert.equal(new Set(t.page.data.incomeCategories.map(x=>x.key)).size, 2);
});
