const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MINIPROGRAM_DIR = path.join(ROOT, 'miniprogram');

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (!exts || exts.includes(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function readJson(relPath) {
  const fullPath = path.join(MINIPROGRAM_DIR, relPath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

test('P0-1: 主 Tab 页面导航标题与 app.json tabBar.list 保持一致', () => {
  const appJson = readJson('app.json');
  const tabTexts = Object.fromEntries(
    (appJson.tabBar && Array.isArray(appJson.tabBar.list) ? appJson.tabBar.list : [])
      .map((item) => [item.pagePath, item.text])
  );

  const mineJson = readJson('pages/mine/mine.json');
  const analyticsJson = readJson('pages/analytics/analytics.json');
  const accountJson = readJson('pages/account/account.json');

  assert.equal(mineJson.navigationBarTitleText, '我的');
  assert.equal(mineJson.navigationBarTitleText, tabTexts['pages/mine/mine']);
  assert.equal(analyticsJson.navigationBarTitleText, '洞察');
  assert.equal(analyticsJson.navigationBarTitleText, tabTexts['pages/analytics/analytics']);
  assert.equal(accountJson.navigationBarTitleText, '资产');
  assert.equal(accountJson.navigationBarTitleText, tabTexts['pages/account/account']);
});

test('P0-2: miniprogram/icons/ui 下无零引用死图标，且全部引用路径存在', () => {
  const codeFiles = walkFiles(MINIPROGRAM_DIR, ['.js', '.wxml', '.wxss', '.json', '.wxs']);
  const referencedUiSvgs = new Set();
  const missingUiSvgs = [];

  for (const filePath of codeFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const regex = /\/icons\/ui\/([A-Za-z0-9_.\-\/]+\.svg)/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
      const relSvg = match[1];
      referencedUiSvgs.add(relSvg);
      const diskPath = path.join(MINIPROGRAM_DIR, 'icons', 'ui', relSvg);
      if (!fs.existsSync(diskPath)) {
        missingUiSvgs.push(`${path.relative(ROOT, filePath)} -> /icons/ui/${relSvg}`);
      }
    }
  }

  assert.deepEqual(missingUiSvgs, [], `存在失效的 /icons/ui/ 引用: ${missingUiSvgs.join(', ')}`);

  const uiIconsDir = path.join(MINIPROGRAM_DIR, 'icons', 'ui');
  const diskSvgs = walkFiles(uiIconsDir, ['.svg']).map((filePath) =>
    path.relative(uiIconsDir, filePath).replace(/\\/g, '/')
  );

  const deadSvgs = diskSvgs.filter((relSvg) => !referencedUiSvgs.has(relSvg));
  assert.deepEqual(deadSvgs, [], `存在未被引用的冗余 UI 图标: ${deadSvgs.join(', ')}`);
});

test('P0-3: 全站业务 JS 禁止调用原生 wx.showModal(', () => {
  const jsFiles = walkFiles(MINIPROGRAM_DIR, ['.js']);
  const offenders = [];

  for (const filePath of jsFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const stripped = stripJsComments(raw);
    if (/\bwx\.showModal\s*\(/.test(stripped)) {
      offenders.push(path.relative(ROOT, filePath));
    }
  }

  assert.deepEqual(offenders, [], `检测到原生 wx.showModal 调用: ${offenders.join(', ')}`);
});

test('P0-4: 记账页主包默认导航与分包自定义返回拦截配置不被误改', () => {
  const tabEditorJson = readJson('pages/record/editor.json');
  const subpkgEditorJson = readJson('pkg-record/record/editor.json');

  assert.notEqual(tabEditorJson.navigationStyle, 'custom');
  assert.equal(subpkgEditorJson.navigationStyle, 'custom');
});
