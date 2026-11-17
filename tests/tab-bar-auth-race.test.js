const test = require('node:test');
const assert = require('node:assert/strict');

let definition;
global.Component = value => { definition = value; };
require('../miniprogram/custom-tab-bar/index');
delete global.Component;

test('导航栏在异步恢复登录完成后更新，即使登录完成时无法取得当前组件', () => {
  const callbacks = [];
  global.getApp = () => ({ globalData: state, whenLoginReady: cb => { callbacks.push(cb); return () => { const i = callbacks.indexOf(cb); if (i !== -1) callbacks.splice(i, 1); }; } });
  global.wx = { getStorageSync: () => undefined };
  const state = { isLoggedIn: false };
  const bar = { data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); }, ...definition.methods };
  definition.lifetimes.attached.call(bar);
  assert.equal(bar.data.isLoggedIn, false);
  state.isLoggedIn = true;
  callbacks.forEach(cb => cb());
  assert.equal(bar.data.isLoggedIn, true);
  definition.lifetimes.detached.call(bar);
  delete global.getApp;
  delete global.wx;
});
