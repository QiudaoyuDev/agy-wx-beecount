const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('组件定义与模板完备性', () => {
  const confirmWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/bee-confirm/index.wxml'), 'utf8');
  const sheetWxml = fs.readFileSync(path.join(__dirname, '../miniprogram/components/bee-action-sheet/index.wxml'), 'utf8');

  assert.match(confirmWxml, /bee-confirm-overlay/);
  assert.match(confirmWxml, /bee-confirm-card/);
  assert.match(confirmWxml, /confirm-badge-icon/);
  assert.match(confirmWxml, /<slot><\/slot>/);

  assert.match(sheetWxml, /bee-sheet-mask/);
  assert.match(sheetWxml, /bee-sheet-panel/);
  assert.match(sheetWxml, /sheet-handle-bar/);
  assert.match(sheetWxml, /sheet-item-active/);
});

test('搜索页使用自定义 bee-confirm 删除确认与 bee-action-sheet 筛选', async () => {
  let definition;
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger-1' } },
    whenLoginReady(fn) { fn({}); },
  });
  global.Page = (val) => { definition = val; };
  require('../miniprogram/pages/record/search.js');

  const p = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  p.setData({
    accountOptions: ['全部账户', '微信支付', '招商银行'],
    rawRecords: [{ id: 'rec-1', amount: 100, categoryName: '餐饮', amountFormatted: '100.00' }],
    records: [{ id: 'rec-1', amount: 100, categoryName: '餐饮', amountFormatted: '100.00' }],
  });

  // 1. 账户底部筛选弹层
  p.openAccountSheet();
  assert.equal(p.data.showAccountSheet, true);
  assert.equal(p.data.accountSheetItems.length, 3);
  p.onAccountSheetSelect({ detail: { id: '微信支付' } });
  assert.equal(p.data.showAccountSheet, false);
  assert.equal(p.data.selectedAccount, '微信支付');

  // 2. 时间范围底部筛选弹层
  p.openDateRangeSheet();
  assert.equal(p.data.showDateRangeSheet, true);
  let fetched = false;
  p.fetchRecords = () => { fetched = true; };
  p.onDateRangeSheetSelect({ detail: { id: '本月' } });
  assert.equal(p.data.showDateRangeSheet, false);
  assert.equal(p.data.selectedDateRange, '本月');
  assert.equal(fetched, true);

  // 3. 删除二次确认
  p.data.activeRecord = { id: 'rec-1', amountFormatted: '100.00' };
  p.deleteActiveRecord();
  assert.equal(p.data.showDeleteConfirm, true);
  assert.equal(p.data.pendingDeleteRecord.id, 'rec-1');

  // 4. 取消删除
  p.cancelDeleteRecord();
  assert.equal(p.data.showDeleteConfirm, false);
  assert.equal(p.data.pendingDeleteRecord, null);
});

test('账本管理操作使用稳定动作 ID 并呼出 bee-action-sheet 与 bee-confirm', () => {
  let definition;
  global.Page = (val) => { definition = val; };
  require('../miniprogram/pages/ledgers/ledgers.js');

  const p = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  p.setData({
    ledgers: [
      { _id: 'l1', name: '主账本', role: 'owner', isActive: true },
      { _id: 'l2', name: '小家账本', role: 'owner', isActive: false },
    ],
  });

  // 打开操作菜单
  p.onLedgerActionMenu({ currentTarget: { dataset: { ledger: p.data.ledgers[0] } } });
  assert.equal(p.data.showActionMenu, true);
  const ids = p.data.actionMenuItems.map((item) => item.id);
  assert.ok(ids.includes('edit'));
  assert.ok(ids.includes('invite'));
  assert.ok(ids.includes('delete'));
  assert.ok(!ids.includes('activate')); // 当前已激活

  // 触发退出/删除确认
  p.confirmLeaveLedger(p.data.ledgers[0]);
  assert.equal(p.data.showConfirmModal, true);
  assert.equal(p.data.confirmModalAction, 'leave');
  assert.equal(p.data.confirmModalTitle, '退出账本确认');

  p.confirmDeleteLedger(p.data.ledgers[1]);
  assert.equal(p.data.showConfirmModal, true);
  assert.equal(p.data.confirmModalAction, 'delete');
  assert.equal(p.data.confirmModalTitle, '删除账本确认');
});

test('账户页面分类改为自定义 Sheet 且删除文案纠偏为隐藏账户', () => {
  let definition;
  global.Page = (val) => { definition = val; };
  require('../miniprogram/pages/account/account.js');

  const p = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };

  // 分类选择
  p.openTypeSheet();
  assert.equal(p.data.showTypeSheet, true);
  assert.ok(p.data.accountTypeSheetItems.length > 0);
  p.onTypeSheetSelect({ detail: { id: 'credit' } });
  assert.equal(p.data.showTypeSheet, false);
  assert.equal(p.data.accountTypeOptions[p.data.selectedTypeIndex].key, 'credit');

  // 删除纠偏为隐藏
  p.data.editingAccount = { id: 'acc-1', name: '微信零钱' };
  p.onDeleteAccount();
  assert.equal(p.data.showHideConfirm, true);
  p.onCancelHideConfirm();
  assert.equal(p.data.showHideConfirm, false);
});

test('预算与分类管理删除均使用统一 bee-confirm', () => {
  let budgetDef, categoryDef;
  global.Page = (val) => {
    if (val.onOpenAddCategoryBudgetModal) budgetDef = val;
    else if (val.onSaveCategory) categoryDef = val;
  };
  require('../miniprogram/pages/budget/budget.js');
  require('../miniprogram/pages/category/category.js');

  // 预算
  const b = { ...budgetDef, data: structuredClone(budgetDef.data), setData(patch) { Object.assign(this.data, patch); } };
  b.data.modalType = 'total';
  b.data.budgetEnabled = true;
  b.onDeleteCurrentBudget();
  assert.equal(b.data.showDeleteConfirm, true);
  assert.match(b.data.deleteConfirmContent, /确定停用并清空月度总预算吗/);
  b.onCancelDeleteBudget();
  assert.equal(b.data.showDeleteConfirm, false);

  // 分类
  const c = { ...categoryDef, data: structuredClone(categoryDef.data), setData(patch) { Object.assign(this.data, patch); } };
  c.data.editingCategory = { _id: 'cat-custom', name: '猫咪开销', isOther: false };
  c.onDeleteCategory();
  assert.equal(c.data.showDeleteConfirm, true);
  c.onCancelDeleteConfirm();
  assert.equal(c.data.showDeleteConfirm, false);
});
