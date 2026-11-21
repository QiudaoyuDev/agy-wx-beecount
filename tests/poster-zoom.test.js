const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

for (const [page, min, max] of [['share_card', 1, 5], ['annual_report', 0.5, 3]]) {
  test(`${page} 使用原生双指缩放并限定范围`, () => {
    const base = path.join(__dirname, '../miniprogram/pkg-report/report', page);
    const wxml = fs.readFileSync(`${base}.wxml`, 'utf8');
    const wxss = fs.readFileSync(`${base}.wxss`, 'utf8');
    assert.match(wxml, /<movable-area\b[^>]*class="poster-zoom-area"[^>]*>[\s\S]*?<movable-view\b/);
    assert.match(wxml, new RegExp(`<movable-view\\b[^>]*direction="all"[^>]*scale="\\{\\{true\\}\\}"[^>]*scale-min="${min}"[^>]*scale-max="${max}"`));
    assert.match(wxml, /<image\b[^>]*class="poster-preview-image"[^>]*[\s\S]*?mode="aspectFit"/);
    assert.match(wxss, /\.poster-zoom-area\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
  });
}
