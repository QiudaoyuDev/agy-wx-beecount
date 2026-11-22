const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  BEE_LINE_ICONS,
  CATEGORY_COLOR_FAMILIES,
  CATEGORY_FAMILY_LIST,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  getCategoryMeta,
} = require('../miniprogram/utils/icons');

function assertAsset(icon) {
  const result = getCategoryMeta(icon);
  assert.ok(fs.existsSync(path.join(__dirname, '../miniprogram', result.iconPath)), `${icon}: ${result.iconPath}`);
}

test('saved defaults, legacy emoji and BeeCount icon identifiers resolve to real assets', () => {
  for (const category of [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES]) {
    assertAsset(category.icon);
    assertAsset(category.emoji);
  }
  for (const icon of BEE_LINE_ICONS) assertAsset(icon);
  assert.equal(getCategoryMeta('restaurant').iconPath, '/icons/category/Utensils.svg');
  assert.equal(getCategoryMeta('unknown-icon').iconPath, '/icons/category/Shapes.svg');
});

test('direction C solid pebble category SVGs and 6 semantic color families are valid', () => {
  assert.equal(CATEGORY_FAMILY_LIST.length, 6);
  for (const category of [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES]) {
    assert.ok(CATEGORY_COLOR_FAMILIES[category.family], `${category.name} missing valid family`);
    assert.ok(category.pebbleBg && category.ink === '#FFFFFF' && category.color, `${category.name} missing pebble tokens`);
    const svgPath = path.join(__dirname, '../miniprogram', category.iconPath);
    const svg = fs.readFileSync(svgPath, 'utf8');
    assert.ok(svg.includes('viewBox="0 0 24 24"'), `${category.iconPath} missing viewBox`);
    assert.ok(svg.includes('#FFFFFF'), `${category.iconPath} should use white silhouette`);
    assert.ok(!svg.includes('#262829'), `${category.iconPath} still uses legacy monochrome #262829`);
  }

  const customWithFamily = getCategoryMeta('Coffee', 'coral');
  assert.equal(customWithFamily.family, 'coral');
  assert.equal(customWithFamily.pebbleBg, CATEGORY_COLOR_FAMILIES.coral.pebbleBg);
});

test('bee-category-icon component is registered globally and wired to key screens', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../miniprogram/app.json'), 'utf8'));
  assert.equal(appJson.usingComponents['bee-category-icon'], '/components/bee-category-icon/index');

  const compDir = path.join(__dirname, '../miniprogram/components/bee-category-icon');
  for (const ext of ['js', 'json', 'wxml', 'wxss']) {
    assert.ok(fs.existsSync(path.join(compDir, `index.${ext}`)), `missing component index.${ext}`);
  }

  for (const rel of [
    'pages/index/index.wxml',
    'pages/record/editor.wxml',
    'pages/analytics/analytics.wxml',
    'pkg-record/record/detail.wxml',
    'pkg-settings/category/category.wxml',
  ]) {
    const content = fs.readFileSync(path.join(__dirname, '../miniprogram', rel), 'utf8');
    assert.ok(content.includes('<bee-category-icon'), `${rel} should use <bee-category-icon>`);
  }
});

test('cloud category/save handler validates and persists optional colorFamily', () => {
  const handlerSrc = fs.readFileSync(
    path.join(__dirname, '../cloudfunctions/yueji/handlers/category.handler.js'),
    'utf8'
  );
  assert.ok(handlerSrc.includes('ALLOWED_COLOR_FAMILIES'));
  assert.ok(handlerSrc.includes('colorFamily'));
});
