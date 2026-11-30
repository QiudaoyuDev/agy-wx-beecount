const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseChineseInteger,
  normalizeChineseNumbers,
  splitVoiceClauses,
  parseVoiceRecords,
} = require('../miniprogram/utils/voice-record-parser');

const BASE_DATE = '2026-11-30';

// 精简账本分类（不含 高铁动车 / 蔬菜 / 水果）
const SAMPLE_EXPENSE_CATS = [
  { _id: 'cat_food', name: '餐饮', icon: 'category-food', family: 'amber' },
  { _id: 'cat_trans', name: '交通', icon: 'category-transport', family: 'azure' },
  { _id: 'cat_shop', name: '购物', icon: 'category-shopping', family: 'coral' },
  { _id: 'cat_daily', name: '日用', icon: 'category-daily', family: 'stone' },
  { _id: 'cat_milk', name: '奶茶咖啡', icon: 'Coffee', family: 'amber' },
  { _id: 'cat_other', name: '其他', icon: 'category-other', family: 'stone' },
];

// 完整默认账本分类（含 高铁动车 / 蔬菜 / 水果 / 住房 / 医疗 / 美容 / 娱乐 / 通讯 / 宠物 / 快递 / 还款 / 礼金 等）
const FULL_EXPENSE_CATS = [
  ...SAMPLE_EXPENSE_CATS,
  { _id: 'cat_train', name: '高铁动车', icon: 'category-train', family: 'azure' },
  { _id: 'cat_veg', name: '蔬菜', icon: 'category-vegetable', family: 'emerald' },
  { _id: 'cat_fruit', name: '水果', icon: 'category-fruit', family: 'emerald' },
  { _id: 'cat_house', name: '住房', icon: 'category-house', family: 'stone' },
  { _id: 'cat_phone', name: '通讯', icon: 'category-phone', family: 'azure' },
  { _id: 'cat_med', name: '医疗', icon: 'category-medical', family: 'rose' },
  { _id: 'cat_beauty', name: '美容', icon: 'category-beauty', family: 'coral' },
  { _id: 'cat_ent', name: '娱乐', icon: 'category-entertainment', family: 'indigo' },
  { _id: 'cat_pet', name: '宠物', icon: 'category-pet', family: 'amber' },
  { _id: 'cat_express', name: '快递', icon: 'category-delivery', family: 'amber' },
  { _id: 'cat_repay', name: '还款', icon: 'category-repayment', family: 'azure' },
  { _id: 'cat_giftmoney', name: '礼金', icon: 'category-giftmoney', family: 'rose' },
];

const SAMPLE_INCOME_CATS = [
  { _id: 'cat_salary', name: '工资', icon: 'category-salary', family: 'gold' },
  { _id: 'cat_parttime', name: '兼职', icon: 'category-parttime', family: 'gold' },
  { _id: 'cat_invest', name: '理财', icon: 'category-investment', family: 'gold' },
  { _id: 'cat_inc_gift', name: '礼金', icon: 'category-giftmoney', family: 'rose' },
  { _id: 'cat_inc_other', name: '其它', icon: 'category-income-other', family: 'amber' },
];

const SAMPLE_ACCOUNTS = [
  { id: 'acc_wx', name: '微信支付', scope: 'personal' },
  { id: 'acc_zfb', name: '支付宝', scope: 'personal' },
  { id: 'acc_bank', name: '招商银行卡', scope: 'personal' },
];

function parseWith(text, expenseCategories = FULL_EXPENSE_CATS, extra = {}) {
  return parseVoiceRecords(text, {
    baseDate: BASE_DATE,
    expenseCategories,
    incomeCategories: SAMPLE_INCOME_CATS,
    accounts: SAMPLE_ACCOUNTS,
    ...extra,
  });
}

test('parseChineseInteger 支持省略单位进位与显式零', () => {
  assert.equal(parseChineseInteger('两百五'), 250);
  assert.equal(parseChineseInteger('两百零五'), 205);
  assert.equal(parseChineseInteger('一千二'), 1200);
  assert.equal(parseChineseInteger('三万五'), 35000);
  assert.equal(parseChineseInteger('八千五百'), 8500);
  assert.equal(parseChineseInteger('二十八'), 28);
  assert.equal(parseChineseInteger('十五'), 15);
});

test('normalizeChineseNumbers 正确转换中文口语金额且严格保护日期、数量与编号', () => {
  assert.equal(normalizeChineseNumbers('牛肉面二十八块五'), '牛肉面28.5元');
  assert.equal(normalizeChineseNumbers('超市两百零八元'), '超市208元');
  assert.equal(normalizeChineseNumbers('三月五号买菜十五块八毛'), '三月五号买菜15.8元');
  assert.equal(normalizeChineseNumbers('今天花了三十五'), '今天花了35元');
  assert.equal(normalizeChineseNumbers('十五块半'), '15.5元');
  assert.equal(normalizeChineseNumbers('33块9'), '33.9元');
  assert.equal(normalizeChineseNumbers('16块4'), '16.4元');
  assert.equal(normalizeChineseNumbers('五毛'), '0.5元');
  // 数量词保护：严禁将“买了三瓶”转为“买了3元瓶”
  assert.equal(normalizeChineseNumbers('买牛奶买了三瓶33.9'), '买牛奶买了三瓶33.9');
  assert.equal(normalizeChineseNumbers('买了两斤苹果15块'), '买了两斤苹果15块');
  assert.equal(normalizeChineseNumbers('12306买高铁票两百五元'), '12306买高铁票250元');
});

test('splitVoiceClauses 多条切分且保护“物品，金额”与多项合价', () => {
  const multi = splitVoiceClauses('早上豆浆油条8块，中午外卖32块5，昨天打车26用支付宝');
  assert.equal(multi.length, 3);

  const noPunct = splitVoiceClauses('午饭25奶茶18打车12');
  assert.equal(noPunct.length, 3);

  const noPunctWithQty = splitVoiceClauses('买三瓶牛奶33.9早餐饼干16.4打车25');
  assert.equal(noPunctWithQty.length, 3);

  const singleMultiGoods = splitVoiceClauses('买了苹果、香蕉一共30块');
  assert.equal(singleMultiGoods.length, 1);

  const commaBeforeBareAmount = splitVoiceClauses('买了三瓶牛奶，33块9；早餐饼干，16块4');
  assert.equal(commaBeforeBareAmount.length, 2);

  const andTwoPrices = splitVoiceClauses('买牛奶33.9和纸巾15');
  assert.equal(andTwoPrices.length, 2);

  const andOneTotal = splitVoiceClauses('买苹果和香蕉一共30块');
  assert.equal(andOneTotal.length, 1);
});

test('实测截图原句 3 笔与标准口语变体精准解析', () => {
  const res = parseWith('晚上吃晚饭吃关东煮吃了29，然后买牛奶买了三瓶33.9，然后买饼早餐花了¥16.4');
  assert.equal(res.length, 3);

  // 第 1 笔：晚餐关东煮 29 -> 餐饮
  assert.equal(res[0].categoryName, '餐饮');
  assert.equal(res[0].amount, '29');
  assert.equal(res[0].note, '晚餐关东煮');

  // 第 2 笔：买牛奶买了三瓶 33.9 -> 购物（不把三瓶误当3元）
  assert.equal(res[1].categoryName, '购物');
  assert.equal(res[1].amount, '33.9');
  assert.equal(res[1].categoryFallback, false);
  assert.equal(res[1].note, '买三瓶牛奶');

  // 第 3 笔：买饼早餐花了¥16.4 -> 餐饮（不残留 花了¥）
  assert.equal(res[2].categoryName, '餐饮');
  assert.equal(res[2].amount, '16.4');
  assert.equal(res[2].note, '早餐买饼');

  // 口语逗号版
  const res2 = parseWith('晚餐关东煮29；买了三瓶牛奶，33块9；早餐饼干，16块4');
  assert.equal(res2.length, 3);
  assert.deepEqual(
    res2.map((r) => [r.categoryName, r.amount]),
    [
      ['餐饮', '29'],
      ['购物', '33.9'],
      ['餐饮', '16.4'],
    ]
  );
});

test('ASR 停顿逗号/句号补金额续句回并（不把单笔错拆为缺金额+其他两笔）', () => {
  // 实测新截图原句：晚上吃关东煮，吃了29，然后买三瓶牛奶花了33.4，然后买早餐饼干花了16块4毛
  const res = parseWith('晚上吃关东煮，吃了29，然后买三瓶牛奶花了33.4，然后买早餐饼干花了16块4毛');
  assert.equal(res.length, 3);
  assert.deepEqual(
    res.map((r) => [r.categoryName, r.amount, r.note]),
    [
      ['餐饮', '29', '晚上吃关东煮'],
      ['购物', '33.4', '买三瓶牛奶'],
      ['餐饮', '16.4', '买早餐饼干'],
    ]
  );

  // ASR 停顿插入句号：“晚上吃关东煮。吃了29。然后买三瓶牛奶花了33.4”
  const periodPause = parseWith('晚上吃关东煮。吃了29。然后买三瓶牛奶花了33.4');
  assert.equal(periodPause.length, 2);
  assert.equal(periodPause[0].categoryName, '餐饮');
  assert.equal(periodPause[0].amount, '29');
  assert.equal(periodPause[1].categoryName, '购物');
  assert.equal(periodPause[1].amount, '33.4');

  // 逗号 + 动词 + 数量 + 金额：“买牛奶，买了三瓶33.9”
  const qtyCont = parseWith('买牛奶，买了三瓶33.9');
  assert.equal(qtyCont.length, 1);
  assert.equal(qtyCont[0].categoryName, '购物');
  assert.equal(qtyCont[0].amount, '33.9');
  assert.equal(qtyCont[0].note, '买三瓶牛奶');

  // 逗号 + 账户 + 动词 + 金额：“中午吃牛肉面，微信付了28.5元”
  const accCont = parseWith('中午吃牛肉面，微信付了28.5元');
  assert.equal(accCont.length, 1);
  assert.equal(accCont[0].categoryName, '餐饮');
  assert.equal(accCont[0].amount, '28.5');
  assert.equal(accCont[0].accountId, 'acc_wx');

  // 逗号 + 副词/收入动词续句
  const taxiCont = parseWith('打车去机场，大概花了80块');
  assert.equal(taxiCont.length, 1);
  assert.equal(taxiCont[0].categoryName, '交通');
  assert.equal(taxiCont[0].amount, '80');

  const incCont = parseWith('今天发工资，进账8500');
  assert.equal(incCont.length, 1);
  assert.equal(incCont[0].type, 'income');
  assert.equal(incCont[0].categoryName, '工资');
  assert.equal(incCont[0].amount, '8500');

  // 角分精确表达
  assert.equal(parseWith('买早餐饼干花了16块4毛5分')[0].amount, '16.45');
  assert.equal(parseWith('买早餐饼干花了十六块四毛五')[0].amount, '16.45');
  assert.equal(parseWith('买早餐饼干花了十六块零五')[0].amount, '16.05');
});

test('数量与金额消歧：排除阿拉伯/中文数量词、时间、编号与油号', () => {
  const cases = [
    ['买了3瓶牛奶33.9', '33.9', '购物'],
    ['买了2杯瑞幸咖啡36元', '36', '餐饮'],
    ['买两斤鸡蛋14块5', '14.5', '蔬菜'],
    ['买半斤猪肉18块', '18', '蔬菜'],
    ['在7-11买了500ml可乐4块5', '4.5', '购物'],
    ['12306买高铁票235', '235', '高铁动车'],
    ['加95号油花了300', '300', '交通'],
    ['晚上8点半打车回家28', '28', '交通'],
  ];
  for (const [text, expectedAmt, expectedCat] of cases) {
    const res = parseWith(text);
    assert.equal(res.length, 1, `should parse 1 record for: ${text}`);
    assert.equal(res[0].amount, expectedAmt, `amount mismatch for: ${text}`);
    assert.equal(res[0].categoryName, expectedCat, `category mismatch for: ${text}`);
  }
});

test('食品语境分流：无餐次进购物/日用，有餐次或时段+食品进餐饮，晚上非食品不误判餐饮', () => {
  // 无餐次包装食品 -> 购物
  assert.equal(parseWith('买饼干16.4')[0].categoryName, '购物');
  assert.equal(parseWith('买了两盒酸奶24')[0].categoryName, '购物');
  assert.equal(parseWith('买一箱矿泉水28')[0].categoryName, '购物');
  assert.equal(parseWith('买面包12块')[0].categoryName, '购物');

  // 带餐次或时段+食品 -> 餐饮
  assert.equal(parseWith('早餐吃饼干16.4')[0].categoryName, '餐饮');
  assert.equal(parseWith('早上牛奶面包12')[0].categoryName, '餐饮');
  assert.equal(parseWith('晚上吃关东煮29')[0].categoryName, '餐饮');
  assert.equal(parseWith('夜宵烤肠10块')[0].categoryName, '餐饮');

  // 时段 + 非食品 -> 绝不误判为餐饮
  assert.equal(parseWith('晚上打车回家32')[0].categoryName, '交通');
  assert.equal(parseWith('早上坐地铁4块')[0].categoryName, '交通');
  assert.equal(parseWith('晚上买纸巾18')[0].categoryName, '日用');

  // 账本没有“购物”时，无餐次食品自动回退到“日用”
  const noShopCats = SAMPLE_EXPENSE_CATS.filter((c) => c.name !== '购物');
  assert.equal(parseWith('买三瓶牛奶33.9', noShopCats)[0].categoryName, '日用');

  // 账本没有“日用”时，纸巾等自动回退到“购物”
  const noDailyCats = SAMPLE_EXPENSE_CATS.filter((c) => c.name !== '日用');
  assert.equal(parseWith('买抽纸25', noDailyCats)[0].categoryName, '购物');
});

test('确认口径：高铁动车回退交通、买菜回退餐饮/购物、水果回退购物、通用买了兜底购物', () => {
  // 1. 高铁：完整账本进“高铁动车”，精简账本回退“交通”
  assert.equal(parseWith('坐高铁235', FULL_EXPENSE_CATS)[0].categoryName, '高铁动车');
  assert.equal(parseWith('坐高铁235', SAMPLE_EXPENSE_CATS)[0].categoryName, '交通');
  assert.equal(parseWith('买动车票180', SAMPLE_EXPENSE_CATS)[0].categoryName, '交通');

  // 2. 买菜：完整账本进“蔬菜”，精简账本回退“餐饮”
  assert.equal(parseWith('去菜市场买菜46', FULL_EXPENSE_CATS)[0].categoryName, '蔬菜');
  assert.equal(parseWith('去菜市场买菜46', SAMPLE_EXPENSE_CATS)[0].categoryName, '餐饮');

  // 3. 水果：完整账本进“水果”，精简账本回退“购物”
  assert.equal(parseWith('买水果花了38', FULL_EXPENSE_CATS)[0].categoryName, '水果');
  assert.equal(parseWith('买苹果22', SAMPLE_EXPENSE_CATS)[0].categoryName, '购物');

  // 4. 通用“买了+未知物品”兜底进“购物”（不轻易掉“其他”）
  assert.equal(parseWith('买了个桌面小风扇49', FULL_EXPENSE_CATS)[0].categoryName, '购物');
});

test('高频生活场景全覆盖（出行、餐饮外卖、日用、住房、通讯、医疗、娱乐、宠物、快递、还款、收入）', () => {
  const expenseCases = [
    ['打车28', '交通', '28'],
    ['打滴滴花了34.5', '交通', '34.5'],
    ['高德打车19', '交通', '19'],
    ['出去吃饭花了168', '餐饮', '168'],
    ['点外卖35.5', '餐饮', '35.5'],
    ['美团外卖29.8', '餐饮', '29.8'],
    ['买洗衣液和纸巾65', '日用', '65'],
    ['交房租3200', '住房', '3200'],
    ['交电费128.6', '住房', '128.6'],
    ['充话费100', '通讯', '100'],
    ['去医院看病买药145', '医疗', '145'],
    ['理发剪头发68', '美容', '68'],
    ['看电影两张票96', '娱乐', '96'],
    ['买猫粮188', '宠物', '188'],
    ['寄顺丰快递23', '快递', '23'],
    ['还花呗1500', '还款', '1500'],
    ['发红包200', '礼金', '200'],
  ];
  for (const [text, expectedCat, expectedAmt] of expenseCases) {
    const res = parseWith(text);
    assert.equal(res[0].type, 'expense', `type should be expense for: ${text}`);
    assert.equal(res[0].categoryName, expectedCat, `category mismatch for: ${text}`);
    assert.equal(res[0].amount, expectedAmt, `amount mismatch for: ${text}`);
  }

  const incomeCases = [
    ['今天发工资进账8500元，招行', '工资', '8500'],
    ['兼职外快收到600', '兼职', '600'],
    ['理财分红收益120.5', '理财', '120.5'],
    ['收到红包520', '礼金', '520'],
    ['公司报销差旅费380', '其它', '380'],
    ['淘宝退款45.5', '其它', '45.5'],
  ];
  for (const [text, expectedCat, expectedAmt] of incomeCases) {
    const res = parseWith(text);
    assert.equal(res[0].type, 'income', `type should be income for: ${text}`);
    assert.equal(res[0].categoryName, expectedCat, `category mismatch for: ${text}`);
    assert.equal(res[0].amount, expectedAmt, `amount mismatch for: ${text}`);
  }
});

test('parseVoiceRecords 支持多条批量、日期继承、自定义分类、缺金额标记与本地修正记忆', () => {
  const res = parseWith('昨天下午买奶茶咖啡，晚上超市购物86块5；还有今天神秘支出10元', SAMPLE_EXPENSE_CATS);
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

  // 本地修正记忆优先生效（如用户曾将“星辰咖啡馆”修正到“奶茶咖啡”）
  const memRes = parseWith('星辰咖啡馆38元', SAMPLE_EXPENSE_CATS, {
    userCategoryMemory: {
      星辰咖啡馆: { type: 'expense', categoryId: 'cat_milk', categoryName: '奶茶咖啡' },
    },
  });
  assert.equal(memRes[0].categoryId, 'cat_milk');
  assert.equal(memRes[0].categoryName, '奶茶咖啡');
  assert.equal(memRes[0].amount, '38');
});
