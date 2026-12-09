const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/record.handler');

function createRecordHandlerHarness({
  role = 'owner',
  ledger = {},
  categories = {},
  accounts = {},
  failOnRecord = 0,
} = {}) {
  const addedRecords = [];
  const receipts = new Map();
  let ledgerUpdates = 0;
  let userUpdates = 0;

  const baseLedger = {
    _id: 'ledger-1',
    ownerOpenid: 'user-1',
    memberOpenids: [],
    viewerOpenids: [],
    type: 'personal',
    syncRevision: 10,
    assetRevision: 5,
    ...ledger,
  };

  const makeTx = () => ({
    collection(name) {
      if (name === 'ledgers') {
        return {
          doc(id) {
            return {
              async get() {
                assert.equal(id, baseLedger._id);
                return { data: { ...baseLedger } };
              },
              async update() {
                ledgerUpdates += 1;
              },
            };
          },
        };
      }
      if (name === 'categories') {
        return {
          doc(id) {
            return {
              async get() {
                return { data: categories[id] || null };
              },
            };
          },
        };
      }
      if (name === 'tags') {
        return {
          doc() {
            return { async get() { return { data: null }; } };
          },
        };
      }
      if (name === 'ledgerOperations') {
        return {
          doc(id) {
            return {
              async get() { return { data: receipts.get(id) }; },
              async set({ data }) { receipts.set(id, data); },
            };
          },
        };
      }
      if (name === 'records') {
        return {
          async add({ data }) {
            if (addedRecords.length + 1 === failOnRecord) throw new Error('test-write-failure');
            const id = `rec_${addedRecords.length + 1}`;
            addedRecords.push({ _id: id, ...data });
            return { _id: id };
          },
        };
      }
      if (name === 'users') {
        return {
          doc() {
            return {
              async update() {
                userUpdates += 1;
              },
            };
          },
        };
      }
      throw new Error(`Unexpected collection in tx: ${name}`);
    },
  });

  let transactionTail = Promise.resolve();
  const db = {
    runTransaction(fn) {
      const result = transactionTail.then(async () => {
        const before = { records: addedRecords.length, ledgerUpdates, userUpdates, receipts: new Map(receipts) };
        try {
          return await fn(makeTx());
        } catch (error) {
          addedRecords.length = before.records;
          ledgerUpdates = before.ledgerUpdates;
          userUpdates = before.userUpdates;
          receipts.clear();
          before.receipts.forEach((value, key) => receipts.set(key, value));
          throw error;
        }
      });
      transactionTail = result.catch(() => {});
      return result;
    },
  };

  const mocks = {
    'wx-server-sdk': {},
    '../import-source': { parseSourceTable: () => [] },
    '../family.helpers': { normalizeFamilyAttribution: () => '' },
    '../shared/helpers': {
      db,
      _: { inc: (n) => ({ $inc: n }), in: (arr) => ({ $in: arr }) },
      $: {},
      ok: (data) => ({ success: true, data }),
      fail: (message, code) => ({ success: false, code, message }),
      now: () => 1700000000000,
      getUser: async (openid) => ({ _id: `u_${openid}`, openid }),
      getLedgerForUser: async () => ({ ...baseLedger }),
      getUsersByOpenids: async () => ({}),
      resolveUsersAvatarUrls: async (x) => x,
      getLedgerRole: () => role,
      getRoleText: (r) => r,
      assertReadable: () => {},
      assertWritable: (r) => {
        if (r === 'readonly') {
          const err = new Error('READONLY_LEDGER');
          err.code = 'READONLY_LEDGER';
          throw err;
        }
      },
      defaultAvatarUrl: '',
      SCHEMA_VERSION: 2,
      defaultPaymentAccounts: [],
      getRecordById: async () => null,
      getCategoryById: async (id) => categories[id] || null,
    },
    '../shared/ledger-state': {
      assertLedgerActive: () => {},
      assertNoAccountMigration: (l) => {
        if (l.accountMigrationState) {
          const err = new Error('ACCOUNT_MIGRATION_IN_PROGRESS');
          err.code = 'ACCOUNT_MIGRATION_IN_PROGRESS';
          throw err;
        }
      },
    },
    '../shared/asset-accounts': {
      getAccountForLedger: async (_tx, _l, _openid, accountId) => (accountId ? accounts[accountId] || null : null),
      accountCanBeUsed: (acc) => Boolean(acc && acc.status !== 'deleted'),
      normalizeAccountScope: (s) => s || 'personal',
    },
  };

  const original = Module._load;
  delete require.cache[handlerPath];
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === handlerPath && mocks[request]) {
      return mocks[request];
    }
    return original.call(this, request, parent, isMain);
  };
  try {
    return {
      handler: require(handlerPath),
      addedRecords,
      getStats: () => ({ ledgerUpdates, userUpdates }),
    };
  } finally {
    Module._load = original;
    delete require.cache[handlerPath];
  }
}

test('cloudfunctions/yueji/index.js 已注册 record/batch-create 路由', () => {
  const indexSrc = fs.readFileSync(path.resolve(__dirname, '../cloudfunctions/yueji/index.js'), 'utf8');
  assert.match(indexSrc, /"record\/batch-create":\s*wrap\(recordHandler\.batchCreateRecords\)/);
});

test('batchCreateRecords 单事务批量写入并只递增一次账本与用户版本', async () => {
  const harness = createRecordHandlerHarness({
    categories: {
      cat_food: { _id: 'cat_food', ledgerId: 'ledger-1', type: 'expense', name: '餐饮', icon: 'category-food' },
      cat_salary: { _id: 'cat_salary', ledgerId: 'ledger-1', type: 'income', name: '工资', icon: 'category-salary' },
    },
    accounts: {
      acc_wx: { id: 'acc_wx', name: '微信支付', scope: 'personal', ownerOpenid: 'user-1', status: 'active' },
    },
  });

  const res = await harness.handler.batchCreateRecords('user-1', {
    ledgerId: 'ledger-1',
    records: [
      { type: 'expense', amount: 28.5, categoryId: 'cat_food', accountId: 'acc_wx', date: '2026-11-30', note: '牛肉面' },
      { type: 'income', amount: 8500, categoryId: 'cat_salary', accountId: 'acc_wx', date: '2026-11-30', note: '发薪' },
    ],
  });

  assert.equal(res.success, true);
  assert.equal(res.data.count, 2);
  assert.equal(harness.addedRecords.length, 2);
  assert.equal(harness.addedRecords[0].categoryName, '餐饮');
  assert.equal(harness.addedRecords[1].categoryName, '工资');
  assert.deepEqual(harness.getStats(), { ledgerUpdates: 1, userUpdates: 1 });
});

test('batchCreateRecords 拒绝空数组、超上限、只读角色与迁移锁', async () => {
  const harness = createRecordHandlerHarness();
  await assert.rejects(
    () => harness.handler.batchCreateRecords('user-1', { ledgerId: 'ledger-1', records: [] }),
    (err) => err.code === 'INVALID_BATCH_RECORDS'
  );

  const tooMany = Array.from({ length: 31 }, () => ({ type: 'expense', amount: 1 }));
  await assert.rejects(
    () => harness.handler.batchCreateRecords('user-1', { ledgerId: 'ledger-1', records: tooMany }),
    (err) => err.code === 'INVALID_BATCH_RECORDS'
  );

  const readonlyHarness = createRecordHandlerHarness({ role: 'readonly' });
  await assert.rejects(
    () => readonlyHarness.handler.batchCreateRecords('user-1', {
      ledgerId: 'ledger-1',
      records: [{ type: 'expense', amount: 12 }],
    }),
    (err) => err.code === 'READONLY_LEDGER'
  );

  const migratingHarness = createRecordHandlerHarness({ ledger: { categoryDeletionId: 'del-1' } });
  await assert.rejects(
    () => migratingHarness.handler.batchCreateRecords('user-1', {
      ledgerId: 'ledger-1',
      records: [{ type: 'expense', amount: 12 }],
    }),
    (err) => err.code === 'CATEGORY_DELETION_IN_PROGRESS'
  );
});

test('batchCreateRecordsV2 同键返回原回执，同键异载荷冲突', async () => {
  const { handler, addedRecords, getStats } = createRecordHandlerHarness();
  const data = {
    ledgerId: 'ledger-1',
    operationId: 'batch-retry-test-001',
    records: [{ type: 'expense', amount: 40, date: '2020-12-01', note: '午饭' }],
  };
  const outcomes = await Promise.all([
    handler.batchCreateRecordsV2('user-1', data),
    handler.batchCreateRecordsV2('user-1', data),
  ]);
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.equal(outcomes[0].data.status, 'committed');
  assert.equal(outcomes[0].data.operationId, data.operationId);
  assert.equal(addedRecords.length, 1);
  assert.equal(getStats().ledgerUpdates, 1);
  await assert.rejects(() => handler.batchCreateRecordsV2('user-1', {
    ...data, records: [{ ...data.records[0], amount: 41 }],
  }), { code: 'BATCH_OPERATION_CONFLICT' });
});

test('batchCreateRecordsV2 任一条引用不合法时整批零写，重试复用拒绝回执', async () => {
  const { handler, addedRecords, getStats } = createRecordHandlerHarness();
  const data = {
    ledgerId: 'ledger-1',
    operationId: 'batch-rejected-test-002',
    records: [
      { type: 'expense', amount: 12, date: '2020-12-01' },
      { type: 'expense', amount: 28, date: '2020-12-01', accountId: 'missing', accountScope: 'personal' },
    ],
  };
  const res = await handler.batchCreateRecordsV2('user-1', data);
  assert.deepEqual(res.data, {
    status: 'rejected', operationId: data.operationId, code: 'ASSET_ACCOUNT_NOT_FOUND', row: 2,
  });
  assert.deepEqual(await handler.batchCreateRecordsV2('user-1', data), res);
  assert.equal(addedRecords.length, 0);
  assert.equal(getStats().ledgerUpdates, 0);
});

test('batchCreateRecordsV2 拒绝 31 笔、厘金额和转账输入', async () => {
  const { handler, addedRecords } = createRecordHandlerHarness();
  const row = { type: 'expense', amount: 12, date: '2020-12-01' };
  const make = (records) => ({ ledgerId: 'ledger-1', operationId: 'batch-validation-003', records });
  const tooMany = await handler.batchCreateRecordsV2('user-1', make(Array.from({ length: 31 }, () => row)));
  assert.equal(tooMany.code, 'INVALID_BATCH_RECORDS');
  await assert.rejects(() => handler.batchCreateRecordsV2('user-1', make([{ ...row, amount: 12.345 }])),
    (error) => error.code === 'INVALID_RECORD_AMOUNT');
  await assert.rejects(() => handler.batchCreateRecordsV2('user-1', make([{ ...row, type: 'transfer' }])),
    (error) => error.code === 'INVALID_BATCH_RECORD');
  assert.equal(addedRecords.length, 0);
});

test('batchCreateRecordsV2 写入中失败依赖同一事务回滚整批', async () => {
  const { handler, addedRecords, getStats } = createRecordHandlerHarness({ failOnRecord: 2 });
  const row = { type: 'expense', amount: 12, date: '2020-12-01' };
  const data = { ledgerId: 'ledger-1', operationId: 'batch-rollback-test-004', records: [row, row] };
  await assert.rejects(() => handler.batchCreateRecordsV2('user-1', data), /test-write-failure/);
  assert.equal(addedRecords.length, 0);
  assert.equal(getStats().ledgerUpdates, 0);
  await assert.rejects(() => handler.batchCreateRecordsV2('user-1', data), /test-write-failure/);
  assert.equal(addedRecords.length, 0);
});
