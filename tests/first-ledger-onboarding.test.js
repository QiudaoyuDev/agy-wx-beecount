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

test('first-ledger 新建与引导重构契约：透明小蜜蜂、实时名片预览、8/80 码点计数、智能粘贴与语义错误色', t => {
  const fs = require('node:fs');
  const nodePath = require('node:path');
  const wxml = fs.readFileSync(nodePath.join(__dirname, '../miniprogram/components/first-ledger/index.wxml'), 'utf8');
  const wxss = fs.readFileSync(nodePath.join(__dirname, '../miniprogram/components/first-ledger/index.wxss'), 'utf8');

  // 1. choose 首屏使用透明背景 logo_216.png + 开启第一本蜜账 + 品牌 Slogan
  assert.match(wxml, /class="hero-bee-logo"\s+src="\/images\/logo_216\.png"/);
  assert.match(wxml, /开启第一本蜜账/);
  assert.match(wxml, /点滴采蜜，见账心悦/);
  assert.doesNotMatch(wxss, /\.hero-bee-logo\s*\{[^}]*background:\s*#/);

  // 2. create 步骤融入实时账本名片预览卡、统一「个人账本 / 共享账本」与 8/80 计数
  assert.match(wxml, /class="live-ledger-preview/);
  assert.match(wxml, /个人账本/);
  assert.match(wxml, /共享账本/);
  assert.match(wxml, /\{\{nameLength\}\}\/8/);
  assert.match(wxml, /\{\{remarkLength\}\}\/80/);
  assert.match(wxml, /maxlength="160"/);

  // 3. 错误色使用 var(--bee-danger, #EF4444)，移除旧版 #b83931
  assert.match(wxss, /var\(--bee-danger,\s*#EF4444\)/);
  assert.doesNotMatch(wxss, /#b83931/i);

  // 4. 行为验证：8/80 码点计数（含 emoji）与智能邀请码提取及 0/1/I/O 提示
  const { instance: page } = setup(t, async () => ({}));
  page.inputName({ detail: { value: '😀'.repeat(9) } });
  assert.equal(page.data.nameLength, 8);
  assert.equal(Array.from(page.data.name).length, 8);
  assert.match(page.data.nameError, /自动截断/);

  page.inputRemark({ detail: { value: '蜜'.repeat(85) } });
  assert.equal(page.data.remarkLength, 80);
  assert.equal(Array.from(page.data.remark).length, 80);
  assert.match(page.data.remarkError, /自动截断/);

  page.clearName();
  assert.equal(page.data.name, '');
  assert.equal(page.data.nameLength, 0);

  page.inputCode({ detail: { value: '好友邀请码：BEE8-K2M9 请查收' } });
  assert.equal(page.data.code, 'BEE8K2M9');
  assert.equal(page.data.formattedCode, 'BEE8 K2M9');

  page.inputCode({ detail: { value: 'BEE01IO9' } });
  assert.match(page.data.filterWarn, /0、1/);
});
