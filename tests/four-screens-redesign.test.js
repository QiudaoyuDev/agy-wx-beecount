const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

test('日历改版：同日双收支简标、排除转账误算入支出、含跨月灰格且点击跨月格切月、自定义滚轮年月选择', async (t) => {
  const previous = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  let def;
  const requests = [];
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger_cal' } },
    whenLoginReady: (cb) => cb && cb({ currentLedger: { _id: 'ledger_cal' } }),
  });
  global.Page = (d) => { def = d; };
  global.wx = {
    cloud: {
      callFunction: (opts) => {
        requests.push(opts);
        if (opts.success) {
          opts.success({
            result: {
              success: true,
              data: {
                records: [
                  { _id: 'r1', date: '2026-11-16', type: 'transfer', amount: 69, account: '微信', toAccount: '银行卡' },
                  { _id: 'r2', date: '2026-11-16', type: 'income', amount: 99, categoryName: '工资', account: '银行卡' },
                  { _id: 'r3', date: '2026-11-16', type: 'expense', amount: 9, categoryName: '餐饮', account: '微信' },
                ],
              },
            },
          });
        }
      },
    },
  };

  const calPath = require.resolve('../miniprogram/pkg-record/calendar/calendar.js');
  delete require.cache[calPath];
  require(calPath);

  t.after(() => {
    global.Page = previous.Page;
    global.getApp = previous.getApp;
    global.wx = previous.wx;
    delete require.cache[calPath];
  });

  const page = {
    ...def,
    data: structuredClone(def.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  page.onLoad({ month: '2026-11', date: '2026-11-16', ledgerId: 'ledger_cal' });
  await new Promise(setImmediate);

  // 2026-11-01 是周日，应包含上月 6 个灰格 + 本月 30 格 + 下月 6 个灰格 = 42 格
  assert.equal(page.data.calendarDays.length, 42);
  assert.equal(page.data.calendarDays[0].isOutside, true);
  assert.equal(page.data.calendarDays[0].dayNum, 26);

  // 11月16日应同时展示支出 -9 和收入 +99，且转账 69 不计入支出
  const day16 = page.data.calendarDays.find((d) => !d.isOutside && d.dateStr === '2026-11-16');
  assert.ok(day16);
  assert.equal(day16.hasExpense, true);
  assert.equal(day16.hasIncome, true);
  assert.equal(day16.expenseShort, '9');
  assert.equal(day16.incomeShort, '99');
  assert.equal(page.data.monthExpense, 9);
  assert.equal(page.data.monthIncome, 99);
  assert.equal(page.data.selectedDayRecords.length, 3);
  assert.equal(page.data.selectedDayRecords[0].isTransfer, true);
  assert.equal(page.data.selectedDayRecords[0].displayAmount, '69.00');

  // 点击跨月灰格（2026-10-31）应切换至 2026-10
  page.onSelectDay({ currentTarget: { dataset: { date: '2026-10-31', outside: true } } });
  assert.equal(page.data.selectedMonth, '2026-10');
  assert.equal(page.data.selectedDate, '2026-10-31');

  // 自定义滚轮年月选择器
  page.openMonthPicker();
  assert.equal(page.data.showMonthPicker, true);
  const idx2025 = page.data.pickerYears.indexOf(2025);
  page.onMonthPickerViewChange({ detail: { value: [idx2025, 4] } }); // 2025年5月
  page.confirmMonthPicker();
  assert.equal(page.data.showMonthPicker, false);
  assert.equal(page.data.selectedMonth, '2025-05');
  assert.equal(page.data.displayYearMonth, '2025年5月');
});

test('洞察改版：趋势波动曲线节点选择与均值计算', (t) => {
  const previous = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  let def;
  global.getApp = () => ({
    globalData: { isLoggedIn: true, openid: 'u1', currentLedger: { _id: 'l1', name: '日常账本' } },
    whenLoginReady: () => () => {},
    getDashboardCacheRevision: () => 1,
  });
  global.Page = (d) => { def = d; };
  global.wx = { cloud: { callFunction() {} } };

  const anaPath = require.resolve('../miniprogram/pages/analytics/analytics.js');
  delete require.cache[anaPath];
  require(anaPath);

  t.after(() => {
    global.Page = previous.Page;
    global.getApp = previous.getApp;
    global.wx = previous.wx;
    delete require.cache[anaPath];
  });

  const page = {
    ...def,
    data: structuredClone(def.data),
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (cb) cb();
    },
  };

  page.renderAnalysisData(
    {
      overview: { expense: 300, income: 500, expenseCount: 2, incomeCount: 1, recordCount: 3 },
      categories: [],
      incomeCategories: [],
      recentMonths: [
        { key: '2026-09', label: '9月', expense: 100, income: 200 },
        { key: '2026-10', label: '10月', expense: 200, income: 300 },
        { key: '2026-11', label: '11月', expense: 300, income: 500 },
      ],
    },
    'expense'
  );

  assert.equal(page.data.trendBars.length, 3);
  assert.equal(page.data.trendAverageFormatted, '200.00');
  assert.equal(page.data.trendSelectedIndex, 2);
  assert.equal(page.data.selectedTrendPoint.label, '11月');

  page.onSelectTrendPoint({ currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.data.trendSelectedIndex, 0);
  assert.equal(page.data.selectedTrendPoint.label, '9月');
  assert.equal(page.data.selectedTrendPoint.amount, '100');
});

test('记账大改版：支持 + - × ÷ 四则运算、除零保护、等号结算与单屏一键切换分类', (t) => {
  const previous = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  let def;
  const toasts = [];
  global.getApp = () => ({ globalData: { currentLedger: { _id: 'l1', name: '测试账本' } } });
  global.Page = (d) => { def = d; };
  global.wx = {
    showToast: (opts) => toasts.push(opts.title),
    getStorageSync: () => undefined,
  };

  const editorPath = require.resolve('../miniprogram/pages/record/editor.js');
  delete require.cache[editorPath];
  require(editorPath);

  t.after(() => {
    global.Page = previous.Page;
    global.getApp = previous.getApp;
    global.wx = previous.wx;
    delete require.cache[editorPath];
  });

  const page = {
    ...def,
    data: structuredClone(def.data),
    setData(patch) { Object.assign(this.data, patch); },
    syncTabBarForStep() {},
  };

  // 先选分类 -> 打开底部面板 (entryStep === 'form')
  page.selectCategory({ currentTarget: { dataset: { category: { id: 'c1', name: '餐饮' } } } });
  assert.equal(page.data.entryStep, 'form');
  assert.equal(page.data.selectedCategory.name, '餐饮');

  // 乘法 12 × 3 = 36
  page.onKeyTap({ currentTarget: { dataset: { key: '1' } } });
  page.onKeyTap({ currentTarget: { dataset: { key: '2' } } });
  page.onKeyTap({ currentTarget: { dataset: { key: '×' } } });
  page.onKeyTap({ currentTarget: { dataset: { key: '3' } } });
  page.onEqualsTap();
  assert.equal(page.data.amountStr, '36');
  assert.equal(page.data.op, null);

  // 除法 36 ÷ 4 = 9
  page.onKeyTap({ currentTarget: { dataset: { key: '÷' } } });
  page.onKeyTap({ currentTarget: { dataset: { key: '4' } } });
  page.onEqualsTap();
  assert.equal(page.data.amountStr, '9');

  // 除零保护：9 ÷ 0 不崩溃且提示
  page.onKeyTap({ currentTarget: { dataset: { key: '÷' } } });
  page.onKeyTap({ currentTarget: { dataset: { key: '0' } } });
  page.onEqualsTap();
  assert.equal(page.data.amountStr, '9');
  assert.ok(toasts.includes('除数不能为 0'));

  // 单屏直接切换分类，不丢失已输入的金额 9
  page.selectCategory({ currentTarget: { dataset: { category: { id: 'c2', name: '交通' } } } });
  assert.equal(page.data.entryStep, 'form');
  assert.equal(page.data.selectedCategory.name, '交通');
  assert.equal(page.data.amountStr, '9');
});

test('精修回归门禁：日历内联今天与透明滚轮指示层、记账无冲突旧样式与退格图标、洞察高对比顶栏', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');

  const calWxml = fs.readFileSync(path.join(root, 'miniprogram/pkg-record/calendar/calendar.wxml'), 'utf8');
  const calWxss = fs.readFileSync(path.join(root, 'miniprogram/pkg-record/calendar/calendar.wxss'), 'utf8');
  assert.doesNotMatch(calWxml, /calendar-action-strip/);
  assert.match(calWxml, /class="calendar-card-header"[\s\S]*?class="today-text-btn/);
  assert.match(calWxss, /\.month-picker-indicator\s*\{[^}]*background-color:\s*rgba\(/);
  assert.doesNotMatch(calWxss, /\.month-picker-indicator\s*\{[^}]*var\(--bee-soft/);

  const edWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/record/editor.wxml'), 'utf8');
  const edWxss = fs.readFileSync(path.join(root, 'miniprogram/pages/record/editor.wxss'), 'utf8');
  assert.match(edWxml, /\/icons\/ui\/Backspace\.svg/);
  assert.equal((edWxss.match(/\.keypad-grid\s*\{/g) || []).length, 1, 'editor.wxss 不得残留重复 .keypad-grid 覆盖');
  assert.equal((edWxss.match(/\.record-tags-section\s*\{/g) || []).length, 0, 'editor.wxss 不得残留旧 .record-tags-section 覆盖 .dock-tag-chip');
  assert.equal((edWxss.match(/\.action-btn-secondary\s*\{/g) || []).length, 1, 'editor.wxss 不得残留旧 .action-btn-secondary 高度覆盖');
  assert.match(edWxss, /\.key-btn-op\s*\{[^}]*--bee-primary-soft-16/);
  assert.match(edWxss, /\.key-btn-op\s*\{[^}]*--bee-key-op-ink/);
  assert.match(edWxss, /\.key-btn-op\.op-active\s*\{[^}]*var\(--bee-primary/);

  const anaWxml = fs.readFileSync(path.join(root, 'miniprogram/pages/analytics/analytics.wxml'), 'utf8');
  const anaWxss = fs.readFileSync(path.join(root, 'miniprogram/pages/analytics/analytics.wxss'), 'utf8');
  assert.match(anaWxml, /class="mode-tab-underline-bar"/);
  assert.match(anaWxss, /\.mode-tab-underline-bar\s*\{[^}]*background-color:\s*var\(--bee-primary/);
});
