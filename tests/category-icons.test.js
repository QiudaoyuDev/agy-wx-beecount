const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BEE_LINE_ICONS, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES, getCategoryMeta } = require('../miniprogram/utils/icons');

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
