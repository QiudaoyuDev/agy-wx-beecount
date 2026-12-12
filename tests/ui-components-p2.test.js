const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MINIPROGRAM_DIR = path.join(ROOT, 'miniprogram');

function walkFiles(dir, ext) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(fullPath);
    }
  }
  return results;
}

test('P2-1: 全站业务 JS 中 wx.showToast 调用数 <= 15（核心页清零并接入 utils/toast.js）', () => {
  assert.ok(fs.existsSync(path.join(MINIPROGRAM_DIR, 'utils/toast.js')), '缺少 utils/toast.js');

  let totalShowToast = 0;
  const coreZeroPages = [
    'miniprogram/pkg-ledger/budget/budget.js',
    'miniprogram/pkg-record/account/edit.js',
    'miniprogram/pkg-ledger/ledgers/ledgers.js',
    'miniprogram/pkg-settings/tag-management/tag-management.js',
    'miniprogram/pages/account/account.js',
    'miniprogram/utils/record-editor-core.js',
    'miniprogram/pkg-report/report/share_card.js',
    'miniprogram/pkg-settings/category/category.js',
    'miniprogram/pages/index/index.js',
    'miniprogram/pages/analytics/analytics.js',
  ];

  for (const filePath of walkFiles(MINIPROGRAM_DIR, '.js')) {
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    if (rel === 'miniprogram/utils/toast.js') continue;

    const stripped = fs
      .readFileSync(filePath, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    const matches = stripped.match(/\bwx\.showToast\s*\(/g) || [];
    totalShowToast += matches.length;

    if (coreZeroPages.includes(rel)) {
      assert.equal(matches.length, 0, `核心页 ${rel} 仍存在原生 wx.showToast 调用`);
    }
  }

  assert.ok(totalShowToast <= 15, `全站业务 JS wx.showToast 调用数 (${totalShowToast}) 超过 15`);
});

test('P2-2: 禁止在非 app.wxss 中硬编码 z-index >= 100，且 bee-sheet 支持 hideHeader 与 maxHeight', () => {
  const offenders = [];
  for (const filePath of walkFiles(MINIPROGRAM_DIR, '.wxss')) {
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    if (rel === 'miniprogram/app.wxss') continue;
    const stripped = fs.readFileSync(filePath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const withoutVar = stripped.replace(/var\([^)]*\)/g, 'var()');
    const zRe = /z-index\s*:\s*([0-9]+)/g;
    let match;
    while ((match = zRe.exec(withoutVar)) !== null) {
      if (parseInt(match[1], 10) >= 100) {
        offenders.push(`${rel}: ${match[0]}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `存在硬编码 z-index >= 100: ${offenders.join(', ')}`);

  const sheetJs = fs.readFileSync(path.join(MINIPROGRAM_DIR, 'components/bee-action-sheet/index.js'), 'utf8');
  assert.match(sheetJs, /\bhideHeader\b/);
  assert.match(sheetJs, /\bmaxHeight\b/);
});

test('P2-3: 13 个目标页面 WXML 均已收口至 <bee-empty>', () => {
  const targets = [
    'miniprogram/pages/account/account.wxml',
    'miniprogram/pages/analytics/analytics.wxml',
    'miniprogram/pages/record/editor.wxml',
    'miniprogram/pkg-ledger/budget/budget.wxml',
    'miniprogram/pkg-record/account/detail.wxml',
    'miniprogram/pkg-record/calendar/calendar.wxml',
    'miniprogram/pkg-record/record/detail.wxml',
    'miniprogram/pkg-record/record/search.wxml',
    'miniprogram/pkg-report/report/annual_report.wxml',
    'miniprogram/pkg-report/report/share_card.wxml',
    'miniprogram/pkg-settings/category-migration/category-migration.wxml',
    'miniprogram/pkg-settings/settings/help_center.wxml',
    'miniprogram/pkg-settings/tag-management/tag-management.wxml',
  ];

  for (const rel of targets) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(content.includes('<bee-empty'), `${rel} 尚未接入 <bee-empty>`);
  }
});

test('P2-4: 全局触感反馈协议 utils/haptics.js 已建立并接入核心记账流程', () => {
  const hapticsPath = path.join(MINIPROGRAM_DIR, 'utils/haptics.js');
  assert.ok(fs.existsSync(hapticsPath), '缺少 utils/haptics.js');
  const haptics = require(hapticsPath);
  assert.equal(typeof haptics.tapLight, 'function');
  assert.equal(typeof haptics.confirmMedium, 'function');
  assert.equal(typeof haptics.warnHeavy, 'function');

  const editorCore = fs.readFileSync(path.join(MINIPROGRAM_DIR, 'utils/record-editor-core.js'), 'utf8');
  assert.match(editorCore, /require\(['"]\.\/haptics['"]\)/);
  assert.match(editorCore, /\btapLight\s*\(/);
  assert.match(editorCore, /\bconfirmMedium\s*\(/);
});
