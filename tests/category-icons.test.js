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
const {
  DUOTONE_GLYPHS,
  hasDuotoneGlyph,
  buildDuotoneSvg,
  getDuotoneDataUri,
} = require('../miniprogram/utils/category-svg');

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

test('direction A warm duotone 8 semantic color families and fallback SVGs are valid', () => {
  assert.equal(CATEGORY_FAMILY_LIST.length, 8);
  for (const category of [...DEFAULT_EXPENSE_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES]) {
    assert.ok(CATEGORY_COLOR_FAMILIES[category.family], `${category.name} missing valid family`);
    assert.ok(category.ink && category.color && category.softBg && category.softBorder, `${category.name} missing duotone tokens`);
    assert.ok(hasDuotoneGlyph(category.icon), `${category.icon} missing in DUOTONE_GLYPHS`);

    const svgPath = path.join(__dirname, '../miniprogram', category.iconPath);
    const svg = fs.readFileSync(svgPath, 'utf8');
    assert.ok(svg.includes('viewBox="0 0 24 24"'), `${category.iconPath} missing viewBox`);
    assert.ok(svg.includes(category.ink), `${category.iconPath} should use family ink ${category.ink}`);
    assert.ok(!/#FFFFFF/i.test(svg), `${category.iconPath} should not use white silhouette`);
    assert.ok(!/#262829/i.test(svg), `${category.iconPath} should not use legacy black line`);
  }

  const customWithFamily = getCategoryMeta('Coffee', 'rose');
  assert.equal(customWithFamily.family, 'rose');
  assert.equal(customWithFamily.softBg, CATEGORY_COLOR_FAMILIES.rose.softBg);
  assert.equal(customWithFamily.ink, CATEGORY_COLOR_FAMILIES.rose.ink);
});

test('every orchard family keeps normal, active, and dark mode glyphs legible', () => {
  const luminance = (hex) => {
    const [r, g, b] = hex.replace('#', '').match(/../g).map((part) => {
      const value = parseInt(part, 16) / 255;
      return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const family of CATEGORY_FAMILY_LIST) {
    assert.match(family.ink, /^#[0-9A-F]{6}$/i, `${family.id} ink`);
    assert.match(family.color, /^#[0-9A-F]{6}$/i, `${family.id} color`);
    assert.match(family.softBg, /^#[0-9A-F]{6}$/i, `${family.id} softBg`);
    assert.match(family.darkBg, /^#[0-9A-F]{6}$/i, `${family.id} darkBg`);
    assert.match(family.darkInk, /^#[0-9A-F]{6}$/i, `${family.id} darkInk`);
    assert.ok(contrast(family.ink, family.softBg) >= 4.5, `${family.id}: ink on softBg needs >=4.5:1`);
    assert.ok(contrast('#FFFFFF', family.color) >= 2.9, `${family.id}: white glyph on solid active needs >=2.9:1`);
    assert.ok(contrast(family.darkInk, family.darkBg) >= 4.5, `${family.id}: darkInk on darkBg needs >=4.5:1`);
  }
});

test('category-svg Base64 Data URI engine encodes duotone glyphs cleanly', () => {
  assert.ok(Object.keys(DUOTONE_GLYPHS).length >= 40);
  const uri = getDuotoneDataUri('category-food', '#C85D0A');
  assert.ok(uri.startsWith('data:image/svg+xml;base64,'));
  const decoded = Buffer.from(uri.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8');
  assert.equal(decoded, buildDuotoneSvg('category-food', '#C85D0A'));
  assert.ok(decoded.includes('#C85D0A'));
  assert.ok(!decoded.includes('__C__'));
  assert.equal(getDuotoneDataUri('non-existent', '#000000'), '');
});

test('bee-category-icon component renders preset duotone URIs and custom line icons cleanly', () => {
  let capturedInstance = null;
  global.Component = (def) => {
    capturedInstance = {
      data: {
        icon: '',
        src: '',
        family: '',
        size: 'md',
        active: false,
      },
      setData(patch) {
        Object.assign(this.data, patch);
      },
      ...def.methods,
    };
  };

  const compPath = require.resolve('../miniprogram/components/bee-category-icon/index.js');
  delete require.cache[compPath];
  require(compPath);
  delete global.Component;

  // 1. 预设分类：常态使用 ink Data URI，不反转
  capturedInstance.data.icon = 'category-food';
  capturedInstance.data.active = false;
  capturedInstance.syncMeta();
  assert.ok(capturedInstance.data.resolvedPath.startsWith('data:image/svg+xml;base64,'));
  assert.equal(capturedInstance.data.tileBg, CATEGORY_COLOR_FAMILIES.amber.softBg);
  assert.equal(capturedInstance.data.isInverted, false);

  // 2. 预设分类：选中态使用 #FFFFFF Data URI + 主色底，不依赖 CSS invert
  capturedInstance.data.active = true;
  capturedInstance.syncMeta();
  const activeDecoded = Buffer.from(
    capturedInstance.data.resolvedPath.slice('data:image/svg+xml;base64,'.length),
    'base64'
  ).toString('utf8');
  assert.ok(activeDecoded.includes('#FFFFFF'));
  assert.equal(capturedInstance.data.tileBg, CATEGORY_COLOR_FAMILIES.amber.color);
  assert.equal(capturedInstance.data.isInverted, false);

  // 3. 自定义线稿图标：常态不反转，选中态反白
  capturedInstance.data.icon = 'Coffee';
  capturedInstance.data.family = 'rose';
  capturedInstance.data.active = false;
  capturedInstance.syncMeta();
  assert.equal(capturedInstance.data.resolvedPath, '/icons/category/Coffee.svg');
  assert.equal(capturedInstance.data.tileBg, CATEGORY_COLOR_FAMILIES.rose.softBg);
  assert.equal(capturedInstance.data.isInverted, false);

  capturedInstance.data.active = true;
  capturedInstance.syncMeta();
  assert.equal(capturedInstance.data.tileBg, CATEGORY_COLOR_FAMILIES.rose.color);
  assert.equal(capturedInstance.data.isInverted, true);
});

test('bee-category-icon component is registered globally and wired to all key screens and modals', () => {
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
    'pkg-ledger/budget/budget.wxml',
  ]) {
    const content = fs.readFileSync(path.join(__dirname, '../miniprogram', rel), 'utf8');
    assert.ok(content.includes('<bee-category-icon'), `${rel} should use <bee-category-icon>`);
    assert.ok(!content.includes('class="modal-cat-svg"'), `${rel} should not render raw modal-cat-svg`);
    assert.ok(!content.includes('class="cat-pick-svg" src='), `${rel} should not render raw cat-pick-svg image`);
  }
});

test('cloud category/save handler validates all 8 orchard color families', () => {
  const handlerSrc = fs.readFileSync(
    path.join(__dirname, '../cloudfunctions/yueji/handlers/category.handler.js'),
    'utf8'
  );
  assert.ok(handlerSrc.includes('ALLOWED_COLOR_FAMILIES'));
  for (const id of ['amber', 'coral', 'azure', 'emerald', 'indigo', 'gold', 'rose', 'stone']) {
    assert.ok(handlerSrc.includes(`"${id}"`), `missing ${id} in ALLOWED_COLOR_FAMILIES`);
  }
});
