const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('账单详情编辑图标使用内嵌资源并保留主题前景色', () => {
  const root = path.join(__dirname, '..', 'miniprogram');
  const wxss = fs.readFileSync(path.join(root, 'pkg-record', 'record', 'detail.wxss'), 'utf8');
  const wxml = fs.readFileSync(path.join(root, 'pkg-record', 'record', 'detail.wxml'), 'utf8');
  const style = wxss.match(/\.primary-action-icon\s*\{([^}]*)\}/);
  assert.ok(style, '编辑操作图标样式存在');
  assert.match(wxml, /class="[^"]*primary-action-icon/);
  assert.match(style[1], /var\(--bee-on-primary/);
  assert.doesNotMatch(style[1], /url\(\s*['"]?\/?icons\//i);
  const images = [...style[1].matchAll(/url\(\s*['"]?data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)/gi)];
  assert.equal(images.length, 2, '标准及 WebKit mask 均内嵌图标');
  const source = fs.readFileSync(path.join(root, 'icons', 'ui', 'PencilLine.svg'));
  for (const image of images) assert.deepEqual(Buffer.from(image[1], 'base64'), source);
});
