// miniprogram/utils/record-pager.js
// 统一安全游标分页器与半开区间日期工具，兼容单页轻量 mock 与服务端 snapshotRevision 围栏。
const { callCloud } = require("./cloud");

function addOneDayYMD(ymd) {
  if (typeof ymd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  if (!Number.isFinite(dt.getTime())) return "";
  return dt.toISOString().slice(0, 10);
}

async function fetchAllRecords(params = {}, options = {}) {
  const {
    maxPages = 1000,
    throwOnLimit = true,
    onPage,
    callCloud: customCallCloud,
    ...cloudOptions
  } = options;
  const invokeCloud = typeof customCallCloud === "function" ? customCallCloud : callCloud;

  const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 50));
  const records = [];
  let cursor = null;
  let hasMore = true;
  let pageCount = 0;
  let snapshotRevision;
  let truncated = false;
  const seenCursors = new Set();

  while (hasMore) {
    if (pageCount >= maxPages) {
      if (throwOnLimit) {
        throw new Error("记录分页超过安全上限");
      }
      truncated = true;
      break;
    }

    pageCount += 1;
    const payload = {
      ...params,
      pageSize,
    };
    if (cursor) {
      payload.cursor = cursor;
    }
    if (snapshotRevision !== undefined) {
      payload.expectedRevision = snapshotRevision;
    }

    const res = await invokeCloud("record/list", payload, cloudOptions);
    const list = (res && Array.isArray(res.records)) ? res.records : [];

    if (res && Number.isInteger(res.snapshotRevision)) {
      if (snapshotRevision === undefined) {
        snapshotRevision = res.snapshotRevision;
      } else if (snapshotRevision !== res.snapshotRevision) {
        throw new Error("记录快照已变化");
      }
    }

    records.push(...list);

    const nextHasMore = Boolean(res && res.hasMore === true);
    if (typeof onPage === "function") {
      onPage({ pageCount, recordsCount: records.length, hasMore: nextHasMore });
    }

    if (!nextHasMore) {
      hasMore = false;
      break;
    }

    const next = res.nextCursor;
    if (
      !list.length ||
      !next ||
      typeof next.date !== "string" ||
      !next.date.trim() ||
      typeof next.id !== "string" ||
      !next.id.trim()
    ) {
      throw new Error("记录分页缺少游标");
    }
    if (cursor && next.date > cursor.date) {
      throw new Error("记录分页日期倒退");
    }
    const cursorKey = JSON.stringify([next.date, next.id]);
    if (seenCursors.has(cursorKey)) {
      throw new Error("记录分页游标重复");
    }
    seenCursors.add(cursorKey);
    cursor = next;
  }

  return {
    records,
    snapshotRevision,
    truncated,
  };
}

module.exports = {
  addOneDayYMD,
  fetchAllRecords,
};
