// 金额均以分表示；负债期初余额为负值，收入增加余额，支出减少余额。
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function dailyNetWorth(accounts, records, startDate, endDate) {
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) throw new Error('INVALID_DATE_RANGE');
  const startMs = Date.parse(startDate + 'T00:00:00Z');
  const endMs = Date.parse(endDate + 'T00:00:00Z');
  if ((endMs - startMs) / 86400000 > 3660) throw new Error('DATE_RANGE_TOO_LARGE');
  const balances = new Map();
  for (const account of accounts) {
    if (!account.id || balances.has(account.id) || !Number.isSafeInteger(account.initialCents) || !['asset', 'liability', 'credit'].includes(account.kind)) throw new Error('INVALID_ACCOUNT');
    balances.set(account.id, {
      kind: account.kind,
      cents: account.initialCents,
      valuationOnly: account.valuationOnly === true,
      createdDate: account.createdDate || "0000-00-00",
      statusChanges: account.statusChanges || [],
    });
  }
  const ordered = records.map((record) => {
    if (!validDate(record.date) || !Number.isSafeInteger(record.amountCents) || record.amountCents <= 0 || !['income', 'expense', 'transfer'].includes(record.type) || !balances.has(record.accountId)) throw new Error('INVALID_TRANSACTION');
    if (record.type === 'transfer' && (!balances.has(record.toAccountId) || record.toAccountId === record.accountId)) throw new Error('INVALID_TRANSFER');
    return record;
  }).sort((a, b) => a.date.localeCompare(b.date));
  let index = 0;
  const apply = (record) => {
    const source = balances.get(record.accountId);
    if (!source.valuationOnly) source.cents += record.type === 'income' ? record.amountCents : -record.amountCents;
    if (!Number.isSafeInteger(source.cents)) throw new Error('AMOUNT_OVERFLOW');
    if (record.type === 'transfer') {
      const target = balances.get(record.toAccountId);
      if (!target.valuationOnly) target.cents += record.amountCents;
      if (!Number.isSafeInteger(target.cents)) throw new Error('AMOUNT_OVERFLOW');
    }
  };
  const results = [];
  for (let dayMs = startMs; dayMs <= endMs; dayMs += 86400000) {
    const date = new Date(dayMs).toISOString().slice(0, 10);
    while (index < ordered.length && ordered[index].date <= date) {
      const record = ordered[index++];
      if (record.date >= balances.get(record.accountId).createdDate) apply(record);
    }
    let assetsCents = 0;
    let liabilitiesCents = 0;
    for (const balance of balances.values()) {
      if (date < balance.createdDate) continue;
      const status = balance.statusChanges.filter(change => change.date <= date).slice(-1)[0];
      if (status && status.deleted) continue;
      if (balance.kind === 'asset' || (balance.kind === 'credit' && balance.cents > 0)) assetsCents += balance.cents;
      else liabilitiesCents += balance.cents;
    }
    if (![assetsCents, liabilitiesCents, assetsCents + liabilitiesCents].every(Number.isSafeInteger)) throw new Error('AMOUNT_OVERFLOW');
    results.push({ date, assetsCents, liabilitiesCents, netCents: assetsCents + liabilitiesCents });
  }
  return results;
}

module.exports = { dailyNetWorth };
