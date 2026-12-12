// miniprogram/components/bee-quick-record/index.js
const {
  quickRecordBus,
  isCancelSwipe,
  MIN_VOICE_HOLD_MS,
} = require('../../utils/quick-record-bus');
const {
  getRecordRecognitionManager,
  mapRecordErrorMessage,
  ensureRecordPermission,
} = require('../../utils/wechat-si');

function formatDuration(sec) {
  const s = Math.max(0, Math.min(60, Math.floor(sec)));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

Component({
  properties: {
    appearanceStyle: {
      type: String,
      value: '',
    },
    dark: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    menuOpen: false,
    activeIndex: 1,
    voiceVisible: false,
    isCancel: false,
    isRecognizing: false,
    liveTranscript: '',
    recordSeconds: 0,
    recordDurationText: '00:00',
    voiceTopPadding: 16,
    showMicPermissionModal: false,
    toastState: { show: false, text: '', variant: 'info' },
  },

  lifetimes: {
    attached() {
      this.setData({ voiceTopPadding: this._computeVoiceTopPadding() });

      // 若页面首次挂载时 onShow 早于 attached，根据栈顶页面判定初始活跃态
      this._isPageActive = this._checkIfTopPage();
      this._unsubscribeOverlay = quickRecordBus.subscribeOverlay((evt) => {
        this._handleBusEvent(evt);
      });
    },
    detached() {
      this._isPageActive = false;
      this._cleanupOnLeave();
      if (this._unsubscribeOverlay) {
        this._unsubscribeOverlay();
        this._unsubscribeOverlay = null;
      }
      if (this._toastTimer) {
        clearTimeout(this._toastTimer);
        this._toastTimer = null;
      }
      if (this._dockNavTimer) {
        clearTimeout(this._dockNavTimer);
        this._dockNavTimer = null;
      }
    },
  },

  pageLifetimes: {
    show() {
      this._isPageActive = true;
      this.setData({ voiceTopPadding: this._computeVoiceTopPadding() });
    },
    hide() {
      this._isPageActive = false;
      this._cleanupOnLeave();
    },
  },

  methods: {
    noop() {},

    _computeVoiceTopPadding() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        const top = pages.length ? pages[pages.length - 1] : null;
        const route = top && top.route;
        if (route !== 'pages/index/index') {
          return 16;
        }
        const app = getApp();
        const g = (app && app.globalData) || {};
        const statusBarHeight = g.statusBarHeight || 20;
        let navHeight = g.navHeight || 0;
        if (!navHeight && typeof wx.getMenuButtonBoundingClientRect === 'function') {
          try {
            const rect = wx.getMenuButtonBoundingClientRect();
            if (rect && rect.bottom > 0) {
              navHeight = rect.bottom + 8;
            }
          } catch (_) {}
        }
        return Math.max(navHeight, statusBarHeight + 44) + 12;
      } catch (_) {
        return 16;
      }
    },

    _checkIfTopPage() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        const top = pages.length ? pages[pages.length - 1] : null;
        if (!top || typeof this.getPageId !== 'function') return true;
        return top.getPageId && top.getPageId() === this.getPageId();
      } catch (_) {
        return true;
      }
    },

    _cleanupOnLeave() {
      if (this.data.menuOpen) {
        this.closeMenu();
      }
      this._abortVoiceSession(true);
    },

    _showToast(text, variant = 'info', duration = 2000) {
      if (!text) return;
      if (this._toastTimer) {
        clearTimeout(this._toastTimer);
        this._toastTimer = null;
      }
      this.setData({
        toastState: { show: true, text: String(text), variant },
      });
      this._toastTimer = setTimeout(() => {
        this._toastTimer = null;
        this.setData({ 'toastState.show': false });
      }, duration);
    },

    _handleBusEvent(evt) {
      if (!evt || !this._isPageActive) return;
      const { type, payload = {} } = evt;
      if (type === 'toggle-menu') {
        if (this.data.voiceVisible) return;
        this._setMenuOpen(!this.data.menuOpen);
        return;
      }
      if (type === 'close-menu') {
        this.closeMenu();
        return;
      }
      if (type === 'voice-start') {
        this._startVoiceSession(payload.startY);
        return;
      }
      if (type === 'voice-move') {
        this._moveVoiceSession(payload.clientY);
        return;
      }
      if (type === 'voice-end') {
        this._endVoiceSession(Boolean(payload.cancelled));
      }
    },

    _clearDockNavTimer() {
      if (this._dockNavTimer) {
        clearTimeout(this._dockNavTimer);
        this._dockNavTimer = null;
      }
    },

    _setMenuOpen(open) {
      const next = Boolean(open);
      if (!next) {
        this._clearDockNavTimer();
        this._dockDragging = false;
        this._dockMoved = false;
      }
      if (this.data.menuOpen !== next) {
        const patch = { menuOpen: next };
        if (next) {
          patch.activeIndex = 1;
        }
        this.setData(patch);
      }
      quickRecordBus.setMenuOpen(next);
    },

    closeMenu() {
      this._setMenuOpen(false);
    },

    _measureDockTrack(cb) {
      if (typeof this.createSelectorQuery !== 'function') return;
      this.createSelectorQuery()
        .select('.bqr-dock-track')
        .boundingClientRect((rect) => {
          if (rect && rect.width > 0) {
            this._dockTrackRect = rect;
            if (typeof cb === 'function') cb(rect);
          }
        })
        .exec();
    },

    _setActiveIndexByClientX(clientX) {
      const rect = this._dockTrackRect;
      if (!rect || rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      const idx = Math.max(0, Math.min(2, Math.floor(ratio * 3)));
      if (idx !== this.data.activeIndex) {
        this.setData({ activeIndex: idx });
        if (typeof wx.vibrateShort === 'function') {
          wx.vibrateShort({ type: 'light', fail() {} });
        }
      }
    },

    onDockTouchStart(e) {
      if (!this.data.menuOpen) return;
      const touch = e && e.touches && e.touches[0];
      if (!touch) return;
      this._dockDragging = true;
      this._dockMoved = false;
      this._dockStartX = touch.clientX;
      this._measureDockTrack();
    },

    onDockTouchMove(e) {
      if (!this._dockDragging || !this.data.menuOpen) return;
      const touch = e && e.touches && e.touches[0];
      if (!touch) return;
      if (Math.abs(touch.clientX - this._dockStartX) > 10) {
        this._dockMoved = true;
        if (this._dockTrackRect) {
          this._setActiveIndexByClientX(touch.clientX);
        } else {
          this._measureDockTrack(() => this._setActiveIndexByClientX(touch.clientX));
        }
      }
    },

    onDockTouchEnd() {
      this._dockDragging = false;
      if (this._dockMoved) {
        this._suppressNextDockTap = true;
        setTimeout(() => {
          this._suppressNextDockTap = false;
        }, 120);
      }
      this._dockMoved = false;
    },

    onDockTouchCancel() {
      this._dockDragging = false;
      this._dockMoved = false;
    },

    _launchMode(mode) {
      if (mode === 'voice') {
        this.onSelectVoice();
      } else if (mode === 'scan') {
        this.onSelectScan();
      } else {
        this.onSelectManual();
      }
    },

    onTapDockItem(e) {
      if (!this.data.menuOpen || this._suppressNextDockTap) return;
      const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
      const idx = Number(ds.index);
      const mode = ds.mode || 'manual';
      if (!Number.isFinite(idx)) {
        this._launchMode(mode);
        return;
      }
      this._clearDockNavTimer();
      if (this.data.activeIndex !== idx) {
        this.setData({ activeIndex: idx });
        if (typeof wx.vibrateShort === 'function') {
          wx.vibrateShort({ type: 'light', fail() {} });
        }
        this._dockNavTimer = setTimeout(() => {
          this._dockNavTimer = null;
          this._launchMode(mode);
        }, 160);
      } else {
        this._launchMode(mode);
      }
    },

    _recordPreviousTab() {
      const app = getApp();
      if (!app || !app.globalData) return;
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const current = pages.length ? pages[pages.length - 1] : null;
      const route = current && current.route;
      app.globalData.previousTabPath = route
        ? (route.startsWith('/') ? route : `/${route}`)
        : '/pages/index/index';
    },

    onSelectManual() {
      this.closeMenu();
      const app = getApp();
      this._recordPreviousTab();
      if (app && app.globalData) {
        app.globalData.pendingRecordContext = { type: 'expense' };
      }
      wx.navigateTo({
        url: '/pkg-record/record/editor',
        fail: () => {
          wx.switchTab({
            url: '/pages/record/editor',
            fail: (err) => console.error('[QuickRecord] manual fallback failed:', err),
          });
        },
      });
    },

    onSelectVoice() {
      this.closeMenu();
      wx.navigateTo({
        url: '/pkg-record/record/voice',
        fail: (err) => {
          console.error('[QuickRecord] voice navigate fail:', err);
          this._showToast('打开语音记账失败', 'error');
        },
      });
    },

    onSelectScan() {
      this.closeMenu();
      wx.navigateTo({
        url: '/pkg-record/record/receipt-scan',
        fail: (err) => {
          console.error('[QuickRecord] receipt-scan navigate fail:', err);
          this._showToast('打开识图记账失败', 'error');
        },
      });
    },

    /* ---------------- 长按仿微信全屏语音直录 ---------------- */
    _clearRecordTimer() {
      if (this._recordTimer) {
        clearInterval(this._recordTimer);
        this._recordTimer = null;
      }
    },

    _startRecordTimer() {
      this._clearRecordTimer();
      this._recordStartedAt = Date.now();
      this.setData({ recordSeconds: 0, recordDurationText: '00:00' });
      this._recordTimer = setInterval(() => {
        if (!this.data.voiceVisible || !this._started) {
          this._clearRecordTimer();
          return;
        }
        const sec = Math.min(60, Math.floor((Date.now() - this._recordStartedAt) / 1000));
        this.setData({
          recordSeconds: sec,
          recordDurationText: formatDuration(sec),
        });
      }, 500);
    },

    async _startVoiceSession(startY) {
      const app = getApp();
      if (!app || !app.globalData || !app.globalData.isLoggedIn) {
        this._showToast('请先登录后再使用语音记账', 'info');
        return;
      }
      const ledger = app.globalData.currentLedger || {};
      if (!ledger._id) {
        this._showToast('请先选择或创建账本', 'info');
        return;
      }
      if (ledger.role === 'readonly') {
        this._showToast('当前账本为只读模式，无法记账', 'info');
        return;
      }
      if (typeof app.getHideAmounts === 'function' && app.getHideAmounts()) {
        this._showToast('金额已隐藏，请先关闭隐私模式后再语音记账', 'info');
        return;
      }

      this.closeMenu();
      const token = (this._voiceSessionToken = (this._voiceSessionToken || 0) + 1);
      this._startY = Number(startY) || 0;
      this._started = false;
      this._releasedBeforeStart = false;
      this._cancelled = false;
      this._recordStartedAt = Date.now();

      this.setData({
        voiceVisible: true,
        isCancel: false,
        isRecognizing: false,
        liveTranscript: '',
        recordSeconds: 0,
        recordDurationText: '00:00',
        voiceTopPadding: this._computeVoiceTopPadding(),
      });

      const perm = await ensureRecordPermission();
      if (token !== this._voiceSessionToken || !this._isPageActive) return;

      if (!perm.granted) {
        this._abortVoiceSession(true);
        if (perm.needOpenSetting) {
          this.setData({ showMicPermissionModal: true });
        } else {
          this._showToast('请授权麦克风权限后使用语音记账', 'info');
        }
        return;
      }

      if (this._releasedBeforeStart) {
        this._abortVoiceSession(true);
        return;
      }

      const manager = getRecordRecognitionManager();
      if (!manager) {
        this._abortVoiceSession(true);
        this._showToast('当前环境暂不支持语音识别，请点击进入语音页输入', 'info');
        return;
      }

      const isActive = () => token === this._voiceSessionToken && this._isPageActive;
      manager.onStart = () => {
        if (!isActive()) return;
        if (this._releasedBeforeStart || this._cancelled) {
          try { manager.stop(); } catch (_) {}
          return;
        }
        this._started = true;
        this._startRecordTimer();
      };

      manager.onRecognize = (res = {}) => {
        if (!isActive() || this._cancelled) return;
        const partial = String(res.result || '').trim();
        if (partial && partial !== this.data.liveTranscript) {
          this.setData({ liveTranscript: partial.slice(0, 400) });
        }
      };

      manager.onStop = (res = {}) => {
        if (!isActive()) return;
        this._clearRecordTimer();
        const wasCancelled = this._cancelled;
        const fallbackLive = this.data.liveTranscript;
        this._resetVoiceFlags();
        this.setData({
          voiceVisible: false,
          isCancel: false,
          isRecognizing: false,
        });
        if (wasCancelled) return;

        const recognized = String((res && res.result) || fallbackLive || '').trim();
        if (!recognized) {
          this._showToast('未识别到语音内容，请再试一次', 'info');
          return;
        }
        this._handoffTranscript(recognized);
      };

      manager.onError = (res = {}) => {
        if (!isActive()) return;
        this._clearRecordTimer();
        const wasCancelled = this._cancelled;
        this._resetVoiceFlags();
        this.setData({
          voiceVisible: false,
          isCancel: false,
          isRecognizing: false,
        });
        if (wasCancelled) return;
        const retcode = res && res.retcode;
        if (retcode === -30011 || retcode === -30012) return;
        this._showToast(mapRecordErrorMessage(retcode, res && res.msg), 'error');
      };

      this._recoManager = manager;
      try {
        manager.start({ duration: 60000, lang: 'zh_CN' });
      } catch (err) {
        this._abortVoiceSession(true);
        this._showToast('启动语音识别失败，请重试', 'error');
      }
    },

    _moveVoiceSession(clientY) {
      if (!this.data.voiceVisible || this.data.isRecognizing) return;
      const nextCancel = isCancelSwipe(this._startY, clientY);
      if (nextCancel !== this.data.isCancel) {
        this.setData({ isCancel: nextCancel });
        if (typeof wx.vibrateShort === 'function') {
          wx.vibrateShort({ type: 'light', fail() {} });
        }
      }
    },

    _endVoiceSession(forceCancel) {
      if (!this.data.voiceVisible) return;
      const shouldCancel = Boolean(forceCancel) || this.data.isCancel;
      if (!this._started) {
        this._releasedBeforeStart = true;
        this._cancelled = true;
        this._abortVoiceSession(true);
        if (shouldCancel) {
          this._showToast('已取消录音', 'info');
        } else {
          this._showToast('说话时间太短，请按住继续说', 'info');
        }
        return;
      }

      if (shouldCancel) {
        this._cancelled = true;
        this._stopRecoManager();
        this._abortVoiceSession(true);
        this._showToast('已取消录音', 'info');
        return;
      }

      const heldMs = Date.now() - (this._recordStartedAt || 0);
      if (heldMs < MIN_VOICE_HOLD_MS && !this.data.liveTranscript) {
        this._cancelled = true;
        this._stopRecoManager();
        this._abortVoiceSession(true);
        this._showToast('说话时间太短，请按住继续说', 'info');
        return;
      }

      this._clearRecordTimer();
      this.setData({ isRecognizing: true });
      this._stopRecoManager();
    },

    _stopRecoManager() {
      if (this._recoManager && typeof this._recoManager.stop === 'function') {
        try {
          this._recoManager.stop();
        } catch (_) {}
      }
    },

    _resetVoiceFlags() {
      this._started = false;
      this._releasedBeforeStart = false;
      this._cancelled = false;
      this._recoManager = null;
    },

    _abortVoiceSession(invalidateToken) {
      if (invalidateToken) {
        this._voiceSessionToken = (this._voiceSessionToken || 0) + 1;
      }
      this._clearRecordTimer();
      this._cancelled = true;
      this._stopRecoManager();
      this._resetVoiceFlags();
      if (this.data.voiceVisible || this.data.isCancel || this.data.isRecognizing) {
        this.setData({
          voiceVisible: false,
          isCancel: false,
          isRecognizing: false,
          liveTranscript: '',
          recordSeconds: 0,
          recordDurationText: '00:00',
        });
      }
    },

    _handoffTranscript(text) {
      const app = getApp();
      if (!app || !app.globalData) return;
      const openid = app.globalData.openid || '';
      const ledgerId = (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
      app.globalData.pendingVoiceTranscript = {
        text: String(text || '').trim().slice(0, 400),
        openid,
        ledgerId,
        createdAt: Date.now(),
      };
      wx.navigateTo({
        url: '/pkg-record/record/voice',
        fail: (err) => {
          console.error('[QuickRecord] navigate to voice fail:', err);
          app.globalData.pendingVoiceTranscript = null;
          this._showToast('跳转语音记账页失败', 'error');
        },
      });
    },

    onTapCancelOverlay() {
      this._endVoiceSession(true);
    },

    onTapSendOverlay() {
      this.setData({ isCancel: false });
      this._endVoiceSession(false);
    },

    onCloseMicPermission() {
      this.setData({ showMicPermissionModal: false });
    },

    onConfirmMicPermission() {
      this.setData({ showMicPermissionModal: false });
      if (typeof wx.openSetting === 'function') {
        wx.openSetting({});
      }
    },
  },
});
