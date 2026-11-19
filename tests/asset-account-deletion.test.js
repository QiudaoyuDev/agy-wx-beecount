const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { accountDocId, accountCanBeUsed } = require('../cloudfunctions/yueji/shared/asset-accounts');

const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/account.handler');

function setup() {
  const users = new Map([['user-1', { _id: 'user-1', assetRevision: 0 }]]);
  const accounts = new Map();
  const records = new Map();
  let failRecordQuery = false;
  const increment = amount => ({ increment: amount });
  const collection = name => {
    const table = name === 'users' ? users : name === 'records' ? records : accounts;
    return {
      doc(id) {
        return {
          async get() { return { data: table.get(id) || null }; },
          async update({ data }) {
            const value = table.get(id);
            for (const [key, item] of Object.entries(data)) {
              value[key] = item && item.increment !== undefined ? (value[key] || 0) + item.increment : item;
            }
          },
          async set({ data }) { table.set(id, structuredClone(data)); },
          async remove() { table.delete(id); },
        };
      },
      where(query) {
        let offset = 0, limit = 100;
        const chain = {
          orderBy() { return chain; },
          skip(value) { offset = value; return chain; },
          limit(value) { limit = value; return chain; },
          async get() {
            if (name === 'records' && failRecordQuery) throw new Error('record query failed');
            return { data: [...table.values()].filter(item =>
              Object.entries(query).every(([key, value]) => item[key] === value)
            ).slice(offset, offset + limit).map(item => structuredClone(item)) };
          },
        };
        return chain;
      },
    };
  };
  const db = { collection, beforeTransaction: null, runTransaction: action => { if (db.beforeTransaction) db.beforeTransaction(); return action({ collection }); } };
  const helpers = {
    db, _: { inc: increment },
    ok: data => ({ success: true, data }),
    getUser: async openid => openid === 'owner' ? structuredClone(users.get('user-1')) : null,
    listLedgersForUser: async () => [],
    getLedgerForUser: async () => ({}),
    getLedgerRole: () => 'owner',
    assertReadable() {}, assertWritable() {}, now: () => new Date(),
  };
  const originalLoad = Module._load;
  delete require.cache[handlerPath];
  Module._load = function(request, parent) {
    if (parent && parent.filename === handlerPath && request === '../shared/helpers') return helpers;
    return originalLoad.apply(this, arguments);
  };
  let handler;
  try { handler = require(handlerPath); } finally { Module._load = originalLoad; }
  const add = (id, name) => accounts.set(accountDocId('owner', id), {
    id, name, ownerOpenid: 'owner', type: 'cash', typeKey: 'cash', group: 'cash',
    initialBalance: 100, hidden: false, archived: false,
  });
  return { handler, accounts, users, records, add, db, failRecordQuery: () => { failRecordQuery = true; } };
}

test('删除与恢复保留历史账户，并保护旧版整组更新', async () => {
  const { handler, accounts, add } = setup();
  add('a', '现金');
  const result = await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
  assert.equal(result.data.revision, 1);
  const saved = accounts.get(accountDocId('owner', 'a'));
  assert.equal(saved.deleted, true);
  assert.equal(saved.statusChanges.length, 1);
  assert.equal(accountCanBeUsed(saved), false);
  assert.equal(accountCanBeUsed(saved, 'a'), true);

  const listed = await handler.getAccounts('owner', { includeDeleted: true });
  assert.equal(listed.data.accounts.length, 0);
  assert.equal(listed.data.deletedAccounts[0].id, 'a');
  assert.equal(listed.data.deletedAccounts[0].name, '现金');

  await assert.rejects(
    handler.updateAccounts('owner', { accounts: [{ id: 'a', name: '现金', type: 'cash', balance: 100 }] }),
    error => error.code === 'ASSET_ACCOUNT_DELETED'
  );
  const restored = await handler.restoreAccount('owner', { accountId: 'a', expectedRevision: 1 });
  assert.equal(restored.data.revision, 2);
  assert.deepEqual(saved.statusChanges.map(change => change.deleted), [true, false]);
  assert.equal(accountCanBeUsed(saved), true);

  await handler.updateAccounts('owner', { accounts: [{ id: 'a', name: '现金', type: 'cash', balance: 100 }], expectedRevision: 2 });
  assert.deepEqual(accounts.get(accountDocId('owner', 'a')).statusChanges.map(change => change.deleted), [true, false]);
});

test('删除和恢复检查所有者、版本与名称冲突，重复删除保持幂等', async () => {
  const { handler, add } = setup();
  add('a', '现金');
  await assert.rejects(handler.deleteAccount('other', { accountId: 'a', expectedRevision: 0 }), error => error.code === 'USER_NOT_FOUND');
  await assert.rejects(handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 4 }), error => error.code === 'ASSET_ACCOUNT_CONFLICT');
  await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
  assert.equal((await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 })).data.revision, 1);
  add('b', '现金');
  await assert.rejects(handler.restoreAccount('owner', { accountId: 'a', expectedRevision: 1 }), error => error.code === 'DUPLICATE_ACCOUNT_NAME');
});

test('已删除账户不占据有效账户查询前 100 条', async () => {
  const { handler, accounts, add } = setup();
  for (let index = 0; index < 105; index++) {
    const id = `old-${index}`;
    add(id, id);
    accounts.get(accountDocId('owner', id)).deleted = true;
  }
  add('active', '有效账户');
  const result = await handler.getAccounts('owner', { includeDeleted: true });
  assert.equal(result.data.deletedAccounts.length, 105);
  assert.deepEqual(result.data.accounts.map(account => account.id), ['active']);
});

test('彻底删除只允许已删除且无任何账单引用的本人账户，并更新版本', async () => {
  const { handler, accounts, users, add } = setup(); add('a', '现金');
  await assert.rejects(handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 0 }), error => error.code === 'ASSET_ACCOUNT_NOT_DELETED');
  await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
  await assert.rejects(handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 0 }), error => error.code === 'ASSET_ACCOUNT_CONFLICT');
  await assert.rejects(handler.purgeAccount('other', { accountId: 'a', expectedRevision: 1 }), error => error.code === 'USER_NOT_FOUND');
  const result = await handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 1 });
  assert.equal(result.data.revision, 2); assert.equal(accounts.has(accountDocId('owner', 'a')), false); assert.equal(users.get('user-1').assetRevision, 2);
});

test('存在普通账单或转账任一端引用时禁止彻底删除，包括已转移账本', async () => {
  for (const field of ['accountId', 'toAccountId']) {
    const { handler, accounts, users, records, add } = setup(); add('a', '现金');
    await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
    records.set('record-1', { ledgerId: 'previously-owned-ledger', [field]: 'a' });
    await assert.rejects(handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 1 }), error => error.code === 'ASSET_ACCOUNT_HAS_RECORDS');
    assert.ok(accounts.has(accountDocId('owner', 'a'))); assert.equal(users.get('user-1').assetRevision, 1);
  }
});

test('事务开始前账户版本发生变化时禁止彻底删除', async () => {
  const { handler, accounts, users, db, add } = setup(); add('a', '现金');
  await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
  db.beforeTransaction = () => { users.get('user-1').assetRevision = 2; };
  await assert.rejects(handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 1 }), error => error.code === 'ASSET_ACCOUNT_CONFLICT');
  assert.equal(accounts.has(accountDocId('owner', 'a')), true);
});

test('账单引用查询失败时不允许彻底删除', async () => {
  const { handler, accounts, users, add, failRecordQuery } = setup(); add('a', '现金');
  await handler.deleteAccount('owner', { accountId: 'a', expectedRevision: 0 });
  failRecordQuery();
  await assert.rejects(handler.purgeAccount('owner', { accountId: 'a', expectedRevision: 1 }), /record query failed/);
  assert.equal(accounts.has(accountDocId('owner', 'a')), true); assert.equal(users.get('user-1').assetRevision, 1);
});
