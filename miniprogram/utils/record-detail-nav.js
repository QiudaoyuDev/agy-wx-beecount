// miniprogram/utils/record-detail-nav.js
// 账单详情页统一跳转与一次性预填充快照工具（消费即焚、跨账本安全）。

const PREFILL_TTL_MS = 10 * 1000;

function trimText(value) {
  return String(value == null ? '' : value).trim();
}

/**
 * 基于列表项与当前上下文构建详情页预填充快照。
 * 跨账本场景（如资产详情页流水）在无法确认所属账本名时不透传当前账本名，避免张冠李戴。
 */
function buildRecordDetailPrefill(item, options = {}) {
  if (!item || typeof item !== 'object') return null;
  const recordId = trimText(item._id || item.id);
  if (!recordId) return null;

  const resolvedLedgerId = trimText(item.ledgerId || options.ledgerId);
  const currentLedger = options.currentLedger || null;
  const matchesCurrentLedger = Boolean(
    resolvedLedgerId && currentLedger && trimText(currentLedger._id) === resolvedLedgerId
  );

  const ledgerName = trimText(
    options.ledgerName ||
    item.ledgerName ||
    (matchesCurrentLedger ? currentLedger.name : '')
  );
  const ledgerType = trimText(
    options.ledgerType ||
    item.ledgerType ||
    (matchesCurrentLedger ? currentLedger.type : '')
  );

  const ownerOpenid = trimText(item.ownerOpenid);
  const currentOpenid = trimText(options.currentOpenid);
  const currentUser = options.currentUser || null;
  const isSelf = Boolean(ownerOpenid && currentOpenid && ownerOpenid === currentOpenid);

  const memberName = trimText(item.memberName) ||
    (isSelf && currentUser ? trimText(currentUser.nickName) : '');
  const memberAvatar = trimText(item.memberAvatar) ||
    (isSelf && currentUser ? trimText(currentUser.avatarUrl) : '');

  const now = typeof options.now === 'number' ? options.now : Date.now();
  return {
    recordId,
    ledgerId: resolvedLedgerId,
    ledgerName,
    ledgerType,
    createdAt: now,
    record: {
      _id: recordId,
      id: recordId,
      ledgerId: resolvedLedgerId,
      type: item.type || 'expense',
      amount: item.amount,
      categoryName: item.categoryName || '',
      categoryIcon: item.categoryIcon || '',
      date: item.date || '',
      time: item.time || '',
      account: item.account || '',
      toAccount: item.toAccount || '',
      accountId: item.accountId || '',
      toAccountId: item.toAccountId || '',
      accountMeta: item.accountMeta || null,
      note: item.note || '',
      tags: Array.isArray(item.tags) ? item.tags.slice() : [],
      ownerOpenid,
      memberName,
      memberAvatar,
      attachmentUrl: item.attachmentUrl || '',
      // familyDisplay: item.familyDisplay || null,
      // incomeOwnerName: item.incomeOwnerName || '',
    },
  };
}

function stageRecordDetailPrefill(app, item, options = {}) {
  const globalData = app && app.globalData;
  const prefill = buildRecordDetailPrefill(item, {
    ...options,
    currentLedger: options.currentLedger !== undefined ? options.currentLedger : (globalData && globalData.currentLedger),
    currentOpenid: options.currentOpenid !== undefined ? options.currentOpenid : (globalData && globalData.openid),
    currentUser: options.currentUser !== undefined ? options.currentUser : (globalData && globalData.user),
  });
  if (globalData) {
    globalData.pendingRecordDetailPrefill = prefill;
  }
  return prefill;
}

function consumeRecordDetailPrefill(app, recordId, now = Date.now()) {
  const globalData = app && app.globalData;
  if (!globalData || !globalData.pendingRecordDetailPrefill) return null;
  const pending = globalData.pendingRecordDetailPrefill;
  // 消费即焚：无论是否匹配或超时都立即清空，防止残留污染下一次深链打开。
  globalData.pendingRecordDetailPrefill = null;
  const targetId = trimText(recordId);
  if (!targetId || pending.recordId !== targetId) return null;
  if (typeof pending.createdAt === 'number' && now - pending.createdAt > PREFILL_TTL_MS) {
    return null;
  }
  return pending;
}

function navigateToRecordDetail({
  app,
  item,
  ledgerId = '',
  ledgerName = '',
  ledgerType = '',
  wxApi = typeof wx !== 'undefined' ? wx : null,
} = {}) {
  if (!item || typeof item !== 'object') return false;
  const recordId = trimText(item._id || item.id);
  if (!recordId) return false;

  const resolvedLedgerId = trimText(item.ledgerId || ledgerId);
  stageRecordDetailPrefill(app, item, {
    ledgerId: resolvedLedgerId,
    ledgerName,
    ledgerType,
  });

  if (wxApi && typeof wxApi.navigateTo === 'function') {
    wxApi.navigateTo({
      url: `/pkg-record/record/detail?id=${recordId}&ledgerId=${resolvedLedgerId}`,
    });
    return true;
  }
  return false;
}

module.exports = {
  PREFILL_TTL_MS,
  buildRecordDetailPrefill,
  stageRecordDetailPrefill,
  consumeRecordDetailPrefill,
  navigateToRecordDetail,
};
