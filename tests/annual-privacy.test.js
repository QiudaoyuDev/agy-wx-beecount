// Run with: node --test tests/annual-privacy.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const pagePath = require.resolve('../miniprogram/pkg-report/report/annual_report');

function setup(callCloud = async () => ({ records: [], snapshotRevision: 1, hasMore: false, nextCursor: null })) {
  let definition;
  global.getApp = () => ({});
  global.Page = page => { definition = page; };
  let shareMenuOptions, albumOptions;
  global.wx = {
    vibrateShort() {}, showToast() {}, showModal() {}, openSetting() {},
    showShareImageMenu(options) { shareMenuOptions = options; },
    saveImageToPhotosAlbum(options) { albumOptions = options; },
  };
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === pagePath) {
      if (request === '../../utils/cloud') return { callCloud };
      if (request === '../../utils/appearance') return { getResolvedAppearance: () => ({ primaryColor: '#111', incomeColor: '#222', expenseColor: '#333' }) };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[pagePath];
  try { require(pagePath); } finally { Module._load = original; }
  return { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); }, shareMenuOptions: () => shareMenuOptions, albumOptions: () => albumOptions };
}

function render(page) {
  const text = [];
  const ctx = new Proxy({ fillText(value) { text.push(String(value)); } }, { get(target, key) { return key in target ? target[key] : () => {}; }, set(target, key, value) { target[key] = value; return true; } });
  page.drawPosterOnCanvas(ctx, null, 750, 1720, () => {});
  return text;
}

test('年度海报隐私覆盖所有金额，公开模式保留金额及负结余符号', () => {
  const p = setup();
  p.setData({ annualExpenseFormatted: '111.11', annualIncomeFormatted: '222.22', annualBalanceFormatted: '333.33', annualBalanceNum: -1, monthlyAverageExpenseFormatted: '444.44', annualCategories: [{ name: '餐饮', amountFormatted: '555.55', percent: 20 }], largestExpenseRecord: { categoryName: '餐饮', amountFormatted: '666.66' }, largestIncomeRecord: { categoryName: '工资', amountFormatted: '777.77' }, firstRecord: { categoryName: '餐饮', amountFormatted: '888.88' } });
  const values = ['111.11', '222.22', '333.33', '444.44', '555.55', '666.66', '777.77', '888.88'];
  const visible = render(p).join('|');
  for (const value of values) assert.ok(visible.includes(value), value);
  assert.ok(visible.includes('-¥ 333.33'));
  p.setData({ hidePosterAmount: true });
  const hidden = render(p).join('|');
  for (const value of values) assert.ok(!hidden.includes(value), value);
  assert.ok((hidden.match(/\*\*\*\*/g) || []).length >= 8);
  assert.ok(hidden.includes('20%'));
});

test('仅隐藏收入时保留支出，隐藏收入、结余和收入首笔', () => {
  const p = setup();
  p.setData({ hidePosterIncome: true, annualExpenseFormatted: '111.11', annualIncomeFormatted: '222.22', annualBalanceFormatted: '333.33', monthlyAverageExpenseFormatted: '444.44', largestExpenseRecord: { categoryName: '餐饮', amountFormatted: '555.55' }, largestIncomeRecord: { categoryName: '工资', amountFormatted: '666.66' }, firstRecord: { type: 'income', categoryName: '工资', amountFormatted: '777.77' } });
  const text = render(p).join('|');
  for (const value of ['111.11', '444.44', '555.55']) assert.ok(text.includes(value), value);
  for (const value of ['222.22', '333.33', '666.66', '777.77']) assert.ok(!text.includes(value), value);
});

test('全局隐藏金额独立于收入开关', () => {
  const p = setup();
  p.setData({ hidePosterAmount: true, hidePosterIncome: false, annualExpenseFormatted: '987.65', annualIncomeFormatted: '123.45' });
  assert.ok(!render(p).join('|').includes('987.65'));
  p.setData({ hidePosterIncome: true });
  assert.ok(!render(p).join('|').includes('123.45'));
  p.setData({ hidePosterIncome: false });
  assert.ok(!render(p).join('|').includes('987.65'));
  assert.ok(!render(p).join('|').includes('123.45'));
});

test('旧年份请求不能提前结束新请求加载，也不能覆盖新结果', async () => {
  for (const oldFirst of [true, false]) {
    const pending = [];
    const p = setup((route, payload) => new Promise((resolve, reject) => pending.push({ payload, resolve, reject })));
    p.setData({ ledgerId: 'ledger', selectedYear: '2025' });
    const first = p.loadAnnualData();
    p.setData({ selectedYear: '2026' });
    const second = p.loadAnnualData();
    const oldResult = { records: [{ date: '2025-01-01', type: 'expense', amount: 100 }], snapshotRevision: 1, hasMore: false, nextCursor: null };
    const newResult = { records: [{ date: '2026-01-01', type: 'expense', amount: 200 }], snapshotRevision: 1, hasMore: false, nextCursor: null };
    if (oldFirst) {
      pending[0].resolve(oldResult);
      await first;
      assert.equal(p.data.loading, true);
      pending[1].resolve(newResult);
      await second;
    } else {
      pending[1].resolve(newResult);
      await second;
      pending[0].resolve(oldResult);
      await first;
    }
    assert.equal(p.data.annualExpense, 200);
    assert.equal(p.data.loading, false);
  }
});

test('年度海报包含参考的七个章节并显示真实洞察', () => {
  const p = setup();
  p.setData({ avgExpensePerRecordFormatted: '121.21', dailyAverageExpenseFormatted: '232.32', savingsRate: '33.3%', peakMonthNum: 2, peakMonthExpenseFormatted: '343.43', lowestMonthNum: 3, lowestMonthExpenseFormatted: '454.54' });
  const text = render(p).join('|');
  for (const value of ['01 ·', '02 ·', '03 ·', '04 ·', '05 ·', '06 ·', '07 ·', '121.21', '232.32', '343.43', '454.54', '33.3%']) assert.ok(text.includes(value), value);
});

test('不连续的记账日期最长连续为一天，空年不虚构活跃月份', async () => {
  const p = setup(async () => ({ records: [{ date: '2026-01-01', type: 'expense', amount: 1 }, { date: '2026-01-03', type: 'expense', amount: 1 }], snapshotRevision: 1, hasMore: false, nextCursor: null }));
  p.setData({ ledgerId: 'ledger' }); await p.loadAnnualData();
  assert.equal(p.data.maxConsecutiveDays, 1);
  const empty = setup(); empty.setData({ ledgerId: 'ledger' }); await empty.loadAnnualData();
  assert.equal(empty.data.busiestMonthNum, 0);
  assert.ok(!render(empty).join('|').includes('最活跃 1月'));
});

test('海报长备注限制绘制宽度避免覆盖金额', () => {
  const p = setup(); p.setData({ largestExpenseRecord: { categoryName: '餐饮', note: '长备注'.repeat(100), amountFormatted: '12.00' } });
  const calls = [];
  const ctx = new Proxy({ fillText(...args) { calls.push(args); } }, { get(target, key) { return key in target ? target[key] : () => {}; }, set(target, key, value) { target[key] = value; return true; } });
  p.drawPosterOnCanvas(ctx, null, 750, 1720, () => {});
  const title = calls.find(args => String(args[0]).includes('长备注'));
  assert.ok(title && title[3] > 0 && title[3] <= 400);
});

test('转账不计入年度收支及支出分类', async () => {
  const p = setup(async () => ({ records: [{ date: '2026-01-01', type: 'transfer', amount: 900 }, { date: '2026-01-02', type: 'expense', amount: 100, categoryName: '餐饮' }], snapshotRevision: 1, hasMore: false, nextCursor: null }));
  p.setData({ ledgerId: 'ledger' });
  await p.loadAnnualData();
  assert.equal(p.data.annualExpense, 100);
  assert.equal(p.data.annualIncome, 0);
  assert.equal(p.data.annualCategories.length, 1);
});

test('年度分类按 categoryId 聚合，旧数据按父类和名称，兼容特殊键', async () => {
  const records = [
    { date: '2026-01-01', type: 'expense', amount: 10, categoryId: 'a', categoryName: '其他' },
    { date: '2026-01-02', type: 'expense', amount: 20, categoryId: 'b', categoryName: '其他' },
    { date: '2026-01-03', type: 'expense', amount: 30, categoryName: '餐饮', parentCategory: '生活' },
    { date: '2026-01-04', type: 'expense', amount: 40, categoryName: '餐饮', parentCategory: '出行' },
    { date: '2026-01-05', type: 'expense', amount: 50, categoryName: '__proto__' },
  ];
  const p = setup(async () => ({ records, snapshotRevision: 1, hasMore: false, nextCursor: null }));
  p.setData({ ledgerId: 'ledger' });
  await p.loadAnnualData();
  assert.equal(p.data.annualCategories.length, 5);
  assert.equal(p.data.annualCategories.reduce((sum, category) => sum + category.amount, 0), 150);
});

test('超过500条时读取所有页并固定快照版本', async () => {
  let calls = 0;
  const p = setup(async (route, payload) => {
    calls++;
    assert.equal(payload.expectedRevision, calls === 1 ? undefined : 7);
    return { records: Array.from({ length: calls <= 10 ? 50 : 1 }, () => ({ date: '2026-01-01', type: 'expense', amount: 1 })), snapshotRevision: 7, hasMore: calls <= 10, nextCursor: calls <= 10 ? { date: '2026-01-01', id: String(calls) } : null };
  });
  p.setData({ ledgerId: 'ledger', selectedYear: '2026' });
  await p.loadAnnualData();
  assert.equal(calls, 11);
  assert.equal(p.data.annualExpense, 501);
  assert.equal(p.data.annualLoadError, '');
});

test('坏游标或快照变更时报告错误，不展示部分统计', async () => {
  for (const mode of ['missing', 'contradiction', 'invalid', 'backwards', 'repeated', 'revision', 'reject']) {
    let calls = 0;
    const p = setup(async () => {
      calls++;
      if (mode === 'missing') return { records: [], snapshotRevision: 1, hasMore: true };
      if (mode === 'contradiction') return { records: [], snapshotRevision: 1, hasMore: false, nextCursor: { date: '2026-01-01', id: 'a' } };
      if (mode === 'invalid') return { records: [], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 1 } };
      if (calls === 1) return { records: [{ date: '2026-01-01', type: 'expense', amount: 10 }], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 'a' } };
      if (mode === 'reject') throw new Error('RECORD_SNAPSHOT_CHANGED');
      if (mode === 'backwards') return { records: [], snapshotRevision: 1, hasMore: true, nextCursor: { date: '2026-02-01', id: 'b' } };
      return { records: [], snapshotRevision: mode === 'revision' ? 2 : 1, hasMore: true, nextCursor: { date: '2026-01-01', id: 'a' } };
    });
    p.setData({ ledgerId: 'ledger', selectedYear: '2026', annualExpense: 999 });
    await p.loadAnnualData();
    assert.ok(p.data.annualLoadError, mode);
    assert.equal(p.data.annualExpense, 999, mode);
  }
});

test('当前有效的年度海报保存到相册并用自绘引导反馈，不再拉起微信原生图片菜单', () => {
  const p = setup();
  p.setData({ posterPreviewUrl: 'annual.png', ledgerId: 'ledger', selectedYear: '2026', hidePosterAmount: false, hidePosterIncome: false, loading: false, generatingPoster: false, annualLoadError: '' });
  p._annualRequestPending = false;
  p._annualRequestId = 1; p._posterRequestId = 1;
  p._annualDataVersion = 2; p._posterDataVersion = 2;
  p._posterLedgerId = 'ledger'; p._posterYear = '2026';
  p._posterPrivacy = false; p._posterIncomePrivacy = false;
  const palette = { primaryColor: '#111', incomeColor: '#222', expenseColor: '#333' };
  p._posterPaletteKey = `${palette.primaryColor}:${palette.incomeColor}:${palette.expenseColor}`;
  p.sharePosterImage();
  assert.equal(p.shareMenuOptions(), undefined, '不得再调用 wx.showShareImageMenu');
  assert.equal(p.albumOptions().filePath, 'annual.png', '必须保存当前海报到相册');
  p.albumOptions().success();
  assert.equal(p.data.showShareGuide, true, '保存成功后用自绘 bee-confirm 引导手动发送');
  assert.equal(p.data.shareGuideTitle, '海报已保存到相册');
  assert.equal(p.data.shareGuideAction, '');
  p.albumOptions().fail(new Error('auth deny'));
  assert.equal(p.data.shareGuideAction, 'openSetting');
  assert.equal(p.data.shareGuideConfirmText, '去设置');
  assert.equal(p.data.shareGuideShowCancel, true);
});

test('年报页面的全部直显金额均受全局隐藏开关保护', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxml'), 'utf8');
  const directAmounts = ['annualExpenseFormatted', 'annualIncomeFormatted', 'annualBalanceFormatted', 'monthlyAverageExpenseFormatted', 'avgExpensePerRecordFormatted', 'dailyAverageExpenseFormatted', 'peakMonthExpenseFormatted', 'lowestMonthExpenseFormatted', 'savingsRate', 'item.amountFormatted', 'largestExpenseRecord.amountFormatted', 'largestIncomeRecord.amountFormatted', 'firstRecord.amountFormatted'];
  for (const value of directAmounts) {
    const lines = wxml.split(/\r?\n/).filter(line => line.includes(value));
    assert.ok(lines.length > 0, value);
    assert.ok(lines.every(line => line.includes('hidePosterAmount ?')), `${value} must honor global privacy`);
  }
});

test('页面负结余显示负号，预览使用导出的 Canvas 图片', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxml'), 'utf8');
  assert.match(wxml, /annualBalanceNum >= 0 \? '\+' : '-'/);
  assert.match(wxml, /src="{{posterPreviewUrl}}"/);
  assert.match(wxml, /style="width: 750px; height: {{posterCanvasHeight}}px;/);
});

test('年度记账成就徽章文本无冗余空白节点且居中对齐样式规范', () => {
  const wxml = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxml'), 'utf8');
  const wxss = fs.readFileSync(require.resolve('../miniprogram/pkg-report/report/annual_report.wxss'), 'utf8');
  assert.match(wxml, /<text class="ach-badge \{\{item\.unlocked \? 'badge-yes' : 'badge-no'\}\}">\{\{item\.unlocked \? '已达成' : '待解锁'\}\}<\/text>/);
  assert.match(wxss, /\.ach-badge\s*\{[^}]*display:\s*inline-flex/);
  assert.match(wxss, /\.ach-badge\s*\{[^}]*align-items:\s*center/);
  assert.match(wxss, /\.ach-badge\s*\{[^}]*justify-content:\s*center/);
  assert.match(wxss, /\.ach-badge\s*\{[^}]*height:\s*48rpx/);
  assert.match(wxss, /\.ach-badge\s*\{[^}]*line-height:\s*1/);
});
