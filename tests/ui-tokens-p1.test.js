const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MINIPROGRAM_DIR = path.join(ROOT, 'miniprogram');

function walkWxss(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkWxss(fullPath));
    } else if (entry.name.endsWith('.wxss')) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('P1-1: app.wxss 单轨化标准圆角/字号令牌且无已清理的死类', () => {
  const appWxss = stripCssComments(
    fs.readFileSync(path.join(MINIPROGRAM_DIR, 'app.wxss'), 'utf8')
  );

  for (const token of [
    '--bee-radius-xs: 12rpx;',
    '--bee-radius-control: 24rpx;',
    '--bee-radius-card: 36rpx;',
    '--bee-radius-sheet: 48rpx;',
    '--bee-radius-pill: 9999rpx;',
    '--bee-font-caption: 22rpx;',
    '--bee-font-sub: 26rpx;',
    '--bee-font-body: 28rpx;',
    '--bee-font-title: 34rpx;',
    '--bee-font-hero: 48rpx;',
  ]) {
    assert.ok(appWxss.includes(token), `app.wxss 缺少标准令牌: ${token}`);
  }

  for (const deadClass of [
    '.bee-card-flat',
    '.bee-card-gold',
    '.bee-card-hover',
    '.bee-cell-group',
    '.bee-cell',
    '.bee-icon-xs',
    '.bee-segmented',
    '.bee-tag',
  ]) {
    const re = new RegExp(`\\${deadClass}(?![a-zA-Z0-9_-])`);
    assert.equal(re.test(appWxss), false, `app.wxss 不应保留死类: ${deadClass}`);
  }
});

test('P1-2: 全站 WXSS 不存在 font-size < 22rpx 的规则', () => {
  const offenders = [];
  for (const filePath of walkWxss(MINIPROGRAM_DIR)) {
    const stripped = stripCssComments(fs.readFileSync(filePath, 'utf8'));
    const fontRe = /font-size\s*:\s*([0-9.]+)rpx/g;
    let match;
    while ((match = fontRe.exec(stripped)) !== null) {
      if (parseFloat(match[1]) < 22) {
        offenders.push(`${path.relative(ROOT, filePath)}: ${match[0]}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `存在小于 22rpx 的字号: ${offenders.join(', ')}`);
});

test('P1-3: 禁止非 app.wxss 使用已弃用旧别名，且子页面不再重复定义 @media prefers-color-scheme: dark', () => {
  const deprecatedAliases = [
    '--surface', '--background', '--surface-alt',
    '--honey-gold', '--honey-gold-light', '--honey-gold-hover', '--energy-orange', '--paper-ivory',
    '--text-primary', '--text-secondary', '--text-muted', '--text-white',
    '--expense-red', '--expense-light', '--income-green', '--income-light',
    '--danger-red', '--liability-amber', '--transfer-blue', '--transfer-light',
    '--border-color', '--border-color-dark', '--shadow-sm', '--shadow-md',
    '--radius-xs', '--radius-sm', '--radius-md', '--radius-lg', '--radius-full',
    '--transition-fast', '--transition-normal',
  ];

  const aliasOffenders = [];
  const mediaDarkOffenders = [];

  for (const filePath of walkWxss(MINIPROGRAM_DIR)) {
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    if (rel === 'miniprogram/app.wxss') continue;
    const stripped = stripCssComments(fs.readFileSync(filePath, 'utf8'));

    for (const alias of deprecatedAliases) {
      const re = new RegExp(`var\\(\\s*${alias.replace(/[-]/g, '\\-')}(?=[\\s,)])`);
      if (re.test(stripped)) {
        aliasOffenders.push(`${rel}: ${alias}`);
      }
    }

    if (/prefers-color-scheme\s*:\s*dark/.test(stripped)) {
      mediaDarkOffenders.push(rel);
    }
  }

  assert.deepEqual(aliasOffenders, [], `检测到已弃用旧别名: ${aliasOffenders.join(', ')}`);
  assert.deepEqual(mediaDarkOffenders, [], `检测到子页面重复 @media dark 块: ${mediaDarkOffenders.join(', ')}`);
});

test('P1-4: 业务页面单文件裸写 hex <= 10 且全站独立 border-radius 数值种类 <= 18', () => {
  const hexOffenders = [];
  const distinctRadii = new Set();

  for (const filePath of walkWxss(MINIPROGRAM_DIR)) {
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    const stripped = stripCssComments(fs.readFileSync(filePath, 'utf8'));
    const withoutVar = stripped.replace(/var\([^)]*\)/g, 'var()');

    if (
      rel !== 'miniprogram/app.wxss' &&
      rel !== 'miniprogram/components/appearance/appearance.wxss' &&
      rel !== 'miniprogram/pkg-report/report/share_card.wxss'
    ) {
      const hexMatches = withoutVar.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
      if (hexMatches.length > 10) {
        hexOffenders.push(`${rel} (${hexMatches.length})`);
      }
    }

    const radRe = /border-radius\s*:\s*([^;}{]+)/g;
    let match;
    while ((match = radRe.exec(withoutVar)) !== null) {
      const val = match[1].trim();
      if (/[0-9]+(?:rpx|px|%)/.test(val)) {
        distinctRadii.add(val);
      }
    }
  }

  assert.deepEqual(hexOffenders, [], `业务 WXSS 裸写 hex 超标 (>10): ${hexOffenders.join(', ')}`);
  assert.ok(
    distinctRadii.size <= 18,
    `全站独立 border-radius 数值种类 (${distinctRadii.size}) 超过 18: ${[...distinctRadii].join(', ')}`
  );
});
