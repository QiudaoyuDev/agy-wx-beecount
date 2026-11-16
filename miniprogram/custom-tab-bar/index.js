// miniprogram/custom-tab-bar/index.js
const appearance = require('../utils/appearance');
const { readMigratedStorage } = require('../utils/storage-migration');
/**
 * 悦记 - 自定义底部导航栏
 */

Component({
  data: {
    selected: 0,
    avatarUrl: '',
    list: [
      {
        pagePath: '/pages/index/index',
        text: '明细',
        iconPath: '/images/tabbar/detail.png',
        selectedIconPath: '/images/tabbar/detail_active.png'
      },
      {
        pagePath: '/pages/analytics/analytics',
        text: '洞察',
        iconPath: '/images/tabbar/chart.png',
        selectedIconPath: '/images/tabbar/chart_active.png'
      },
      {
        pagePath: '/pages/record/editor',
        text: '记账',
        iconPath: '/images/tabbar/add.png',
        selectedIconPath: '/images/tabbar/add_active.png',
        isCenter: true
      },
      {
        pagePath: '/pages/account/account',
        text: '资产',
        iconPath: '/images/tabbar/account.png',
        selectedIconPath: '/images/tabbar/account_active.png'
      },
      {
        pagePath: '/pages/mine/mine',
        text: '我的',
        iconPath: '/images/tabbar/mine.png',
        selectedIconPath: '/images/tabbar/mine_active.png'
      }
    ]
  },

  lifetimes: {
    attached() {
      this.syncUserInfo();
      this.syncAppearance();
      this._unsubscribeAppearance = appearance.subscribe(() => this.syncAppearance());
    },
    detached() {
      if (this._unsubscribeAppearance) this._unsubscribeAppearance();
    }
  },

  pageLifetimes: {
    show() {
      this.syncUserInfo();
      this.syncAppearance();
      this.setData({ pageVisible: true });
    },
    hide() {
      this.setData({ pageVisible: false });
    }
  },

  methods: {
    syncAppearance() {
      const resolved = appearance.getResolvedAppearance();
      this.setData({ appearanceStyle: resolved.style, primaryColor: resolved.primaryColor, skinId: resolved.skinId, animationEnabled: resolved.animationEnabled });
    },
    syncUserInfo() {
      try {
        const app = getApp();
        const user = (app && app.globalData && app.globalData.userInfo) || readMigratedStorage('userInfo');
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
