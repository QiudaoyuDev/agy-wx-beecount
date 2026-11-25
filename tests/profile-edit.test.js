const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = { globalData: { user: { _id: 'u1', nickName: '旧昵称', avatarUrl: 'cloud://old' } } };
global.getApp = () => app;
let definition;
global.Page = page => { definition = page; };
require('../miniprogram/pkg-settings/profile-edit/profile-edit.js');
function setup() {
  app.globalData.user = { _id: 'u1', nickName: '旧昵称', avatarUrl: 'cloud://old' };
  const calls = { requests: [], uploads: [], toasts: [], cache: [], back: 0 };
  global.wx = {
    cloud: {
      uploadFile: async args => { calls.uploads.push(args); return { fileID: 'cloud://new' }; },
      callFunction: args => { calls.requests.push(args); args.success({ result: { success: true, data: { user: { nickName: args.data.payload.nickName, avatarUrl: args.data.payload.avatarUrl } } } }); },
    },
    showToast: args => calls.toasts.push(args),
    setStorageSync: (...args) => calls.cache.push(args),
    navigateBack: () => calls.back++,
  };
  const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad();
  return { page, calls };
}

test('页面注册且头像、昵称均进入编辑页', () => {
  const root = path.join(__dirname, '..', 'miniprogram');
  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json')));
  const pkgSettings = (appJson.subpackages || []).find((p) => p.root === 'pkg-settings');
  assert.ok(pkgSettings && pkgSettings.pages.includes('profile-edit/profile-edit'));
  const mine = fs.readFileSync(path.join(root, 'pages/mine/mine.wxml'), 'utf8');
  assert.equal((mine.match(/bindtap="openProfileEdit"/g) || []).length, 3);
  assert.match(mine, /class="profile-setting" bindtap="openProfileEdit"/);
  assert.match(mine, /src="\/icons\/ui\/ProfileSettings\.svg"/);
  assert.doesNotMatch(mine, /class="edit-badge"|PencilLine/);
  assert.match(mine, /<view class="profile-setting"/);
  const wxml = fs.readFileSync(path.join(root, 'pkg-settings/profile-edit/profile-edit.wxml'), 'utf8');
  assert.match(wxml, /disabled="{{saving}}"/);
  assert.match(wxml, /class="save-button" bindtap="saveProfile" loading="{{saving}}" disabled="{{saving}}"/);
  const wxss = fs.readFileSync(path.join(root, 'pkg-settings/profile-edit/profile-edit.wxss'), 'utf8');
  const saveStyle = wxss.match(/\.save-button\s*\{([^}]*)\}/)[1];
  assert.match(saveStyle, /height:\s*92rpx/);
  assert.match(saveStyle, /display:\s*flex/);
  assert.match(saveStyle, /align-items:\s*center/);
  assert.match(saveStyle, /justify-content:\s*center/);
  assert.match(saveStyle, /line-height:\s*1/);
});

test('头像与昵称统一上传保存并更新全局与缓存', async () => {
  const { page, calls } = setup();
  page.onChooseAvatar({ detail: { avatarUrl: 'wxfile://temp.jpg' } });
  page.onNickNameInput({ detail: { value: ' 新昵称 ' } });
  await page.saveProfile();
  assert.equal(calls.uploads.length, 1);
  assert.deepEqual(calls.requests[0].data.payload, { nickName: '新昵称', avatarUrl: 'cloud://new' });
  assert.equal(calls.requests[0].data.route, 'auth/profile/update');
  assert.equal(app.globalData.user.avatarUrl, 'cloud://new');
  assert.deepEqual(calls.cache, [['user_avatar', 'cloud://new']]);
  assert.equal(calls.back, 1);
});

test('空昵称、上传失败及接口失败不误报成功或更改全局', async () => {
  let { page, calls } = setup();
  page.data.nickName = '  ';
  await page.saveProfile();
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.back, 0);
  ({ page, calls } = setup());
  page.data.avatarUrl = 'wxfile://temp';
  wx.cloud.uploadFile = async () => { throw new Error('上传失败'); };
  await page.saveProfile();
  assert.equal(calls.requests.length, 0);
  assert.equal(calls.back, 0);
  assert.equal(app.globalData.user.nickName, '旧昵称');
  ({ page, calls } = setup());
  wx.cloud.callFunction = args => args.success({ result: { success: false, message: '保存失败' } });
  await page.saveProfile();
  assert.equal(calls.back, 0);
  assert.equal(calls.toasts.at(-1).icon, 'none');
  assert.equal(page.data.saving, false);
});

test('保存中拒绝重复提交，缓存异常不误报云端保存失败', async () => {
  const { page, calls } = setup();
  let finish;
  wx.cloud.callFunction = args => { calls.requests.push(args); finish = () => args.success({ result: { success: true, data: { user: { nickName: '新昵称', avatarUrl: 'cloud://old' } } } }); };
  wx.setStorageSync = () => { throw new Error('缓存不可用'); };
  page.data.nickName = '新昵称';
  const pending = page.saveProfile();
  await Promise.resolve();
  await page.saveProfile();
  assert.equal(calls.requests.length, 1);
  assert.equal(page.data.saving, true);
  finish();
  await pending;
  assert.equal(calls.back, 1);
  assert.equal(calls.toasts.at(-1).icon, 'success');
});
