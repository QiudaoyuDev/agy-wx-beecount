const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 1. 静态结构检查
test('记账页面 WXML 与 WXSS 包含规范的顶部返回按钮与样式', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxssPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxss');

  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(wxssPath, 'utf8');

  // WXML: 分类步提供顶部左侧返回按钮，绑定 handleBack，无障碍标签为“返回”并使用 ChevronLeft.svg
  assert.match(wxml, /class="[^"]*nav-back-btn[^"]*"/);
  assert.match(wxml, /bindtap="handleBack"/);
  assert.match(wxml, /aria-label="返回"/);
  assert.match(wxml, /ChevronLeft\.svg/);

  // WXML: 表单步提供取消按钮，绑定 handleBack，无障碍标签为“取消记账”并使用 X.svg
  assert.match(wxml, /class="[^"]*form-cancel-btn[^"]*"/);
  assert.match(wxml, /aria-label="取消记账"/);
  assert.match(wxml, /X\.svg/);

  // WXSS: 包含 nav-back-btn 绝对定位与半透明背景，保持居中分段器不冲突
  assert.match(wxss, /\.nav-back-btn\s*\{/);
  assert.match(wxss, /border-radius:\s*50%;/);
  assert.match(wxss, /\.nav-back-btn-hover\s*\{/);
  assert.match(wxss, /\.form-cancel-btn\s*\{/);
});

// 2. 自定义 TabBar switchTab 记录切入前页面路径
test('自定义 TabBar 切入 /pages/record/editor 时记录 previousTabPath，已在 editor 则保持原值', () => {
  let tabbarDef;
  global.Component = (val) => { tabbarDef = val; };
  require('../miniprogram/custom-tab-bar/index');
  delete global.Component;

  const app = {
    globalData: {
      isLoggedIn: true,
      previousTabPath: '',
      pendingRecordContext: null,
    },
  };
  global.getApp = () => app;

  let switchedUrl = '';
  global.wx = {
    switchTab: ({ url }) => { switchedUrl = url; },
    getStorageSync: () => undefined,
  };

  const barInstance = {
    data: { ...tabbarDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    ...tabbarDef.methods,
  };

  // 场景 A: 从 /pages/index/index 点击记账 Tab
  global.getCurrentPages = () => [{ route: 'pages/index/index' }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/index/index');
  assert.equal(switchedUrl, '/pages/record/editor');

  // 场景 B: 从 /pages/account/account 点击记账 Tab
  global.getCurrentPages = () => [{ route: 'pages/account/account' }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/account/account');

  // 场景 C: 当前已经在 /pages/record/editor，再次点击记账 Tab，保持 previousTabPath 原值
  global.getCurrentPages = () => [{ route: 'pages/record/editor', hasUnsavedDraft: () => false }];
  barInstance.switchTab({
    currentTarget: {
      dataset: {
        path: '/pages/record/editor',
        index: 2,
      },
    },
  });
  assert.equal(app.globalData.previousTabPath, '/pages/account/account', '已在 editor 时应当保持 previousTabPath 原值');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

// 辅助函数：加载 editor 定义
function loadEditorDefinition(appMock) {
  let editorDef;
  global.getApp = () => appMock || { globalData: {} };
  global.wx = global.wx || { getStorageSync: () => undefined };
  global.Page = (val) => { editorDef = val; };
  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');
  delete global.Page;
  return editorDef;
}

// 3. 记账页面 handleBack 行为测试
test('记账页面 handleBack: 正在保存时忽略操作', () => {
  const app = { globalData: {} };
  const editorDef = loadEditorDefinition(app);

  let navigatedBack = false;
  let switchedTabUrl = '';
  global.wx = {
    navigateBack: () => { navigatedBack = true; },
    switchTab: ({ url }) => { switchedTabUrl = url; },
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      isSaving: true,
      amountStr: '0',
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  page.handleBack();
  assert.equal(navigatedBack, false);
  assert.equal(switchedTabUrl, '');

  delete global.getCurrentPages;
  delete global.wx;
  delete global.getApp;
});

test('记账页面 handleBack: 无草稿时切回 previousTabPath 或 navigateBack', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/account/account',
    },
  };
  const editorDef = loadEditorDefinition(app);

  let switchedUrl = '';
  let navigatedBack = false;
  global.wx = {
    switchTab: ({ url }) => { switchedUrl = url; },
    navigateBack: () => { navigatedBack = true; },
    getStorageSync: () => undefined,
  };

  // 场景 A: 页面栈长度为 1（Tab 切换进入），无草稿直接切回 previousTabPath
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  const pageA = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '0',
      note: '',
      isEdit: false,
      isSaving: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  pageA.handleBack();
  assert.equal(switchedUrl, '/pages/account/account');
  assert.equal(navigatedBack, false);

  // 场景 B: 页面栈长度 > 1（由 navigateTo 打开），无草稿直接 navigateBack
  switchedUrl = '';
  navigatedBack = false;
  global.getCurrentPages = () => [{ route: 'pages/record/detail' }, { route: 'pages/record/editor' }];
  const pageB = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '0',
      note: '',
      isEdit: false,
      isSaving: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  pageB.handleBack();
  assert.equal(navigatedBack, true);
  assert.equal(switchedUrl, '');

  // 场景 C: previousTabPath 未定义时默认回切到 /pages/index/index
  app.globalData.previousTabPath = '';
  switchedUrl = '';
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];
  pageA.handleBack();
  assert.equal(switchedUrl, '/pages/index/index');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});

test('记账页面 handleBack: 有草稿时弹出二次确认，取消保持页面，确认后执行返回并重置', () => {
  const app = {
    globalData: {
      previousTabPath: '/pages/index/index',
    },
  };
  const editorDef = loadEditorDefinition(app);

  let switchedUrl = '';
  global.wx = {
    switchTab: ({ url }) => { switchedUrl = url; },
    navigateBack: () => {},
    getStorageSync: () => undefined,
  };
  global.getCurrentPages = () => [{ route: 'pages/record/editor' }];

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      amountStr: '68.5',
      note: '午餐',
      isEdit: false,
      isSaving: false,
      showAbandonModal: false,
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  // 1. 调用 handleBack 触发弹窗
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true, '有草稿时应展示放弃确认弹窗');
  assert.equal(switchedUrl, '', '未确认放弃前不得执行页面跳转');

  // 2. 用户点击“取消”（继续记账）
  page.onCancelAbandon();
  assert.equal(page.data.showAbandonModal, false, '取消后弹窗关闭');
  assert.equal(switchedUrl, '', '取消后不跳转');

  // 3. 再次触发 handleBack，并点击“确认放弃”
  page.handleBack();
  assert.equal(page.data.showAbandonModal, true);
  page.onConfirmAbandon();
  assert.equal(page.data.showAbandonModal, false);
  assert.equal(page.data.amountStr, '0', '确认放弃后表单重置');
  assert.equal(switchedUrl, '/pages/index/index', '确认放弃后执行切换回上一浏览页面');

  delete global.getCurrentPages;
  delete global.getApp;
  delete global.wx;
});
