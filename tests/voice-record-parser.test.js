const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeChineseNumbers,
  splitVoiceClauses,
  parseVoiceRecords,
} = require('../miniprogram/utils/voice-record-parser');

const BASE_DATE = '2026-11-30';

const SAMPLE_EXPENSE_CATS = [
  { _id: 'cat_food', name: '餐饮', icon: 'category-food', family: 'amber' },
  { _id: 'cat_trans', name: '交通', icon: 'category-transport', family: 'azure' },
  { _id: 'cat_shop', name: '购物', icon: 'category-shopping', family: 'coral' },
  { _id: 'cat_milk', name: '奶茶咖啡', icon: 'Coffee', family: 'amber' },
  { _id: 'cat_other', name: '其他', icon: 'category-other', family: 'stone' },
];

const SAMPLE_INCOME_CATS = [
  { _id: 'cat_salary', name: '工资', icon: 'category-salary', family: 'gold' },
  { _id: 'cat_inc_other', name: '其它', icon: 'category-income-other', family: 'amber' },
];

const SAMPLE_ACCOUNTS = [
  { id: 'acc_wx', name: '微信支付', scope: 'personal' },
  { id: 'acc_zfb', name: '支付宝', scope: 'personal' },
  { id: 'acc_bank', name: '招商银行卡', scope: 'personal' },
];

test('normalizeChineseNumbers 正确转换中文口语金额且不误伤日期', () => {
  assert.equal(normalizeChineseNumbers('牛肉面二十八块五'), '牛肉面28.5元');
  assert.equal(normalizeChineseNumbers('超市两百零八元'), '超市208元');
  assert.equal(normalizeChineseNumbers('三月五号买菜十五块八毛'), '三月五号买菜15.8元');
  assert.equal(normalizeChineseNumbers('今天花了三十五'), '今天花了35元');
});

test('splitVoiceClauses 多条切分且不误切多项商品', () => {
  const multi = splitVoiceClauses('早上豆浆油条8块，中午外卖32块5，昨天打车26用支付宝');
  assert.equal(multi.length, 3);

  const noPunct = splitVoiceClauses('午饭25奶茶18打车12');
  assert.equal(noPunct.length, 3);

  const singleMultiGoods = splitVoiceClauses('买了苹果、香蕉一共30块');
  assert.equal(singleMultiGoods.length, 1);
});

test('parseVoiceRecords 单条支出与单条收入解析', () => {
  const exp = parseVoiceRecords('中午吃牛肉面花了28块5，微信支付', {
    baseDate: BASE_DATE,
    expenseCategories: SAMPLE_EXPENSE_CATS,
    incomeCategories: SAMPLE_INCOME_CATS,
    accounts: SAMPLE_ACCOUNTS,
  });
  assert.equal(exp.length, 1);
  assert.equal(exp[0].type, 'expense');
  assert.equal(exp[0].amount, '28.5');
  assert.equal(exp[0].categoryId, 'cat_food');
  assert.equal(exp[0].accountId, 'acc_wx');
  assert.equal(exp[0].date, '2026-11-30');
  assert.equal(exp[0].missingAmount, false);

  const inc = parseVoiceRecords('今天发工资进账8500元，招行', {
    baseDate: BASE_DATE,
    expenseCategories: SAMPLE_EXPENSE_CATS,
    incomeCategories: SAMPLE_INCOME_CATS,
    accounts: SAMPLE_ACCOUNTS,
  });
  assert.equal(inc.length, 1);
  assert.equal(inc[0].type, 'income');
  assert.equal(inc[0].amount, '8500');
  assert.equal(inc[0].categoryId, 'cat_salary');
  assert.equal(inc[0].accountId, 'acc_bank');
});

test('parseVoiceRecords 支持多条批量、日期继承、自定义分类与缺金额标记', () => {
  const res = parseVoiceRecords('昨天下午买奶茶咖啡，晚上超市购物86块5；还有今天神秘支出10元', {
    baseDate: BASE_DATE,
    expenseCategories: SAMPLE_EXPENSE_CATS,
    incomeCategories: SAMPLE_INCOME_CATS,
    accounts: SAMPLE_ACCOUNTS,
  });

  assert.equal(res.length, 3);

  // 第一条：昨天、自定义分类“奶茶咖啡”、缺失金额
  assert.equal(res[0].date, '2026-11-29');
  assert.equal(res[0].categoryId, 'cat_milk');
  assert.equal(res[0].missingAmount, true);
  assert.ok(res[0].issues.includes('MISSING_AMOUNT'));

  // 第二条：继承昨天日期
  assert.equal(res[1].date, '2026-11-29');
  assert.equal(res[1].amount, '86.5');
  assert.equal(res[1].categoryId, 'cat_shop');
  assert.equal(res[1].missingAmount, false);

  // 第三条：今天、未命中分类回落其他
  assert.equal(res[2].date, '2026-11-30');
  assert.equal(res[2].amount, '10');
  assert.equal(res[2].categoryId, 'cat_other');
  assert.equal(res[2].categoryFallback, true);
});
