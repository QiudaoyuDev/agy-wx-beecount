// Run with: node --test tests/audit-and-part2-regression.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function loadWithMocks(relPath, mocks) {
  const fullPath = require.resolve(path.join(root, relPath));
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (mocks[request]) return mocks[request];
    for (const [key, val] of Object.entries(mocks)) {
      if (request.endsWith(key)) return val;
    }
    return origLoad.apply(this, arguments);
  };
  delete require.cache[fullPath];
  try {
    return require(fullPath);
  } finally {
    Module._load = origLoad;
  }
}

test('record-pager: addOneDayYMD 跨月跨年闰年与 fetchAllRecords 安全游标翻页', async () => {
  const { addOneDayYMD, fetchAllRecords } = require('../miniprogram/utils/record-pager');
  assert.equal(addOneDayYMD('2026-01-31'), '2026-02-01');
  assert.equal(addOneDayYMD('2024-02-28'), '2024-02-29');
  assert.equal(addOneDayYMD('2026-12-31'), '2027-01-01');

  const calls = [];
  const res = await fetchAllRecords(
    { ledgerId: 'l1', pageSize: 200 },
    {
      callCloud: async (route, payload) => {
        calls.push({ route, payload });
        assert.equal(route, 'record/list');
        assert.equal(payload.pageSize, 50);
        if (!payload.cursor) {
          return {
            records: Array.from({ length: 50 }, (_, i) => ({ _id: `r${i}` })),
            hasMore: true,
            nextCursor: { date: '2026-11-10', id: 'r49' },
            snapshotRevision: 9,
          };
        }
        assert.equal(payload.expectedRevision, 9);
        return {
          records: [{ _id: 'r50' }, { _id: 'r51' }],
          hasMore: false,
          nextCursor: null,
          snapshotRevision: 9,
        };
      },
    }
  );
  assert.equal(calls.length, 2);
  assert.equal(res.records.length, 52);
});

test('export.js & search.js: 全量导出字段映射与搜索 onShow revision 门禁', async () => {
  const exportSrc = read('miniprogram/pkg-settings/data/export.js');
  assert.match(exportSrc, /fetchAllRecords/);
  assert.match(exportSrc, /r\.note \|\| r\.remark/);
  assert.match(exportSrc, /r\.memberName/);
  assert.match(exportSrc, /toAccount/);

  const searchSrc = read('miniprogram/pkg-record/record/search.js');
  assert.match(searchSrc, /_loadedDashboardRevision/);
  assert.match(searchSrc, /currentRev !== this\._loadedDashboardRevision/);
  assert.match(searchSrc, /totalExpense:\s*res\.summary\.expense/);
  assert.match(searchSrc, /addOneDayYMD/);
});

test('index.js: 首屏仅单发 record/list 并读取 ledger.showBudgetOnHome，删除传入 syncVersion', async () => {
  const indexSrc = read('miniprogram/pages/index/index.js');
  assert.doesNotMatch(indexSrc, /callCloud\(\s*["']ledger\/dashboard\/get["']/);
  assert.match(indexSrc, /ledgerMeta\.showBudgetOnHome/);
  assert.match(indexSrc, /callCloud\("record\/delete", \{ recordId: record\.id, syncVersion: record\.syncVersion \}/);
});

test('mine.js & auth.handler.js: 使用轻量 user/stats/get 且 userNo 升级为 6 位', async () => {
  const mineSrc = read('miniprogram/pages/mine/mine.js');
  assert.match(mineSrc, /callCloud\("user\/stats\/get"/);
  assert.doesNotMatch(mineSrc, /callCloud\("auth\/login"/);

  const indexSrc = read('cloudfunctions/yueji/index.js');
  assert.match(indexSrc, /"user\/stats\/get":\s*wrap\(authHandler\.getUserStatsProfile\)/);

  const authHandler = loadWithMocks('cloudfunctions/yueji/handlers/auth.handler.js', {
    '../shared/helpers': {
      db: {
        collection: (name) => ({
          where: () => ({
            limit: () => ({ get: async () => ({ data: [] }) }),
            count: async () => ({ total: name === 'records' ? 12 : 2 }),
          }),
        }),
      },
      _: { or: (v) => v },
      ok: (d) => ({ success: true, data: d }),
      now: () => 1000,
      getUser: async () => ({ _id: 'u_doc', openid: 'o1', userNo: 123456, currentLedgerId: 'l1' }),
      getLedgerById: async () => ({ _id: 'l1', ownerOpenid: 'o1', deletionState: 'active' }),
      getLedgerRole: () => 'owner',
      listLedgersForUser: async () => [],
      defaultAvatarUrl: '/images/logo_216.png',
      ensureCollections: async () => {
        throw new Error('getUserStatsProfile should not call ensureCollections');
      },
    },
    '../validators/schemas': { assertOpenid() {}, assertProfileInput: (p) => p },
  });

  const userNo = await authHandler.generateUniqueUserNo();
  assert.ok(userNo >= 100000 && userNo <= 999999);
  assert.equal(authHandler.isPlaceholderName('小家成员#123456'), true);

  const statsRes = await authHandler.getUserStatsProfile('o1');
  assert.equal(statsRes.success, true);
  assert.deepEqual(statsRes.data.stats, { recordCount: 12, ledgerCount: 2 });
});

test('helpers.js: ensureCollections 并行去重且权限断言复用 ledger-access.js', async () => {
  let active = 0;
  let maxConcurrent = 0;
  const mockDb = {
    createCollection: async () => {
      active += 1;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 10));
      active -= 1;
    },
    command: { aggregate: {} },
  };
  const helpers = loadWithMocks('cloudfunctions/yueji/shared/helpers.js', {
    'wx-server-sdk': { init() {}, database: () => mockDb, DYNAMIC_CURRENT_ENV: 'env' },
  });
  await Promise.all([helpers.ensureCollections(), helpers.ensureCollections()]);
  assert.ok(maxConcurrent > 1, 'ensureCollections should run concurrently');
  assert.throws(() => helpers.assertReadable('none'), /NO_LEDGER_ACCESS/);
  assert.throws(() => helpers.assertWritable('readonly'), /READONLY_LEDGER/);
  assert.throws(() => helpers.assertOwner('member'), /ONLY_OWNER_ALLOWED/);
  assert.doesNotThrow(() => helpers.assertOwner('owner'));
});

test('category-tree.js: createDefaultCategories 分批并发创建全量 41 个默认分类', async () => {
  const inserted = [];
  const tree = loadWithMocks('cloudfunctions/yueji/handlers/category-tree.js', {
    '../shared/helpers': {
      db: {},
      now: () => 12345,
    },
  });
  const tx = {
    collection: () => ({
      add: async ({ data }) => {
        inserted.push(data);
        return { _id: `c_${inserted.length}` };
      },
    }),
  };
  await tree.createDefaultCategories('l1', 'u1', tx);
  assert.equal(inserted.length, 41);
  assert.equal(inserted[0].ledgerId, 'l1');
});

test('record.handler.js: listRecords 返回 showBudgetOnHome，resolveRecordTags 批量查询，事务外不重复校验', async () => {
  const recordSrc = read('cloudfunctions/yueji/handlers/record.handler.js');
  assert.match(recordSrc, /showBudgetOnHome:\s*ledger\.showBudgetOnHome !== false/);
  assert.match(recordSrc, /_id:\s*_\.in\(ids\)/);
  // createRecord and updateRecord should only call resolveRecordCategory / resolveRecordTags inside db.runTransaction
  const createFn = recordSrc.slice(recordSrc.indexOf('async function createRecord'), recordSrc.indexOf('async function listRecords'));
  assert.equal((createFn.match(/resolveRecordCategory\(/g) || []).length, 1);
  assert.equal((createFn.match(/resolveRecordTags\(/g) || []).length, 1);
});

test('analysis.handler.js: 支持 aggregatePeriodTotals 聚合管道并兼容回退 + calendarDays 排除转账', async () => {
  // 1) Aggregation pipeline path
  let recordScanCalls = 0;
  const aggDb = {
    collection: () => ({
      aggregate: () => ({
        match() { return this; },
        group() { return this; },
        async end() {
          return {
            list: [
              { _id: { period: '2026-10', type: 'expense' }, total: 2500 },
              { _id: { period: '2026-11', type: 'income' }, total: 10000 },
              { _id: { period: '2026-11', type: 'expense' }, total: 4000 },
            ],
          };
        },
      }),
      where: () => ({
        field() { return this; },
        orderBy() { return this; },
        skip() { return this; },
        limit() { return this; },
        async get() {
          recordScanCalls += 1;
          return { data: [] };
        },
      }),
    }),
  };
  const aggHandler = loadWithMocks('cloudfunctions/yueji/handlers/analysis.handler.js', {
    '../shared/helpers': {
      db: aggDb,
      _: { gte: (s) => ({ and: (e) => ({ s, e }) }), lt: (e) => e, in: (v) => v },
      $: { substr: (a) => a, sum: (a) => a, floor: (a) => a, add: (a) => a, multiply: (a) => a },
      ok: (d) => ({ success: true, data: d }),
      getLedgerForUser: async () => ({ _id: 'l1', type: 'personal', syncRevision: 1 }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      getUsersByOpenids: async () => ({}),
      getCurrentMonthRange: () => ({ year: 2026, month: 11, day: 10, start: '2026-11-01', end: '2026-12-01' }),
      makeDateText: (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      addMonth: (y, m, d) => {
        const dt = new Date(Date.UTC(y, m - 1 + d, 1));
        return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
      },
    },
  });
  const monthRes = await aggHandler.getAnalysis('u1', { ledgerId: 'l1', mode: 'month', anchor: '2026-11', analysisView: true });
  assert.equal(monthRes.data.recentMonths.length, 6);
  assert.deepEqual(monthRes.data.recentMonths[4], { key: '2026-10', label: '10月', income: 0, expense: 25 });
  assert.deepEqual(monthRes.data.recentMonths[5], { key: '2026-11', label: '11月', income: 100, expense: 40 });
  // Only current month + previous month scanned (2 calls), not 6-month scan
  assert.equal(recordScanCalls, 2);

  // 2) Fallback calendarDays transfer exclusion
  const rows = [
    { _id: '1', ledgerId: 'l1', date: '2026-11-10', type: 'income', amount: 100 },
    { _id: '2', ledgerId: 'l1', date: '2026-11-10', type: 'expense', amount: 40 },
    { _id: '3', ledgerId: 'l1', date: '2026-11-10', type: 'transfer', amount: 999 },
  ];
  const fallbackHandler = loadWithMocks('cloudfunctions/yueji/handlers/analysis.handler.js', {
    '../shared/helpers': {
      db: {
        collection: (name) => ({
          where: (q) => ({
            field() { return this; },
            orderBy() { return this; },
            skip() { return this; },
            limit() { return this; },
            async get() {
              if (name !== 'records') return { data: [] };
              return { data: rows.filter((r) => r.ledgerId === q.ledgerId) };
            },
          }),
        }),
      },
      _: { gte: (s) => ({ and: (e) => ({ start: s, end: e.end }) }), lt: (e) => ({ end: e }), in: (v) => v },
      $: {},
      ok: (d) => ({ success: true, data: d }),
      getLedgerForUser: async () => ({ _id: 'l1', type: 'personal', syncRevision: 1 }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      getUsersByOpenids: async () => ({}),
      getCurrentMonthRange: () => ({ year: 2026, month: 11, day: 10, start: '2026-11-01', end: '2026-12-01' }),
      makeDateText: (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      addMonth: (y, m, d) => ({ year: y, month: m + d }),
    },
  });
  const calRes = await fallbackHandler.getAnalysis('u1', { ledgerId: 'l1', mode: 'calendar', anchor: '2026-11' });
  assert.deepEqual(calRes.data.calendarDays, [
    { date: '2026-11-10', income: 100, expense: 40, recordCount: 2 },
  ]);
});

test('tag.handler.js, schemas.js, ledger.handler.js: 全量标签分页、附件校验与删除账本清理 tags', async () => {
  const { assertRecordPayload } = require('../cloudfunctions/yueji/validators/schemas');
  assert.throws(() => assertRecordPayload({ amount: 10, type: 'expense', attachmentUrl: 'https://evil.com/a.jpg' }), { code: 'INVALID_ATTACHMENT_URL' });
  assert.doesNotThrow(() => assertRecordPayload({ amount: 10, type: 'expense', attachmentUrl: 'cloud://env/a.jpg', note: '正常备注' }));
  assert.throws(() => assertRecordPayload({ amount: 10, type: 'expense', note: 'a'.repeat(201) }), { code: 'INVALID_RECORD_NOTE' });

  const ledgerSrc = read('cloudfunctions/yueji/handlers/ledger.handler.js');
  assert.match(ledgerSrc, /operation\.stage === "tags"[\s\S]*deleteByQuery\("tags", \{ ledgerId \}\)/);
  assert.match(ledgerSrc, /deletionState !== "deleting"/);

  const deletedIds = [];
  const allRecords = [
    ...Array.from({ length: 1100 }, (_, i) => ({
      _id: `r_${String(i).padStart(4, '0')}`,
      ledgerId: 'l1',
      tagIds: i === 0 ? ['tag_used_early'] : [],
    })),
    { _id: 'r_9999', ledgerId: 'l1', tagIds: ['tag_used_late'] },
  ];
  const tagHandler = loadWithMocks('cloudfunctions/yueji/handlers/tag.handler.js', {
    '../shared/helpers': {
      db: {
        collection: (name) => ({
          doc: (id) => ({
            async get() {
              if (id === 'bad_throw') throw new Error('DB_DOC_ERR');
              return { data: null };
            },
            async update({ data }) {
              if (name === 'tags' && data.status === 'deleted') deletedIds.push(id);
            },
          }),
          where: (query) => {
            const state = { skipN: 0, limitN: 100 };
            return {
              field() { return this; },
              orderBy() { return this; },
              skip(n) { state.skipN = n; return this; },
              limit(n) { state.limitN = n; return this; },
              async get() {
                if (name === 'tags') {
                  return {
                    data: [
                      { _id: 'tag_used_early', ledgerId: 'l1', name: '早用', status: 'active' },
                      { _id: 'tag_used_late', ledgerId: 'l1', name: '第1101条使用', status: 'active' },
                      { _id: 'tag_unused', ledgerId: 'l1', name: '真未用', status: 'active' },
                    ],
                  };
                }
                const filtered = query._id && query._id.__gt
                  ? allRecords.filter((r) => r._id > query._id.__gt)
                  : allRecords;
                return { data: filtered.slice(state.skipN, state.skipN + state.limitN) };
              },
            };
          },
        }),
      },
      _: { gt: (v) => ({ __gt: v }), in: (v) => ({ v }) },
      ok: (d) => ({ success: true, data: d }),
      now: () => 1000,
      getLedgerForUser: async () => ({ _id: 'l1', ownerOpenid: 'u1', deletionState: 'active' }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      bumpLedgerSyncRevision: async () => {},
    },
    '../shared/ledger-state': require('../cloudfunctions/yueji/shared/ledger-state'),
  });
  const clearRes = await tagHandler.clearUnusedTags('u1', { ledgerId: 'l1' });
  assert.equal(clearRes.data.cleared, 1);
  assert.deepEqual(deletedIds, ['tag_unused']);
  await assert.rejects(() => tagHandler.saveTag('u1', { ledgerId: 'l1', tagId: 'bad_throw', name: '测试', color: '#FF5722' }), { code: 'TAG_NOT_FOUND' });
});

test('UI 与深色架构契约：零 wx.showModal、统一 bee-confirm/bee-action-sheet、去 Slop 与 WXML 语法守卫', () => {
  const walk = (dir, ext) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full, ext));
      else if (entry.name.endsWith(ext)) out.push(full);
    }
    return out;
  };

  const jsFiles = walk(path.join(root, 'miniprogram'), '.js');
  for (const f of jsFiles) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /wx\.showModal\s*\(/, `${path.relative(root, f)} 不应再调用 wx.showModal`);
  }

  const wxmlFiles = walk(path.join(root, 'miniprogram'), '.wxml');
  for (const f of wxmlFiles) {
    const content = fs.readFileSync(f, 'utf8');
    const matches = content.match(/\{\{[\s\S]*?\}\}/g) || [];
    for (const expr of matches) {
      assert.doesNotMatch(expr, /\\'|\\"|\\/, `${path.relative(root, f)} 包含非法反斜杠: ${expr}`);
    }
    if (content.includes('theme-dark')) {
      assert.match(content, /\{\{(?:darkMode|dark) \? 'theme-dark' : ''\}\}/);
    }
  }

  const editorWxml = read('miniprogram/pages/record/editor.wxml');
  const editorWxss = read('miniprogram/pages/record/editor.wxss');
  assert.match(editorWxml, /<view class="editor-top-bar" wx:if="\{\{!isEdit \|\| isTabPage\}\}">/);
  assert.match(editorWxml, /class="edit-type-tag"/);
  assert.doesNotMatch(editorWxml, /class="editor-page safe-bottom/);
  assert.match(editorWxss, /\.bottom-input-dock\s*\{[^}]*background:\s*var\(--bee-canvas,\s*#F5F6F7\)/);
  assert.match(editorWxss, /\.theme-dark\s+\.key-btn-func/);
  assert.match(editorWxml, /wx:if="\{\{isTabPage && \(isEdit \|\| entryStep === 'form' \|\| categoryReturnToForm\)\}\}" class="nav-back-btn"/);
  assert.match(editorWxml, /<view wx:else class="nav-more-spacer"/);
  assert.match(editorWxss, /\.nav-more-spacer\s*\{[^}]*width:\s*88rpx;/);
  assert.match(editorWxml, /<bee-confirm[\s\S]*visible="\{\{showAbandonModal\}\}"/);

  const indexWxml = read('miniprogram/pages/index/index.wxml');
  assert.match(indexWxml, /<bee-confirm[\s\S]*visible="\{\{showDeleteModal\}\}"/);

  const accountWxml = read('miniprogram/pages/account/account.wxml');
  assert.match(accountWxml, /text-liability-warn/);
  assert.doesNotMatch(accountWxml, /wx:if="\{\{showModal\}\}"/);
  assert.match(accountWxml, /visible="\{\{showAccountNoticeConfirm\}\}"/);

  const sheetJs = read('miniprogram/components/bee-action-sheet/index.js');
  const sheetWxml = read('miniprogram/components/bee-action-sheet/index.wxml');
  assert.match(sheetJs, /useSlot:/);
  assert.match(sheetJs, /keyboardHeight:/);
  assert.match(sheetWxml, /wx:if="\{\{useSlot\}\}"/);

  const annualWxml = read('miniprogram/pkg-report/report/annual_report.wxml');
  assert.doesNotMatch(annualWxml, /🔖|🏷️|💰|🚩/);

  const tabWxml = read('miniprogram/custom-tab-bar/index.wxml');
  const tabWxss = read('miniprogram/custom-tab-bar/index.wxss');
  assert.doesNotMatch(tabWxml, /✧|tab-constellation/);
  assert.doesNotMatch(tabWxss, /tab-cake-flicker/);

  const accountWxss = read('miniprogram/pages/account/account.wxss');
  assert.match(accountWxss, /\.type-group-chevron\s*\{[^}]*width:\s*28rpx;[^}]*height:\s*28rpx;/);
  assert.match(accountWxss, /\.type-group-expanded\s*\{[^}]*transform:\s*rotate\(90deg\);/);
});

test('record-editor-core: 分包栈页自定义导航栏与 <page-container> + <bee-confirm> 统一返回拦截', async () => {
  const pkgEditorJson = JSON.parse(read('miniprogram/pkg-record/record/editor.json'));
  assert.equal(pkgEditorJson.navigationStyle, 'custom');

  const editorCoreSrc = read('miniprogram/utils/record-editor-core.js');
  assert.doesNotMatch(editorCoreSrc, /wx\.enableAlertBeforeUnload/);
  assert.doesNotMatch(editorCoreSrc, /wx\.disableAlertBeforeUnload/);

  const editorWxml = read('miniprogram/pages/record/editor.wxml');
  assert.match(editorWxml, /class="editor-custom-nav[\s\S]*?bindtap="handleBack"/);
  assert.match(editorWxml, /<page-container[\s\S]*?show="\{\{backGuardActive\}\}"[\s\S]*?bind:beforeleave="onBeforePageContainerLeave"[\s\S]*?bind:afterleave="onAfterPageContainerLeave"/);
  assert.match(editorWxml, /<bee-confirm[\s\S]*?visible="\{\{showAbandonModal\}\}"[\s\S]*?variant="danger"[\s\S]*?icon="\/icons\/ui\/TriangleAlert\.svg"/);

  const { createRecordEditorPage } = require('../miniprogram/utils/record-editor-core');
  let navigateBackCalls = 0;
  const origWx = global.wx;
  const origGetCurrentPages = global.getCurrentPages;
  global.getCurrentPages = () => [{ route: 'pages/index/index' }, { route: 'pkg-record/record/editor' }];
  global.wx = {
    navigateBack(opts = {}) {
      navigateBackCalls += 1;
      if (typeof opts.success === 'function') opts.success();
    },
    getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 390 }),
    getMenuButtonBoundingClientRect: () => ({ top: 50, height: 32, left: 290 }),
  };

  try {
    const pageDef = createRecordEditorPage({
      isTabPage: false,
      getAppFn: () => ({ globalData: { currentLedger: { _id: 'l1', name: '默认账本' } } }),
      cloud: { callCloud: async () => ({}) },
      icons: {
        getCategories: () => [{ id: 'c1', name: '餐饮', icon: '餐饮', iconPath: '/icons/cat/food.svg', colorFamily: 'orange' }],
        getCategoryIcon: () => '/icons/cat/food.svg',
      },
      format: { formatDate: () => '2026-12-08', formatRelativeDate: () => '今天' },
      accountTypes: { normalizeAccountType: (t) => t, isLiabilityType: () => false },
    });

    const page = {
      ...pageDef,
      data: JSON.parse(JSON.stringify(pageDef.data)),
      setData(patch) {
        Object.assign(this.data, patch);
      },
    };

    // 1. 干净态：backGuardActive 为 false，handleBack 直接退栈且不弹窗
    page.initLayoutMetrics();
    assert.equal(page.data.statusBarHeight, 44);
    assert.equal(page.data.navBarContentHeight, 44);
    assert.equal(page.data.navTotalHeight, 88);
    assert.equal(page.data.backGuardActive, false);

    page.handleBack();
    assert.equal(page.data.showAbandonModal, false);
    assert.equal(navigateBackCalls, 1);

    // 2. 脏草稿：点击返回按钮 -> 放弃离开 -> 等待 page-container afterleave 后再退栈
    page._leaving = false;
    page.data.amountStr = '25.5';
    page.syncBackGuard();
    assert.equal(page.data.backGuardActive, true);

    page.handleBack();
    assert.equal(page.data.showAbandonModal, true);
    assert.equal(navigateBackCalls, 1);

    page.onConfirmAbandon();
    assert.equal(page.data.showAbandonModal, false);
    assert.equal(page.data.backGuardActive, false);
    // 同步时刻 <page-container> 尚未触发 afterleave，不能抢跑 navigateBack
    assert.equal(navigateBackCalls, 1);
    page.onAfterPageContainerLeave();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(navigateBackCalls, 2);

    // 3. 脏草稿：点击返回 -> 取消后延时重布防
    page._leaving = false;
    page.syncBackGuard();
    assert.equal(page.data.backGuardActive, true);
    page.handleBack();
    assert.equal(page.data.showAbandonModal, true);
    page.onCancelAbandon();
    assert.equal(page.data.showAbandonModal, false);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(page.data.backGuardActive, true);

    // 4. 系统返回手势触发 onBeforePageContainerLeave + onAfterPageContainerLeave -> 确认放弃立即退栈
    page.onBeforePageContainerLeave();
    assert.equal(page.data.backGuardActive, false);
    assert.equal(page.data.showAbandonModal, true);
    page.onAfterPageContainerLeave();

    page.onConfirmAbandon();
    assert.equal(page.data.showAbandonModal, false);
    assert.equal(page.data.backGuardActive, false);
    assert.equal(navigateBackCalls, 3);

    // 5. onHide / onUnload 正确关闭 backGuardActive 并清理定时器
    page._leaving = false;
    page.scheduleRearmBackGuard();
    page.data.backGuardActive = true;
    page.onHide();
    assert.equal(page.data.backGuardActive, false);
    assert.equal(page._rearmBackGuardTimer, null);

    page.scheduleRearmBackGuard();
    page.data.backGuardActive = true;
    page.onUnload();
    assert.equal(page.data.backGuardActive, false);
    assert.equal(page._rearmBackGuardTimer, null);
  } finally {
    global.wx = origWx;
    global.getCurrentPages = origGetCurrentPages;
  }
});

test('category.handler.js & category.js: 分类重排仅增量更新且无变动直接返回，前端 400ms 防抖单飞队列', async () => {
  const updatedDocs = [];
  let ledgerBumps = 0;
  let txUsed = false;
  const rows = [
    { _id: 'c1', ledgerId: 'l1', type: 'expense', sort: 0, isOther: false },
    { _id: 'c2', ledgerId: 'l1', type: 'expense', sort: 1, isOther: false },
    { _id: 'c3', ledgerId: 'l1', type: 'expense', sort: 2, isOther: false },
  ];
  const handler = loadWithMocks('cloudfunctions/yueji/handlers/category.handler.js', {
    '../shared/helpers': {
      db: {
        runTransaction: async () => { txUsed = true; },
        collection: (name) => ({
          where: () => ({ limit: () => ({ get: async () => ({ data: rows }) }) }),
          doc: (id) => ({
            update: async ({ data }) => {
              if (name === 'categories') updatedDocs.push({ id, sort: data.sort });
              if (name === 'ledgers') ledgerBumps += 1;
            },
          }),
        }),
      },
      _: { in: (v) => v, inc: (n) => n },
      ok: (d) => ({ success: true, data: d }),
      now: () => 1000,
      getLedgerForUser: async () => ({ _id: 'l1', ownerOpenid: 'u1', deletionState: 'active', syncRevision: 3 }),
      getLedgerRole: () => 'owner',
      assertReadable() {},
      assertLedgerId() {},
      getOperation: async () => null,
      saveOperation: async () => {},
      getCategoryById: async () => null,
    },
    '../shared/ledger-state': require('../cloudfunctions/yueji/shared/ledger-state'),
    '../validators/schemas': { assertCategoryInput: (p) => p },
  });

  // Unchanged order -> 0 updates
  const sameRes = await handler.reorderCategories('u1', {
    ledgerId: 'l1',
    items: [{ categoryId: 'c1', sortOrder: 0 }, { categoryId: 'c2', sortOrder: 1 }, { categoryId: 'c3', sortOrder: 2 }],
  });
  assert.equal(sameRes.data.updated, 0);
  assert.equal(updatedDocs.length, 0);

  // Swap c1 and c2 -> only 2 updates, no runTransaction
  const moveRes = await handler.reorderCategories('u1', {
    ledgerId: 'l1',
    items: [{ categoryId: 'c1', sortOrder: 1 }, { categoryId: 'c2', sortOrder: 0 }, { categoryId: 'c3', sortOrder: 2 }],
  });
  assert.equal(txUsed, false);
  assert.equal(moveRes.data.updated, 2);
  assert.deepEqual(updatedDocs, [{ id: 'c1', sort: 1 }, { id: 'c2', sort: 0 }]);
  assert.equal(ledgerBumps, 1);

  const catJs = read('miniprogram/pkg-settings/category/category.js');
  assert.match(catJs, /flushPendingReorderSync/);
  assert.match(catJs, /_reorderInFlight/);
});

test('记账入口方案 A: TabBar + 号与首页/资产/日历入口统一 wx.navigateTo 压栈 pkg-record/record/editor 且 4 个主 Tab 全预加载', () => {
  const tabJs = read('miniprogram/custom-tab-bar/index.js');
  const indexJs = read('miniprogram/pages/index/index.js');
  const accountJs = read('miniprogram/pages/account/account.js');
  const calendarJs = read('miniprogram/pkg-record/calendar/calendar.js');
  assert.match(tabJs, /url:\s*'\/pkg-record\/record\/editor'/);
  assert.match(indexJs, /url:\s*"\/pkg-record\/record\/editor"/);
  assert.match(accountJs, /url:\s*'\/pkg-record\/record\/editor'/);
  assert.match(calendarJs, /url:\s*'\/pkg-record\/record\/editor'/);

  const appJson = JSON.parse(read('miniprogram/app.json'));
  const preload = appJson.preloadRule || {};
  for (const page of ['pages/index/index', 'pages/analytics/analytics', 'pages/account/account', 'pages/mine/mine']) {
    assert.ok(preload[page] && Array.isArray(preload[page].packages) && preload[page].packages.includes('pkg-record'), `${page} 应预加载 pkg-record`);
  }
});
