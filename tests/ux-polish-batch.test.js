const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function walkWxml(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkWxml(full, out);
    else if (entry.name.endsWith('.wxml')) out.push(full);
  }
  return out;
}

test('需求 1：账户明细页与过渡态统一使用「账户明细」顶部标题，不再按账户名频繁切换', () => {
  const detailJson = JSON.parse(read('miniprogram/pkg-record/account/detail.json'));
  const detailJs = read('miniprogram/pkg-record/account/detail.js');
  const accountJs = read('miniprogram/pages/account/account.js');

  assert.equal(detailJson.navigationBarTitleText, '账户明细');
  assert.doesNotMatch(detailJs, /\$\{displayAccount\.name\} · 账户明细/);
  assert.match(detailJs, /title:\s*"账户明细"/);
  assert.doesNotMatch(accountJs, /\$\{activeHandoff\.accountName\} · 账户明细/);
  assert.match(accountJs, /title:\s*activeHandoff\.navTitle \|\| "账户明细"/);
});

test('需求 3：全局所有 scroll-view 均启用 enhanced 与 show-scrollbar="{{false}}" 以隐藏右侧灰条', () => {
  const wxmlFiles = walkWxml(path.join(root, 'miniprogram'));
  const missing = [];
  for (const file of wxmlFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const tags = content.match(/<scroll-view\b[\s\S]*?>/g) || [];
    for (const tag of tags) {
      if (!/show-scrollbar="\{\{false\}\}"/.test(tag) || !/\benhanced\b/.test(tag)) {
        missing.push(`${path.relative(root, file)}: ${tag.replace(/\s+/g, ' ').slice(0, 80)}`);
      }
    }
  }
  assert.deepEqual(missing, [], `以下 scroll-view 缺少 enhanced 或 show-scrollbar="{{false}}":\n${missing.join('\n')}`);
});

test('需求 4：成员邀请与加入账本页文案清晰显示当前账本名、8位邀请码引导与有效期格式', () => {
  const inviteWxml = read('miniprogram/pages/share/invite.wxml');
  const inviteJs = read('miniprogram/pages/share/invite.js');

  assert.match(inviteWxml, /账本「' \+ ledgerName \+ '」/);
  assert.match(inviteWxml, /输入 8 位邀请码，加入好友分享的个人或协同账本/);
  assert.match(inviteWxml, /8 位邀请码/);
  assert.match(inviteWxml, /previewData\.ownerName \|\| '好友'/);
  assert.match(inviteJs, /有效期至 /);
});

test('需求 5：搜索页进入不自动聚焦键盘、汇总卡与 loading 同步、底部品牌脚注与空态优化', () => {
  const searchJs = read('miniprogram/pkg-record/record/search.js');
  const searchWxml = read('miniprogram/pkg-record/record/search.wxml');
  const searchWxss = read('miniprogram/pkg-record/record/search.wxss');

  // 1. 进入搜索页默认不聚焦，仅当显式传 autoFocus=true/1 时才聚焦
  assert.match(searchJs, /const shouldFocus = options\.autoFocus === 'true' \|\| options\.autoFocus === '1' \|\| options\.autoFocus === true;/);
  assert.match(searchJs, /this\._fetchSeq/);

  // 2. 汇总卡片在 isLoading 期间隐藏，避免与下方 loading 同时出现
  assert.match(searchWxml, /class="search-summary-card" wx:if="\{\{!isLoading && records\.length > 0\}\}"/);

  // 3. 底部品牌脚注含小蜜蜂图标与文案
  assert.match(searchWxml, /class="list-end-bee" src="\/images\/logo_216\.png"/);
  assert.match(searchWxml, /见账心悦，点滴微甜存进蜜罐/);
  assert.match(searchWxss, /\.list-end-hint\s*\{[^}]*display:\s*flex;/);

  // 4. 空态区分筛选与无数据文案并提供清除筛选 CTA
  assert.match(searchWxml, /title="\{\{isFiltered \? '未找到匹配的账单' : '暂无账单记录'\}\}"/);
  assert.match(searchWxml, /cta-text="\{\{isFiltered \? '清除筛选条件' : ''\}\}"/);
  assert.match(searchWxml, /bind:action="resetFilters"/);
});
