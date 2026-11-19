const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('calendar empty day state does not display "随手记一笔" text and preserves brand empty state', () => {
  const wxml = fs.readFileSync('miniprogram/pages/calendar/calendar.wxml', 'utf8');

  // 验证不包含“随手记一笔”文案
  assert.doesNotMatch(wxml, /随手记一笔/, '日历界面无记账时不能再显示“随手记一笔”文案');

  // 验证不包含 empty-action-pill 胶囊按钮
  assert.doesNotMatch(wxml, /class="[^"]*empty-action-pill[^"]*"/, '日历空状态已移除底部胶囊按钮');

  // 验证保留品牌小蜜蜂空状态和温暖文案
  assert.match(wxml, /class="day-empty-state"/);
  assert.match(wxml, /class="day-empty-bee"/);
  assert.match(wxml, /这天还没采到蜜呢/);
  assert.match(wxml, /把日常的微甜存进蜜罐/);

  // 验证保留点击记账能力与 FAB 悬浮记账入口
  assert.match(wxml, /bindtap="addRecordForSelectedDate"/);
  assert.match(wxml, /class="calendar-fab"/);
});
