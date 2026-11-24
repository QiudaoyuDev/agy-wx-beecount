const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const {
  accountDocId,
  ledgerAccountDocId,
} = require('../cloudfunctions/yueji/shared/asset-accounts');

const HELPERS_PATH = require.resolve('../cloudfunctions/yueji/shared/helpers');
const ACCOUNT_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/account.handler');
const RECORD_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/record.handler');

function createCommand() {
  const mk = (op, val) => ({ __op: op, val });
  return {
    inc: (n) => mk('inc', n),
    in: (list) => mk('in', list),
    lte: (v) => mk('lte', v),
    lt: (v) => mk('lt', v),
    gt: (v) => mk('gt', v),
    or: (clauses) => mk('or', clauses),
    and: (clauses) => mk('and', clauses),
  };
}

function matchClause(doc, clause) {
  if (!clause) return true;
  if (clause.__op === 'or') return clause.val.some((c) => matchClause(doc, c));
  if (clause.__op === 'and') return clause.val.every((c) => matchClause(doc, c));
  for (const [k, v] of Object.entries(clause)) {
    const dv = doc[k];
    if (v && typeof v === 'object' && v.__op) {
      if (v.__op === 'in') { if (!v.val.includes(dv)) return false; }
      else if (v.__op === 'lte') { if (!(dv <= v.val)) return false; }
      else if (v.__op === 'lt') { if (!(dv < v.val)) return false; }
      else if (v.__op === 'gt') { if (!(dv > v.val)) return false; }
    } else if (dv !== v) {
      return false;
    }
  }
  return true;
}

function applyUpdate(doc, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && v.__op === 'inc') {
      doc[k] = Number(doc[k] || 0) + v.val;
    } else {
      doc[k] = v;
    }
  }
}

function createMockDb(seed = {}) {
  const store = {
    users: new Map(),
    ledgers: new Map(),
    accounts: new Map(),
    records: new Map(),
    categories: new Map(),
    tags: new Map(),
    ledgerOperations: new Map(),
  };
  for (const [col, rows] of Object.entries(seed)) {
    for (const row of rows || []) {
      store[col].set(row._id, { ...row });
    }
  }
  let autoId = 1;
  function makeCollection(name) {
    const map = store[name];
    return {
      doc(id) {
        return {
          async get() { return { data: map.has(id) ? { ...map.get(id) } : null }; },
          async set({ data }) { map.set(id, { _id: id, ...data }); },
          async update({ data }) {
            const cur = map.get(id);
            if (!cur) throw new Error(`DOC_NOT_FOUND:${name}:${id}`);
            applyUpdate(cur, data);
          },
          async remove() { map.delete(id); },
        };
      },
      async add({ data }) {
        const id = data._id || `${name}_${autoId++}`;
        map.set(id, { _id: id, ...data });
        return { _id: id };
      },
      where(clause) {
        const state = { clause, orders: [], skipN: 0, limitN: 100 };
        const q = {
          orderBy(field, dir) { state.orders.push([field, dir]); return q; },
          skip(n) { state.skipN = n; return q; },
          limit(n) { state.limitN = n; return q; },
          async get() {
            let rows = [...map.values()].filter((d) => matchClause(d, state.clause));
            for (const [field, dir] of [...state.orders].reverse()) {
              rows.sort((a, b) => {
                const av = a[field] ?? '';
                const bv = b[field] ?? '';
                const cmp = av < bv ? -1 : (av > bv ? 1 : 0);
                return dir === 'desc' ? -cmp : cmp;
              });
            }
            return { data: rows.slice(state.skipN, state.skipN + state.limitN).map((r) => ({ ...r })) };
          },
        };
        return q;
      },
    };
  }
  const db = {
    collection: makeCollection,
    async runTransaction(fn) { return fn({ collection: makeCollection }); },
  };
  return { db, store };
}

function loadHandlers(seed) {
  const _ = createCommand();
  const { db, store } = createMockDb(seed);
  function getLedgerRole(openid, ledger) {
    if (!ledger) return 'none';
    if (ledger.ownerOpenid === openid) return 'owner';
    if (Array.isArray(ledger.memberOpenids) && ledger.memberOpenids.includes(openid)) return 'member';
    if (Array.isArray(ledger.viewerOpenids) && ledger.viewerOpenids.includes(openid)) return 'readonly';
    return 'none';
  }
  const mockHelpers = {
    db, _, $: {}, SCHEMA_VERSION: 2,
    ok: (data = {}) => ({ success: true, data }),
    fail: (message, code = 'ERROR') => ({ success: false, code, message }),
    now: () => new Date('2026-11-24T07:00:00.000Z'),
    assertReadable: (role) => { if (role === 'none') { const e = new Error('无权访问'); e.code = 'PERMISSION_DENIED'; throw e; } },
    assertWritable: (role) => { if (role !== 'owner' && role !== 'member') { const e = new Error('无写入权限'); e.code = 'PERMISSION_DENIED'; throw e; } },
    assertRecordPayload: () => {},
    getLedgerRole,
    async getUser(openid) { return store.users.has(openid) ? { ...store.users.get(openid) } : null; },
    async listLedgersForUser(openid) {
      return [...store.ledgers.values()].filter((l) => getLedgerRole(openid, l) !== 'none').map((l) => ({ ...l }));
    },
    async getLedgerForUser(openid, ledgerId) {
      const l = store.ledgers.get(ledgerId);
      if (!l || getLedgerRole(openid, l) === 'none') { const e = new Error('账本不存在或无权访问'); e.code = 'LEDGER_NOT_FOUND'; throw e; }
      return { ...l };
    },
    async getRecordById(id) { return store.records.has(id) ? { ...store.records.get(id) } : null; },
    async getCategoryById() { return null; },
    async getOperation(type, key) {
      for (const op of store.ledgerOperations.values()) {
        if (op.type === type && op.key === key) return { ...op };
      }
      return null;
    },
    defaultAvatarUrl: '',
  };

  delete require.cache[HELPERS_PATH];
  delete require.cache[ACCOUNT_HANDLER_PATH];
  delete require.cache[RECORD_HANDLER_PATH];

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') return { init() {}, database: () => db, DYNAMIC_CURRENT_ENV: 'test' };
    if (request === '../shared/helpers' && parent && parent.filename.includes('cloudfunctions')) return mockHelpers;
    return origLoad.apply(this, arguments);
  };
  try {
    return {
      accountHandler: require(ACCOUNT_HANDLER_PATH),
      recordHandler: require(RECORD_HANDLER_PATH),
      store,
    };
  } finally {
    Module._load = origLoad;
  }
}

test('权限收紧：member、readonly、非成员均不能发起个人账户转账本专属', async () => {
  const { accountHandler } = loadHandlers({
    users: [
      { _id: 'u_owner', assetRevision: 0 },
      { _id: 'u_member', assetRevision: 0 },
      { _id: 'u_viewer', assetRevision: 0 },
      { _id: 'u_stranger', assetRevision: 0 },
    ],
    ledgers: [
      { _id: 'ledger_B', name: '家庭账本', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: ['u_viewer'], assetRevision: 0, syncRevision: 0 },
    ],
    accounts: [
      { _id: accountDocId('u_member', 'acc_m'), id: 'acc_m', name: '成员卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_member', initialBalance: 100 },
      { _id: accountDocId('u_viewer', 'acc_v'), id: 'acc_v', name: '访客卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_viewer', initialBalance: 100 },
      { _id: accountDocId('u_stranger', 'acc_s'), id: 'acc_s', name: '陌生卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_stranger', initialBalance: 100 },
    ],
  });

  await assert.rejects(
    () => accountHandler.migrateAccountToLedger('u_member', { accountId: 'acc_m', targetLedgerId: 'ledger_B', expectedUserRevision: 0 }),
    (err) => err.code === 'ONLY_OWNER_CAN_MIGRATE_ACCOUNT'
  );
  await assert.rejects(
    () => accountHandler.migrateAccountToLedger('u_viewer', { accountId: 'acc_v', targetLedgerId: 'ledger_B', expectedUserRevision: 0 }),
    (err) => err.code === 'ONLY_OWNER_CAN_MIGRATE_ACCOUNT'
  );
  await assert.rejects(
    () => accountHandler.migrateAccountToLedger('u_stranger', { accountId: 'acc_s', targetLedgerId: 'ledger_B', expectedUserRevision: 0 }),
    (err) => err.code === 'LEDGER_NOT_FOUND'
  );
});

test('跨账本流水前置拦截：在其他账本存在关联账单（含转入）时拒绝迁移且零改动', async () => {
  const { accountHandler, store } = loadHandlers({
    users: [{ _id: 'u_owner', assetRevision: 2 }],
    ledgers: [
      { _id: 'ledger_A', name: '个人账本', type: 'personal', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 0, syncRevision: 0 },
      { _id: 'ledger_B', name: '家庭账本', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: [], assetRevision: 1, syncRevision: 0 },
    ],
    accounts: [
      { _id: accountDocId('u_owner', 'acc_A'), id: 'acc_A', name: '工资卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_owner', initialBalance: 5000 },
    ],
    records: [
      { _id: 'rec_in_B', ledgerId: 'ledger_B', type: 'expense', amount: 100, accountId: 'acc_A', accountScope: 'personal', accountOwnerOpenid: 'u_owner', date: '2026-11-10' },
      { _id: 'rec_in_A', ledgerId: 'ledger_A', type: 'transfer', amount: 200, accountId: 'other', toAccountId: 'acc_A', toAccountScope: 'personal', toAccountOwnerOpenid: 'u_owner', date: '2026-11-11' },
    ],
  });

  await assert.rejects(
    () => accountHandler.migrateAccountToLedger('u_owner', { accountId: 'acc_A', targetLedgerId: 'ledger_B', expectedUserRevision: 2 }),
    (err) => err.code === 'ACCOUNT_HAS_OTHER_LEDGER_RECORDS'
  );
  assert.equal(store.accounts.has(accountDocId('u_owner', 'acc_A')), true);
  assert.equal(store.accounts.has(ledgerAccountDocId('ledger_B', 'acc_A')), false);
  assert.equal(store.records.get('rec_in_B').accountScope, 'personal');
});

test('完整迁移：全部账单在账本 B 内时原子切换并改写 records、双端 revision 与余额趋势一致', async () => {
  const { accountHandler, store } = loadHandlers({
    users: [{ _id: 'u_owner', assetRevision: 3 }],
    ledgers: [
      { _id: 'ledger_B', name: '家庭账本', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: [], assetRevision: 1, syncRevision: 5 },
    ],
    accounts: [
      {
        _id: accountDocId('u_owner', 'acc_A'),
        id: 'acc_A',
        name: '家庭储蓄预备卡',
        type: 'bank_card',
        scope: 'personal',
        ownerOpenid: 'u_owner',
        initialBalance: 10000,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
      },
      {
        _id: ledgerAccountDocId('ledger_B', 'acc_B'),
        id: 'acc_B',
        name: '家庭主卡',
        type: 'bank_card',
        scope: 'ledger',
        ledgerId: 'ledger_B',
        ownerOpenid: 'u_owner',
        initialBalance: 20000,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
      },
    ],
    records: [
      { _id: 'r1', ledgerId: 'ledger_B', type: 'expense', amount: 500, accountId: 'acc_A', accountScope: 'personal', accountOwnerOpenid: 'u_owner', date: '2026-11-10', syncVersion: 1 },
      { _id: 'r2', ledgerId: 'ledger_B', type: 'transfer', amount: 1500, accountId: 'acc_A', accountScope: 'personal', accountOwnerOpenid: 'u_owner', toAccountId: 'acc_B', toAccountScope: 'ledger', date: '2026-11-12', syncVersion: 1 },
    ],
  });

  const res = await accountHandler.migrateAccountToLedger('u_owner', {
    accountId: 'acc_A',
    targetLedgerId: 'ledger_B',
    expectedUserRevision: 3,
  });
  assert.equal(res.success, true);
  assert.equal(res.data.migratedRecords, 2);
  assert.equal(res.data.userRevision, 4);
  assert.equal(res.data.ledgerRevision, 2);

  assert.equal(store.accounts.has(accountDocId('u_owner', 'acc_A')), false);
  const migratedAcc = store.accounts.get(ledgerAccountDocId('ledger_B', 'acc_A'));
  assert.ok(migratedAcc);
  assert.equal(migratedAcc.scope, 'ledger');
  assert.equal(migratedAcc.ledgerId, 'ledger_B');
  assert.equal(migratedAcc.migrationState, undefined);

  assert.equal(store.records.get('r1').accountScope, 'ledger');
  assert.equal(store.records.get('r1').accountOwnerOpenid, '');
  assert.equal(store.records.get('r2').accountScope, 'ledger');
  assert.equal(store.records.get('r2').toAccountScope, 'ledger');

  // 迁移后个人视图不再包含 acc_A，共享账本成员视图可见 acc_A 且余额精确为 10000 - 500 - 1500 = 8000
  const personalAfter = await accountHandler.getAccounts('u_owner', {});
  assert.deepEqual(personalAfter.data.accounts, []);
  const sharedAfter = await accountHandler.getAccounts('u_member', { scope: 'ledger', ledgerId: 'ledger_B' });
  const aView = sharedAfter.data.accounts.find((a) => a.id === 'acc_A');
  assert.equal(aView.balance, 8000);
});

test('中断恢复、并发栅栏拦截与重名/版本冲突保护', async () => {
  // 1. 模拟 migrate_records 中断后恢复
  const { accountHandler, recordHandler, store } = loadHandlers({
    users: [{ _id: 'u_owner', assetRevision: 1 }],
    ledgers: [
      { _id: 'ledger_B', name: '家庭账本', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: [], assetRevision: 1, syncRevision: 1, accountMigrationId: 'op_resume' },
    ],
    accounts: [
      { _id: accountDocId('u_owner', 'acc_A'), id: 'acc_A', name: '待恢复卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_owner', initialBalance: 1000, migrationState: 'migrating', migrationOperationId: 'op_resume' },
      { _id: ledgerAccountDocId('ledger_B', 'acc_dup'), id: 'acc_dup', name: '已占用名称', type: 'bank_card', scope: 'ledger', ledgerId: 'ledger_B', ownerOpenid: 'u_owner', initialBalance: 0 },
    ],
    records: [
      { _id: 'r_done', ledgerId: 'ledger_B', type: 'expense', amount: 10, accountId: 'acc_A', accountScope: 'ledger', accountOwnerOpenid: '', date: '2026-11-10', syncVersion: 2 },
      { _id: 'r_todo', ledgerId: 'ledger_B', type: 'income', amount: 50, accountId: 'acc_A', accountScope: 'personal', accountOwnerOpenid: 'u_owner', date: '2026-11-11', syncVersion: 1 },
    ],
    ledgerOperations: [
      {
        _id: 'op_resume',
        type: 'account-scope-migrate',
        key: 'migrate:personal:u_owner:acc_A:ledger_B',
        accountId: 'acc_A',
        targetLedgerId: 'ledger_B',
        ownerOpenid: 'u_owner',
        stage: 'migrate_records',
        migratedRecords: 1,
        accountSnapshot: { id: 'acc_A', name: '待恢复卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_owner', initialBalance: 1000 },
      },
    ],
  });

  // 迁移进行中时并发记账被栅栏阻断
  await assert.rejects(
    () => recordHandler.createRecord('u_owner', { ledgerId: 'ledger_B', type: 'expense', amount: 10, accountId: 'acc_dup', date: '2026-11-12' }),
    (err) => err.code === 'ACCOUNT_MIGRATION_IN_PROGRESS'
  );

  // 断点续跑成功完成
  const resumed = await accountHandler.migrateAccountToLedger('u_owner', {
    accountId: 'acc_A',
    targetLedgerId: 'ledger_B',
    expectedUserRevision: 1,
  });
  assert.equal(resumed.success, true);
  assert.equal(store.records.get('r_todo').accountScope, 'ledger');
  assert.equal(store.ledgers.get('ledger_B').accountMigrationId, '');

  // 2. 重名与版本冲突校验
  const env2 = loadHandlers({
    users: [{ _id: 'u_owner', assetRevision: 5 }],
    ledgers: [{ _id: 'ledger_B', name: '家庭账本', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 0, syncRevision: 0 }],
    accounts: [
      { _id: accountDocId('u_owner', 'acc_new'), id: 'acc_new', name: '重名卡', type: 'bank_card', scope: 'personal', ownerOpenid: 'u_owner', initialBalance: 0 },
      { _id: ledgerAccountDocId('ledger_B', 'acc_old'), id: 'acc_old', name: '重名卡', type: 'bank_card', scope: 'ledger', ledgerId: 'ledger_B', ownerOpenid: 'u_owner', initialBalance: 0 },
    ],
  });
  await assert.rejects(
    () => env2.accountHandler.migrateAccountToLedger('u_owner', { accountId: 'acc_new', targetLedgerId: 'ledger_B', expectedUserRevision: 5 }),
    (err) => err.code === 'DUPLICATE_ACCOUNT_NAME'
  );
  env2.store.accounts.delete(ledgerAccountDocId('ledger_B', 'acc_old'));
  await assert.rejects(
    () => env2.accountHandler.migrateAccountToLedger('u_owner', { accountId: 'acc_new', targetLedgerId: 'ledger_B', expectedUserRevision: 4 }),
    (err) => err.code === 'ASSET_ACCOUNT_CONFLICT'
  );
});
