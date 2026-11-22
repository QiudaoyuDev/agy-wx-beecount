// 账单详情页方案 A-1 UI/UX 升级与 P0 修复回归测试
// Run with: node --test tests/record-detail-a1.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function setupDetailPage(cloudImpl, wxOverrides = {}) {
  const file = require.resolve('../miniprogram/pkg-record/record/detail.js');
  const prev = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  const clipCalls = [];
  const toasts = [];
  let definition;

  global.Page = (def) => { definition = def; };
  global.getApp = () => ({ globalData: { currentLedger: { _id: 'L1', name: '个人日常' } } });
  global.wx = {
    setNavigationBarTitle() {},
    showToast: (opts) => toasts.push(opts),
    setClipboardData: (opts) => {
      clipCalls.push(opts.data);
      if (typeof opts.success === 'function') opts.success();
    },
    previewImage() {},
    switchTab() {},
    ...wxOverrides,
  };

  const original = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === file && request === '../../utils/cloud') {
      return { callCloud: cloudImpl };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[file];
  try { require(file); } finally { Module._load = original; }

  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };
  const restore = () => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete global[k]; else global[k] = v;
    }
    delete require.cache[file];
  };
  return { page, clipCalls, toasts, restore };
}

test('账单详情 A-1 静态契约：左对齐票头、动态语义徽标、皮肤退让、纯图标复制与诚实空账户', () => {
  const wxml = read('miniprogram/pkg-record/record/detail.wxml');
  const wxss = read('miniprogram/pkg-record/record/detail.wxss');

  // 1. A-1 双行左对齐 Hero 与转账流向条
  assert.match(wxml, /class="hero-top-row"/);
  assert.match(wxml, /class="hero-amount-row"/);
  assert.match(wxml, /class="transfer-flow-bar"/);

  // 2. Hero 取消死白渐变；暖金托底与齿孔在皮肤模式下自动隐藏
  const heroRule = wxss.match(/\.ticket-hero-section\s*\{([^}]*)\}/);
  assert.ok(heroRule);
  assert.doesNotMatch(heroRule[1], /linear-gradient|#FFFFFF/i);
  assert.match(wxss, /\.appearance-skinned\s+\.detail-scroll-inner::before\s*\{\s*display:\s*none;\s*\}/);
  assert.match(wxss, /\.appearance-skinned\s+\.tear-notch\s*\{\s*display:\s*none;\s*\}/);

  // 3. 类型徽标完全使用动态令牌，不硬编码绿框导致红绿反转错色
  const expBadgeRule = wxss.match(/\.badge-expense\s*\{([^}]*)\}/);
  const incBadgeRule = wxss.match(/\.badge-income\s*\{([^}]*)\}/);
  assert.match(expBadgeRule[1], /var\(--bee-expense-light/);
  assert.doesNotMatch(expBadgeRule[1], /border:\s*1rpx solid rgba\(22,\s*163,\s*74/);
  assert.match(incBadgeRule[1], /var\(--bee-income-light/);

  // 4. 空账户不虚构「微信钱包」或「默认账户」
  assert.doesNotMatch(wxml, /微信钱包|默认账户/);
  assert.match(wxml, /未关联账户/);

  // 5. 备注复制按钮仅展示 Copy.svg 图标，不含可见文字节点
  const copyBtnMatch = wxml.match(/<view class="note-copy-btn"[^>]*>([\s\S]*?)<\/view>/);
  assert.ok(copyBtnMatch, '存在备注复制按钮');
  assert.match(copyBtnMatch[0], /bindtap="onCopyNote"/);
  assert.match(copyBtnMatch[0], /aria-label="复制备注"/);
  assert.match(copyBtnMatch[1], /\/icons\/ui\/Copy\.svg/);
  assert.doesNotMatch(copyBtnMatch[1], /<text|复制/);

  // 6. 底部按钮精简文案为「删除」与「编辑账单」，删除弹窗补齐转账颜色
  assert.match(wxml, /<text class="action-btn-text">删除<\/text>/);
  assert.match(wxml, /<text class="action-btn-text">编辑账单<\/text>/);
  assert.match(wxml, /modal-record-amount[^>]*color-transfer/);

  // 7. 字阶、字重、纯净金额、单行时间与轻量附属备注层契约
  assert.match(wxss, /\.amount-digits\s*\{[^}]*font-size:\s*74rpx;/);
  assert.match(wxss, /\.label-text\s*\{[^}]*font-size:\s*29rpx;/);
  assert.match(wxss, /\.val-text\s*\{[^}]*font-size:\s*30rpx;/);
  assert.match(wxss, /\.note-block-text\s*\{[^}]*font-size:\s*26rpx;[^}]*font-weight:\s*400;[^}]*color:\s*var\(--bee-text-secondary/s);
  const noteBlockRule = wxss.match(/\.note-block\s*\{([^}]*)\}/);
  assert.ok(noteBlockRule, '存在 .note-block 样式规则');
  assert.doesNotMatch(noteBlockRule[1], /background\s*:/, '备注区不再使用厚重灰底卡片包裹');
  assert.match(noteBlockRule[1], /border-bottom:\s*1rpx solid var\(--bee-divider/);
  assert.match(wxss, /\.note-block-text--clamped\s*\{[^}]*-webkit-line-clamp:\s*2;/s);
  assert.match(wxml, /bindtap="onToggleNoteExpand"/);
  assert.doesNotMatch(wxml, /date-secondary/, '记账时间改为单行展示，不再渲染次行');
  assert.doesNotMatch(wxml, /class="amount-sign"/, '账单详情顶部金额不再显示正负号');
  assert.doesNotMatch(wxml, /class="amount-currency"/, '账单详情顶部金额不再显示 ¥ 货币前缀');
  const tagsRowIdx = wxml.indexOf('class="ticket-row tags-row"');
  const noteBlockIdx = wxml.indexOf('class="note-block');
  assert.ok(tagsRowIdx > 0 && noteBlockIdx > 0 && tagsRowIdx < noteBlockIdx, '账单详情关联标签应位于备注上方');
});

test('账单详情 A-1 行为：转账双边账户、共享账本家庭归属与备注复制', async (t) => {
  let response;
  const { page, clipCalls, toasts, restore } = setupDetailPage(async () => response);
  t.after(restore);

  // 1. 共享账本支出：展示付款与消费归属
  response = {
    record: {
      _id: 'r-shared',
      type: 'expense',
      categoryName: '买菜日用',
      amount: 88.5,
      date: '2026-11-20',
      account: '',
      note: '周末盒马采买',
      familyDisplay: { payerName: '小明', consumerName: '公共（按记录人展示）' },
    },
    ledger: { _id: 'L2', name: '我们的小家', type: 'shared' },
    canEdit: true,
    canDelete: true,
  };
  await page.fetchRecordDetail('r-shared');
  assert.equal(page.data.record.displayAccount, '');
  assert.equal(page.data.record.familySummary, '付款：小明 · 归属：公共（按记录人展示）');

  // 2. 复制备注：写入剪贴板并轻提示
  page.onCopyNote();
  assert.deepEqual(clipCalls, ['周末盒马采买']);
  assert.equal(toasts.at(-1).title, '已复制备注');

  // 3. 共享账本收入：展示收入归属
  response = {
    record: {
      _id: 'r-inc',
      type: 'income',
      categoryName: '工资',
      amount: 12000,
      date: '2026-11-20',
      account: '招行卡',
      incomeOwnerName: '小红',
    },
    ledger: { _id: 'L2', name: '我们的小家', type: 'shared' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-inc');
  assert.equal(page.data.record.familySummary, '收入归属：小红');

  // 4. 转账记录：识别 isTransfer 与双边账户，不展示家庭消费归属
  response = {
    record: {
      _id: 'r-trf',
      type: 'transfer',
      categoryName: '转账',
      amount: 1200,
      date: '2026-11-20',
      account: '招行储蓄卡',
      toAccount: '招行信用卡',
    },
    ledger: { _id: 'L2', name: '我们的小家', type: 'shared' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-trf');
  assert.equal(page.data.record.isTransfer, true);
  assert.equal(page.data.record.displayAccount, '招行储蓄卡');
  assert.equal(page.data.record.displayToAccount, '招行信用卡');
  assert.equal(page.data.record.familySummary, '');

  // 无备注时调用 onCopyNote 不触发剪贴板
  page.onCopyNote();
  assert.equal(clipCalls.length, 1);
});

test('账单详情轻量备注层：无备注/空白备注、短备注单行、中长备注多行与折叠展开状态', async (t) => {
  let response;
  const { page, clipCalls, restore } = setupDetailPage(async () => response);
  t.after(restore);

  // 1. 空白备注按无备注处理，不展示且不复制
  response = {
    record: { _id: 'r-empty', type: 'expense', categoryName: '餐饮', amount: 18, date: '2026-11-20', note: '   ' },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-empty');
  assert.equal(page.data.record.noteDisplay, '');
  assert.equal(page.data.record.noteIsMultiline, false);
  assert.equal(page.data.record.noteCollapsible, false);
  page.onCopyNote();
  assert.equal(clipCalls.length, 0);

  // 2. 短备注：单行协同展示，无折叠开关
  response = {
    record: { _id: 'r-short', type: 'expense', categoryName: '餐饮', amount: 32, date: '2026-11-20', note: '周末盒马采买' },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-short');
  assert.equal(page.data.record.noteDisplay, '周末盒马采买');
  assert.equal(page.data.record.noteIsMultiline, false);
  assert.equal(page.data.record.noteCollapsible, false);
  assert.equal(page.data.noteExpanded, false);

  // 3. 中等长度两行备注：切换为紧凑多行，但不过度显示折叠开关
  const mediumNote = '和朋友聚餐AA分摊，包含火锅和饮料费用';
  response = {
    record: { _id: 'r-med', type: 'expense', categoryName: '餐饮', amount: 120, date: '2026-11-20', note: mediumNote },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-med');
  assert.equal(page.data.record.noteIsMultiline, true);
  assert.equal(page.data.record.noteCollapsible, false);
  page.onToggleNoteExpand();
  assert.equal(page.data.noteExpanded, false);

  // 4. 长备注：默认折叠，支持展开与收起；同记录静默刷新保留展开态，切记录自动收起
  const longNote = '周末和家人去盒马买了水果蔬菜牛奶和生活日用品，顺便给家里带了两杯咖啡和早餐面包，下周记得核对家庭公共账单补货清单。';
  response = {
    record: { _id: 'r-long', type: 'expense', categoryName: '购物', amount: 268.5, date: '2026-11-20', note: longNote },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-long');
  assert.equal(page.data.record.noteIsMultiline, true);
  assert.equal(page.data.record.noteCollapsible, true);
  assert.equal(page.data.noteExpanded, false);

  page.onToggleNoteExpand();
  assert.equal(page.data.noteExpanded, true);

  await page.fetchRecordDetail('r-long', { silent: true });
  assert.equal(page.data.noteExpanded, true, '同记录静默刷新应保留当前展开状态');

  page.onToggleNoteExpand();
  assert.equal(page.data.noteExpanded, false);

  page.onToggleNoteExpand();
  assert.equal(page.data.noteExpanded, true);

  response = {
    record: { _id: 'r-other-long', type: 'expense', categoryName: '购物', amount: 99, date: '2026-11-21', note: '第一行\n第二行\n第三行' },
    ledger: { _id: 'L1', name: '个人日常', type: 'personal' },
    canEdit: true,
  };
  await page.fetchRecordDetail('r-other-long');
  assert.equal(page.data.record.noteCollapsible, true);
  assert.equal(page.data.noteExpanded, false, '切换到另一条长备注账单应重置为折叠状态');
});
