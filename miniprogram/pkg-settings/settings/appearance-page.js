const appearance = require('../../utils/appearance');
const { showToast } = require('../../utils/toast');

// 预设主题色名称与色值。
function isDarkColorHex(hex) {
  const c = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  const lum = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return (lum + 0.05) / (0.012 + 0.05) < 1.05 / (lum + 0.05);
}
const COLORS = [
  ['蜜蜂黄','#F8C91C'],['火焰橙','#FF7043'],['琉璃绿','#26A69A'],
  ['青莲紫','#7E57C2'],['樱绯红','#E91E63'],['晴空蓝','#2196F3'],
  ['林间月','#80CBC4'],['黄昏沙丘','#FFCC80'],['雪与松','#B39DDB'],
  ['迷雾仙境','#90CAF9'],['暖阳橘','#FF8A65'],['薄荷青','#4DB6AC'],
  ['玫瑰金','#AD7A99'],['深海蓝','#1565C0'],['枫叶红','#D32F2F'],
  ['翡翠绿','#388E3C'],['薰衣草','#9575CD'],['琥珀黄','#FFA726'],
  ['胭脂红','#C2185B'],['靛青蓝','#3F51B5'],['橄榄绿','#689F38'],
  ['珊瑚粉','#FF8A80'],['墨绿色','#2E7D32'],['紫罗兰','#673AB7'],
  ['日落橙','#FF5722'],['孔雀蓝','#00ACC1'],['柠檬绿','#CDDC39']
].map(([name, color]) => ({ name, color, lightInk: isDarkColorHex(color) }));
const ALL_SKINS = [
  { id:'none', name:'无', animated:false },
  { id:'anniversary', name:'星座', animated:true, fixed:true },
  { id:'anniv_cake', name:'周年蛋糕', animated:true, fixed:true },
  { id:'aurora', name:'极光', animated:false },
  { id:'mountains', name:'山峦', animated:false }
];
const SKINS = ALL_SKINS.filter(item => item.id !== 'anniv_cake');
const BRIEF_TONE_OPTIONS = [
  { id: 'gentle', name: '温和（默认）', desc: '先肯定再提醒，延续小蜜蜂温暖语气' },
  { id: 'concise', name: '简洁', desc: '直奔核心结论，少修饰更干练' },
  { id: 'sharp', name: '犀利一点', desc: '直指超支与异常，不针对共享账本成员' },
];
function hsvToHex(h, s, v) {
  h = ((h % 360) + 360) % 360;
  s /= 100; v /= 100;
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  let rgb = h < 60 ? [c,x,0] : h < 120 ? [x,c,0] : h < 180 ? [0,c,x] : h < 240 ? [0,x,c] : h < 300 ? [x,0,c] : [c,0,x];
  return '#' + rgb.map(n => Math.round((n + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function hexToHsv(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = (hue * 60 + 360) % 360;
  }
  return { hue, saturation: max ? delta / max * 100 : 0, brightness: max * 100 };
}

function displayHsv(hsv) {
  return { hue:Math.round(hsv.hue), saturation:Math.round(hsv.saturation), brightness:Math.round(hsv.brightness) };
}

module.exports = {
  data: {
    colors: COLORS, skins: SKINS, filter:'all', settings:{}, locked:false,
    dark:false, showColor:false, keyboardHeight:0, hue:207, saturation:86, brightness:95,
    draftHex:'#2196F3', hexInput:'#2196F3', section:'overview', showMaterial:false, showScheme:false, showBriefTone:false, briefToneOptions:BRIEF_TONE_OPTIONS, briefToneLabel:'温和（默认）', skinName:'无', transparency:0
  },
  onLoad() {
    const section = this.route.endsWith('/theme') ? 'theme' : this.route.endsWith('/skin') ? 'skin' : 'overview';
    this.setData({ section });
    this.refresh(appearance.getAppearance());
    this.unsubscribe = appearance.subscribe(settings => this.refresh(settings));
  },
  onShow() { this.refresh(appearance.getAppearance()); },
  onUnload() { if (this.unsubscribe) this.unsubscribe(); },
  refresh(settings) {
    const resolved = appearance.getResolvedAppearance();
    // The host currently uses a light page palette; previews must match the page scene.
    const dark = typeof appearance.isDarkMode === 'function' ? appearance.isDarkMode() : false;
    const skin = ALL_SKINS.find(item => item.id === settings.skinId);
    const toneOption = BRIEF_TONE_OPTIONS.find(item => item.id === (settings.briefTone || 'gentle')) || BRIEF_TONE_OPTIONS[0];
    this.setData({ settings, resolved, dark, locked: resolved.primaryLocked, skinName:skin ? skin.name : '无', briefToneLabel: toneOption.name, transparency:Math.round((1 - settings.materialOpacity) * 100) });
  },
  update(patch) { appearance.updateAppearance(patch); this.refresh(appearance.getAppearance()); },
  openSection(e) { const section = e.currentTarget.dataset.section; if (section === 'theme' || section === 'skin') wx.navigateTo({ url:'/pkg-settings/settings/' + section }); },
  openMaterial() { this.setData({ showMaterial:true }); },
  closeMaterial() { this.setData({ showMaterial:false }); },
  openScheme() { this.setData({ showScheme:true }); },
  closeScheme() { this.setData({ showScheme:false }); },
  openBriefTone() { this.setData({ showBriefTone:true }); },
  closeBriefTone() { this.setData({ showBriefTone:false }); },
  onBriefTone(e) {
    const tone = e.currentTarget.dataset.value;
    if (BRIEF_TONE_OPTIONS.some(item => item.id === tone)) {
      this.update({ briefTone: tone });
    }
  },
  onColor(e) { if (!this.data.locked) this.update({ userChosenPrimary:e.currentTarget.dataset.color }); },
  openColor() {
    if (this.data.locked) return;
    const baseHex = (this.data.settings && this.data.settings.userChosenPrimary) || '#F8C91C';
    this.draftHsv = hexToHsv(baseHex);
    this.setData({ showColor:true, ...displayHsv(this.draftHsv), draftHex:baseHex, hexInput:baseHex });
  },
  closeColor() { this.setData({ showColor:false, keyboardHeight:0 }); },
  onSheetKeyboardHeightChange(e) {
    const raw = e && e.detail && Number(e.detail.height);
    const nextHeight = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
    if (nextHeight !== this.data.keyboardHeight) {
      this.setData({ keyboardHeight: nextHeight });
    }
  },
  onSheetInputBlur() {
    if (this.data.keyboardHeight) this.setData({ keyboardHeight: 0 });
  },
  stopTap() {},
  preventTouchMove() {},
  onHsv(e) {
    const key = e.currentTarget.dataset.key, value = Number(e.detail.value);
    const hsv = { ...this.draftHsv, [key]:value };
    this.draftHsv = hsv;
    const hex = hsvToHex(hsv.hue, hsv.saturation, hsv.brightness);
    this.setData({ ...displayHsv(hsv), draftHex:hex, hexInput:hex });
  },
  onHexInput(e) {
    const value = e.detail.value;
    const hex = /^#?[0-9a-f]{6}$/i.test(value) ? (value[0] === '#' ? value : '#' + value).toUpperCase() : null;
    if (hex) this.draftHsv = hexToHsv(hex);
    this.setData(hex ? { hexInput:value, draftHex:hex, ...displayHsv(this.draftHsv) } : { hexInput:value });
  },
  confirmColor() {
    if (appearance.getResolvedAppearance().primaryLocked) { this.closeColor(); showToast(this, '当前皮肤使用固定配色'); return; }
    let hex = String(this.data.hexInput || '').trim().toUpperCase();
    if (/^[0-9A-F]{6}$/.test(hex)) hex = '#' + hex;
    if (!/^#[0-9A-F]{6}$/.test(hex)) { showToast(this, '请输入 6 位十六进制颜色'); return; }
    this.update({ userChosenPrimary:hex }); this.closeColor();
  },
  onFilter(e) { this.setData({ filter:e.currentTarget.dataset.value }); },
  onSkin(e) { this.update({ skinId:e.currentTarget.dataset.id }); },
  onMotion(e) { this.update({ animationEnabled:e.detail.value }); },
  onOpacity(e) { this.update({ materialOpacity:1 - Number(e.detail.value) / 100 }); },
  onBlur(e) { this.update({ materialBlur:Number(e.detail.value) }); },
  resetMaterial() { this.update({ materialOpacity:0.4, materialBlur:0 }); },
  onScheme(e) {
    const redIncome = e.currentTarget.dataset.value === 'redIncome';
    this.update({ incomeIsRed:redIncome });
  }
};