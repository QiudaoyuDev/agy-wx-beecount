const { callCloud } = require('../../utils/cloud');
const app = getApp();
const normalize = value => String(value || '').toUpperCase().replace(/[\s-]/g, '');
Component({
  properties: { appearanceStyle: { type: String, value: '' }, topInset: { type: Number, value: 20 }, initialCode: { type: String, value: '' } },
  data: { stage: 'choose', type: 'personal', name: '', remark: '', code: '', preview: null, busy: false, error: '' },
  observers: { initialCode(value) { if (value) this.setData({ code: normalize(value), stage: 'join' }); } },
  methods: {
    choose(e) { if (!this.data.busy) this.setData({ stage: e.currentTarget.dataset.stage, error: '' }); },
    back() { if (!this.data.busy) this.setData({ stage: this.data.stage === 'preview' ? 'join' : 'choose', error: '' }); },
    selectType(e) { if (!this.data.busy) this.setData({ type: e.currentTarget.dataset.type }); },
    inputName(e) { this.setData({ name: e.detail.value, error: '' }); },
    inputRemark(e) { this.setData({ remark: e.detail.value }); },
    inputCode(e) { this.setData({ code: normalize(e.detail.value), error: '', preview: null }); },
    paste() { if (this.data.busy) return; wx.getClipboardData({ success: res => this.setData({ code: normalize(res.data), preview: null, error: '' }) }); },
    async create(e) {
      if (this.data.busy) return;
      const useDefault = e.currentTarget.dataset.default === 'yes';
      const name = this.data.name.trim();
      if (!useDefault && (!name || Array.from(name).length > 8)) { this.setData({ error: '账本名称需为 1–8 个字符' }); return; }
      this.setData({ busy: true, error: '' });
      try {
        await callCloud('ledger/first/create', { useDefault, name, type: this.data.type, remark: this.data.remark }, { showError: false, timeoutMs: 10000 });
        await this.finish();
      } catch (error) { this.setData({ error: error.code === 'CLOUD_TIMEOUT' ? '请求超时，结果尚未确认。请重新检查。' : (error.message || '创建失败，请重试') }); }
      finally { this.setData({ busy: false }); }
    },
    async previewInvite() {
      if (this.data.busy) return;
      const code = normalize(this.data.code);
      if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) { this.setData({ error: '请输入有效的 8 位邀请码' }); return; }
      this.setData({ busy: true, error: '' });
      try { const preview = await callCloud('invite/preview', { inviteCode: code }, { showError: false }); this.setData({ preview, stage: 'preview' }); }
      catch (error) { this.setData({ error: error.message || '验证失败，请重试' }); }
      finally { this.setData({ busy: false }); }
    },
    async join() {
      if (this.data.busy || !this.data.preview) return;
      this.setData({ busy: true, error: '' });
      try {
        const result = await callCloud('invite/join-token', { inviteToken: this.data.code }, { showError: false });
        await callCloud('ledger/current/set', { ledgerId: result.ledgerId }, { showError: false });
        await this.finish();
      } catch (error) { this.setData({ error: error.message || '加入失败，请重试' }); }
      finally { this.setData({ busy: false }); }
    },
    async finish() {
      app.globalData.pendingInviteCode = '';
      const result = await app.login();
      if (!result.success || !app.globalData.isLoggedIn) throw new Error('账本状态尚未确认，请重新检查');
      this.triggerEvent('ready');
    },
  },
});
