// miniprogram/custom-tab-bar/index.js
const appearance = require('../utils/appearance');
const { readMigratedStorage } = require('../utils/storage-migration');
const { quickRecordBus, LONG_PRESS_MS } = require('../utils/quick-record-bus');
/**
 * 蜜记 - 自定义底部导航栏
 */

Component({
  data: {
    selected: 0,
    modalHidden: false,
    isLoggedIn: false,
    avatarUrl: '',
    quickMenuOpen: false,
    centerPressing: false,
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
      this._unsubscribeQuickTab = quickRecordBus.subscribeTabBar(({ menuOpen }) => {
        if (this.data.quickMenuOpen !== menuOpen) {
          this.setData({ quickMenuOpen: menuOpen });
        }
      });
    },
    detached() {
      this._clearLongPressTimer();
      if (this._unsubscribeLogin) this._unsubscribeLogin();
      if (this._unsubscribeAppearance) this._unsubscribeAppearance();
      if (this._unsubscribeQuickTab) this._unsubscribeQuickTab();
    }
  },

  pageLifetimes: {
    show() {
      this.syncShowState();
    },
    hide() {
      this._clearLongPressTimer();
      this._longPressTriggered = false;
      this._closingMenuOnTouch = false;
      if (this.data.centerPressing) {
        this.setData({ centerPressing: false });
      }
      if (this.data.quickMenuOpen) {
        quickRecordBus.emitOverlay('close-menu');
      }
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

    _clearLongPressTimer() {
      if (this._longPressTimer) {
        clearTimeout(this._longPressTimer);
        this._longPressTimer = null;
      }
    },

    _openManualEditorFallback(index) {
      if (this._openingEditor) return;
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const current = pages && pages.length ? pages[pages.length - 1] : null;
      const isEditor = current && current.route === 'pages/record/editor';
      if (isEditor && (current.data?.isSaving || current._leaving)) return;
      const app = getApp();
      if (app && app.globalData && !isEditor) {
        const currentRoute = current && current.route;
        app.globalData.previousTabPath = currentRoute
          ? (currentRoute.startsWith('/') ? currentRoute : `/${currentRoute}`)
          : '/pages/index/index';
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
            fail: (err) => console.error('[TabBar] switchTab failed for editor:', err),
          });
        },
        complete: () => {
          this._openingEditor = false;
        },
      });
    },

    onCenterTouchStart(e) {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const current = pages && pages.length ? pages[pages.length - 1] : null;
      const isEditor = current && current.route === 'pages/record/editor';
      if (isEditor) {
        this._legacyEditorTouch = true;
        return;
      }
      this._legacyEditorTouch = false;
      if (this.data.quickMenuOpen) {
        this._closingMenuOnTouch = true;
        quickRecordBus.emitOverlay('close-menu');
        return;
      }
      this._closingMenuOnTouch = false;
      this._longPressTriggered = false;
      const touch = e && e.touches && e.touches[0];
      const startY = touch && typeof touch.clientY === 'number' ? touch.clientY : 0;
      this._touchStartY = startY;
      this.setData({ centerPressing: true });
      this._clearLongPressTimer();
      this._longPressTimer = setTimeout(() => {
        this._longPressTimer = null;
        this._longPressTriggered = true;
        this.setData({ centerPressing: false });
        if (typeof wx.vibrateShort === 'function') {
          wx.vibrateShort({ type: 'medium', fail() {} });
        }
        quickRecordBus.emitOverlay('voice-start', { startY: this._touchStartY });
      }, LONG_PRESS_MS);
    },

    onCenterTouchMove(e) {
      if (this._legacyEditorTouch || this._closingMenuOnTouch) return;
      const touch = e && e.touches && e.touches[0];
      const clientY = touch && typeof touch.clientY === 'number' ? touch.clientY : this._touchStartY;
      if (!this._longPressTriggered) {
        if (Math.abs(clientY - this._touchStartY) > 24) {
          this._clearLongPressTimer();
          if (this.data.centerPressing) this.setData({ centerPressing: false });
        }
        return;
      }
      quickRecordBus.emitOverlay('voice-move', { clientY });
    },

    onCenterTouchEnd(e) {
      this._clearLongPressTimer();
      if (this.data.centerPressing) {
        this.setData({ centerPressing: false });
      }
      if (this._legacyEditorTouch) {
        this._legacyEditorTouch = false;
        const index = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : 2;
        this._openManualEditorFallback(index);
        return;
      }
      if (this._closingMenuOnTouch) {
        this._closingMenuOnTouch = false;
        return;
      }
      if (this._longPressTriggered) {
        this._longPressTriggered = false;
        quickRecordBus.emitOverlay('voice-end', { cancelled: false });
        return;
      }
      quickRecordBus.emitOverlay('toggle-menu');
    },

    onCenterTouchCancel() {
      this._clearLongPressTimer();
      if (this.data.centerPressing) {
        this.setData({ centerPressing: false });
      }
      this._legacyEditorTouch = false;
      this._closingMenuOnTouch = false;
      if (this._longPressTriggered) {
        this._longPressTriggered = false;
        quickRecordBus.emitOverlay('voice-end', { cancelled: true });
      }
    },

    switchTab(e) {
      if (this.data.quickMenuOpen) {
        quickRecordBus.emitOverlay('close-menu');
      }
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
