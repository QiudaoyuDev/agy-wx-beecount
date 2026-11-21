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

  // 7. 方案 1 舒适充实版字阶、字重、纯净金额与单行时间契约
  assert.match(wxss, /\.amount-digits\s*\{[^}]*font-size:\s*74rpx;/);
  assert.match(wxss, /\.label-text\s*\{[^}]*font-size:\s*29rpx;/);
  assert.match(wxss, /\.val-text\s*\{[^}]*font-size:\s*30rpx;/);
  assert.match(wxss, /\.note-block-text\s*\{[^}]*font-size:\s*29rpx;/);
  assert.doesNotMatch(wxml, /date-secondary/, '记账时间改为单行展示，不再渲染次行');
  assert.doesNotMatch(wxml, /class="amount-sign"/, '账单详情顶部金额不再显示正负号');
  assert.doesNotMatch(wxml, /class="amount-currency"/, '账单详情顶部金额不再显示 ¥ 货币前缀');
  const tagsRowIdx = wxml.indexOf('class="ticket-row tags-row"');
  const noteBlockIdx = wxml.indexOf('class="note-block"');
  assert.ok(tagsRowIdx > 0 && noteBlockIdx > 0 && tagsRowIdx < noteBlockIdx, '账单详情关联标签应位于备注说明上方');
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
