const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('category icons use image components for packaged SVG assets', () => {
  for (const name of ['category/category', 'record/editor', 'record/detail', 'record/search', 'index/index']) {
    const source = fs.readFileSync(path.join(__dirname, '../miniprogram/pages', `${name}.wxml`), 'utf8');
    assert.doesNotMatch(source, /class="[^"]*(?:category-line-icon|category-line-mask)[^"]*"/, name);
    assert.match(source, /<image[^>]+(?:iconPath|categoryIconPath|selectedIconPath|item\.path)/, name);
  }
});
