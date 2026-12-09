// 用户外观：云端只保存可跨设备的偏好，卡片材质仅保存在当前设备。
const { callCloud } = require('./cloud');
const DEFAULTS = Object.freeze({ userChosenPrimary: '#F8C91C', skinId: 'none', animationEnabled: true, incomeIsRed: true, briefTone: 'gentle', materialOpacity: 0.4, materialBlur: 0 });
const CLOUD_KEYS = ['userChosenPrimary', 'skinId', 'animationEnabled', 'incomeIsRed', 'briefTone'];
const SKINS = ['none', 'anniversary', 'anniv_cake', 'aurora', 'mountains'];
const BRIEF_TONES = ['gentle', 'concise', 'sharp'];
const BOUND = { anniversary: '#F8C91C', anniv_cake: '#FF7A45' };
const KEY = 'yueji.appearance.v1';
let owner = '';
let overrideTheme = null;
let state = { ...DEFAULTS };
let dirty = {};
let listeners = [];
let loaded = false;
let syncing = false;
let generations = {};
let verified = false;
let epoch = 0;
let refreshSequence = 0;
let appliedRefresh = {};
let retryTimer = null;
let retryDelay = 1000;
let retrySequence = 0;
let pending = false;
let refreshAfterSync = false;
let operation = null;
let deviceId = '';
let operationSequence = 0;
const MAX_RETRY_DELAY = 30000;

function cancelRetry() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
}
function scheduleRetry(account, currentEpoch) {
  if (retryTimer !== null || !owner || !verified || owner !== account || epoch !== currentEpoch) return;
  const delay = retryDelay;
  retrySequence++;
  retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (owner === account && verified && epoch === currentEpoch) syncAppearance();
  }, delay);
  if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
}
const LAST_OWNER = KEY + ':lastOwner';

function readStorage(key) { try { return wx.getStorageSync(key); } catch (_) { return null; } }
function save() { try { wx.setStorageSync(KEY + (owner ? ':' + owner : ''), { state, dirty, operation, deviceId, operationSequence }); return true; } catch (e) { console.warn('[appearance] storage failed', e); return false; } }
function newOperationId() {
  return Date.now().toString(36) + '-' + Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x100000000).toString(36)).join('-');
}
function normalize(input, base) {
  const next = { ...base };
  if (!input || typeof input !== 'object') return next;
  if (typeof input.userChosenPrimary === 'string' && /^#[0-9a-f]{6}$/i.test(input.userChosenPrimary)) next.userChosenPrimary = input.userChosenPrimary.toUpperCase();
  if (SKINS.indexOf(input.skinId) >= 0) next.skinId = input.skinId;
  if (BRIEF_TONES.indexOf(input.briefTone) >= 0) next.briefTone = input.briefTone;
  ['animationEnabled', 'incomeIsRed'].forEach(k => { if (typeof input[k] === 'boolean') next[k] = input[k]; });
  if (typeof input.materialOpacity === 'number' && Number.isFinite(input.materialOpacity)) next.materialOpacity = Math.max(0.1, Math.min(1, input.materialOpacity));
  if (typeof input.materialBlur === 'number' && Number.isFinite(input.materialBlur)) next.materialBlur = Math.max(0, Math.min(16, input.materialBlur));
  return next;
}
function init() {
  if (loaded) return;
  loaded = true;
  const lastOwner = readStorage(LAST_OWNER);
  if (typeof lastOwner === 'string' && lastOwner) owner = lastOwner;
  const stored = readStorage(KEY + (owner ? ':' + owner : ''));
  if (stored && stored.state) { state = normalize(stored.state, DEFAULTS); dirty = stored.dirty || {}; operation = stored.operation || null; deviceId = stored.deviceId || ''; operationSequence = stored.operationSequence || 0; }
}
function getAppearance() { init(); return { ...state }; }
function rgba(hex, alpha) { return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alpha})`; }
function luminance(hex) {
  const channels = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function computeOpInk(hex, dark = false) {
  if (dark) return hex;
  if (hex === '#F8C91C') return '#854D0E';
  const [r, g, b] = [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.42));
  return `rgb(${r},${g},${b})`;
}
function getResolvedAppearance() {
  init();
  const dark = isDarkMode();
  const primaryColor = BOUND[state.skinId] || state.userChosenPrimary;
  const light = luminance(primaryColor);
  const onPrimary = (light + 0.05) / (luminance('#111827') + 0.05) >= 1.05 / (light + 0.05) ? '#111827' : '#FFFFFF';
  const opInk = computeOpInk(primaryColor, dark);
  const incomeColor = state.incomeIsRed ? '#EF4444' : '#22C55E';
  const expenseColor = state.incomeIsRed ? '#22C55E' : '#EF4444';
  const surface = dark
    ? (state.skinId === 'none' ? '#181C23' : `rgba(24,28,35,${state.materialOpacity})`)
    : (state.skinId === 'none' ? '#fff' : `rgba(255,255,255,${state.materialOpacity})`);
  const canvas = state.skinId === 'none' ? (dark ? '#0E1116' : '#f5f6f7') : 'transparent';
  const blur = state.skinId === 'none' ? 0 : state.materialBlur;
  const darkVars = dark
    ? `--bee-surface-solid:#181C23;--bee-canvas-solid:#0E1116;--bee-surface-elevated:#202632;--bee-soft:#222732;--bee-soft-hover:#2D3544;--bee-input-bg:#222732;--bee-input-focus-bg:#262D3B;--bee-divider:#2A313D;--bee-border:#2A313D;--bee-border-strong:#3B4455;--bee-text-primary:#F3F4F6;--bee-text-secondary:#94A3B8;--bee-text-muted:#64748B;--bee-placeholder:#64748B;--bee-chip-active-bg:${primaryColor};--bee-chip-active-ink:${onPrimary};--bee-accent-ink:${primaryColor};--bee-skeleton-base:#222732;--bee-skeleton-shimmer:rgba(255,255,255,0.08);--bee-danger:#F87171;--bee-danger-soft:rgba(248,113,113,0.16);--bee-liability:#FBBF24;--bee-liability-soft:rgba(251,191,36,0.16);--bee-transfer:#60A5FA;--bee-transfer-soft:rgba(96,165,250,0.16);--bee-overlay-bg:rgba(0,0,0,0.68);--bee-shadow-subtle:0 4rpx 20rpx rgba(0,0,0,0.32);--bee-shadow-card:0 6rpx 24rpx rgba(0,0,0,0.38);--bee-shadow-floating:0 8rpx 32rpx rgba(0,0,0,0.45);`
    : `--bee-surface-solid:#FFFFFF;--bee-canvas-solid:#F5F6F7;--bee-accent-ink:${opInk};`;
  const primaryTones = [12, 14, 16, 20, 22, 25, 28, 30, 35, 40, 45, 60, 80].map(alpha => `--bee-primary-soft-${alpha}:${rgba(primaryColor, alpha / 100)};`).join('');
  const style = `--bee-on-primary:${onPrimary};--bee-key-op-ink:${opInk};--bee-primary:${primaryColor};--bee-primary-light:${rgba(primaryColor, 0.12)};${primaryTones}--bee-income:${incomeColor};--bee-income-light:${rgba(incomeColor, 0.12)};--bee-expense:${expenseColor};--bee-expense-light:${rgba(expenseColor, 0.12)};--bee-material-opacity:${state.materialOpacity};--bee-material-blur:${state.materialBlur}px;--bee-surface:${surface};--bee-canvas:${canvas};--bee-card-blur:blur(${blur}px);${darkVars}`;
  return { ...state, darkMode: dark, primaryColor, onPrimary, onPrimaryLight: onPrimary === '#FFFFFF', opInk, primaryLocked: !!BOUND[state.skinId], incomeColor, expenseColor, style };
}
function notify() { const value = getResolvedAppearance(); listeners.slice().forEach(fn => { try { fn(value); } catch (e) { console.warn('[appearance] listener failed', e); } }); }
function notifyThemeChange(theme) {
  if (theme === 'dark' || theme === 'light') {
    overrideTheme = theme;
  }
  notify();
}
function subscribe(fn) { listeners.push(fn); return () => { listeners = listeners.filter(item => item !== fn); }; }
function updateAppearance(patch) {
  init();
  const next = normalize(patch, state);
  let changed = false;
  Object.keys(DEFAULTS).forEach(k => { if (next[k] !== state[k]) { changed = true; if (CLOUD_KEYS.indexOf(k) >= 0) dirty[k] = (Number(dirty[k]) || 0) + 1; } });
  if (changed) { state = next; save(); notify(); if (owner && verified) syncAppearance(); }
  return getResolvedAppearance();
}
function applyRemote(remote, bumpGeneration = true) {
  const normalized = normalize(remote, state);
  CLOUD_KEYS.forEach(k => { if (!dirty[k] && remote && Object.prototype.hasOwnProperty.call(remote, k)) { state[k] = normalized[k]; if (bumpGeneration) generations[k] = (generations[k] || 0) + 1; } });
  save(); notify();
}
// 登录后切换至账号独立缓存，未登录时的用户改动优先于云端。
function bindUser(openid, remote) {
  init();
  if (!openid) return;
  let accountCacheSaved = true;
  if (owner !== openid) {
    const hadAnonymous = !owner;
    const anonymousState = state, anonymousDirty = owner ? {} : dirty;
    const savedAnonymous = hadAnonymous ? readStorage(KEY) : null;
    const migrationState = savedAnonymous && savedAnonymous.state ? normalize(savedAnonymous.state, DEFAULTS) : anonymousState;
    const migrationDirty = savedAnonymous && savedAnonymous.dirty ? savedAnonymous.dirty : anonymousDirty;
    const migrationMaterial = savedAnonymous && savedAnonymous.state ? migrationState : anonymousState;
    const migrationStored = !!(savedAnonymous && savedAnonymous.state);
    owner = openid;
    epoch++;
    cancelRetry();
    retryDelay = 1000;
    pending = false;
    generations = {};
    appliedRefresh = {};
    const stored = readStorage(KEY + ':' + owner);
    state = normalize(stored && stored.state, DEFAULTS);
    dirty = stored && stored.dirty && typeof stored.dirty === 'object' ? stored.dirty : {};
    operation = stored && stored.operation || null;
    deviceId = stored && stored.deviceId || '';
    operationSequence = stored && stored.operationSequence || 0;
    CLOUD_KEYS.forEach(k => { if (migrationDirty[k]) { state[k] = migrationState[k]; dirty[k] = (Number(dirty[k]) || 0) + 1; } });
    if (!stored || migrationStored) { state.materialOpacity = migrationMaterial.materialOpacity; state.materialBlur = migrationMaterial.materialBlur; }
    // Keep anonymous data until the account cache has been durably written.
    // A later bind can safely retry migration after a storage failure.
    if (hadAnonymous) {
      // Preserve the anonymous record when the account cache cannot be persisted.
      accountCacheSaved = save();
      if (accountCacheSaved) { try { wx.removeStorageSync(KEY); } catch (_) {} }
    } else if (migrationStored) {
      accountCacheSaved = save();
      if (accountCacheSaved) { try { wx.removeStorageSync(KEY); } catch (_) {} }
    }
  }
  verified = true;
  if (accountCacheSaved) { try { wx.setStorageSync(LAST_OWNER, owner); } catch (_) {} }
  // A supplied account appearance is a complete server snapshot; absence of a
  // field means the server has no preference, not that the cache is authoritative.
  if (remote && typeof remote === 'object' && !Array.isArray(remote) && accountCacheSaved) {
    const snapshot = {};
    CLOUD_KEYS.forEach(k => { snapshot[k] = Object.prototype.hasOwnProperty.call(remote, k) ? remote[k] : DEFAULTS[k]; });
    applyRemote(snapshot);
  }
  if (accountCacheSaved) syncAppearance();
}
async function syncAppearance() {
  if (!owner || !verified) return;
  if (syncing) { pending = true; return; }
  cancelRetry();
  pending = false;
  syncing = true;
  const account = owner, currentEpoch = epoch;
  try {
    while (owner === account && epoch === currentEpoch && Object.keys(dirty).some(k => CLOUD_KEYS.indexOf(k) >= 0)) {
      if (!operation) {
        const versions = { ...dirty }, patch = {};
        CLOUD_KEYS.forEach(k => { if (versions[k]) patch[k] = state[k]; });
        if (!deviceId) deviceId = newOperationId();
        operationSequence++;
        operation = { id: deviceId + ':' + operationSequence, versions, patch };
      }
      // Never send an operation that cannot survive a restart.
      if (!save()) throw new Error('appearance operation persistence failed');
      const { versions, patch } = operation, before = { ...generations }, beforeRefresh = { ...appliedRefresh };
      const result = await callCloud('appearance/update', { appearance: patch, operationId: operation.id }, { showError: false });
      if (owner !== account || epoch !== currentEpoch) return;
      retryDelay = 1000;
      CLOUD_KEYS.forEach(k => { if (versions[k] && dirty[k] === versions[k]) delete dirty[k]; });
      operation = null;
      // A get overlapping this in-flight write can observe a later device's commit.
      // Reconcile after applying the update response so its older snapshot cannot win.
      const reconcileAfterResponse = refreshAfterSync;
      refreshAfterSync = false;
      // A duplicate response is a current snapshot; merge only fields not changed locally
      // or superseded by a refresh during this request.
      const remote = {};
      let needsReconcileRefresh = false;
      CLOUD_KEYS.forEach(k => {
        if ((generations[k] || 0) === (before[k] || 0) && (appliedRefresh[k] || 0) === (beforeRefresh[k] || 0) && result.appearance && Object.prototype.hasOwnProperty.call(result.appearance, k)) remote[k] = result.appearance[k];
        else if (versions[k] && dirty[k] === versions[k] && (appliedRefresh[k] || 0) !== (beforeRefresh[k] || 0)) needsReconcileRefresh = true;
      });
      applyRemote(remote);
      if (needsReconcileRefresh || reconcileAfterResponse) refreshAfterSync = true;
    }
  } catch (e) {
    console.warn('[appearance] sync deferred', e);
    scheduleRetry(account, currentEpoch);
  } finally {
    syncing = false;
    // A wakeup during a failed request must not bypass backoff and spin offline.
    if (owner !== account || epoch !== currentEpoch) {
      if (owner && verified) syncAppearance();
    } else if (pending && retryTimer === null) {
      pending = false;
      syncAppearance();
    } else if (refreshAfterSync && retryTimer === null) {
      refreshAfterSync = false;
      refreshAppearance();
    }
  }
}
async function refreshAppearance() {
  if (!owner || !verified) return;
  const account = owner, currentEpoch = epoch, sequence = ++refreshSequence, retryAtStart = retrySequence;
  try {
    const before = { ...generations };
    const result = await callCloud('appearance/get', {}, { showError: false });
    if (owner === account && epoch === currentEpoch) {
      if (result.appearance && typeof result.appearance === 'object' && !Array.isArray(result.appearance)) {
        const remote = {};
        let deferredDirty = false;
        CLOUD_KEYS.forEach(k => {
          if ((appliedRefresh[k] || 0) > sequence) return;
          appliedRefresh[k] = sequence;
          if (dirty[k]) { deferredDirty = true; return; }
          if ((generations[k] || 0) !== (before[k] || 0)) return;
          remote[k] = Object.prototype.hasOwnProperty.call(result.appearance, k) ? result.appearance[k] : DEFAULTS[k];
        });
        applyRemote(remote, false);
        if (deferredDirty) refreshAfterSync = true;
      }
    }
  } catch (e) { console.warn('[appearance] refresh deferred', e); }
  // A refresh already in flight when a sync failed must not cancel its new backoff.
  // A later refresh (for example after network recovery) still retries immediately.
  finally { if (owner === account && epoch === currentEpoch && (retryTimer === null || retrySequence === retryAtStart)) await syncAppearance(); }
}
function isDarkMode() {
  if (overrideTheme === 'dark') return true;
  if (overrideTheme === 'light') return false;
  try {
    if (typeof wx !== 'undefined') {
      const sys = wx.getAppBaseInfo ? wx.getAppBaseInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
      if (sys && sys.theme === 'dark') return true;
    }
  } catch (_) {}
  return false;
}

function getThemeBackgrounds(customAppearance, customIsDark, isCustomHeader = true, usePrimaryBackground = false) {
  const resolved = customAppearance || getResolvedAppearance();
  const primary = (resolved && resolved.primaryColor) || DEFAULTS.userChosenPrimary;
  const dark = typeof customIsDark === 'boolean' ? customIsDark : isDarkMode();
  const light = luminance(primary);
  const onPrimaryWhite = resolved && resolved.onPrimary ? resolved.onPrimary.toUpperCase() === '#FFFFFF' : (light + 0.05) / (luminance('#111827') + 0.05) < 1.05 / (light + 0.05);

  return {
    backgroundColor: usePrimaryBackground && !dark ? primary : (dark ? '#0E1116' : '#F7F8FA'),
    backgroundColorTop: isCustomHeader !== false && !dark ? primary : (dark ? '#181C23' : '#F7F8FA'),
    backgroundColorBottom: dark ? '#0E1116' : '#F5F6F7',
    textStyle: dark ? 'light' : (isCustomHeader !== false ? (onPrimaryWhite ? 'light' : 'dark') : 'dark')
  };
}

function applyThemeBackgrounds(customAppearance, customIsDark, isCustomHeader = true, usePrimaryBackground = false) {
  const bg = getThemeBackgrounds(customAppearance, customIsDark, isCustomHeader, usePrimaryBackground);
  if (typeof wx !== 'undefined') {
    if (wx.setBackgroundColor) {
      wx.setBackgroundColor({
        backgroundColor: bg.backgroundColor,
        backgroundColorTop: bg.backgroundColorTop,
        backgroundColorBottom: bg.backgroundColorBottom,
        fail() {}
      });
    }
    if (wx.setBackgroundTextStyle) {
      wx.setBackgroundTextStyle({
        textStyle: bg.textStyle,
        fail() {}
      });
    }
  }
  return bg;
}

module.exports = { DEFAULTS, getAppearance, getResolvedAppearance, updateAppearance, subscribe, bindUser, syncAppearance, refreshAppearance, notifyThemeChange, isDarkMode, getThemeBackgrounds, applyThemeBackgrounds };
