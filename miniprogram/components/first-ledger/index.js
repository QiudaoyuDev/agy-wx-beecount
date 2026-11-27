const { callCloud } = require('../../utils/cloud');
const { describeInviteError } = require('../../utils/share');
const app = getApp();

const MAX_NAME_POINTS = 8;
const MAX_REMARK_POINTS = 80;
const EXCLUDED_CODE_CHARS = /[01IO]/i;
const SMART_TOKEN_EXTRACT = /[A-HJ-NP-Z2-9]{4}[\s-]?[A-HJ-NP-Z2-9]{4}/i;

function countPoints(value) {
  return Array.from(String(value || '')).length;
}

function limitPoints(value, max) {
  const chars = Array.from(String(value || ''));
  return {
    value: chars.slice(0, max).join(''),
    truncated: chars.length > max,
  };
}

function normalize(value) {
  const raw = String(value || '');
  if (raw.length > 9 || /[^\x20-\x7E]/.test(raw)) {
    const matched = raw.toUpperCase().match(SMART_TOKEN_EXTRACT);
    if (matched) return matched[0].replace(/[\s-]/g, '');
  }
  return raw.toUpperCase().replace(/[\s-]/g, '').slice(0, 8);
}

function buildCodeState(raw) {
  const str = String(raw || '');
  const hadExcluded = EXCLUDED_CODE_CHARS.test(str);
  const code = normalize(str);
  const codeChars = Array.from({ length: 8 }, (_, idx) => code[idx] || '');
  const formattedCode = code.length > 4 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
  return {
    code,
    codeChars,
    formattedCode,
    filterWarn: hadExcluded ? '邀请码不含数字 0、1 与字母 I、O' : '',
  };
}

Component({
  properties: {
    appearanceStyle: { type: String, value: '' },
    dark: { type: Boolean, value: false },
    topInset: { type: Number, value: 20 },
    initialCode: { type: String, value: '' },
    visible: { type: Boolean, value: true },
    errorMessage: { type: String, value: '' },
  },
  data: {
    stage: 'choose',
    type: 'personal',
    name: '',
    remark: '',
    nameLength: 0,
    remarkLength: 0,
    nameError: '',
    remarkError: '',
    code: '',
    formattedCode: '',
    codeChars: ['', '', '', '', '', '', '', ''],
    filterWarn: '',
    preview: null,
    busy: false,
    error: '',
  },
  observers: {
    initialCode(value) {
      if (value) {
        const next = buildCodeState(value);
        this.setData({ ...next, stage: 'join', error: '' }, () => {
          if (/^[A-HJ-NP-Z2-9]{8}$/.test(next.code) && this._autoPreviewedCode !== next.code) {
            this._autoPreviewedCode = next.code;
            this.previewInvite();
          }
        });
      }
    },
    errorMessage(value) {
      if (value) this.setData({ error: String(value) });
    },
  },
  methods: {
    choose(e) {
      if (!this.data.busy) {
        this.setData({ stage: e.currentTarget.dataset.stage, error: '', nameError: '', remarkError: '' });
      }
    },
    back() {
      if (!this.data.busy) {
        this.setData({ stage: this.data.stage === 'preview' ? 'join' : 'choose', error: '', nameError: '', remarkError: '' });
      }
    },
    selectType(e) {
      if (!this.data.busy) {
        this.setData({ type: e.currentTarget.dataset.type });
      }
    },
    inputName(e) {
      const raw = e && e.detail ? e.detail.value : '';
      const limited = limitPoints(raw, MAX_NAME_POINTS);
      const nameError = limited.truncated ? `最多 ${MAX_NAME_POINTS} 字，超出已自动截断` : '';
      this.setData({
        name: limited.value,
        nameLength: countPoints(limited.value),
        nameError,
        error: '',
      });
    },
    clearName() {
      if (this.data.busy) return;
      this.setData({ name: '', nameLength: 0, nameError: '', error: '' });
    },
    inputRemark(e) {
      const raw = e && e.detail ? e.detail.value : '';
      const limited = limitPoints(raw, MAX_REMARK_POINTS);
      const remarkError = limited.truncated ? `最多 ${MAX_REMARK_POINTS} 字，超出已自动截断` : '';
      this.setData({
        remark: limited.value,
        remarkLength: countPoints(limited.value),
        remarkError,
      });
    },
    clearRemark() {
      if (this.data.busy) return;
      this.setData({ remark: '', remarkLength: 0, remarkError: '' });
    },
    inputCode(e) {
      const raw = e && e.detail ? e.detail.value : '';
      const next = buildCodeState(raw);
      this.setData({ ...next, error: '', preview: null });
    },
    clearCode() {
      if (this.data.busy) return;
      this.setData({
        code: '',
        formattedCode: '',
        codeChars: ['', '', '', '', '', '', '', ''],
        filterWarn: '',
        error: '',
        preview: null,
      });
    },
    paste() {
      if (this.data.busy) return;
      wx.getClipboardData({
        success: res => {
          const next = buildCodeState(res && res.data);
          this.setData({ ...next, preview: null, error: '' });
        },
        fail: () => {
          this.setData({ error: '请长按输入框直接粘贴' });
        },
      });
    },
    async create(e) {
      if (this.data.busy) return;
      const dataset = (e && e.currentTarget && e.currentTarget.dataset) || {};
      const useDefault = dataset.default === 'yes';
      const name = String(this.data.name || '').trim();
      const remark = String(this.data.remark || '');
      if (!useDefault && (!name || countPoints(name) > MAX_NAME_POINTS)) {
        const msg = '账本名称需为 1–8 个字符';
        this.setData({ error: msg, nameError: msg });
        return;
      }
      if (!useDefault && countPoints(remark) > MAX_REMARK_POINTS) {
        const msg = `用途描述最多 ${MAX_REMARK_POINTS} 个字符`;
        this.setData({ error: msg, remarkError: msg });
        return;
      }
      this.setData({ busy: true, error: '', nameError: '', remarkError: '' });
      try {
        await callCloud('ledger/first/create', { useDefault, name, type: this.data.type, remark }, { showError: false, timeoutMs: 10000 });
        await this.finish();
      } catch (error) {
        this.setData({
          error: error.code === 'CLOUD_TIMEOUT' ? '网络超时，结果待确认，请重试检查' : (error.message || '创建失败，请重试'),
        });
      } finally {
        this.setData({ busy: false });
      }
    },
    async previewInvite() {
      if (this.data.busy) return;
      const code = normalize(this.data.code);
      if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
        this.setData({ error: '请输入有效的 8 位邀请码' });
        return;
      }
      this.setData({ busy: true, error: '' });
      try {
        const preview = await callCloud('invite/preview', { inviteCode: code }, { showError: false });
        this.setData({ preview, stage: 'preview' });
      } catch (error) {
        const described = describeInviteError(error);
        this.setData({ error: `${described.title}：${described.hint}` });
      } finally {
        this.setData({ busy: false });
      }
    },
    async join() {
      if (this.data.busy || !this.data.preview) return;
      this.setData({ busy: true, error: '' });
      try {
        const result = await callCloud('invite/join-token', { inviteToken: this.data.code }, { showError: false });
        await callCloud('ledger/current/set', { ledgerId: result.ledgerId }, { showError: false });
        await this.finish();
      } catch (error) {
        this.setData({ error: error.message || '加入失败，请重试' });
      } finally {
        this.setData({ busy: false });
      }
    },
    async finish() {
      app.globalData.pendingInviteCode = '';
      const result = await app.login();
      if (!result.success || !app.globalData.isLoggedIn) throw new Error('账本状态尚未确认，请重新检查');
      this.triggerEvent('ready');
    },
  },
});
