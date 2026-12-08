const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/record-search.handler');

function createHarness({ pages = [], summaries = [], revisions = [7, 7], cursorRecord } = {}) {
  const pipelines = [];
  let ledgerReads = 0;
  const ledger = { _id: 'ledger-1', ownerOpenid: 'owner', syncRevision: 7 };
  const db = { collection(name) {
    assert.equal(name, 'records');
    return { aggregate() {
      const stages = [];
      const pipeline = {};
      for (const method of ['match', 'lookup', 'addFields', 'sort', 'limit', 'project', 'group']) {
        pipeline[method] = value => { stages.push([method, value]); return pipeline; };
      }
      pipeline.end = async () => {
        pipelines.push(stages);
        return { list: stages.some(stage => stage[0] === 'group') ? summaries : pages };
      };
      return pipeline;
    } };
  } };
  const condition = op => value => ({ op, value, and: other => ({ op: 'and', left: value, right: other }) });
  const mocks = {
    '../shared/helpers': {
      db, _: { gte: condition('gte'), lt: condition('lt'), and: value => ({ and: value }), or: value => ({ or: value }) },
      $: { sum: x => ({ sum: x }), floor: x => ({ floor: x }), add: x => ({ add: x }), multiply: x => ({ multiply: x }) },
      ok: data => ({ success: true, data }),
      getLedgerForUser: async () => ({ ...ledger, syncRevision: revisions[Math.min(ledgerReads++, revisions.length - 1)] }),
      getLedgerRole: () => 'owner', assertReadable: () => {},
      getRecordById: async () => cursorRecord,
      getUsersByOpenids: async () => ({}), resolveUsersAvatarUrls: async x => x,
    },
    '../shared/ledger-state': { assertLedgerActive: () => {} },
    './record.handler': { attachRecordAccounts: async x => x, attachRecordOwner: x => x },
  };
  const original = Module._load;
  delete require.cache[handlerPath];
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === handlerPath && mocks[request]) return mocks[request];
    return original.call(this, request, parent, isMain);
  };
  try { return { handler: require(handlerPath), pipelines }; }
  finally { Module._load = original; delete require.cache[handlerPath]; }
}

const records = count => Array.from({ length: count }, (_, i) => ({ _id: `r${i}`, date: '2026-11-01', createdAt: i, amount: 1 }));

test('首屏返回前 50 条和完整汇总，转账计数不计收支', async () => {
  const harness = createHarness({ pages: records(51), summaries: [
    { _id: 'expense', count: 70, total: 1250 }, { _id: 'income', count: 40, total: 3000 }, { _id: 'transfer', count: 10, total: 800 },
  ] });
  const result = (await harness.handler.searchRecords('user', { ledgerId: 'ledger-1', keyword: '12.5', accountName: '微信' })).data;
  assert.equal(result.records.length, 50);
  assert.equal(result.totalCount, 120);
  assert.deepEqual(result.summary, { expense: 12.5, income: 30 });
  assert.equal(result.nextCursor.id, 'r49');
  assert.equal(result.snapshotRevision, 7);
  assert.equal(harness.pipelines.length, 2);
  for (const stages of harness.pipelines) {
    assert.equal(stages.filter(stage => stage[0] === 'lookup').length, 2);
    const expression = JSON.stringify(stages.find(stage => stage[0] === 'addFields'));
    assert.match(expression, /\$toString/);
    assert.match(expression, /\$literal/);
  }
  assert.equal(harness.pipelines[0].find(stage => stage[0] === 'limit')[1], 51);
});

test('续页不重新汇总，使用已有快照和确定性游标', async () => {
  const harness = createHarness({ pages: records(2), cursorRecord: { _id: 'old', ledgerId: 'ledger-1', date: '2026-11-01', createdAt: 42 } });
  const result = (await harness.handler.searchRecords('user', { ledgerId: 'ledger-1', cursor: { id: 'old', date: '2026-11-01' }, expectedRevision: 7 })).data;
  assert.equal(result.records.length, 2);
  assert.equal(result.hasMore, false);
  assert.equal(result.totalCount, undefined);
  assert.equal(harness.pipelines.length, 1);
  assert.deepEqual(harness.pipelines[0].find(stage => stage[0] === 'sort')[1], { date: -1, createdAt: -1, _id: -1 });
});

test('账本版本变化或无效分页参数时拒绝结果', async () => {
  const changed = createHarness({ pages: records(1), revisions: [7, 8] });
  await assert.rejects(changed.handler.searchRecords('user', { ledgerId: 'ledger-1' }), { code: 'RECORD_SNAPSHOT_CHANGED' });
  const invalid = createHarness();
  await assert.rejects(invalid.handler.searchRecords('user', { ledgerId: 'ledger-1', pageSize: 51 }), { code: 'INVALID_PAGE_SIZE' });
  await assert.rejects(invalid.handler.searchRecords('user', { ledgerId: 'ledger-1', cursor: { id: 'old', date: '2026-11-01' } }), { code: 'INVALID_RECORD_CURSOR' });
});

test('分类及个人账户证据按原始身份筛选且汇总一致', async () => {
  const harness = createHarness();
  await harness.handler.searchRecords('user', { ledgerId: 'ledger-1', type: 'expense',
    categoryId: 'cat-1', categoryName: '旧名',
    accountIdentity: { id: 'same-id', scope: 'personal', ownerOpenid: 'member-1' }, accountName: '同名账户',
    start: '2026-11-01', end: '2026-11-09' });
  for (const stages of harness.pipelines) {
    const base = stages[0][1];
    assert.equal(base.categoryId, 'cat-1');
    assert.equal(base.accountId, 'same-id');
    assert.equal(base.accountScope, 'personal');
    assert.equal(base.accountOwnerOpenid, 'member-1');
    assert.equal(stages.some(s => s[0] === 'lookup'), false);
  }
});
