const test = require('node:test');
const assert = require('node:assert/strict');

function createHarness() {
  const app = { globalData: { openid: 'synthetic-user', currentLedger: { _id: 'ledger-a', role: 'owner' } } };
  const pagePath = require.resolve('../miniprogram/pkg-record/record/voice');
  const cloud = require('../miniprogram/utils/cloud');
  const storage = new Map();
  const calls = [];
  let page;
  let categories = async ({ ledgerId }) => ({ categories: [
    { type: 'expense', _id: ledgerId + '-food', name: '餐饮' },
    { type: 'expense', _id: ledgerId + '-other', name: '其他' },
  ] });
  let accounts = async () => ({ accounts: [{ id: 'alipay', name: '支付宝', scope: 'personal' }] });
  let submit = async ({ operationId, records }) => ({
    status: 'committed', operationId, count: records.length, recordIds: records.map((_, i) => 'bill-' + i),
  });
  const original = cloud.callCloud;
  cloud.callCloud = async (route, payload) => {
    if (route === 'category/list') return categories(payload);
    if (route === 'asset/accounts/get') return accounts(payload);
    calls.push({ route, payload: structuredClone(payload) });
    return submit(payload);
  };
  global.getApp = () => app;
  global.Page = (settings) => { page = settings; };
  global.wx = {
    showToast() {},
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => { storage.set(key, structuredClone(value)); },
    removeStorageSync: (key) => storage.delete(key),
  };
  delete require.cache[pagePath];
  require(pagePath);
  cloud.callCloud = original;
  return {
    app, calls, storage,
    setSubmit: (fn) => { submit = fn; },
    setAccounts: (fn) => { accounts = fn; },
    setCategories: (fn) => { categories = fn; },
    createPage: () => ({ ...page, data: structuredClone(page.data), _contextRequestSeq: 0,
      setData(fields) { Object.assign(this.data, fields); },
    }),
  };
}

test('账本数据慢加载仍可先解析，账户补齐后歧义须逐笔处理', async () => {
  const harness = createHarness();
  const page = harness.createPage();
  let resolveAccounts;
  harness.setAccounts(() => new Promise(resolve => { resolveAccounts = resolve; }));
  const loading = page.syncLedgerContext();
  page.setData({ transcript: '午饭大约30元支付宝支付' });
  page.onTapParse();
  assert.equal(page.data.canSubmit, false);
  await page.submitRecords();
  assert.equal(harness.calls.length, 0);
  resolveAccounts({ accounts: [{ id: 'alipay', name: '支付宝', scope: 'personal' }] });
  await loading;
  assert.equal(page.data.records[0].accountId, 'alipay');
  assert.equal(page.data.canSubmit, false);
  page.onAmountInput({ currentTarget: { dataset: { index: 0 } }, detail: { value: '28.75' } });
  assert.equal(page.data.canSubmit, true);
  await page.submitRecords();
  assert.equal(harness.calls[0].route, 'record/batch-create-v2');
  assert.equal(harness.calls[0].payload.records[0].amount, 28.75);
});

test('提交丢失回执后重进，原批次原载荷恢复，旧账本草稿不可跨账本提交', async () => {
  const harness = createHarness();
  const page = harness.createPage();
  await page.syncLedgerContext();
  page.setData({ transcript: '午饭30元' });
  page.onTapParse();
  harness.setSubmit(async () => { throw new Error('响应丢失'); });
  await page.submitRecords();
  assert.equal(page.data.stage, 'pending');
  assert.equal(harness.storage.size, 1);
  const resumed = harness.createPage();
  await resumed.syncLedgerContext();
  assert.equal(resumed.data.stage, 'pending');
  harness.setSubmit(async ({ operationId }) => ({ status: 'committed', operationId, count: 1, recordIds: ['bill-1'] }));
  await resumed.resumePendingBatch();
  assert.equal(resumed.data.stage, 'done');
  assert.deepEqual(harness.calls[0], harness.calls[1]);
  assert.equal(harness.storage.size, 0);

  resumed.recordAnother();
  resumed.setData({ transcript: '午饭40元' });
  resumed.onTapParse();
  harness.app.globalData.currentLedger = { _id: 'ledger-b', role: 'owner' };
  await resumed.submitRecords();
  assert.equal(harness.calls.length, 2);
  assert.notEqual(resumed.data.stage, 'done');
});

test('混合草稿仅在移除或修正疑问项之后整体提交，限制 30 笔', async () => {
  const harness = createHarness();
  const page = harness.createPage();
  await page.syncLedgerContext();
  page.setData({ transcript: '早餐8元，买了牛奶忘了金额' });
  page.onTapParse();
  assert.equal(page.data.records.length, 2);
  assert.equal(page.data.canSubmit, false);
  page.onDeleteRecord({ currentTarget: { dataset: { index: 1 } } });
  assert.equal(page.data.canSubmit, true);
  await page.submitRecords();
  assert.equal(harness.calls[0].payload.records.length, 1);

  page.recordAnother();
  page.setData({ transcript: Array.from({ length: 31 }, () => '打车12元').join('；') });
  page.onTapParse();
  assert.equal(page.data.records.length, 31);
  assert.equal(page.data.batchLimitExceeded, true);
  assert.equal(page.data.canSubmit, false);
  await page.submitRecords();
  assert.equal(harness.calls.length, 1);
  page.onDeleteRecord({ currentTarget: { dataset: { index: 30 } } });
  assert.equal(page.data.canSubmit, true);
  await page.submitRecords();
  assert.equal(harness.calls[1].payload.records.length, 30);
});

test('业务拒绝恢复草稿，畸形回执保留待确认，错账本存储不可提交', async () => {
  const harness = createHarness();
  const page = harness.createPage();
  await page.syncLedgerContext();
  page.setData({ transcript: '午饭30元支付宝' });
  page.onTapParse();
  harness.setSubmit(async ({ operationId }) => ({ status: 'committed', operationId, count: 1 }));
  await page.submitRecords();
  assert.equal(page.data.stage, 'pending');
  assert.equal(harness.storage.size, 1);
  harness.setSubmit(async ({ operationId }) => ({
    status: 'rejected', operationId, code: 'ASSET_ACCOUNT_NOT_FOUND', row: 1,
  }));
  await page.resumePendingBatch();
  assert.equal(page.data.stage, 'confirm');
  assert.equal(page.data.canSubmit, false);
  assert.ok(page.data.records[0].issues.includes('ACCOUNT_UNRESOLVED'));
  assert.equal(harness.storage.size, 0);
  assert.deepEqual(harness.calls[0], harness.calls[1]);

  const saved = harness.calls[0].payload;
  harness.storage.set('voice_pending_batch:synthetic-user:ledger-a', { ...saved, ledgerId: 'ledger-b' });
  const blocked = harness.createPage();
  await blocked.syncLedgerContext();
  await blocked.resumePendingBatch();
  assert.equal(blocked.data.stage, 'storageError');
  assert.equal(harness.calls.length, 2);
});
