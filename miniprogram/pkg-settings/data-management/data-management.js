const app = getApp();

Page({
  data: {
    appearance: {},
    appearanceVisible: true,
  },

  onLoad() {
    app.whenLoginReady(() => {});
  },

  open(e) {
    const url = e.currentTarget.dataset.url;
    if (url) {
      wx.navigateTo({ url });
    }
  },
});
