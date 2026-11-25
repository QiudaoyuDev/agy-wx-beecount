const app = getApp();
const { callCloud } = require('../../utils/cloud');
const appearance = require('../../utils/appearance');

const MEMBERS_CACHE_TTL_MS = 30000;
const _membersCache = new Map();

function getMembersCacheKey(ledgerId) {
  const openid = (app && app.globalData && app.globalData.openid) || 'anon';
  return `${openid}:${ledgerId || ''}`;
}

/** 与邀请结果页一致：8 位码统一以 XXXX XXXX 分组展示。 */
function formatGroupedCode(value) {
  const raw = String(value || '').toUpperCase().replace(/[\s-]/g, '').slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)} ${raw.slice(4)}` : raw;
}

Page({
  data: { loading: true, error: false, noLedger: false, overlayClosing: "", ledgerId: '', ledgerOptions: [], ledgerPickerVisible: false, ledgerListLoading: false, ledgerListError: false, ledger: {}, members: [], canManage: false, ownerTransfer: null, invites: [], invitesError: false, invitesLoading: false, busy: false, activeMemberSheet: null, copiedInviteId: '', confirmModal: { visible: false, title: '', content: '', variant: 'normal', execute: null }, appearance: {}, appearanceVisible: false, darkMode: false },
  onLoad(options = {}) {
    this._requestedId = options.ledgerId ? String(options.ledgerId) : '';
    this._themeListener = () => this.applyTheme();
    this.applyTheme();
    if (wx.onThemeChange) wx.onThemeChange(this._themeListener);
    this._unsubscribeAppearance = appearance.subscribe((value) => this.applyTheme(value));
    app.whenLoginReady(() => { if (!this._unloaded) { this._ready = true; this.loadLedgers(); this.loadMembers(); } });
  },
  onShow() {
    this.setData({ appearanceVisible: true });
    this.applyTheme();
    // 首页打开抽屉时会置 tabbar.modalHidden，跨 Tab 返回需复位，避免底栏残留隐藏态。
    try {
      const tabBar = this.getTabBar && this.getTabBar();
      if (tabBar) tabBar.setData({ modalHidden: false });
    } catch (_) {}
    if (this._ready && this._wasHidden) { this._wasHidden = false; this.refreshMembersOnShow(); }
  },
  onHide() { this._wasHidden = true; this.setData({ appearanceVisible: false }); },
  onUnload() { this._unloaded = true; if (this._overlayExitTimer) { clearTimeout(this._overlayExitTimer); this._overlayExitTimer = null; } if (this._copyFeedbackTimer) { clearTimeout(this._copyFeedbackTimer); this._copyFeedbackTimer = null; } if (wx.offThemeChange && this._themeListener) wx.offThemeChange(this._themeListener); if (this._unsubscribeAppearance) this._unsubscribeAppearance(); },
  /** 统一弹层退出：保留节点播放退出动画后再卸载。 */
  scheduleOverlayExit(name, skipSetData = false) {
    if (!skipSetData) this.setData({ overlayClosing: name });
    if (this._overlayExitTimer) clearTimeout(this._overlayExitTimer);
    this._overlayExitTimer = setTimeout(() => {
      this._overlayExitTimer = null;
      if (this._unloaded) return;
      this.setData({ overlayClosing: "" });
    }, 240);
  },
  applyTheme(value) {
    const current = value || appearance.getResolvedAppearance();
    let darkMode = false;
    try { darkMode = appearance.isDarkMode(); } catch (_) {}
    this.setData({ appearance: current, darkMode });
    appearance.applyThemeBackgrounds(current, undefined, true);
    if (wx.setNavigationBarColor) wx.setNavigationBarColor({ frontColor: darkMode ? '#FFFFFF' : '#000000', backgroundColor: darkMode ? '#24292E' : (current.primaryColor || '#F8C91C') });
  },
  async loadLedgers() {
    const sequence = this._ledgerListSequence = (this._ledgerListSequence || 0) + 1;
    this.setData({ ledgerListLoading: true, ledgerListError: false });
    try {
      const result = await callCloud('ledger/list', {}, { showError: false });
      if (this._unloaded || sequence !== this._ledgerListSequence) return;
      const ledgers = result.ledgers || [];
      this.setData({ ledgerOptions: ledgers, ledgerListLoading: false, ledgerListError: false });
      if (!this.data.ledgerId && ledgers.length) { this._selectedId = String(ledgers[0]._id); this.loadMembers(); }
    } catch (_) { if (!this._unloaded && sequence === this._ledgerListSequence) this.setData({ ledgerListLoading: false, ledgerListError: true }); }
  },
  onOpenLedgerPicker() { if (!this.data.busy) this.setData({ ledgerPickerVisible: true, overlayClosing: "" }); },
  onCloseLedgerPicker() { this.setData({ ledgerPickerVisible: false, overlayClosing: "picker" }); this.scheduleOverlayExit("picker", true); },
  onSelectLedger(e) {
    const id = String(e.currentTarget.dataset.id || '');
    if (this.data.busy || !this.data.ledgerOptions.some((item) => String(item._id) === id)) return;
    if (this._copyFeedbackTimer) { clearTimeout(this._copyFeedbackTimer); this._copyFeedbackTimer = null; }
    this.setData({ ledgerPickerVisible: false, copiedInviteId: '' });
    if (id === this.data.ledgerId) return;
    this._selectedId = id;
    this.loadMembers();
  },
  refreshMembersOnShow() {
    const ledgerId = this._selectedId || this._requestedId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    if (!ledgerId) return this.loadMembers();
    const dirty = app && app.globalData && app.globalData.membersDirtyLedgerId === ledgerId;
    if (dirty && app.globalData) {
      app.globalData.membersDirtyLedgerId = '';
      _membersCache.delete(getMembersCacheKey(ledgerId));
      return this.loadMembers({ silent: true });
    }
    const cached = _membersCache.get(getMembersCacheKey(ledgerId));
    const hasCurrentView = this.data.ledgerId === ledgerId && !this.data.loading && !this.data.error && !this.data.noLedger;
    if (cached && hasCurrentView && (Date.now() - cached.fetchedAt < MEMBERS_CACHE_TTL_MS)) {
      return;
    }
    return this.loadMembers({ silent: hasCurrentView });
  },
  async loadMembers({ silent = false } = {}) {
    const ledgerId = this._selectedId || this._requestedId || (app.globalData.currentLedger && app.globalData.currentLedger._id) || '';
    const sequence = this._loadSequence = (this._loadSequence || 0) + 1;
    this._inviteSequence = (this._inviteSequence || 0) + 1;
    if (this._copyFeedbackTimer) { clearTimeout(this._copyFeedbackTimer); this._copyFeedbackTimer = null; }
    const selectedLedger = this.data.ledgerOptions.find((item) => String(item._id) === ledgerId);
    const cacheKey = getMembersCacheKey(ledgerId);
    const keepVisible = silent && this.data.ledgerId === ledgerId && !this.data.error;
    if (!keepVisible) {
      this.setData({ loading: true, error: false, noLedger: false, ledger: selectedLedger ? { name: selectedLedger.name } : {}, members: [], canManage: false, ownerTransfer: null, invites: [], invitesError: false, invitesLoading: false, copiedInviteId: '', ledgerId });
    }
    // 「还没有账本」不是网络错误：单独用空态承接，避免误报并给出真实下一步。
    if (!ledgerId) { this.setData({ loading: false, noLedger: true, error: false }); return; }
    try {
      const result = await callCloud('ledger/members/get', { ledgerId }, { showError: false });
      if (this._unloaded || sequence !== this._loadSequence) return;
      const members = (result.members || []).map((item) => ({
        ...item,
        roleText: item.role === 'owner' ? '所有者' : item.role === 'member' ? '协作成员' : '只读访客',
        roleDesc: item.role === 'owner' ? '账本所有者' : item.role === 'member' ? '协作成员' : '只读访客 · 仅支持查看账目'
      }));
      const canManage = !!result.canManage;
      this.setData({ loading: canManage && !keepVisible, error: false, ledger: result.ledger || {}, members, canManage, ownerTransfer: result.ownerTransfer || null, invitesLoading: canManage && !keepVisible });
      if (canManage) {
        await this.loadInvites(ledgerId, sequence, { silent: keepVisible });
        if (!this._unloaded && sequence === this._loadSequence) {
          this.setData({ loading: false });
          _membersCache.set(cacheKey, { fetchedAt: Date.now() });
        }
      } else {
        _membersCache.set(cacheKey, { fetchedAt: Date.now() });
      }
    } catch (_) {
      if (!this._unloaded && sequence === this._loadSequence) {
        if (keepVisible) {
          this.setData({ loading: false });
        } else {
          this.setData({ loading: false, error: true, canManage: false, members: [] });
        }
      }
    }
  },
  async loadInvites(ledgerId = this.data.ledgerId, sequence = this._loadSequence, { silent = false } = {}) {
    if (typeof ledgerId !== 'string') ledgerId = this.data.ledgerId;
    if (!this.data.canManage || !ledgerId) return;
    const inviteSequence = this._inviteSequence = (this._inviteSequence || 0) + 1;
    if (!silent) this.setData({ invitesLoading: true, invitesError: false });
    try {
      const result = await callCloud('invite/list', { ledgerId }, { showError: false });
      if (this._unloaded || sequence !== this._loadSequence || inviteSequence !== this._inviteSequence || ledgerId !== this.data.ledgerId) return;
      const invites = (result.invites || []).map((item) => { const date = new Date(Number(item.expiresAt)); return { ...item, displayToken: formatGroupedCode(item.token), expiresText: Number.isNaN(date.getTime()) ? '时间未知' : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` }; });
      this.setData({ invites, invitesError: false, invitesLoading: false });
    } catch (_) {
      if (!this._unloaded && sequence === this._loadSequence && inviteSequence === this._inviteSequence && ledgerId === this.data.ledgerId) {
        if (silent) {
          this.setData({ invitesLoading: false });
        } else {
          this.setData({ invites: [], invitesError: true, invitesLoading: false });
        }
      }
    }
  },
  confirmAction(title, content, route, payload = {}, afterLeave = false) {
    if (this.data.busy || this.data.loading || this.data.error || !this.data.ledgerId) return;
    const ledgerId = this.data.ledgerId;
    const sequence = this._loadSequence;
    const execute = async () => {
      if (this.data.busy || this._unloaded || this.data.ledgerId !== ledgerId || this._loadSequence !== sequence) return;
      this.setData({ busy: true });
      try {
        await callCloud(route, { ...payload, ledgerId }, { showError: false });
        if (this._unloaded) return;
        if (afterLeave) {
          if (typeof app.invalidateDomain === 'function') app.invalidateDomain('ledgers');
          if (typeof app.invalidateDashboardCache === 'function') app.invalidateDashboardCache(ledgerId);
          if (app.globalData.currentLedger && app.globalData.currentLedger._id === ledgerId) {
            app.setCurrentLedger(null);
            if (app.globalData.user) app.globalData.user.currentLedgerId = '';
            try { const list = await callCloud('ledger/list', {}, { showError: false }); if (list.ledgers && list.ledgers.length) { await callCloud('ledger/current/set', { ledgerId: list.ledgers[0]._id }, { showError: false }); app.setCurrentLedger(list.ledgers[0]); } } catch (_) { wx.showToast({ title: '已退出，请重新选择账本', icon: 'none' }); }
          }
          wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/index/index' }) });
        } else {
          _membersCache.delete(getMembersCacheKey(ledgerId));
          await this.loadMembers({ silent: true });
        }
      } catch (error) { if (!this._unloaded) wx.showToast({ title: error.message || '操作失败，请重试', icon: 'none' }); }
      finally { if (!this._unloaded) this.setData({ busy: false }); }
    };

    // 统一走 bee-confirm：这里曾额外调起微信原生确认框，导致自定义弹层与
    // 原生弹层叠加；原生「取消」不清理 confirmModal，用户随后点自定义「确认」
    // 会把已取消的高危操作照常执行。确认/取消回调由下方两个方法闭环。
    this.setData({
      confirmModal: {
        visible: true,
        title,
        content,
        variant: (route.includes('leave') || route.includes('remove') || route.includes('revoke')) ? 'danger' : 'normal',
        execute,
      },
    });
  },
  onConfirmModalAction() {
    const modal = this.data.confirmModal;
    if (!modal || !modal.execute) return;
    this.setData({ confirmModal: { visible: false, title: '', content: '', variant: 'normal', execute: null } });
    modal.execute();
  },
  onCancelModalAction() {
    this.setData({ confirmModal: { visible: false, title: '', content: '', variant: 'normal', execute: null } });
  },
  onOpenMemberActions(e) {
    if (this.data.busy) return;
    const member = e.currentTarget.dataset.member;
    if (member) this.setData({ activeMemberSheet: member, overlayClosing: "" });
  },
  onCloseMemberActions() {
    this.setData({ activeMemberSheet: null, overlayClosing: "memberSheet" });
    this.scheduleOverlayExit("memberSheet", true);
  },
  onRemove(e) {
    this.setData({ activeMemberSheet: null });
    const { openid, name, role } = e.currentTarget.dataset;
    if (!this.data.canManage || !openid || role === 'owner') return;
    this.confirmAction('移除成员', `确认将“${name}”移出账本？权限立即失效，历史记录保留。`, 'ledger/members/remove', { targetOpenid: openid }, false);
  },
  onRole(e) {
    this.setData({ activeMemberSheet: null });
    const { openid, name, role } = e.currentTarget.dataset;
    if (!this.data.canManage || this.data.ledger.type !== 'shared' || !openid || !['member', 'visitor'].includes(role)) return;
    const next = role === 'member' ? 'visitor' : 'member';
    this.confirmAction('调整权限', `将“${name}”设为${next === 'member' ? '协作成员' : '只读访客'}？历史记录保留。`, 'ledger/members/role', { targetOpenid: openid, role: next }, false);
  },
  onTransfer(e) {
    this.setData({ activeMemberSheet: null });
    const { openid, name, role } = e.currentTarget.dataset;
    if (!this.data.canManage || this.data.ledger.type !== 'shared' || role !== 'member' || !openid) return;
    this.confirmAction('转移账本所有权', `向“${name}”发起转移？对方确认后，你将成为协作成员。`, 'ledger/owner-transfer/request', { targetOpenid: openid }, false);
  },
  onRespondTransfer(e) { if (!this.data.ownerTransfer) return; const accept = e.currentTarget.dataset.accept; if (accept && this.data.canManage) return; this.confirmAction(accept ? '接受所有权' : '取消转移', accept ? '确认成为账本所有者？原所有者将成为协作成员。' : '确认取消此次所有权转移？', accept ? 'ledger/owner-transfer/accept' : 'ledger/owner-transfer/cancel', {}, false); },
  onLeave() { if (this.data.canManage || this.data.loading || this.data.error) return; this.confirmAction('退出账本', '退出后将无法访问账本，历史记录及创建者信息保留。确认退出？', 'ledger/members/leave', {}, true); },
  onInvite() { if (!this.data.canManage || !this.data.ledgerId || this.data.busy || this.data.loading || this.data.error) return; wx.navigateTo({ url: `/pages/share/invite?ledgerId=${encodeURIComponent(this.data.ledgerId)}` }); },
  goToLedgerManagement() { wx.navigateTo({ url: '/pkg-ledger/ledgers/ledgers' }); },
  onCopyInviteCode(e) {
    if (this.data.busy || !this.data.canManage) return;
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const invite = dataset.invite || {};
    const rawCode = dataset.token || invite.token || dataset.code || invite.displayToken || '';
    const code = String(rawCode).replace(/\s+/g, '');
    const inviteId = String(dataset.id || invite.id || '');
    if (!code || !wx.setClipboardData) return;
    if (wx.vibrateShort) {
      try { wx.vibrateShort({ type: 'light' }); } catch (_) {}
    }
    wx.setClipboardData({
      data: code,
      success: () => {
        if (this._unloaded) return;
        if (this._copyFeedbackTimer) clearTimeout(this._copyFeedbackTimer);
        this.setData({ copiedInviteId: inviteId });
        this._copyFeedbackTimer = setTimeout(() => {
          this._copyFeedbackTimer = null;
          if (!this._unloaded) this.setData({ copiedInviteId: '' });
        }, 1800);
      },
      fail: () => {
        if (!this._unloaded) wx.showToast({ title: '复制失败，请重试', icon: 'none' });
      },
    });
  },
  onRevoke(e) {
    const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const { id, code } = dataset;
    if (this.data.busy || !this.data.canManage || !id) return;
    this.confirmAction('撤销邀请', `邀请码 ${code || id} 撤销后，该邀请码及分享链接将立即失效。`, 'invite/revoke', { inviteId: id }, false);
  },
  onShareAppMessage(options = {}) {
    if (
      options &&
      options.from === 'button' &&
      this.data.canManage &&
      !this.data.busy &&
      !this.data.loading &&
      !this.data.error
    ) {
      const dataset = (options.target && options.target.dataset) || {};
      const invite = dataset.invite || {};
      const rawToken = dataset.token || invite.token || dataset.code || invite.displayToken || '';
      const token = String(rawToken).toUpperCase().replace(/[\s-]/g, '').slice(0, 8);
      if (token) {
        const ledgerName = (this.data.ledger && this.data.ledger.name) || '共享账本';
        return {
          title: `邀请你加入账本「${ledgerName}」`,
          path: `/pages/share/invite?inviteCode=${encodeURIComponent(token)}`,
          imageUrl: '/images/launcher_legacy.png',
        };
      }
    }
    return {
      title: '蜜记账本',
      path: '/pages/index/index',
      imageUrl: '/images/launcher_legacy.png',
    };
  },
  preventBubble() {},
  preventTouchMove() {},
});
