// Run with: node --test tests/report-share-ui.test.js
// 覆盖：分享小程序卡片金额泄露、原生分享面板与自绘弹层叠压、海报视觉统一。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.join(__dirname, '..');
const MONTHLY = 'miniprogram/pkg-report/report/share_card';
const ANNUAL = 'miniprogram/pkg-report/report/annual_report';
const COVER = '/images/launcher_legacy.png';

function loadPage(relative) {
  const file = require.resolve(path.join(root, relative));
  let definition;
  let shareOptions;
  let albumOptions;
  let modalOptions;
  const toasts = [];
  const palette = { primaryColor: '#F8C91C', incomeColor: '#EF4444', expenseColor: '#22C55E' };
  global.getApp = () => ({ globalData: {}, whenLoginReady() {} });
  global.Page = (value) => { definition = value; };
  global.wx = {
    vibrateShort() {}, showLoading() {}, hideLoading() {},
    showToast: (options) => toasts.push(options),
    showModal: (options) => { modalOptions = options; },
    openSetting() {},
    getWindowInfo: () => ({ pixelRatio: 2 }),
    createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, exec() {} }),
    canvasToTempFilePath() {},
    showShareImageMenu: (options) => { shareOptions = options; },
    saveImageToPhotosAlbum: (options) => { albumOptions = options; },
  };
  const original = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === file) {
      if (request === '../../utils/storage-migration') return { readMigratedStorage: () => false };
      if (request === '../../utils/cloud') return { callCloud: async () => ({}) };
      if (request === '../../utils/appearance') return { getResolvedAppearance: () => palette };
    }
    return original.apply(this, arguments);
  };
  delete require.cache[file];
  try { require(file); } finally { Module._load = original; }
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); },
  };
  return { page, toasts, shareOptions: () => shareOptions, albumOptions: () => albumOptions, modalOptions: () => modalOptions };
}

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

test('分享小程序卡片优先使用账单概览图，未就绪时回退项目已有品牌图', () => {
  const coverPath = path.join(root, 'miniprogram', COVER.slice(1));
  assert.ok(fs.existsSync(coverPath), '回退封面必须来自项目已有资源');
  const bytes = fs.readFileSync(coverPath);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '回退封面须为 PNG');

  for (const relative of [MONTHLY, ANNUAL]) {
    const { page } = loadPage(relative);
    const share = page.onShareAppMessage();
    assert.equal(share.imageUrl, COVER, `${relative} 未预生成时必须回退品牌图，不能让微信截当前页面`);
    assert.doesNotMatch(share.imageUrl, /share-cover/, '不得引用自建封面');
    assert.equal(share.path, '/pages/index/index');
    assert.doesNotMatch(share.title, /¥|\d+\.\d{2}|账单出炉/, `${relative} 分享标题不得含金额或营销腔`);
    assert.match(share.title, /蜜记/);

    // 账单概览图就绪后，会话与朋友圈两个入口都必须带上账单信息。
    page._shareCardImage = 'wxfile://share-overview.png';
    assert.equal(page.onShareAppMessage().imageUrl, 'wxfile://share-overview.png');
    const timeline = page.onShareTimeline();
    assert.equal(timeline.imageUrl, 'wxfile://share-overview.png', `${relative} 朋友圈分享同样使用概览图`);
    assert.doesNotMatch(timeline.title, /¥|\d+\.\d{2}/);
  }
});

test('分享卡片图展示账期与账单概览，金额按隐私开关遮蔽且列对齐', () => {
  const { drawShareCard, SHARE_W, SHARE_H } = require('../miniprogram/pkg-report/utils/share-card-image');
  assert.equal(SHARE_W / SHARE_H, 1.25, '微信分享卡片为 5:4');
  const calls = [];
  const ctx = new Proxy(
    { fillText: (text, x, y) => calls.push({ text: String(text), x, y }) },
    {
      get: (target, key) => (key in target ? target[key] : () => {}),
      set: (target, key, value) => { target[key] = value; return true; },
    },
  );
  const spec = {
    period: '2026年11月',
    ledgerName: '家庭账本',
    kind: 'month',
    expenseFormatted: '2548.52',
    incomeFormatted: '0.00',
    recordDays: 5,
    recordCount: 22,
    categories: [{ name: '购物' }, { name: '高铁动车' }, { name: '餐饮' }],
    hidden: false,
    primaryColor: '#F8C91C',
  };

  drawShareCard(ctx, spec);
  const text = calls.map((row) => row.text).join('|');
  for (const value of ['2026年11月', '家庭账本', '总支出', '¥2548.52', '记账天数', '5 天', '购物', '高铁动车', '蜜记 · 每一笔都清晰']) {
    assert.ok(text.includes(value), `分享卡片缺少账单信息：${value}`);
  }
  const factXs = calls.filter((row) => ['记账天数', '累计笔数', '支出分类'].includes(row.text)).map((row) => row.x);
  assert.equal(factXs.length, 3);
  assert.equal(factXs[1] - factXs[0], factXs[2] - factXs[1], '三列事实必须等距左对齐');
  const colXs = calls.filter((row) => ['总支出', '总收入'].includes(row.text)).map((row) => row.x);
  assert.equal(colXs.length, 2);
  assert.ok(colXs[1] > colXs[0], '双列金额卡片必须分列');

  calls.length = 0;
  drawShareCard(ctx, { ...spec, hidden: true });
  const hiddenText = calls.map((row) => row.text).join('|');
  assert.doesNotMatch(hiddenText, /2548\.52|0\.00/);
  assert.ok(hiddenText.includes('••••'), '隐私开启时金额必须遮蔽');
  assert.ok(hiddenText.includes('2026年11月') && hiddenText.includes('购物'), '遮蔽金额不应连带抹掉账单信息');
});

test('发送海报图片改为「保存到相册 + 自绘引导」，不再拉起微信原生图片菜单', () => {
  const { page, albumOptions, shareOptions, modalOptions } = loadPage(MONTHLY);
  page.setData({
    posterPreviewUrl: 'poster.png', hideAmount: false, hideIncome: false,
    ledgerId: 'L1', selectedMonth: '2026-11',
    loading: false, reportError: false, generatingPoster: false,
  });
  page._reportVersion = 2;
  page._posterKey = page.posterCacheKey();

  page.sharePosterImage();
  assert.equal(shareOptions(), undefined, '不得再调用 wx.showShareImageMenu');
  assert.equal(albumOptions().filePath, 'poster.png', '必须保存当前预览海报到相册');

  albumOptions().success();
  assert.equal(page.data.showShareGuide, true, '保存成功后用自绘 bee-confirm 引导手动发送');
  assert.equal(page.data.shareGuideTitle, '海报已保存到相册');
  assert.equal(page.data.shareGuideAction, '');
  assert.equal(modalOptions(), undefined, '不得再调用 wx.showModal');

  albumOptions().fail(new Error('auth deny'));
  assert.equal(page.data.shareGuideAction, 'openSetting', '权限失败时引导去设置');
  assert.equal(page.data.shareGuideConfirmText, '去设置');
  assert.equal(page.data.shareGuideShowCancel, true);
  page.onShareGuideConfirm();
  assert.equal(page.data.showShareGuide, false);
});

test('重新生成海报与关闭弹窗都会复位自绘分享面板与引导层', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const { page } = loadPage(relative);
    page.setData({ showShareSheet: true, showShareGuide: true, loading: false, reportError: false, annualLoadError: '' });
    page.closePosterModal();
    assert.equal(page.data.showShareSheet, false, `${relative} closePosterModal 未复位操作面板`);
    assert.equal(page.data.showShareGuide, false, `${relative} closePosterModal 未复位引导层`);

    page.setData({ showShareSheet: true, showShareGuide: true });
    page.generatePoster();
    assert.equal(page.data.showShareSheet, false, `${relative} generatePoster 未复位操作面板`);
    assert.equal(page.data.showShareGuide, false, `${relative} generatePoster 未复位引导层`);
  }
});

test('两页弹层统一使用全站令牌，并提供卡片预览、概览开关与自绘组件', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const wxml = read(`${relative}.wxml`);
    const wxss = read(`${relative}.wxss`);
    const json = read(`${relative}.json`);
    assert.match(wxml, /class="poster-modal-mask" wx:if="\{\{showPosterModal\}\}"/);
    assert.doesNotMatch(wxml, /shareMenuOpen/, `${relative} 不得残留原生面板状态机`);
    assert.match(wxml, /class="share-card-preview"/);
    assert.match(wxml, /bindchange="onToggleShareCardWithBill"/);
    assert.match(wxml, /<bee-action-sheet[\s\S]*bind:select="onShareSheetSelect"/);
    assert.match(wxml, /<bee-confirm[\s\S]*bind:confirm="onShareGuideConfirm"/);
    assert.match(wxml, /class="modal-brand-logo" src="\/images\/logo_216\.png"/);
    assert.match(wxml, /id="shareCardCanvas" class="hidden-share-canvas"/);
    assert.match(wxss, /\.hidden-share-canvas\s*\{/);
    assert.match(wxss, /\.share-card-preview\s*\{/);
    assert.match(wxss, /\.poster-modal-mask\s*\{[^}]*background:\s*var\(--bee-overlay-bg/);
    assert.match(wxss, /backdrop-filter:\s*var\(--bee-overlay-blur/);
    assert.match(wxss, /\.modal-btn\s*\{[^}]*border-radius:\s*var\(--bee-button-radius/);
    assert.match(json, /"bee-action-sheet":\s*"\/components\/bee-action-sheet\/index"/);
    assert.match(json, /"bee-confirm":\s*"\/components\/bee-confirm\/index"/);
  }
});

test('海报 Canvas 跟随主题主色，且不再残留写死的纸色卡片', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const js = read(`${relative}.js`);
    assert.match(js, /function tint\(hex, alpha\)/);
    assert.ok((js.match(/tint\(palette\.primaryColor/g) || []).length >= 5, `${relative} 主题渗透不足`);
    assert.match(js, /ctx\.fillStyle = '#FFFCF2'/);
    assert.doesNotMatch(js, /ctx\.fillStyle = '#FFFEFA'/);
    assert.doesNotMatch(js, /'#F7F7F2', null\)/);
  }
});

test('月报海报补齐单笔最大支出并遵守金额隐私', () => {
  const js = read(`${MONTHLY}.js`);
  assert.match(js, /本月单笔最大支出/);
  assert.match(js, /hideAmount \? '\*\*\*\*' : `¥\$\{largestExpense\.amountFormatted\}`/);

  const { page } = loadPage(MONTHLY);
  const drawn = [];
  const ctx = new Proxy(
    { fillText: (text) => drawn.push(String(text)) },
    { get: (target, key) => (key in target ? target[key] : () => {}) },
  );
  page.setData({
    largestExpense: { categoryName: '餐饮', date: '2026-11-02', amountFormatted: '88.88' },
    hideAmount: true,
  });
  page.drawPosterOnCanvas(ctx, null, 750, 1334, () => {});
  assert.ok(drawn.includes('本月单笔最大支出'));
  assert.ok(!drawn.some((text) => text.includes('88.88')), '隐藏金额时不得绘制明文金额');

  drawn.length = 0;
  page.setData({ hideAmount: false });
  page.drawPosterOnCanvas(ctx, null, 750, 1334, () => {});
  assert.ok(drawn.some((text) => text.includes('¥88.88')), '公开模式应显示最大支出金额');
});

test('年报海报保留七个章节并新增主题化章节引导', () => {
  const js = read(`${ANNUAL}.js`);
  assert.match(js, /章节引导竖条/);
  assert.match(js, /1120 \+ momentOffset/);
  assert.match(js, /1405 \+ achievementOffset/);
  for (const chapter of ['01 ·', '02 ·', '03 ·', '04 ·', '05 ·', '06 ·', '07 ·']) {
    assert.ok(js.includes(chapter), `缺少章节 ${chapter}`);
  }
});

test('数据就绪后预生成 5:4 账单概览图并缓存，分享配置读取缓存', () => {
  const { page } = loadPage(MONTHLY);
  const drawn = [];
  let exportOptions;
  const ctx = new Proxy(
    { fillText: (text) => drawn.push(String(text)) },
    {
      get: (target, key) => (key in target ? target[key] : () => {}),
      set: (target, key, value) => { target[key] = value; return true; },
    },
  );
  global.wx.createSelectorQuery = () => ({
    select() { return this; },
    fields() { return this; },
    exec(callback) { callback([{ node: { getContext: () => ctx } }]); },
  });
  global.wx.canvasToTempFilePath = (options) => {
    exportOptions = options;
    options.success({ tempFilePath: 'wxfile://overview.png' });
  };

  page.setData({
    displayYearMonth: '2026年11月',
    ledgerName: '家庭账本',
    monthExpenseFormatted: '100.00',
    activeDays: 3,
    totalRecordsCount: 8,
    topCategories: [{ name: '餐饮' }],
  });
  page.prepareShareCard();

  assert.ok(exportOptions, '必须触发 Canvas 导出');
  assert.equal(exportOptions.width, 500);
  assert.equal(exportOptions.height, 400);
  assert.equal(page._shareCardImage, 'wxfile://overview.png');
  assert.equal(page.onShareAppMessage().imageUrl, 'wxfile://overview.png');
  assert.ok(drawn.includes('2026年11月') && drawn.includes('家庭账本'), '分享图需绘制账期与账本');
});

test('分享入口收敛为自绘面板，卡片内容由预览开关控制且不再使用微信原生分享/确认', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const wxml = read(`${relative}.wxml`);
    const js = read(`${relative}.js`);
    assert.match(wxml, /<button class="modal-btn share-btn" open-type="share"/);
    assert.match(wxml, /分享账单卡片/);
    assert.match(wxml, /bindtap="openShareSheet"/);
    assert.match(wxml, /(?:class="copy-summary-btn"|class="aux-text-btn") bindtap="sharePosterImage"/);
    assert.doesNotMatch(wxml, /class="modal-btn share-btn"[^>]*bindtap="sharePosterImage"/,
      `${relative} 主按钮不得再直接调起微信原生图片菜单`);
    assert.match(js, /buildShareConfig\(\{/);
    assert.match(js, /shareCardWithBill: this\.data\.shareCardWithBill/);
    assert.match(js, /prepareShareCard\(\)/);
    assert.match(js, /buildShareCardSpec\(\)/);
    assert.doesNotMatch(js, /wx\.showShareImageMenu\s*\(/, `${relative} 不得再拉起微信原生图片菜单`);
    assert.doesNotMatch(js, /wx\.showModal\s*\(/, `${relative} 不得再使用微信原生确认框`);
  }
});

test('两张海报统一内缩栅格，装饰竖条与混排硬编码坐标已清除', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const js = read(`${relative}.js`);
    assert.match(js, /const LEFT = 76;/);
    assert.match(js, /const RIGHT = 674;/);
    assert.match(js, /drawRoundRect\(ctx, 60,/, `${relative} 装饰竖条须内移，避免压住文字`);
    assert.match(js, /ctx\.fillText\('(?:当月|年度)总支出', LEFT,/);
    assert.doesNotMatch(js, /ctx\.fillText\('(?:当月|年度)总支出', 48,/);
    assert.doesNotMatch(js, /人民币|CNY/, `${relative}.js 不应出现多余的人民币/CNY文案`);
    assert.doesNotMatch(read(`${relative}.wxml`), /人民币|CNY/, `${relative}.wxml 不应出现多余的人民币/CNY文案`);
  }
  const monthly = read(`${MONTHLY}.js`);
  const annual = read(`${ANNUAL}.js`);
  assert.match(monthly, /const factColW = 654 \/ 3;/, '月报事实条改为三等分列');
  assert.match(monthly, /drawRanking\('支出排行', topCategories, 60, 278, hideAmount\)/);
  assert.match(annual, /const factColW = 654 \/ 2;/, '年报事实条改为 2×2 等分网格');
  assert.match(annual, /const y = 516 \+ Math\.floor\(i \/ 2\) \* 26;/, '年报事实条两行排布');
  assert.match(annual, /const insightColW = CONTENT_W \/ 2;/, '年报洞察改为等分列');
  assert.match(annual, /const gapX = \(RIGHT - LEFT - barW\) \/ 11;/, '年度柱图在内容区等距分布');
  assert.doesNotMatch(annual, /ctx\.fillText\('·', 205, 526\)/, '手写分隔符已移除');
});

test('关闭「包含账单概览」后分享卡片回退项目已有品牌封面，不把账单直接发给好友', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const { page } = loadPage(relative);
    page._shareCardImage = 'wxfile://bill-overview.png';
    assert.equal(page.onShareAppMessage().imageUrl, 'wxfile://bill-overview.png');
    page.onToggleShareCardWithBill({ detail: { value: false } });
    assert.equal(page.data.shareCardWithBill, false);
    assert.equal(page.onShareAppMessage().imageUrl, COVER, `${relative} 关闭开关后必须只发品牌封面`);
    assert.equal(page.onShareTimeline().imageUrl, COVER);
    page.onToggleShareCardWithBill({ detail: { value: true } });
    assert.equal(page.onShareAppMessage().imageUrl, 'wxfile://bill-overview.png');
  }
});

test('分享中心只保留保存、发送与隐私切换，复制文本选项已移除', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const { page, albumOptions, shareOptions, modalOptions } = loadPage(relative);
    page.openShareSheet();
    assert.equal(page.data.showShareSheet, true);
    const ids = page.data.shareSheetItems.map((item) => item.id);
    for (const id of ['save-image', 'send-image', 'toggle-privacy']) {
      assert.ok(ids.includes(id), `${relative} 分享中心缺少动作 ${id}`);
    }
    assert.ok(!ids.includes('copy-text'), `${relative} 分享中心不得再提供复制文本选项`);
    const js = read(`${relative}.js`);
    assert.doesNotMatch(js, /id:\s*'copy-text'/, `${relative} 菜单源码不得残留复制文本项`);
    assert.doesNotMatch(js, /id === 'copy-text'/, `${relative} 事件分支不得残留复制文本处理`);
    page.closeShareSheet();
    assert.equal(page.data.showShareSheet, false);
    assert.equal(shareOptions(), undefined);
    assert.equal(modalOptions(), undefined);
    assert.equal(albumOptions(), undefined);
  }
});

test('切换账期会清空分享卡片图缓存，避免转发上一期账单概览', () => {
  for (const relative of [MONTHLY, ANNUAL]) {
    const js = read(`${relative}.js`);
    assert.match(js, /this\._shareCardImage = '';/);
    assert.match(js, /shareCardPreviewUrl: ''/);
  }
});

test('buildShareConfig 与 persistShareCard 统一回退与持久化语义', () => {
  const utils = require('../miniprogram/pkg-report/utils/share-card-image');
  assert.equal(utils.SHARE_FALLBACK_COVER, COVER);
  assert.deepEqual(utils.buildShareConfig({ title: '蜜记 · 2026 年度账单报告' }), {
    title: '蜜记 · 2026 年度账单报告',
    path: '/pages/index/index',
    imageUrl: COVER,
  });
  assert.equal(utils.buildShareConfig({ title: 'x', shareCardImage: 'wxfile://a.png', shareCardWithBill: false }).imageUrl, COVER);
  assert.equal(utils.buildShareConfig({ title: 'x', shareCardImage: 'wxfile://a.png', shareCardWithBill: true }).imageUrl, 'wxfile://a.png');
  // 缺少文件系统能力时静默降级为空串，由调用方回退品牌封面。
  assert.equal(utils.persistShareCard('wxfile://a.png'), '');
});

test('persistShareCard 同步持久化到用户目录并清理旧文件，避免 wxfile:// 临时路径被回收', () => {
  const utils = require('../miniprogram/pkg-report/utils/share-card-image');
  const previous = global.wx;
  const calls = [];
  global.wx = {
    env: { USER_DATA_PATH: '/usr' },
    getFileSystemManager: () => ({
      unlinkSync: (target) => calls.push(['unlink', target]),
      saveFileSync: (temp, target) => { calls.push(['save', temp, target]); return '/usr/bee-share-card.png'; },
    }),
  };
  try {
    assert.equal(utils.persistShareCard('wxfile://tmp.png'), '/usr/bee-share-card.png');
    assert.deepEqual(calls[0], ['unlink', '/usr/bee-share-card.png']);
    assert.deepEqual(calls[1], ['save', 'wxfile://tmp.png', '/usr/bee-share-card.png']);
  } finally {
    global.wx = previous;
  }
});
