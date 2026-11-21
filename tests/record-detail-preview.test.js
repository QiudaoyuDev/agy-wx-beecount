const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('账单详情分别预览真实成员头像和凭证，缺少图片时不调用预览', () => {
  let page;
  const calls = [];
  const oldPage = global.Page;
  const oldGetApp = global.getApp;
  const oldWx = global.wx;
  try {
    global.Page = definition => { page = definition; };
    global.getApp = () => ({ globalData: {} });
    global.wx = { previewImage: options => calls.push(options) };
    const file = require.resolve('../miniprogram/pkg-record/record/detail.js');
    delete require.cache[file];
    require(file);
    page.data.record = { memberAvatar: 'https://example.com/avatar.jpg', attachmentUrl: 'cloud://receipt' };
    page.previewMemberAvatar();
    page.previewReceipt();
    assert.deepEqual(calls, [
      { current: 'https://example.com/avatar.jpg', urls: ['https://example.com/avatar.jpg'] },
      { current: 'cloud://receipt', urls: ['cloud://receipt'] },
    ]);
    page.data.record = {};
    page.previewMemberAvatar();
    page.previewReceipt();
    assert.equal(calls.length, 2);
    delete require.cache[file];
  } finally {
    global.Page = oldPage;
    global.getApp = oldGetApp;
    global.wx = oldWx;
  }
});

test('凭证提示图标尺寸受控且提示不覆盖图片', () => {
  const base = path.join(__dirname, '../miniprogram/pkg-record/record');
  const wxml = fs.readFileSync(path.join(base, 'detail.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(base, 'detail.wxss'), 'utf8');
  assert.match(wxml, /class="member-avatar"[^>]*bindtap="previewMemberAvatar"/);
  assert.match(wxml, /class="zoom-svg-icon"/);
  assert.match(wxss, /\.zoom-svg-icon\s*\{[^}]*width:\s*24rpx;[^}]*height:\s*24rpx;/);
  assert.doesNotMatch(wxss.match(/\.receipt-zoom-hint\s*\{[^}]*\}/)[0], /position:\s*absolute/);
});
