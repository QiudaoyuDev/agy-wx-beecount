const test = require('node:test');
const assert = require('node:assert/strict');

global.getApp = () => ({ globalData: {} });
let page;
global.Page = (definition) => { page = definition; };
require('../miniprogram/pages/mine/mine.js');

test('资产账户入口切换到资产标签页，普通菜单仍使用页面导航', () => {
  const calls = [];
  global.wx = {
    switchTab: ({ url }) => calls.push(['switchTab', url]),
    navigateTo: ({ url }) => calls.push(['navigateTo', url]),
  };
  const tap = (url) => page.navigateTo({ currentTarget: { dataset: { url } } });
  tap('/pages/account/account');
  tap('/pages/ledgers/ledgers');
  tap('');
  assert.deepEqual(calls, [
    ['switchTab', '/pages/account/account'],
    ['navigateTo', '/pages/ledgers/ledgers'],
  ]);
});
