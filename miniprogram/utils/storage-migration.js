// 将旧版本的本地设置迁移到当前命名空间。
const KEYS = {
  hideAmounts: ['yueji_hide_amounts', 'beecount_hide_amounts'],
  userInfo: ['yueji_user_info', 'beecount_user_info'],
};

function readMigratedStorage(name) {
  const pair = KEYS[name];
  if (!pair) return undefined;
  const [currentKey, legacyKey] = pair;
  if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return undefined;
  let keys = null;
  try {
    if (typeof wx.getStorageInfoSync === 'function') {
      keys = (wx.getStorageInfoSync() || {}).keys || [];
    }
  } catch (_) {}
  if (Array.isArray(keys)) {
    if (keys.includes(currentKey)) return wx.getStorageSync(currentKey);
    if (!keys.includes(legacyKey)) return undefined;
    const value = wx.getStorageSync(legacyKey);
    try {
      wx.setStorageSync(currentKey, value);
      wx.removeStorageSync(legacyKey);
    } catch (err) {
      // 写入失败时保留旧数据，后续读取可以重试。
    }
    return value;
  }
  const cur = wx.getStorageSync(currentKey);
  if (cur !== '' && cur !== undefined && cur !== null) return cur;
  const leg = wx.getStorageSync(legacyKey);
  return leg !== '' && leg !== undefined && leg !== null ? leg : undefined;
}

function readHideAmounts(openid) {
  if (typeof wx === 'undefined' || typeof wx.getStorageSync !== 'function') return false;
  if (openid) {
    try {
      const scoped = wx.getStorageSync(`yueji_hide_amounts:${openid}`);
      if (typeof scoped === 'boolean') return scoped;
    } catch (_) {}
  }
  const legacy = readMigratedStorage('hideAmounts');
  if (typeof legacy === 'boolean') {
    if (openid && typeof wx.setStorageSync === 'function') {
      try { wx.setStorageSync(`yueji_hide_amounts:${openid}`, legacy); } catch (_) {}
    }
    return legacy;
  }
  return false;
}

function writeHideAmounts(hidden, openid) {
  const next = Boolean(hidden);
  if (typeof wx === 'undefined' || typeof wx.setStorageSync !== 'function') return next;
  try {
    if (openid) wx.setStorageSync(`yueji_hide_amounts:${openid}`, next);
    wx.setStorageSync('yueji_hide_amounts', next);
  } catch (_) {}
  return next;
}

module.exports = { readMigratedStorage, readHideAmounts, writeHideAmounts };
