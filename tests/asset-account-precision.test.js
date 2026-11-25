const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const {
  accountDocId,
  toCents,
  fromCents,
  roundToCents,
  toClientAccount,
} = require('../cloudfunctions/yueji/shared/asset-accounts');

const HELPERS_PATH = require.resolve('../cloudfunctions/yueji/shared/helpers');
const ACCOUNT_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/account.handler');

function loadAccountHandlerWithMockDb({ users, ledgers, accounts, records }) {
  const collections = { users, ledgers, accounts, records };
  const makeQuery = (name, filter = {}, order = [], skipCount = 0, limitCount = 100) => ({
    where: (clause) => makeQuery(name, { ...filter, ...clause }, order, skipCount, limitCount),
    orderBy: (field, dir) => makeQuery(name, filter, [...order, [field, dir]], skipCount, limitCount),
    skip: (n) => makeQuery(name, filter, order, n, limitCount),
    limit: (n) => makeQuery(name, filter, order, skipCount, n),
    get: async () => {
      let rows = [...(collections[name] || [])].filter((doc) =>
        Object.entries(filter).every(([k, v]) => (v && v.__op === 'lte' ? doc[k] <= v.val : doc[k] === v)),
      );
      rows = rows.slice(skipCount, skipCount + limitCount);
      return { data: rows.map((r) => structuredClone(r)) };
    },
  });

  const db = {
    collection: (name) => ({
      ...makeQuery(name),
      doc: (id) => ({
        get: async () => {
          const hit = (collections[name] || []).find((d) => d._id === id);
          return { data: hit ? structuredClone(hit) : null };
        },
        set: async ({ data }) => {
          const idx = (collections[name] || []).findIndex((d) => d._id === id);
          const next = { ...structuredClone(data), _id: id };
          if (idx >= 0) collections[name][idx] = next;
          else collections[name].push(next);
        },
        update: async ({ data }) => {
          const hit = (collections[name] || []).find((d) => d._id === id);
          if (!hit) return;
          for (const [k, v] of Object.entries(data || {})) {
            if (v && v.__op === 'inc') hit[k] = (Number(hit[k]) || 0) + v.val;
            else hit[k] = structuredClone(v);
          }
        },
      }),
    }),
    runTransaction: async (fn) => fn({
      collection: (name) => db.collection(name),
    }),
  };

  const mockHelpers = {
    db,
    _: { inc: (n) => ({ __op: 'inc', val: n }), lte: (v) => ({ __op: 'lte', val: v }) },
    $: {},
    ok: (data) => ({ success: true, data }),
    getUser: async (openid) => users.find((u) => u.openid === openid) || null,
    listLedgersForUser: async (openid) => ledgers.filter((l) => l.ownerOpenid === openid),
    getLedgerForUser: async (openid, ledgerId) => ledgers.find((l) => l._id === ledgerId && l.ownerOpenid === openid) || null,
    getLedgerRole: () => 'owner',
    getOperation: async () => null,
    assertReadable: () => {},
    assertWritable: () => {},
    now: () => new Date('2026-11-25T00:00:00Z'),
  };

  delete require.cache[ACCOUNT_HANDLER_PATH];
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === ACCOUNT_HANDLER_PATH && request === '../shared/helpers') {
      return mockHelpers;
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    return require(ACCOUNT_HANDLER_PATH);
  } finally {
    Module._load = origLoad;
  }
}

test('toClientAccount 与 cents 工具函数消除 IEEE 754 浮点尾数', () => {
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(fromCents(30), 0.3);
  assert.equal(roundToCents(0.30000000000000004), 0.3);
  assert.equal(roundToCents(-1.4210854715202004e-14), 0);

  const client = toClientAccount(
    { id: 'cash-1', name: '现金', type: 'cash', initialBalance: 19.990000000000002 },
    123.45000000000002,
  );
  assert.equal(client.balance, 123.45);
  assert.equal(client.balanceSigned, 123.45);
  assert.equal(client.initialBalance, 19.99);
});

test('account.handler getAccounts 与 updateAccounts 使用整数分计算余额，避免出现无限小数', async () => {
  const openid = 'user-precision';
  const accountId = 'acc-cash';
  const dbState = {
    users: [{ _id: 'u1', openid, assetRevision: 1 }],
    ledgers: [{ _id: 'l1', ownerOpenid: openid, type: 'personal' }],
    accounts: [{
      _id: accountDocId(openid, accountId),
      id: accountId,
      name: '现金',
      type: 'cash',
      typeKey: 'cash',
      scope: 'personal',
      ownerOpenid: openid,
      initialBalance: 0.1,
    }],
    records: [
      { _id: 'r1', ledgerId: 'l1', accountId, type: 'income', amount: 0.2, date: '2026-11-25' },
      { _id: 'r2', ledgerId: 'l1', accountId, type: 'income', amount: 19.9, date: '2026-11-25' },
      { _id: 'r3', ledgerId: 'l1', accountId, type: 'expense', amount: 0.3, date: '2026-11-25' },
    ],
  };

  const handler = loadAccountHandlerWithMockDb(dbState);
  const res = await handler.getAccounts(openid, {});
  assert.equal(res.success, true);
  assert.equal(res.data.accounts[0].balance, 19.9);
  assert.equal(String(res.data.accounts[0].balance), '19.9');

  // 编辑余额为 100.1，反推 initialBalance 也应是精确的 2 位小数（100.1 - 19.8 = 80.3）
  const updateRes = await handler.updateAccounts(openid, {
    expectedRevision: 1,
    accounts: [{
      id: accountId,
      name: '现金',
      typeKey: 'cash',
      balance: 100.1,
      balanceAdjusted: true,
    }],
  });
  assert.equal(updateRes.success, true);
  assert.equal(dbState.accounts[0].initialBalance, 80.3);
  assert.equal(String(dbState.accounts[0].initialBalance), '80.3');
});
