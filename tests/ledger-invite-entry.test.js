const test = require('node:test');
const assert = require('node:assert/strict');
const app = { globalData: { currentLedger: { _id: 'ledger 1', name: '家庭' } } };
let page;
global.getApp = () => app;
global.Page = (definition) => { page = definition; };
require('../miniprogram/pages/ledgers/ledgers.js');

test('账本协作入口直达加入页，邀请仅针对当前所有者账本', () => {
  const calls = [];
  global.wx = { navigateTo: ({ url }) => calls.push(url), showToast: ({ title }) => calls.push(title) };
  const instance = { ...page, data: { ledgers: [{ _id: 'ledger 1', role: 'owner' }] } };
  instance.onJoinLedger();
  instance.onInviteMembers();
  assert.deepEqual(calls, ['/pages/share/invite?tab=join', '/pages/share/invite?ledgerId=ledger%201&ledgerName=%E5%AE%B6%E5%BA%AD']);
  instance.data.ledgers[0].role = 'member';
  instance.onInviteMembers();
  assert.equal(calls[2], '仅账本所有者可发起邀请');
  instance.data.ledgers = [];
  instance.onInviteMembers();
  assert.equal(calls[3], '账本信息未就绪，请稍后重试');
});
