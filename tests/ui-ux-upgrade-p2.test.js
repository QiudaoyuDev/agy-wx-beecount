const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('P2-1: 三套 Canvas 海报徽章对齐、年报峰值月对比度与无瞬间跳过标题', () => {
  const recPoster = read('miniprogram/pkg-record/utils/record-poster.js');
  assert.match(recPoster, /roundRect\(ctx,\s*618,/);
  assert.doesNotMatch(recPoster, /roundRect\(ctx,\s*646,/);
  assert.match(recPoster, /replace\(\/\\r\?\\n\+\/g/);

  const shareCardJs = read('miniprogram/pkg-report/report/share_card.js');
  assert.match(shareCardJs, /drawRoundRect\(ctx,\s*618,\s*1205,\s*56,\s*56/);
  assert.doesNotMatch(shareCardJs, /drawRoundRect\(ctx,\s*646,\s*1205/);

  const annualJs = read('miniprogram/pkg-report/report/annual_report.js');
  assert.match(annualJs, /drawRoundRect\(ctx,\s*618,\s*1670/);
  assert.doesNotMatch(annualJs, /drawRoundRect\(ctx,\s*646,\s*1670/);
  assert.match(annualJs, /palette\.opInk \|\| '#854D0E'/);
  assert.match(annualJs, /if \(momentsList\.length > 0\)/);

  assert.match(read('miniprogram/pkg-report/report/share_card.wxml'), /class="poster-retry-btn"/);
  assert.match(read('miniprogram/pkg-report/report/annual_report.wxml'), /class="poster-retry-btn"/);
});

test('P2-2 & P2-3: 主题预览、历史旧别名清理与 bee-category-icon 订阅节流', () => {
  const themeJson = JSON.parse(read('miniprogram/theme.json'));
  assert.equal(themeJson.light.tabSelectedColor, '#F8C91C');

  const personalizeWxml = read('miniprogram/pkg-settings/settings/personalize.wxml');
  assert.match(personalizeWxml, /item\.id === 'none' \? \(dark \? '#0E1116' : '#F5F6F7'\)/);

  const catIconJs = read('miniprogram/components/bee-category-icon/index.js');
  assert.match(catIconJs, /_lastObservedDark/);
  assert.match(catIconJs, /if \(nextDark === this\._lastObservedDark\) return;/);

  for (const rel of [
    'miniprogram/pkg-record/account/detail.wxss',
    'miniprogram/pkg-settings/settings/help_center.wxss',
    'miniprogram/pkg-ledger/ledgers/ledgers.wxss',
  ]) {
    const css = read(rel);
    assert.doesNotMatch(css, /var\(--(?:surface|honey-gold|text-primary|text-secondary|text-muted|shadow-sm|radius-sm|radius-md)\)/, `${rel} 仍残留旧别名`);
  }

  const catWxss = read('miniprogram/pkg-settings/category/category.wxss');
  assert.doesNotMatch(catWxss, /--bee-radius-pill/);
});
