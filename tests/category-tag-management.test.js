const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const read = (p) => fs.readFileSync(p, 'utf8');

test('数据管理入口与页面注册', () => {
  const app = JSON.parse(read('miniprogram/app.json'));
  const pkgSettings = (app.subpackages || []).find((p) => p.root === 'pkg-settings');
  assert.ok(pkgSettings, 'pkg-settings subpackage registered');
  for (const page of [
    'data-management/data-management',
    'category-migration/category-migration',
    'tag-management/tag-management',
    'data/export',
  ]) {
    assert.ok(pkgSettings.pages.includes(page), `registered ${page}`);
  }
  const page = read('miniprogram/pkg-settings/data-management/data-management.wxml');
  assert.match(page, /分类与标签/);
  assert.match(page, /分类管理/);
  assert.match(page, /分类迁移/);
  assert.match(page, /标签管理/);
  // 问题 9：数据管理页隐藏“账单数据”菜单及账单导出入口，不留多余空分组
  assert.doesNotMatch(page, /账单数据/);
  assert.doesNotMatch(page, /账单导出/);
  assert.doesNotMatch(page, /\/pkg-settings\/data\/export/);
  assert.equal((page.match(/class="section"/g) || []).length, 1, '仅保留分类与标签一个菜单分组，无多余空块');
  assert.equal((page.match(/class="menu-row"/g) || []).length, 3, '保留分类管理、分类迁移、标签管理三个入口');
});

test('分类和标签云函数路由已注册，记录支持 tagIds', () => {
  const entry = read('cloudfunctions/yueji/index.js');
  for (const route of [
    'category/reorder',
    'category/migrate',
    'tag/list',
    'tag/save',
    'tag/delete',
    'tag/reorder',
    'tag/generate-default',
    'tag/clear-unused',
  ]) {
    assert.match(entry, new RegExp(route.replace('/', '\\/')));
  }
  const record = read('cloudfunctions/yueji/handlers/record.handler.js');
  assert.match(record, /tagIds/);
});

test('TagSeedService 规范对齐：24个预设标签与20色预设调色板', () => {
  // Mock wx-server-sdk 使得 tag.handler 可以在 pure node 环境正常 require
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        database: () => ({
          collection: () => ({}),
          command: {},
        }),
      };
    }
    return originalLoad.apply(this, arguments);
  };

  let tagHandler;
  try {
    tagHandler = require('../cloudfunctions/yueji/handlers/tag.handler');
  } finally {
    Module._load = originalLoad;
  }

  assert(Array.isArray(tagHandler.PRESET_COLORS), 'PRESET_COLORS 必须是数组');
  assert.equal(tagHandler.PRESET_COLORS.length, 20, '预设调色板必须包含20种颜色');

  // 验证20色列表完全匹配 BeeCount TagSeedService
  const expectedColors = [
    '#FF5722', '#E91E63', '#9C27B0', '#673AB7', '#3F51B5',
    '#2196F3', '#03A9F4', '#00BCD4', '#009688', '#4CAF50',
    '#8BC34A', '#CDDC39', '#FFC107', '#FF9800', '#795548',
    '#607D8B', '#F44336', '#00E676', '#FF4081', '#536DFE',
  ];
  assert.deepEqual(tagHandler.PRESET_COLORS, expectedColors);

  // 验证24个预设标签
  assert(Array.isArray(tagHandler.DEFAULT_TAGS), 'DEFAULT_TAGS 必须是数组');
  assert.equal(tagHandler.DEFAULT_TAGS.length, 24, '预设标签必须包含24个');

  // 常用商家 12
  const merchants = ['美团', '饿了么', '淘宝', '京东', '拼多多', '星巴克', '瑞幸咖啡', '麦当劳', '肯德基', '盒马', '山姆', 'Costco'];
  // 场景类 5
  const scenes = ['出差', '旅行', '聚餐', '网购', '日常'];
  // 其他 3
  const others = ['报销', '可退款', '已退款'];
  // 记账方式 4
  const methods = ['语音记账', '图片记账', '拍照记账', 'AI记账'];

  const allNames = [...merchants, ...scenes, ...others, ...methods];
  const actualNames = tagHandler.DEFAULT_TAGS.map((t) => t.name);
  assert.deepEqual(actualNames, allNames);

  // 验证颜色格式及关键映射
  for (const tag of tagHandler.DEFAULT_TAGS) {
    assert(/^#[0-9A-Fa-f]{6}$/.test(tag.color), `标签 ${tag.name} 的颜色 ${tag.color} 格式不正确`);
  }
  const tagMap = Object.fromEntries(tagHandler.DEFAULT_TAGS.map((t) => [t.name, t.color]));
  assert.equal(tagMap['美团'], '#FF5722');
  assert.equal(tagMap['瑞幸咖啡'], '#795548');
  assert.equal(tagMap['AI记账'], '#9C27B0');
});

test('分类管理交互：移除card-chevron，支持直接长按拖拽调序与设计系统token', () => {
  const wxml = read('miniprogram/pkg-settings/category/category.wxml');
  const wxss = read('miniprogram/pkg-settings/category/category.wxss');
  const js = read('miniprogram/pkg-settings/category/category.js');

  // 确保没有 squeezed card-chevron
  assert.doesNotMatch(wxml, /<image[^>]*class="card-chevron"/);

  // 确保移除了入侵性的全局拖拽 touchstart
  assert.doesNotMatch(wxml, /bindtouchstart="onDragStart"/);

  // 具备长按拖拽排序控制与拖拽高亮
  assert.match(wxml, /bindlongpress="onCategoryLongPress"/);
  assert.match(wxml, /dragging/);

  // 脚本支持长按拖拽触觉震动与排序保存
  assert.match(js, /onCategoryLongPress/);
  assert.match(js, /onTouchMove/);
  assert.match(js, /saveReorder/);
  assert.match(js, /category\/reorder/);

  // 样式使用设计变量且不包含已弃用的写死黄色
  assert.match(wxss, /--bee-primary/);
  assert.doesNotMatch(wxss, /#fff5d0/);
  assert.doesNotMatch(wxss, /#9a7510/);
});

test('分类迁移契约：修复属性插值，支持底部抽屉选择器，禁用同源目标与二次确认', () => {
  const wxml = read('miniprogram/pkg-settings/category-migration/category-migration.wxml');
  const json = read('miniprogram/pkg-settings/category-migration/category-migration.json');
  const js = read('miniprogram/pkg-settings/category-migration/category-migration.js');

  // 确保修复了未插值的原生 picker bug
  assert.doesNotMatch(wxml, /range="fromNames"/);
  assert.doesNotMatch(wxml, /value="fromIndex"/);

  // 注册了 bee-confirm
  assert.match(json, /bee-confirm/);

  // 包含来源与目标卡片、流向箭头、底部抽屉选择器
  assert.match(wxml, /choice-card/);
  assert.match(wxml, /picker-sheet/);
  assert.match(wxml, /ChevronRight\.svg/);
  assert.match(wxml, /ArrowDown\.svg/);

  // 目标选择过滤/禁用源分类
  assert.match(js, /fromCategory/);
  assert.match(js, /toCategory/);
  assert.match(wxml, /picker-item-disabled/);

  // 包含 bee-confirm 弹窗与开始迁移触发
  assert.match(wxml, /bee-confirm/);
  assert.match(js, /category\/migrate/);
});

test('标签管理契约：支持20色调色板、24默认标签、编辑弹层、未用清理与二次确认', () => {
  const wxml = read('miniprogram/pkg-settings/tag-management/tag-management.wxml');
  const json = read('miniprogram/pkg-settings/tag-management/tag-management.json');
  const js = read('miniprogram/pkg-settings/tag-management/tag-management.js');

  // 注册 bee-confirm
  assert.match(json, /bee-confirm/);

  // 支持 20 颜色色块选择与当前选中勾选
  assert.match(wxml, /palette-grid/);
  assert.match(wxml, /color-swatch/);
  assert.match(wxml, /swatch-check/);

  // 包含空状态引导生成24个默认标签
  assert.match(wxml, /24 个.*预设标签/);

  // 支持清理未用标签操作
  assert.match(wxml, /清理未用/);
  assert.match(js, /confirmClearUnused/);
  assert.match(js, /tag\/clear-unused/);

  // 支持新建/编辑底部弹层
  assert.match(wxml, /modal-sheet/);
  assert.match(wxml, /preview-capsule/);
  assert.match(js, /openEdit/);
  assert.match(js, /save/);
  assert.match(js, /tag\/save/);
  assert.match(js, /remove/);
  assert.match(js, /tag\/delete/);
});

test('严格视觉规范：data-management、category-migration、tag-management 及 category 绝无 Unicode ›', () => {
  function walk(dir) {
    let res = [];
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) res = res.concat(walk(p));
      else res.push(p);
    }
    return res;
  }

  const dirs = [
    'miniprogram/pkg-settings/data-management',
    'miniprogram/pkg-settings/category-migration',
    'miniprogram/pkg-settings/tag-management',
    'miniprogram/pkg-settings/category',
  ];

  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const text = fs.readFileSync(file, 'utf8');
      assert(
        !text.includes('\u203A'),
        `文件 ${file} 含有禁止的 Unicode 字符 › (\\u203A)，必须使用 SVG 图标`
      );
    }
  }
});

test('所有相关配置文件 JSON 语法合法性', () => {
  for (const file of [
    'miniprogram/app.json',
    'miniprogram/pkg-settings/data-management/data-management.json',
    'miniprogram/pkg-settings/category-migration/category-migration.json',
    'miniprogram/pkg-settings/tag-management/tag-management.json',
    'miniprogram/pkg-settings/category/category.json',
  ]) {
    assert.doesNotThrow(() => JSON.parse(read(file)), `JSON 文件 ${file} 语法非法`);
  }
});
