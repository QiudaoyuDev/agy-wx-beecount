const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MINIPROGRAM_ROOT = path.join(__dirname, '..', 'miniprogram');

function walk(dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, list);
    else list.push(full);
  }
  return list;
}

test('app.json 主包与 4 个分包配置完整，所有注册页面文件均存在', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM_ROOT, 'app.json'), 'utf8'));
  assert.ok(Array.isArray(appJson.pages) && appJson.pages.length === 6, '主包包含 5 个 TabBar 页 + 1 个邀请深链页');
  assert.ok(Array.isArray(appJson.subpackages) && appJson.subpackages.length === 4, '配置 4 个普通分包');

  // 所有 TabBar 页面必须在主包
  for (const tab of appJson.tabBar.list) {
    assert.ok(appJson.pages.includes(tab.pagePath), `TabBar 页面 ${tab.pagePath} 必须在主包`);
  }
  // 历史外部邀请卡片兼容：pages/share/invite 保留在主包
  assert.ok(appJson.pages.includes('pages/share/invite'), 'pages/share/invite 保留在主包以兼容历史邀请卡片');

  // 校验所有主包与分包页面四件套存在
  const allRegistered = [
    ...appJson.pages,
    ...appJson.subpackages.flatMap((pkg) => pkg.pages.map((p) => `${pkg.root}/${p}`)),
  ];
  assert.equal(allRegistered.length, 28, '总注册页面数为 28 个');

  for (const pagePath of allRegistered) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const full = path.join(MINIPROGRAM_ROOT, `${pagePath}.${ext}`);
      assert.ok(fs.existsSync(full), `缺少页面文件: ${pagePath}.${ext}`);
    }
  }

  // 校验 preloadRule 指向有效页面与分包
  const subpkgRoots = new Set(appJson.subpackages.flatMap((p) => [p.root, p.name].filter(Boolean)));
  for (const [entryPage, rule] of Object.entries(appJson.preloadRule || {})) {
    assert.ok(allRegistered.includes(entryPage), `preloadRule 入口页不存在: ${entryPage}`);
    for (const target of rule.packages || []) {
      assert.ok(subpkgRoots.has(target), `preloadRule 目标分包不存在: ${target}`);
    }
  }
});

test('miniprogram 源码中不存在指向已迁出 21 个页面的旧 /pages/ 路由引用', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM_ROOT, 'app.json'), 'utf8'));
  const mainPages = new Set(appJson.pages);
  const codeFiles = walk(MINIPROGRAM_ROOT).filter((f) => /\.(js|wxml|wxss|json)$/.test(f));
  const routeRe = /\/pages\/[a-zA-Z0-9_/-]+/g;
  const stale = [];

  for (const f of codeFiles) {
    const content = fs.readFileSync(f, 'utf8');
    const matches = content.match(routeRe) || [];
    for (const m of matches) {
      const normalized = m.slice(1); // strip leading /
      if (!mainPages.has(normalized)) {
        stale.push(`${path.relative(MINIPROGRAM_ROOT, f)} -> ${m}`);
      }
    }
  }

  assert.deepEqual(stale, [], `发现残留旧路由:\n${stale.join('\n')}`);
});

test('主包与各分包原始体积均安全低于 2MB 微信单包上限', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM_ROOT, 'app.json'), 'utf8'));
  const subRoots = appJson.subpackages.map((p) => p.root);
  const files = walk(MINIPROGRAM_ROOT);

  let mainBytes = 0;
  const pkgBytes = Object.fromEntries(subRoots.map((r) => [r, 0]));

  for (const f of files) {
    const rel = path.relative(MINIPROGRAM_ROOT, f).split(path.sep).join('/');
    const size = fs.statSync(f).size;
    const matchedRoot = subRoots.find((r) => rel.startsWith(`${r}/`));
    if (matchedRoot) pkgBytes[matchedRoot] += size;
    else mainBytes += size;
  }

  const LIMIT = 2 * 1024 * 1024;
  assert.ok(mainBytes < LIMIT, `主包原始体积 ${(mainBytes / 1024).toFixed(2)} KB 超过 2MB 上限`);
  for (const [root, bytes] of Object.entries(pkgBytes)) {
    assert.ok(bytes > 0 && bytes < LIMIT, `分包 ${root} 体积 ${(bytes / 1024).toFixed(2)} KB 异常`);
  }
});
