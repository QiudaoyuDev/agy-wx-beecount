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
  const previous = { Page: global.Page, App: global.App, wx: global.wx };
  const consoleMethods = { log: console.log, warn: console.warn };
  console.log = console.warn = () => {};
  const listeners = new Set();
  const navigation = [], bindings = [];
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
  global.wx = {
    cloud: { init() {} },
    getWindowInfo: () => ({ statusBarHeight: 20, screenHeight: 800, screenWidth: 400 }),
    onNetworkStatusChange: fn => { network = fn; },
    setNavigationBarColor: options => navigation.push(options)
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
    app, navigation, bindings, listeners,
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
  env.app.onLaunch({});
  env.app.onShow(); // Before identity is verified, this cannot fetch.
  remote = { skinId: 'mountains' };
  login.resolve({ openid: 'alice', user: { appearance: snapshot } });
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
  const instance = { data: { ...page.data }, setData(patch) { Object.assign(this.data, patch); } };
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

test('network recovery deduplicates pending login and retries once after failure', async t => {
  const first = deferred(), second = deferred(), calls = [];
  const env = setup(t, (...args) => { calls.push(args); return calls.length === 1 ? first.promise : second.promise; });
  env.app.onLaunch({});
  const pending = env.app._loginPromise;
  assert.equal(env.app.autoLogin(), pending);
  env.network(false); env.network(true); env.network(true);
  assert.equal(calls.length, 1);
  first.reject(new Error('offline'));
  await pending; await tick();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], ['auth/login', {}, { showError: false }]);
  second.resolve({ openid: 'alice', user: { appearance: { skinId: 'aurora' } } });
  await env.app._loginPromise;
  assert.equal(env.app.globalData.isLoggedIn, true);
  assert.deepEqual(env.bindings, [['alice', { skinId: 'aurora' }]]);
  env.network(true);
  assert.equal(calls.length, 2);
  assert.equal(env.refreshes(), 2);
});

test('failed login supplies identical fallback to late callbacks and foreground retries once', async t => {
  const first = deferred(), retry = deferred(); let calls = 0;
  const env = setup(t, () => (++calls === 1 ? first.promise : retry.promise));
  env.app.onLaunch({});
  const values = [];
  env.app.whenLoginReady(value => values.push(value));
  first.reject(new Error('offline'));
  await env.app._loginPromise;
  env.app.whenLoginReady(value => values.push(value));
  assert.equal(values.length, 2);
  assert.deepEqual(values[1], values[0]);
  assert.equal(values[1].isOffline, true);
  env.app.onShow(); env.app.onShow();
  assert.equal(calls, 2);
  env.app.whenLoginReady(value => values.push(value));
  assert.deepEqual(values[2], values[0]);
  retry.resolve({ openid: 'recovered', user: {} });
  await env.app._loginPromise;
  env.app.whenLoginReady(value => values.push(value));
  assert.equal(values[3].openid, 'recovered');
  assert.equal(values[3].isOffline, undefined);
  env.app.onShow();
  assert.equal(calls, 2);
  assert.deepEqual(env.bindings, [['recovered', undefined]]);
});

test('foreground retry failure does not loop without another foreground event', async t => {
  let calls = 0;
  const env = setup(t, async () => { calls++; throw new Error('offline'); });
  env.app.onLaunch({});
  await env.app._loginPromise;
  env.app.onShow(); env.app.onShow();
  await env.app._loginPromise; await tick();
  assert.equal(calls, 2);
  env.app.onShow();
  await env.app._loginPromise;
  assert.equal(calls, 3);
});

test('recovery during successful login refreshes instead of retrying', async t => {
  const request = deferred(); let calls = 0;
  const env = setup(t, () => { calls++; return request.promise; });
  env.app.onLaunch({});
  env.network(true); env.network(true);
  request.resolve({ openid: 'bob', user: {} });
  await env.app._loginPromise;
  assert.equal(calls, 1);
  assert.equal(env.refreshes(), 1);
  env.app.onShow();
  assert.equal(env.refreshes(), 2);
});
