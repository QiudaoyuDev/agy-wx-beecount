const {
  db, _, ok, now, getLedgerForUser, getLedgerRole, assertReadable, bumpLedgerSyncRevision,
} = require("../shared/helpers");
const { assertLedgerActive } = require("../shared/ledger-state");

async function safeBumpTagRevision(ledgerId) {
  if (!ledgerId || !db || typeof db.collection !== "function") return;
  try {
    if (typeof bumpLedgerSyncRevision === "function") {
      await bumpLedgerSyncRevision(db, ledgerId);
    }
  } catch (_) {}
}

async function collectLedgerTagCounts(ledgerId) {
  const counts = {};
  const canCursor = Boolean(_ && typeof _.gt === "function");
  let lastId = "";
  for (let offset = 0; ; offset += 100) {
    const query = { ledgerId };
    if (canCursor && lastId) query._id = _.gt(lastId);
    let builder = db.collection("records").where(query);
    if (typeof builder.field === "function") {
      builder = builder.field({ _id: true, tagIds: true });
    }
    if (canCursor && typeof builder.orderBy === "function") {
      builder = builder.orderBy("_id", "asc");
    } else if (!canCursor && typeof builder.skip === "function") {
      builder = builder.skip(offset);
    }
    const res = await builder.limit(100).get();
    const page = (res && res.data) || [];
    for (const record of page) {
      for (const id of (Array.isArray(record.tagIds) ? record.tagIds : [])) {
        counts[id] = (counts[id] || 0) + 1;
      }
    }
    if (page.length < 100) break;
    if (canCursor) {
      const nextId = page[page.length - 1] && page[page.length - 1]._id;
      if (!nextId || nextId === lastId) break;
      lastId = nextId;
    }
  }
  return counts;
}

async function fetchTagDoc(tagId) {
  if (typeof tagId !== "string" || !tagId.trim() || tagId.length > 128) {
    const err = new Error("TAG_NOT_FOUND");
    err.code = "TAG_NOT_FOUND";
    throw err;
  }
  try {
    const res = await db.collection("tags").doc(tagId.trim()).get();
    return res && res.data ? res.data : null;
  } catch (_) {
    const err = new Error("TAG_NOT_FOUND");
    err.code = "TAG_NOT_FOUND";
    throw err;
  }
}

// 20色预设调色板，完全对齐 BeeCount TagSeedService
const PRESET_COLORS = [
  '#FF5722', // 深橙
  '#E91E63', // 粉红
  '#9C27B0', // 紫色
  '#673AB7', // 深紫
  '#3F51B5', // 靛蓝
  '#2196F3', // 蓝色
  '#03A9F4', // 浅蓝
  '#00BCD4', // 青色
  '#009688', // 蓝绿
  '#4CAF50', // 绿色
  '#8BC34A', // 浅绿
  '#CDDC39', // 酸橙
  '#FFC107', // 琥珀
  '#FF9800', // 橙色
  '#795548', // 棕色
  '#607D8B', // 蓝灰
  '#F44336', // 红色
  '#00E676', // 亮绿
  '#FF4081', // 粉红强调
  '#536DFE', // 靛蓝强调
];

// 24个预设系统标签，完全对齐 BeeCount TagSeedService
const DEFAULT_TAGS = [
  // 常用商家 (12)
  { name: '美团', color: '#FF5722' },
  { name: '饿了么', color: '#2196F3' },
  { name: '淘宝', color: '#FF9800' },
  { name: '京东', color: '#F44336' },
  { name: '拼多多', color: '#E91E63' },
  { name: '星巴克', color: '#009688' },
  { name: '瑞幸咖啡', color: '#795548' },
  { name: '麦当劳', color: '#FFC107' },
  { name: '肯德基', color: '#D32F2F' },
  { name: '盒马', color: '#00BCD4' },
  { name: '山姆', color: '#3F51B5' },
  { name: 'Costco', color: '#673AB7' },

  // 场景类 (5)
  { name: '出差', color: '#607D8B' },
  { name: '旅行', color: '#00E676' },
  { name: '聚餐', color: '#FF4081' },
  { name: '网购', color: '#536DFE' },
  { name: '日常', color: '#8BC34A' },

  // 其他 (3)
  { name: '报销', color: '#9C27B0' },
  { name: '可退款', color: '#CDDC39' },
  { name: '已退款', color: '#4CAF50' },

  // 记账方式 (4)
  { name: '语音记账', color: '#FF9800' },
  { name: '图片记账', color: '#4CAF50' },
  { name: '拍照记账', color: '#2196F3' },
  { name: 'AI记账', color: '#9C27B0' },
];

function cleanName(value) {
  const name = String(value || "").trim();
  if (!name || Array.from(name).length > 20) throw new Error("INVALID_TAG_NAME");
  return name;
}

function cleanColor(value) {
  const color = String(value || "#FF9800").trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error("INVALID_TAG_COLOR");
  return color.toUpperCase();
}

async function listTags(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  const role = getLedgerRole(openid, ledger);
  assertReadable(role);

  let tags = (await db.collection("tags").where({ ledgerId: ledger._id, status: "active" }).orderBy("sort", "asc").limit(200).get()).data || [];

  // Fallback default seeding: if no custom tags exist in db for this ledger, seed or return DEFAULT_TAGS so tags are never an empty list
  if (!tags.length) {
    if (["owner", "member"].includes(role)) {
      try {
        const batchTime = Date.now();
        for (let i = 0; i < DEFAULT_TAGS.length; i++) {
          const item = DEFAULT_TAGS[i];
          const res = await db.collection("tags").add({
            data: {
              ledgerId: ledger._id,
              name: item.name,
              color: item.color,
              sort: batchTime + i,
              status: "active",
              createdBy: openid,
              createdAt: now(),
              updatedAt: now(),
            },
          });
          tags.push({
            _id: res._id,
            ledgerId: ledger._id,
            name: item.name,
            color: item.color,
            sort: batchTime + i,
            status: "active",
            createdBy: openid,
          });
        }
      } catch (err) {
        console.warn("[tag.handler] fallback seeding failed, fallback to in-memory DEFAULT_TAGS:", err);
      }
    }
    if (!tags.length) {
      tags = DEFAULT_TAGS.map((t, idx) => ({
        _id: `def_tag_${idx}`,
        ledgerId: ledger._id,
        name: t.name,
        color: t.color,
        sort: idx,
        status: "active",
      }));
    }
  }

  const counts = await collectLedgerTagCounts(ledger._id);

  return ok({
    tags: tags.map((tag) => ({ ...tag, transactionCount: counts[tag._id] || 0 })),
    presetColors: PRESET_COLORS,
    role,
  });
}

async function saveTag(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertLedgerActive(ledger);
  const role = getLedgerRole(openid, ledger);
  if (!["owner", "member"].includes(role)) throw new Error("NO_TAG_PERMISSION");

  const name = cleanName(data.name);
  const color = cleanColor(data.color);

  const existing = data.tagId ? await fetchTagDoc(data.tagId) : null;
  if (data.tagId && (!existing || existing.ledgerId !== ledger._id || existing.status !== "active")) {
    const err = new Error("TAG_NOT_FOUND");
    err.code = "TAG_NOT_FOUND";
    throw err;
  }
  if (existing && role !== "owner") throw new Error("ONLY_OWNER_CAN_EDIT_TAG");

  const duplicates = (await db.collection("tags").where({ ledgerId: ledger._id, name, status: "active" }).limit(2).get()).data || [];
  if (duplicates.some((tag) => !data.tagId || tag._id !== data.tagId)) throw new Error("TAG_NAME_EXISTS");

  if (existing) {
    await db.collection("tags").doc(existing._id).update({
      data: { name, color, updatedAt: now() },
    });
    await safeBumpTagRevision(ledger._id);
    return ok({ tagId: existing._id });
  }

  const result = await db.collection("tags").add({
    data: {
      ledgerId: ledger._id,
      name,
      color,
      sort: Date.now(),
      status: "active",
      createdBy: openid,
      createdAt: now(),
      updatedAt: now(),
    },
  });
  await safeBumpTagRevision(ledger._id);
  return ok({ tagId: result._id });
}

async function deleteTag(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertLedgerActive(ledger);
  if (getLedgerRole(openid, ledger) !== "owner") throw new Error("ONLY_OWNER_CAN_DELETE_TAG");

  const tag = await fetchTagDoc(data.tagId);
  if (!tag || tag.ledgerId !== ledger._id || tag.status !== "active") {
    const err = new Error("TAG_NOT_FOUND");
    err.code = "TAG_NOT_FOUND";
    throw err;
  }

  const used = (await db.collection("records").where({ ledgerId: ledger._id, tagIds: tag._id }).limit(1).get()).data || [];
  if (used.length) throw new Error("TAG_IN_USE");

  await db.collection("tags").doc(tag._id).update({
    data: { status: "deleted", updatedAt: now() },
  });
  await safeBumpTagRevision(ledger._id);
  return ok({ tagId: tag._id });
}

async function reorderTags(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertLedgerActive(ledger);
  if (getLedgerRole(openid, ledger) !== "owner") throw new Error("ONLY_OWNER_CAN_REORDER_TAG");

  const items = Array.isArray(data.items) ? data.items : [];
  const ids = items.map((item) => item && item.tagId).filter(Boolean);
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error("INVALID_TAG_ORDER");

  const tags = (await db.collection("tags").where({ ledgerId: ledger._id, _id: _.in(ids), status: "active" }).limit(200).get()).data || [];
  if (tags.length !== ids.length) throw new Error("TAG_NOT_FOUND");

  for (const item of items) {
    await db.collection("tags").doc(item.tagId).update({
      data: { sort: Number(item.sortOrder), updatedAt: now() },
    });
  }
  await safeBumpTagRevision(ledger._id);
  return ok({ ledgerId: ledger._id });
}

async function generateDefaultTags(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertLedgerActive(ledger);
  const role = getLedgerRole(openid, ledger);
  if (!['owner', 'member'].includes(role)) throw new Error('NO_TAG_PERMISSION');

  const existingTags = (await db.collection('tags').where({ ledgerId: ledger._id, status: 'active' }).limit(200).get()).data || [];
  const existingNames = new Set(existingTags.map((t) => t && t.name).filter(Boolean));
  let created = 0;
  for (let i = 0; i < DEFAULT_TAGS.length; i++) {
    const { name, color } = DEFAULT_TAGS[i];
    if (existingNames.has(name)) continue;

    await db.collection('tags').add({
      data: {
        ledgerId: ledger._id,
        name,
        color,
        sort: Date.now() + i,
        status: 'active',
        createdBy: openid,
        createdAt: now(),
        updatedAt: now(),
      },
    });
    existingNames.add(name);
    created += 1;
  }
  if (created > 0) await safeBumpTagRevision(ledger._id);
  return ok({ created, total: DEFAULT_TAGS.length });
}

async function clearUnusedTags(openid, data = {}) {
  const ledger = await getLedgerForUser(openid, data.ledgerId);
  assertLedgerActive(ledger);
  if (getLedgerRole(openid, ledger) !== "owner") throw new Error("ONLY_OWNER_CAN_DELETE_TAG");

  const tags = (await db.collection("tags").where({ ledgerId: ledger._id, status: "active" }).limit(200).get()).data || [];
  if (!tags.length) return ok({ cleared: 0 });

  const counts = await collectLedgerTagCounts(ledger._id);

  let cleared = 0;
  for (const tag of tags) {
    if (!counts[tag._id]) {
      await db.collection("tags").doc(tag._id).update({
        data: { status: "deleted", updatedAt: now() },
      });
      cleared += 1;
    }
  }
  if (cleared > 0) await safeBumpTagRevision(ledger._id);
  return ok({ cleared });
}

module.exports = {
  PRESET_COLORS,
  DEFAULT_TAGS,
  listTags,
  saveTag,
  deleteTag,
  reorderTags,
  generateDefaultTags,
  clearUnusedTags,
};
