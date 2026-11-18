const test = require('node:test');
const assert = require('node:assert/strict');
const { dailyNetWorth } = require('../cloudfunctions/yueji/shared/net-worth');

test('按期初余额及账户交易计算每日净资产，转账不改变总额', () => {
  const accounts = [
    { id: 'a', initialCents: 10000, kind: 'asset' },
    { id: 'b', initialCents: 0, kind: 'asset' },
    { id: 'c', initialCents: -2000, kind: 'liability' },
  ];
  const records = [
    { date: '2026-01-01', type: 'expense', accountId: 'a', amountCents: 500 },
    { date: '2026-01-02', type: 'transfer', accountId: 'a', toAccountId: 'b', amountCents: 2000 },
    { date: '2026-01-03', type: 'income', accountId: 'a', amountCents: 1000 },
  ];
  assert.deepEqual(dailyNetWorth(accounts, records, '2026-01-02', '2026-01-03'), [
    { date: '2026-01-02', assetsCents: 9500, liabilitiesCents: -2000, netCents: 7500 },
    { date: '2026-01-03', assetsCents: 10500, liabilitiesCents: -2000, netCents: 8500 },
  ]);
});

test('按账户类型归类，信用卡溢缴计入资产', () => {
  const accounts = [
    { id: 'a', initialCents: -100, kind: 'asset' },
    { id: 'b', initialCents: 300, kind: 'credit' },
    { id: 'c', initialCents: -500, kind: 'liability' },
  ];
  assert.deepEqual(dailyNetWorth(accounts, [], '2026-01-01', '2026-01-01')[0],
    { date: '2026-01-01', assetsCents: 200, liabilitiesCents: -500, netCents: -300 });
});

test('拒绝缺失账户和无效金额，避免给出错误趋势', () => {
  assert.throws(() => dailyNetWorth([{ id: 'a', initialCents: 0, kind: 'asset' }], [
    { date: '2026-01-01', type: 'transfer', accountId: 'a', toAccountId: 'missing', amountCents: 1 },
  ], '2026-01-01', '2026-01-01'));
  assert.throws(() => dailyNetWorth([{ id: 'a', initialCents: 0, kind: 'asset' }], [
    { date: '2026-01-01', type: 'income', accountId: 'a', amountCents: 0.5 },
  ], '2026-01-01', '2026-01-01'));
});

test('估值账户使用当前估值，不累计交易', () => {
  const accounts = [{ id: 'i', initialCents: 20000, kind: 'asset', valuationOnly: true }];
  const records = [{ date: '2026-01-01', type: 'expense', accountId: 'i', amountCents: 1000 }];
  assert.equal(dailyNetWorth(accounts, records, '2026-01-01', '2026-01-01')[0].netCents, 20000);
});

test('账户删除和恢复按日期影响趋势，转账双方始终参与余额回放', () => {
  const accounts = [
    { id: 'a', initialCents: 10000, kind: 'asset', statusChanges: [
      { date: '2026-01-02', deleted: true },
      { date: '2026-01-04', deleted: false },
    ] },
    { id: 'b', initialCents: 0, kind: 'asset' },
  ];
  const records = [{ date: '2026-01-01', type: 'transfer', accountId: 'a', toAccountId: 'b', amountCents: 3000 }];
  const points = dailyNetWorth(accounts, records, '2026-01-01', '2026-01-04');
  assert.deepEqual(points.map(point => point.netCents), [10000, 3000, 3000, 10000]);
});

test('连续删除恢复同一天时采用最后一次状态，负债和溢缴按原有符号计入', () => {
  const accounts = [
    { id: 'credit', initialCents: 500, kind: 'credit', statusChanges: [
      { date: '2026-01-02', deleted: true },
      { date: '2026-01-02', deleted: false },
      { date: '2026-01-03', deleted: true },
    ] },
    { id: 'loan', initialCents: -2000, kind: 'liability' },
  ];
  const points = dailyNetWorth(accounts, [], '2026-01-01', '2026-01-03');
  assert.deepEqual(points.map(point => point.netCents), [-1500, -1500, -2000]);
});
