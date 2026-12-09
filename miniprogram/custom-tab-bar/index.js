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
      this.syncShowState();
    },
    hide() {
      if (this.data.pageVisible !== false) {
        this.setData({ pageVisible: false });
      }
    }
  },

  methods: {
    syncShowState() {
      const app = getApp();
      const patch = {};
      const isLoggedIn = Boolean(app && app.globalData && app.globalData.isLoggedIn);
      if (this.data.isLoggedIn !== isLoggedIn) {
        patch.isLoggedIn = isLoggedIn;
      }
      try {
        const user = (app && app.globalData && app.globalData.userInfo) || readMigratedStorage('userInfo');
        if (user && user.avatarUrl && user.avatarUrl !== this.data.avatarUrl) {
          patch.avatarUrl = user.avatarUrl;
        }
      } catch (e) {
        // Safe fallback
      }
      const resolved = appearance.getResolvedAppearance();
      const darkMode = typeof resolved.darkMode === 'boolean'
        ? resolved.darkMode
        : (typeof appearance.isDarkMode === 'function' ? appearance.isDarkMode() : false);
      if (this.data.appearanceStyle !== resolved.style) patch.appearanceStyle = resolved.style;
      if (this.data.primaryColor !== resolved.primaryColor) patch.primaryColor = resolved.primaryColor;
      if (this.data.skinId !== resolved.skinId) patch.skinId = resolved.skinId;
      if (this.data.animationEnabled !== resolved.animationEnabled) patch.animationEnabled = resolved.animationEnabled;
      if (this.data.darkMode !== darkMode) patch.darkMode = darkMode;
      if (this.data.pageVisible !== true) patch.pageVisible = true;

      const pendingReturn = app && app.globalData && app.globalData.pendingAccountDetailReturn;
      const isPendingReturnActive = Boolean(
        pendingReturn &&
        pendingReturn.targetUrl &&
        (!pendingReturn.createdAt || Date.now() - Number(pendingReturn.createdAt) <= 5000)
      );
      if (isPendingReturnActive && this.data.modalHidden !== true) {
        patch.modalHidden = true;
      }
      if (Object.keys(patch).length > 0) {
        this.setData(patch);
      }
    },

    syncAuthState() {
      const app = getApp();
      const isLoggedIn = Boolean(app && app.globalData && app.globalData.isLoggedIn);
      this.setData({ isLoggedIn });
    },

    syncAppearance() {
      const resolved = appearance.getResolvedAppearance();
      const darkMode = typeof resolved.darkMode === 'boolean'
        ? resolved.darkMode
        : (typeof appearance.isDarkMode === 'function' ? appearance.isDarkMode() : false);
      this.setData({ appearanceStyle: resolved.style, primaryColor: resolved.primaryColor, skinId: resolved.skinId, animationEnabled: resolved.animationEnabled, darkMode });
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
          if (this._openingEditor) return;
          const app = getApp();
          if (app && app.globalData && !isEditor) {
            const currentRoute = current && current.route;
            if (currentRoute) {
              app.globalData.previousTabPath = currentRoute.startsWith('/') ? currentRoute : `/${currentRoute}`;
            } else {
              app.globalData.previousTabPath = '/pages/index/index';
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
          this._openingEditor = true;
          wx.navigateTo({
            url: '/pkg-record/record/editor',
            fail: () => {
              this.setData({ selected: index });
              wx.switchTab({
                url: '/pages/record/editor',
                fail: (err) => console.error('[TabBar] switchTab failed for path:', path, err),
              });
            },
            complete: () => {
              this._openingEditor = false;
            },
          });
          return;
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
        if (typeof current.handleBack === 'function') {
          current.handleBack();
          return;
        }
        wx.showToast({ title: '请先保存或放弃当前草稿', icon: 'none' });
        return;
      }
      openTarget();
    }
  }
});
