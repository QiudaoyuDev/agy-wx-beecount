const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('账本管理：移除底部固定三按钮栏，全宽新建账本按钮随账本列表下方呈现，统一 88rpx/24rpx 无光晕规范', () => {
  const wxml = read('miniprogram/pkg-ledger/ledgers/ledgers.wxml');
  const wxss = read('miniprogram/pkg-ledger/ledgers/ledgers.wxss');

  // 已移除底部固定三按钮操作栏
  assert.doesNotMatch(wxml, /class="ledger-entry-bar"/);
  assert.doesNotMatch(wxml, /class="ledger-tool-btn join-entry"/);
  assert.doesNotMatch(wxml, /class="ledger-tool-btn invite-entry/);

  // 全宽新建账本按钮位于 .ledgers-list 内部且在账本循环之后
  const listIdx = wxml.indexOf('<view class="ledgers-list" wx:else>');
  const createIdx = wxml.indexOf('class="ledgers-create-wrap"');
  const footerIdx = wxml.indexOf('class="ledgers-branding-footer"');
  assert.ok(listIdx > 0 && createIdx > listIdx && footerIdx > createIdx, '全宽新建账本按钮应置于账本列表下方、品牌脚注之前');
  assert.match(wxml, /src="\/icons\/ui\/Plus\.svg"/);
  assert.match(wxml, /class="ledger-entry-btn create-entry create-entry--full"[^>]*bindtap="openCreateDialog"[^>]*role="button"[^>]*aria-label="新建账本"/);
  assert.match(wxml, /<bee-action-sheet[\s\S]*visible="\{\{showInvitePicker\}\}"[\s\S]*bind:select="onSelectInviteLedger"[\s\S]*bind:cancel="onCloseInvitePicker"/);

  // 样式：统一 88rpx 触控热区、24rpx 圆角、全宽铺满、去掉按钮发光阴影
  assert.match(wxss, /\.create-entry--full\s*\{[^}]*width:\s*100%\s*!important;/);
  assert.match(wxss, /\.ledger-entry-btn\s*\{[^}]*height:\s*var\(--bee-button-height,\s*88rpx\)/);
  assert.match(wxss, /\.ledger-entry-btn\s*\{[^}]*border-radius:\s*var\(--bee-button-radius,\s*24rpx\)/);
  assert.match(wxss, /\.create-entry\s*\{[^}]*box-shadow:\s*none;/);
  assert.doesNotMatch(wxss, /\.create-entry\s*\{[^}]*rgba\(248,\s*201,\s*28,\s*0\.35\)/);
});

test('成员管理全局 loading：加载期间使用 bee-loading block，不提前渲染当前账本卡片', () => {
  const wxml = read('miniprogram/pkg-ledger/members/members.wxml');
  const loadingIdx = wxml.indexOf('<bee-loading wx:if="{{loading}}" variant="block"');
  const elseIdx = wxml.indexOf('<block wx:else>');
  const heroIdx = wxml.indexOf('<view class="ledger-hero-card">');

  assert.ok(loadingIdx > 0, '成员管理页应使用全局 bee-loading block');
  assert.ok(elseIdx > loadingIdx, 'loading 之后进入正常内容分支');
  assert.ok(heroIdx > elseIdx, '当前账本卡片应位于正常内容分支内，加载完毕后再展示');
});

test('成员管理方案 M1：保留透明品牌蜜蜂图标，移除冗余权限与引导描述，零邀请态横向紧凑 + 固定底栏', () => {
  const wxml = read('miniprogram/pkg-ledger/members/members.wxml');
  const wxss = read('miniprogram/pkg-ledger/members/members.wxss');
  const js = read('miniprogram/pkg-ledger/members/members.js');

  // Hero 元信息去重：零邀请时不显示“可邀请成员协同记账”与“暂无有效邀请”
  assert.doesNotMatch(wxml, /可邀请成员协同记账/);
  assert.match(wxml, /待加入成员 ' \+ invites\.length \+ ' 位/);

  // 成员角色说明移除“拥有全部管理权限”和“可共同记账与查看”
  assert.doesNotMatch(js, /拥有全部管理权限/);
  assert.doesNotMatch(js, /可共同记账与查看/);

  // 零邀请态紧凑横向行：保留 /images/logo_216.png 透明主体 + 暂无有效邀请 + 右侧“去邀请”及 ChevronRight.svg
  assert.match(wxml, /class="invites-empty-row"[^>]*bindtap="onInvite"[^>]*role="button"/);
  assert.match(wxml, /class="invites-empty-bee"\s+src="\/images\/logo_216\.png"/);
  assert.match(wxml, /<text class="invites-empty-title">暂无有效邀请<\/text>/);
  assert.doesNotMatch(wxml, /可邀请成员加入，共同记账与查看报表/);
  assert.match(wxml, /<text class="invites-empty-action-text">去邀请<\/text>/);
  assert.match(wxml, /class="invites-empty-chevron"\s+src="\/icons\/ui\/ChevronRight\.svg"/);
  const invitesBlock = wxml.match(/<view class="card invites-card">[\s\S]*?<view class="members-bottom-spacer"/)?.[0] || '';
  assert.ok(invitesBlock.length > 0, '存在 invites-card 区块');
  assert.doesNotMatch(invitesBlock, /<bee-empty/);

  // 底部固定 CTA 栏与安全区留白，移除黄色发光阴影
  assert.match(wxml, /class="members-bottom-spacer"/);
  assert.match(wxml, /class="members-cta-bar"/);
  assert.match(wxss, /\.invites-empty-row\s*\{[^}]*min-height:\s*112rpx/);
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
