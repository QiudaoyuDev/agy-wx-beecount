const test = require('node:test');
const assert = require('node:assert/strict');

global.getApp = () => ({ globalData: {} });
let page;
global.Page = (definition) => { page = definition; };
require('../miniprogram/pages/mine/mine.js');

test('个人中心菜单使用页面导航，空地址不跳转', () => {
  const calls = [];
  global.wx = {
    navigateTo: ({ url }) => calls.push(['navigateTo', url]),
  };
  const tap = (url) => page.navigateTo({ currentTarget: { dataset: { url } } });
  tap('/pages/ledgers/ledgers');
  tap('/pages/members/members');
  tap('');
  assert.deepEqual(calls, [
    ['navigateTo', '/pages/ledgers/ledgers'],
    ['navigateTo', '/pages/members/members'],
  ]);
});
