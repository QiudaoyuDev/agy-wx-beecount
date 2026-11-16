// miniprogram/custom-tab-bar/index.js
/**
 * 悦记 - 自定义底部导航栏 (Telegram-style Floating Capsule TabBar)
 * 1:1 对齐 Flutter BeeCount _BeeBottomBar 交互规范与视觉设计
 */

Component({
  data: {
    selected: 0,
    avatarUrl: '',
    list: [
      {
        pagePath: '/pages/index/index',
        text: '明细',
        iconPath: '/icons/tabbar/receipt.svg',
        selectedIconPath: '/icons/tabbar/receipt_active.svg'
      },
      {
        pagePath: '/pages/analytics/analytics',
        text: '洞察',
        iconPath: '/icons/tabbar/chart.svg',
        selectedIconPath: '/icons/tabbar/chart_active.svg'
      },
      {
        pagePath: '/pages/record/editor',
        text: '记账',
        iconPath: '/icons/tabbar/add.svg',
        selectedIconPath: '/icons/tabbar/add_active.svg',
        isCenter: true
      },
      {
        pagePath: '/pages/account/account',
        text: '资产',
        iconPath: '/icons/tabbar/wallet.svg',
        selectedIconPath: '/icons/tabbar/wallet_active.svg'
      },
      {
        pagePath: '/pages/mine/mine',
        text: '我的',
        iconPath: '/icons/tabbar/mine.svg',
        selectedIconPath: '/icons/tabbar/mine_active.svg'
      }
    ]
  },

  lifetimes: {
    attached() {
      this.syncUserInfo();
    }
  },

  pageLifetimes: {
    show() {
      this.syncUserInfo();
    }
  },

  methods: {
    syncUserInfo() {
      try {
        const app = getApp();
        const user = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('beecount_user_info');
        if (user && user.avatarUrl && user.avatarUrl !== this.data.avatarUrl) {
          this.setData({ avatarUrl: user.avatarUrl });
        }
      } catch (e) {
        // Safe fallback
      }
    },

    switchTab(e) {
      const { path, index } = e.currentTarget.dataset;
      if (!path) return;

      // 触觉震动反馈 (轻快触感)
      try {
        wx.vibrateShort({ type: 'light' });
      } catch (err) {
        wx.vibrateShort();
      }

      // 立即刷新选中项，消除视觉顿挫
      this.setData({ selected: index });

      wx.switchTab({
        url: path,
        fail: (err) => {
          console.error('[TabBar] switchTab failed for path:', path, err);
        }
      });
    }
  }
});
