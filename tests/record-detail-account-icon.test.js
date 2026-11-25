const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { ACCOUNT_TYPES } = require('../miniprogram/utils/account-types');

test('详情页按账户元数据使用资产页相同的图标并兼容旧记录', async () => {
  const file = require.resolve('../miniprogram/pkg-record/record/detail.js');
  const originalLoad = Module._load;
  const oldPage = global.Page, oldGetApp = global.getApp, oldWx = global.wx;
  let page, record;
  try {
    global.Page = definition => { page = definition; };
    global.getApp = () => ({ globalData: {} });
    global.wx = { setNavigationBarTitle() {} };
    Module._load = function(request, parent) {
      if (parent && parent.filename === file && request === '../../utils/cloud') {
        return { callCloud: async () => ({ record }) };
      }
      return originalLoad.apply(this, arguments);
    };
    delete require.cache[file];
    require(file);
    Module._load = originalLoad;
    page.setData = values => Object.assign(page.data, values);
    const cases = [
      [{ account: '工资卡', accountId: 'a', accountMeta: { type: 'bank_card' } }, ACCOUNT_TYPES.find(t => t.key === 'debit').icon],
      [{ account: '常用账户', accountId: 'a', accountMeta: { typeKey: 'wechat', icon: '/custom.svg' } }, '/custom.svg'],
      [{ account: '信用卡', accountId: 'a', accountMeta: { type: 'other' } }, ACCOUNT_TYPES.find(t => t.key === 'other').icon],
      [{ account: '支付宝' }, '/icons/account/alipay.svg'],
      [{ account: '未知账户' }, '/icons/account/other_account.svg'],
    ];
    for (const [input, expected] of cases) {
      record = { ...input, date: '2026-01-01', amount: 1 };
      await page.fetchRecordDetail('record');
      assert.equal(page.data.record.accountIcon, expected);
    }
  } finally {
    Module._load = originalLoad;
    global.Page = oldPage; global.getApp = oldGetApp; global.wx = oldWx;
    delete require.cache[file];
  }
});

test('账户元数据从账本所有者的历史账户读取，列表响应保持原有结构', async () => {
  const file = require.resolve('../cloudfunctions/yueji/handlers/record.handler.js');
  const originalLoad = Module._load;
  let query;
  const helpers = {
    _: { in: ids => ids },
    db: { collection: () => ({ where: value => {
      query = value;
      return { limit: () => ({ get: async () => ({ data: [
        { id: 'a', name: '工资卡', type: 'bank_card', typeKey: 'debit', icon: '/card.svg', deleted: true },
      ] }) }) };
    } }) },
  };
  try {
    Module._load = function(request, parent) {
      if (parent && parent.filename === file && request === '../shared/helpers') return helpers;
      if (parent && parent.filename === file && request === 'wx-server-sdk') return {};
      return originalLoad.apply(this, arguments);
    };
    delete require.cache[file];
    const { attachRecordAccounts } = require(file);
    Module._load = originalLoad;
    const records = [{ accountId: 'a', account: '旧名称' }];
    const [detail] = await attachRecordAccounts(records, { ownerOpenid: 'owner', type: 'shared' }, true);
    assert.deepEqual(query, { ownerOpenid: 'owner', id: ['a'] });
    assert.equal(detail.account, '工资卡');
    assert.deepEqual(detail.accountMeta, { icon: '/card.svg', type: 'bank_card', typeKey: 'debit' });
    const [list] = await attachRecordAccounts(records, { ownerOpenid: 'owner' });
    assert.equal(Object.hasOwn(list, 'accountMeta'), false);
    const [missing] = await attachRecordAccounts([{ account: '旧账户' }], { ownerOpenid: 'owner' }, true);
    assert.equal(missing.account, '旧账户');
  } finally {
    Module._load = originalLoad;
    delete require.cache[file];
  }
});
