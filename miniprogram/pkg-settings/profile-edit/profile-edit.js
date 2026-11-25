const app = getApp();
const { callCloud } = require('../../utils/cloud');
const defaultAvatar = '/images/logo_216.png';

Page({
  data: { avatarUrl: defaultAvatar, nickName: '', saving: false },

  onLoad() {
    const user = app.globalData.user || {};
    this.setData({ avatarUrl: user.avatarUrl || defaultAvatar, nickName: user.nickName || '' });
  },

  onChooseAvatar(event) {
    if (this.data.saving) return;
    const avatarUrl = event.detail && event.detail.avatarUrl;
    if (avatarUrl) this.setData({ avatarUrl });
  },

  onNickNameInput(event) {
    if (!this.data.saving) this.setData({ nickName: event.detail.value });
  },

  async uploadAvatarIfNeeded(avatarUrl) {
    if (!avatarUrl || /^(cloud:\/\/|\/images\/)/.test(avatarUrl)) return avatarUrl || defaultAvatar;
    let filePath = avatarUrl;
    if (/^https?:\/\//.test(avatarUrl)) {
      const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: avatarUrl, success: resolve, fail: reject }));
      filePath = info.path;
    }
    const result = await wx.cloud.uploadFile({ cloudPath: `avatars/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`, filePath });
    if (!result || !result.fileID) throw new Error('头像上传失败，请重试');
    return result.fileID;
  },

  async saveProfile() {
    if (this.data.saving) return;
    const nickName = (this.data.nickName || '').trim();
    if (!nickName || nickName.length > 16) {
      wx.showToast({ title: nickName ? '昵称最多16个字符' : '昵称不能为空', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    try {
      const avatarUrl = await this.uploadAvatarIfNeeded(this.data.avatarUrl);
      const result = await callCloud('auth/profile/update', { nickName, avatarUrl }, { showError: false });
      if (!result || !result.user) throw new Error('保存失败，请重试');
      app.globalData.user = { ...app.globalData.user, ...result.user };
      if (typeof app.invalidateDomain === 'function') app.invalidateDomain('user');
      try { wx.setStorageSync('user_avatar', app.globalData.user.avatarUrl || avatarUrl); }
      catch (error) { console.warn('头像缓存失败', error); }
      wx.showToast({ title: '已保存', icon: 'success' });
      wx.navigateBack();
    } catch (error) {
      wx.showToast({ title: (error && error.message) || '保存失败，请重试', icon: 'none' });
    } finally {
      this.setData({ saving: false });
    }
  },
});
