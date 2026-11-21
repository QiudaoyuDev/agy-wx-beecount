// Run with: node --test tests/theme-coverage.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = relative => fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');

test('calendar today marker follows the dynamic theme primary color', () => {
  const css = read('miniprogram/pkg-record/calendar/calendar.wxss');
  const markup = read('miniprogram/pkg-record/calendar/calendar.wxml');
  const todayDot = css.match(/\.today-dot\s*\{([^}]*)\}/)?.[1];
  const todayNumber = css.match(/\.day-today \.day-number\s*\{([^}]*)\}/)?.[1];

  assert.ok(todayDot, 'today marker dot rule exists');
  assert.ok(todayNumber, 'today number rule exists');
  assert.match(todayDot, /background-color:\s*var\(--bee-primary\)/);
  assert.match(todayNumber, /color:\s*var\(--bee-primary\)/);
  assert.doesNotMatch(`${todayDot}\n${todayNumber}`, /#EF6C00/i);
  assert.match(markup, /item\.isToday \? 'day-today' : ''/);
  assert.match(markup, /class="today-dot"\s+wx:if="\{\{item\.isToday\}\}"/);
});

test('calendar income and expense colors remain semantic and distinct', () => {
  const css = read('miniprogram/pkg-record/calendar/calendar.wxss');
  const appCss = read('miniprogram/app.wxss');

  assert.match(css, /\.expense-color\s*\{\s*color:\s*var\(--bee-expense\);\s*\}/);
  assert.match(css, /\.income-color\s*\{\s*color:\s*var\(--bee-income\);\s*\}/);
  assert.match(css, /\.expense-micro\s*\{\s*color:\s*var\(--bee-expense\);\s*\}/);
  assert.match(css, /\.income-micro\s*\{\s*color:\s*var\(--bee-income\);\s*\}/);
  assert.match(appCss, /--bee-expense:\s*#[\da-f]{6};/i);
  assert.match(appCss, /--bee-income:\s*#[\da-f]{6};/i);
});
