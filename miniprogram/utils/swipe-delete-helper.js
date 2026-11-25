/**
 * 账单列表左滑删除物理阈值与数据辅助工具
 * 供明细首页、账单搜索页及单元测试复用。
 */

const DEFAULT_WINDOW_WIDTH = 375;
const ACTION_WIDTH_RPX = 160;
const CLOSE_DELTA_PX = 24;

/**
 * 根据视口宽度与页面左右总留白（rpx）计算左滑删除物理阈值（px）
 * @param {number} windowWidth
 * @param {number} horizontalInsetRpx
 */
function computeSwipeMetrics(windowWidth, horizontalInsetRpx = 68) {
  const safeWidth = Number.isFinite(Number(windowWidth)) && Number(windowWidth) > 0
    ? Number(windowWidth)
    : DEFAULT_WINDOW_WIDTH;
  const safeInsetRpx = Number.isFinite(Number(horizontalInsetRpx)) && Number(horizontalInsetRpx) >= 0
    ? Number(horizontalInsetRpx)
    : 68;

  const actionWidthPx = Math.round((safeWidth * ACTION_WIDTH_RPX) / 750);
  const snapThresholdPx = Math.round(actionWidthPx * 0.5);
  const rowWidthPx = Math.max(actionWidthPx + 20, Math.round(safeWidth - (safeWidth * safeInsetRpx) / 750));
  const directDeleteThresholdPx = rowWidthPx * 0.5;

  return {
    actionWidthPx,
    snapThresholdPx,
    rowWidthPx,
    directDeleteThresholdPx,
    closeDeltaPx: CLOSE_DELTA_PX,
  };
}

/**
 * 根据松手位置与起始态判定左滑结果
 * @returns {'direct-delete' | 'open' | 'close'}
 */
function resolveSwipeOutcome({
  offsetX = 0,
  startOffset = 0,
  actionWidthPx = 80,
  snapThresholdPx = 40,
  directDeleteThresholdPx = 170.5,
  closeDeltaPx = CLOSE_DELTA_PX,
} = {}) {
  const dragDist = Math.max(0, -Number(offsetX || 0));
  if (dragDist >= Number(directDeleteThresholdPx)) {
    return 'direct-delete';
  }
  if (Number(startOffset) < 0) {
    return dragDist <= Math.max(0, Number(actionWidthPx) - Number(closeDeltaPx)) ? 'close' : 'open';
  }
  return dragDist >= Number(snapThresholdPx) ? 'open' : 'close';
}

/**
 * 从首页日期分组列表中不可变移除指定账单，并重算当日收支小计（整数分精度）
 */
function removeRecordFromGroupedRecords(groupedRecords, recordId) {
  if (!Array.isArray(groupedRecords) || !recordId) {
    return { groupedRecords: Array.isArray(groupedRecords) ? groupedRecords : [], removed: false };
  }

  let removed = false;
  const nextGroups = [];

  for (let i = 0; i < groupedRecords.length; i++) {
    const group = groupedRecords[i];
    if (!group || !Array.isArray(group.items)) {
      nextGroups.push(group);
      continue;
    }

    const nextItems = group.items.filter((item) => {
      const id = item && (item.id || item._id);
      if (id === recordId) {
        removed = true;
        return false;
      }
      return true;
    });

    if (nextItems.length === 0) {
      continue;
    }

    if (nextItems.length === group.items.length) {
      nextGroups.push(group);
      continue;
    }

    let dayExpenseCents = 0;
    let dayIncomeCents = 0;
    for (let j = 0; j < nextItems.length; j++) {
      const item = nextItems[j];
      const cents = Math.round((Number(item && item.amount) || 0) * 100);
      if (item && (item.isExpense || item.type === 'expense')) {
        dayExpenseCents += cents;
      } else if (item && (item.isIncome || item.type === 'income')) {
        dayIncomeCents += cents;
      }
    }

    const dayExpense = dayExpenseCents / 100;
    const dayIncome = dayIncomeCents / 100;
    nextGroups.push({
      ...group,
      items: nextItems,
      dayExpense,
      dayIncome,
      dayExpenseFormatted: dayExpense.toFixed(2),
      dayIncomeFormatted: dayIncome.toFixed(2),
    });
  }

  return { groupedRecords: nextGroups, removed };
}

module.exports = {
  DEFAULT_WINDOW_WIDTH,
  ACTION_WIDTH_RPX,
  CLOSE_DELTA_PX,
  computeSwipeMetrics,
  resolveSwipeOutcome,
  removeRecordFromGroupedRecords,
};
