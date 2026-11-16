// 将旧版本的本地设置迁移到当前命名空间。
const KEYS = {
  hideAmounts: ['yueji_hide_amounts', 'beecount_hide_amounts'],
  userInfo: ['yueji_user_info', 'beecount_user_info'],
};

function readMigratedStorage(name) {
  const [currentKey, legacyKey] = KEYS[name];
  const keys = wx.getStorageInfoSync().keys || [];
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

module.exports = { readMigratedStorage };
