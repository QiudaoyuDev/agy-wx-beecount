const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const originalLoad = Module._load;
const rows = [
  { _id: '1', ledgerId: 'ledger', date: '2025-02-05', type: 'income', amount: 30 },
  { _id: '2', ledgerId: 'ledger', date: '2025-02-20', type: 'income', amount: 20 },
  { _id: '3', ledgerId: 'ledger', date: '2025-02-20', type: 'expense', amount: 10 },
  { _id: '4', ledgerId: 'ledger', date: '2025-02-20', type: 'transfer', amount: 99 },
];
const command = {
  gte: start => ({ and: end => ({ start, end: end.end }) }),
  lt: end => ({ end }),
  in: values => ({ values }),
};
const db = { collection(name) { return { where(query) {
  const builder = { field() { return this; }, orderBy() { return this; }, skip() { return this; }, limit() { return this; }, async get() {
    if (name !== 'records') return { data: [] };
    return { data: rows.filter(r => r.ledgerId === query.ledgerId && (!query.date || (r.date >= query.date.start && r.date < query.date.end))) };
  } };
  return builder;
} }; } };
const ledger = { _id: 'ledger', name: '合成账本', type: 'personal', syncRevision: 1 };
const makeDateText = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addMonth = (year, month, delta) => { const date = new Date(Date.UTC(year, month - 1 + delta, 1)); return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 }; };
const fake = { db, _: command, ok: data => ({ data }), getLedgerForUser: async () => ledger, getLedgerRole: () => 'owner', assertReadable() {}, getUsersByOpenids: async () => ({}), getCurrentMonthRange: () => ({ year: 2025, month: 2, day: 10, start: '2025-02-01', end: '2025-03-01' }), makeDateText, addMonth };
Module._load = function(request, parent, isMain) {
  if (request === '../shared/helpers' && parent.filename.endsWith('/analysis.handler.js')) return fake;
  return originalLoad.apply(this, arguments);
};
let handler;
try { handler = require('../cloudfunctions/yueji/handlers/analysis.handler'); } finally { Module._load = originalLoad; }

test('当月和全年总额包含未来日期记录，与全部及明细月份口径一致，转账不算收支', async () => {
  const results = await Promise.all(['month', 'year', 'all'].map(mode => handler.getAnalysis('user', { ledgerId: 'ledger', mode, anchor: mode === 'year' ? '2025' : '2025-02', analysisView: true })));
  for (const { data } of results) {
    assert.equal(data.overview.income, 50); assert.equal(data.overview.expense, 10); assert.equal(data.overview.incomeCount, 2);
    assert.equal(data.incomeCount, 2); assert.equal(data.accounts.reduce((sum, x) => sum + x.amount, 0), 10);
  }
  const monthly = results[0].data;
  assert.deepEqual(monthly.comparisonRange, { start: '2025-01-01', end: '2025-02-01' });
  assert.deepEqual(results[1].data.comparisonRange, { start: '2024-01-01', end: '2025-01-01' });
  assert.equal(monthly.range.end, '2025-03-01');
  assert.equal(monthly.recentMonths.at(-1).expense, 10);
  assert.equal(monthly.trend.reduce((sum, item) => sum + item.income, 0), 30);
});
