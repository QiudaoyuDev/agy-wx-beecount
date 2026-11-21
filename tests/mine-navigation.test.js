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
  tap('/pkg-ledger/ledgers/ledgers');
  tap('/pkg-ledger/members/members');
  tap('/pkg-settings/settings/about');
  tap('');
  assert.deepEqual(calls, [
    ['navigateTo', '/pkg-ledger/ledgers/ledgers'],
    ['navigateTo', '/pkg-ledger/members/members'],
    ['navigateTo', '/pkg-settings/settings/about'],
  ]);
});

test('个人中心页面 WXML 包含帮助中心与关于蜜记两个独立入口', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const wxml = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'pages', 'mine', 'mine.wxml'), 'utf8');
  assert.match(wxml, /data-url="\/pkg-settings\/settings\/help_center"/, '包含帮助中心跳转路径');
  assert.match(wxml, /data-url="\/pkg-settings\/settings\/about"/, '包含关于蜜记页面跳转路径');
  assert.match(wxml, /帮助中心/, '包含帮助中心文案');
  assert.match(wxml, /关于蜜记/, '包含关于蜜记文案');
  // 菜单精简后版本号不再放副标题，由关于页自身承载（见 about-page.test.js）
  assert.doesNotMatch(wxml, /menu-subtitle/, '菜单项不再展示说明文字');
});
