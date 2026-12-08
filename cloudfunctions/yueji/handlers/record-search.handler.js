// 账单搜索专用查询。列表、总数和汇总使用相同的筛选表达式。
const { db, _, $, ok, getLedgerForUser, getLedgerRole, assertReadable,
  getRecordById, getUsersByOpenids, resolveUsersAvatarUrls } = require('../shared/helpers');
const { assertLedgerActive } = require('../shared/ledger-state');
const { attachRecordAccounts, attachRecordOwner } = require('./record.handler');

function searchError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function checkLedger(openid, ledger, revision) {
  assertReadable(getLedgerRole(openid, ledger));
  assertLedgerActive(ledger);
  if (ledger.categoryRepairState) throw searchError('CATEGORY_REPAIR_IN_PROGRESS');
  if (ledger.categoryDeletionId) throw searchError('CATEGORY_DELETION_IN_PROGRESS');
  if (!Number.isInteger(ledger.syncRevision) ||
      (revision !== undefined && ledger.syncRevision !== revision)) {
    throw searchError('RECORD_SNAPSHOT_CHANGED');
  }
}

function nonEmpty(value, fallback) {
  return { $cond: [{ $gt: [{ $strLenCP: { $ifNull: [value, ''] } }, 0] }, value, fallback] };
}

// 按记录自身作用域和账户所有者查找当前名称，旧记录依次尝试个人和账本账户。
function accountNameExpression(side, ledger) {
  const prefix = side === 'to' ? 'toAccount' : 'account';
  const matches = `$__search_${side}`;
  const scope = `$${prefix}Scope`;
  const owner = nonEmpty(`$${prefix}OwnerOpenid`, { $literal: ledger.ownerOpenid || '' });
  const personal = { $filter: { input: matches, as: 'account', cond: { $and: [
    { $ne: ['$$account.scope', 'ledger'] }, { $eq: ['$$account.ownerOpenid', owner] },
  ] } } };
  const ledgerAccounts = { $filter: { input: matches, as: 'account', cond: { $and: [
    { $eq: ['$$account.scope', 'ledger'] }, { $eq: ['$$account.ledgerId', { $literal: ledger._id }] },
  ] } } };
  const personalName = { $arrayElemAt: [personal, 0] };
  const ledgerName = { $arrayElemAt: [ledgerAccounts, 0] };
  return { $cond: [{ $gt: [{ $strLenCP: { $ifNull: [`$${prefix}Id`, ''] } }, 0] }, { $let: { vars: { selected: { $switch: { branches: [
    { case: { $eq: [scope, 'ledger'] }, then: ledgerName },
    { case: { $eq: [scope, 'personal'] }, then: personalName },
  ], default: { $ifNull: [personalName, ledgerName] } } } },
  in: nonEmpty('$$selected.name', { $ifNull: [`$${prefix}`, ''] }) } }, { $ifNull: [`$${prefix}`, ''] }] };
}

function buildPipeline(baseQuery, filters, ledger) {
  let query = db.collection('records').aggregate().match(baseQuery);
  const conditions = [];
  if (filters.accountName) {
    query = query.lookup({ from: 'accounts', localField: 'accountId', foreignField: 'id', as: '__search_from' })
      .lookup({ from: 'accounts', localField: 'toAccountId', foreignField: 'id', as: '__search_to' });
    const name = { $literal: filters.accountName };
    conditions.push({ $or: [
      { $eq: [accountNameExpression('from', ledger), name] },
      { $eq: [accountNameExpression('to', ledger), name] },
    ] });
  }
  if (filters.categoryName) {
    conditions.push({ $eq: [nonEmpty('$categoryName', { $ifNull: ['$parentCategory', ''] }),
      { $literal: filters.categoryName }] });
  } else if (filters.keyword) {
    const keyword = { $literal: filters.keyword.toLowerCase() };
    const contains = value => ({ $gte: [{ $indexOfCP: [{ $toLower: value }, keyword] }, 0] });
    conditions.push({ $or: [
      contains({ $ifNull: ['$note', ''] }),
      contains({ $ifNull: ['$categoryName', ''] }),
      contains({ $toString: { $ifNull: ['$amount', 0] } }),
    ] });
  }
  if (conditions.length) {
    query = query.addFields({ __search_match: { $and: conditions } }).match({ __search_match: true });
  }
  return query;
}

async function searchRecords(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  checkLedger(openid, ledger);
  const revision = ledger.syncRevision;
  const pageSize = data.pageSize === undefined ? 50 : Number(data.pageSize);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50) throw searchError('INVALID_PAGE_SIZE');
  if (data.type && !['all', 'income', 'expense', 'transfer'].includes(data.type)) throw searchError('INVALID_RECORD_TYPE');
  for (const key of ['keyword', 'categoryName', 'accountName']) {
    if (data[key] !== undefined && (typeof data[key] !== 'string' || data[key].length > 100)) throw searchError('INVALID_SEARCH_FILTER');
  }
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?$/.test(value);
  if ((data.start || data.end) && (!validDate(data.start) || !validDate(data.end) || data.start >= data.end)) {
    throw searchError('INVALID_RECORD_DATE');
  }
  const filters = {
    keyword: (data.keyword || '').trim(), categoryName: data.categoryName || '', accountName: data.accountName || '',
  };
  const base = { ledgerId: ledger._id };
  if (data.type && data.type !== 'all') base.type = data.type;
  if (data.categoryId !== undefined) {
    if (typeof data.categoryId !== 'string' || !data.categoryId || data.categoryId.length > 128 ||
        !['income', 'expense'].includes(data.type)) throw searchError('INVALID_SEARCH_FILTER');
    base.categoryId = data.categoryId;
    filters.categoryName = '';
  }
  if (data.accountIdentity !== undefined) {
    const identity = data.accountIdentity;
    if (!identity || typeof identity.id !== 'string' || !identity.id || identity.id.length > 128 ||
        !['personal', 'ledger'].includes(identity.scope) ||
        !['income', 'expense'].includes(data.type) ||
        (identity.scope === 'personal' && (typeof identity.ownerOpenid !== 'string' || !identity.ownerOpenid || identity.ownerOpenid.length > 128))) {
      throw searchError('INVALID_SEARCH_FILTER');
    }
    base.accountId = identity.id;
    base.accountScope = identity.scope;
    if (identity.scope === 'personal') base.accountOwnerOpenid = identity.ownerOpenid;
    filters.accountName = '';
  }
  if (data.start && data.end) base.date = _.gte(data.start).and(_.lt(data.end));
  let pageQuery = base;
  if (data.cursor) {
    if (!data.cursor.id || !data.cursor.date || !Number.isInteger(data.expectedRevision)) throw searchError('INVALID_RECORD_CURSOR');
    if (data.expectedRevision !== revision) throw searchError('RECORD_SNAPSHOT_CHANGED');
    const cursorRecord = await getRecordById(data.cursor.id);
    if (!cursorRecord || cursorRecord.ledgerId !== ledger._id || cursorRecord.date !== data.cursor.date || !cursorRecord.createdAt) {
      throw searchError('INVALID_RECORD_CURSOR');
    }
    pageQuery = _.and([base, _.or([
      { date: _.lt(data.cursor.date) },
      { date: data.cursor.date, createdAt: _.lt(cursorRecord.createdAt) },
      { date: data.cursor.date, createdAt: cursorRecord.createdAt, _id: _.lt(data.cursor.id) },
    ])]);
  } else if (data.expectedRevision !== undefined && data.expectedRevision !== revision) {
    throw searchError('RECORD_SNAPSHOT_CHANGED');
  }
  const includeSummary = !data.cursor;
  const pagePromise = buildPipeline(pageQuery, filters, ledger)
    .sort({ date: -1, createdAt: -1, _id: -1 }).limit(pageSize + 1)
    .project({ __search_from: 0, __search_to: 0, __search_match: 0 }).end();
  const summaryPromise = includeSummary ? buildPipeline(base, filters, ledger)
    .group({ _id: '$type', count: $.sum(1), total: $.sum($.floor($.add([$.multiply(['$amount', 100]), 0.5]))) }).end() : null;
  const [pageResult, summaryResult] = await Promise.all([pagePromise, summaryPromise]);
  if (!pageResult || !Array.isArray(pageResult.list) || (includeSummary && (!summaryResult || !Array.isArray(summaryResult.list)))) {
    throw searchError('SEARCH_QUERY_FAILED');
  }
  const rows = pageResult.list;
  const hasMore = rows.length > pageSize;
  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  const ownerMap = await resolveUsersAvatarUrls(await getUsersByOpenids(page.map(item => item.ownerOpenid)));
  const records = await attachRecordAccounts(page, ledger);
  const finalLedger = await getLedgerForUser(openid, ledger._id);
  checkLedger(openid, finalLedger, revision);
  const result = {
    records: records.map(item => attachRecordOwner(item, ownerMap, openid)),
    hasMore, nextCursor: hasMore && last ? { date: last.date, id: last._id } : null,
    snapshotRevision: revision,
  };
  if (includeSummary) {
    result.totalCount = 0;
    result.summary = { income: 0, expense: 0 };
    for (const group of summaryResult.list) {
      result.totalCount += Number(group.count || 0);
      if (group._id === 'income' || group._id === 'expense') result.summary[group._id] = Number(group.total || 0) / 100;
    }
  }
  return ok(result);
}

module.exports = { searchRecords, buildPipeline, accountNameExpression };
