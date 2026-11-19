// Run with: node --test tests/app-appearance.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const appPath = require.resolve('../miniprogram/app');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(t, callCloud = async () => ({}), useRealAppearance = false) {
  const previous = { Page: global.Page, App: global.App, wx: global.wx, getApp: global.getApp, getCurrentPages: global.getCurrentPages };
  const consoleMethods = { log: console.log, warn: console.warn };
  console.log = console.warn = () => {};
  const listeners = new Set();
  const navigation = [], bindings = [], redirects = [];
  let network, app, registered, refreshes = 0;
  let current = { primaryColor: '#123456' };
  const appearance = {
    getResolvedAppearance: () => current,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    refreshAppearance() { refreshes++; },
    bindUser(...args) { bindings.push(args); }
  };
  global.Page = options => { registered = options; return options; };
  global.App = options => { app = options; };
  global.getApp = () => app;
  global.getCurrentPages = () => [];
  global.wx = {
    cloud: { init() {} },
    getWindowInfo: () => ({ statusBarHeight: 20, screenHeight: 800, screenWidth: 400 }),
    onNetworkStatusChange: fn => { network = fn; },
    setNavigationBarColor: options => navigation.push(options),
    switchTab: options => redirects.push(options.url)
  };
  const originalLoad = Module._load;
  const appearancePath = require.resolve('../miniprogram/utils/appearance');
  const storage = new Map();
  global.wx.getStorageSync = key => storage.get(key);
  global.wx.setStorageSync = (key, value) => storage.set(key, value);
  global.wx.removeStorageSync = key => storage.delete(key);
  delete require.cache[appPath];
  if (useRealAppearance) delete require.cache[appearancePath];
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === appPath) {
      if (request === './utils/cloud') return { callCloud };
      if (request === './utils/appearance' && !useRealAppearance) return appearance;
    }
    if (useRealAppearance && parent && parent.filename === appearancePath && request === './cloud') return { callCloud };
    return originalLoad.apply(this, arguments);
  };
  try { require(appPath); } finally { Module._load = originalLoad; }
  t.after(() => {
    delete require.cache[appPath];
    if (useRealAppearance) delete require.cache[appearancePath];
    Object.assign(console, consoleMethods);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete global[key]; else global[key] = value;
    }
  });
  return {
    app, navigation, bindings, listeners, redirects, storage,
    register: options => { const result = global.Page(options); assert.equal(result, registered); return result; },
    emit(value) { current = value; for (const fn of listeners) fn(value); },
    network: connected => network({ isConnected: connected }),
    refreshes: () => refreshes
  };
}

test('cold login refreshes an appearance changed after the login snapshot was taken', async t => {
  const login = deferred();
  let remote = { skinId: 'aurora' };
  const snapshot = { ...remote }, calls = [];
  const env = setup(t, async (name) => {
    calls.push(name);
    if (name === 'auth/login') return login.promise;
    if (name === 'appearance/get') return { appearance: { ...remote } };
    throw new Error(`unexpected ${name}`);
  }, true);
  const realAppearance = require('../miniprogram/utils/appearance');
  env.storage.set('profileAuthorizationAccepted', true);
  env.app.onLaunch({});
  env.app.onShow(); // Before identity is verified, this cannot fetch.
  remote = { skinId: 'mountains' };
  login.resolve({ openid: 'alice', user: { appearance: snapshot }, currentLedger: { _id: 'ledger-1' } });
  await env.app._loginPromise;
  await tick();
  assert.deepEqual(calls, ['auth/login', 'appearance/get']);
  assert.equal(realAppearance.getAppearance().skinId, 'mountains');
});

test('Page wrapper preserves lifecycle context, arguments and results, and detaches subscriptions', t => {
  const env = setup(t);
  const calls = [];
  const page = env.register({
    data: { existing: 42 },
    onShow(...args) { calls.push(['show', this, args]); return 'shown'; },
    onHide(...args) { calls.push(['hide', this, args]); return 'hidden'; },
    onUnload(...args) { calls.push(['unload', this, args]); return 'unloaded'; }
  });
  assert.equal(page.data.existing, 42);
  assert.equal(page.data.appearanceVisible, false);
  env.app.globalData.isLoggedIn = true;
  const instance = { route: 'pages/analytics/analytics', data: { ...page.data }, setData(patch) { Object.assign(this.data, patch); } };
  assert.equal(page.onShow.call(instance, 'first'), 'shown');
  assert.equal(instance.data.appearanceVisible, true);
  assert.equal(env.listeners.size, 1);
  assert.equal(env.navigation.at(-1).frontColor, '#ffffff');
  assert.equal(env.navigation.at(-1).backgroundColor, '#123456');
  env.emit({ primaryColor: '#FFFFFF' });
  assert.equal(instance.data.appearance.primaryColor, '#FFFFFF');
  assert.equal(env.navigation.at(-1).frontColor, '#000000');
  assert.equal(env.navigation.at(-1).backgroundColor, '#FFFFFF');
  page.onShow.call(instance, 'again');
  assert.equal(env.listeners.size, 1);
  assert.equal(page.onHide.call(instance, 'h'), 'hidden');
  assert.equal(instance.data.appearanceVisible, false);
  assert.equal(env.listeners.size, 0);
  const count = env.navigation.length;
  env.emit({ primaryColor: '#000000' });
  assert.equal(env.navigation.length, count);
  page.onShow.call(instance, 'last');
  assert.equal(page.onUnload.call(instance, 'u'), 'unloaded');
  assert.equal(env.listeners.size, 0);
  assert.equal(instance.data.appearanceVisible, false);
  assert.deepEqual(calls.map(([name, ctx, args]) => [name, ctx === instance, args]), [
    ['show', true, ['first']], ['show', true, ['again']], ['hide', true, ['h']],
    ['show', true, ['last']], ['unload', true, ['u']]
  ]);
});

test('首次启动不会在用户授权前登录或刷新云端外观', t => {
  const calls = [];
  const env = setup(t, (...args) => { calls.push(args); return Promise.resolve({}); });
  env.app.onLaunch({});
  env.app.onShow();
  env.network(true);
  assert.deepEqual(calls, []);
  assert.equal(env.app.globalData.isLoggedIn, false);
  assert.equal(env.app.globalData.loginStatus, 'required');
  assert.equal(env.refreshes(), 0);
});

test('已授权的启动恢复登录可去重，成功后绑定并刷新外观', async t => {
  const request = deferred(), calls = [];
  const env = setup(t, (...args) => { calls.push(args); return request.promise; });
  env.storage.set('profileAuthorizationAccepted', true);
  env.app.onLaunch({});
  const pending = env.app._loginPromise;
  assert.equal(env.app.login(), pending);
  env.network(false); env.network(true); env.network(true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ['auth/login', {}, { showError: false, timeoutMs: 10000 }]);
  request.resolve({ openid: 'alice', user: { appearance: { skinId: 'aurora' } }, currentLedger: { _id: 'ledger-1' } });
  assert.equal((await pending).success, true);
  assert.equal(env.app.globalData.isLoggedIn, true);
  assert.deepEqual(env.bindings, [['alice', { skinId: 'aurora' }]]);
  assert.equal(env.refreshes(), 1);
  env.network(true);
  assert.equal(env.refreshes(), 2);
});

test('登录失败不伪造离线用户，主动重试成功后通知等待者', async t => {
  const first = deferred(), retry = deferred(); let calls = 0;
  const env = setup(t, () => (++calls === 1 ? first.promise : retry.promise));
  env.app.onLaunch({});
  const values = [];
  env.app.whenLoginReady(value => values.push(value));
  const pending = env.app.login({ nickName: '小悦' });
  first.reject(new Error('offline'));
  const failure = await pending;
  assert.equal(failure.success, false);
  assert.equal(failure.status, 'failed');
  assert.equal(env.app.globalData.isLoggedIn, false);
  env.app.whenLoginReady(value => values.push(value));
  assert.deepEqual(values, []);
  env.app.onShow(); env.network(true);
  assert.equal(calls, 1);
  const next = env.app.login({ nickName: '小悦' });
  retry.resolve({ openid: 'recovered', user: {}, currentLedger: { _id: 'ledger-2' } });
  assert.equal((await next).success, true);
  env.app.whenLoginReady(value => values.push(value));
  assert.equal(values.length, 3);
  assert.ok(values.every(value => value.openid === 'recovered' && value.currentLedger._id === 'ledger-2'));
  assert.deepEqual(env.bindings, [['recovered', undefined]]);
});

test('超时与缺失默认账本都不应宣布登录成功', async t => {
  let calls = 0;
  const env = setup(t, async () => {
    calls++;
    if (calls === 1) throw Object.assign(new Error('timeout'), { code: 'CLOUD_TIMEOUT' });
    return { openid: 'alice', user: {} };
  });
  env.app.onLaunch({});
  const timeout = await env.app.login({ nickName: '小悦' });
  assert.equal(timeout.status, 'timeout');
  assert.equal(env.app.globalData.isLoggedIn, false);
  const missingLedger = await env.app.login({ nickName: '小悦' });
  assert.equal(missingLedger.success, false);
  assert.equal(missingLedger.error.code, 'LEDGER_NOT_READY');
  assert.equal(env.app.globalData.isLoggedIn, false);
  assert.equal(env.storage.get('profileAuthorizationAccepted'), undefined);
  assert.deepEqual(env.bindings, []);
});

test('登录期间网络恢复不重复请求，登录后前台刷新外观', async t => {
  const request = deferred(); let calls = 0;
  const env = setup(t, () => { calls++; return request.promise; });
  env.storage.set('profileAuthorizationAccepted', true);
  env.app.onLaunch({});
  env.network(true); env.network(true);
  request.resolve({ openid: 'bob', user: {}, currentLedger: { _id: 'ledger-1' } });
  await env.app._loginPromise;
  assert.equal(calls, 1);
  assert.equal(env.refreshes(), 1);
  env.app.onShow();
  assert.equal(env.refreshes(), 2);
});

test('未登录仅允许首页生命周期，其他页面重定向并清理外观订阅', t => {
  const env = setup(t);
  const calls = [];
  const page = env.register({
    onLoad(options) { calls.push(['load', options]); },
    onShow() { calls.push(['show']); },
  });
  const instance = { route: 'pages/analytics/analytics', data: { ...page.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad.call(instance, { source: 'share' });
  page.onShow.call(instance);
  assert.deepEqual(calls, []);
  assert.deepEqual(env.redirects, ['/pages/index/index', '/pages/index/index']);
  assert.equal(env.listeners.size, 1);
  page.onUnload.call(instance);
  assert.equal(env.listeners.size, 0);
  instance.route = 'pages/index/index';
  page.onLoad.call(instance, { source: 'home' });
  page.onShow.call(instance);
  assert.deepEqual(calls, [['load', { source: 'home' }], ['show']]);
  page.onUnload.call(instance);
  assert.equal(env.listeners.size, 0);
});

test('明细页重新显示时复用已应用的外观和原生导航条颜色', t => {
  const env = setup(t);
  const page = env.register({});
  const patches = [];
  const instance = {
    route: 'pages/index/index',
    data: { ...page.data },
    setData(patch) { patches.push(patch); Object.assign(this.data, patch); },
  };
  page.onShow.call(instance);
  const nativeCalls = env.navigation.length;
  page.onHide.call(instance);
  patches.length = 0;
  page.onShow.call(instance);
  assert.equal(env.navigation.length, nativeCalls);
  assert.deepEqual(patches, [{ appearanceVisible: true }]);
  env.emit({ primaryColor: '#FFFFFF' });
  assert.equal(env.navigation.at(-1).backgroundColor, '#FFFFFF');
});


test('身份已确认但没有账本时等待选择，账本确认后才通知业务页面', async t => {
  let hasLedger = false;
  const env = setup(t, async () => ({ openid: 'alice', user: {}, currentLedger: hasLedger ? { _id: 'ledger-1' } : null }));
  env.app.onLaunch({});
  const ready = [];
  env.app.whenLoginReady(data => ready.push(data));
  const first = await env.app.login({ nickName: '小悦' });
  assert.equal(first.success, true);
  assert.equal(env.app.globalData.loginStatus, 'ledger_required');
  assert.equal(env.app.globalData.isLoggedIn, false);
  assert.equal(env.storage.get('profileAuthorizationAccepted'), true);
  assert.deepEqual(ready, []);
  hasLedger = true;
  await env.app.login();
  assert.equal(env.app.globalData.isLoggedIn, true);
  assert.equal(ready[0].currentLedger._id, 'ledger-1');
});
