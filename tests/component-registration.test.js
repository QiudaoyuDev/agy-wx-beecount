const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../miniprogram');
const SKIP_DIRS = new Set(['node_modules', 'miniprogram_npm']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

/**
 * usingComponents 的值可以指向 `xxx/index`，也可以指向与 json 同名的文件基名；
 * 两种写法都直接当作文件基名，再检查 .js / .json / .wxml。
 */
function resolveComponentBase(sourceJson, componentPath) {
  return componentPath.startsWith('/')
    ? path.join(ROOT, componentPath)
    : path.resolve(path.dirname(sourceJson), componentPath);
}

test('每个页面/组件 usingComponents 注册的组件都能解析到完整定义', () => {
  const problems = [];
  const jsonFiles = walk(ROOT).filter((file) => file.endsWith('.json'));

  for (const jsonFile of jsonFiles) {
    let config;
    try {
      config = readJson(jsonFile);
    } catch (error) {
      problems.push(`${path.relative(ROOT, jsonFile)} 不是合法 JSON: ${error.message}`);
      continue;
    }
    const usingComponents = config.usingComponents || {};
    for (const [tag, componentPath] of Object.entries(usingComponents)) {
      if (typeof componentPath !== 'string' || !componentPath) {
        problems.push(`${path.relative(ROOT, jsonFile)} 中 "${tag}" 的路径为空`);
        continue;
      }
      if (componentPath.includes('//') || componentPath.endsWith('/')) {
        problems.push(`${path.relative(ROOT, jsonFile)} 中 "${tag}" 的路径格式异常: ${componentPath}`);
        continue;
      }

      const base = resolveComponentBase(jsonFile, componentPath);
      const required = ['json', 'js'].map((ext) => `${base}.${ext}`);
      const missing = required.filter((file) => !fs.existsSync(file));
      if (missing.length) {
        problems.push(
          `${path.relative(ROOT, jsonFile)} 引用的组件 "${tag}" (${componentPath}) 缺少文件: ` +
            missing.map((file) => path.relative(ROOT, file)).join(', ')
        );
        continue;
      }

      let componentConfig;
      try {
        componentConfig = readJson(`${base}.json`);
      } catch (error) {
        problems.push(`${path.relative(ROOT, base)}.json 不是合法 JSON: ${error.message}`);
        continue;
      }
      if (componentConfig.component !== true) {
        problems.push(
          `${path.relative(ROOT, base)}.json 缺少 "component": true，无法被 "${tag}" 当作自定义组件引用`
        );
      }
      if (!fs.existsSync(`${base}.wxml`)) {
        problems.push(`${path.relative(ROOT, jsonFile)} 引用的组件 "${tag}" 缺少 .wxml: ${path.relative(ROOT, base)}.wxml`);
      }
    }
  }

  assert.deepEqual(problems, [], problems.join('\n'));
});

test('app.json 注册的页面都具备 js/json/wxml 定义', () => {
  const appConfig = readJson(path.join(ROOT, 'app.json'));
  const problems = [];
  for (const pagePath of appConfig.pages || []) {
    for (const ext of ['js', 'json', 'wxml']) {
      const file = path.join(ROOT, `${pagePath}.${ext}`);
      if (!fs.existsSync(file)) problems.push(`缺少页面文件: miniprogram/${pagePath}.${ext}`);
    }
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
