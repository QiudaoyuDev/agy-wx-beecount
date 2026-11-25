const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

function stripHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, '');
}

test('需求1：成员管理选择账本弹窗标题改为「选择账本」并移除描述性文字', () => {
  const wxml = read('miniprogram/pkg-ledger/members/members.wxml');
  const picker = wxml.slice(wxml.indexOf('class="picker-heading"'), wxml.indexOf('class="picker-close-circle"'));
  assert.match(picker, /<text class="picker-title">选择账本<\/text>/);
  assert.doesNotMatch(picker, /切换管理账本/);
  assert.doesNotMatch(picker, /picker-subtitle/);
  assert.doesNotMatch(picker, /选择要查看或管理成员的账本/);
});

test('需求2：个性化设置注释隐藏皮肤相关入口，仅保留主题色设置与收支颜色方案', () => {
  const raw = read('miniprogram/pkg-settings/settings/personalize.wxml');
  const visible = stripHtmlComments(raw);
  const overview = visible.slice(visible.indexOf('wx:if="{{section === \'overview\'}}"'), visible.indexOf('wx:if="{{section === \'theme\'}}"'));

  assert.match(overview, /主题色设置/);
  assert.match(overview, /收支颜色方案/);
  assert.doesNotMatch(overview, /data-section="skin"/);
  assert.doesNotMatch(overview, /皮肤卡片材质/);
  assert.doesNotMatch(overview, /皮肤动效/);

  // 确认原入口是以注释形式保留而非删除
  assert.match(raw, /<!--[\s\S]*?皮肤卡片材质[\s\S]*?皮肤动效[\s\S]*?-->/);
});

test('需求3：我的页面注释隐藏关于蜜记入口且保留原结构', () => {
  const raw = read('miniprogram/pages/mine/mine.wxml');
  const visible = stripHtmlComments(raw);
  assert.doesNotMatch(visible, /关于蜜记/);
  assert.doesNotMatch(visible, /\/pkg-settings\/settings\/about/);
  assert.match(raw, /<!--[\s\S]*?关于蜜记[\s\S]*?-->/);
});

test('需求4：邀请深链冷启动与跳回邀请页不弹出原生 Toast', () => {
  const appJs = read('miniprogram/app.js');
  const indexJs = read('miniprogram/pages/index/index.js');

  assert.match(appJs, /isSilentRedirect\s*=\s*page\.route === 'pages\/share\/invite'/);
  assert.doesNotMatch(indexJs, /正在打开邀请…/);
});

test('需求5：收到邀请函加入区按钮一左一右横排且具备主次权重样式区分', () => {
  const wxml = read('miniprogram/pages/share/invite.wxml');
  const wxss = read('miniprogram/pages/share/invite.wxss');

  const joinBlock = wxml.slice(wxml.indexOf('class="invite-actions-area invite-join-actions"'), wxml.indexOf('<view class="safe-bottom-holder">'));
  const secondaryPos = joinBlock.indexOf('换一个邀请码');
  const primaryPos = joinBlock.indexOf('接受邀请并加入');
  assert.ok(secondaryPos > -1 && primaryPos > -1 && secondaryPos < primaryPos, '左侧为换一个邀请码，右侧为接受邀请并加入');
  assert.match(joinBlock, /join-secondary-btn/);
  assert.match(joinBlock, /join-primary-btn/);

  assert.match(wxss, /\.invite-join-actions\s*\{[^}]*flex-direction:\s*row/);
  assert.match(wxss, /\.invite-join-actions\s+\.join-secondary-btn\s*\{[^}]*flex:\s*0\.92/);
  assert.match(wxss, /\.invite-join-actions\s+\.join-primary-btn\s*\{[^}]*flex:\s*1\.28/);
});

test('需求6：微信邀请深链进入时若已是成员则自动切账本并直达首页，手动输码仍保留内联提示', async () => {
  const prev = { Page: global.Page, getApp: global.getApp, wx: global.wx };
  let def;
  const calls = [];
  const switchedTabs = [];
  const mockApp = {
    globalData: {
      openid: 'u_member',
      currentLedger: { _id: 'l_other', name: '其他账本' },
    },
    setCurrentLedger(l) { this.globalData.currentLedger = l; },
    invalidateDomain() {},
    invalidateDashboardCache() {},
  };
  global.getApp = () => mockApp;
  global.Page = (d) => { def = d; };
  global.wx = {
    hideKeyboard() {},
    showToast() {},
    switchTab(opts) { switchedTabs.push(opts.url); },
    cloud: {
      callFunction(opts) {
        calls.push(opts.data);
        if (opts.data.route === 'invite/preview') {
          opts.success({
            result: {
              success: true,
              data: {
                ledgerId: 'l_shared',
                ledgerName: '家庭账本',
                currentRole: 'member',
                mode: 'member',
                already: true,
              },
            },
          });
        } else if (opts.data.route === 'ledger/current/set') {
          opts.success({ result: { success: true, data: { ok: true } } });
        }
      },
    },
  };

  const invitePath = require.resolve('../miniprogram/pages/share/invite.js');
  delete require.cache[invitePath];
  require(invitePath);

  try {
    // 1. 深链模式：已是成员 -> 自动切换账本并 switchTab 至 /pages/index/index
    const deepPage = {
      ...def,
      data: structuredClone(def.data),
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    };
    deepPage.data.isDeepLinkMode = true;
    deepPage.data.inputCode = 'BEE8K2M9';
    await deepPage.onPreviewInvite();

    assert.equal(calls.some((c) => c.route === 'ledger/current/set' && c.payload.ledgerId === 'l_shared'), true);
    assert.deepEqual(switchedTabs, ['/pages/index/index']);
    assert.equal(deepPage.data.alreadyJoinedNotice, null);

    // 2. 手动输码模式：仍展示内联提示，不自动跳走
    const manualPage = {
      ...def,
      data: structuredClone(def.data),
      setData(patch, cb) { Object.assign(this.data, patch); if (cb) cb(); },
    };
    manualPage.data.isDeepLinkMode = false;
    manualPage.data.inputCode = 'BEE8K2M9';
    await manualPage.onPreviewInvite();

    assert.equal(switchedTabs.length, 1);
    assert.ok(manualPage.data.alreadyJoinedNotice);
    assert.equal(manualPage.data.alreadyJoinedNotice.ledgerId, 'l_shared');
  } finally {
    global.Page = prev.Page;
    global.getApp = prev.getApp;
    global.wx = prev.wx;
    delete require.cache[invitePath];
  }
});
