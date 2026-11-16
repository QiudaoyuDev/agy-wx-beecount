// Run with: node --test tests/tab-bar-icons.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let component;
global.Component = definition => { component = definition; };
require('../miniprogram/custom-tab-bar/index');
delete global.Component;

test('all tab states use packaged PNG images without CSS masks', () => {
  const markup = fs.readFileSync(path.join(__dirname, '../miniprogram/custom-tab-bar/index.wxml'), 'utf8');
  assert.doesNotMatch(markup, /mask-image/);
  assert.match(markup, /src="{{selected === index \? item\.selectedIconPath : item\.iconPath}}"/);
  assert.match(markup, /index === 4 && avatarUrl/);
  assert.equal(component.data.list.length, 5);
  for (const item of component.data.list) {
    for (const key of ['iconPath', 'selectedIconPath']) {
      assert.match(item[key], /^\/images\/tabbar\/.*\.png$/);
      const buffer = fs.readFileSync(path.join(__dirname, '../miniprogram', item[key]));
      assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    }
  }
});
