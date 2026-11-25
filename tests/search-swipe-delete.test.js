const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('搜索界面模板 WXML 规范验证：移除凭证、移除操作文案与二次弹窗，支持滑动删除与方向A弹层', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-record/record/search.wxml'), 'utf8');

  // 1. 移除凭证角标
  assert.equal(wxml.includes('receipt-badge'), false, 'WXML 中不应再包含 receipt-badge');
  assert.equal(wxml.includes('<text>凭证</text>'), false, 'WXML 中不应再包含「凭证」文字角标');

  // 2. 移除点击操作提示文案
  assert.equal(wxml.includes('record-more-hint'), false, 'WXML 中不应再包含 record-more-hint');
  assert.equal(wxml.includes('点击操作'), false, 'WXML 中不应再包含「点击操作」提示文本');

  // 3. 移除底部 ActionSheet 弹层结构
  assert.equal(wxml.includes('action-sheet-mask'), false, 'WXML 中不应再包含 action-sheet-mask 弹窗遮罩');
  assert.equal(wxml.includes('action-sheet-box'), false, 'WXML 中不应再包含 action-sheet-box 弹窗容器');

  // 4. 左滑快捷删除结构（WXS 跟手拖动）
  assert.match(wxml, /<wxs\s+src="\.\.\/\.\.\/utils\/swipe-delete\.wxs"\s+module="swipe"/, '应当引入 swipe-delete.wxs 模块');
  assert.match(wxml, /class="swipe-cell-wrapper/, '应当包含滑动单元格外层包裹容器');
  assert.match(wxml, /class="swipe-actions-right"/, '应当包含右侧滑动操作区');
  assert.match(wxml, /class="swipe-delete-btn"/, '应当包含右侧快捷删除按钮');
  assert.match(wxml, /catchtap="onDeleteRecord"/, '右侧删除按钮应当绑定 catchtap="onDeleteRecord" 阻止冒泡');
  assert.match(wxml, /swiped-left/, '卡片展开时应当支持 swiped-left 样式');
  assert.match(wxml, /bind:touchstart="\{\{swipe\.onTouchStart\}\}"/, '卡片外层应当绑定 WXS onTouchStart');
  assert.match(wxml, /bind:touchmove="\{\{swipe\.onTouchMove\}\}"/, '卡片外层应当绑定 WXS onTouchMove');
  assert.match(wxml, /bind:touchend="\{\{swipe\.onTouchEnd\}\}"/, '卡片外层应当绑定 WXS onTouchEnd');
  assert.match(wxml, /catchtap="onRecordTap"/, '卡片应当绑定 catchtap="onRecordTap"');

  // 5. 保留 bee-confirm 二次确认弹窗
  assert.match(wxml, /<bee-confirm/, '应当保留 bee-confirm 危险操作删除确认弹窗');

  // 6. 重置按钮三条件同时满足时显示
  assert.match(wxml, /wx:if="{{showResetBtn}}"/, '重置按钮应当由 showResetBtn 控制显示');

  // 7. 方向 A 弹层结构：账户双列网格 + 时间 3x2 网格与自定义日期
  assert.match(wxml, /account-grid/, '应当包含方向 A 的账户网格 account-grid');
  assert.match(wxml, /account-grid-card/, '应当包含账户网格卡片 account-grid-card');
  assert.match(wxml, /time-pills-grid/, '应当包含时间快捷胶囊网格 time-pills-grid');
  assert.match(wxml, /custom-date-range-box/, '应当包含自定义日期区间选择盒子 custom-date-range-box');
});

test('搜索界面样式 WXSS 规范验证：包含左滑抽屉与方向 A 底部弹层样式', () => {
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pkg-record/record/search.wxss'), 'utf8');

  assert.match(wxss, /\.swipe-cell-wrapper/, 'WXSS 应当定义 swipe-cell-wrapper');
  assert.match(wxss, /\.swipe-actions-right/, 'WXSS 应当定义 swipe-actions-right');
  assert.match(wxss, /\.swipe-delete-btn/, 'WXSS 应当定义 swipe-delete-btn');
  assert.match(wxss, /\.record-card\.swiped-left/, 'WXSS 应当定义 swiped-left 的 transform 偏移');
  assert.equal(wxss.includes('receipt-badge'), false, 'WXSS 不应包含无用 receipt-badge 样式');
  assert.equal(wxss.includes('record-more-hint'), false, 'WXSS 不应包含无用 record-more-hint 样式');
  assert.equal(wxss.includes('.action-sheet-mask'), false, 'WXSS 不应包含废弃的 action-sheet-mask 样式');

  // 方向 A 弹层样式验证
  assert.match(wxss, /\.filter-sheet-mask/, 'WXSS 应当定义 filter-sheet-mask');
  assert.match(wxss, /\.filter-sheet-panel/, 'WXSS 应当定义 filter-sheet-panel');
  assert.match(wxss, /\.account-grid/, 'WXSS 应当定义 account-grid');
  assert.match(wxss, /\.account-grid-card/, 'WXSS 应当定义 account-grid-card');
  assert.match(wxss, /\.time-pills-grid/, 'WXSS 应当定义 time-pills-grid');
  assert.match(wxss, /\.custom-date-range-box/, 'WXSS 应当定义 custom-date-range-box');
});

test('搜索界面逻辑 JS 验证：手势防误触、左滑展开与收起、直接点击进入详情、删除弹窗', () => {
  let definition;
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger-mock-123' } },
    whenLoginReady(fn) { fn({}); },
  });
  global.Page = (val) => { definition = val; };

  delete require.cache[require.resolve('../miniprogram/pkg-record/record/search.js')];
  require('../miniprogram/pkg-record/record/search.js');

  const navigations = [];
  global.wx = {
    navigateTo(opts) {
      navigations.push(opts.url);
    },
    showToast() {},
  };

  const p = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  p.setData({
    ledgerId: 'ledger-mock-123',
    records: [
      { id: 'rec-1', categoryName: '餐饮', amountFormatted: '38.00', ledgerId: 'ledger-mock-123' },
      { id: 'rec-2', categoryName: '交通', amountFormatted: '12.00', ledgerId: 'ledger-mock-123' },
    ],
  });

  // 1. 直接点击记录：直接跳转详情页
  p.onRecordTap({ currentTarget: { dataset: { item: p.data.records[0] } } });
  assert.equal(navigations.length, 1);
  assert.equal(navigations[0], '/pkg-record/record/detail?id=rec-1&ledgerId=ledger-mock-123');

  // 2. WXS 左滑吸附展开删除
  p.onSwipeOpen({ id: 'rec-1', suppressTap: false });
  assert.equal(p.data.openedRecordId, 'rec-1', '左滑后 rec-1 应当处于展开状态');

  // 3. 当已有项展开时，再次点击该项仅收起，不触发跳转
  navigations.length = 0;
  p.onRecordTap({ currentTarget: { dataset: { item: p.data.records[0] } } });
  assert.equal(p.data.openedRecordId, '', '点击展开项应当收起');
  assert.equal(navigations.length, 0, '收起展开项时不应跳转详情');

  // 4. 当某项展开时，点击其他项也仅收起，不触发跳转
  p.setData({ openedRecordId: 'rec-1' });
  navigations.length = 0;
  p.onRecordTap({ currentTarget: { dataset: { item: p.data.records[1] } } });
  assert.equal(p.data.openedRecordId, '', '点击其他项应当收起展开项');
  assert.equal(navigations.length, 0, '不应跳转');

  // 5. 拖动松手后的防误触窗口内，点击记录不触发跳转
  p.onSwipeClose({ id: 'rec-1', suppressTap: true });
  navigations.length = 0;
  p.onRecordTap({ currentTarget: { dataset: { item: p.data.records[0] } } });
  assert.equal(navigations.length, 0, '拖动松手防误触窗口内不应跳转详情');
  p._suppressNextTapUntil = 0;

  // 6. 右滑收起测试
  p.setData({ openedRecordId: 'rec-2' });
  p.onSwipeClose({ id: 'rec-2', suppressTap: false });
  assert.equal(p.data.openedRecordId, '', '右滑当前项应当收起');

  // 7. 点击空白区域收起并递增 swipeCloseSeq
  const prevSeq = p.data.swipeCloseSeq;
  p.setData({ openedRecordId: 'rec-2' });
  p.onPageTap();
  assert.equal(p.data.openedRecordId, '', '点击空白区域应当收起已展开项');
  assert.equal(p.data.swipeCloseSeq, prevSeq + 1, '点击空白区域应当通知 WXS 收起');

  // 8. 点击滑出的删除按钮触发确认弹窗
  p.onDeleteRecord({ currentTarget: { dataset: { item: p.data.records[0] } } });
  assert.equal(p.data.showDeleteConfirm, true);
  assert.deepEqual(p.data.pendingDeleteRecord, p.data.records[0]);

  // 9. 取消删除并收起滑开行
  p.setData({ openedRecordId: 'rec-1' });
  p.cancelDeleteRecord();
  assert.equal(p.data.showDeleteConfirm, false);
  assert.equal(p.data.pendingDeleteRecord, null);
  assert.equal(p.data.openedRecordId, '');
});

test('搜索界面重置按钮出现条件与方向 A 底部弹层选择交互验证', () => {
  let definition;
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger-mock-123' } },
    whenLoginReady(fn) { fn({}); },
  });
  global.Page = (val) => { definition = val; };

  delete require.cache[require.resolve('../miniprogram/pkg-record/record/search.js')];
  require('../miniprogram/pkg-record/record/search.js');

  const p = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
    fetchRecords() {},
  };

  p.setData({
    accountOptions: ['全部账户', '微信支付', '招商银行'],
    selectedType: 'all',
    selectedAccount: '全部账户',
    selectedDateRange: '全部时间',
    showResetBtn: false,
  });

  // 1. 默认情况下，showResetBtn 必须为 false
  assert.equal(p.data.showResetBtn, false, '默认初始状态重置按钮必须隐藏');

  // 2. 仅切换类型为支出，其他两者为默认，showResetBtn 仍必须为 false
  p.onTypeChange({ currentTarget: { dataset: { type: 'expense' } } });
  assert.equal(p.data.selectedType, 'expense');
  assert.equal(p.data.showResetBtn, false, '仅切换类型时重置按钮不应显示');

  // 3. 仅切换类型 + 账户，时间仍为默认全部时间，showResetBtn 仍必须为 false
  p.openAccountSheet();
  assert.equal(p.data.showAccountSheet, true);
  assert.equal(p.data.accountSheetCards.length, 3);
  p.onSelectAccountCard({ currentTarget: { dataset: { name: '微信支付' } } });
  assert.equal(p.data.showAccountSheet, false);
  assert.equal(p.data.selectedAccount, '微信支付');
  assert.equal(p.data.showResetBtn, false, '切换类型和账户但未切时间，重置按钮不应显示');

  // 4. 三者同时切换（类型=expense, 账户=微信支付, 时间=本月）：showResetBtn 必须变为 true！
  p.openDateRangeSheet();
  assert.equal(p.data.showDateRangeSheet, true);
  p.onSelectDateRangePill({ currentTarget: { dataset: { range: '本月' } } });
  assert.equal(p.data.showDateRangeSheet, false);
  assert.equal(p.data.selectedDateRange, '本月');
  assert.equal(p.data.showResetBtn, true, '三者同时切换时，重置按钮必须显示！');

  // 5. 将类型切回 'all'：三者不再同时满足，showResetBtn 必须回到 false
  p.onTypeChange({ currentTarget: { dataset: { type: 'all' } } });
  assert.equal(p.data.showResetBtn, false, '将类型切回全部后，重置按钮必须自动隐藏');

  // 6. 再次将类型切为 'expense'（重新满足三者切换），然后点击重置按钮
  p.onTypeChange({ currentTarget: { dataset: { type: 'expense' } } });
  assert.equal(p.data.showResetBtn, true);

  p.resetFilters();
  assert.equal(p.data.selectedType, 'all');
  assert.equal(p.data.selectedAccount, '全部账户');
  assert.equal(p.data.selectedDateRange, '全部时间');
  assert.equal(p.data.showResetBtn, false, '点击重置后全部恢复默认且重置按钮隐藏');

  // 7. 测试自定义日期区间
  p.setData({ selectedType: 'expense', selectedAccount: '微信支付' });
  p.onCustomStartDateChange({ detail: { value: '2026-11-01' } });
  p.onCustomEndDateChange({ detail: { value: '2026-11-15' } });
  assert.equal(p.data.selectedDateRange, '2026-11-01 至 2026-11-15');
  assert.equal(p.data.showResetBtn, true, '自定义时间与其他两者均切换时重置按钮显示');
});
