// Run with: node --test tests/appearance.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const clientPath = require.resolve('../miniprogram/utils/appearance');
const handlerPath = require.resolve('../cloudfunctions/yueji/handlers/appearance.handler');

function loadWithMocks(path, mocks) {
  delete require.cache[path];
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === path && Object.hasOwn(mocks, request)) return mocks[request];
    return original.apply(this, arguments);
  };
  try { return require(path); } finally { Module._load = original; }
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function client({ storage = new Map(), cloud = async () => ({ appearance: {} }), failStorage = false } = {}) {
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => { if (failStorage) throw Error('disk'); storage.set(key, structuredClone(value)); },
    removeStorageSync: key => storage.delete(key)
  };
  return { api: loadWithMocks(clientPath, { './cloud': { callCloud: cloud } }), storage };
}
function server(initial = {}) {
  let users = structuredClone(initial);
  let transactionCount = 0;
  const handler = loadWithMocks(handlerPath, {
    '../shared/helpers': {
      getUser: async id => users[id] || null,
      ok: value => value,
      db: { runTransaction: async fn => {
        transactionCount++;
        return fn({ collection: name => { assert.equal(name, 'users'); return { doc: id => ({
          get: async () => ({ data: structuredClone(Object.values(users).find(u => u._id === id)) }),
          update: async ({ data }) => { const user = Object.values(users).find(u => u._id === id); Object.assign(user, structuredClone(data)); }
        }) }; } });
      } }
    },
    '../validators/schemas': { assertOpenid: id => { if (!id) throw Error('missing openid'); } }
  });
  return { handler, users, transactions: () => transactionCount };
}

test('defaults, input normalization, clamping, and listener isolation', () => {
  const { api } = client();
  assert.deepEqual(api.getAppearance(), { userChosenPrimary: '#F8C91C', skinId: 'none', animationEnabled: true, incomeIsRed: true, materialOpacity: 0.4, materialBlur: 0 });
  let notifications = 0;
  const unsubscribe = api.subscribe(() => notifications++);
  api.updateAppearance({ userChosenPrimary: '#ab12cd', skinId: 'aurora', animationEnabled: false, incomeIsRed: false, materialOpacity: 9, materialBlur: -3, unexpected: 1 });
  assert.deepEqual(api.getAppearance(), { userChosenPrimary: '#AB12CD', skinId: 'aurora', animationEnabled: false, incomeIsRed: false, materialOpacity: 1, materialBlur: 0 });
  api.updateAppearance({ userChosenPrimary: '#bad', skinId: 'invalid', animationEnabled: 1, incomeIsRed: null, materialOpacity: NaN, materialBlur: Infinity });
  assert.equal(notifications, 1);
  assert.equal(api.getAppearance().userChosenPrimary, '#AB12CD');
  assert.equal(api.getResolvedAppearance().incomeColor, '#22C55E');
  unsubscribe(); api.updateAppearance({ materialBlur: 99 });
  assert.equal(notifications, 1); assert.equal(api.getAppearance().materialBlur, 16);
});

test('resolved foreground chooses higher contrast on primary', () => {
  const { api } = client();
  let value = api.updateAppearance({ userChosenPrimary: '#FFFFFF' });
  assert.equal(value.onPrimary, '#111827');
  assert.match(value.style, /--bee-on-primary:#111827;/);
  value = api.updateAppearance({ userChosenPrimary: '#000000' });
  assert.equal(value.onPrimary, '#FFFFFF');
  assert.match(value.style, /--bee-on-primary:#FFFFFF;/);
});

test('bound skin locks resolved color without destroying user choice', () => {
  const { api } = client();
  api.updateAppearance({ userChosenPrimary: '#123456', skinId: 'anniv_cake', materialOpacity: 0.2, materialBlur: 4 });
  let resolved = api.getResolvedAppearance();
  assert.equal(resolved.primaryColor, '#FF7A45'); assert.equal(resolved.primaryLocked, true);
  assert.match(resolved.style, /--bee-card-blur:blur\(4px\)/);
  resolved = api.updateAppearance({ skinId: 'none' });
  assert.equal(resolved.primaryColor, '#123456'); assert.equal(resolved.primaryLocked, false);
  assert.match(resolved.style, /--bee-card-blur:blur\(0px\)/);
});

test('local persistence and account isolation; only cloud keys sync', async () => {
  const calls = [];
  const storage = new Map();
  let { api } = client({ storage, cloud: async (action, data) => { calls.push({ action, data }); return { appearance: data.appearance }; } });
  api.updateAppearance({ userChosenPrimary: '#123456', materialOpacity: 0.6, materialBlur: 5 });
  api = client({ storage, cloud: async (action, data) => { calls.push({ action, data }); return { appearance: data.appearance }; } }).api;
  assert.equal(api.getAppearance().materialBlur, 5);
  api.bindUser('alice', { userChosenPrimary: '#FFFFFF', skinId: 'aurora' });
  await tick();
  assert.equal(api.getAppearance().userChosenPrimary, '#123456');
  assert.equal(api.getAppearance().skinId, 'aurora');
  assert.equal(calls[0].action, 'appearance/update');
  assert.deepEqual(calls[0].data.appearance, { userChosenPrimary: '#123456' });
  assert.ok(calls[0].data.operationId);
  assert.equal(storage.has('yueji.appearance.v1'), false);
  assert.equal(storage.get('yueji.appearance.v1:alice').state.materialOpacity, 0.6);
  api.bindUser('bob', { skinId: 'mountains' }); await tick();
  assert.equal(api.getAppearance().userChosenPrimary, '#F8C91C');
  api.bindUser('alice', {}); await tick();
  assert.equal(api.getAppearance().userChosenPrimary, '#F8C91C');
});

test('concurrent edits while update is in flight are sent again', async () => {
  const first = deferred(); const patches = [];
  const { api } = client({ cloud: async (action, data) => { patches.push(data.appearance); return patches.length === 1 ? first.promise : { appearance: data.appearance }; } });
  api.bindUser('alice', {});
  api.updateAppearance({ userChosenPrimary: '#111111' });
  api.updateAppearance({ userChosenPrimary: '#222222', incomeIsRed: false });
  first.resolve({ appearance: { userChosenPrimary: '#111111' } });
  await tick(); await tick();
  assert.deepEqual(patches, [{ userChosenPrimary: '#111111' }, { userChosenPrimary: '#222222', incomeIsRed: false }]);
  assert.equal(api.getAppearance().userChosenPrimary, '#222222');
});

test('stale refresh cannot overwrite a newer completed update', async () => {
  const pending = deferred();
  const { api } = client({ cloud: async (action, data) => action === 'appearance/get' ? pending.promise : { appearance: data.appearance } });
  api.bindUser('alice', {});
  const refresh = api.refreshAppearance();
  api.updateAppearance({ skinId: 'aurora' }); await tick();
  pending.resolve({ appearance: { skinId: 'none', incomeIsRed: false } });
  await refresh;
  assert.equal(api.getAppearance().skinId, 'aurora');
  assert.equal(api.getAppearance().incomeIsRed, false);
});

test('anonymous dirty state survives account-cache write failure and restart', async () => {
  const storage = new Map();
  let failAccountWrites = false;
  let { api } = client({ storage });
  api.updateAppearance({ skinId: 'aurora' });
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => {
      if (failAccountWrites && key === 'yueji.appearance.v1:alice') throw Error('disk');
      storage.set(key, structuredClone(value));
    },
    removeStorageSync: key => storage.delete(key)
  };
  failAccountWrites = true;
  api.bindUser('alice', {});
  assert.ok(storage.has('yueji.appearance.v1'));

  failAccountWrites = false;
  api = client({ storage }).api;
  api.bindUser('alice');
  await tick();
  assert.equal(api.getAppearance().skinId, 'aurora');
  assert.equal(storage.has('yueji.appearance.v1'), false);
  assert.equal(storage.get('yueji.appearance.v1:alice').state.skinId, 'aurora');
});

test('failed sync stays dirty and can retry; storage errors do not throw', async () => {
  let fail = true; let calls = 0;
  const { api, storage } = client({ cloud: async (action, data) => { calls++; if (fail) throw Error('offline'); return { appearance: data.appearance }; } });
  api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' }); await tick();
  assert.ok(storage.get('yueji.appearance.v1:alice').dirty.skinId);
  fail = false; await api.syncAppearance();
  assert.equal(calls, 2); assert.deepEqual(storage.get('yueji.appearance.v1:alice').dirty, {});
  const other = client({ failStorage: true }).api;
  assert.doesNotThrow(() => other.updateAppearance({ materialBlur: 3 }));
});

test('cold offline cache remains isolated until the same account is verified', async () => {
  const storage = new Map(); const calls = [];
  let api = client({ storage, cloud: async () => { throw Error('offline'); } }).api;
  api.bindUser('alice', { skinId: 'aurora' });
  api.updateAppearance({ incomeIsRed: false }); await tick();
  api = client({ storage, cloud: async (action, data) => { calls.push({ action, data }); return { appearance: data.appearance || {} }; } }).api;
  assert.equal(api.getAppearance().skinId, 'aurora');
  api.updateAppearance({ userChosenPrimary: '#123456' }); await api.syncAppearance(); await api.refreshAppearance();
  assert.equal(calls.length, 0);
  api.bindUser('bob', {}); await tick();
  assert.equal(api.getAppearance().skinId, 'none'); assert.equal(calls.length, 0);
  api.bindUser('alice', {}); await tick();
  assert.deepEqual(calls.map(call => call.data.appearance), [{ incomeIsRed: false }, { userChosenPrimary: '#123456' }]);
});

test('refresh snapshot fences a delayed update even when dirty fields cannot apply', async () => {
  const updateResponse = deferred(), refreshResponse = deferred();
  const { handler } = server({ alice: { _id: 'u1', appearance: {} } });
  const { api } = client({ cloud: async (action, data) => {
    if (action === 'appearance/update') {
      const committed = await handler.update('alice', data);
      return updateResponse.promise.then(() => committed);
    }
    return refreshResponse.promise;
  } });
  api.bindUser('alice', {});
  api.updateAppearance({ skinId: 'aurora' });
  await tick(); // update transaction committed; response is deliberately delayed
  await handler.update('alice', { operationId: 'deviceb1:1', appearance: { skinId: 'mountains' } });
  const refreshing = api.refreshAppearance();
  refreshResponse.resolve({ appearance: (await handler.get('alice')).appearance });
  await refreshing;
  assert.equal(api.getAppearance().skinId, 'aurora');
  updateResponse.resolve();
  await tick(); await tick();
  assert.equal(api.getAppearance().skinId, 'mountains');
});

test('update full snapshot cannot revert newer refresh fields', async () => {
  const pending = deferred();
  const { api } = client({ cloud: async (action) => action === 'appearance/update' ? pending.promise : { appearance: { skinId: 'aurora' } } });
  api.bindUser('alice', {}); api.updateAppearance({ incomeIsRed: false });
  await api.refreshAppearance();
  pending.resolve({ appearance: { skinId: 'none', incomeIsRed: false } }); await tick();
  assert.equal(api.getAppearance().skinId, 'aurora');
});

test('overlapping refreshes respect request order in either completion order', async () => {
  for (const newerFirst of [true, false]) {
    const requests = [];
    const { api } = client({ cloud: () => { const d = deferred(); requests.push(d); return d.promise; } });
    api.bindUser('alice', {});
    const a = api.refreshAppearance(), b = api.refreshAppearance();
    if (newerFirst) { requests[1].resolve({ appearance: { skinId: 'mountains' } }); await tick(); requests[0].resolve({ appearance: { skinId: 'aurora' } }); }
    else { requests[0].resolve({ appearance: { skinId: 'aurora' } }); await tick(); requests[1].resolve({ appearance: { skinId: 'mountains' } }); }
    await Promise.all([a, b]); assert.equal(api.getAppearance().skinId, 'mountains');
  }
});

test('failed in-flight update with pending wakeup retries with bounded backoff', async () => {
  const originalSet = global.setTimeout, originalClear = global.clearTimeout;
  const timers = new Map(); let id = 0;
  global.setTimeout = (fn, delay) => { const key = ++id; timers.set(key, { fn, delay }); return key; };
  global.clearTimeout = key => timers.delete(key);
  try {
    const first = deferred(), patches = [];
    const { api, storage } = client({ cloud: async (action, data) => {
      patches.push(data.appearance);
      if (patches.length === 1) return first.promise;
      if (patches.length < 8) throw Error('offline');
      return { appearance: data.appearance };
    } });
    api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' });
    api.updateAppearance({ skinId: 'mountains' }); api.syncAppearance();
    first.reject(Error('offline')); await tick();
    assert.equal(patches.length, 1);
    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      assert.equal(timers.size, 1);
      const [key, timer] = [...timers][0]; assert.equal(timer.delay, delay);
      timers.delete(key); timer.fn(); await tick();
    }
    assert.equal(patches.length, 9);
    assert.deepEqual(patches[7], { skinId: 'aurora' });
    assert.deepEqual(patches[8], { skinId: 'mountains' });
    assert.deepEqual(storage.get('yueji.appearance.v1:alice').dirty, {});
    assert.equal(timers.size, 0);
  } finally { global.setTimeout = originalSet; global.clearTimeout = originalClear; }
});

test('login refresh finishing after failed sync does not cancel its backoff', async () => {
  const originalSet = global.setTimeout, originalClear = global.clearTimeout;
  const timers = new Map(); let id = 0;
  global.setTimeout = (fn, delay) => { const key = ++id; timers.set(key, { fn, delay }); return key; };
  global.clearTimeout = key => timers.delete(key);
  try {
    const update = deferred(), refresh = deferred(), calls = [];
    const { api } = client({ cloud: (action, data) => {
      calls.push({ action, data });
      if (action === 'appearance/get') return refresh.promise;
      return calls.filter(call => call.action === 'appearance/update').length === 1
        ? update.promise : Promise.resolve({ appearance: data.appearance });
    } });
    api.updateAppearance({ skinId: 'aurora' });
    api.bindUser('alice', {});
    const refreshing = api.refreshAppearance();
    update.reject(Error('offline')); await tick();
    assert.equal(timers.size, 1);
    refresh.resolve({ appearance: {} }); await refreshing;
    assert.equal(calls.filter(call => call.action === 'appearance/update').length, 1);
    assert.equal(timers.size, 1);
    const [key, timer] = [...timers][0]; assert.equal(timer.delay, 1000);
    timers.delete(key); timer.fn(); await tick();
    assert.equal(calls.filter(call => call.action === 'appearance/update').length, 2);
  } finally { global.setTimeout = originalSet; global.clearTimeout = originalClear; }
});

test('refresh started after failure retries immediately for network recovery', async () => {
  const originalSet = global.setTimeout, originalClear = global.clearTimeout;
  const timers = new Map(); let id = 0;
  global.setTimeout = (fn, delay) => { const key = ++id; timers.set(key, { fn, delay }); return key; };
  global.clearTimeout = key => timers.delete(key);
  try {
    let updates = 0;
    const { api } = client({ cloud: async (action, data) => {
      if (action === 'appearance/get') return { appearance: {} };
      if (++updates === 1) throw Error('offline');
      return { appearance: data.appearance };
    } });
    api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' }); await tick();
    assert.equal(timers.size, 1);
    await api.refreshAppearance();
    assert.equal(updates, 2); assert.equal(timers.size, 0);
  } finally { global.setTimeout = originalSet; global.clearTimeout = originalClear; }
});

test('account switch cancels scheduled retries and ignores old response', async () => {
  const originalSet = global.setTimeout, originalClear = global.clearTimeout;
  const timers = new Map(); let id = 0;
  global.setTimeout = (fn, delay) => { const key = ++id; timers.set(key, { fn, delay }); return key; };
  global.clearTimeout = key => timers.delete(key);
  try {
    let fail = true; const calls = [];
    const { api } = client({ cloud: async (action, data) => { calls.push(data.appearance); if (fail) throw Error('offline'); return { appearance: data.appearance }; } });
    api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' }); await tick();
    assert.equal(timers.size, 1);
    fail = false; api.bindUser('bob', { skinId: 'mountains' }); await tick();
    assert.equal(timers.size, 0); assert.equal(calls.length, 1);
    assert.equal(api.getAppearance().skinId, 'mountains');
  } finally { global.setTimeout = originalSet; global.clearTimeout = originalClear; }
});

test('in-flight failure after account switch cannot retry the old account', async () => {
  const pending = deferred(); const calls = [];
  const { api } = client({ cloud: async (action, data) => {
    calls.push(data.appearance);
    return calls.length === 1 ? pending.promise : { appearance: data.appearance };
  } });
  api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' });
  api.bindUser('bob', {}); api.updateAppearance({ skinId: 'mountains' });
  pending.reject(Error('offline')); await tick(); await tick();
  assert.deepEqual(calls, [{ skinId: 'aurora' }, { skinId: 'mountains' }]);
  assert.equal(api.getAppearance().skinId, 'mountains');
});

test('complete snapshots reset absent clean fields but preserve dirty and reject stale refreshes', async () => {
  const requests = []; const update = deferred();
  const { api } = client({ cloud: (action) => {
    if (action === 'appearance/update') return update.promise;
    const d = deferred(); requests.push(d); return d.promise;
  } });
  api.bindUser('alice', { skinId: 'aurora', incomeIsRed: true });
  const old = api.refreshAppearance(), newer = api.refreshAppearance();
  api.updateAppearance({ incomeIsRed: false });
  requests[1].resolve({ appearance: {} }); await tick();
  requests[0].resolve({ appearance: { skinId: 'mountains' } });
  await Promise.all([old, newer]);
  assert.equal(api.getAppearance().skinId, 'none');
  assert.equal(api.getAppearance().incomeIsRed, false);
  update.resolve({ appearance: {} });
});

test('lost response retry after restart cannot overwrite a later device edit', async () => {
  const { handler } = server({ alice: { _id: 'u1', appearance: {} } });
  const storage = new Map(); const calls = [];
  let first = true;
  let api = client({ storage, cloud: async (action, data) => {
    calls.push(structuredClone(data));
    const result = await handler.update('alice', data);
    if (first) { first = false; throw Error('response lost'); }
    return result;
  } }).api;
  api.bindUser('alice', {}); api.updateAppearance({ skinId: 'aurora' }); await tick();
  await handler.update('alice', { operationId: 'deviceb1:1', appearance: { skinId: 'mountains' } });
  api = client({ storage, cloud: async (action, data) => { calls.push(structuredClone(data)); return handler.update('alice', data); } }).api;
  api.bindUser('alice'); await tick(); await tick();
  assert.ok(calls[0].operationId);
  assert.equal(calls[1].operationId, calls[0].operationId);
  assert.equal((await handler.get('alice')).appearance.skinId, 'mountains');
  assert.equal(api.getAppearance().skinId, 'mountains');
});

test('dirty refresh does not block current snapshot from an idempotent retry', async () => {
  const { handler } = server({ alice: { _id: 'u1', appearance: {} } });
  const retry = deferred(), refresh = deferred(), calls = [];
  const { api, storage } = client({ cloud: async (action, data) => {
    if (action === 'appearance/get') return refresh.promise;
    calls.push(structuredClone(data));
    const result = await handler.update('alice', data);
    if (calls.length === 1) throw Error('response lost');
    await retry.promise;
    return result;
  } });
  api.bindUser('alice', {});
  api.updateAppearance({ skinId: 'aurora' });
  await tick();
  await handler.update('alice', { operationId: 'deviceb1:1', appearance: { skinId: 'mountains' } });
  const syncing = api.syncAppearance();
  await tick();
  const refreshing = api.refreshAppearance();
  refresh.resolve({ appearance: { ...(await handler.get('alice')).appearance, incomeIsRed: false } });
  await refreshing;
  assert.equal(api.getAppearance().skinId, 'aurora');
  assert.equal(api.getAppearance().incomeIsRed, false);
  retry.resolve();
  await syncing;
  assert.equal(calls[1].operationId, calls[0].operationId);
  assert.equal((await handler.get('alice')).appearance.skinId, 'mountains');
  assert.equal(api.getAppearance().skinId, 'mountains');
  assert.equal(api.getAppearance().incomeIsRed, false);
  assert.deepEqual(storage.get('yueji.appearance.v1:alice').dirty, {});
});

test('device high-water mark rejects arbitrarily old retries and is account scoped', async () => {
  const { handler, users } = server({ alice: { _id: 'u1' }, bob: { _id: 'u2' } });
  for (let i = 1; i <= 20; i++) {
    await handler.update('alice', { operationId: `deviceaaa:${i}`, appearance: { skinId: i === 20 ? 'mountains' : 'aurora' } });
  }
  await handler.update('alice', { operationId: 'deviceaaa:1', appearance: { skinId: 'none' } });
  await handler.update('bob', { operationId: 'deviceaaa:1', appearance: { skinId: 'aurora' } });
  assert.equal((await handler.get('alice')).appearance.skinId, 'mountains');
  assert.equal((await handler.get('bob')).appearance.skinId, 'aurora');
  assert.deepEqual(users.alice.appearanceOperations, { deviceaaa: 20 });
});

test('handler validates authentication and patch, merges transactionally', async () => {
  const { handler, users, transactions } = server({ alice: { _id: 'u1', appearance: { skinId: 'aurora', incomeIsRed: false } } });
  await assert.rejects(handler.get(''), /missing openid/);
  await assert.rejects(handler.get('unknown'), { code: 'LOGIN_REQUIRED' });
  assert.deepEqual(await handler.get('alice'), { appearance: { skinId: 'aurora', incomeIsRed: false } });
  for (const patch of [null, {}, [], { materialBlur: 3 }, { skinId: 'bad' }, { incomeIsRed: 1 }, { userChosenPrimary: '#fff' }]) {
    await assert.rejects(handler.update('alice', { appearance: patch }), { code: 'INVALID_APPEARANCE' });
  }
  assert.equal(transactions(), 0);
  assert.deepEqual(await handler.update('alice', { appearance: { userChosenPrimary: '#abc123', animationEnabled: false } }), { appearance: { skinId: 'aurora', incomeIsRed: false, userChosenPrimary: '#ABC123', animationEnabled: false } });
  assert.equal(users.alice.appearance.userChosenPrimary, '#ABC123'); assert.equal(transactions(), 1);
});
