// miniprogram/custom-tab-bar/index.js
const appearance = require('../utils/appearance');
const { readMigratedStorage } = require('../utils/storage-migration');
/**
 * 蜜记 - 自定义底部导航栏
 */

Component({
  data: {
    selected: 0,
    modalHidden: false,
    isLoggedIn: false,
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
      this.syncAuthState();
      const app = getApp();
      if (app && typeof app.whenLoginReady === 'function') {
        this._unsubscribeLogin = app.whenLoginReady(() => this.syncAuthState());
      }
      this.syncUserInfo();
      this.syncAppearance();
      this._unsubscribeAppearance = appearance.subscribe(() => this.syncAppearance());
    },
    detached() {
      if (this._unsubscribeLogin) this._unsubscribeLogin();
      if (this._unsubscribeAppearance) this._unsubscribeAppearance();
    }
  },

  pageLifetimes: {
    show() {
      this.syncAuthState();
      this.syncUserInfo();
      this.syncAppearance();
      const app = getApp();
      const pendingReturn = app && app.globalData && app.globalData.pendingAccountDetailReturn;
      const isPendingReturnActive = Boolean(
        pendingReturn &&
        pendingReturn.targetUrl &&
        (!pendingReturn.createdAt || Date.now() - Number(pendingReturn.createdAt) <= 5000)
      );
      this.setData({
        pageVisible: true,
        ...(isPendingReturnActive ? { modalHidden: true } : {}),
      });
    },
    hide() {
      this.setData({ pageVisible: false });
    }
  },

  methods: {
    syncAuthState() {
      const app = getApp();
      const isLoggedIn = Boolean(app && app.globalData && app.globalData.isLoggedIn);
      this.setData({ isLoggedIn });
    },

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

      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const current = pages && pages.length ? pages[pages.length - 1] : null;
      const isEditor = current && current.route === 'pages/record/editor';
      if (isEditor && (current.data?.isSaving || current._leaving)) return;
      const hasDraft = isEditor && current.hasUnsavedDraft && current.hasUnsavedDraft();
      const openTarget = () => {
        if (isEditor && path !== '/pages/record/editor' && current.navigateAfterExit) {
          current.navigateAfterExit(path);
          return;
        }
        if (path === '/pages/record/editor') {
          const app = getApp();
          if (app && app.globalData) {
            if (!isEditor) {
              const currentRoute = current && current.route;
              if (currentRoute) {
                app.globalData.previousTabPath = currentRoute.startsWith('/') ? currentRoute : `/${currentRoute}`;
              } else {
                app.globalData.previousTabPath = '/pages/index/index';
              }
            }
          }
          if (isEditor && current.startRecordContext) {
            current.startRecordContext({ type: 'expense' });
            this.setData({ selected: index });
            return;
          }
          if (app && app.globalData) {
            app.globalData.pendingRecordContext = { type: 'expense' };
          }
        }
        this.setData({ selected: index });
        wx.switchTab({ url: path, fail: (err) => console.error('[TabBar] switchTab failed for path:', path, err) });
      };

      if (hasDraft) {
        if (typeof current.showAbandonConfirm === 'function') {
          current.showAbandonConfirm(() => {
            openTarget();
          });
          return;
        }
        wx.showModal({
          title: '放弃这笔记录？',
          content: '当前填写内容尚未保存，离开后将丢失。',
          confirmText: '放弃',
          cancelText: '继续填写',
          success: (result) => {
            if (!result.confirm) return;
            current.resetForm();
            openTarget();
          },
        });
        return;
      }
      openTarget();
    }
  }
});
