const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readMigratedStorage } = require('../miniprogram/utils/storage-migration');

function storage(initial, failWrite = false) {
  const data = { ...initial };
  global.wx = {
    getStorageInfoSync: () => ({ keys: Object.keys(data) }),
    getStorageSync: key => data[key],
    setStorageSync: (key, value) => { if (failWrite) throw new Error('storage full'); data[key] = value; },
    removeStorageSync: key => { delete data[key]; },
  };
  return data;
}

test('migrates legacy settings, preserving false and user info', () => {
  const data = storage({ beecount_hide_amounts: false, beecount_user_info: { avatarUrl: 'avatar' } });
  assert.equal(readMigratedStorage('hideAmounts'), false);
  assert.deepEqual(readMigratedStorage('userInfo'), { avatarUrl: 'avatar' });
  assert.deepEqual(data, { yueji_hide_amounts: false, yueji_user_info: { avatarUrl: 'avatar' } });
});

test('current value wins and failed migration retains legacy data', () => {
  let data = storage({ yueji_hide_amounts: false, beecount_hide_amounts: true });
  assert.equal(readMigratedStorage('hideAmounts'), false);
  assert.equal(data.beecount_hide_amounts, true);
  data = storage({ beecount_hide_amounts: true }, true);
  assert.equal(readMigratedStorage('hideAmounts'), true);
  assert.equal(data.beecount_hide_amounts, true);
});
