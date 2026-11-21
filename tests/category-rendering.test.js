const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('category icons use image components for packaged SVG assets', () => {
  for (const name of [
    'pkg-settings/category/category',
    'pages/record/editor',
    'pkg-record/record/detail',
    'pkg-record/record/search',
    'pages/index/index',
  ]) {
    const source = fs.readFileSync(path.join(__dirname, '../miniprogram', `${name}.wxml`), 'utf8');
    assert.doesNotMatch(source, /class="[^"]*(?:category-line-icon|category-line-mask)[^"]*"/, name);
    assert.match(source, /<image[^>]+(?:iconPath|categoryIconPath|selectedIconPath|item\.path)/, name);
  }
});
