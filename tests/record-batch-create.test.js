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
} = {}) {
  const addedRecords = [];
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
      if (name === 'records') {
        return {
          async add({ data }) {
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

  const db = {
    async runTransaction(fn) {
      return fn(makeTx());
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
