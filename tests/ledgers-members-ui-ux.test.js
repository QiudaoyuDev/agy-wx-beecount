const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('账本管理底栏方案 A：双图标轻工具位 + 暖蜜金主 CTA，统一 88rpx/24rpx 无光晕规范', () => {
  const wxml = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');
  const wxss = read('miniprogram/pkg-ledger/ledgers/ledgers.wxss');

  // 结构：加入 / 邀请 轻工具位 + 竖分割线 + 主新建 CTA + 专属邀请选择弹层
  assert.match(wxml, /class="ledger-entry-tools"/);
  assert.match(wxml, /src="\/icons\/ui\/LogIn\.svg"/);
  assert.match(wxml, /src="\/icons\/ui\/UserPlus\.svg"/);
  assert.match(wxml, /src="\/icons\/ui\/Plus\.svg"/);
  assert.match(wxml, /class="ledger-tool-btn join-entry"[^>]*bindtap="onJoinLedger"[^>]*role="button"[^>]*aria-label="加入账本"/);
  assert.match(wxml, /class="ledger-tool-btn invite-entry[^"]*"[^>]*bindtap="onInviteMembers"[^>]*role="button"[^>]*aria-label="邀请成员"/);
  assert.match(wxml, /class="ledger-entry-divider"/);
  assert.match(wxml, /class="ledger-entry-btn create-entry"[^>]*bindtap="openCreateDialog"[^>]*role="button"[^>]*aria-label="新建账本"/);
  assert.match(wxml, /<bee-action-sheet[\s\S]*visible="\{\{showInvitePicker\}\}"[\s\S]*bind:select="onSelectInviteLedger"[\s\S]*bind:cancel="onCloseInvitePicker"/);

  // 样式：统一 88rpx 触控热区、24rpx 圆角、去掉按钮发光阴影
  assert.match(wxss, /\.ledger-tool-btn\s*\{[^}]*width:\s*124rpx\s*!important/);
  assert.match(wxss, /\.ledger-tool-btn\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);
  assert.match(wxss, /\.ledger-tool-btn\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);
  assert.match(wxss, /\.ledger-entry-btn\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);
  assert.match(wxss, /\.ledger-entry-btn\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);
  assert.match(wxss, /\.create-entry\s*\{[^}]*box-shadow:\s*none;/);
  assert.doesNotMatch(wxss, /\.create-entry\s*\{[^}]*rgba\(248,\s*201,\s*28,\s*0\.35\)/);
});

test('成员管理方案 M1：保留透明品牌蜜蜂图标与原中文文案，零邀请态横向紧凑 + 固定底栏', () => {
  const wxml = read('miniprogram/pkg-ledger/members/members.wxml');
  const wxss = read('miniprogram/pkg-ledger/members/members.wxss');

  // Hero 元信息去重：零邀请时不重复打印“暂无有效邀请”
  assert.match(wxml, /待加入成员 ' \+ invites\.length \+ ' 位' : '可邀请成员协同记账'/);

  // 零邀请态紧凑横向行：保留 /images/logo_216.png 透明主体 + 原有文案 + 右侧“去邀请”及 ChevronRight.svg
  assert.match(wxml, /class="invites-empty-row"[^>]*bindtap="onInvite"[^>]*role="button"/);
  assert.match(wxml, /class="invites-empty-bee"\s+src="\/images\/logo_216\.png"/);
  assert.match(wxml, /<text class="invites-empty-title">暂无有效邀请<\/text>/);
  assert.match(wxml, /<text class="invites-empty-desc">可邀请成员加入，共同记账与查看报表<\/text>/);
  assert.match(wxml, /<text class="invites-empty-action-text">去邀请<\/text>/);
  assert.match(wxml, /class="invites-empty-chevron"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  const invitesBlock = wxml.match(/<view class="card invites-card">[\s\S]*?<view class="members-bottom-spacer"/)?.[0] || '';
  assert.ok(invitesBlock.length > 0, '存在 invites-card 区块');
  assert.doesNotMatch(invitesBlock, /<bee-empty/);

  // 底部固定 CTA 栏与安全区留白，移除黄色发光阴影
  assert.match(wxml, /class="members-bottom-spacer"/);
  assert.match(wxml, /class="members-cta-bar"/);
  assert.match(wxss, /\.invites-empty-row\s*\{[^}]*min-height:\s*128rpx/);
  assert.match(wxss, /\.invites-empty-action\s*\{[^}]*min-height:\s*var\(--bee-touch-target,\s*88rpx\)/);
  assert.match(wxss, /\.members-cta-bar\s*\{[^}]*position:\s*fixed;[^}]*bottom:\s*0;/);
  assert.match(wxss, /\.btn-primary-main\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);
  assert.match(wxss, /\.btn-primary-main\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);
  assert.match(wxss, /\.btn-primary-main\s*\{[^}]*box-shadow:\s*none;/);
  assert.doesNotMatch(wxss, /\.btn-primary-main\s*\{[^}]*rgba\(248,\s*201,\s*28,\s*0\.35\)/);
  // 品牌规范：.invites-empty-bee 不允许加纯色方形底框
  assert.doesNotMatch(wxss, /\.invites-empty-bee\s*\{[^}]*background/);
});

test('bee-empty 组件 compact 属性同时收缩外层内边距与插画容器尺寸', () => {
  const wxml = read('miniprogram/components/bee-empty/index.wxml');
  const wxss = read('miniprogram/components/bee-empty/index.wxss');

  assert.match(wxml, /class="bee-empty \{\{compact \? 'bee-empty--compact' : ''\}\}/);
  assert.match(wxml, /class="bee-empty__art \{\{compact \? 'bee-empty__art--compact' : ''\}\}"/);
  assert.match(wxss, /\.bee-empty--compact\s*\{[^}]*padding:\s*40rpx 32rpx;/);
  assert.match(wxss, /\.bee-empty__art--compact\s*\{[^}]*width:\s*112rpx;[^}]*height:\s*112rpx;/);
});
