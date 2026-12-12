/**
 * 全局分层触感反馈协议
 */

function triggerVibrate(type) {
  try {
    if (typeof wx !== 'undefined' && typeof wx.vibrateShort === 'function') {
      wx.vibrateShort({ type });
    }
  } catch (_) {}
}

/** 轻触：数字键盘按键、Tab/分段器切换、滑轨切焦、筛选标签点击 */
function tapLight() {
  triggerVibrate('light');
}

/** 确认：记账保存成功、长按触发语音直录、预算/资产保存 */
function confirmMedium() {
  triggerVibrate('medium');
}

/** 警示：删除确认、校验失败 */
function warnHeavy() {
  triggerVibrate('heavy');
}

module.exports = {
  tapLight,
  confirmMedium,
  warnHeavy,
};
