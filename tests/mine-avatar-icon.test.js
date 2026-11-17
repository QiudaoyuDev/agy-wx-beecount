const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('个人中心头像编辑图标不从 WXSS 加载本地图片并保留主题前景色', () => {
  const root = path.join(__dirname, '..', 'miniprogram', 'pages', 'mine');
  const wxss = fs.readFileSync(path.join(root, 'mine.wxss'), 'utf8');
  const wxml = fs.readFileSync(path.join(root, 'mine.wxml'), 'utf8');
  const style = wxss.match(/\.avatar-edit-icon\s*\{([^}]*)\}/);
  assert.ok(style, '头像编辑图标样式存在');
  assert.match(wxml, /class="avatar-edit-icon"/);
  assert.match(style[1], /var\(--bee-on-primary/);
  assert.doesNotMatch(style[1], /url\(\s*['"]?\/?icons\//i);
  const images = [...style[1].matchAll(/url\(\s*['"]?data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/gi)];
  assert.equal(images.length, 2, '标准及 WebKit mask 均内嵌图标');
  const source = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'icons', 'ui', 'Camera.svg'));
  for (const image of images) assert.deepEqual(Buffer.from(image[1], 'base64'), source);
});
