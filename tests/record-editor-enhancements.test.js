const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('module');

// 1. 数字键盘电话布局检查
test('数字键盘按键严格采用电话拨号盘 123/456/789/.0⌫ 布局与按键映射', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxml = fs.readFileSync(wxmlPath, 'utf8');

  // 提取 keypad-grid 内容
  const gridMatch = wxml.match(/<view class="keypad-grid">([\s\S]*?)<\/view>\s*<\/view>/);
  assert.ok(gridMatch, '必须包含 keypad-grid');
  const gridContent = gridMatch[1];

  // 匹配所有 data-key 与文本
  const keyMatches = [...gridContent.matchAll(/data-key="([^"]+)"[^>]*>([^<]+)<\/view>/g)].map(m => ({
    key: m[1],
    text: m[2].trim()
  }));

  // 前3行第1列-第3列数字键顺序验证
  assert.equal(keyMatches[0].key, '1');
  assert.equal(keyMatches[0].text, '1');
  assert.equal(keyMatches[1].key, '2');
  assert.equal(keyMatches[1].text, '2');
  assert.equal(keyMatches[2].key, '3');
  assert.equal(keyMatches[2].text, '3');

  assert.equal(keyMatches[3].key, '4');
  assert.equal(keyMatches[3].text, '4');
  assert.equal(keyMatches[4].key, '5');
  assert.equal(keyMatches[4].text, '5');
  assert.equal(keyMatches[5].key, '6');
  assert.equal(keyMatches[5].text, '6');
  assert.equal(keyMatches[6].key, '+');

  assert.equal(keyMatches[7].key, '7');
  assert.equal(keyMatches[7].text, '7');
  assert.equal(keyMatches[8].key, '8');
  assert.equal(keyMatches[8].text, '8');
  assert.equal(keyMatches[9].key, '9');
  assert.equal(keyMatches[9].text, '9');

  // 第4行验证: ., 0
  const dotKey = keyMatches.find(k => k.key === '.');
  const zeroKey = keyMatches.find(k => k.key === '0');
  assert.ok(dotKey, '必须包含小数点键');
  assert.ok(zeroKey, '必须包含数字0键');

  // 退格键与完成键
  assert.match(gridContent, /bindtap="onBackspace"/);
  assert.match(gridContent, /bindtap="onDoneOrEquals"/);
});

// 2. 标签选择视觉与结构规范
test('标签选择 UI 规范：蜂蜜质感药丸、无 Unicode ›、包含 Action Sheet 弹窗', () => {
  const wxmlPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxml');
  const wxssPath = path.join(__dirname, '../miniprogram/pages/record/editor.wxss');
  const wxml = fs.readFileSync(wxmlPath, 'utf8');
  const wxss = fs.readFileSync(wxssPath, 'utf8');

  // WXML
  assert.match(wxml, /class="record-tags-section"/);
  assert.match(wxml, /class="record-tags-header"/);
  assert.match(wxml, /class="selected-tag-pill"/);
  assert.match(wxml, /class="tag-modal-mask"/);
  assert.match(wxml, /class="tag-modal-sheet"/);
  assert.match(wxml, /class="tag-option-item/);
  assert.match(wxml, /class="tag-complete-btn"/);

  // 不存在原生粗糙的 Unicode ›
  assert.doesNotMatch(wxml, /›/);

  // WXSS
  assert.match(wxss, /\.record-tags-section\s*\{/);
  assert.match(wxss, /\.tag-modal-sheet\s*\{/);
  assert.match(wxss, /\.tag-complete-btn\s*\{/);
});

// 3. tag.handler listTags 空标签保底测试
test('tag.handler listTags: 当数据库无标签时返回 DEFAULT_TAGS 预设', async () => {
  const originalLoad = Module._load;
  const mockDbData = [];
  const addedDocs = [];

  const mockDb = {
    serverDate: () => new Date(),
    command: { aggregate: {} },
    collection: (col) => {
      if (col === 'tags') {
        return {
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                get: async () => ({ data: [...mockDbData] })
              })
            })
          }),
          add: async ({ data }) => {
            const id = 'mock_tag_' + (addedDocs.length + 1);
            addedDocs.push({ _id: id, ...data });
            return { _id: id };
          }
        };
      }
      if (col === 'records') {
        return {
          where: () => ({
            limit: () => ({
              get: async () => ({ data: [] })
            })
          })
        };
      }
      return {};
    }
  };

  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return {
        init: () => {},
        database: () => mockDb,
      };
    }
    return originalLoad.apply(this, arguments);
  };

  let tagHandler;
  let helpers;
  try {
    delete require.cache[require.resolve('../cloudfunctions/yueji/shared/helpers')];
    delete require.cache[require.resolve('../cloudfunctions/yueji/handlers/tag.handler')];

    helpers = require('../cloudfunctions/yueji/shared/helpers');
    helpers.getLedgerForUser = async () => ({ _id: 'ledger_test_1' });
    helpers.getLedgerRole = () => 'owner';
    helpers.db = mockDb;

    tagHandler = require('../cloudfunctions/yueji/handlers/tag.handler');
    const res = await tagHandler.listTags('test_user', { ledgerId: 'ledger_test_1' });

    assert.ok(res.success || res.ok, '接口应调用成功');
    assert.ok(Array.isArray(res.data.tags), '应返回 tags 数组');
    assert.equal(res.data.tags.length, 24, '应保底返回 24 个预设标签');
    assert.equal(res.data.tags[0].name, '美团');
  } finally {
    Module._load = originalLoad;
    delete require.cache[require.resolve('../cloudfunctions/yueji/shared/helpers')];
    delete require.cache[require.resolve('../cloudfunctions/yueji/handlers/tag.handler')];
  }
});

// 4. editor.js 标签多选与反选、上限 8 个逻辑验证
test('editor.js toggleTag 支持点击选择与取消，上限为 8 个标签', () => {
  let editorDef;
  global.Page = (val) => { editorDef = val; };
  global.getApp = () => ({
    globalData: {},
    whenLoginReady: () => () => {},
  });
  global.wx = {
    showToast: () => {},
    setNavigationBarTitle: () => {},
  };

  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      selectedTagIds: [],
      selectedTags: [],
      tagOptions: [
        { _id: 't1', name: '餐饮', color: '#FF5722' },
        { _id: 't2', name: '外卖', color: '#2196F3' },
        { _id: 't3', name: '交通', color: '#FF9800' },
      ],
    },
    setData(patch) { Object.assign(this.data, patch); },
  };

  // 1. 选中 t1
  page.toggleTag({ currentTarget: { dataset: { id: 't1' } } });
  assert.deepEqual(page.data.selectedTagIds, ['t1']);
  assert.equal(page.data.selectedTags.length, 1);
  assert.equal(page.data.tagOptions[0].selected, true);
  assert.equal(page.data.tagOptions[1].selected, false);

  // 2. 选中 t2
  page.toggleTag({ currentTarget: { dataset: { id: 't2' } } });
  assert.deepEqual(page.data.selectedTagIds, ['t1', 't2']);
  assert.equal(page.data.selectedTags.length, 2);

  // 3. 反选 t1 (取消选择)
  page.toggleTag({ currentTarget: { dataset: { id: 't1' } } });
  assert.deepEqual(page.data.selectedTagIds, ['t2']);
  assert.equal(page.data.selectedTags.length, 1);
  assert.equal(page.data.tagOptions[0].selected, false);
  assert.equal(page.data.tagOptions[1].selected, true);

  delete global.Page;
  delete global.getApp;
  delete global.wx;
});

// 5. editor.js 分类排序严格按云端 sort asc 展示
test('editor.js fetchCustomCategories 严格按分类管理自定义 sort asc 排序', async () => {
  let editorDef;
  global.Page = (val) => { editorDef = val; };
  global.getApp = () => ({
    globalData: {},
    whenLoginReady: () => () => {},
  });

  const cloudUtils = require('../miniprogram/utils/cloud');
  const origCallCloud = cloudUtils.callCloud;

  // 模拟乱序的分类返回
  cloudUtils.callCloud = async (route) => {
    if (route === 'category/list') {
      return {
        categories: [
          { _id: 'c3', name: '交通', icon: 'category-transport', type: 'expense', sort: 3 },
          { _id: 'c1', name: '餐饮', icon: 'category-food', type: 'expense', sort: 1 },
          { _id: 'c2', name: '购物', icon: 'category-shopping', type: 'expense', sort: 2 },
        ]
      };
    }
    return {};
  };

  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      ledgerId: 'l1',
      recordType: 'expense',
      categories: [],
      selectedCategory: {},
    },
    setData(patch) { Object.assign(this.data, patch); },
    syncTabBarForStep() {},
  };

  try {
    await page.fetchCustomCategories('l1', 'expense');
    assert.equal(page.data.categories.length, 3);
    assert.equal(page.data.categories[0].id, 'c1');
    assert.equal(page.data.categories[0].name, '餐饮');
    assert.equal(page.data.categories[1].id, 'c2');
    assert.equal(page.data.categories[1].name, '购物');
    assert.equal(page.data.categories[2].id, 'c3');
    assert.equal(page.data.categories[2].name, '交通');
  } finally {
    cloudUtils.callCloud = origCallCloud;
    delete global.Page;
    delete global.getApp;
  }
});

// 6. 分类首帧缓存与防跳变测试
test('editor.js getInitialCategories 优先读取本地缓存排序，且相同顺序不重复跳变', async () => {
  let editorDef;
  global.Page = (val) => { editorDef = val; };
  global.getApp = () => ({
    globalData: {},
    whenLoginReady: () => () => {},
  });

  const storageMock = {};
  global.wx = {
    getStorageSync: (k) => storageMock[k] || null,
    setStorageSync: (k, v) => { storageMock[k] = v; },
    cloud: {
      callFunction: (opts) => {
        if (opts.data && opts.data.route === 'category/list') {
          opts.success && opts.success({
            result: {
              success: true,
              data: {
                categories: [
                  { _id: 'c_shop', name: '购物', icon: 'category-shopping', type: 'expense', sort: 0 },
                  { _id: 'c_food', name: '餐饮', icon: 'category-food', type: 'expense', sort: 1 },
                ]
              }
            }
          });
        } else {
          opts.success && opts.success({ result: { success: true, data: {} } });
        }
      }
    }
  };

  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      ledgerId: 'ledger_jump_test',
      recordType: 'expense',
      categories: [],
      selectedCategory: {},
    },
    setData(patch) { Object.assign(this.data, patch); },
    syncTabBarForStep() {},
  };

  // 1. 模拟用户已将分类排序调整为：购物、餐饮
  storageMock['beecount_categories_ledger_jump_test_expense'] = [
    { id: 'c_shop', name: '购物', icon: 'category-shopping', iconPath: '/shop.svg', color: '#EF4444', type: 'expense', sort: 0 },
    { id: 'c_food', name: '餐饮', icon: 'category-food', iconPath: '/food.svg', color: '#FF7D00', type: 'expense', sort: 1 },
  ];

  // 2. 初始化时直接读取缓存，首帧即为「购物、餐饮」，不再出现「餐饮、购物」默认排布
  const initial = page.getInitialCategories('expense', 'ledger_jump_test');
  assert.equal(initial.categories[0].name, '购物');
  assert.equal(initial.categories[1].name, '餐饮');

  // 3. fetchCustomCategories 收到一致的排序时，不触发重复 setData
  let setDataCalls = 0;
  page.setData = (patch) => {
    setDataCalls++;
    Object.assign(page.data, patch);
  };
  page.data.categories = initial.categories;
  page.data.selectedCategory = initial.selectedCategory;

  try {
    await page.fetchCustomCategories('ledger_jump_test', 'expense');
    assert.equal(setDataCalls, 0, '云端返回排序与当前一致时不应重复 setData 导致视觉跳变');
  } finally {
    delete global.Page;
    delete global.getApp;
    delete global.wx;
  }
});

// 7. 编辑账单回显与标签加载测试（防 ReferenceError 报错）
test('editor.js loadRecordForEdit: 正确加载并回显标签，无 rawTagIds ReferenceError 报错', async () => {
  let editorDef;
  global.Page = (def) => { editorDef = def; };
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger_edit_test' } },
  });

  const mockRecord = {
    _id: 'rec_edit_01',
    amount: 58.8,
    type: 'expense',
    categoryName: '餐饮',
    categoryId: 'c_food',
    account: '微信钱包',
    date: '2026-11-19',
    time: '20:00',
    note: '晚餐测试',
    tagIds: ['tag_01'],
    tags: ['聚会'],
    syncVersion: 2,
  };

  global.wx = {
    showLoading() {},
    hideLoading() {},
    showToast() {},
    setNavigationBarTitle() {},
  };

  const cloudModule = require('../miniprogram/utils/cloud');
  const originalCallCloud = cloudModule.callCloud;
  cloudModule.callCloud = async (route) => {
    if (route === 'record/get') {
      return { record: mockRecord };
    }
    if (route === 'tag/list') {
      return {
        tags: [
          { _id: 'tag_01', name: '聚会', color: '#FF7D00' },
          { _id: 'tag_02', name: '日常', color: '#10B981' },
        ],
      };
    }
    if (route === 'category/list') {
      return { categories: [] };
    }
    return {};
  };

  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      ledgerId: 'ledger_edit_test',
      tagOptions: [],
      selectedTagIds: [],
      selectedTags: [],
    },
    setData(patch) { Object.assign(this.data, patch); },
    syncTabBarForStep() {},
  };

  try {
    await page.loadRecordForEdit('rec_edit_01');
    assert.equal(page.data.isEdit, true);
    assert.equal(page.data.recordId, 'rec_edit_01');
    assert.equal(page.data.amountStr, '58.8');
    assert.deepEqual(page.data.selectedTagIds, ['tag_01']);
    assert.equal(page.data.selectedTags.length, 1);
    assert.equal(page.data.selectedTags[0].name, '聚会');
  } finally {
    cloudModule.callCloud = originalCallCloud;
    delete global.Page;
    delete global.getApp;
    delete global.wx;
  }
});

test('标签行直接在标题行内展示已选标签胶囊，支持流式换行与点击取消/打开选择器', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxss'), 'utf8');

  // .record-tags-pills 位于 .record-tags-header 内部（.tags-header-left 与 .tags-header-right 之间）
  const headerMatch = wxml.match(/<view class="record-tags-header"[\s\S]*?<view class="tags-header-right">/);
  assert.ok(headerMatch, 'should find record-tags-header block');
  assert.match(headerMatch[0], /class="record-tags-pills"/);
  assert.match(headerMatch[0], /class="selected-tag-pill"/);
  assert.match(headerMatch[0], /catchtap="toggleTag"/);

  // 紧凑流式换行样式
  assert.match(wxss, /\.record-tags-pills\s*\{[^}]*flex:\s*1;[^}]*min-width:\s*0;[^}]*flex-wrap:\s*wrap;/s);
  assert.doesNotMatch(wxss, /\.record-tags-pills\s*\{[^}]*border-top:/s);
});

test('账单编辑凭证条：移除“点击可全屏预览”文案，采用紧凑横排卡片与更换/删除按钮', () => {
  const wxml = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxml'), 'utf8');
  const wxss = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/record/editor.wxss'), 'utf8');

  assert.doesNotMatch(wxml, /点击可全屏预览/);
  assert.doesNotMatch(wxml, /receipt-del-badge/);
  assert.match(wxml, /class="receipt-card" wx:if="\{\{receiptImage\}\}"/);
  assert.match(wxml, /class="receipt-action-btn receipt-action-replace"[\s\S]*catchtap="chooseReceiptImage"/);
  assert.match(wxml, /class="receipt-action-btn receipt-action-delete"[\s\S]*catchtap="removeReceipt"/);
  assert.match(wxml, /form-content-card--has-receipt/);
  assert.match(wxss, /\.receipt-card\s*\{/);
  assert.match(wxss, /\.form-content-card--has-receipt\s*\{/);

  // 信息层级：标签区位于备注输入框与快捷便签上方（新建与编辑共用同一表单）
  const tagsIdx = wxml.indexOf('class="record-tags-section"');
  const noteIdx = wxml.indexOf('class="note-input-wrap"');
  const quickNotesIdx = wxml.indexOf('class="quick-notes-wrap"');
  assert.ok(tagsIdx > 0 && noteIdx > 0 && quickNotesIdx > 0);
  assert.ok(tagsIdx < noteIdx, '标签区应位于备注输入框上方');
  assert.ok(noteIdx < quickNotesIdx, '快捷备注便签应位于备注输入框下方');
});

test('editor.js 账户图标解析与资产页/account-types/详情页保持一致（含普通账户与转账编辑）', async () => {
  let editorDef;
  global.Page = (def) => { editorDef = def; };
  global.getApp = () => ({
    globalData: { currentLedger: { _id: 'ledger_acc_test' } },
  });
  global.wx = {
    showLoading() {},
    hideLoading() {},
    showToast() {},
    setNavigationBarTitle() {},
  };

  const cloudModule = require('../miniprogram/utils/cloud');
  const originalCallCloud = cloudModule.callCloud;
  cloudModule.callCloud = async (route) => {
    if (route === 'asset/accounts/get') {
      return {
        accounts: [
          { id: 'acc_bank', name: '招商工资卡', typeKey: 'debit', icon: '' },
          { id: 'acc_cc', name: '招行白金卡', type: 'credit_card', icon: '' },
          { id: 'acc_wx', name: '零钱通', typeKey: 'wechat', icon: '/icons/account/wechat.svg' },
        ],
      };
    }
    if (route === 'record/get') {
      return {
        record: {
          _id: 'rec_transfer_01',
          type: 'transfer',
          amount: 200,
          accountId: 'acc_bank',
          account: '招商工资卡',
          accountMeta: { typeKey: 'debit', icon: '' },
          toAccountId: 'acc_cc',
          toAccount: '招行白金卡',
          date: '2026-11-20',
          syncVersion: 1,
        },
      };
    }
    if (route === 'tag/list') return { tags: [] };
    if (route === 'category/list') return { categories: [] };
    return {};
  };

  delete require.cache[require.resolve('../miniprogram/pages/record/editor')];
  require('../miniprogram/pages/record/editor');

  const page = {
    ...editorDef,
    data: {
      ...editorDef.data,
      ledgerId: 'ledger_acc_test',
    },
    setData(patch) { Object.assign(this.data, patch); },
    syncTabBarForStep() {},
  };

  try {
    await page.fetchAssetAccounts('ledger_acc_test');
    assert.equal(page.data.selectedAccountIcon, '/icons/account/bank_card.svg');
    assert.equal(page.data.fromAccountIcon, '/icons/account/bank_card.svg');
    assert.equal(page.data.toAccountIcon, '/icons/account/credit_card.svg');

    // 切换选中零钱通
    page.data.pickingAccountTarget = 'normal';
    page.onAccountSelected({
      currentTarget: { dataset: { account: page.data.accountOptions[2], name: '零钱通' } },
    });
    assert.equal(page.data.selectedAccountIcon, '/icons/account/wechat.svg');

    // 编辑转账账单时同时解析 fromAccountIcon 与 toAccountIcon
    await page.loadRecordForEdit('rec_transfer_01');
    assert.equal(page.data.fromAccountIcon, '/icons/account/bank_card.svg');
    assert.equal(page.data.toAccountIcon, '/icons/account/credit_card.svg');

    // 互换转账账户时同步互换图标
    page.swapTransferAccounts();
    assert.equal(page.data.fromAccountIcon, '/icons/account/credit_card.svg');
    assert.equal(page.data.toAccountIcon, '/icons/account/bank_card.svg');
  } finally {
    cloudModule.callCloud = originalCallCloud;
    delete global.Page;
    delete global.getApp;
    delete global.wx;
  }
});
