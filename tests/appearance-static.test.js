// Run with: node --test tests/appearance-static.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let component;
global.Component = definition => { component = definition; };
require('../miniprogram/components/appearance/appearance');
delete global.Component;
function vars(primary, dark) {
  let result;
  component.observers['primary, dark, topInset'].call({ setData: data => { result = data.staticStyle; } }, primary, dark);
  return Object.fromEntries(result.split(';').filter(Boolean).map(pair => pair.slice(2).split(':')));
}
test('static colors follow HSL lightness and hue, and RGB page interpolation', () => {
  const v = vars('#FF0000', false);
  assert.equal(v['aurora-1'], '#FF6666');
  assert.equal(v['aurora-3'], '#FF9E3D');
  assert.equal(v['mountain-back'], '#F50000');
  assert.equal(v['mountain-front'], '#CC0000');
  assert.equal(v['page-1'], '#F4C7C2');
  assert.equal(v['page-3'], '#F7F7F0');
});
test('attached initializes default colors independently of observer delivery', () => {
  let result;
  component.lifetimes.attached.call({ data: { primary: '#FACB16', dark: false }, setData: data => { result = data.staticStyle; } });
  assert.match(result, /--aurora-2:#FACB16;/);
});
test('explicit home inset is applied and retained on resize and property changes', () => {
  let resize, style;
  let height = 667;
  global.wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: height, safeArea: { top: 44 } }),
    onWindowResize: fn => { resize = fn; }
  };
  try {
    const instance = { data: { primary: '#F8C91C', dark: false, topInset: 44 }, setData: data => { style = data.staticStyle; } };
    component.lifetimes.attached.call(instance);
    assert.match(style, /--page-anchor:241px;/);
    height = 500;
    resize();
    assert.match(style, /--page-art-end:400px;/);
    assert.match(style, /--page-anchor:241px;/);
    component.observers['primary, dark, topInset'].call(instance, '#F8C91C', false, 20);
    assert.match(style, /--page-anchor:217px;/);
    const home = fs.readFileSync(path.join(__dirname, '../miniprogram/pages/index/index.wxml'), 'utf8');
    assert.match(home, /<appearance\b[^>]*\btop-inset="\{\{0\}\}"/);
  } finally { delete global.wx; }
});

test('native page geometry uses its own origin, not the screen safe area', () => {
  let resize, removed, style;
  global.wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, safeArea: { top: 44 } }),
    onWindowResize: fn => { resize = fn; },
    offWindowResize: fn => { removed = fn; }
  };
  try {
    const instance = { data: { primary: '#F8C91C', dark: false }, setData: data => { style = data.staticStyle; } };
    component.lifetimes.attached.call(instance);
    assert.match(style, /--page-art-end:470px;/);
    assert.match(style, /--page-anchor:197px;/);
    assert.equal(resize, instance.updateWindowStyle);
    component.lifetimes.detached.call(instance);
    assert.equal(removed, resize);
  } finally { delete global.wx; }
});

test('page gradients use scaffold stops and canvas without changing previews', () => {
  const css = fs.readFileSync(path.join(__dirname, '../miniprogram/components/appearance/appearance.wxss'), 'utf8');
  const rule = selector => {
    const line = css.split('\n').find(line => line.startsWith(selector + ' {'));
    assert.ok(line, `missing ${selector}`);
    return line;
  };
  for (const skin of ['aurora', 'mountains', 'anniversary', 'anniv_cake']) {
    const light = rule(`.${skin}.page${skin.startsWith('anniv') ? '.light' : ''}`);
    const dark = rule(`.${skin}.page.dark`);
    assert.match(light, / 0%,[^;]* 29%,[^;]* 68%,var\(--bee-canvas, #F5F6F7\) 100%/);
    assert.match(dark, / 0%,[^;]* 34%,[^;]* 76%,var\(--bee-canvas, #1D1D1D\) 100%/);
  }
  const canopy = rule('.anniversary.page.light');
  assert.match(canopy, /radial-gradient\(circle 340px at 83% 225px,rgba\(248,201,28,\.91\) 0%,rgba\(248,201,28,\.49\) 39%,rgba\(248,201,28,0\) 90%\)/);
  assert.doesNotMatch(rule('.anniversary.page.dark'), /radial-gradient/);
  assert.match(rule('.aurora.preview'), /to bottom right,var\(--aurora-1\),var\(--aurora-2\),var\(--aurora-3\)/);
  assert.match(rule('.mountains.preview'), /var\(--mountain-1\),var\(--mountain-2\)/);
  assert.match(rule('.anniversary.light'), /160deg,#ffe5a0,#fff3cf 58%,#faf8f0/);
  assert.match(rule('.anniv_cake.light'), /radial-gradient\(circle at 80% 35%/);
});

test('cake page glow follows the cake anchor and particles traverse the artwork height', () => {
  const root = path.join(__dirname, '../miniprogram/components/appearance');
  const css = fs.readFileSync(path.join(root, 'appearance.wxss'), 'utf8');
  const markup = fs.readFileSync(path.join(root, 'appearance.wxml'), 'utf8');
  assert.match(markup, /<view class="cake-atmosphere">[\s\S]*?<view class="cake-page-glow"\/>\s*<\/view>/);
  assert.match(css, /\.page\.anniv_cake \.cake-page-glow \{[^}]*radial-gradient\(circle 392rpx at 80% var\(--page-cake-anchor\),rgba\(255,177,59,\.25\),rgba\(255,177,59,0\)\)/);
  assert.match(css, /\.page\.anniv_cake\.dark \.cake-page-glow \{[^}]*rgba\(255,177,59,\.5\)/);
  assert.match(css, /\.page\.anniv_cake \.confetti \{[^}]*animation-name:cake-rise-page/);
  assert.match(css, /@keyframes cake-rise-page \{[^}]*\}[^}]*\}[^}]*translateY\(calc\(0px - var\(--page-art-end\)\)\)/);
  assert.match(css, /\.preview\.anniv_cake \.cake-atmosphere \.confetti \{ animation:none; bottom:30%; opacity:\.5; \}/);
  assert.match(css, /\.still\.anniv_cake \.confetti \{ opacity:0; \}/);
});

test('anniversary cake tab has protected details and a static particle-free mode', () => {
  const root = path.join(__dirname, '../miniprogram/custom-tab-bar');
  const markup = fs.readFileSync(path.join(root, 'index.wxml'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'index.wxss'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(markup, /skinId === 'anniv_cake'/);
  assert.ok(markup.includes("tab-cake {{animationEnabled && pageVisible ? '' : 'tab-still'}}"));
  assert.ok(markup.includes('tab-cream-lobe lobe-{{item}}'));
  assert.ok(markup.includes('tab-candle candle-left') && markup.includes('tab-candle candle-right'));
  assert.ok(markup.includes('wx:for="{{[0,1,2,3,4]}}"') && markup.includes('tab-sprinkle'));
  assert.equal((css.match(/\.lobe-\d+ \{/g) || []).length, 15);
  assert.ok(css.includes('animation:tab-cake-sway 4.75s'));
  assert.match(css, /@keyframes tab-cake-flicker/);
  assert.match(css, /@keyframes tab-cake-rise/);
  assert.ok(css.includes('.tab-still .tab-ribbon, .tab-still .tab-flame { animation:none; }'));
  assert.ok(css.includes('.tab-still .tab-sprinkle { display:none; }'));
  assert.ok(css.includes('.bee-tab-item {\n  z-index: 2;'));
});

test('anniversary constellation adds alternating glints and a motion-safe segment pulse', () => {
  const root = path.join(__dirname, '../miniprogram/components/appearance');
  const css = fs.readFileSync(path.join(root, 'appearance.wxss'), 'utf8');
  const markup = fs.readFileSync(path.join(root, 'appearance.wxml'), 'utf8');
  for (const i of [2, 4, 6, 8]) assert.match(css, new RegExp(`\\.anniv-point\\.point-${i}:after`));
  for (const segment of ['hat', 'stem', 'foot']) {
    assert.match(markup, new RegExp(`anniv-line line-${segment}`));
    assert.match(css, new RegExp(`\\.line-${segment}:after \\{ animation:anniv-pulse-${segment} 10s linear infinite`));
  }
  assert.match(css, /\.still \.anniv-line:after \{ animation:none; opacity:0; \}/);
  assert.match(css, /\.anniversary\.dark \.anniv-line:after \{ background:#fff4b0; \}/);
});

test('anniversary bees use sampled entry, orbit, exit and delayed companion tracks', () => {
  const css = fs.readFileSync(path.join(__dirname, '../miniprogram/components/appearance/appearance.wxss'), 'utf8');
  const keyframes = name => {
    const match = css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`));
    assert.ok(match, `missing ${name}`);
    return [...match[1].matchAll(/([\d.]+)% \{ transform:translate\(([-\d.]+)%,([-\d.]+)%\) rotate\(([-\d.]+)deg\);([^}]*)\}/g)]
      .map(m => ({ t: +m[1], x: +m[2], y: +m[3], angle: +m[4], extra: m[5] }));
  };
  for (const mode of ['page', 'preview']) {
    const main = keyframes(`anniv-flight-${mode}`);
    const companion = keyframes(`anniv-companion-${mode}`);
    assert.ok(main.length >= 40);
    assert.deepEqual([main[0].x, main[0].y], [-8, 82]);
    assert.deepEqual([main.at(-1).x, main.at(-1).y], [112, 5]);
    assert.ok(main.some(p => p.x > 100));
    assert.ok(main.some(p => p.x < 40 && p.t > 60));
    assert.match(companion.find(p => p.t === 5.49).extra, /opacity:0/);
    assert.match(companion.find(p => p.t === 5.5).extra, /opacity:\.72/);
    assert.equal(companion.find(p => p.t === 30.5).x, main.find(p => p.t === 25).x);
    assert.ok(main.every((p, i) => !i || Math.abs(p.angle - main[i - 1].angle) <= 180));
  }
  assert.match(css, /\.anniv-bee-flight \{[^}]*animation:anniv-flight-page 10s linear infinite/);
  assert.match(css, /\.preview\.anniversary \.anniv-bee-flight \{[^}]*animation-name:anniv-flight-preview/);
  // A single paused instant must sample both tracks, including the companion delay.
  // The bee body is 14rpx wide/high; check its bounding circle in several
  // realistic scene sizes rather than only checking percentage coordinates.
  const pausedAt = 15;
  for (const mode of ['page', 'preview']) {
    for (const isCompanion of [false, true]) {
      const selector = mode === 'preview'
        ? `.still.preview.anniversary .anniv-bee-flight${isCompanion ? '.companion' : ''}`
        : `.still .anniv-bee-flight${isCompanion ? '.companion' : ''}`;
      const line = css.split('\n').flatMap(l => l.match(/[^{}]+\{[^{}]+\}/g) || [])
        .find(rule => rule.trim().startsWith(selector + ' {'));
      assert.ok(line, `missing ${selector}`);
      const match = line.match(/animation:none;\s*transform:translate\(([-\d.]+)%,([-\d.]+)%\) rotate\(([-\d.]+)deg\)/);
      assert.ok(match, `missing static transform for ${selector}`);
      const actual = match.slice(1).map(Number);
      const frames = keyframes(`anniv-${isCompanion ? 'companion' : 'flight'}-${mode}`);
      const before = frames.filter(f => f.t <= pausedAt).at(-1);
      const after = frames.find(f => f.t >= pausedAt);
      const fraction = before.t === after.t ? 0 : (pausedAt - before.t) / (after.t - before.t);
      const expected = ['x', 'y', 'angle'].map(k => before[k] + (after[k] - before[k]) * fraction);
      actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 0.02, `${selector} differs from track at ${pausedAt}%`));
      for (const [width, sceneHeight, flightHeight] of mode === 'preview'
        ? [[160, 100, 100], [120, 80, 80], [200, 120, 120]]
        : [[320, 500, 400], [375, 667, 470], [414, 896, 470]]) {
        const radius = 14 * width / 750 / 2; // rpx follows viewport width; conservative for companion
        const x = actual[0] * width / 100, y = actual[1] * flightHeight / 100;
        assert.ok(x - radius > 0 && x + radius < width && y - radius > 0 && y + radius < sceneHeight,
          `${selector} body is clipped in ${width}x${sceneHeight}`);
      }
    }
  }
  assert.doesNotMatch(css, /motion-path|offset-path/);
});

test('dark aurora uses tinted night gradient; preview and page are separate', () => {
  const v = vars('#FF0000', true);
  assert.equal(v['aurora-1'], '#181A23');
  assert.equal(v['page-aurora-1'], v['aurora-1']);
  assert.equal(v['mountain-front'], '#FF0000');
  assert.equal(component.properties.preview.value, false);
  const root = path.join(__dirname, '../miniprogram/components/appearance');
  const css = fs.readFileSync(path.join(root, 'appearance.wxss'), 'utf8');
  const markup = fs.readFileSync(path.join(root, 'appearance.wxml'), 'utf8');
  assert.match(css, /\.preview \.mountains-art\s*\{[^}]*height:100%/);
  assert.match(css, /\.mountains\.page\s*\{[^}]*--page-1/);
  assert.match(markup, /preview \? 'preview' : 'page'/);
});
