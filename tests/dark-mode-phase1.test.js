const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function withWxTheme(theme, fn) {
  const target = path.resolve(root, 'miniprogram/utils/appearance.js');
  const cloudTarget = path.resolve(root, 'miniprogram/utils/cloud.js');
  delete require.cache[target];
  delete require.cache[cloudTarget];
  const prevWx = global.wx;
  global.wx = {
    getStorageSync: () => null,
    setStorageSync: () => {},
    getAppBaseInfo: () => ({ theme }),
  };
  try {
    const mod = require(target);
    return fn(mod);
  } finally {
    global.wx = prevWx;
  }
}

test('appearance.js: 深色模式注入完整语义令牌与统一窗口底色 #0E1116/#181C23', () => {
  withWxTheme('dark', (darkApp) => {
    const resolvedDark = darkApp.getResolvedAppearance();
    assert.equal(resolvedDark.darkMode, true);
    assert.equal(resolvedDark.opInk, resolvedDark.primaryColor);
    const requiredDarkTokens = [
      '--bee-surface-elevated:#202632;',
      '--bee-soft:#222732;',
      '--bee-soft-hover:#2D3544;',
      '--bee-input-bg:#222732;',
      '--bee-input-focus-bg:#262D3B;',
      '--bee-border-strong:#3B4455;',
      '--bee-text-primary:#F3F4F6;',
      '--bee-text-secondary:#94A3B8;',
      '--bee-text-muted:#64748B;',
      '--bee-placeholder:#64748B;',
      `--bee-chip-active-bg:${resolvedDark.primaryColor};`,
      `--bee-chip-active-ink:${resolvedDark.onPrimary};`,
      `--bee-accent-ink:${resolvedDark.primaryColor};`,
      '--bee-skeleton-base:#222732;',
      '--bee-skeleton-shimmer:rgba(255,255,255,0.08);',
      '--bee-danger:#F87171;',
      '--bee-liability:#FBBF24;',
      '--bee-transfer:#60A5FA;',
      '--bee-surface:#181C23;',
      '--bee-canvas:#0E1116;',
    ];
    for (const token of requiredDarkTokens) {
      assert.ok(resolvedDark.style.includes(token), `深色 style 缺少令牌: ${token}`);
    }

    const darkBg = darkApp.getThemeBackgrounds(resolvedDark, true, true, true);
    assert.equal(darkBg.backgroundColor, '#0E1116');
    assert.equal(darkBg.backgroundColorTop, '#181C23');
    assert.equal(darkBg.backgroundColorBottom, '#0E1116');
    assert.equal(darkBg.textStyle, 'light');
  });

  withWxTheme('light', (lightApp) => {
    const resolvedLight = lightApp.getResolvedAppearance();
    assert.equal(resolvedLight.darkMode, false);
    assert.equal(resolvedLight.opInk, '#854D0E');
    assert.ok(resolvedLight.style.includes('--bee-accent-ink:#854D0E;'));
  });
});

test('icons.js: 全色族与默认色族自定义分支均透出 darkBg 与 darkInk', () => {
  const { CATEGORY_COLOR_FAMILIES, getCategoryMeta } = require(path.resolve(root, 'miniprogram/utils/icons.js'));
  for (const [id, fam] of Object.entries(CATEGORY_COLOR_FAMILIES)) {
    assert.ok(fam.darkBg, `${id} 缺少 darkBg`);
    assert.ok(fam.darkInk, `${id} 缺少 darkInk`);
  }
  const emptyAmber = getCategoryMeta('', 'amber');
  assert.equal(emptyAmber.darkBg, CATEGORY_COLOR_FAMILIES.amber.darkBg);
  assert.equal(emptyAmber.darkInk, CATEGORY_COLOR_FAMILIES.amber.darkInk);
});

test('全量 28 个页面 .json 已移除浅色导航栏/背景硬编码', () => {
  const appJsonPath = path.resolve(root, 'miniprogram/app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  const pages = [...appJson.pages];
  for (const pkg of appJson.subpackages) {
    for (const p of pkg.pages) pages.push(`${pkg.root}/${p}`);
  }
  assert.equal(pages.length, 28);
  const forbiddenKeys = ['navigationBarBackgroundColor', 'navigationBarTextStyle', 'backgroundColor', 'backgroundTextStyle'];
  for (const p of pages) {
    const obj = JSON.parse(fs.readFileSync(path.resolve(root, 'miniprogram', `${p}.json`), 'utf8'));
    for (const k of forbiddenKeys) {
      assert.equal(Object.prototype.hasOwnProperty.call(obj, k), false, `${p}.json 仍硬编码了 ${k}`);
    }
  }
});

test('状态组件已清除死选择器且 bee-category-icon 已消费 darkBg/darkInk', () => {
  const skeletonWxss = fs.readFileSync(path.resolve(root, 'miniprogram/components/bee-skeleton/index.wxss'), 'utf8');
  assert.doesNotMatch(skeletonWxss, /\.bs-shimmer|\.bs-circle/);

  const dashSkeletonWxss = fs.readFileSync(path.resolve(root, 'miniprogram/components/dashboard-skeleton/index.wxss'), 'utf8');
  assert.doesNotMatch(dashSkeletonWxss, /\.skeleton-shimmer/);

  const emptyWxss = fs.readFileSync(path.resolve(root, 'miniprogram/components/bee-empty/index.wxss'), 'utf8');
  assert.doesNotMatch(emptyWxss, /\.bee-empty__icon-wrap/);

  const loadingWxss = fs.readFileSync(path.resolve(root, 'miniprogram/components/bee-loading/index.wxss'), 'utf8');
  assert.doesNotMatch(loadingWxss, /\.bee-loading__title\b|\.bee-loading__subtitle\b/);

  const catIconJs = fs.readFileSync(path.resolve(root, 'miniprogram/components/bee-category-icon/index.js'), 'utf8');
  assert.match(catIconJs, /meta\.darkBg/);
  assert.match(catIconJs, /meta\.darkInk/);
});
