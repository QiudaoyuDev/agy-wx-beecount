const {
  db,
  _,
  ok,
  now,
  getUser,
  getLedgerById,
  getLedgerRole,
  listLedgersForUser,
  defaultAvatarUrl,
  ensureCollections,
} = require("../shared/helpers");
const { assertOpenid, assertProfileInput } = require("../validators/schemas");

// --- 用户辅助函数 ---

function isPlaceholderName(name) {
  return !name || name === "微信用户" || name === "小家成员" || /^小家成员#\d{4,6}$/.test(name);
}

function makeUserName(userNo) {
  return `小家成员#${String(userNo).padStart(6, "0")}`;
}

async function generateUniqueUserNo() {
  for (let index = 0; index < 10; index += 1) {
    const userNo = Math.floor(100000 + Math.random() * 900000);
    const found = await db.collection("users").where({ userNo }).limit(1).get();
    if (!found.data.length) return userNo;
  }
  return 100000 + (Date.now() % 900000);
}

// --- 用户 Profile ---

async function normalizeUserProfile(user) {
  const updates = {};
  const nextUser = { ...user };

  if (!nextUser.userNo) {
    nextUser.userNo = await generateUniqueUserNo();
    updates.userNo = nextUser.userNo;
  }

  if (isPlaceholderName(nextUser.nickName)) {
    const nickName = makeUserName(nextUser.userNo);
    if (nickName !== nextUser.nickName) {
      nextUser.nickName = nickName;
      updates.nickName = nickName;
    }
  }

  if (!nextUser.avatarUrl) {
    nextUser.avatarUrl = defaultAvatarUrl;
    updates.avatarUrl = defaultAvatarUrl;
  }

  if (Object.keys(updates).length && nextUser._id) {
    await db
      .collection("users")
      .doc(nextUser._id)
      .update({
        data: {
          ...updates,
          updatedAt: now(),
        },
      });
  }

  return nextUser;
}

async function getUserStats(openid) {
  const [records, ledgers] = await Promise.all([
    db.collection("records").where({ ownerOpenid: openid }).count(),
    db
      .collection("ledgers")
      .where(_.or([{ ownerOpenid: openid }, { memberOpenids: openid }, { viewerOpenids: openid }]))
      .count(),
  ]);
  return {
    recordCount: records.total || 0,
    ledgerCount: ledgers.total || 0,
  };
}

// --- 业务入口 ---

async function login(openid, data = {}) {
  assertOpenid(openid);
  await ensureCollections();
  const authorizedNickName = String(data.profile && data.profile.nickName || '').trim();

  const existed = await getUser(openid);
  if (existed) {
    let user = await normalizeUserProfile(existed);
    if (authorizedNickName && isPlaceholderName(user.nickName)) {
      const updated = await updateProfile(openid, { nickName: authorizedNickName });
      user = updated.data.user;
    }
    let currentLedger = await getLedgerById(user.currentLedgerId);
    let currentLedgerId = user.currentLedgerId || "";

    if (!currentLedger || currentLedger.deletionState === "deleting" || getLedgerRole(openid, currentLedger) === "none") {
      let ledgers = (await listLedgersForUser(openid)).filter(ledger => ledger.deletionState !== "deleting");
      currentLedger = ledgers[0] || null;
      currentLedgerId = currentLedger ? currentLedger._id : "";
      if (currentLedgerId !== user.currentLedgerId) {
        await db
          .collection("users")
          .doc(user._id)
          .update({ data: { currentLedgerId, updatedAt: now() } });
        user = { ...user, currentLedgerId };
      }
    }

    const stats = await getUserStats(openid);
    return ok({ openid, isNewUser: false, user, currentLedger, stats });
  }

  const userNo = await generateUniqueUserNo();
  if (!authorizedNickName) {
    const error = new Error("请先完成微信资料授权");
    error.code = "PROFILE_AUTHORIZATION_REQUIRED";
    throw error;
  }
  const profile = assertProfileInput({ nickName: authorizedNickName, systemNickName: makeUserName(userNo) });
  const user = {
    openid,
    userNo,
    nickName: profile.nickName,
    avatarUrl: defaultAvatarUrl,
    currentLedgerId: "",
    createdAt: now(),
    updatedAt: now(),
  };
  const userRes = await db.collection("users").add({ data: user });
  user._id = userRes._id;

  const currentLedger = null;
  user.currentLedgerId = currentLedger ? currentLedger._id : "";

  return ok({
    openid,
    isNewUser: true,
    user,
    currentLedger,
    stats: { recordCount: 0, ledgerCount: currentLedger ? 1 : 0 },
  });
}

async function updateProfile(openid, data = {}) {
  assertOpenid(openid);
  const user = await getUser(openid);
  if (!user) {
    const error = new Error("请先登录");
    error.code = "LOGIN_REQUIRED";
    throw error;
  }

  const systemNickName = makeUserName(user.userNo);
  const { nickName, avatarUrl } = assertProfileInput({
    nickName: data.nickName,
    avatarUrl: data.avatarUrl,
    systemNickName,
  });

  const nextUser = {
    ...user,
    nickName,
    avatarUrl: avatarUrl || user.avatarUrl || defaultAvatarUrl,
    updatedAt: now(),
  };

  await db
    .collection("users")
    .doc(user._id)
    .update({
      data: {
        nickName: nextUser.nickName,
        avatarUrl: nextUser.avatarUrl,
        updatedAt: now(),
      },
    });

  return ok({ user: nextUser });
}

async function getUserStatsProfile(openid) {
  assertOpenid(openid);
  const user = await getUser(openid);
  if (!user) {
    const error = new Error("请先登录");
    error.code = "LOGIN_REQUIRED";
    throw error;
  }
  let currentLedger = await getLedgerById(user.currentLedgerId);
  if (!currentLedger || currentLedger.deletionState === "deleting" || getLedgerRole(openid, currentLedger) === "none") {
    const ledgers = (await listLedgersForUser(openid)).filter((ledger) => ledger.deletionState !== "deleting");
    currentLedger = ledgers[0] || null;
  }
  const stats = await getUserStats(openid);
  return ok({ openid, user, currentLedger, stats });
}

module.exports = {
  login,
  getUserStatsProfile,
  updateProfile,
  normalizeUserProfile,
  getUserStats,
  generateUniqueUserNo,
  isPlaceholderName,
  makeUserName,
};
