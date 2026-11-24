const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const {
  accountDocId,
  ledgerAccountDocId,
  isAccountAllowedInLedger,
  accountBalanceEffect,
} = require('../cloudfunctions/yueji/shared/asset-accounts');

const HELPERS_PATH = require.resolve('../cloudfunctions/yueji/shared/helpers');
const ACCOUNT_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/account.handler');
const RECORD_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/record.handler');
const LEDGER_HANDLER_PATH = require.resolve('../cloudfunctions/yueji/handlers/ledger.handler');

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
    ledgerInvites: new Map(),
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
          async get() {
            return { data: map.has(id) ? { ...map.get(id) } : null };
          },
          async set({ data }) {
            map.set(id, { _id: id, ...data });
          },
          async update({ data }) {
            const cur = map.get(id);
            if (!cur) throw new Error(`DOC_NOT_FOUND:${name}:${id}`);
            applyUpdate(cur, data);
          },
          async remove() {
            map.delete(id);
          },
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
          async remove() {
            let removed = 0;
            for (const [id, d] of [...map.entries()]) {
              if (matchClause(d, state.clause)) {
                map.delete(id);
                removed += 1;
              }
            }
            return { stats: { removed } };
          },
        };
        return q;
      },
    };
  }

  const db = {
    collection: makeCollection,
    async runTransaction(fn) {
      return fn({ collection: makeCollection });
    },
  };
  return { db, store };
}

function loadHandlersWithMock(seed) {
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
    db,
    _,
    $: {},
    SCHEMA_VERSION: 2,
    ok: (data = {}) => ({ success: true, data }),
    fail: (message, code = 'ERROR') => ({ success: false, code, message }),
    now: () => new Date('2026-11-24T06:00:00.000Z'),
    assertOpenid: (id) => { if (!id) throw new Error('OPENID_MISSING'); },
    assertLedgerId: (id) => { if (!id) throw new Error('LEDGER_ID_REQUIRED'); },
    assertReadable: (role) => { if (role === 'none') { const e = new Error('无权访问'); e.code = 'PERMISSION_DENIED'; throw e; } },
    assertWritable: (role) => { if (role !== 'owner' && role !== 'member') { const e = new Error('无写入权限'); e.code = 'PERMISSION_DENIED'; throw e; } },
    assertRecordPayload: () => {},
    getLedgerRole,
    async getUser(openid) {
      for (const u of store.users.values()) {
        if (u._id === openid || u.openid === openid) return { ...u };
      }
      return null;
    },
    async listLedgersForUser(openid) {
      return [...store.ledgers.values()]
        .filter((l) => l.deletionState !== 'deleting' && getLedgerRole(openid, l) !== 'none')
        .map((l) => ({ ...l }));
    },
    async getLedgerForUser(openid, ledgerId) {
      const l = store.ledgers.get(ledgerId);
      if (!l || getLedgerRole(openid, l) === 'none') {
        const e = new Error('账本不存在或无权访问');
        e.code = 'LEDGER_NOT_FOUND';
        throw e;
      }
      return { ...l };
    },
    async getLedgerById(ledgerId) {
      return store.ledgers.has(ledgerId) ? { ...store.ledgers.get(ledgerId) } : null;
    },
    async getRecordById(recordId) {
      return store.records.has(recordId) ? { ...store.records.get(recordId) } : null;
    },
    async getCategoryById() { return null; },
    async getCategoryTree() { return []; },
    async listRecordsByQuery() { return []; },
    async loadUsersMap() { return {}; },
    async deleteByQuery(col, clause) {
      const res = await db.collection(col).where(clause).remove();
      return res.stats.removed;
    },
    async getOperation(type, key) {
      for (const op of store.ledgerOperations.values()) {
        if (op.type === type && op.key === key) return { ...op };
      }
      return null;
    },
    getInviteStatus: () => 'valid',
    normalizeLedgerName: (n) => String(n || '').trim(),
    normalizeInviteCode: (c) => String(c || '').trim(),
    createInviteCode: () => 'TESTCODE',
    toUniqueOpenids: (arr) => [...new Set((arr || []).filter(Boolean))],
    sanitizeMember: (m) => m,
    defaultAvatarUrl: '',
  };

  delete require.cache[HELPERS_PATH];
  delete require.cache[ACCOUNT_HANDLER_PATH];
  delete require.cache[RECORD_HANDLER_PATH];
  delete require.cache[LEDGER_HANDLER_PATH];

  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'wx-server-sdk') {
      return { init() {}, database: () => db, DYNAMIC_CURRENT_ENV: 'test' };
    }
    if (request === '../shared/helpers' && parent && parent.filename.includes('cloudfunctions')) {
      return mockHelpers;
    }
    return origLoad.apply(this, arguments);
  };
  try {
    const accountHandler = require(ACCOUNT_HANDLER_PATH);
    const recordHandler = require(RECORD_HANDLER_PATH);
    const ledgerHandler = require(LEDGER_HANDLER_PATH);
    return { accountHandler, recordHandler, ledgerHandler, store };
  } finally {
    Module._load = origLoad;
  }
}

test('双轨账户：个人账户支持指定账本白名单，账本专属账户对共享成员可见且支持 owner/member 读写、readonly 只读', async () => {
  const { accountHandler, store } = loadHandlersWithMock({
    users: [
      { _id: 'u_owner', openid: 'u_owner', assetRevision: 0 },
      { _id: 'u_member', openid: 'u_member', assetRevision: 0 },
      { _id: 'u_viewer', openid: 'u_viewer', assetRevision: 0 },
    ],
    ledgers: [
      { _id: 'ledger_A', name: '个人日常', type: 'personal', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 0, syncRevision: 0 },
      { _id: 'ledger_B', name: '家庭储蓄', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: ['u_viewer'], assetRevision: 0, syncRevision: 0 },
      { _id: 'ledger_C', name: '差旅报销', type: 'personal', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 0, syncRevision: 0 },
    ],
  });

  // 1. owner 创建个人账户 A，仅允许在账本 A 和账本 B 使用（不允许在账本 C）
  const savePersonal = await accountHandler.updateAccounts('u_owner', {
    expectedRevision: 0,
    accounts: [{
      id: 'acc_A',
      name: '招商工资卡A',
      type: 'bank_card',
      typeKey: 'debit',
      balance: 10000,
      allowedLedgerIds: ['ledger_A', 'ledger_B'],
    }],
  });
  assert.equal(savePersonal.success, true);
  assert.equal(savePersonal.data.revision, 1);

  // 2. member（共享成员，非创建者）也能在共享账本 B 新增账本专属账户 B
  const saveLedgerAcc = await accountHandler.updateAccounts('u_member', {
    scope: 'ledger',
    ledgerId: 'ledger_B',
    expectedRevision: 0,
    accounts: [{
      id: 'acc_B',
      name: '家庭储蓄卡B',
      type: 'bank_card',
      typeKey: 'debit',
      balance: 50000,
    }],
  });
  assert.equal(saveLedgerAcc.success, true);
  assert.equal(saveLedgerAcc.data.revision, 1);
  assert.equal(store.accounts.has(ledgerAccountDocId('ledger_B', 'acc_B')), true);

  // 3. readonly 访客可以在资产页看到账本 B 专属账户，但不能新增/编辑/删除
  const viewerView = await accountHandler.getAccounts('u_viewer', { scope: 'ledger', ledgerId: 'ledger_B' });
  assert.equal(viewerView.success, true);
  assert.equal(viewerView.data.canWrite, false);
  assert.deepEqual(viewerView.data.accounts.map((a) => a.id), ['acc_B']);

  await assert.rejects(
    () => accountHandler.updateAccounts('u_viewer', {
      scope: 'ledger',
      ledgerId: 'ledger_B',
      expectedRevision: 1,
      accounts: [{ id: 'acc_B', name: '篡改名', type: 'bank_card', balance: 0 }],
    }),
    (err) => err.code === 'PERMISSION_DENIED'
  );

  // 4. 记账选账户隔离验证：
  // 4a. owner 在账本 A（个人）只看到账户 A，看不到账户 B
  const ownerInA = await accountHandler.getAccounts('u_owner', { scope: 'ledger', ledgerId: 'ledger_A', forTransactions: true });
  assert.deepEqual(ownerInA.data.accounts.map((a) => a.id), ['acc_A']);

  // 4b. owner 在账本 B（共享）同时看到账户 B（账本专属）和账户 A（个人）
  const ownerInB = await accountHandler.getAccounts('u_owner', { scope: 'ledger', ledgerId: 'ledger_B', forTransactions: true });
  assert.deepEqual(ownerInB.data.accounts.map((a) => a.id), ['acc_B', 'acc_A']);

  // 4c. owner 在账本 C（不在 allowedLedgerIds 中）既看不到账户 A 也看不到账户 B
  const ownerInC = await accountHandler.getAccounts('u_owner', { scope: 'ledger', ledgerId: 'ledger_C', forTransactions: true });
  assert.deepEqual(ownerInC.data.accounts.map((a) => a.id), []);

  // 4d. member 在账本 B 只看到账户 B，绝对看不到 owner 的个人账户 A
  const memberInB = await accountHandler.getAccounts('u_member', { scope: 'ledger', ledgerId: 'ledger_B', forTransactions: true });
  assert.deepEqual(memberInB.data.accounts.map((a) => a.id), ['acc_B']);
});

test('跨作用域转账（个人账户 A -> 家庭储蓄卡 B）：双端余额、双 revision、净资产趋势、账单名称展示与账本删除清理', async () => {
  const { accountHandler, recordHandler, ledgerHandler, store } = loadHandlersWithMock({
    users: [
      { _id: 'u_owner', openid: 'u_owner', assetRevision: 1 },
      { _id: 'u_member', openid: 'u_member', assetRevision: 0 },
    ],
    ledgers: [
      { _id: 'ledger_A', name: '个人日常', type: 'personal', ownerOpenid: 'u_owner', memberOpenids: [], viewerOpenids: [], assetRevision: 0, syncRevision: 0 },
      { _id: 'ledger_B', name: '家庭储蓄', type: 'shared', ownerOpenid: 'u_owner', memberOpenids: ['u_member'], viewerOpenids: [], assetRevision: 1, syncRevision: 0 },
    ],
    accounts: [
      {
        _id: accountDocId('u_owner', 'acc_A'),
        id: 'acc_A',
        name: '招商工资卡A',
        type: 'bank_card',
        typeKey: 'debit',
        scope: 'personal',
        ledgerId: null,
        allowedLedgerIds: ['ledger_A', 'ledger_B'],
        ownerOpenid: 'u_owner',
        initialBalance: 10000,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
      },
      {
        _id: ledgerAccountDocId('ledger_B', 'acc_B'),
        id: 'acc_B',
        name: '家庭储蓄卡B',
        type: 'bank_card',
        typeKey: 'debit',
        scope: 'ledger',
        ledgerId: 'ledger_B',
        allowedLedgerIds: null,
        ownerOpenid: 'u_owner',
        initialBalance: 50000,
        createdAt: new Date('2026-11-01T00:00:00.000Z'),
      },
    ],
  });

  // 1. owner 在账本 B 记一笔跨作用域转账：个人卡 A -> 家庭储蓄卡 B ¥3000
  const transferRes = await recordHandler.createRecord('u_owner', {
    ledgerId: 'ledger_B',
    type: 'transfer',
    amount: 3000,
    accountId: 'acc_A',
    accountScope: 'personal',
    toAccountId: 'acc_B',
    toAccountScope: 'ledger',
    date: '2026-11-20',
  });
  assert.equal(transferRes.success, true);
  assert.equal(transferRes.data.record.accountScope, 'personal');
  assert.equal(transferRes.data.record.accountOwnerOpenid, 'u_owner');
  assert.equal(transferRes.data.record.toAccountScope, 'ledger');
  // 同时递增个人 assetRevision 与账本 assetRevision
  assert.equal(store.users.get('u_owner').assetRevision, 2);
  assert.equal(store.ledgers.get('ledger_B').assetRevision, 2);

  // 2. 验证双端余额：个人账户 A = 7000，家庭储蓄卡 B = 53000
  const personalRes = await accountHandler.getAccounts('u_owner', {});
  assert.equal(personalRes.data.accounts[0].balance, 7000);
  const sharedRes = await accountHandler.getAccounts('u_member', { scope: 'ledger', ledgerId: 'ledger_B' });
  assert.equal(sharedRes.data.accounts[0].balance, 53000);

  // 3. 验证净资产趋势（跨作用域转账不抛 INVALID_TRANSFER 且精确反映流出/流入）
  const personalTrend = await accountHandler.getNetWorthTrend('u_owner', { startDate: '2026-11-19', endDate: '2026-11-20' });
  assert.equal(personalTrend.data.points[0].netCents, 1000000);
  assert.equal(personalTrend.data.points[1].netCents, 700000);

  const sharedTrend = await accountHandler.getNetWorthTrend('u_member', { scope: 'ledger', ledgerId: 'ledger_B', startDate: '2026-11-19', endDate: '2026-11-20' });
  assert.equal(sharedTrend.data.points[0].netCents, 5000000);
  assert.equal(sharedTrend.data.points[1].netCents, 5300000);

  // 4. 共享成员查看账本 B 账单时，账单行正常显示对方个人账户名称「招商工资卡A」与「家庭储蓄卡B」
  const attached = await recordHandler.attachRecordAccounts([transferRes.data.record], store.ledgers.get('ledger_B'), true);
  assert.equal(attached[0].account, '招商工资卡A');
  assert.equal(attached[0].toAccount, '家庭储蓄卡B');

  // 5. 删除账本 B 时，清理账本 B 专属账户 B，但不影响 owner 的个人账户 A
  const delRes = await ledgerHandler.deleteLedger('u_owner', { ledgerId: 'ledger_B' });
  assert.equal(delRes.success, true);
  assert.equal(store.accounts.has(ledgerAccountDocId('ledger_B', 'acc_B')), false);
  assert.equal(store.accounts.has(accountDocId('u_owner', 'acc_A')), true);
});

test('纯函数单元测试：isAccountAllowedInLedger 与 accountBalanceEffect 跨作用域边界', () => {
  const personalLimited = { id: 'a1', scope: 'personal', ownerOpenid: 'u1', type: 'bank_card', allowedLedgerIds: ['l1', 'l2'] };
  assert.equal(isAccountAllowedInLedger(personalLimited, 'l1'), true);
  assert.equal(isAccountAllowedInLedger(personalLimited, 'l3'), false);

  const ledgerOnly = { id: 'a1', scope: 'ledger', ledgerId: 'l2', type: 'bank_card' };
  assert.equal(isAccountAllowedInLedger(ledgerOnly, 'l2'), true);
  assert.equal(isAccountAllowedInLedger(ledgerOnly, 'l1'), false);

  // 同 ID 不同 scope 的交易不互相串台
  const ledgerTx = { type: 'expense', amount: 100, ledgerId: 'l2', accountId: 'a1', accountScope: 'ledger' };
  assert.equal(accountBalanceEffect(ledgerOnly, ledgerTx), -100);
  assert.equal(accountBalanceEffect(personalLimited, ledgerTx), 0);
});
