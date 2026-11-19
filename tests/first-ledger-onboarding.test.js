const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require.resolve('../miniprogram/components/first-ledger/index');

function setup(t, cloud) {
  const previous = { Component: global.Component, getApp: global.getApp, wx: global.wx };
  let definition;
  const app = { globalData: { isLoggedIn: false, pendingInviteCode: '' }, async login() { this.globalData.isLoggedIn = true; return { success: true }; } };
  global.Component = value => { definition = value; };
  global.getApp = () => app;
  global.wx = {};
  const original = Module._load;
  Module._load = function(request, parent) {
    if (parent && parent.filename === path && request === '../../utils/cloud') return { callCloud: cloud };
    return original.apply(this, arguments);
  };
  delete require.cache[path];
  try { require(path); } finally { Module._load = original; }
  const instance = { data: { ...definition.data }, setData(value) { Object.assign(this.data, value); }, triggerEvent(name) { this.event = name; }, ...definition.methods };
  t.after(() => { delete require.cache[path]; for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete global[key]; else global[key] = value; } });
  return { instance, app };
}

test('创建账本校验名称，重复点击只提交一次并等待账本就绪', async t => {
  const calls = []; let resolve;
  const pending = new Promise(done => { resolve = done; });
  const { instance: page, app } = setup(t, (route, payload) => { calls.push([route, payload]); return pending; });
  await page.create({ currentTarget: { dataset: {} } });
  assert.match(page.data.error, /名称/);
  page.setData({ name: '家庭账本', type: 'shared' });
  const first = page.create({ currentTarget: { dataset: {} } });
  await page.create({ currentTarget: { dataset: {} } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'ledger/first/create');
  assert.equal(calls[0][1].type, 'shared');
  assert.equal(app.globalData.isLoggedIn, false);
  resolve({ ledger: { _id: 'ledger' } });
  await first;
  assert.equal(page.event, 'ready');
  assert.equal(page.data.busy, false);
});

test('邀请码先预览权限，确认后加入并设置当前账本', async t => {
  const calls = [];
  const { instance: page } = setup(t, async (route, payload) => {
    calls.push([route, payload]);
    if (route === 'invite/preview') return { ledgerName: '家庭', mode: 'visitor' };
    if (route === 'invite/join-token') return { ledgerId: 'ledger' };
    return {};
  });
  page.inputCode({ detail: { value: 'abcd-2345' } });
  await page.previewInvite();
  assert.equal(page.data.stage, 'preview');
  assert.equal(page.data.preview.mode, 'visitor');
  assert.deepEqual(calls.map(row => row[0]), ['invite/preview']);
  await page.join();
  assert.deepEqual(calls.map(row => row[0]), ['invite/preview', 'invite/join-token', 'ledger/current/set']);
  assert.equal(page.event, 'ready');
});
