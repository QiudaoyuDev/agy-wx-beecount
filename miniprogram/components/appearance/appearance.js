// Pure presentation: state, persistence and theme selection stay with the caller.
const clamp = value => Math.max(0, Math.min(1, value));
function rgb(hex) {
  const value = /^#[\da-f]{6}$/i.test(hex) ? hex : '#FACB16';
  return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255);
}
function hex(channels) {
  return '#' + channels.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function hsl(channels) {
  const [r, g, b] = channels, max = Math.max(r, g, b), min = Math.min(r, g, b);
  const delta = max - min, l = (max + min) / 2;
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, delta ? delta / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function fromHsl(h, s, l) {
  h = ((h % 360) + 360) % 360; l = clamp(l);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const channels = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return hex(channels.map(v => v + m));
}
function lighten(color, amount, shift = 0) {
  const [h, s, l] = hsl(rgb(color));
  return fromHsl(h + shift, s, l + amount);
}
function lerp(a, b, t) {
  const start = rgb(a), end = rgb(b);
  return hex(start.map((v, i) => v + (end[i] - v) * t));
}
// Page composition follows the reference's no-card fallback in viewport pixels.
function pageGeometry(topInset) {
  let info = {};
  try {
    if (typeof wx !== 'undefined') {
      info = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : {});
    }
  } catch (_) { /* Keep usable defaults when window information is unavailable. */ }
  info = info || {};
  const width = Number(info.windowWidth) > 0 ? Number(info.windowWidth) : 375;
  const height = Number(info.windowHeight) > 0 ? Number(info.windowHeight) : 667;
  const inset = Math.max(0, Number(topInset) || 0);
  const end = Math.max(0, Math.min(height - 100, inset + 470));
  const mountainTop = Math.min(end, inset + 26);
  return {
    'page-static-end': Math.max(0, Math.min(height, inset + 470)),
    'page-art-end': end,
    'page-mountain-top': mountainTop,
    'page-mountain-height': end - mountainTop,
    'page-anchor': inset + 197,
    'page-cake-anchor': inset + 202,
    'page-one-height': Math.min(156, width * .42),
    'page-moon-top': inset + 74,
    'page-mark-top': inset + 3
  };
}
function staticStyle(primary, dark, topInset) {
  const hue = hsl(rgb(primary))[0];
  const page = dark
    ? [lerp('#222622', primary, .09), lerp('#202320', primary, .04), '#1D221D']
    : [lerp('#F1F3ED', primary, .18), lerp('#F6F7F1', primary, .08), '#F7F7F0'];
  const night = [lerp('#101B24', primary, .035), '#101B22', '#14191F'];
  const vars = {
    'page-1': page[0], 'page-2': page[1], 'page-3': page[2],
    'aurora-1': dark ? night[0] : lighten(primary, .20),
    'aurora-2': dark ? night[1] : primary,
    'aurora-3': dark ? night[2] : lighten(primary, .12, 30),
    'night-mint': fromHsl(hue + 65, .58, .42), 'night-blue': fromHsl(hue + 145, .62, .40),
    'mountain-1': lighten(primary, .24), 'mountain-2': lighten(primary, .06),
    'mountain-back': dark ? lighten(primary, .28) : lighten(primary, -.02),
    'mountain-front': dark ? lighten(primary, .18) : lighten(primary, -.10)
  };
  if (dark) { vars['page-aurora-1'] = night[0]; vars['page-aurora-2'] = night[1]; vars['page-aurora-3'] = night[2]; }
  else { vars['page-aurora-1'] = page[0]; vars['page-aurora-2'] = page[1]; vars['page-aurora-3'] = page[2]; }
  const geometry = pageGeometry(topInset);
  return Object.keys(vars).map(key => `--${key}:${vars[key]};`).join('') +
    Object.keys(geometry).map(key => `--${key}:${geometry[key]}px;`).join('');
}
Component({
  properties: {
    skin: { type: String, value: 'none' },
    primary: { type: String, value: '#FACB16' },
    dark: { type: Boolean, value: false },
    reducedMotion: { type: Boolean, value: false },
    paused: { type: Boolean, value: false },
    preview: { type: Boolean, value: false },
    topInset: { type: Number, value: 0 }
  },
  data: { staticStyle: '' },
  lifetimes: {
    attached: function () {
      this.updateWindowStyle = () => this.setData({ staticStyle: staticStyle(this.data.primary, this.data.dark, this.data.topInset) });
      this.updateWindowStyle();
      if (typeof wx !== 'undefined' && wx.onWindowResize) wx.onWindowResize(this.updateWindowStyle);
    },
    detached: function () {
      if (typeof wx !== 'undefined' && wx.offWindowResize && this.updateWindowStyle) wx.offWindowResize(this.updateWindowStyle);
    }
  },
  observers: {
    'primary, dark, topInset': function (primary, dark, topInset) { this.setData({ staticStyle: staticStyle(primary, dark, topInset) }); }
  }
});
