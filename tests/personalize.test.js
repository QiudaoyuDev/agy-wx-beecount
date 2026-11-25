// Run with: node --test tests/personalize.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require.resolve('../miniprogram/pkg-settings/settings/appearance-page');
function setup() {
  let definition, listener, unsubscribed = false;
  const patches = [], toasts = [];
  let settings = { userChosenPrimary: '#123456', skinId: 'none' };
  const appearance = {
    getAppearance: () => settings,
    getResolvedAppearance: () => ({ primaryLocked: settings.skinId === 'anniv_cake' }),
    updateAppearance: patch => { patches.push(patch); settings = { ...settings, ...patch }; },
    subscribe: fn => { listener = fn; return () => { unsubscribed = true; }; }
  };
  global.Page = page => { definition = page; };
  global.wx = { showToast: options => toasts.push(options) };
  const original = Module._load;
  Module._load = function(request, parent) { if (parent && parent.filename === path && request === '../../utils/appearance') return appearance; return original.apply(this, arguments); };
  delete require.cache[path];
  try { definition = require(path); } finally { Module._load = original; }
  const page = { ...definition, route: 'pkg-settings/settings/personalize', data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); } };
  return { page, patches, toasts, notify: value => listener(value), unsubscribed: () => unsubscribed };
}
const hsv = (page, key, value) => page.onHsv({ currentTarget: { dataset: { key } }, detail: { value } });
const hex = (page, value) => page.onHexInput({ detail: { value } });
const tap = (key, value) => ({ currentTarget: { dataset: { [key]: value } } });

test('HSV conversion covers sectors, wraparound and grayscale; hex input round trips', () => {
  const { page } = setup(); page.openColor();
  assert.equal(page.data.draftHex, '#2196F3');
  hsv(page, 'saturation', 100); hsv(page, 'brightness', 100);
  for (const [h, expected] of [[0,'#FF0000'],[60,'#FFFF00'],[120,'#00FF00'],[180,'#00FFFF'],[240,'#0000FF'],[300,'#FF00FF'],[360,'#FF0000'],[-60,'#FF00FF']]) {
    hsv(page, 'hue', h); assert.equal(page.data.draftHex, expected);
  }
  hsv(page, 'saturation', 0); assert.equal(page.data.draftHex, '#FFFFFF');
  hsv(page, 'brightness', 0); assert.equal(page.data.draftHex, '#000000');
  hex(page, '00ff00'); assert.equal(page.data.draftHex, '#00FF00');
  assert.deepEqual([page.data.hue, page.data.saturation, page.data.brightness], [120, 100, 100]);
  hex(page, '#808080'); assert.deepEqual([page.data.hue, page.data.saturation, page.data.brightness], [0, 0, 50]);
  hex(page, '#bad'); assert.equal(page.data.draftHex, '#808080');
});

test('HSV edits preserve fractional components from hexadecimal input and initial blue', () => {
  const { page } = setup(); page.openColor();
  hsv(page, 'hue', 207); assert.equal(page.data.draftHex, '#2194F3');
  hex(page, '#010101'); hsv(page, 'hue', 120);
  assert.equal(page.data.draftHex, '#010101');
  hex(page, '#123456'); hsv(page, 'hue', 210);
  assert.equal(page.data.draftHex, '#123456');
  page.closeColor(); page.openColor();
  assert.equal(page.data.draftHex, '#2196F3');
  hsv(page, 'hue', 207); assert.equal(page.data.draftHex, '#2194F3');
});

test('locked skin blocks opening and choosing colors and preserves user choice on unlock', () => {
  const { page, patches } = setup(); page.onLoad();
  page.onSkin(tap('id', 'anniv_cake')); assert.equal(page.data.locked, true);
  page.openColor(); page.onColor(tap('color', '#ABCDEF'));
  assert.equal(page.data.showColor, false); assert.equal(patches.length, 1);
  page.onSkin(tap('id', 'none')); assert.equal(page.data.locked, false);
  assert.equal(page.data.settings.userChosenPrimary, '#123456');
  page.onColor(tap('color', '#ABCDEF')); assert.deepEqual(patches.at(-1), { userChosenPrimary: '#ABCDEF' });
});

test('color confirmation validates and normalizes; remaining controls emit correct patches', () => {
  const { page, patches, toasts, notify, unsubscribed } = setup(); page.onLoad(); page.openColor();
  hex(page, 'xyz'); page.confirmColor(); assert.equal(toasts.length, 1); assert.equal(page.data.showColor, true);
  hex(page, ' ab12cd '); page.confirmColor(); assert.deepEqual(patches.at(-1), { userChosenPrimary: '#AB12CD' }); assert.equal(page.data.showColor, false);
  page.onFilter(tap('value', 'animated')); assert.equal(page.data.filter, 'animated');
  page.onMotion({ detail: { value: false } }); page.onOpacity({ detail: { value: 25 } }); page.onBlur({ detail: { value: '7' } }); page.resetMaterial(); page.onScheme(tap('value', 'greenIncome'));
  assert.deepEqual(patches.slice(-5), [{animationEnabled:false},{materialOpacity:0.75},{materialBlur:7},{materialOpacity:0.4,materialBlur:0},{incomeIsRed:false}]);
  notify({ skinId: 'external' }); assert.equal(page.data.settings.skinId, 'external'); page.onUnload(); assert.equal(unsubscribed(), true);
});

test('a color dialog cannot commit after the skin becomes locked', () => {
  const { page, patches } = setup(); page.onLoad(); page.openColor(); hex(page, '#ABCDEF');
  page.onSkin(tap('id', 'anniv_cake')); assert.equal(page.data.locked, true);
  page.confirmColor(); assert.deepEqual(patches.at(-1), { skinId: 'anniv_cake' });
});
