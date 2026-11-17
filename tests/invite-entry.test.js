const test = require('node:test');
const assert = require('node:assert/strict');

let definition;
global.getApp = () => ({ globalData: { safeAreaInsets: {} }, whenLoginReady() {} });
global.Page = (page) => { definition = page; };
global.wx = { getSystemInfoSync: () => ({}), setNavigationBarColor() {}, setBackgroundColor() {} };
require('../miniprogram/pages/share/invite.js');

function load(options) {
  const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad(options);
  page.onUnload();
  return page.data;
}

test('加入入口直接打开加入页，分享邀请码仍自动进入加入页', () => {
  assert.equal(load({ tab: 'join' }).activeTab, 'join');
  const shared = load({ inviteCode: 'abcd-2345' });
  assert.equal(shared.activeTab, 'join');
  assert.equal(shared.inputCode, 'ABCD2345');
  assert.equal(load({}).activeTab, 'invite');
});
